"use strict";
const REPO = "https://github.com/Atishmondi/notes12";
const FAIL_LABEL = { ok: "nothing", tag_down: "AI label, at saving", embed_down: "embedding, at saving", query_down: "embedding, at searching" };
const FAIL_TEXT = { ok: "with everything working", tag_down: "after the AI label failed while saving the sleep note", embed_down: "after the embedding failed while saving the sleep note", query_down: "with the embedding call down during the search" };
const Q_LABEL = { sleep: "sleeping", prog: "python", fin: "money", fit: "workout", uni: "university", keyword: "xylophonist", nomatch: "knitting on mars" };
const state = { fail: "ok", q: "sleep", cut: 0.15, part: "meaning" };
let DATA = null;

const R = (file, a, b, what) => ({ file: `src/note124/${file}`, a, b, what });
const run = (fail = state.fail, q = state.q, cut = state.cut) => DATA.runs[runKey(fail, q, cut)];
const refText = (r) => `${r.file}:${r.a}${r.b !== r.a ? "–" + r.b : ""}`;
const link = (r) => `${REPO}/blob/${DATA.commit}/${r.file}#L${r.a}${r.b !== r.a ? "-L" + r.b : ""}`;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const titleOf = (k) => (k === DATA.example ? DATA.captures[state.fail].title : DATA.notes[k].title);

