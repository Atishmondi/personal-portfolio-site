"use strict";
const REPO = "https://github.com/Atishmondi/rental-system";
const CODE_COMMIT = "fc815e2e"; // line numbers below were checked against this commit
const MODES = ["coupled", "modular", "split"];
const MODE_LABEL = { coupled: "A · Coupled", modular: "B · Modular", split: "C · Separated" };
const SCNS = ["normal", "storage_failure", "worker_unavailable", "duplicate", "exit_after_commit", "cancel_during_outage"];
const SCN_LABEL = { normal: "none", storage_failure: "invoice storage", worker_unavailable: "worker down", duplicate: "sent twice", exit_after_commit: "crash after save", cancel_during_outage: "cancel while down" };
const SCN_TEXT = {
  normal: "nothing breaks",
  storage_failure: "invoice storage rejects writes (an injected database trigger), then is fixed",
  worker_unavailable: "the invoice worker is down when the booking is made, then comes back",
  duplicate: "the same request (A, B) or the same invoice event (C) arrives twice",
  exit_after_commit: "the worker saves the invoice, then dies before saying so",
  cancel_during_outage: "the booking is cancelled while the worker is down",
};
const WORKER_ONLY = ["worker_unavailable", "exit_after_commit", "cancel_during_outage"];
const state = { mode: "split", scn: "storage_failure", part: "handoff" };
let DATA = null;

const $ = (s) => document.querySelector(s);
const split = () => state.mode === "split";
const R = (file, a, b, what) => ({ file, a, b, what });
const money = (minor) => (minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });

// ── Every box's spec, formula and source ─────────────────────────────────────
const HANDOFF = {
  coupled: {
    name: "A · coupled", code: "INSERT INTO invoices", sub: "same transaction", plain: "written right away",
    spec: "Architecture A writes the invoice row itself, inline, in the same SQLite transaction as the booking. Either both rows commit or neither does.",
    formula: "BEGIN IMMEDIATE\n  INSERT booking\n  INSERT INTO invoices (id, amount, 'active', 1)\nCOMMIT   -- both or neither",
    refs: [R("rental/app.py", 48, 49, "inline invoice insert"), R("rental/app.py", 68, 69, "cancel: inline void")],
  },
  modular: {
    name: "B · modular", code: "apply_event(db, event)", sub: "module, same transaction", plain: "same moment, own module",
    spec: "Architecture B calls the invoicing module (apply_event) with the booking's open database handle, so the invoice logic has its own boundary but still commits atomically with the booking.",
    formula: "BEGIN IMMEDIATE\n  INSERT booking\n  apply_event(db, {id, amount, 'active', v1})\nCOMMIT   -- both or neither",
    refs: [R("rental/app.py", 50, 51, "calls the module"), R("rental/invoicing.py", 3, 10, "apply_event()")],
  },
  split: {
    name: "C · separated", code: "INSERT INTO outbox", sub: "event, delivered later", plain: "leaves a note for later",
    spec: "Architecture C does not touch invoices at all. It writes the full invoice state as a JSON event into an outbox table, in the same transaction as the booking. The booking is confirmed even if invoicing is down.",
    formula: "BEGIN IMMEDIATE\n  INSERT booking\n  INSERT INTO outbox(payload) VALUES (json(event))\nCOMMIT\nevent = {booking_id, amount_minor, status, version}",
    refs: [R("rental/app.py", 52, 53, "writes the outbox row"), R("rental/app.py", 72, 73, "cancel: void event, version + 1")],
  },
};

