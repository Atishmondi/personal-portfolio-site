"use strict";
const $ = (s) => document.querySelector(s);
let DATA = null;
const MODELS = ["transformer", "lstm"], MODEL_LABEL = { transformer: "Transformer", lstm: "LSTM" };
const STEPS = ["5", "10", "15", "20", "25", "30"];
const state = { model: "transformer", step: 6, part: "model" };
const tip = $("#tip"), note = $("#combo-note");

// links pinned to the commit in data.json (set in setup)
let REPO = "", COMMIT = "";
const ref = (path, a, b, label) => ({ path, a, b, label });
const ML = "glucometer_app/ml_utils.py", RT = "glucometer_app/main/routes.py", NB = "notebooks/Glucometer_project.ipynb";
const run = (k) => { const r = DATA.runs[k]; return r && r.status === "final" ? r : null; };
const all = () => run(`${state.model}|all`);
const mg = (v) => (v == null ? "rerun pending" : `±${v.toFixed(1)} mg/dL`);
const fmt = (n) => n.toLocaleString("en-US");

const PARTS = {
  upload: { no: 1, title: "XML upload",
    hover: () => "A file of past readings, sent to POST /predict. Not a live sensor.",
    spec: () => "The browser posts one XML file as the form field xmlfile. The route rejects a missing file with HTTP 400, then hands it to process_xml_data(). Each event group (glucose_level, meal, bolus) holds <event ts=… value=…> records. The example file holds 30 glucose readings, one 30 g meal and one 2-unit bolus, all synthetic.",
    formula: () => "file = request.files['xmlfile']\nif not file or file.filename == '': return 400",
    refs: () => [ref(RT, 11, 20, "predict(): upload checks and hand-off"), ref("examples/synthetic_patient.xml", 1, 38, "the synthetic example file")] },
  parse: { no: 2, title: "Parse and pivot",
    hover: () => "Every <event> becomes a row; the parent tag becomes its column.",
    spec: () => "Each <event> under a group becomes (timestamp, event_type, value). Timestamps are parsed as DD-MM-YYYY HH:MM:SS, values coerced to numbers, then pivoted so each event type is a column. glucose_level, meal and bolus are renamed glucose, carbs and insulin; a missing column is added as empty.",
    formula: () => "pivot_table(index=ts, columns=event_type, aggfunc='first')\nrename: glucose_level→glucose, meal→carbs, bolus→insulin",
    refs: () => [ref(ML, 125, 143, "read the XML events"), ref(ML, 146, 154, "parse time, pivot, rename")] },
  grid: { no: 3, title: "Five-minute grid",
    hover: () => "Resampled to one row every 5 minutes; glucose gaps are interpolated.",
    spec: () => "The table is resampled to a fixed 5-minute grid (mean per slot). Glucose gaps are filled by straight-line interpolation; carbs and insulin gaps become 0, meaning \"nothing eaten or injected\". Rows still without glucose are dropped.",
    formula: () => "g(t) = g(t₀) + (t − t₀)·(g(t₁) − g(t₀)) / (t₁ − t₀)\ncarbs, insulin: NaN → 0",
    refs: () => [ref(ML, 156, 162, "resample, interpolate, fill, drop")] },
  scale: { no: 4, title: "Min-max scale",
    hover: () => "Squashes each column into 0…1, fitted on this upload alone.",
    spec: () => `Each column is rescaled to 0…1 with a MinMaxScaler. Caveat: the app fits a new scaler on every upload, while the model was trained with one fitted on patient 559's whole series (glucose ${DATA.scaler.glucose_min}–${DATA.scaler.glucose_max} mg/dL). An upload with a narrower range is scaled differently from what the model learned, so its forecasts can be off in ways the test error does not show.`,
    formula: () => "x' = (x − min) / (max − min)\napp: min, max from the upload   notebook: from the full training series",
    refs: () => [ref(ML, 123, 123, "one shared scaler object"), ref(ML, 166, 172, "fit_transform on every upload")] },
  window: { no: 5, title: "Last 24 steps",
    hover: () => "The latest 2 hours: 24 rows × 3 columns, one batch.",
    spec: () => `The last 24 rows of glucose, carbs and insulin (24 × 5 min = 2 hours) become one input of shape (1, 24, 3). The notebook built ${fmt(DATA.windows.windows)} such overlapping windows from patient 559 and split them in time order: ${fmt(DATA.windows.train)} train, ${fmt(DATA.windows.val)} validation, ${fmt(DATA.windows.test)} test.`,
    formula: () => "X = scaled[-24:, [glucose, carbs, insulin]]   # (24, 3)\nX = expand_dims(X, 0)                           # (1, 24, 3)",
    refs: () => [ref(ML, 175, 178, "take the last 24 rows, add batch axis")] },
  model: { no: 6, title: () => MODEL_LABEL[state.model],
    hover: () => state.model === "transformer" ? "4 self-attention blocks over the 24 steps, then a dense head to 6 outputs." : "Two 64-unit LSTM layers, then a dense head to 6 outputs. Notebook only.",
    spec: () => state.model === "transformer"
      ? `Each step's 3 values are projected to 64 dimensions and given a sine/cosine position. Four encoder blocks (4 heads, feed-forward 128, dropout 0.1) let every step attend to every other. The output is flattened, passed through Dense 128 (ReLU) and Dense 6. ${fmt(DATA.params.transformer)} parameters. Trained with Adam on MSE, early stopping with patience 5. The app loads the saved .h5; the export of that exact file from the notebook is not recorded.`
      : `Two stacked LSTM layers of 64 units with dropout 0.1, then Dense 6. ${fmt(DATA.params.lstm)} parameters, about 6.5× fewer than the Transformer. Same windows, split, loss and early stopping. It exists only in the notebook; the app does not ship it.`,
    formula: () => state.model === "transformer"
      ? "Attention(Q,K,V) = softmax(QKᵀ / √d_k) · V\nPE(p, 2i) = sin(p / 10000^(2i/64)),  PE(p, 2i+1) = cos(…)\nblock: x = LN(x + MHA(x));  x = LN(x + FFN(x))"
      : "LSTM(64, return_sequences) → Dropout 0.1 → LSTM(64) → Dropout 0.1 → Dense(6) → (6, 1)",
    refs: () => state.model === "transformer"
      ? [ref(ML, 11, 46, "multi-head self-attention"), ref(ML, 48, 81, "encoder blocks"), ref(ML, 83, 102, "positional encoding"), ref(ML, 111, 121, "load the saved model"), ref(ML, 181, 181, "model.predict"), ref(NB, null, null, "notebook cells 5–9: build, train, test")]
      : [ref(NB, null, null, "notebook cells 13–15: LSTM build, train, test")] },
  unscale: { no: 7, title: "Inverse scale",
    hover: () => "Maps the 6 outputs from 0…1 back to mg/dL.",
    spec: () => "The scaler expects 3 columns, so the 6 predictions go into column 0 of a zero-filled (6, 3) array, are inverse-transformed, and column 0 is read back. Because the scaler came from this upload (box 4), mg/dL here means \"in this upload's range\".",
    formula: () => "x = x'·(max − min) + min      # glucose column only",
    refs: () => [ref(ML, 183, 192, "dummy array, inverse_transform, return")] },
  chart: { no: 8, title: "Forecast",
    hover: () => "Six readings, 5 to 30 minutes after the last one, drawn after the history.",
    spec: () => {
      const r = all();
      return `The route stamps the six values 5, 10 … 30 minutes after the last reading and the result page draws them after the last 24 real readings, with a fixed line at 100 mg/dL (a reference, not a personal target). On the notebook's test windows the ${MODEL_LABEL[state.model]} missed by ${r ? r.mae_mgdl.toFixed(1) : "?"} mg/dL on average across all six steps. Typical miss by step: ${STEPS.map((st) => { const x = run(`${state.model}|${st}`); return `+${st} min ${x ? x.mae_mgdl.toFixed(1) : "?"}`; }).join(", ")} mg/dL. For the example file the app predicts ${DATA.example_forecast.status === "final" ? DATA.example_forecast.values_mgdl.map((v) => v.toFixed(0)).join(", ") + " mg/dL" : "nothing yet (app run pending)"}.`;
    },
    formula: () => "t̂ₖ = t_last + 5k min,  k = 1…6\nMAE = mean |ŷ − y| over 1,808 windows × 6 steps,  × 360 → mg/dL",
    refs: () => [ref(RT, 26, 37, "timestamps and render"), ref("glucometer_app/templates/result.html", 272, 310, "Chart.js history + forecast")] },
};
const val = (v) => (typeof v === "function" ? v() : v);