// ── One entry per diagram part: tooltip, detail panel and text version all come from here ──
const PARTS = {
  message: { no: 1, title: "Discord message",
    hover: () => "A DM, an @mention or !note. Text up to 12,000 characters.",
    spec: () => `The bot answers direct messages, @mentions and the !note command. The example is the sleep note from the project's test set: “${DATA.notes.sleep.text}” Empty or over-long text is turned away before any AI call.`,
    formula: () => "if len(text) > 12000: refuse\nresult = capture_text(conn, user_id, text)",
    refs: () => [R("discord_bot.py", 912, 941, "on_message()"), R("discord_bot.py", 354, 403, "perform_capture()"), R("capture.py", 139, 201, "capture_text()"), R("models.py", 20, 20, "the length limit")] },
  ai: { no: 2, title: "AI label",
    hover: () => "One Gemini call returns title, summary, tags, type. Up to 5 tags are kept.",
    spec: () => "One structured Gemini call returns a title, a summary, tags and one of six note types. Your existing tags are sent along so the AI reuses them. Temporary errors are retried twice. " + (state.fail === "tag_down" ? "Here the call failed, so the first 60 characters became the title, there are no tags, and the reply says the AI summary is unavailable." : "If it still fails, the first 60 characters become the title and the note is saved without tags."),
    formula: () => "try:    title, summary, tags[:5], type = gemini(text, existing_tags)\nexcept: title = text[:60], tags = [], type = 'note'",
    refs: () => [R("ai.py", 205, 232, "process_text()"), R("ai.py", 160, 177, "the prompt"), R("ai.py", 89, 121, "retries"), R("capture.py", 155, 162, "fallback when it fails")] },
  embed: { no: 3, title: "Embedding",
    hover: () => "A second Gemini call turns the raw text into a vector.",
    spec: () => "A second, separate Gemini call turns your raw text (the first 8,000 characters) into a list of numbers, so that texts with similar meaning get similar numbers. " + (state.fail === "embed_down" ? "Here it failed, so the note was saved with no vector. The “Saved” reply does not mention it." : "If it fails, the note is saved with no vector and can only be found by its words until a later search repairs it."),
    formula: () => "try:    vector = embed(text[:8000])\nexcept: vector = None        # note is still saved",
    refs: () => [R("capture.py", 164, 170, "a failure leaves no vector"), R("embeddings.py", 161, 197, "embed_text() and the 8,000 cut"), R("capture.py", 378, 391, "the reply: checks the AI label, not the vector")] },
  db: { no: 4, title: "Notes table",
    hover: () => "SQLite. One row per note: your text, the label and the vector.",
    spec: () => "Everything about a note sits in one SQLite row: your original text, the AI's label and the vector as JSON. The bot only says “Saved” when the database returns a real row id. Every read is limited to your own Discord user id.",
    formula: () => "INSERT INTO notes(user_id, title, summary, original_content, tags, embedding, …)\nreply “Saved” only if row id > 0",
    refs: () => [R("store.py", 93, 108, "the table"), R("store.py", 143, 197, "save_note()"), R("discord_bot.py", 398, 403, "no row id, no “Saved”")] },
  question: { no: 5, title: "Question",
    hover: () => `/note search “${DATA.queries[state.q]}”`,
    spec: () => `You run /note search with “${DATA.queries[state.q]}”. Questions can be up to 500 characters, and can be narrowed by tag, type or date. Both searches below get the same question.`,
    formula: () => `q = "${DATA.queries[state.q]}"\nresults = search_notes(conn, user_id, q, limit=5)`,
    refs: () => [R("discord_bot.py", 674, 690, "/note search"), R("discord_bot.py", 413, 445, "_search_blocking()"), R("search.py", 190, 196, "cleaning the question")] },
  meaning: { no: 6, title: "Meaning search",
    hover: () => `Cosine similarity with every stored vector; keep scores above ${state.cut.toFixed(2)}.`,
    spec: () => state.fail === "query_down" ? "The question could not be embedded, so there is nothing to compare. The bot carries on with word search alone." : `The question is embedded too, then compared with every stored vector. Scores above the cut-off are kept, best first. ${state.cut === DATA.cut ? "0.15 is the bot's real setting." : `The bot ships with 0.15; ${state.cut.toFixed(2)} is a what-if.`} No extra points are given for title or tag matches: the project measured first and found the right note already came first.`,
    formula: () => `score = (q · n) / (|q| × |n|)\nkeep if score > ${state.cut.toFixed(2)}, sort high → low`,
    refs: () => [R("search.py", 198, 239, "the vector path"), R("search.py", 20, 20, "the cut-off"), R("embeddings.py", 68, 107, "cosine_similarity()"), R("search.py", 154, 161, "why there are no bonus points")] },
  words: { no: 7, title: "Word search",
    hover: () => "A case-insensitive LIKE for the whole question, as one phrase.",
    spec: () => "A plain SQL search runs every time, not only when the AI is down. It looks for the whole question as one phrase in the title, summary, text, image text and tags. That makes it exact but narrow: “python learning” does not match a note called “Python study notes”.",
    formula: () => `title LIKE '%${DATA.queries[state.q]}%'\n  OR summary … OR original_content … OR extracted_text … OR tags …`,
    refs: () => [R("search.py", 241, 251, "runs on every search"), R("store.py", 370, 423, "search_notes_filtered()")] },
  answer: { no: 8, title: "Answer, then repair",
    hover: () => "Meaning matches first, then word matches, no repeats, 5 notes by default.",
    spec: () => "Meaning matches go first, word matches are added after them without repeats, and the list stops at 5 unless you ask for another limit (1 to 10). If meaning finds nothing, word matches are the whole answer. Then, as a side job, the bot embeds up to 3 notes that have no vector, so a note that lost its numbers is found next time.",
    formula: () => "answer = (meaning + [w for w in words if w not in meaning])[:5]\nbackfill_missing_embeddings(limit=3)",
    refs: () => [R("search.py", 252, 269, "merging"), R("discord_bot.py", 438, 444, "repair after each search"), R("capture.py", 332, 375, "backfill_missing_embeddings()")] },
};

// ── Chart: how close each of the 10 notes is to the question ──
function drawChart() {
  const W = 440, L = 170, Rt = 52, T = 22, row = 24, r = run(), X = (v) => L + Math.max(0, v) * (W - L - Rt);
  const score = (k) => r.scores[k] ?? -2, keys = Object.keys(DATA.notes).sort((a, b) => score(b) - score(a) || DATA.notes[a].id - DATA.notes[b].id);
  let s = `<title id="chart-t">Score of all 10 notes for “${esc(DATA.queries[state.q])}”</title>`;
  keys.forEach((k, i) => {
    const y = T + i * row, v = r.scores[k], word = r.words.includes(k);
    const label = v === undefined ? "no score" : v.toFixed(2);
    s += `<text class="axis" x="${L - 8}" y="${y + 13}" text-anchor="end">${esc(titleOf(k).length > 24 ? titleOf(k).slice(0, 23) + "…" : titleOf(k))}</text>`;
    if (v > 0) s += `<rect class="${v > state.cut ? "cur-bar" : "base-bar"}" x="${L}" y="${y + 3}" width="${X(v) - L}" height="13"/>`;
    s += `<text class="${word ? "word" : "axis"}" x="${X(v || 0) + 6}" y="${y + 13}">${label}${word ? " + words" : ""}</text>`;
  });
  if (state.fail !== "query_down") s += `<line class="cutline" x1="${X(state.cut)}" x2="${X(state.cut)}" y1="${T - 4}" y2="${T + keys.length * row}"/><text class="cuttext" x="${X(state.cut)}" y="12" text-anchor="middle">cut-off ${state.cut.toFixed(2)}</text>`;
  sel("#chart").innerHTML = s;
  put("#chart-note", "Score from -1 to 1 for each test note; orange passes the cut-off. “No score” means the note or the question has no vector. The vectors are hand-made for the test, so many scores are exactly 0.");
}