const PARTS = {
  request: {
    no: 1, title: "Booking request",
    hover: () => "book(id, item, start, end, rate) · camera · 2026-10-20 → 2026-10-23 · rate \"500\"",
    spec: () => "The caller asks for item \"camera\" from 2026-10-20 to 2026-10-23 at a rate of \"500\" a day, under booking id \"A\". Empty ids are rejected before anything is written." + (state.scn === "duplicate" && !split() ? " In this failure the whole command is sent twice." : ""),
    formula: () => "book(booking_id='A', item='camera',\n     start='2026-10-20', end='2026-10-23', rate='500')",
    refs: () => [R("rental/app.py", 32, 34, "book() and id checks"), R("rental/experiment.py", 19, 20, "the experiment's example booking")],
  },
  price: {
    no: 2, title: "Pricing",
    hover: () => "Rate to integer minor units (no float maths) · × days · optional weekly discount",
    spec: () => "terms() turns the rate into whole minor units (cents) by inspecting its exact decimal digits, refusing fractions of a cent, then multiplies by the number of days. A 10% weekly discount applies only to stays of 7 days or more under the weekly-discount policy, so this 3-day booking costs 150000 minor units (1,500.00).",
    formula: () => "minor = rate × 100        (exact; fractional cents rejected)\namount = minor × days     = 50000 × 3 = 150000\nif policy = weekly-discount and days ≥ 7:\n    amount = (amount × 90 + 50) // 100",
    refs: () => [R("rental/pricing.py", 6, 35, "terms()"), R("rental/pricing.py", 25, 27, "minor units × days"), R("rental/pricing.py", 28, 29, "weekly discount"), R("rental/app.py", 37, 37, "called from book()")],
  },
  booking: {
    no: 3, title: "Booking table",
    hover: () => "BEGIN IMMEDIATE · same id + same terms → returns the old row · overlap → reject · INSERT version 1",
    spec: () => "Every write opens a SQLite transaction with BEGIN IMMEDIATE, which takes the write lock up front. If the id already exists with identical terms, the old booking is returned (a safe retry); different terms are rejected. A confirmed booking for the same item with overlapping dates is rejected. Otherwise the booking is inserted at version 1.",
    formula: () => "BEGIN IMMEDIATE\nif exists(id): same terms → return old row, else reject\nif item booked where start < end' and end > start': reject\nINSERT booking(..., status='confirmed', version=1)",
    refs: () => [R("rental/storage.py", 10, 23, "connect(): BEGIN IMMEDIATE, commit or rollback"), R("rental/app.py", 38, 45, "idempotent replay, overlap, insert"), R("rental/storage.py", 31, 34, "bookings schema")],
  },
  handoff: {
    no: 4, title: "Invoice handoff",
    hover: () => `${HANDOFF[state.mode].name}: ${HANDOFF[state.mode].code} (${HANDOFF[state.mode].sub})`,
    spec: () => HANDOFF[state.mode].spec,
    formula: () => HANDOFF[state.mode].formula,
    refs: () => [...HANDOFF[state.mode].refs, R("rental/app.py", 46, 53, "the three-way switch")],
  },
  outbox: {
    no: 5, title: "Outbox and dispatcher",
    hover: () => (split() ? "Undelivered outbox rows, sent in id order; stops at the first failure and keeps the rest pending" : "Off: A and B have no outbox"),
    spec: () => "The dispatcher reads every outbox row with delivered = 0, in order, and hands each to the worker. If a delivery fails it stops, so later events never overtake earlier ones; the row stays pending and the next dispatch retries it. It holds the booking database's write lock while it runs, so dispatch briefly blocks new bookings." + (split() ? "" : " It is OFF right now: A and B write the invoice directly."),
    formula: () => "for row in outbox where delivered = 0 order by id:\n    ok = deliver(row.payload)\n    if not ok: failures += 1; stop\n    mark row delivered = 1\nreturn delivered, failures, pending",
    refs: () => [R("rental/transport.py", 18, 39, "dispatch()"), R("rental/transport.py", 21, 23, "holds the write lock"), R("rental/storage.py", 36, 38, "outbox schema")],
  },
  worker: {
    no: 6, title: "Invoice worker",
    hover: () => (split() ? "Separate Python process · reads one event on stdin · commits · exit 0 = acknowledged" : "Off: A and B have no separate worker"),
    spec: () => "Each delivery starts a separate Python process (timeout 15 s) that reads one event from stdin, applies it to invoice.sqlite and commits. Only a clean exit 0 counts as an acknowledgement, so delivery is at-least-once: if the worker dies after committing (exit 75 in the crash test), the event is sent again and the version check makes the replay harmless." + (split() ? "" : " It is OFF right now: A and B write the invoice in-process."),
    formula: () => "event = json(stdin)\nBEGIN IMMEDIATE; apply_event(event); COMMIT\nexit 0   → dispatcher marks delivered\nno exit 0 → stays pending → redelivered",
    refs: () => [R("rental/transport.py", 9, 15, "deliver(): subprocess, 15 s timeout"), R("rental/worker.py", 10, 19, "worker main()"), R("rental/worker.py", 17, 18, "crash test: exit 75 after commit")],
  },
  invoice: {
    no: 7, title: "Invoice table",
    hover: () => `${split() ? "invoice.sqlite (own file)" : "booking.sqlite (same file as bookings)"} · upsert keyed by booking id · only a higher version overwrites`,
    spec: () => `One invoice row per booking, amount in integer minor units. ${split() ? "In C it lives in its own file, invoice.sqlite, written only by the worker." : "In A and B it lives in booking.sqlite next to the bookings."} B and C write it through apply_event, an upsert that only replaces a row when the incoming version is higher, so a replayed or late event can never roll an invoice back (a cancel is version 2, status void).`,
    formula: () => "INSERT INTO invoices VALUES (id, amount, status, version)\nON CONFLICT(booking_id) DO UPDATE\n  SET status = new.status, version = new.version\n  WHERE new.version > invoices.version",
    refs: () => [R("rental/invoicing.py", 3, 10, "apply_event(): versioned upsert"), R("rental/storage.py", 5, 7, "invoices schema"), R("rental/app.py", 18, 25, "C refuses to recreate a missing invoice.sqlite")],
  },
  result: {
    no: 8, title: "Checked result",
    hover: () => "Pass = nothing pending, one booking, and exactly one invoice: A, 150000, active v1 (void v2 if cancelled)",
    spec: () => "After the fault is removed and recovery runs (the caller retries in A and B, the dispatcher runs again in C), the experiment checks the end state. It passes only with no pending events, exactly one booking, and exactly the expected invoice. Each architecture and failure ran 3 times.",
    formula: () => "passed = initial state as expected\n     ∧ pending = 0 ∧ bookings = 1\n     ∧ invoices = [(A, 150000, active, v1)]   -- (void, v2) if cancelled",
    refs: () => [R("rental/experiment.py", 28, 32, "_correct()"), R("rental/experiment.py", 35, 104, "_scenario(): inject, recover, check"), R("rental/app.py", 82, 94, "snapshot()")],
  },
};

