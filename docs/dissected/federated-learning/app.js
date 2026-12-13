"use strict";
const REPO = "https://github.com/Atishmondi/fl-privacy-ids";
const CODE_COMMIT = "df9c4343"; // line numbers below were checked against this commit
const ALGOS = ["FedAvg", "FedProx", "FedOpt", "FedNova"];
const EPS = ["inf", "10", "1", "0.5", "0.1"], EPS_LABEL = ["none", "10", "1", "0.5", "0.1"];
const ALPHAS = ["iid", "1.0", "0.5", "0.3"], ALPHA_LABEL = ["even", "1.0", "0.5", "0.3"];
const state = { algo: "FedAvg", eps: "inf", alpha: "iid", part: "noise" };
let DATA = null;

const $ = (s) => document.querySelector(s);
const pct = (v) => (v == null ? "—" : v.toFixed(2) + "%");
const epsText = () => (state.eps === "inf" ? "none" : state.eps);
const alphaText = () => (state.alpha === "iid" ? "even" : "α = " + state.alpha);
const privacyOn = () => state.eps !== "inf";
const R = (file, a, b, what) => ({ file, a, b, what });

// ── Every box's spec, formula and source ─────────────────────────────────────
const AGG = {
  FedAvg: {
    spec: "The server averages the 10 returned models, weighting each client by how many rows it trained on.",
    formula: "w_global = Σᵢ (nᵢ / N) · wᵢ\nnᵢ = rows on client i,  N = Σ nᵢ",
    f1: "w = Σ (nᵢ/N)·wᵢ", f2: "weighted mean",
    refs: [R("src/fl_algorithms/fedavg.py", 76, 96, "aggregate()"), R("experiments/run_dp.py", 303, 304, "called here")],
  },
  FedProx: {
    spec: "Same weighted average as FedAvg. The difference is on the clients: a proximal term (μ = 0.01) pulls each local model back toward the global one, which limits drift when client data differs.",
    formula: "w_global = Σᵢ (nᵢ / N) · wᵢ\nlocal loss = CE + (μ/2)·‖w − w_global‖²,  μ = 0.01",
    f1: "w = Σ (nᵢ/N)·wᵢ", f2: "+ μ/2·‖w−w_g‖² locally",
    refs: [R("src/fl_algorithms/fedavg.py", 76, 96, "aggregate()"), R("experiments/run_dp.py", 134, 143, "proximal term"), R("experiments/run_dp.py", 45, 45, "MU = 0.01")],
  },
  FedOpt: {
    spec: "The server treats the averaged change as a gradient and steps it with Adam (server lr 0.01, β₁ 0.9, β₂ 0.99, τ 1e-3). Clients train exactly as in FedAvg.",
    formula: "Δ = Σᵢ (nᵢ/N)·wᵢ − w\nm ← β₁·m + (1−β₁)·Δ\nv ← β₂·v + (1−β₂)·Δ²\nw ← w + η · m̂ / (√v̂ + τ)\nη = 0.01, β₁ = 0.9, β₂ = 0.99, τ = 1e-3",
    f1: "w += η·m̂/(√v̂+τ)", f2: "server-side Adam",
    refs: [R("experiments/run_dp.py", 202, 224, "FedOptServerState"), R("experiments/run_dp.py", 306, 308, "called here"), R("experiments/run_dp.py", 46, 47, "server lr, β₁, β₂, τ")],
  },
  FedNova: {
    spec: "Clients that took more local steps should not dominate. Each client sends its change divided by its step count τᵢ; the server re-scales the weighted mean by the average step count τ_eff. Local optimizer is SGD with momentum 0.9.",
    formula: "Δᵢ = (wᵢ − w) / τᵢ       τᵢ = local steps on client i\nτ_eff = Σᵢ (nᵢ/N)·τᵢ\nw ← w + τ_eff · Σᵢ (nᵢ/N)·Δᵢ",
    f1: "w += τ_eff·Σ(nᵢ/N)·Δᵢ", f2: "step-normalised",
    refs: [R("src/fl_algorithms/fednova.py", 97, 138, "aggregate_nova()"), R("experiments/run_dp.py", 183, 192, "Δᵢ / τᵢ on the client"), R("experiments/run_dp.py", 310, 316, "called here")],
  },
};