const verdict = (r) => (r.right ? (r.found.length ? "right note first" : "nothing, correctly") : "missed");
function render() {
  const r = paintDiagram(DATA, state), t = DATA.totals[`${state.fail}|${state.cut.toFixed(2)}`];
  put("#summary", `“${DATA.queries[state.q]}”, ${FAIL_TEXT[state.fail]}: ${r.right ? (r.found.length ? "the right note comes first." : "no note fits, and the bot says so.") : `the right note, “${titleOf(state.q)}”, is missed.${r.right_again ? " That same search repairs it: ask again and it comes first." : ""}`}`);
  const how = (k) => [r.scores[k] > state.cut && `meaning ${r.scores[k].toFixed(2)}`, r.words.includes(k) && "exact words"].filter(Boolean).join(" + ");
  sel("#found").innerHTML = r.found.map((k) => `<li>${esc(titleOf(k))} <small>${how(k)}</small></li>`).join("") || '<li class="none">No notes returned.</li>';
  put("#r-this", verdict(r)); put("#r-all", `${t.right} of ${t.of}`);
  drawChart(); renderDetail();
  sel("#tv-steps").innerHTML = Object.values(PARTS).map((p) => `<li><strong>${p.title}.</strong> ${esc(p.spec())} <span class="tv-f">${esc(p.formula()).replace(/\n\s*/g, "; ")}</span> Code: ${p.refs().map(refText).join(", ")}.</li>`).join("") + `<li><strong>Result.</strong> ${esc(sel("#summary").textContent)}</li>`;
  document.querySelectorAll(".controls input[type=radio]").forEach((i) => (i.checked = state[i.name] === i.value));
  const i = DATA.cuts.indexOf(state.cut);
  sel("#cut").value = i; sel("#cut").setAttribute("aria-valuetext", state.cut.toFixed(2)); sel("#cut").disabled = state.fail === "query_down";
  [...sel("#cut-ticks").children].forEach((e, j) => e.classList.toggle("on", i === j));
  put("#combo-note", state.fail === "query_down" ? "The cut-off is locked: with no meaning search there are no scores to cut." : "");
}

function renderDetail() {
  const p = PARTS[state.part];
  put("#d-title", `${p.no}. ${p.title}`); put("#d-spec", p.spec()); put("#d-formula", p.formula());
  sel("#d-refs").innerHTML = p.refs().map((r) => `<li><a href="${link(r)}" target="_blank" rel="noopener"><code>${refText(r)}</code></a> ${r.what}</li>`).join("");
  document.querySelectorAll(".part").forEach((g) => g.classList.toggle("active", g.dataset.part === state.part));
}

