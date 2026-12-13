"use strict";
let REPO = "https://github.com/Atishmondi/p2p-conformance-experiment", CODE_COMMIT = "55216cb6";
const RULES = ["R1", "R2", "R3", "R4", "R5"];
const TRACKS = { r1: "Lab, round 1", r2: "Lab, round 2 (fixed)", field: "Real company" };
const SCENS = {
  r1: { S1: "S1 clean", S2: "S2 late delivery", S3: "S3 bill first", S4: "S4 over-billed", S5: "S5 slow approval", S6: "S6 changed order" },
  r2: { S3R: "S3R billing block", S4R: "S4R quantity cap", S6R: "S6R re-approval" },
  field: { overall: "all cases", "2way": "2-way match", after: "invoice after receipt", before: "invoice before receipt" },
};
const SCEN_PLAIN = {
  S1: "a clean purchase, done by the book", S2: "the goods arrive 3 days late", S3: "the bill is booked before the goods arrive",
  S4: "the supplier bills for more than was delivered", S5: "the approval takes 2 extra days", S6: "the order is changed after approval, with no new approval",
  S3R: "the fix for S3: bills are blocked until the goods arrive", S4R: "the fix for S4: the bill is capped at the delivered quantity",
  S6R: "the fix for S6: any change sends the order back for approval",
  overall: "all 251,734 purchases of a real multinational (BPI Challenge 2019)", "2way": "real purchases with no goods-receipt step (2-way match)",
  after: "real purchases where the invoice must wait for the goods (3-way, invoice after receipt)", before: "real purchases where the invoice may come first (3-way, invoice before receipt)",
};
const FIX = { S3: "S3R", S4: "S4R", S6: "S6R" };
const TRACKS_PLAIN = { r1: "Practice run", r2: "Practice run, fixed", field: "A real company" };
const SCENS_PLAIN = {
  S1: "All good", S2: "Late delivery", S3: "Billed before delivery", S4: "Billed too much", S5: "Slow approval", S6: "Changed after approval",
  S3R: "Fix: hold the bill", S4R: "Fix: cap the bill", S6R: "Fix: approve again",
  overall: "All purchases", "2way": "No delivery check", after: "Bill must wait", before: "Bill may come first",
};
const RULE_SHORT = { lab: { R1: "Approve first", R2: "Goods first", R3: "Right amount", R4: "Re-approve", R5: "Bill first" },
  field: { R1: "Order first", R2: "Goods first", R3: "Within order", R4: "No edits", R5: "Bill first" } };
const ACT_PLAIN = { REQ: "Ask", APPR: "Approve", PO: "Order", GR: "Receive", INV: "Bill", PAY: "Pay", MOD: "Change", "RE-APPR": "Approve", "PO ITEM": "Order", "INV REC": "Bill", CLEAR: "Pay" };
const scenName = (s = state.scen, t = state.track) => (simple() ? SCENS_PLAIN[s] : SCENS[t][s]);
const ruleShort = (r = state.rule) => RULE_SHORT[isField() ? "field" : "lab"][r];
const FIX_NAME = { S3R: "billing block", S4R: "quantity cap", S6R: "re-approval gate" };
const RULE_DEF = {
  lab: { R1: "PO only after approval", R2: "invoice only after receipt", R3: "invoiced qty ≤ received qty", R4: "changed PO needs re-approval", R5: "payment only after invoice" },
  field: { R1: "no vendor invoice before the PO", R2: "invoice only after receipt", R3: "invoice value ≤ PO value + 0.01", R4: "no qty/price change after the PO", R5: "cleared only after invoice receipt" },
};
const RULE_PLAIN = { R1: "nothing is ordered before it is approved", R2: "a bill is only booked after the goods arrive", R3: "nobody is billed for more than was delivered", R4: "a changed order goes back for approval", R5: "nothing is paid before the bill exists" };
const RULE_PLAIN_FIELD = { R1: "the supplier doesn't bill before an order exists", R3: "the bill is no higher than the order", R4: "quantity and price aren't edited after ordering" };
const rulePlain = (r = state.rule) => (isField() && RULE_PLAIN_FIELD[r]) || RULE_PLAIN[r];
const NA_WHY = { "2way|R2": "2-way purchases have no goods-receipt step to compare with", "2way|R3": "2-way purchases have no goods-receipt step to compare with",
  "after|R1": "the 2-way rule R1 is measured on 2-way purchases only", "after|R5": "R5 is reported for all cases and 2-way only", "before|R1": "the 2-way rule R1 is measured on 2-way purchases only",
  "before|R2": "here the invoice is allowed to come first, so R2 does not apply", "before|R5": "R5 is reported for all cases and 2-way only" };