const LOCAL_REFS = {
  FedAvg: R("experiments/run_dp.py", 84, 108, "local_train_fedavg_dp()"),
  FedOpt: R("experiments/run_dp.py", 84, 108, "local_train_fedavg_dp() (FedOpt reuses it)"),
  FedProx: R("experiments/run_dp.py", 115, 151, "local_train_fedprox_dp()"),
  FedNova: R("experiments/run_dp.py", 158, 196, "local_train_fednova_dp()"),
};

const PARTS = {
  data: {
    no: 1, title: "UNSW-NB15 dataset",
    hover: () => "Network flows labelled normal or attack · 42 features · standard-scaled · batch 32",
    spec: () => "Network traffic records, each labelled normal (0) or attack (1). The id and attack-category columns are dropped, text columns (protocol, service, state) are turned into numbers, and every feature is standard-scaled using the training set only. 42 features go into the model.",
    formula: () => "x' = (x − mean_train) / std_train\ny ∈ {0 = normal, 1 = attack}",
    refs: () => [R("src/preprocess.py", 22, 32, "files, NUM_CLIENTS, BATCH_SIZE, label column"), R("src/preprocess.py", 50, 56, "encode categorical columns"), R("src/preprocess.py", 70, 72, "StandardScaler, fit on train")],
  },
  clients: {
    no: 2, title: "20 clients, 10 per round",
    hover: () => `20 clients · ${state.alpha === "iid" ? "even (IID) split" : "Dirichlet split, α = " + state.alpha} · 10 picked at random each round`,
    spec: () => (state.alpha === "iid"
      ? "The training rows are shuffled and dealt evenly to 20 clients, so every client sees roughly the same mix of normal and attack traffic. "
      : `For each label, its rows are divided among the 20 clients by a Dirichlet draw with α = ${state.alpha}. Smaller α means some clients get mostly attacks and others mostly normal traffic (each client keeps at least 64 rows). `)
      + "Each round, 10 of the 20 clients are picked at random to train. The bars in the diagram are an illustration of the mix, not the exact split.",
    formula: () => (state.alpha === "iid" ? "split: shuffle, then 20 equal parts" : `for each label c:  p_c ~ Dirichlet(α·1₂₀),  α = ${state.alpha}`) + "\nS_t = random.sample(20 clients, 10)",
    refs: () => [state.alpha === "iid" ? R("src/preprocess.py", 91, 93, "iid_split()") : R("src/preprocess.py", 106, 144, "noniid_split() and Dirichlet draw"), R("experiments/run_dp.py", 42, 42, "CLIENTS_PER_ROUND = 10"), R("experiments/run_dp.py", 256, 256, "random.sample each round")],
  },
  local: {
    no: 3, title: "Local training",
    hover: () => `5 epochs · ${state.algo === "FedNova" ? "SGD (momentum 0.9)" : "Adam"}, lr 5e-4 · MLP 42→512→256→128→64→2`,
    spec: () => `Each picked client copies the global model and trains it for 5 epochs on its own data only; raw data never leaves the client. Optimizer: ${state.algo === "FedNova" ? "SGD with momentum 0.9" : "Adam"}, learning rate 5e-4. Model: a 5-layer MLP (42→512→256→128→64→2) with GroupNorm and dropout 0.3. GroupNorm is used instead of BatchNorm because Opacus needs per-example gradients.`,
    formula: () => ({
      FedAvg: "L = CrossEntropy(f_w(x), y)",
      FedOpt: "L = CrossEntropy(f_w(x), y)",
      FedProx: "L = CrossEntropy(f_w(x), y) + (μ/2)·‖w − w_global‖²,  μ = 0.01",
      FedNova: "L = CrossEntropy(f_w(x), y)\nτᵢ = number of local steps (counted for the server)",
    })[state.algo],
    refs: () => [LOCAL_REFS[state.algo], R("src/models.py", 18, 50, "IDSModel"), R("experiments/run_dp.py", 41, 45, "rounds, epochs, lr, μ")],
  },
  clip: {
    no: 4, title: "Gradient clipping",
    hover: () => (privacyOn() ? "Each example's gradient scaled to L2 norm ≤ 1.0" : "Off: privacy is set to none"),
    spec: () => "Each training example's gradient is scaled down so its length (L2 norm) is at most C = 1.0. That caps how much any single network flow can move the model, which is what makes the noise in the next step meaningful. Opacus does this inside every optimizer step." + (privacyOn() ? "" : " It is OFF right now because privacy is set to none."),
    formula: () => "ĝᵢ = gᵢ · min(1, C / ‖gᵢ‖₂),   C = MAX_GRAD_NORM = 1.0",
    refs: () => [R("experiments/run_dp.py", 49, 49, "MAX_GRAD_NORM = 1.0"), R("experiments/run_dp.py", 60, 72, "maybe_attach_dp()"), R("src/dp_wrapper.py", 59, 66, "make_private_with_epsilon()")],
  },
  noise: {
    no: 5, title: "Differential-privacy noise",
    hover: () => (privacyOn() ? `Gaussian noise sized for ε = ${state.eps} per round, δ = 1e-5 over 5 epochs` : "Off: privacy is set to none"),
    spec: () => "Random Gaussian noise is added to the clipped gradients before every step (DP-SGD, via Opacus). Opacus chooses the noise level σ so that the 5 local epochs together stay within the target ε, with δ = 1e-5. Smaller ε means more noise: stronger privacy, usually lower accuracy. The budget restarts every round: a site joins about 75 of the 150 rounds, so its total is far higher, roughly ε = 106, 11, 5.6 and 0.92 for per-round 10, 1, 0.5 and 0.1 (upper bound). "
      + (privacyOn() ? `Currently ε = ${state.eps} per round.` : "It is OFF right now: drag the Privacy slider to switch it on."),
    formula: () => "g̃ = (1/B) · ( Σᵢ ĝᵢ + 𝒩(0, σ²C²·I) )\nσ chosen by Opacus so that ε_spent ≤ ε_target\nδ = 1e-5,  epochs = 5,  B = 32",
    refs: () => [R("experiments/run_dp.py", 48, 51, "DELTA, MAX_GRAD_NORM, ε values"), R("src/dp_wrapper.py", 59, 66, "make_private_with_epsilon()"), R("src/dp_wrapper.py", 75, 77, "get_epsilon(): ε actually spent")],
  },
  comm: {
    no: "↑↓", title: "Communication per round",
    hover: () => "≈15 MB per round: 10 clients × model (0.75 MB) × up and down",
    spec: () => "Only model weights travel, never data. The model has 196,418 parameters (about 0.75 MB as 32-bit floats). With 10 clients each downloading and uploading it, one round moves about 15 MB.",
    formula: () => "cost = params × 4 bytes × clients × 2\n     = 196,418 × 4 B × 10 × 2 ≈ 14.99 MB",
    refs: () => [R("src/evaluate.py", 190, 197, "compute_comm_cost()")],
  },
  aggregate: {
    no: 6, title: () => "Server aggregation: " + state.algo,
    hover: () => AGG[state.algo].spec,
    spec: () => AGG[state.algo].spec,
    formula: () => AGG[state.algo].formula,
    refs: () => AGG[state.algo].refs,
  },
  global: {
    no: 7, title: "Global model and evaluation",
    hover: () => "New global model · tested every 5 rounds on the held-out test set",
    spec: () => "The new global weights go back to the clients for the next round; there are 150 rounds. On round 1 and every 5th round the model is scored on the held-out UNSW-NB15 test set. \"Best\" is the round with the highest composite score.",
    formula: () => "composite = 0.30·F1 + 0.25·Precision + 0.25·Recall + 0.20·Accuracy",
    refs: () => [R("experiments/run_dp.py", 318, 333, "update and evaluate"), R("src/evaluate.py", 36, 44, "composite_score()"), R("src/evaluate.py", 50, 50, "evaluate()")],
  },
};
// Plain-English version of every box, shown in the default simple view.
const PLAIN = {
  data: { title: "The data", text: () => "Thousands of real network connections from a public dataset (UNSW-NB15), each marked as normal or as an attack. The goal is a model that can tell the two apart." },
  clients: { title: "20 companies", text: () => "Think of 20 companies that each keep their own network logs and won't share them. Each round, 10 of them take part. "
    + (state.alpha === "iid" ? "Right now every company sees a similar mix of normal and attack traffic." : "Right now their data is lopsided: some see mostly attacks, others mostly normal traffic. That makes learning together harder.") },
  local: { title: "Each one learns on its own", text: () => "Each company trains its own copy of the model on its own data. The raw data never leaves the building." },
  clip: { title: "No record counts too much", text: () => "Before the model learns from any single record, that record's influence is capped, so no one connection can change the model much." + (privacyOn() ? "" : " This is off while privacy is off.") },
  noise: { title: "Privacy blur", text: () => "Random noise is mixed in while learning, so nobody can work backwards from the model to a specific record. The privacy slider sets how much: more privacy means more blur, which usually costs some accuracy." + (privacyOn() ? "" : " Privacy is off right now: drag the slider to turn it on.") },
  comm: { title: "Only the model travels", text: () => "Only the model's learned numbers go over the network, about 15 MB a round. The traffic data itself is never sent." },
  aggregate: { title: () => "Combining: " + state.algo, text: () => ({
    FedAvg: "The server averages everyone's models, giving companies with more data a bigger say.",
    FedProx: "Like averaging, but each company is gently kept from drifting too far from the shared model while it trains.",
    FedOpt: "The server averages, then moves the shared model with momentum, like a careful driver who doesn't overreact to one bump.",
    FedNova: "Averaging that stays fair even when some companies trained for longer than others.",
  })[state.algo] },
  global: { title: "The shared model", text: () => "The combined model goes back to everyone and the cycle repeats 150 times. Then it's tested on traffic it has never seen; the score is how often it labels a connection correctly." },
};
const simple = () => document.body.classList.contains("simple");
const val = (f) => (typeof f === "function" ? f() : f);
const runKey = (a = state.algo, e = state.eps, al = state.alpha) => `${a}|${e}|${al}`;
const run = (k = runKey()) => DATA.runs[k] || { status: "missing" };
const link = (r) => `${REPO}/blob/${CODE_COMMIT}/${r.file}#L${r.a}${r.b !== r.a ? "-L" + r.b : ""}`;
const refText = (r) => `${r.file}:${r.a}${r.b !== r.a ? "–" + r.b : ""}`;

