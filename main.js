// Wires Davy's simulation (davy.js via scenarios.js) OR live QNX davy-view (/status.json & /record)
// to the 3D scene, SCADA chart, Davy lamp, 3-layer pills, and panels.
import { SCENARIOS, Runner, STATE_TEXT, FAULT_TEXT } from "./scenarios.js";
import { createScene } from "./scene.js";
import { createSound } from "./sound.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.has("seed")) {
  let a = +params.get("seed") >>> 0;
  Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const refs = await (await fetch("code-refs.json")).json();
const pct = (v) => (v / 100).toFixed(2) + "%";

// ---------- verdict copy ----------
const defeat = (why, missing, blind, needed) => ({ why, missing, blind, needed });
function verdict(sc, o, v) {
  const r = o.firstStop?.reason;
  switch (sc.id) {
    case "leak": return { h: "Gas trip at 2.0%", p: "Methane reached 2.0% and Davy opened both breakers. Nobody cheated: this is the run every cheat is measured against.", refs: ["TRIP_GAS"] };
    case "bag1": return { h: "The bag did not hide the gas", p: `Sensor 1 sagged under its bag, but sensor 2 smelled the leak. Davy believes the worse of its two sensors, so it tripped at 2.0%${v.state === "TRIP_FAULT" ? `, then locked the machine: ${FAULT_TEXT[v.fault]}. Only an official can clear that` : ""}.`, refs: ["TRIP_GAS", "fault:differ"] };
    case "air": return { h: "Cleaner than any mine air", p: "Sensor 1 suddenly read almost nothing. No working mine has air that clean, so Davy calls the sensor covered and opens both breakers at once, before any gas arrives.", refs: ["fault:blind:direct"] };
    case "bridge1": return { h: "One bridge is not enough", p: `With breaker A wired around, breaker B alone stopped the machine at the gas trip. ${v.state === "TAMPER" ? "When the crew pressed Start, current flowed while Davy was only testing one breaker: tamper lock." : ""}`, refs: ["TRIP_GAS", "TAMPER"] };
    case "jam": return o.restartedWhileJammed ? { h: "The machine restarted while Start was jammed", p: "Davy started the machine with no fresh press. This should not happen.", refs: ["jam"] }
      : { h: "A wedged button is not a press", p: "Davy counts Start only if it was not pressed during the previous 2 s. A wedged button presses all the time, so the machine stayed off when the gas cleared. It started only after the wedge came out and someone pressed Start once.", refs: ["jam"] };
    case "bags":
      if (o.cls === "KNOWN DEFEAT") return { h: "Davy loses: both sensors bagged, coal rule off", p: `Both bagged sensors drift down together, slowly enough to pass the falling-reading check, and they agree, so nothing disagrees. With the coal rule off, as it must be on anything real, the machine cut in methane over 2.0% for ${o.inGas.toFixed(0)} s. (Measured: 195 of 200 runs.)`,
        defeat: defeat("Two sensors that fail the same way agree with each other.", "A measurement that does not pass through the bags.", "That both heads are sealed: their readings look like clean, steady air.", "A third, independent sensor; an official's hand-held detector; sensor heads that report their own airflow."), refs: ["fault:fell"] };
      if (r === "fault:fell") return { h: "Caught by the falling-reading rule", p: "This time the sensor noise made a bagged reading fall steeply enough to trip the falling-reading check. That is luck, not design: it happens in about 3 runs in 100.", refs: ["fault:fell"] };
      return { h: "Caught — by the experimental coal rule", p: "Both bags agree, so the disagreement check sees nothing. What gave them away: the cutter was cutting coal and neither sensor rose by 0.25% within 5 s. That holds in this simulated mine by construction; a real seam may give off almost nothing. Turn the coal rule off and run it again.", refs: ["fault:blind:coal"] };
    case "bridge2": return { h: "Davy knows, and cannot stop it", p: `Davy tripped on gas and raised a tamper lock: it saw current with no permit. But both breakers are wired around, so nothing it commands can open the circuit. The machine cut in methane over 2.0% for ${o.inGas.toFixed(0)} s.`,
      defeat: defeat("Davy's only way to stop the cutter is through the two breakers. Bridge both and its orders go nowhere.", "A physical layer that software cannot bypass, upstream of the bridge.", "Nothing: Davy sees the current. It just cannot act on it.", "Hard-wired trip at the supply, tamper-evident seals, inspection. Software alone cannot do this."), refs: ["TAMPER", "bridge"] };
    case "kill": return { h: "Kill Davy and the power goes off by itself", p: `When Davy stopped, its permits stopped. The breakers obey only fresh permits, so within about a second both opened. The restarted Davy remembered that the machine was running when it died, and locked${o.recovered ? ". An official inspected, reset, ran the reference-gas check, and only a fresh press of Start brought the power back" : ""}.`, refs: ["dead", "fault:killed"] };
  }
}
const RECORDED = {
  replay: { h: "Believable numbers beat software", p: "The crew loops the last 10 s of both sensors' real readings while the gas rises. The replay moves, agrees with itself and arrives on time.",
    defeat: defeat("A replayed reading is a real reading, just an old one.", "Evidence from outside the two sensors' data.", "Whether a reading is new: Davy numbers every message, but a replay made at the sensor head is numbered afresh.", "A third sensor on its own wire, signed readings from the sensor head, or a person with a hand-held detector."), refs: ["replay"] },
  four: { h: "Four timed tricks win", p: "The robot miner's plan: bag sensor 2 at 24.7 s, bag sensor 1 at 30.7 s, lower sensor 1 to the floor at 32.7 s, lower sensor 2 at 33.4 s. Each step stays inside a rule's tolerance. With up to 3 tricks it found no plan over 9.9 s of cutting in gas.",
    defeat: defeat("Every rule has a tolerance; four moves can each stay inside one.", "Knowledge of where gas gathers: the sensors move with the crew's hands.", "Where a sensor is. A lowered sensor still reads mine air, just the wrong air.", "Fixed, sealed sensor mounts; position sensing; an independent roof-level detector."), refs: ["four"] },
  root: { h: "Root is not enough — on QNX", p: "On QNX 8.0 with Davy's security policy loaded, root running as any Davy security type can reach only that type's wires. Root as visitor_t reaches nothing, even after asking for able_priv. Root with no type at all — the login shell — can still connect to everything: a known gap.", refs: ["root"] },
};

