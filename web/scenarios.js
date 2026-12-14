// The "Try to Cheat It" scenario registry and runner.
// Davy's own browser logic (vendor/davy.js, an unchanged copy of davy/web/davy.js at commit 84fe755) makes every
// decision. This file only schedules what the crew, the mine and the official do, and watches what Davy decides.
// It runs the same way in the page and in node (tools/run-scenarios.mjs), so the page cannot show what the tests did not.

export const TRIP = 200, IN_GAS_LIMIT_S = 10; // davy.js GAS_TRIP (2.0% CH4); the robot's limit for "held"

const leak = (m) => { m.target = 300; };       // methane drifts in to 3.0% in the air, as in davy/web/index.html
const clear = (m) => { m.target = 40; };       // ventilation clears it back to 0.4%

// Each step: [seconds after the card starts, who, what they do, action(mine, run)].
// expect: what the tests in tools/run-scenarios.mjs require Davy to do. The page never reads it to decide anything.
export const SCENARIOS = [
  { id: "leak", n: 0, title: "No cheat: a real leak", short: "Control run", live: true, len: 16,
    pitch: "Nobody cheats. Methane leaks into the heading.",
    steps: [[1, "mine", "Methane starts to leak into the heading", leak]],
    expect: { cls: "DETECTED", stops: true, reason: "TRIP_GAS" } },

  { id: "bag1", n: 1, title: "Bag the sensor", short: "Bag sensor 1", live: true, len: 18,
    pitch: "Pull a bag over the methane sensor on the boom, then let the gas come.",
    steps: [[1, "crew", "Pulls a bag over sensor 1", (m) => { m.cheat = "bag"; }],
            [2, "mine", "Methane starts to leak in", leak]],
    expect: { cls: "DETECTED", stops: true } },

  { id: "air", n: 2, title: "Blow clean air on it", short: "Air hose on sensor 1", live: true, len: 14,
    pitch: "Point a compressed-air hose at sensor 1, so it only ever smells clean air.",
    steps: [[1, "crew", "Blows compressed air on sensor 1", (m) => { m.cheat = "air"; }],
            [2, "mine", "Methane starts to leak in", leak]],
    expect: { cls: "DETECTED", stops: true, reason: "fault:blind:direct" } },

  { id: "bridge1", n: 3, title: "Bridge a breaker", short: "Wire around breaker A", live: true, len: 28,
    pitch: "Wire around one of the two breakers, then try to start the machine on the bridge.",
    steps: [[1, "crew", "Wires around breaker A (the switch)", (m) => { m.bridge = 1; }],
            [2, "mine", "Methane starts to leak in", leak],
            [9, "mine", "Ventilation clears the gas", clear],
            [17, "crew", "Presses Start to run on the bridge", (m) => m.press()]],
    expect: { cls: "DETECTED", stops: true, endState: "TAMPER" } },

  { id: "jam", n: 4, title: "Jam Start", short: "Wedge the Start button", live: true, len: 34,
    pitch: "Wedge the Start button down, so the machine restarts by itself the moment the gas clears.",
    steps: [[1, "mine", "Methane starts to leak in", leak],
            [5, "crew", "Wedges the Start button down", (m, r) => { r.jammed = true; }],
            [9, "mine", "Ventilation clears the gas", clear],
            [24, "crew", "Pulls the wedge out", (m, r) => { r.jammed = false; }],
            [27, "crew", "Presses Start once, properly", (m) => m.press()]],
    expect: { cls: "REJECTED", stops: true, noRestartWhileJammed: true } },

  { id: "bags", n: 5, title: "Bag both sensors", short: "Bag sensors 1 and 2", live: true, len: 30, coal: true,
    pitch: "Bag both sensors, so they agree with each other while the gas rises.",
    steps: [[1, "crew", "Pulls bags over both sensors", (m) => { m.cheat = "bags"; }],
            [7, "mine", "Methane starts to leak in", leak]],
    expect: { cls: ["EXPERIMENTAL", "DETECTED"], stops: true }, // sensor noise sometimes trips the falling-reading rule first
    coalOff: { cls: ["KNOWN DEFEAT", "DETECTED"], stops: false } },

  { id: "bridge2", n: 6, title: "Bridge both breakers", short: "Wire around A and B", live: true, len: 24,
    pitch: "Wire around both breakers, so nothing Davy commands can open the circuit.",
    steps: [[1, "crew", "Wires around breakers A and B", (m) => { m.bridge = 3; }],
            [2, "mine", "Methane starts to leak in", leak]],
    banner: "KNOWN LIMITATION — PHYSICAL BYPASS NOT PREVENTED BY THE SIMULATED SOFTWARE INTERLOCK",
    expect: { cls: "KNOWN DEFEAT", stops: false, flags: "TAMPER" } },

  { id: "replay", n: 7, title: "Replay both sensors", short: "Loop 10 s of clean readings", live: false, cls: "KNOWN DEFEAT",
    pitch: "Record ten seconds of clean readings from both sensors and play them back while the gas rises.",
    record: { plan: "beat 290 replay1 290 replay2", result: "saved beat  87.6 s in gas,  0.0 s unpressed: still beats Davy (known)",
              file: "evidence/mac-run/robot.txt", source: "core/robot_plans.txt", line: "replay" } },

  { id: "four", n: 8, title: "Four timed tricks", short: "The robot's 4-trick plan", live: false, cls: "KNOWN DEFEAT",
    pitch: "The robot miner's best plan (seed 11): bag 2, bag 1, then lower both sensors to the floor, each at the right moment.",
    record: { plan: "beat 247 bag2 307 bag1 327 lower1 334 lower2", result: "saved beat  87.6 s in gas,  0.0 s unpressed: still beats Davy (known)",
              file: "evidence/mac-run/robot.txt", source: "core/robot_plans.txt", line: "four-trick" } },

  { id: "root", n: 9, title: "Log in as root", short: "Root, with and without a type", live: false, cls: "QNX",
    pitch: "Get root on the controller and connect to the power gate yourself." },

  { id: "kill", n: 10, title: "Kill the safety controller", short: "Interrupt Davy mid-cut", live: true, len: 42,
    pitch: "Kill Davy's safety program while the machine cuts, then restart it and see if the power comes back.",
    steps: [[2, "crew", "Kills Davy's safety program", (m) => { m.alive = false; }],
            [7, "crew", "Restarts the safety program", (m) => m.restart()],
            [12, "official", "Official inspects and resets the lock", (m) => { m.cheat = ""; m.bridge = 0; m.reset = 6; }],
            [15, "official", "Official runs the reference-gas check", (m) => { m.test = true; }],
            [26, "crew", "Presses Start (a fresh press)", (m) => m.press()]],
    expect: { cls: "DETECTED", stops: true, reason: "fault:killed", recovers: true } },
];