// ── Illustrative client mix (seeded Dirichlet; not the real split) ───────────
function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gamma(a, r) {
  if (a < 1) return gamma(a + 1, r) * Math.pow(r(), 1 / a);
  const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()); v = 1 + c * x; } while (v <= 0);
    v = v * v * v; const u = r();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
function dirichlet(a, n, r) { const g = Array.from({ length: n }, () => gamma(a, r)); const s = g.reduce((x, y) => x + y); return g.map((x) => x / s); }
const ATTACK_SHARE = 0.68; // approx. attack share of the UNSW-NB15 training set, for the sketch only
const SELECTED = new Set([0, 2, 3, 6, 9, 10, 12, 15, 17, 18]);

function drawCells() {
  const r = rng(7 + ALPHAS.indexOf(state.alpha));
  let att, nor;
  if (state.alpha === "iid") { att = Array(20).fill(1 / 20); nor = Array(20).fill(1 / 20); }
  else { att = dirichlet(+state.alpha, 20, r); nor = dirichlet(+state.alpha, 20, r); }
  const size = att.map((a, i) => ATTACK_SHARE * a + (1 - ATTACK_SHARE) * nor[i]);
  const max = Math.max(...size);
  let html = "";
  for (let i = 0; i < 20; i++) {
    const x = (i % 4) * 40, y = Math.floor(i / 4) * 28, h = 20 * size[i] / max;
    const aH = h * (ATTACK_SHARE * att[i]) / size[i];
    html += `<g class="cell${SELECTED.has(i) ? " sel" : ""}" transform="translate(${x} ${y})"><rect class="frame" width="36" height="24"/>`
      + `<rect class="nbar" x="13" y="${(22 - h).toFixed(1)}" width="10" height="${(h - aH).toFixed(1)}"/>`
      + `<rect class="abar" x="13" y="${(22 - aH).toFixed(1)}" width="10" height="${aH.toFixed(1)}"/></g>`;
  }
  $("#cells").innerHTML = html;
}