// Plain-English version of every box, shown in the simple view.
const PLAIN = {
  request: { title: "Someone books a camera", text: () => "A customer wants the camera for 3 days, at 500 a day." },
  price: { title: "Work out the price", text: () => "3 days × 500 = 1,500.00. Money is counted in whole cents, never with rounding-prone decimals." },
  booking: { title: "Write the booking down", text: () => "The booking goes into the shop's book. The same request twice gives the same answer; a clash with another booking is refused." },
  handoff: { title: "Make the invoice", text: () => ({ coupled: "Design A writes the invoice at the very same moment, in the same book.", modular: "Design B asks a separate invoice module, but still at the very same moment.", split: "Design C just leaves a note saying \"invoice this\", to be handled later." })[state.mode] },
  outbox: { title: "The note box", text: () => (split() ? "Notes wait here until the invoice helper confirms each one. Nothing is lost if the helper is down." : "Not used by this design.") },
  worker: { title: "The invoice helper", text: () => (split() ? "A separate little program picks up each note and writes the invoice." : "Not used by this design.") },
  invoice: { title: "The invoice drawer", text: () => "One invoice per booking. An older note can never overwrite a newer one." },
  result: { title: "Did it work?", text: () => "After the problem is fixed, is there exactly one booking and exactly one correct invoice?" },
};

const simple = () => document.body.classList.contains("simple");
const val = (f) => (typeof f === "function" ? f() : f);
const runKey = (m = state.mode, s = state.scn) => `${m}|${s}`;
const run = (k = runKey()) => DATA.runs[k] || { status: "missing" };
const link = (r) => `${REPO}/blob/${CODE_COMMIT}/${r.file}#L${r.a}${r.b !== r.a ? "-L" + r.b : ""}`;
const refText = (r) => `${r.file}:${r.a}${r.b !== r.a ? "–" + r.b : ""}`;
const faultPart = () => ({ storage_failure: "invoice", worker_unavailable: "worker", exit_after_commit: "worker", cancel_during_outage: "worker", duplicate: split() ? "worker" : "request" })[state.scn];
const kept = (r) => (r.before.bookings ? (state.scn === "cancel_during_outage" ? "kept, then cancelled" : "kept") : "rejected");