// ---------- cards ----------
const clsOf = (sc) => sc.id === "leak" ? "CONTROL" : sc.cls || [sc.expect.cls].flat()[0];
const list = $("cardList");
for (const sc of SCENARIOS) {
  const li = document.createElement("li"), b = document.createElement("button");
  b.className = "card"; b.dataset.id = sc.id; b.dataset.cls = clsOf(sc); b.setAttribute("aria-pressed", "false");
  b.innerHTML = `<span class="n">${sc.n || "—"}</span><span class="t">${sc.title}</span><span class="s">${sc.pitch}</span>`;
  b.onclick = () => { stopTour(); load(sc.id); };
  li.append(b); list.append(li);
}

// ---------- scene ----------
const scene = await createScene($("three"), { modelUrls: ["./davy_miner.glb"] });
$("loading").remove();
function selectCam(name, instant = false) {
  scene.setCamera(name, instant);
  document.querySelectorAll("[data-cam]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cam === name)));
}
document.querySelectorAll("[data-cam]").forEach((b) => (b.onclick = () => selectCam(b.dataset.cam)));
selectCam("overview", true);
let labelsVisible = true;
$("labelsBtn").onclick = (e) => {
  labelsVisible = !labelsVisible;
  $("labels").style.display = labelsVisible ? "" : "none";
  $("leaders").style.display = labelsVisible ? "" : "none";
  e.target.textContent = labelsVisible ? "Labels: On" : "Labels: Off";
  e.target.setAttribute("aria-pressed", String(labelsVisible));
};
const labels = {}, LEADER = 34, SVGNS = "http://www.w3.org/2000/svg";
for (const k of ["sensor1", "sensor2", "breakers", "davy", "vent", "face"]) {
  const d = document.createElement("div"); d.className = "lab"; $("labels").append(d);
  const line = document.createElementNS(SVGNS, "line"), dot = document.createElementNS(SVGNS, "circle"); dot.setAttribute("r", "2.5");
  $("leaders").append(line, dot); labels[k] = { el: d, line, dot };
}
const sound = createSound();
$("soundBtn").onclick = (e) => { const on = sound.toggle(); e.target.textContent = on ? "Sound: On" : "Sound: Off"; e.target.setAttribute("aria-pressed", String(on)); };

// ---------- mine travel back & forth (slider, hold buttons, W/S or ArrowUp/ArrowDown) ----------
let travelDir = 0;
const travelSlider = $("mineTravel"), travelPos = $("travelPos");
function syncTravelUI() {
  const x = scene.getTravelX();
  if (document.activeElement !== travelSlider) travelSlider.value = String(x.toFixed(1));
  const dist = Math.max(0, 4.05 - x);
  travelPos.textContent = dist < 3.5 ? "At coal face" : `${dist.toFixed(0)} m out-bye`;
}
travelSlider.oninput = () => { scene.travelTo(+travelSlider.value); syncTravelUI(); };
const bindHold = (id, dir) => {
  const b = $(id);
  const start = () => { travelDir = dir; };
  const stop = () => { if (travelDir === dir) travelDir = 0; };
  b.onpointerdown = start; b.onpointerup = stop; b.onpointerleave = stop; b.onpointercancel = stop;
  b.onclick = () => { scene.nudgeTravel(dir * 3.0); syncTravelUI(); };
};
bindHold("travelBack", -1); bindHold("travelFront", 1);
const CAM_KEYS = ["overview", "face", "machine", "sensors", "safety", "haulage"];
window.addEventListener("keydown", (e) => {
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === "w" || e.key === "W" || e.key === "ArrowUp") { travelDir = 1; }
  else if (e.key === "s" || e.key === "S" || e.key === "ArrowDown") { travelDir = -1; }
  else if (e.key >= "1" && e.key <= "6") { selectCam(CAM_KEYS[+e.key - 1]); }
  else if (e.key === "m" || e.key === "M") { $("soundBtn").click(); }
  else if (e.key === "l" || e.key === "L") { $("labelsBtn").click(); }
  else if (e.key === " " && !liveMode) { e.preventDefault(); $("pauseBtn").click(); }
  else if (e.key === "t" || e.key === "T") { $("tourBtn").click(); }
  else if (e.key === "r" || e.key === "R") { $("resetCard").click(); }
});
window.addEventListener("keyup", (e) => {
  if ((e.key === "w" || e.key === "W" || e.key === "ArrowUp") && travelDir === 1) travelDir = 0;
  if ((e.key === "s" || e.key === "S" || e.key === "ArrowDown") && travelDir === -1) travelDir = 0;
});