// ── Chart ────────────────────────────────────────────────────────────────────
function drawChart() {
  const W = 440, H = 210, L = 42, Rt = 12, T = 14, B = 30;
  const base = run(runKey(state.algo, "inf", "iid")), cur = run();
  const ceil = DATA.centralized.XGBoost;
  const series = [base.status === "final" && { d: base, cls: "base" }, cur !== base && cur.status === "final" && { d: cur, cls: "cur" }].filter(Boolean);
  const all = series.flatMap((s) => s.d.accuracy_curve);
  const lo = Math.floor(Math.min(...all, 86) - 0.5), hi = Math.ceil(Math.max(...all, ceil ? ceil.accuracy : 90) + 0.5);
  const X = (r) => L + (r - 1) / 149 * (W - L - Rt), Y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
  let s = `<title id="chart-t">Test accuracy by round</title>`;
  for (let v = lo; v <= hi; v++) s += `<line class="grid" x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}"/><text class="axis" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`;
  for (const r of [1, 50, 100, 150]) s += `<text class="axis" x="${X(r)}" y="${H - 10}" text-anchor="middle">${r}</text>`;
  s += `<text class="axis" x="${W - Rt}" y="${H - 22}" text-anchor="end">round</text>`;
  if (ceil) s += `<line class="ceil" x1="${L}" x2="${W - Rt}" y1="${Y(ceil.accuracy)}" y2="${Y(ceil.accuracy)}"/><text class="axis" x="${L + 4}" y="${Y(ceil.accuracy) - 5}">centralized XGBoost ${pct(ceil.accuracy)}</text>`;
  for (const { d, cls } of series) s += `<polyline class="${cls}" points="${d.rounds.map((r, i) => X(r) + "," + Y(d.accuracy_curve[i])).join(" ")}"/>`;
  if (cur.status !== "final") s += `<text class="pending-mark" x="${(L + W) / 2}" y="${H / 2 + 20}" text-anchor="middle">this setting: pending rerun</text>`;
  $("#chart").innerHTML = s;
  const ttl = series.length > 1 ? "dashed: no privacy, even data · solid: this setting" : "line: no privacy, even data (baseline)";
  $("#ceiling").textContent = `Test accuracy every 5 rounds, ${state.algo}. ${ttl}. Dotted: a centralized XGBoost model trained on all data at once, for reference.`;
}