function refHtml(r) {
  const url = `${REPO}/blob/${COMMIT}/${r.path}${r.a ? `#L${r.a}${r.b !== r.a ? "-L" + r.b : ""}` : ""}`;
  return `<li><a href="${url}"><code>${r.path}${r.a ? ":" + r.a + (r.b !== r.a ? "–" + r.b : "") : ""}</code></a> ${r.label}</li>`;
}

function drawChart() {
  const g = DATA.example.glucose_level.slice(-24).map((e) => e[1]);
  const W = 440, H = 210, L = 40, R = 10, T = 14, B = 30, n = 30;
  const fv = DATA.example_forecast.values_mgdl || [], em = 20, lo = Math.min(90, ...g, ...fv) - em, hi = Math.max(...g, ...fv) + em;
  const x = (i) => L + (i * (W - L - R)) / (n - 1), y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  let s = "";
  for (let v = Math.ceil(lo / 20) * 20; v <= hi; v += 20) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  s += `<rect x="${x(23.5)}" y="${T}" width="${x(29) - x(23.5)}" height="${H - T - B}" fill="var(--faint)" opacity=".35"/>`;
  s += `<line class="ceil" x1="${L}" x2="${W - R}" y1="${y(100)}" y2="${y(100)}"/><text class="axis" x="${L + 4}" y="${y(100) - 5}">100 mg/dL reference line</text>`;
  s += `<polyline class="base" points="${g.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>`;
  const sx = x(23 + state.step);
  s += `<line class="cur" x1="${sx}" x2="${sx}" y1="${T}" y2="${H - B}" stroke="var(--accent)" stroke-dasharray="4 4"/>`;
  const F = DATA.example_forecast;
  if (F.status === "final" && state.model === "transformer") {
    s += `<polyline points="${[g[23], ...F.values_mgdl].map((v, i) => `${x(23 + i)},${y(v)}`).join(" ")}" fill="none" stroke="var(--accent)" stroke-dasharray="3 3"/>`;
    s += F.values_mgdl.map((v, i) => `<circle cx="${x(24 + i)}" cy="${y(v)}" r="${i + 1 === state.step ? 6 : 3}" fill="var(--accent)"/>`).join("");
    const e = (run(`transformer|${STEPS[state.step - 1]}`) || {}).mae_mgdl, fv0 = F.values_mgdl[state.step - 1];
    if (e) s += `<rect x="${sx - 5}" y="${y(fv0 + e)}" width="10" height="${y(fv0 - e) - y(fv0 + e)}" rx="3" fill="var(--accent)" opacity=".3"/><text x="${sx + 8}" y="${y(fv0 + e) + 4}" fill="var(--dim)" font-size="11">±${e.toFixed(0)}</text>`;
    s += `<text x="${sx - 6}" y="${y(F.values_mgdl[state.step - 1]) - 10}" text-anchor="end" fill="var(--white)" font-size="12">${F.values_mgdl[state.step - 1].toFixed(0)}</text>`;
  } else s += `<text class="pending-mark" x="${x(26.5)}" y="${T + 16}" text-anchor="middle" fill="var(--accent)">${state.model === "lstm" ? "LSTM is not in the app" : "forecast: app run pending"}</text>`;
  s += `<text class="axis" x="${L}" y="${H - 8}">−2 h</text><text class="axis" x="${x(23)}" y="${H - 8}" text-anchor="middle">last reading</text><text class="axis" x="${sx}" y="${H - 8}" text-anchor="middle" fill="var(--accent)">+${STEPS[state.step - 1]}</text>`;
  $("#chart").innerHTML = `<title id="chart-t">The example file's last two hours of glucose, and the 30-minute forecast window</title>${s}`;
}