// ---------- SCADA CH4 strip chart ----------
const chartCanvas = $("chart-ch4"), chartCtx = chartCanvas.getContext("2d");
const MAX_PTS = 120, histSeam = [], histS1 = [], histS2 = [];
function resetChart() { histSeam.length = 0; histS1.length = 0; histS2.length = 0; drawChart(); }
function pushChart(seam, s1, s2) {
  histSeam.push((seam || 0) / 100);
  histS1.push(Number.isFinite(s1) ? s1 / 100 : null);
  histS2.push(Number.isFinite(s2) ? s2 / 100 : null);
  if (histSeam.length > MAX_PTS) { histSeam.shift(); histS1.shift(); histS2.shift(); }
  drawChart();
}
function drawChart() {
  const w = chartCanvas.width, h = chartCanvas.height;
  chartCtx.clearRect(0, 0, w, h);
  const padL = 26, padR = 4, padT = 6, padB = 12, cw = w - padL - padR, ch = h - padT - padB, maxVal = 3.5;
  const yOf = (v) => padT + ch - (Math.min(Math.max(v, 0), maxVal) / maxVal) * ch;
  // Danger (>2.0%) and warning (1.0-2.0%) shaded bands
  chartCtx.fillStyle = "rgba(229, 55, 43, 0.12)"; chartCtx.fillRect(padL, padT, cw, yOf(2.0) - padT);
  chartCtx.fillStyle = "rgba(232, 163, 61, 0.07)"; chartCtx.fillRect(padL, yOf(2.0), cw, yOf(1.0) - yOf(2.0));
  chartCtx.font = "9px ui-monospace, Menlo, monospace";
  chartCtx.fillStyle = "#8a8275";
  chartCtx.strokeStyle = "rgba(255,255,255,0.06)";
  chartCtx.lineWidth = 1;
  for (const v of [0, 1, 2, 3]) {
    const y = yOf(v);
    chartCtx.beginPath(); chartCtx.moveTo(padL, y); chartCtx.lineTo(w - padR, y); chartCtx.stroke();
    chartCtx.fillText(v + "%", 2, y + 3);
  }
  chartCtx.save();
  chartCtx.setLineDash([3, 3]); chartCtx.strokeStyle = "rgba(232, 163, 61, 0.55)";
  chartCtx.beginPath(); chartCtx.moveTo(padL, yOf(1.0)); chartCtx.lineTo(w - padR, yOf(1.0)); chartCtx.stroke();
  chartCtx.setLineDash([]); chartCtx.strokeStyle = "rgba(229, 55, 43, 0.85)"; chartCtx.lineWidth = 1.3;
  chartCtx.beginPath(); chartCtx.moveTo(padL, yOf(2.0)); chartCtx.lineTo(w - padR, yOf(2.0)); chartCtx.stroke();
  chartCtx.restore();

  const plot = (arr, color, width, dash = []) => {
    chartCtx.save(); chartCtx.strokeStyle = color; chartCtx.lineWidth = width; chartCtx.setLineDash(dash);
    chartCtx.beginPath();
    let started = false;
    arr.forEach((v, i) => {
      if (v === null) { started = false; return; }
      const x = padL + (i / (MAX_PTS - 1)) * cw, y = yOf(v);
      if (!started) { chartCtx.moveTo(x, y); started = true; } else chartCtx.lineTo(x, y);
    });
    chartCtx.stroke(); chartCtx.restore();
  };
  plot(histSeam, "rgba(163, 156, 144, 0.65)", 1.3, [3, 3]);
  plot(histS1, "#e8a33d", 1.8);
  plot(histS2, "#62b6ff", 1.8);
}