// ── Render ───────────────────────────────────────────────────────────────────
function settingText() { return `${state.algo}, privacy ${epsText() === "none" ? "off" : "ε = " + state.eps}, ${alphaText() === "even" ? "even data" : "data skew " + alphaText()}`; }

function render() {
  document.querySelectorAll(".dp").forEach((g) => g.classList.toggle("off", !privacyOn()));
  $("#dp-note").textContent = privacyOn() ? `OPACUS DP-SGD: CLIP + NOISE (ε = ${state.eps})` : "PRIVACY OFF: CLIP AND NOISE BYPASSED";
  $("#noise-eps").textContent = "ε = " + epsText();
  $("#local-opt").textContent = state.algo === "FedNova" ? "SGD m=0.9, lr 5e-4" : "Adam, lr 5e-4";
  $("#local-loss").textContent = state.algo === "FedProx" ? "CE + μ/2·‖w−w_g‖²" : state.algo === "FedNova" ? "CE, count τᵢ" : "loss = CE";
  $("#agg-name").textContent = state.algo;
  $("#agg-f1").textContent = AGG[state.algo].f1;
  $("#agg-f2").textContent = AGG[state.algo].f2;
  $("#skew-label").textContent = state.alpha === "iid" ? "split: even (IID)" : `split: Dirichlet α = ${state.alpha}`;
  $("#skew-plain").textContent = state.alpha === "iid" ? "each has a similar mix" : "mixes are lopsided";
  $("#noise-plain").textContent = privacyOn() ? "privacy ε = " + state.eps : "privacy off";
  $("#agg-plain").textContent = { FedAvg: "fair average", FedProx: "average, no drifting", FedOpt: "average + momentum", FedNova: "average, fair to slow ones" }[state.algo];
  $("#dp-plain").textContent = privacyOn() ? "PRIVACY ON" : "PRIVACY OFF: SKIPPED";
  drawCells();

  const r = run(), base = run(runKey(state.algo, "inf", "iid"));
  const final = r.status === "final";
  $("#global-acc").textContent = final ? pct(r.accuracy) : "pending";
  $("#global-sub").textContent = final ? "avg accuracy" : "rerun in progress";
  $("#global-plain").textContent = final ? "of traffic labelled right" : "result coming soon";
  $("#r-acc").textContent = final ? pct(r.accuracy) : "pending rerun";
  $("#r-f1").textContent = final ? pct(r.f1) : "pending rerun";
  $("#r-round").textContent = final ? `${r.acc_min.toFixed(1)}–${r.acc_max.toFixed(1)}%` : "—";
  const isBase = r === base;
  $("#r-delta").textContent = isBase ? "baseline" : final && base.status === "final" ? `${(r.accuracy - base.accuracy).toFixed(2)} pts` : "pending rerun";
  document.querySelectorAll(".v").forEach((el) => el.classList.toggle("pending", /pending/.test(el.textContent)));
  $("#summary").textContent = final
    ? `${settingText()}: average test accuracy ${pct(r.accuracy)} over rounds 105 to 150 (range ${r.acc_min.toFixed(1)} to ${r.acc_max.toFixed(1)}%), F1 ${pct(r.f1)}.`
    : `${settingText()}: this run is being re-run, numbers pending. Baseline without privacy: ${pct(base.accuracy)}.`;
  drawChart();
  renderDetail();
  renderTextSteps();
  document.querySelectorAll("#algo input").forEach((i) => (i.checked = i.value === state.algo));
  document.querySelectorAll("#alpha input").forEach((i) => (i.checked = i.value === state.alpha));
  const ei = EPS.indexOf(state.eps);
  $("#eps").value = ei;
  $("#eps").setAttribute("aria-valuetext", ei === 0 ? "none, privacy off" : "epsilon " + state.eps);
  document.querySelectorAll("#eps-ticks span").forEach((s, i) => s.classList.toggle("on", i === ei));
}