function render() {
  const r = all(), stepRun = run(`${state.model}|${STEPS[state.step - 1]}`), T = state.model === "transformer";
  document.querySelectorAll(`#model input`).forEach((i) => (i.checked = i.value === state.model));
  $("#step").value = state.step;
  $("#step").setAttribute("aria-valuetext", `${STEPS[state.step - 1]} minutes ahead`);
  document.querySelectorAll("#step-ticks span").forEach((s, i) => s.classList.toggle("on", i === state.step - 1));
  document.querySelectorAll(".dp").forEach((g) => g.classList.toggle("off", !T));
  $("#model-name").textContent = T ? "TRANSFORMER" : "LSTM";
  [["model-l1", "Dense → 64", "LSTM 64, all steps"], ["model-l2", "+ sine positions", "dropout 0.1"], ["model-l3", "4 blocks · 4 heads", "LSTM 64, last step"],
   ["model-l4", "Flatten → 128 → 6", "Dense → 6"], ["model-where", "in the app", "notebook only"]].forEach(([id, a, b]) => ($("#" + id).textContent = T ? a : b));
  $("#model-params").textContent = fmt(DATA.params[state.model]) + " params";
  $("#out-big").textContent = stepRun ? "±" + stepRun.mae_mgdl.toFixed(1) : "pending";
  $("#out-sub").textContent = `miss at +${STEPS[state.step - 1]} min`;
  $("#out-plain").textContent = stepRun ? `±${stepRun.mae_mgdl.toFixed(0)} at +${STEPS[state.step - 1]} min` : "";
  $("#r-mae").textContent = mg(r && r.mae_mgdl);
  $("#r-rmse").textContent = mg(r && r.rmse_mgdl);
  const F = DATA.example_forecast, fv = F.status === "final" && T ? F.values_mgdl[state.step - 1] : null;
  $("#r-step-k").textContent = `Test MAE at +${STEPS[state.step - 1]} min`;
  $("#r-step").textContent = mg(stepRun && stepRun.mae_mgdl);
  $("#r-params").textContent = fmt(DATA.params[state.model]);
  document.querySelectorAll(".v").forEach((el) => el.classList.toggle("pending", /pending/.test(el.textContent)));
  const other = all() && run(`${T ? "lstm" : "transformer"}|all`);
  $("#summary").textContent = r
    ? `On held-out windows from one patient, the ${MODEL_LABEL[state.model]} missed the next 30 minutes by ${r.mae_mgdl.toFixed(1)} mg/dL on average. ${other ? `The ${T ? "LSTM" : "Transformer"} scored ${other.mae_mgdl.toFixed(1)}: a tie, with ${T ? "6.5× fewer" : "6.5× more"} parameters.` : ""} ${stepRun ? `Looking only ${STEPS[state.step - 1]} minutes ahead, the typical miss is ${stepRun.mae_mgdl.toFixed(1)} mg/dL${fv != null ? `; for the example file the forecast there is ${fv.toFixed(0)} mg/dL` : ""}.` : ""}`
    : "This result is pending.";
  $("#ceiling").textContent = "Line: the example file's last 24 glucose readings (synthetic). Orange bar: typical miss at the chosen step. Per-step errors: Transformer = the exact .h5 the app ships (all-step average 10.4 vs the notebook's 9.8, so it is close to but not the notebook's run); LSTM = retrained with the notebook's recipe (average 9.4). Caveats: one patient only; the notebook fitted its scaler on the whole series before splitting, so test windows leaked into scaling; the app refits the scaler per upload (box 4).";
  drawChart();
  renderDetail(); renderTextSteps();
}

