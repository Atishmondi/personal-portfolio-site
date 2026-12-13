// Elbow ROM, dissected. Shared diagram, data and chart helpers.
const REPO = "https://github.com/Atishmondi/ROM";
const COMMIT = "6f6ca4c"; // line numbers checked against this commit
const R = (file, a, b, what) => ({ file, a, b, what, url: `${REPO}/blob/${COMMIT}/${file}#L${a}-L${b}` });

const PARTS = [
  { id: "video", no: 1, title: "Video frame", sub: "OpenCV decode", x: 10,
    plain: "The app looks at the video one picture at a time. This clip: 226 pictures, 25 per second.",
    spec: "Each frame is read with cv.VideoCapture and processed in order. Sample clip hello.mp4: 3840×2160, 25 fps, 9.04 s, 226 frames.",
    refs: [R("rom/pipeline.py", 59, 69, "analyze(): open video, one filter per arm")] },
  { id: "pose", no: 2, title: "Pose model ×2", sub: "original + mirrored", x: 208,
    plain: "A model finds shoulder, elbow and wrist. It looks twice: once normally, once at a mirror image.",
    spec: "YOLO11m Pose (COCO keypoints, pretrained, not fine-tuned) at imgsz 960, CPU, detection conf 0.35. The frame is predicted as-is and horizontally flipped; flipped keypoints are mapped back with left/right swapped.",
    refs: [R("rom/yolo_pose.py", 71, 72, "_predict(): imgsz 960, conf .35"), R("rom/yolo_pose.py", 81, 93, "detect(): original + flipped pass")] },
  { id: "agree", no: 3, title: "Do they agree?", sub: "≤ 25° apart", x: 406,
    formula: "|θ_original − θ_mirrored| ≤ 25°",
    plain: "If the two looks give angles more than 25° apart, the app does not trust either one and skips that frame.",
    spec: "combine_predictions computes the elbow angle from both passes per arm; if either is missing or they differ by more than max_disagreement (25°), that arm is dropped for the frame (status model_disagreement).",
    refs: [R("rom/yolo_pose.py", 39, 55, "combine_predictions(): flip consensus")] },
  { id: "gate", no: 4, title: "Quality gate", sub: "score ≥ 0.6 · 1 person", x: 604,
    plain: "Weak or confusing frames are thrown out: joints the model is unsure of, or two people in view.",
    spec: "measure_arm rejects an arm when shoulder, elbow or wrist score < 0.6 (both passes), joints fall off-frame or geometry is degenerate. Competing pose candidates mark the whole frame multiple_people.",
    refs: [R("rom/measurement.py", 10, 35, "measure_arm(): threshold 0.6, reasons"), R("rom/yolo_pose.py", 77, 77, "multiple_people"), R("rom/pipeline.py", 107, 113, "status per arm")] },
  { id: "angle", no: 5, title: "Angle", sub: "shoulder–elbow–wrist", x: 802,
    formula: "inside = acos( (a·b) / (|a||b|) ),  flexion = 180° − inside",
    plain: "Draw a line elbow→shoulder and elbow→wrist. The gap between them is the angle. Straight arm = 0° bend.",
    spec: "a = shoulder − elbow, b = wrist − elbow in source-image pixels; cosine clamped to [−1, 1]. Inside angle 180° = straight; flexion = 180° − inside. This is a 2D projection, not a 3D joint angle.",
    refs: [R("utils/angle_utils.py", 5, 19, "joint_angle()"), R("utils/angle_utils.py", 22, 28, "flexion = 180 − angle")] },
  { id: "smooth", no: 6, title: "Smoother", sub: "5-frame median", x: 1000,
    formula: "θ̃_t = median(θ_t−4 … θ_t), reset on any gap",
    plain: "Each value is evened out with the 4 before it. When a frame is skipped, it starts over. Gaps stay gaps.",
    spec: "AngleFilter keeps a trailing deque of 5 accepted values and returns their median. Any rejected frame clears it, so no value is bridged across missing data.",
    refs: [R("rom/measurement.py", 38, 50, "AngleFilter: trailing median, reset")] },
];
const SUMMARY = { id: "summary", no: 7, title: "Range + report", sub: "max − min, coverage",
  formula: "observed ROM = max(θ̃) − min(θ̃)",
  plain: "Biggest bend minus smallest bend = how much the elbow moved in this clip. Plus: how many frames were usable.",
  spec: "summarize() reports min, max, observed ROM, 5th/95th percentiles and coverage (valid / total frames); coverage < 50% is flagged low_coverage. Exports: PDF, annotated MP4, CSV, JSON, HTML, ZIP.",
  refs: [R("rom/measurement.py", 60, 75, "summarize()"), R("rom/pipeline.py", 151, 161, "warnings + run settings")] };