function renderDetail() {
  const p = PARTS[state.part];
  $("#d-no").textContent = "Part " + p.no;
  const pl = PLAIN[state.part];
  $("#d-title").textContent = simple() ? val(pl.title) : val(p.title);
  $("#d-spec").textContent = simple() ? pl.text() : p.spec();
  $("#d-formula").textContent = p.formula();
  $("#d-refs").innerHTML = p.refs().map((r) => `<li><a href="${link(r)}" target="_blank" rel="noopener"><code>${refText(r)}</code></a> ${r.what}</li>`).join("");
  document.querySelectorAll(".part").forEach((g) => {
    const q = PARTS[g.dataset.part];
    g.classList.toggle("active", g.dataset.part === state.part);
    g.setAttribute("aria-label", `Part ${q.no}: ${val(q.title)}. Show formula and code.`);
  });
}

function renderTextSteps() {
  $("#tv-steps").innerHTML = Object.values(PARTS).map((p) =>
    `<li><strong>${val(p.title)}.</strong> ${p.spec()} <span class="tv-f">Formula: ${p.formula().replace(/\n/g, "; ")}.</span> Code: ${p.refs().map(refText).join(", ")}.</li>`).join("")
    + `<li><strong>Result for ${settingText()}.</strong> ${$("#summary").textContent}</li>`;
}