function renderDetail() {
  const p = PARTS[state.part];
  $("#d-no").textContent = `Part ${p.no} of 8`;
  $("#d-title").textContent = val(p.title);
  $("#d-spec").textContent = p.spec();
  $("#d-formula").textContent = p.formula();
  $("#d-refs").innerHTML = p.refs().map(refHtml).join("");
  document.querySelectorAll(".part").forEach((g) => g.classList.toggle("active", g.dataset.part === state.part));
}

function renderTextSteps() {
  $("#tv-steps").innerHTML = Object.values(PARTS).map((p) => `<li><strong>${val(p.title)}.</strong> ${p.spec()}</li>`).join("");
}

function renderTable() {
  const head = `<tr><th>Model</th><th>Params</th><th>MAE, all steps</th><th>RMSE, all steps</th>${STEPS.map((s) => `<th>MAE +${s} min</th>`).join("")}</tr>`;
  const rows = MODELS.map((m) => {
    const r = run(`${m}|all`);
    return `<tr><td>${MODEL_LABEL[m]}</td><td>${fmt(DATA.params[m])}</td><td>${mg(r && r.mae_mgdl)}</td><td>${mg(r && r.rmse_mgdl)}</td>${STEPS.map((s) => { const x = run(`${m}|${s}`); return `<td>${mg(x && x.mae_mgdl)}</td>`; }).join("")}</tr>`;
  }).join("");
  $("#tv-table").insertAdjacentHTML("beforeend", `<thead>${head}</thead><tbody>${rows}</tbody>`);
}