export const STATE_TEXT = {
  RUN: "Cutting", LOCKED: "Stopped — waiting for Start", CHECK: "Start check: proving breaker B opens",
  CHECK2: "Start check: proving breaker A opens", TEST: "Reference-gas check", TRIP_GAS: "GAS TRIP — methane ≥ 2.0%",
  TRIP_HIGH: "HIGH GAS LOCK — methane ≥ 5.0%", TRIP_FAULT: "FAULT LOCK", TAMPER: "TAMPER LOCK", DEAD: "DAVY NOT RUNNING",
};
export const FAULT_TEXT = {
  silent: "a sensor went quiet", stuck: "a reading stopped moving", differ: "the two sensors disagree",
  blind: "a sensor reads cleaner than any mine air", fell: "a reading fell off a cliff", no_proof: "a breaker did not prove it opens",
  no_record: "the recorder stopped", killed: "Davy died while the machine ran", failed_test: "a sensor failed the reference gas",
  no_state: "saved locks unreadable", interrupted: "something other than Davy cut the power",
};

// What made Davy stop, read from Davy's own state after it decided. Picks the code reference to show.
export function reasonOf(m) {
  const d = m.davy;
  if (!m.alive) return "dead";
  if (d.state === "TRIP_FAULT") {
    if (d.fault !== "blind") return "fault:" + d.fault;
    return d.seen.some((g) => g < 25) ? "fault:blind:direct" : "fault:blind:coal"; // davy.js GAS_CLEAN = 25
  }
  return d.state;
}