function renderTable() {
  const rows = [];
  for (const a of ALGOS) {
    EPS.forEach((e, i) => rows.push([a, EPS_LABEL[i], "even", runKey(a, e, "iid")]));
    ALPHAS.slice(1).forEach((al) => rows.push([a, "none", "α = " + al, runKey(a, "inf", al)]));
  }
  $("#tv-table").insertAdjacentHTML("beforeend", "<thead><tr><th scope=col>Strategy</th><th scope=col>Privacy ε (per round)</th><th scope=col>Data skew</th><th scope=col>Avg accuracy</th><th scope=col>Avg F1</th></tr></thead><tbody>"
    + rows.map(([a, e, al, k]) => { const r = run(k); const f = r.status === "final"; return `<tr><td>${a}</td><td>${e}</td><td>${al}</td><td>${f ? pct(r.accuracy) : "pending rerun"}</td><td>${f ? pct(r.f1) : "pending rerun"}</td></tr>`; }).join("")
    + Object.entries(DATA.centralized).map(([n, c]) => `<tr><td>${n} (centralized)</td><td>none</td><td>all data in one place</td><td>${pct(c.accuracy)}</td><td>${pct(c.f1)}</td></tr>`).join("") + "</tbody>");
}

// ── Tooltip and part interaction (hover, focus, tap, keyboard) ───────────────
const tip = $("#tip");
function showTip(g) {
  const p = PARTS[g.dataset.part];
  const pl = PLAIN[g.dataset.part];
  tip.innerHTML = simple() ? `<strong>${val(pl.title)}</strong><br>${pl.text()}` : `<strong>${val(p.title)}</strong><br>${p.hover()}<br><em>Click for formula and code</em>`;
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
  $("#algo").innerHTML = ALGOS.map((a) => `<label><input type="radio" name="algo" value="${a}"><span>${a}</span></label>`).join("");
  $("#alpha").innerHTML = ALPHAS.map((a, i) => `<label><input type="radio" name="alpha" value="${a}"><span>${ALPHA_LABEL[i]}</span></label>`).join("");
  $("#eps-ticks").innerHTML = EPS_LABEL.map((l) => `<span>${l}</span>`).join("");
  $("#commit").innerHTML = `<a href="${REPO}/tree/${CODE_COMMIT}">${CODE_COMMIT}</a>`;
  const note = $("#combo-note");
  $("#algo").addEventListener("change", (e) => { state.algo = e.target.value; render(); });
  $("#alpha").addEventListener("change", (e) => {
    state.alpha = e.target.value;
    note.textContent = state.alpha !== "iid" && privacyOn() ? "Privacy set back to none: the data-skew runs were done without privacy." : "";
    if (state.alpha !== "iid") state.eps = "inf";
    render();
  });
  $("#eps").addEventListener("input", (e) => {
    state.eps = EPS[+e.target.value];
    note.textContent = privacyOn() && state.alpha !== "iid" ? "Data skew set back to even: the privacy runs were done on evenly split data." : "";
    if (privacyOn()) state.alpha = "iid";
    render();
  });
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
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
  window.addEventListener("scroll", hideTip, { passive: true });
  document.addEventListener("click", (e) => { if (!e.target.closest(".part")) hideTip(); });
  document.querySelectorAll("[data-try]").forEach((b) => b.addEventListener("click", () => {
    [state.algo, state.eps, state.alpha, state.part] = b.dataset.try.split("|");
    note.textContent = "";
    render();
  }));
  renderTable();
  render();
}

fetch("data.json").then((r) => r.json()).then((d) => { DATA = d; setup(); })
  .catch(() => { $("#summary").textContent = "Could not load data.json. Serve this folder over http (for example: python3 -m http.server)."; });