const state = { track: "r1", scen: "S3", rule: "R2", part: "rules" };
let DATA = null;

const $ = (s) => document.querySelector(s);
const pct = (x, d) => (x * 100).toFixed(d ?? (x === 0 || x === 1 ? 0 : x < 0.01 ? 2 : 1)) + "%";
const num = (n) => n.toLocaleString("en-US");
const R = (file, a, b, what) => ({ file, a, b, what });
const simple = () => document.body.classList.contains("simple");
const val = (f) => (typeof f === "function" ? f() : f);
const isField = () => state.track === "field";
const link = (r) => `${REPO}/blob/${CODE_COMMIT}/${r.file}#L${r.a}${r.b !== r.a ? "-L" + r.b : ""}`;
const refText = (r) => `${r.file}:${r.a}${r.b !== r.a ? "-" + r.b : ""}`;
const group = (t = state.track, s = state.scen) => (t === "field" ? DATA.field[s] : DATA.lab[s]);
const cell = (r = state.rule, t = state.track, s = state.scen) => group(t, s).rules[r];
const def = (r = state.rule) => RULE_DEF[isField() ? "field" : "lab"][r];
function wilson(k, n, z = 1.959963984540054) {
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

// ── Code references (commit 55216cb6) ────────────────────────────────────────
const CC = "src/check_conformance.py", BP = "src/analyze_bpic2019.py";
const LAB_RULE_REF = {
  R1: R(CC, 131, 142, "_precedence(approvals, purchase_orders)"), R2: R(CC, 131, 142, "_precedence(receipts, invoices)"),
  R3: R(CC, 175, 193, "_quantity_rule()"), R4: R(CC, 196, 214, "_modification_rule()"), R5: R(CC, 145, 156, "_payment_precedence()"),
};
const FIELD_RULE_REF = { R1: R(BP, 286, 292, "R1 maverick check"), R2: R(BP, 294, 308, "R2 invoice vs goods receipt"),
  R3: R(BP, 309, 318, "R3 invoice value vs PO value"), R4: R(BP, 320, 330, "R4 qty/price change after PO"), R5: R(BP, 331, 346, "R5 clear vs invoice receipt") };
const LOGIC = {
  lab: {
    R1: "violation ⇔ no approval timestamp < PO timestamp\nequal timestamps → None (order unknown)",
    R2: "violation ⇔ no goods receipt timestamp < invoice timestamp\nequal timestamps → None",
    R3: "for each invoice time t:\n  Σ qty_invoiced(≤ t) > Σ qty_received(≤ t)  → violation\n  ties at t that could go either way → None",
    R4: "for each PO Modification m:\n  next PO after m = boundary\n  approval strictly between m and boundary → conforms\n  otherwise → violation",
    R5: "violation ⇔ payment not after its linked invoice\n(no link → compare with every invoice)",
  },
  field: {
    R1: "violation ⇔ ts(Vendor creates invoice) < ts(Create PO Item)\nno vendor invoice → False",
    R2: "applies only to 3-way, invoice-after-GR items\nviolation ⇔ ts(Record Invoice Receipt) < ts(Record Goods Receipt)",
    R3: "applies only to 3-way items\nviolation ⇔ max invoice value > PO value + ε,  ε = 0.01",
    R4: "violation ⇔ Change Quantity or Change Price after Create PO Item\n(approval changes tracked separately, not counted)",
    R5: "violation ⇔ ts(Clear Invoice) < ts(Record Invoice Receipt)\nmissing timestamps → document order",
  },
};

// ── Parts ────────────────────────────────────────────────────────────────────
const PARTS = {
  log: { no: 1, title: "Event log",
    hover: () => isField() ? `BPI Challenge 2019: ${num(DATA.n_events_field)} events after the date filter.` : `Seeded synthetic log, ${state.track === "r1" ? "120 cases, 740 events, seed 42" : "60 cases, 400 events, seed 7"}.`,
    spec: () => isField()
      ? `The public BPI Challenge 2019 log of a multinational's purchasing: ${num(DATA.field.overall.n_cases)} cases and ${num(DATA.n_events_field)} events, kept between 2018-01-01 and 2019-01-27 (327 out-of-range events dropped). Read with a streaming XML parser in constant memory.`
      : `A synthetic log in the minimal event schema: case_id, activity, timestamp, resource, scenario, vendor, po_id and three quantities. ${state.track === "r1" ? "Round 1: six scenarios × 20 cases, 740 events, seed 42." : "Round 2: three redesigned scenarios × 20 cases, 400 events, seed 7."} Waits are drawn from log-normal distributions and rolled past weekends.`,
    formula: () => isField() ? "keep event ⇔ 2018-01-01 ≤ ts ≤ 2019-01-27 23:59:59" : "row = (case_id, activity, timestamp, resource, scenario,\n       vendor, po_id, qty_ordered, qty_received, qty_invoiced)",
    refs: () => isField() ? [R(BP, 78, 80, "date filter and ε"), R(BP, 234, 255, "build_filtered_events()")]
      : state.track === "r1" ? [R("src/generate_log.py", 155, 238, "gen_case(): injects each scenario"), R(CC, 54, 100, "normalize_events(): validates every row")]
      : [R("src/generate_log_r2.py", 130, 192, "gen_case(): redesigned scenarios"), R(CC, 54, 100, "normalize_events(): validates every row")] },
  cases: { no: 2, title: "Cases",
    hover: () => isField() ? "Each box stands for 5% of the cases the rule can check." : "Each box is one purchase (case). Orange: the chosen rule fired.",
    spec: () => isField()
      ? `Events are grouped by case (one purchase-order item). ${SCEN_PLAIN[state.scen]}. Each box in the grid stands for 5% of the cases where ${state.rule} can be checked; orange shows the share that broke it.`
      : `Events are grouped by case_id and sorted by time. ${SCENS[state.track][state.scen]}: 20 cases, each box one case, orange where ${state.rule} returned True.`,
    formula: () => isField() ? "strata: 2-way match · 3-way invoice-after-GR · 3-way invoice-before-GR\n(from item category and GR-based flag)" : "cases = group_by(events, case_id), sorted by timestamp",
    refs: () => isField() ? [R(BP, 153, 207, "stratum helpers: is_two_way(), is_after_gr()"), R(BP, 262, 378, "evaluate_case()")] : [R(CC, 103, 121, "load(): groups events by case")] },
  trace: { no: 3, title: "Trace",
    hover: () => "The order the steps happened in, for a typical case of this scenario.",
    spec: () => `The sequence of activities in a typical case: ${SCEN_PLAIN[state.scen]}. Orange steps are the deviation, green steps are a control added by the redesign.`,
    formula: () => "trace = (activity₁, …, activityₙ) ordered by timestamp",
    refs: () => isField() ? [R(BP, 82, 93, "BPI activity names used")] : [R(CC, 217, 242, "check_case(): splits the trace by activity")] },
  rules: { no: 4, title: () => `Rule ${state.rule}: ${def()}`,
    hover: () => `${state.rule}: ${def()}. Click a rule chip to switch rule.`,
    spec: () => `${state.rule} checks: ${def()}.` + (isField() && ["R1", "R3", "R4"].includes(state.rule) ? " In the field log this rule is a proxy built from BPI activities, so it is not the exact lab test." : ""),
    formula: () => LOGIC[isField() ? "field" : "lab"][state.rule],
    refs: () => [isField() ? FIELD_RULE_REF[state.rule] : LAB_RULE_REF[state.rule]] },
  verdict: { no: "·", title: "Three-valued verdict",
    hover: () => "True = broken, False = fine, None = the log can't tell.",
    spec: () => "Each rule returns True (violation), False (conforms) or None (evidence missing, or two events share a timestamp so their order is unknown). Only True counts as a violation; None is never guessed either way.",
    formula: () => "case result = True if any check is True\n            = None if any check is None (and none True)\n            = False otherwise",
    refs: () => [R(CC, 124, 128, "_combine()")] },
  result: { no: 5, title: "Result",
    hover: () => "How many cases broke the rule, with a 95% range.",
    spec: () => isField()
      ? "Rate = cases where the rule is True ÷ cases where it can be checked. The 95% range is a Wilson interval. A rate this low on a quarter-million cases is a real signal, not noise."
      : "Rate = cases where the rule is True ÷ 20. The scenario was built to break exactly one rule, so a working checker shows 20/20 for that rule and 0/20 for the rest.",
    formula: () => "rate = k / n\n95% Wilson: (p + z²/2n ± z·√(p(1−p)/n + z²/4n²)) / (1 + z²/n),  z = 1.96",
    refs: () => [R("src/evaluate.py", 24, 33, "wilson_ci()"), R("src/evaluate.py", 147, 193, "evaluate()"), R(CC, 256, 297, "write_results()")] },
  redesign: { no: 6, title: () => "Redesign" + (FIX_NAME[state.scen] ? ": " + FIX_NAME[state.scen] : ""),
    hover: () => state.track === "r2" ? `${state.scen}: ${FIX_NAME[state.scen]}. Same scenario, process changed.` : "Off. Pick “Lab, round 2” to see the fixes.",
    spec: () => {
      const e = DATA.evaluation;
      return `Round 2 changes the process for the three broken scenarios: a billing block until goods arrive (S3R), a bill capped at the received quantity (S4R), and a re-approval gate after any change (S6R). Violations went from 60/60 to 0/60 (χ² = ${e.chi2.toFixed(0)}, Fisher p = ${e.fisher_p.toExponential(1)}). This holds in the lab only: whether it works inside a real ERP (H8) is still untested.`;
    },
    formula: () => "S3R: invoice blocked until goods receipt\nS4R: qty_invoiced = min(qty_invoiced, qty_received)\nS6R: Modification → Re-approval → PO",
    refs: () => [R("src/generate_log_r2.py", 145, 174, "S6R re-approval path"), R("src/generate_log_r2.py", 175, 192, "S3R / S4R capped path"), R("src/evaluate.py", 147, 193, "pre/post test")] },
};
const PLAIN = {
  log: { title: "The records", text: () => isField() ? `A real company's purchasing records: ${num(DATA.n_events_field)} logged steps.` : "Made-up but realistic purchasing records, built so we know exactly which rule each purchase breaks." },
  cases: { title: "Purchases", text: () => isField() ? "Each box is 5% of the purchases this rule can be checked on. Orange = broke it." : "Each box is one purchase. Orange = it broke the rule you picked." },
  trace: { title: "What happened", text: () => `The steps of one purchase, in order: ${SCEN_PLAIN[state.scen]}.` },
  rules: { title: () => `Rule: ${ruleShort()}`, text: () => `Checks that ${rulePlain()}. Tap another rule in the diagram to switch.` },
  verdict: { title: "Yes, no, or can't tell", text: () => "If the records don't show enough to decide, the checker says “can't tell” instead of guessing." },
  result: { title: "Result", text: () => "How many purchases broke the rule." },
  redesign: { title: "The fix", text: () => "Change the process so the mistake can't happen, then run the same test again." },
};

// ── Diagram pieces ───────────────────────────────────────────────────────────
function chainSpec() {
  const base = ["REQ", "APPR", "PO", "GR", "INV", "PAY"], s = state.scen;
  const m = (arr, dev = {}, gate = {}) => arr.map((a, i) => ({ a, dev: dev[i], gate: gate[i] }));
  switch (s) {
    case "S2": return [m(base, { 3: 1 }), "goods receipt +3 days"];
    case "S3": return [m(["REQ", "APPR", "PO", "INV", "GR", "PAY"], { 3: 1, 4: 1 }), "invoice booked before receipt"];
    case "S4": return [m(base, { 4: 1 }), "qty invoiced > qty received"];
    case "S5": return [m(base, { 1: 1 }), "approval +2 days"];
    case "S6": return [m(["REQ", "APPR", "MOD", "PO", "GR", "INV", "PAY"], { 2: 1 }), "changed after approval, no re-approval"];
    case "S3R": return [m(base, {}, { 4: 1 }), "invoice blocked until receipt"];
    case "S4R": return [m(base, {}, { 4: 1 }), "invoice capped at qty received"];
    case "S6R": return [m(["REQ", "APPR", "MOD", "RE-APPR", "PO", "GR", "INV", "PAY"], {}, { 3: 1 }), "change sends it back for approval"];
    case "overall": return [m(["PO ITEM", "GR", "INV REC", "CLEAR"]), "BPI activity names (simplified)"];
    case "2way": return [m(["PO ITEM", "INV REC", "CLEAR"]), "no goods-receipt step"];
    case "after": return [m(["PO ITEM", "GR", "INV REC", "CLEAR"], {}, { 2: 1 }), "invoice must wait for goods"];
    case "before": return [m(["PO ITEM", "INV REC", "GR", "CLEAR"]), "invoice may come first"];
    default: return [m(base), "normative order, no deviation"];
  }
}
function drawChain() {
  const [steps, note] = chainSpec(), n = steps.length, gap = n > 6 ? 6 : 10, w = (360 - gap * (n - 1)) / n, fs = simple() ? (n > 6 ? 10 : 12) : (n > 6 ? 9 : 10);
  $("#chain").innerHTML = steps.map((st, i) => {
    const x = i * (w + gap);
    return `<g class="act${st.dev ? " dev" : ""}${st.gate ? " gate" : ""}" transform="translate(${x.toFixed(1)} 0)"><rect width="${w.toFixed(1)}" height="30"/>`
      + `<text x="${(w / 2).toFixed(1)}" y="19" font-size="${fs}">${simple() ? ACT_PLAIN[st.a] || st.a : st.a}</text></g>`
      + (i < n - 1 ? `<path class="chain-arr" d="M${(x + w + 1).toFixed(1)} 15H${(x + w + gap - 1).toFixed(1)}" marker-end="url(#arr)"/>` : "");
  }).join("");
  $("#trace-note").textContent = note;
  $("#trace-lp").textContent = { S1: "every step in the right order", S2: "the goods arrive 3 days late", S3: "the bill comes before the goods", S4: "the bill is for more than arrived",
    S5: "approval takes 2 extra days", S6: "the order is changed after approval", S3R: "the bill waits until the goods arrive", S4R: "the bill can't exceed what arrived",
    S6R: "a change sends it back for approval", overall: "the steps as the company records them", "2way": "no delivery step to check against", after: "the bill has to wait for the goods",
    before: "the bill is allowed to come first" }[state.scen];
}
function drawCells() {
  const c = cell();
  let html = "";
  for (let i = 0; i < 20; i++) {
    const x = (i % 4) * 40, y = Math.floor(i / 4) * 28;
    let cls = "na", fill = "";
    if (!isField()) cls = group().cases[i].includes(state.rule) ? "viol" : "ok";
    else if (c) {
      const filled = c.k / c.n * 20 - i;
      if (filled >= 1) cls = "viol";
      else { cls = "ok"; if (filled > 0) fill = `<rect class="part-fill" x="1" y="1" width="${Math.max(1.5, 34 * filled).toFixed(1)}" height="22"/>`; }
    }
    html += `<g class="cell ${cls}" transform="translate(${x} ${y})"><rect class="frame-c" width="36" height="24"/>${fill}</g>`;
  }
  $("#cells").innerHTML = html;
  $("#case-n").textContent = isField() ? (c ? `${num(c.n)} checkable` : `${num(group().n_cases)} cases`) : "20 cases";
  $("#case-p").textContent = isField() ? "one box = 5% of purchases" : "one box = one purchase";
  $("#case-label").textContent = c ? `${num(c.k)} broke ${state.rule}` : `${state.rule} not checkable here`;
  $("#case-lp").textContent = !c ? "this rule can't be checked here" : isField() ? `${pct(c.k / c.n)} broke the rule` : `${c.k} of 20 broke the rule`;
}
function drawChips() {
  $("#chips").innerHTML = RULES.map((r, i) => {
    const c = cell(r), bad = c && c.k > 0, x = i * 72;
    const cnt = !c ? (simple() ? "can't check" : "n/a") : isField() ? pct(c.k / c.n) : `${c.k}/${c.n}`;
    const label = simple() ? ruleShort(r) : r, fsz = simple() ? 10 : 11;
    return `<g class="chip${r === state.rule ? " on" : ""}${bad ? " bad" : ""}${c ? "" : " na"}" data-rule="${r}" transform="translate(${x} 0)" aria-hidden="true">`
      + `<rect width="70" height="42"/><text x="35" y="18" font-size="${fsz}">${label}</text><text class="cnt" x="35" y="34">${cnt}</text></g>`;
  }).join("");
  $("#rule-def").textContent = def();
  $("#rule-lp").textContent = "The rule: " + rulePlain() + ".";
}

// ── Chart: share of cases breaking each rule ─────────────────────────────────
function drawChart() {
  const W = 440, H = 210, L = simple() ? 96 : 40, Rt = 70, T = 10, rowH = 36;
  let s = `<title id="chart-t">Share of cases breaking each rule</title>`;
  for (const v of [0, 0.5, 1]) { const x = L + v * (W - L - Rt); s += `<line class="grid" x1="${x}" x2="${x}" y1="${T}" y2="${T + rowH * 5}"/><text class="axis" x="${x}" y="${H - 8}" text-anchor="middle">${v * 100}%</text>`; }
  RULES.forEach((r, i) => {
    const c = cell(r), y = T + i * rowH + 8;
    s += `<text class="axis" x="${L - 8}" y="${y + 13}" text-anchor="end">${simple() ? ruleShort(r) : r}</text>`;
    if (!c) { s += `<text class="axis" x="${L + 4}" y="${y + 13}">can't check here</text>`; return; }
    const p = c.k / c.n, w = Math.max(p > 0 ? 2 : 0, p * (W - L - Rt));
    s += `<rect class="bar${r === state.rule ? " cur" : ""}" x="${L}" y="${y}" width="${w.toFixed(1)}" height="18"/><text class="axis" x="${L + w + 6}" y="${y + 13}">${pct(p)}</text>`;
  });
  $("#chart").innerHTML = s;
  $("#ceiling").textContent = isField()
    ? (simple() ? "How often each rule was broken in this group. Orange is the rule you picked." : "Share of checkable cases breaking each rule in this group. Orange: the rule you picked.")
    : (simple() ? "How often each rule was broken in these 20 purchases. Orange is the rule you picked. Each practice case was built to break one rule at most." : "Share of the 20 cases breaking each rule. Orange: the rule you picked. Each lab scenario was built to break at most one rule.");
}

// ── Render ───────────────────────────────────────────────────────────────────
const settingText = () => `${TRACKS[state.track]} · ${SCENS[state.track][state.scen]} · ${state.rule}`;
function summary() {
  const c = cell(), g = group();
  if (!c) return simple() ? `This rule can't be checked here: ${NA_WHY[state.scen + "|" + state.rule] || "the steps it looks at are not recorded"}.` : `${state.rule} can't be checked in this group: ${NA_WHY[state.scen + "|" + state.rule] || "the rule's steps are not recorded here"}.`;
  const p = c.k / c.n, what = simple() ? rulePlain() : def();
  if (simple()) return plainSummary(c, g, p);
  if (!isField()) {
    const tail = state.track === "r2" ? ` After the ${FIX_NAME[state.scen]}, ${pct(g.conformance)} of these purchases follow every rule.`
      : c.k === 20 ? " Every case was flagged, exactly as the scenario was built." : c.k === 0 ? ` Correct: ${state.scen} does not break this rule${g.conformance === 1 ? ", and no false alarms on any rule" : ""}.` : "";
    return `${SCENS.r1[state.scen] || SCENS.r2[state.scen]}: rule ${state.rule} (${what}) broke in ${c.k} of ${c.n} purchases (${pct(p)}).${tail}`;
  }
  const extra = state.scen === "2way" && state.rule === "R1" ? " The lab had no 2-way purchases to compare with; in the real company, buying before the order is the norm here."
    : state.scen === "after" && state.rule === "R2" ? " The lab's S3 problem doesn't happen in the real company: the system already blocks it."
    : state.scen === "after" && state.rule === "R3" ? " About 1 in 7 is a small routine difference, so a zero-tolerance lab rule would flag normal business." : "";
  return `${num(c.k)} of ${num(c.n)} real purchases (${pct(p)}) broke ${state.rule}: ${what}.${extra}`;
}
function plainSummary(c, g, p) {
  if (!isField()) {
    const head = c.k === c.n ? `All ${c.n} purchases broke the rule.` : c.k === 0 ? `None of the ${c.n} purchases broke the rule.` : `${c.k} of ${c.n} purchases broke the rule.`;
    const why = state.track === "r2" ? ` After the fix, every one of them follows every rule.`
      : c.k === c.n ? " That is exactly what should happen: the mistake was planted in every one, and the checker found them all."
      : g.conformance === 1 ? " Correct: nothing was planted that breaks this rule, so a good checker stays quiet." : ` This rule isn't the one being tested here, so quiet is correct.`;
    return head + why;
  }
  const head = `${num(c.k)} of ${num(c.n)} real purchases broke the rule (${pct(p)}).`;
  const why = state.scen === "2way" && state.rule === "R1" ? " The supplier billed before the order was filed more than half the time, which looks like how this kind of purchase normally runs rather than one-off slips."
    : state.scen === "after" && state.rule === "R2" ? " The company's software already stops this, so the practice run's mistake doesn't happen here."
    : state.scen === "after" && state.rule === "R3" ? " About 1 in 7 bills is a little off from the order, usually a routine difference, so a rule with zero tolerance would flag normal business."
    : p === 0 ? " It never happened here." : p < 0.01 ? " It is rare here." : "";
  return head + why;
}
function render() {
  const c = cell(), g = group(), field = isField(), fixOn = state.track === "r2";
  $("#track").innerHTML = Object.keys(TRACKS).map((k) => `<label><input type="radio" name="track" value="${k}"${k === state.track ? " checked" : ""}><span>${simple() ? TRACKS_PLAIN[k] : TRACKS[k]}</span></label>`).join("");
  $("#rule").innerHTML = RULES.map((r) => `<label><input type="radio" name="rule" value="${r}"${r === state.rule ? " checked" : ""}><span>${simple() ? ruleShort(r) : r}</span></label>`).join("");
  $("#scen").innerHTML = Object.entries(SCENS[state.track]).map(([k, l]) => `<label><input type="radio" name="scen" value="${k}"${k === state.scen ? " checked" : ""}><span>${simple() ? SCENS_PLAIN[k] : l}</span></label>`).join("");
  $("#scen-legend").innerHTML = simple() ? (field ? "Which purchases" : state.track === "r2" ? "Which fix" : "What goes wrong") : field ? "Group" : 'Scenario <span class="hint">injected deviation</span>';
  const T = simple() ? { log: "RECORDS", cases: "PURCHASES", trace: "WHAT HAPPENED", rules: "THE RULES", rd: "THE FIX" } : { log: "EVENT LOG", cases: "CASES", trace: "TRACE", rules: "5 RULES", rd: "REDESIGN" };
  $("#log-t").textContent = T.log; $("#cases-t").textContent = T.cases; $("#trace-t").textContent = T.trace; $("#rules-t").textContent = T.rules; $("#rd-t").textContent = T.rd;
  $("#log-src").textContent = field ? "BPI Challenge 2019" : state.track === "r1" ? "synthetic, seed 42" : "synthetic, seed 7";
  $("#dim-log").textContent = field ? `${(DATA.n_events_field / 1e6).toFixed(1)}M EVENTS` : state.track === "r1" ? "740 EVENTS" : "400 EVENTS";
  drawCells(); drawChain(); drawChips(); drawChart();
  $("#res-big").textContent = c ? pct(c.k / c.n) : "can't check";
  $("#res-sub").textContent = c ? `broke ${state.rule}` : "not checkable";
  $("#res-k").textContent = c ? `${num(c.k)} / ${num(c.n)}` : "";
  $("#res-conf").textContent = field ? `${num(g.n_cases)} cases in group` : `all rules: ${pct(g.conformance)} clean`;
  $("#res-p").textContent = field ? `${num(g.n_cases)} purchases` : g.conformance ? `${pct(g.conformance)} follow every rule` : "none follow every rule";
  const rd = document.querySelector('[data-part="redesign"]');
  rd.classList.toggle("off", !fixOn);
  const fx = fixOn ? state.scen : FIX[state.scen];
  $("#rd-name").textContent = fx ? `${fx}: ${FIX_NAME[fx]}` : field ? "untested in ERP" : "no fix needed";
  $("#rd-sub").textContent = fixOn ? "60/60 → 0/60" : ""; $("#rd-p").textContent = fixOn ? "mistake blocked" : "";
  $("#r-rate").textContent = c ? pct(c.k / c.n) : "can't check";
  $("#r-k").textContent = c ? `${num(c.k)} of ${num(c.n)}` : "";
  $("#r-ci").textContent = c ? wilson(c.k, c.n).map((x) => pct(x, c.n > 1000 ? 2 : 0)).join(" to ") : "";
  $("#r-rate-k").textContent = simple() ? "Broke the rule" : "Rule broken in"; $("#r-k-k").textContent = simple() ? "Purchases" : "Cases"; $("#r-ci-k").textContent = simple() ? "Likely true range" : "95% range";
  $("#r-ci").style.fontSize = c && c.n > 1000 ? "24px" : "";
  $("#r-conf-k").textContent = field ? (simple() ? "Purchases in group" : "Cases in group") : "Follow every rule";
  $("#r-conf").textContent = field ? num(g.n_cases) : pct(g.conformance);
  $("#summary").textContent = summary();
  renderDetail(); renderTextSteps();
}
function renderDetail() {
  const p = PARTS[state.part], pl = PLAIN[state.part];
  $("#d-no").textContent = typeof p.no === "number" ? (simple() ? "Step " : "Part ") + p.no : "Note";
  $("#d-title").textContent = simple() ? val(pl.title) : val(p.title);
  $("#d-spec").textContent = simple() ? pl.text() : p.spec();
  $("#d-formula").textContent = p.formula();
  $("#d-refs").innerHTML = p.refs().map((r) => `<li><a href="${link(r)}" target="_blank" rel="noopener"><code>${refText(r)}</code></a> ${r.what}</li>`).join("");
  document.querySelectorAll(".part").forEach((g) => {
    const q = PARTS[g.dataset.part];
    g.classList.toggle("active", g.dataset.part === state.part);
    g.setAttribute("aria-label", `${val(q.title)}. Show logic and code.`);
  });
}
function renderTextSteps() {
  $("#tv-steps").innerHTML = Object.values(PARTS).map((p) =>
    `<li><strong>${val(p.title)}.</strong> ${p.spec()} <span class="tv-f">Logic: ${p.formula().replace(/\n/g, "; ")}.</span> Code: ${p.refs().map(refText).join(", ")}.</li>`).join("")
    + `<li><strong>Result for ${settingText()}.</strong> ${$("#summary").textContent}</li>`;
}
function renderTable() {
  const fmt = (c) => !c ? "can't check" : c.n > 100 ? `${num(c.k)} / ${num(c.n)} (${pct(c.k / c.n)})` : `${c.k} / ${c.n}`;
  const row = (name, g) => `<tr><td>${name}</td>${RULES.map((r) => `<td>${fmt(g.rules[r])}</td>`).join("")}</tr>`;
  $("#tv-table").insertAdjacentHTML("beforeend", `<thead><tr><th scope=col>Group</th>${RULES.map((r) => `<th scope=col>${r}</th>`).join("")}</tr></thead><tbody>`
    + Object.keys(SCENS.r1).map((s) => row("Lab · " + SCENS.r1[s], DATA.lab[s])).join("")
    + Object.keys(SCENS.r2).map((s) => row("Lab fixed · " + SCENS.r2[s], DATA.lab[s])).join("")
    + Object.keys(SCENS.field).map((s) => row("Field · " + SCENS.field[s], DATA.field[s])).join("") + "</tbody>");
  $("#tv-table").insertAdjacentHTML("afterend", `<h3>Hypotheses</h3><div class="tablewrap"><table><caption>What the project predicted and how it came out (from data/hypotheses.csv).</caption><thead><tr><th scope=col>ID</th><th scope=col>Rule</th><th scope=col>Status</th><th scope=col>Prediction</th></tr></thead><tbody>`
    + DATA.hypotheses.map((h) => `<tr><td>${h.hypo_id}</td><td>${h.rule}</td><td>${h.status}</td><td>${h.predicted_signature}</td></tr>`).join("") + "</tbody></table></div>");
}

// ── Tooltip and interaction ──────────────────────────────────────────────────
const tip = $("#tip");
function showTip(g) {
  const p = PARTS[g.dataset.part], pl = PLAIN[g.dataset.part];
  tip.innerHTML = simple() ? `<strong>${val(pl.title)}</strong><br>${pl.text()}` : `<strong>${val(p.title)}</strong><br>${p.hover()}<br><em>Click for logic and code</em>`;
  tip.hidden = false;
  const b = g.getBoundingClientRect();
  tip.style.left = Math.min(Math.max(8, b.left + b.width / 2 - 140), window.innerWidth - 296) + window.scrollX + "px";
  tip.style.top = b.bottom + window.scrollY + 8 + "px";
}
const hideTip = () => (tip.hidden = true);
function openPart(name, focusPanel) {
  state.part = name; renderDetail();
  if (focusPanel && window.matchMedia("(max-width: 900px)").matches) $("#detail").focus();
}
function setTrack(t) {
  state.track = t;
  if (!(state.scen in SCENS[t])) state.scen = t === "r2" ? (FIX[state.scen] || "S3R") : t === "field" ? "overall" : (Object.keys(FIX).find((k) => FIX[k] === state.scen) || "S1");
}
function setup() {
  REPO = DATA.code_ref.repo; CODE_COMMIT = DATA.code_ref.commit;
  $("#commit").innerHTML = `<a href="${REPO}/tree/${CODE_COMMIT}">${CODE_COMMIT}</a>`;
  $("#track").addEventListener("change", (e) => { setTrack(e.target.value); render(); });
  $("#scen").addEventListener("change", (e) => { state.scen = e.target.value; render(); });
  $("#rule").addEventListener("change", (e) => { state.rule = e.target.value; render(); });
  $("#chips").addEventListener("click", (e) => { const ch = e.target.closest(".chip"); if (ch) { state.rule = ch.dataset.rule; render(); } });
  document.querySelectorAll(".part").forEach((g) => {
    g.setAttribute("tabindex", "0"); g.setAttribute("role", "button");
    g.addEventListener("mouseenter", () => showTip(g));
    g.addEventListener("mouseleave", hideTip);
    g.addEventListener("focus", () => showTip(g));
    g.addEventListener("blur", hideTip);
    g.addEventListener("click", () => { openPart(g.dataset.part, true); showTip(g); });
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPart(g.dataset.part, false); } });
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
  window.addEventListener("scroll", hideTip, { passive: true });
  document.addEventListener("click", (e) => { if (!e.target.closest(".part")) hideTip(); });
  document.querySelectorAll("[data-try]").forEach((b) => b.addEventListener("click", () => {
    [state.track, state.scen, state.rule, state.part] = b.dataset.try.split("|");
    render();
  }));
  renderTable();
  render();
}

// The storyboard loads this file too, without the controls: it only borrows the drawing functions.
fetch("data.json").then((r) => r.json()).then((d) => { DATA = d; if ($("#track")) setup(); else document.dispatchEvent(new Event("p2p-ready")); })
  .catch(() => { $("#summary").textContent = "Couldn't load data.json. Serve this folder over http (python3 -m http.server) instead of opening the file directly."; });