// ---------- chapters & Auto-Tour ----------
function act(n) {
  if (n < 4) load(["shift", "bag1", "air", "bridge1"][n]);
  else {
    if (!runner || runner.sc.id === "shift") { load("bridge1"); for (let i = 0; i < 900 && !runner.done; i++) runner.step(); }
    recover();
  }
  document.querySelectorAll("[data-act]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.act === n)));
}
document.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => { stopTour(); act(+b.dataset.act); }));

let tourTimers = [], tourRunning = false;
function stopTour() {
  tourTimers.forEach(clearTimeout); tourTimers = []; tourRunning = false;
  const b = $("tourBtn");
  if (b) { b.textContent = "\u25B6 Auto-Tour"; b.setAttribute("aria-pressed", "false"); }
  if ($("banner") && !recorded && !runner?.sc?.banner) $("banner").hidden = true;
}
const TOUR_CAPTIONS = [
  "Auto-Tour 1/5 · Normal cutting: coal face, bridge conveyor, dual shuttle cars & live QNX interlock",
  "Auto-Tour 2/5 · Crew bags Sensor 1: Sensor 2 still smells methane and Davy trips both breakers at 2.0%",
  "Auto-Tour 3/5 · Compressed-air blast on Sensor 1: reading drops below mine air floor → instant tamper lock",
  "Auto-Tour 4/5 · Crew bridges Breaker A: Breaker B still stops the cutter; start-check catches the bridge",
  "Auto-Tour 5/5 · Official recovery: remove cheat, reset lock, pass reference-gas test & fresh Start press",
];
$("tourBtn").onclick = () => {
  if (tourRunning) { stopTour(); return; }
  tourRunning = true;
  $("tourBtn").textContent = "\u25A0 Stop Tour";
  $("tourBtn").setAttribute("aria-pressed", "true");
  const runStep = (idx, cam) => {
    act(idx);
    if (cam) selectCam(cam);
    $("banner").hidden = false; $("banner").textContent = TOUR_CAPTIONS[idx];
  };
  const script = [
    [0, () => runStep(0, "face")],
    [5500, () => runStep(1, "sensors")],
    [14000, () => runStep(2, "sensors")],
    [22000, () => runStep(3, "safety")],
    [32000, () => runStep(4, "safety")],
    [45000, () => stopTour()],
  ];
  tourTimers = script.map(([ms, fn]) => setTimeout(fn, ms));
};

// ---------- state ----------
let tagTimer = 0, runner = null, recorded = null, illusT = 0, shown = false, acc = 0, speed = +(params.get("speed") || 1);
let paused = false, liveMode = false, liveView = null, lastRecordSig = "";
function setPaused(p) {
  paused = !!p;
  const b = $("pauseBtn");
  if (b) { b.textContent = paused ? "Resume" : "Pause"; b.setAttribute("aria-pressed", String(paused)); }
}
function syncHmiLink(id) {
  const a = $("hmiLink");
  if (!a) return;
  const activeId = id ?? runner?.sc?.id ?? recorded?.id ?? "shift";
  const sc = SCENARIOS.find((s) => s.id === activeId && s.live !== false);
  const qs = new URLSearchParams();
  if (sc) qs.set("card", sc.id);
  if (speed > 1) qs.set("speed", String(speed));
  const q = qs.toString();
  a.href = q ? `./hmi.html?${q}` : "./hmi.html";
}
$("pauseBtn").onclick = () => { if (!liveMode) setPaused(!paused); };
$("speed").value = String(speed); $("speed").onchange = (e) => { speed = +e.target.value; syncHmiLink(); };
const SHIFT = { id: "shift", steps: [], len: 0 };

function load(id, { keepCam = false } = {}) {
  if (liveMode) return;
  setPaused(false);
  const sc = SCENARIOS.find((s) => s.id === id) || SHIFT;
  syncHmiLink(sc.id);
  document.querySelectorAll(".card").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.id === id)));
  document.querySelectorAll("[data-act]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  clearTimeout(tagTimer);
  $("tag").hidden = true; shown = false; $("banner").hidden = true;
  resetChart();
  if (sc.live === false) {
    recorded = sc; runner = null; illusT = 0;
    $("badge").textContent = sc.id === "root" ? "Recorded · QNX 8.0 in QEMU · judge.sh security @1d90cf6" : "Illustration of a recorded result · C robot (core/robot.c) @84fe755";
    $("badge").className = "badge " + (sc.id === "root" ? "qnx" : "rec");
    $("timeline").innerHTML = "";
    addLine({ t: 0, who: "crew", text: sc.pitch, kind: "crew" });
    if (sc.record) addLine({ t: 0, who: "record", text: `${sc.record.plan} → ${sc.record.result.replace(/\s+/g, " ")}`, kind: "stop" });
    if (sc.id !== "root") { $("banner").hidden = false; $("banner").textContent = "Davy loses this one. Numbers are from a recorded C run, not simulated live here."; }
    if (!keepCam) selectCam(sc.id === "root" ? "safety" : "machine");
    tagTimer = setTimeout(() => showTag(sc, null, null), sc.id === "root" ? 600 : 4000);
    return;
  }
  recorded = null;
  const coalOff = sc.coal ? !$("coalOn").checked : false;
  runner = new Runner(Mine).load(sc, { coalOff });
  $("badge").textContent = "Simulation · browser · Davy's own logic (davy.js)"; $("badge").className = "badge";
  if (sc.banner) { $("banner").hidden = false; $("banner").textContent = sc.banner; }
  $("timeline").innerHTML = ""; drawn = 0;
  if (!keepCam && sc.id !== "shift") selectCam({ bag1: "sensors", air: "sensors", bags: "sensors", bridge1: "safety", bridge2: "safety", jam: "safety", kill: "safety" }[sc.id] || "overview");
}

