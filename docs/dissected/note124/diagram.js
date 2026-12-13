"use strict";
// Paints the live values onto the diagram. Shared by the technical page and the storyboard, so the two never drift.
const sel = (s) => document.querySelector(s);
const put = (s, t) => { sel(s).textContent = t; };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const runKey = (fail, q, cut) => `${fail}|${q}|${Number(cut).toFixed(2)}`;

function paintDiagram(D, { fail, q, cut }) {
  const r = D.runs[runKey(fail, q, cut)], off = fail === "query_down", passing = Object.values(r.scores).filter((s) => s > cut).length;
  const withVec = Object.values(D.notes).filter((n) => n.has_vector).length - (fail === "embed_down" ? 1 : 0);
  const down = { ai: fail === "tag_down", embed: fail === "embed_down", meaning: off };
  document.querySelectorAll(".sheet .dp").forEach((g) => g.classList.toggle("off", !!down[g.dataset.part]));
  document.body.classList.toggle("repair", fail === "embed_down");

  const tags = D.captures[fail].tags;
  put("#ai-out", tags.length ? tags.map((t) => "#" + t).join(" ") : "no tags");
  put("#ai-plain", tags.length ? tags.map((t) => "#" + t).join(" ") : "saved without a label");
  put("#emb-out", fail === "embed_down" ? "no vector yet" : "vector saved");
  put("#emb-plain", fail === "embed_down" ? "added after next search" : "similar ideas, near");
  put("#db-vec", `${withVec} of 10 have vectors`);
  put("#db-plain", `${withVec} of 10 have numbers`);

  const words = D.queries[q].split(" "), half = words.length > 2 ? Math.ceil(words.length / 2) : words.length;
  put("#q1", words.slice(0, half).join(" "));
  put("#q2", words.slice(half).join(" "));

  put("#m-cut", `keep if score > ${cut.toFixed(2)}`);
  put("#m-n", off ? "" : `${passing} of ${withVec} pass`);
  put("#m-plain", off ? "can't compare" : passing ? `${plural(passing, "note")} close enough` : "nothing close enough");
  put("#w-n", `${plural(r.words.length, "note")} matched`);
  put("#w-plain", r.words.length ? `${plural(r.words.length, "note")} has them` : "no note has them");

  const top = r.found.length ? D.notes[r.found[0]] : null;
  const title = top ? (fail === "tag_down" && r.found[0] === D.example ? D.captures[fail].title.slice(0, 17) + "…" : top.title) : "";
  put("#res-big", r.found.length ? plural(r.found.length, "note") : "nothing");
  put("#res-sub", title); put("#res-plain", title);
  const ok = r.right ? (r.found.length ? "right one first" : "correct: no match") : r.right_again ? "missed, then fixed" : "right one missed";
  put("#res-ok", ok); put("#res-ok-plain", ok);
  return r;
}