// ── Chart: median recovery time per architecture for this failure ───────────
function drawChart() {
  const W = 440, H = 210, L = 110, Rt = 60, T = 18, B = 34, bh = 30;
  const rows = MODES.map((m) => [m, run(runKey(m))]);
  const max = Math.max(1, ...rows.filter(([, r]) => r.status === "final").map(([, r]) => Math.max(...r.recovery_ms)));
  const X = (v) => L + v / max * (W - L - Rt);
  let s = `<title id="chart-t">Recovery time by architecture, ${SCN_LABEL[state.scn]}</title>`;
  rows.forEach(([m, r], i) => {
    const y = T + i * (bh + 22);
    s += `<text class="axis" x="${L - 10}" y="${y + bh / 2 + 4}" text-anchor="end">${MODE_LABEL[m]}</text>`;
    if (r.status !== "final") { s += `<text class="pending-mark" x="${L}" y="${y + bh / 2 + 4}">${r.status === "n/a" ? "not applicable: no worker" : "pending rerun"}</text>`; return; }
    s += `<rect class="${m === state.mode ? "cur-bar" : "base-bar"}" x="${L}" y="${y}" width="${Math.max(2, X(r.recovery_ms_median) - L)}" height="${bh}"/>`;
    s += r.recovery_ms.map((v) => `<line class="rep" x1="${X(v)}" x2="${X(v)}" y1="${y - 3}" y2="${y + bh + 3}"/>`).join("");
    s += `<text class="axis" x="${X(r.recovery_ms_median) + 8}" y="${y + bh / 2 + 4}">${r.recovery_ms_median} ms</text>`;
  });
  s += `<text class="axis" x="${W - Rt}" y="${H - 8}" text-anchor="end">recovery time, ms (median of 3; ticks = each run)</text>`;
  $("#chart").innerHTML = s;
  $("#ceiling").textContent = "Time from removing the fault to a correct state. C pays for starting a worker process (about 28 ms per delivery here); A and B just retry in-process. These include process start-up on one laptop: the project states they are not a speed ranking.";
}

// ── Render ───────────────────────────────────────────────────────────────────
function settingText() { return `${MODE_LABEL[state.mode]}, failure: ${SCN_LABEL[state.scn]}`; }

function render() {
  const ho = HANDOFF[state.mode];
  document.querySelectorAll(".dp").forEach((g) => g.classList.toggle("off", !split()));
  document.querySelectorAll(".part").forEach((g) => g.classList.toggle("fault", g.dataset.part === faultPart()));
  $("#dim-one").style.display = split() ? "none" : "";
  $("#dim-two").style.display = split() ? "" : "none";
  $("#flow-split").style.display = split() ? "" : "none";
  $("#flow-direct").style.display = $("#direct-note").style.display = split() ? "none" : "";
  $("#loop").setAttribute("d", split() ? "M1107 395V425H797V287" : "M1107 395V425H80V282");
  $("#loop-note").textContent = split() ? "ON FAILURE: ROW STAYS PENDING, DISPATCH RETRIES" : "ON FAILURE: WHOLE COMMAND ROLLS BACK, CALLER RETRIES";
  $("#loop-plain").textContent = split() ? "if invoicing fails, the note is simply sent again" : "if invoicing fails, the whole booking is refused and retried";
  $("#tx-note").textContent = split() ? "COMMITS: BOOKING + OUTBOX ROW" : "COMMITS: BOOKING + INVOICE";
  $("#tx-plain").textContent = split() ? "booking + note saved together" : "booking + invoice saved together";
  $("#ho-name").textContent = ho.name; $("#ho-code").textContent = ho.code; $("#ho-sub").textContent = ho.sub; $("#ho-plain").textContent = ho.plain;
  $("#inv-file").textContent = split() ? "invoice.sqlite" : "booking.sqlite";
  $("#inv-plain").textContent = split() ? "its own file" : "same book as bookings";
  $("#worker-fault").textContent = { worker_unavailable: "fault: down", exit_after_commit: "fault: dies after save", cancel_during_outage: "fault: down", duplicate: "fault: event sent twice" }[state.scn] || "";

  const r = run(), final = r.status === "final";
  $("#res-big").textContent = final ? `${r.passed}/${r.repeats}` : "n/a";
  $("#res-sub").textContent = final ? "runs passed" : "no worker here";
  $("#res-plain").textContent = final ? (r.passed === r.repeats ? "all correct" : "some failed") : "can't happen here";
  $("#r-pass").textContent = final ? `${r.passed} of ${r.repeats}` : "not applicable";
  $("#r-kept").textContent = final ? kept(r) : "—";
  $("#r-pending").textContent = final ? `${r.before.pending} event${r.before.pending === 1 ? "" : "s"}` : "—";
  $("#r-inv").textContent = final ? `${r.after.invoices.join(", ")} · ${money(r.amount_minor)}` : "—";
  document.querySelectorAll(".v").forEach((el) => el.classList.toggle("pending", /pending|not applicable/.test(el.textContent)));
  $("#summary").textContent = final
    ? `${settingText()}: ${SCN_TEXT[state.scn]}. During the fault the booking was ${kept(r)}${r.before.pending ? ` and ${r.before.pending} invoice event${r.before.pending > 1 ? "s" : ""} waited in the outbox` : ""}. After recovery: ${r.after.invoices.join(", ")} invoice, nothing pending. ${r.passed} of ${r.repeats} runs passed.`
    : `${settingText()}: not applicable. ${r.reason || "This setting has no recorded run."}.`;
  drawChart();
  renderDetail();
  renderTextSteps();
  document.querySelectorAll("#arch input").forEach((i) => (i.checked = i.value === state.mode));
  document.querySelectorAll("#scn input").forEach((i) => (i.checked = i.value === state.scn));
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
  const rows = SCNS.flatMap((s) => MODES.map((m) => [s, m, run(runKey(m, s))]));
  $("#tv-table").insertAdjacentHTML("beforeend", "<thead><tr><th scope=col>Failure</th><th scope=col>Architecture</th><th scope=col>Passed</th><th scope=col>Booking during fault</th><th scope=col>Pending events</th><th scope=col>Invoice after</th><th scope=col>Median recovery</th></tr></thead><tbody>"
    + rows.map(([s, m, r]) => {
      const f = r.status === "final", na = r.status === "n/a" ? "not applicable" : "pending rerun";
      const k = f ? (r.before.bookings ? (s === "cancel_during_outage" ? "kept, then cancelled" : "kept") : "rejected") : "—";
      return `<tr><td>${SCN_LABEL[s]}</td><td>${MODE_LABEL[m]}</td><td>${f ? `${r.passed}/${r.repeats}` : na}</td><td>${k}</td><td>${f ? r.before.pending : "—"}</td><td>${f ? r.after.invoices.join(", ") : "—"}</td><td>${f ? r.recovery_ms_median + " ms" : "—"}</td></tr>`;
    }).join("") + "</tbody>");
}