function showTip(g) {
  const p = PARTS[g.dataset.part];
  tip.innerHTML = `<strong>${val(p.title)}</strong><br>${p.hover()}<br><em>Click for formula and code</em>`;
  tip.hidden = false;
  const b = g.getBoundingClientRect();
  const x = Math.min(Math.max(8, b.left + b.width / 2 - 140), window.innerWidth - 296);
  tip.style.left = x + window.scrollX + "px";
  tip.style.top = b.bottom + window.scrollY + 8 + "px";
}
const hideTip = () => (tip.hidden = true);
function openPart(name, focusPanel) {
  state.part = name; renderDetail();
  if (focusPanel && window.matchMedia("(max-width: 900px)").matches) $("#detail").focus();
}

function setup() {
  REPO = DATA.code_ref.repo; COMMIT = DATA.code_ref.commit;
  $("#model").innerHTML = MODELS.map((m) => `<label><input type="radio" name="model" value="${m}"><span>${MODEL_LABEL[m]}${m === "lstm" ? " (notebook)" : ""}</span></label>`).join("");
  $("#step-ticks").innerHTML = STEPS.map((s) => `<span>${s} min</span>`).join("");
  $("#commit").innerHTML = `<a href="${REPO}/tree/${COMMIT}">${COMMIT}</a>`;
  document.querySelectorAll(".part").forEach((g) => {
    const p = PARTS[g.dataset.part];
    g.setAttribute("tabindex", "0");
    g.setAttribute("role", "button");
    g.setAttribute("aria-label", `Part ${p.no}: ${val(p.title)}. Show formula and code.`);
    g.addEventListener("mouseenter", () => showTip(g));
    g.addEventListener("mouseleave", hideTip);
    g.addEventListener("focus", () => showTip(g));
    g.addEventListener("blur", hideTip);
    g.addEventListener("click", () => { showTip(g); openPart(g.dataset.part, true); });
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPart(g.dataset.part, false); } });
  });
  $("#model").addEventListener("change", (e) => {
    state.model = e.target.value;
    note.textContent = state.model === "lstm" ? "The LSTM was only trained and tested in the notebook, so the app's forecast box is shown dashed." : "";
    render();
  });
  $("#step").addEventListener("input", (e) => { state.step = +e.target.value; render(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
  window.addEventListener("scroll", hideTip, { passive: true });
  document.addEventListener("click", (e) => { if (!e.target.closest(".part")) hideTip(); });
  document.querySelectorAll("[data-try]").forEach((b) => b.addEventListener("click", () => {
    const [m, s, p] = b.dataset.try.split("|");
    Object.assign(state, { model: m, step: +s, part: p });
    note.textContent = "";
    render();
  }));
  renderTable();
  render();
}

fetch("data.json").then((r) => r.json()).then((d) => { DATA = d; setup(); })
  .catch(() => { $("#summary").textContent = "Could not load data.json. Serve this folder over http (for example: python3 serve.py)."; });