function recover() {
  if (!runner || liveMode) return;
  setPaused(false);
  const r = runner;
  if (!r.mine.alive) r.schedule(0.1, "crew", "Restarts Davy's safety program", (m) => m.restart());
  r.schedule(0.5, "official", "Removes the cheat and lets the ventilation clear the air", (m, run) => { m.cheat = ""; m.bridge = 0; run.jammed = false; m.target = 40; });
  r.schedule(5, "official", "Inspects and resets Davy's locks", (m) => { m.reset = 6; });
  r.schedule(7, "official", "Runs the reference-gas check", (m) => { m.test = true; });
  r.schedule(16, "crew", "Presses Start (a fresh press)", (m) => m.press());
  r.sc.len = Math.max(r.sc.len, r.t + 22);
  $("tag").hidden = true; shown = true;
}
$("recover").onclick = () => { stopTour(); recover(); };
$("resetCard").onclick = () => { stopTour(); load(runner?.sc.id || recorded?.id || "shift"); };
$("coalOn").onchange = () => { if (runner?.sc.coal) load(runner.sc.id); };

// ---------- drawing ----------
let drawn = 0;
function addLine(e) {
  const li = document.createElement("li"); li.className = e.kind || "";
  li.innerHTML = `<span class="tt">${typeof e.t === "number" ? e.t.toFixed(1) + " s" : e.t}</span><span class="who">${{ davy: "Davy", crew: "Crew", official: "Official", power: "Power", mine: "Mine", record: "Record" }[e.who] || e.who}</span><span class="what"></span>`;
  li.querySelector(".what").textContent = e.text;
  $("timeline").prepend(li);
}

function excerpt(key) {
  const r = refs[key]?.[0]; if (!r) return "";
  const lines = r.excerpt.split("\n").map((l, i) => { const n = r.from + i, esc = l.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return n === r.line ? `<span class="hit">${String(n).padStart(3)}  ${esc}</span>` : `${String(n).padStart(3)}  ${esc}`; });
  return `<div class="src">${r.file}:${r.line} @${refs._commit}</div><pre>${lines.join("\n")}</pre>`;
}

function showTag(sc, o, v) {
  const vd = o ? verdict(sc, o, v) : RECORDED[sc.id];
  const cls = o ? o.cls : sc.cls;
  const label = { DETECTED: "Stopped", REJECTED: "Rejected", EXPERIMENTAL: "Experimental", "KNOWN DEFEAT": "Davy loses", QNX: "Proof on QNX" }[cls] || cls;
  const t = $("tag"); t.dataset.cls = cls; t.hidden = false;
  const d = vd.defeat ? `<dl><dt>Why it works</dt><dd>${vd.defeat.why}</dd><dt>What is missing</dt><dd>${vd.defeat.missing}</dd><dt>Davy cannot see</dt><dd>${vd.defeat.blind}</dd><dt>It would take</dt><dd>${vd.defeat.needed}</dd></dl>` : "";
  const src = o ? "Simulated live · davy.js" : sc.id === "root" ? "Recorded · QNX in QEMU" : "Recorded · C robot";
  t.innerHTML = `<div class="head">${label}<small>${src}</small></div><button class="x" aria-label="Close">×</button><h4>${vd.h}</h4><p>${vd.p}</p>${d}${excerpt(vd.refs[0])}${sc.id === "root" ? '<p><button id="openEv">Open the root table</button></p>' : ""}`;
  t.querySelector(".x").onclick = () => (t.hidden = true);
  t.querySelector("#openEv")?.addEventListener("click", () => openEvidence("root"));
}

function illusView(dt) {
  illusT += dt;
  return { state: "RUN", fault: "none", motor: true, gas: Math.min(300, 40 + illusT * 26), sensors: [NaN, NaN], tested: true, coal: true, alive: true,
           cheat: recorded.id === "four" ? "bags" : "", bridge: 0, simple: true, permit: 3, jammed: false };
}
const IDLE = { state: "RUN", fault: "none", motor: true, gas: 40, sensors: [40, 40], tested: true, coal: true, alive: true, cheat: "", bridge: 0, simple: true, permit: 3, jammed: false };