function renderConclusions() {
  const p = DATA.pricing, c = DATA.change_study, mg = DATA.migration;
  const same = (o, f) => MODES.every((m) => JSON.stringify(f(o[m])) === JSON.stringify(f(o.coupled)));
  $("#concl").innerHTML = [
    "Recommended default for this small case: <strong>B, modular</strong>. It gives invoicing a clear boundary and keeps the booking and invoice in one atomic write. C is worth it only if taking bookings during an invoicing outage matters more than pending states, retries and running another process; the project notes that business priority was not established with a real organisation.",
    c && `Adding the weekly discount changed ${same(c, (x) => [x.files, x.added])  ? `${c.coupled.added} lines in ${c.coupled.files.join(", ")} in all three` : "different code per architecture"}, because they share one pricing module. The project says this is a behaviour check, not a maintainability measurement.`,
    p && `After that change a historical 7-day booking keeps its ${money(p.coupled.historical)} invoice and a new one costs ${money(p.coupled.new)}${same(p, (x) => x) ? ", identically in A, B and C" : ""}.`,
    mg && `Migrating live data from ${MODE_LABEL[mg.source_mode]} to ${MODE_LABEL[mg.target_mode]} preserved all ${mg.invoices} invoice rows: ${mg.preserved}. One populated migration; the failure paths are covered by the test suite.`,
    "Limits: one machine, SQLite, synthetic data, one dispatcher, no network partitions. Pass counts are correctness checks, not reliability rates.",
  ].filter(Boolean).map((t) => `<li>${t}</li>`).join("");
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
  $("#arch").innerHTML = MODES.map((m) => `<label><input type="radio" name="mode" value="${m}"><span>${MODE_LABEL[m]}</span></label>`).join("");
  $("#scn").innerHTML = SCNS.map((s) => `<label><input type="radio" name="scn" value="${s}"><span>${SCN_LABEL[s]}</span></label>`).join("");
  $("#commit").innerHTML = `<a href="${REPO}/tree/${CODE_COMMIT}">${CODE_COMMIT}</a>`;
  const note = $("#combo-note");
  // A and B have no separate worker, so worker faults were only run on C
  $("#arch").addEventListener("change", (e) => {
    state.mode = e.target.value;
    note.textContent = !split() && WORKER_ONLY.includes(state.scn) ? `Failure set back to "none": ${MODE_LABEL[state.mode]} has no separate worker, so that fault was only run on C.` : "";
    if (!split() && WORKER_ONLY.includes(state.scn)) state.scn = "normal";
    render();
  });
  $("#scn").addEventListener("change", (e) => {
    state.scn = e.target.value;
    note.textContent = !split() && WORKER_ONLY.includes(state.scn) ? "Architecture switched to C: only C has a separate worker for this fault to hit." : "";
    if (WORKER_ONLY.includes(state.scn)) state.mode = "split";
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
    [state.mode, state.scn, state.part] = b.dataset.try.split("|");
    note.textContent = "";
    render();
  }));
  renderTable();
  renderConclusions();
  render();
}

fetch("data.json?v=2").then((r) => r.json()).then((d) => { DATA = d; setup(); })
  .catch(() => { $("#summary").textContent = "Could not load data.json. Serve this folder over http (for example: python3 serve.py)."; });