function renderStatic() {
  const tot = (f) => DATA.totals[`${f}|${DATA.cut.toFixed(2)}`].right;
  sel("#concl").innerHTML = [
    `With both searches on, the right note came first for <strong>${tot("ok")} of 7</strong> questions. With word search alone, <strong>${tot("query_down")} of 7</strong>.`,
    `If one note is saved without its vector, the first search misses it (${tot("embed_down")} of 7). If embedding is working again by then, that search also repairs it, and the second one finds it. The failure here is simulated. The “Saved” reply only reports a failed AI label, so you are not told about a missing vector.`,
    `In this test set, 0.15 is loose: “python learning” also returns the nap note, with a score of ${run("ok", "prog", DATA.cut).scores.nap.toFixed(2)}. A cut-off of 0.45 removes it here, but that is no advice for real notes, whose scores will differ.`,
    "These are test notes with hand-made vectors of 6 numbers, and the AI's answers are scripted. The runs check that the saving, ranking and repair code is right. They don't measure how well Gemini understands real notes; real scores will be messier.",
    `The project's own tests pass at this commit: ${DATA.tests_passed}. Not shown here: image notes, duplicate warnings, tag and date filters, and the weekly digest.`,
  ].map((t) => `<li>${t}</li>`).join("");
  const cell = (r, ok, keys) => `${ok ? (keys.length ? "right note first" : "nothing, correctly") : "missed"}${keys.length > 1 || (!ok && keys.length) ? ` (${keys.length} returned)` : ""}`;
  sel("#tv-table").insertAdjacentHTML("beforeend", "<thead><tr><th scope=col>What's down</th><th scope=col>Question</th><th scope=col>First search</th><th scope=col>Same search again</th></tr></thead><tbody>"
    + Object.keys(FAIL_LABEL).flatMap((f) => Object.keys(DATA.queries).map((q) => { const r = run(f, q, DATA.cut); return `<tr><td>${FAIL_LABEL[f]}</td><td>${DATA.queries[q]}</td><td>${cell(r, r.right, r.found)}</td><td>${cell(r, r.right_again, r.again)}</td></tr>`; })).join("") + "</tbody>");
}

// ── Tooltip and part interaction (hover, focus, tap, keyboard) ──
function showTip(g) {
  const tip = sel("#tip"), p = PARTS[g.dataset.part], b = g.getBoundingClientRect();
  tip.innerHTML = `<strong>${p.title}</strong><br>${esc(p.hover())}<br><em>Click for formula and code</em>`;
  tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(b.left + b.width / 2 - 150, document.documentElement.clientWidth - 308)) + window.scrollX + "px";
  tip.style.top = b.bottom + window.scrollY + 8 + "px";
}
const hideTip = () => { sel("#tip").hidden = true; };
function openPart(name) {
  state.part = name; renderDetail();
  if (window.matchMedia("(max-width: 900px)").matches) sel("#detail").focus();
}

function setup() {
  const radios = (name, labels) => Object.entries(labels).map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"><span>${l}</span></label>`).join("");
  sel("#q").innerHTML = radios("q", Q_LABEL); sel("#fail").innerHTML = radios("fail", FAIL_LABEL);
  sel("#cut-ticks").innerHTML = DATA.cuts.map((c) => `<span>${c.toFixed(2)}</span>`).join("");
  sel("#commit").innerHTML = `<a href="${REPO}/tree/${DATA.commit}">${DATA.commit}</a>`;
  for (const n of ["q", "fail"]) sel("#" + n).addEventListener("change", (e) => { state[n] = e.target.value; render(); });
  sel("#cut").addEventListener("input", (e) => { state.cut = DATA.cuts[+e.target.value]; render(); });
  document.querySelectorAll(".part").forEach((g) => {
    const p = PARTS[g.dataset.part];
    g.setAttribute("tabindex", "0"); g.setAttribute("role", "button"); g.setAttribute("aria-label", `Part ${p.no}: ${p.title}. Show formula and code.`);
    for (const ev of ["mouseenter", "focus"]) g.addEventListener(ev, () => showTip(g));
    for (const ev of ["mouseleave", "blur"]) g.addEventListener(ev, hideTip);
    g.addEventListener("click", () => openPart(g.dataset.part));
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPart(g.dataset.part); } });
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
  window.addEventListener("scroll", hideTip, { passive: true });
  document.querySelectorAll("[data-try]").forEach((b) => b.addEventListener("click", () => {
    const [fail, q, i, part] = b.dataset.try.split("|");
    Object.assign(state, { fail, q, cut: DATA.cuts[+i], part }); render();
  }));
  renderStatic(); render();
}

fetch("data.json?v=1").then((r) => r.json()).then((d) => { DATA = d; setup(); })
  .catch((e) => { console.error(e); put("#summary", "Could not load data.json. Serve this folder over http (for example: python3 serve.py)."); });