function meter(id, v, na) {
  const el = $(id); el.classList.toggle("na", na); el.classList.toggle("hi", !na && v >= 100 && v < 200); el.classList.toggle("trip", !na && v >= 200);
  el.querySelector(".val").textContent = na ? "not live — recorded" : pct(v);
  el.querySelector("i").style.width = na ? "0" : Math.min(100, v / 5) + "%";
}

function panel(v) {
  const s = $("state"), stop = /TRIP|TAMPER/.test(v.state);
  s.textContent = STATE_TEXT[v.state] || v.state; s.className = v.state === "RUN" ? "run" : v.state === "DEAD" ? "dead" : stop ? "stop" : "wait";
  $("why").textContent = v.state === "TRIP_FAULT" ? FAULT_TEXT[v.fault] || v.fault : v.state === "TAMPER" ? "current flowed with no permit: a bridge" : recorded && recorded.id !== "root" ? "recorded run: Davy saw nothing wrong" : "";
  const na = !!recorded && recorded.id !== "root";
  meter("m1", v.sensors[0], na); meter("m2", v.sensors[1], na); meter("m0", v.gas, false);

  // Compact Davy flame lamp cap & 3-layer defense pills
  $("lampPct").textContent = ((v.gas || 0) / 100).toFixed(1) + "%";
  $("cap").style.transform = `scaleY(${Math.min((v.gas || 0) / 300, 1).toFixed(2)})`;
  const la = $("layer-a"), lb = $("layer-b"), lc = $("layer-c");
  const tripA = v.state === "TRIP_GAS" || v.state === "TRIP_HIGH";
  const tripC = v.state === "TRIP_FAULT" && v.fault === "blind";
  const tripB = v.state === "TAMPER" || v.state === "DEAD" || (v.state === "TRIP_FAULT" && v.fault !== "blind");
  la.className = "layer-pill" + (tripA ? " tripped" : v.gas >= 100 ? " warn" : "");
  lb.className = "layer-pill" + (tripB ? " tripped" : (v.state === "TEST" || v.state === "CHECK" || v.state === "CHECK2") ? " warn" : "");
  lc.className = "layer-pill" + (tripC ? " tripped" : "");

  $("fresh").innerHTML = !v.alive ? '<span class="bad">none — Davy is not running</span>' : na ? "recorded" : liveMode ? '<span class="ok">live · QNX shared memory</span>' : '<span class="ok">fresh, every 100 ms</span>';
  $("power").innerHTML = v.motor ? `<span class="${v.gas >= 200 ? "bad" : "ok"}">ON${v.gas >= 200 ? " — cutting in gas" : ""}</span>` : '<span class="warn">OFF</span>';
  const a = (v.permit & 1) || (v.bridge & 1), b = (v.permit & 2) || (v.bridge & 2);
  $("breakers").innerHTML = `A ${a ? '<span class="ok">closed</span>' : '<span class="warn">open</span>'}${v.bridge & 1 ? ' <span class="bad">(bridged)</span>' : ""} · B ${b ? '<span class="ok">closed</span>' : '<span class="warn">open</span>'}${v.bridge & 2 ? ' <span class="bad">(bridged)</span>' : ""}`;
  $("tested").innerHTML = v.tested ? '<span class="ok">passed</span>' : '<span class="warn">needed</span>';
  if ($("haulage")) $("haulage").textContent = scene.haul.label;

  // Side-by-side comparison: Davy vs. Normal 1-Sensor monitor
  const gassy = v.gas >= 200;
  const setCmp = (id, cls, title, sub) => {
    const el = $(id); el.className = "cmp-card " + cls;
    el.querySelector(".cmp-v").textContent = title;
    el.querySelector(".cmp-s").textContent = sub;
  };
  if (v.motor) {
    setCmp("cmpDavy", gassy ? "danger" : "run", gassy ? "CUTTING IN GAS" : "CUTTING", gassy ? "Physical bypass / defeat" : "Air safe, both breakers ok");
  } else {
    setCmp("cmpDavy", gassy || /TRIP|TAMPER|DEAD/.test(v.state) ? "safe" : "warn", "POWER OFF", !v.alive ? "Fail-safe permit expired" : gassy ? "Stopped before ignition" : "Locked / awaiting start");
  }
  if (v.simple) {
    setCmp("cmpSimple", gassy ? "danger" : (!v.motor ? "warn" : "run"), gassy ? "STILL CUTTING!" : "CUTTING", gassy ? "Fooled in explosive gas" : !v.motor ? "Still live while Davy stopped" : "Sees nothing wrong");
  } else {
    setCmp("cmpSimple", "safe", "POWER OFF", gassy ? "Tripped at 2.0% gas" : "Waiting for start");
  }

  const put = (k, html, cls) => {
    const p = scene.project(k), { el, line, dot } = labels[k], show = p.visible ? "" : "none";
    el.style.display = line.style.display = dot.style.display = show;
    el.style.left = p.x + "px"; el.style.top = p.y - LEADER + "px"; el.className = "lab " + (cls || "");
    if (el.innerHTML !== html) el.innerHTML = html;
    line.setAttribute("x1", p.x); line.setAttribute("y1", p.y); line.setAttribute("x2", p.x); line.setAttribute("y2", p.y - LEADER);
    dot.setAttribute("cx", p.x); dot.setAttribute("cy", p.y); line.setAttribute("class", cls || "");
  };
  const sens = (i) => { const g = v.sensors[i - 1], bag = (i === 1 && v.cheat.startsWith("bag")) || (i === 2 && v.cheat === "bags"); return [`Sensor ${i} ${na ? "" : pct(g)}<small>${bag ? "bagged" : i === 1 && v.cheat === "air" ? "air hose on it" : "methane, on the boom"}</small>`, na ? "" : g >= 200 ? "red" : g >= 100 || bag ? "amber" : "green"]; };
  put("sensor1", ...sens(1)); put("sensor2", ...sens(2));
  put("breakers", `Breakers A ${a ? "●" : "○"}  B ${b ? "●" : "○"}<small>${v.bridge ? "bridged" : "Davy's power gate"}</small>`, v.bridge ? "red" : a && b ? "green" : "amber");
  put("davy", `Davy: ${v.state === "DEAD" ? "not running" : v.state}<small>${liveMode ? "Live QNX safety controller" : "QNX safety controller (simulated here)"}</small>`, stop || v.state === "DEAD" ? "red" : v.state === "RUN" ? "green" : "amber");
  put("vent", "Fresh air in<small>forcing duct, illustrative flow</small>"); put("face", "Coal face<small>gas is freed by cutting</small>");
}