const ALL = [...PARTS, SUMMARY];

function diagram(el, { onPick } = {}) {
  const W = 176, H = 130, Y = 70;
  let s = `<svg viewBox="0 0 1200 400" role="group" aria-label="Elbow ROM pipeline, seven steps"><g class="flow">`;
  PARTS.slice(0, -1).forEach((p, i) => { const x = p.x + W; s += `<path d="M${x} ${Y + H / 2} H${PARTS[i + 1].x}" marker-end="url(#ar)"/>`; });
  s += `<path d="M${1000 + W / 2} ${Y + H} V${Y + H + 60}" marker-end="url(#ar)"/>`;
  // rejected frames -> gap line
  s += `<path class="gap" d="M${406 + W / 2} ${Y + H} V${Y + H + 34} H1030 V${Y + H + 2}" marker-end="url(#ar)"/><path class="gap" d="M${604 + W / 2} ${Y + H} V${Y + H + 34}"/>`;
  s += `<text x="600" y="${Y + H + 62}">rejected → gap: nothing invented, smoother resets</text>`;
  s += `<defs><marker id="ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 8 4 0 8z" fill="#5d584f"/></marker></defs></g>`;
  const box = (p, x, y, w, h) => `<g class="part" tabindex="0" role="button" data-id="${p.id}" aria-label="${p.no}. ${p.title}: ${p.sub}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/><text class="no" x="${x + w / 2}" y="${y + 30}">${p.no}</text><text x="${x + w / 2}" y="${y + 60}">${p.title}</text><text class="s" x="${x + w / 2}" y="${y + 84}">${p.sub}</text></g>`;
  PARTS.forEach(p => s += box(p, p.x, Y, W, H));
  s += box(SUMMARY, 880, Y + H + 62, 300, 110);
  el.innerHTML = s + `</svg>`;
  el.querySelectorAll(".part").forEach(g => {
    const pick = () => onPick && onPick(g.dataset.id);
    g.addEventListener("click", pick);
    g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  });
}
function light(el, ids) {
  el.classList.toggle("dimmed", !!ids);
  el.querySelectorAll(".part").forEach(g => g.classList.toggle("lit", !!ids && ids.includes(g.dataset.id)));
}

// flexion over time, real run values; refs = white dots (left arm only)
function chart(el, data, side, cursorT) {
  const a = data.arms[side], W = 1000, H = 300, L = 44, B = 30, T = 10;
  const x = t => L + (t / data.duration_s) * (W - L - 10), y = v => T + (1 - v / 140) * (H - T - B);
  const path = arr => { let d = "", pen = false; arr.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(a.t[i]).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); return d; };
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${side} elbow flexion over ${data.duration_s} seconds">`;
  for (let v = 0; v <= 140; v += 35) s += `<line class="ax" x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}"/><text class="lab" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}°</text>`;
  for (let t = 0; t <= 9; t += 3) s += `<text class="lab" x="${x(t)}" y="${H - 8}" text-anchor="middle">${t}s</text>`;
  s += `<path class="raw" d="${path(a.raw)}"/><path class="sm" d="${path(a.smooth)}"/>`;
  if (side === "left" && data.validation.frames) data.validation.frames.forEach(f => s += `<circle class="ref" cx="${x(f.time_s)}" cy="${y(f.reference_deg)}" r="4.5"><title>Hand-marked reference ${f.reference_deg.toFixed(1)}° at ${f.time_s}s</title></circle>`);
  if (cursorT != null) s += `<line class="cursor" x1="${x(cursorT)}" x2="${x(cursorT)}" y1="${T}" y2="${H - B}"/>`;
  el.innerHTML = s + `</svg>`;
}
const deg = v => v == null ? "—" : `${v.toFixed(1)}°`;
const loadData = () => fetch("data.json?v=1").then(r => r.json());