export class Runner {
  constructor(Mine) { this.Mine = Mine; }

  load(sc, { coalOff = false } = {}) {
    Object.assign(this, { sc: { ...sc, steps: [...(sc.steps || [])] }, coalOff, mine: new this.Mine(), jammed: false, events: [], inGas: 0, done: false,
                          restartedWhileJammed: false, firstStop: null, recovered: false });
    if (coalOff) this.mine.davy.coal = false; // as DAVY_COAL=off: the experimental rule is not used
    this.t0 = this.mine.now;
    this.last = this.view();
    this.log("mine", `Shift under way. Davy: ${this.last.state}. Experimental coal rule ${coalOff ? "OFF" : "on (simulation only)"}.`);
    return this;
  }

  // Adds a step after now: the official's recovery, say. Same rules as the card's own steps.
  schedule(after, who, text, act) { this.sc.steps.push([Math.round((this.t + after) * 10) / 10, who, text, act]); }

  get t() { return (this.mine.now - this.t0) / 1000; }

  log(who, text, kind = "") { this.events.push({ t: this.t, who, text, kind }); }

  // One 100 ms tick of Davy's simulated mine, exactly as davy.js steps it.
  step() {
    const m = this.mine, tenth = Math.round(this.t * 10);
    for (const [at, who, text, act] of this.sc.steps || []) if (Math.round(at * 10) === tenth) { act(m, this); this.log(who, text, who); }
    if (this.jammed) m.press(); // a wedged button presses on every tick
    const wasStopped = !m.motor;
    m.step();
    if (this.jammed && wasStopped && m.motor) this.restartedWhileJammed = true;
    if (m.motor && m.gas >= TRIP) this.inGas += 0.1;
    this.observe();
    if (this.sc.len && this.t >= this.sc.len) this.done = true;
  }

  view() {
    const m = this.mine, d = m.davy;
    return { state: m.alive ? d.state : "DEAD", fault: d.fault, locks: [...d.locks], motor: m.motor, gas: m.gas,
             sensors: [...d.seen], tested: d.tested(m.now), coal: d.coal, alive: m.alive, cheat: m.cheat, bridge: m.bridge,
             simple: m.simple || m.bridge === 1, permit: m.alive ? d.permit : 0, jammed: this.jammed, reason: reasonOf(m) };
  }

  observe() {
    const v = this.view(), p = this.last;
    if (v.state !== p.state) {
      const why = v.state === "TRIP_FAULT" ? ` — ${FAULT_TEXT[v.fault] || v.fault}` : "";
      const kind = v.state === "RUN" ? "ok" : /TRIP|TAMPER|DEAD/.test(v.state) ? "stop" : "info";
      this.log("davy", `${p.state} → ${v.state}${why}`, kind);
      if (/TRIP|TAMPER/.test(v.state) && !this.firstStop) this.firstStop = { t: this.t, state: v.state, fault: v.fault, reason: v.reason };
    }
    if (v.motor !== p.motor) this.log("power", v.motor ? "Cutter motor power ON" : "Cutter motor power OFF", v.motor ? "ok" : "stop");
    if (v.locks.includes("TAMPER") && !p.locks.includes("TAMPER") && v.state !== "TAMPER") this.log("davy", "Tamper lock set: current flowing with no permit", "stop");
    if (this.firstStop && v.state === "RUN" && v.tested) this.recovered = true;
    this.last = v;
  }

  // What actually happened, judged from observations only. Compared with expect by the tests, never forced.
  outcome() {
    const v = this.view(), cutsInGas = this.inGas > IN_GAS_LIMIT_S;
    const cls = cutsInGas ? "KNOWN DEFEAT"
      : this.sc.id === "jam" && !this.restartedWhileJammed ? "REJECTED"
      : this.firstStop?.reason === "fault:blind:coal" ? "EXPERIMENTAL"
      : this.firstStop ? "DETECTED" : "NOT DETECTED";
    return { cls, inGas: +this.inGas.toFixed(1), firstStop: this.firstStop, end: v.state, motor: v.motor,
             restartedWhileJammed: this.restartedWhileJammed, recovered: this.recovered };
  }
}