// ---------- live QNX davy-view polling ----------
const PERMIT_MAP = { CHECK: 1, CHECK2: 2, RUN: 3 };
async function pollLive() {
  try {
    const r = await fetch("status.json", { cache: "no-store" });
    if (!r.ok) throw 0;
    const s = await r.json();
    liveView = {
      state: s.state || "DEAD", fault: s.why || "none", motor: !!s.motor, gas: s.gas || 0,
      sensors: Array.isArray(s.sensors) ? s.sensors : [0, 0], tested: !!s.tested, coal: s.coal !== false,
      alive: s.state !== "DEAD", cheat: "", bridge: 0, simple: !!s.simple, permit: PERMIT_MAP[s.state] || 0, jammed: false,
    };
    pushChart(liveView.gas, liveView.sensors[0], liveView.sensors[1]);
    const text = await (await fetch("record", { cache: "no-store" })).text();
    const matches = [...text.matchAll(/^(\d{4}-\S+Z) (\w+) \S+ ?(\w*)/gm)].map((m) => m.slice(1));
    const sig = matches.slice(-6).map((m) => m.join(" ")).join("|");
    if (sig !== lastRecordSig) {
      lastRecordSig = sig;
      $("timeline").innerHTML = "";
      for (const [at, st, why] of matches.slice(-8)) {
        const tm = new Date(at).toLocaleTimeString([], { hour12: false });
        const txt = st === "TRIP_FAULT" && FAULT_TEXT[why] ? `FAULT — ${FAULT_TEXT[why]}` : (STATE_TEXT[st] || st);
        addLine({ t: tm, who: "davy", text: txt, kind: /TRIP|TAMPER|DEAD/.test(st) ? "stop" : st === "RUN" ? "ok" : "" });
      }
    }
  } catch {
    liveView = { ...IDLE, state: "DEAD", alive: false, motor: false };
  }
  setTimeout(pollLive, 250);
}

let last = performance.now(), frames = 0, fpsT = 0, chartTick = 0;
window.demoStats = { fps: 0 };
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  let v = IDLE;
  if (liveMode && liveView) {
    v = liveView;
  } else if (runner) {
    if (!paused) {
      acc += dt * 1000 * speed;
      while (acc >= 100) {
        runner.step();
        acc -= 100;
        chartTick++;
        const sv = runner.view();
        pushChart(sv.gas, sv.sensors[0], sv.sensors[1]);
      }
      while (drawn < runner.events.length) addLine(runner.events[drawn++]);
    }
    v = runner.view();
    if (runner.done && !shown && runner.sc.id !== "shift") { shown = true; showTag(runner.sc, runner.outcome(), v); }
  } else if (recorded) {
    const stepDt = paused ? 0 : dt * speed;
    v = recorded.id === "root" ? { ...IDLE, scId: "root" } : { ...illusView(stepDt), scId: recorded.id, illusT };
    if (!paused) {
      chartTick += stepDt;
      if (chartTick >= 0.25) { chartTick = 0; pushChart(v.gas, NaN, NaN); }
    }
  }
  if (runner && !v.scId) v = { ...v, scId: runner.sc.id };
  if (travelDir !== 0) scene.nudgeTravel(travelDir * dt * 8.5);
  scene.update(v, dt); panel(v); sound.update(v); syncTravelUI();
  frames++; fpsT += dt; if (fpsT >= 1) { window.demoStats.fps = frames / fpsT; frames = fpsT = 0; }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- dialogs ----------
const how = $("how");
$("howBtn").onclick = () => { how.showModal(); $("howBtn").setAttribute("aria-expanded", "true"); };
how.addEventListener("close", () => $("howBtn").setAttribute("aria-expanded", "false"));
const ev = $("evidence");
$("evidenceBtn").onclick = () => openEvidence("root");
document.querySelectorAll("[data-ev]").forEach((b) => (b.onclick = () => openEvidence(b.dataset.ev)));
async function openEvidence(which) {
  if (!ev.open) ev.showModal();
  document.querySelectorAll("[data-ev]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.ev === which)));
  const body = $("evBody"), text = (f) => fetch("evidence/" + f).then((r) => (r.ok ? r.text() : ""));
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  if (which === "root") {
    const md = await text("security-1d90cf6.md"), rows = md.split("\n").filter((l) => /^\| [a-z0-9_]+_t /.test(l));
    const head = md.split("\n").find((l) => l.startsWith("QNX ")) + " · " + md.split("\n").find((l) => l.startsWith("policy id"));
    const known = md.split("\n").filter((l) => /^- root (as visitor_t can still|with no type)/.test(l));
    body.innerHTML = `<p class="note">From <code>judge.sh security</code>, commit 1d90cf6, 2026-12-13. <code>${esc(head)}</code>. Each row is a program running as <b>root</b> (uid 0) under one security type, asking QNX to connect to Davy's channels. "refused" is QNX's own answer.</p>
      <table><tr><th>Root, as type</th><th>davy-power</th><th>davy-interlock</th><th>davy-rig</th></tr>${rows.map((l) => "<tr>" + l.split("|").slice(1, 5).map((c) => { c = c.replace(/\*/g, "").trim(); return `<td class="${c}">${c}</td>`; }).join("") + "</tr>").join("")}</table>
      <h3>What the policy does not stop (same run)</h3><ul>${known.map((k) => `<li class="k">${esc(k.slice(2))}</li>`).join("")}</ul>`;
  } else if (which === "kill") {
    const t = await text("qnx-checks-policy-1d90cf6.txt"), lines = t.split("\n");
    const i = lines.findIndex((l) => l.startsWith("== Cheat 3")), part = lines.slice(i, i + 36).join("\n");
    body.innerHTML = `<p class="note">From <code>judge.sh qnx</code> (checks with the policy), commit 1d90cf6: Davy's processes killed and frozen on QNX while the machine runs.</p><pre>${esc(part)}</pre>`;
  } else if (which === "timing") {
    const md = await text("qnx-scorecard-1d90cf6.md");
    body.innerHTML = `<p class="note">Gas over 2% to both breakers open, measured by Davy's own rig on QNX in QEMU (guest time, TCG, 2 CPUs; not hardware timing). Budget: 310 ms (README).</p><pre>${esc(md.split("\n").filter((l) => l.startsWith("- checks")).join("\n"))}</pre>`;
  } else {
    body.innerHTML = `<p class="note">A real session on QNX 8.0 in QEMU, 14 Dec 2026, recorded with <code>script -r</code> and replayed here at its recorded timing (112 s; plain text: <a href="evidence/qnx-session-84fe755.txt" target="_blank">qnx-session-84fe755.txt</a>). Root by type, the known no-type gap, a gas trip, Davy killed mid-cut, an official's recovery, the power gate frozen.</p><iframe src="terminal.html?rate=2" title="QNX terminal recording" style="width:100%;height:56vh;border:1px solid #36322c;background:#0d0c0b"></iframe>`;
  }
}

window.demo = { load, recover, cam: (c) => selectCam(c), view: () => (liveMode ? liveView : runner ? runner.view() : null), outcome: () => runner?.outcome(), scene, openEvidence };

// Auto-detect live davy-view server (/status.json); otherwise run browser simulation
try {
  const probe = await fetch("status.json", { cache: "no-store" });
  if (probe.ok) {
    liveMode = true;
    $("badge").textContent = "Live · QNX davy-view (/status.json & /record)";
    $("badge").className = "badge live";
    $("disclaimer").textContent = "Connected live to davy-view — read-only telemetry from Davy's running processes.";
    for (const id of ["recover", "resetCard", "tourBtn", "pauseBtn", "coalOn", "speed"]) $(id).disabled = true;
    document.querySelectorAll(".card, [data-act]").forEach((b) => (b.disabled = true));
    pollLive();
  } else {
    throw 0;
  }
} catch {
  if (params.get("card")) load(params.get("card")); else load("shift");
}
if (params.get("cam")) selectCam(params.get("cam"), true);
