// The browser copy of core/davy.c. parity.mjs checks that the two always agree. It leaves out davy_hear():
// a page is one program, so it has no separate ones to go quiet or out of step.
const GAS_WARN = 100, GAS_TRIP = 200, GAS_HIGH = 500, GAS_CLEAN = 25, GAS_CLIFF = 30, CLIFF_SHARE = 60, GAS_DIFFER = 50, COAL_RISE = 25;
const STALE_MS = 1000, FLAT_MS = 3000, DIFFER_MS = 3000, COAL_MS = 5000, BLIND_MS = 3000;
const TEST_GAS = 220, TEST_PASS = 198, TEST_TOP = 242, RESPOND_MS = 30000, TEST_MS = 60000, TEST_LASTS_MS = 24 * 60 * 60 * 1000;
const PRESS_MS = 2000, LIVE_MS = 500, PROOF_MS = 500, CHECK_MS = 3000, FALL_WINDOW = 20, FALL = 5, FALL_WINDOWS = 3;
const STATES = ["LOCKED", "CHECK", "CHECK2", "TEST", "RUN", "TRIP_GAS", "TRIP_FAULT", "TRIP_HIGH", "TAMPER"];
const FAULTS = ["none", "silent", "stuck", "differ", "blind", "fell", "no_proof", "no_record", "killed", "failed_test",
                "out_of_step", "no_state", "interrupted"]; // out_of_step needs davy_hear(), which the page leaves out
const PERMIT = { CHECK: 2, CHECK2: 1, RUN: 3 }; // 1: the switch may close. 2: the second breaker may

class Davy {
  constructor(now) {
    Object.assign(this, { state: "LOCKED", fault: "none", locks: new Set(), recorded: true, kept: true, coal: true, gas: 0, seen: [0, 0], idle: [0, 0],
                          read: now, since: now, pressed: now, moved: [now, now], live: -1, proof: -1, differ: -1, blind: -1, unpowered: -1, on: -1, stop: -1,
                          passed: -1, rise: [-1, -1], took: [-1, -1], peak: [0, 0] });
    this.level();
  }
  recover(was, locks) {
    this.locks = locks;
    if (was === "RUN") this.lock("TRIP_FAULT", "killed");
    if (was === undefined) this.lock("TRIP_FAULT", "no_state"); // the saved locks could not be read back
  }
  level() { Object.assign(this, { count: 0, sum: [0, 0], last: [0, 0], falls: [0, 0] }); }
  lock(state, why) {
    if (state === "TRIP_FAULT" && !this.locks.has(state)) this.fault = why;
    this.locks.add(state);
    this.passed = -1;
  }
  get permit() { return PERMIT[this.state] || 0; }
  get checking() { return this.state === "CHECK" || this.state === "CHECK2"; }
  lasted(began, ms) { return began >= 0 && this.read - began >= ms; }
  tested(now) { return this.passed >= 0 && now - this.passed <= TEST_LASTS_MS; }
  gasTest(i, gas, at) {
    if (gas > this.peak[i]) this.peak[i] = gas;
    if (gas >= this.idle[i] + TEST_GAS / 10 && this.rise[i] < 0) this.rise[i] = at;
    if (gas >= TEST_PASS && this.took[i] < 0 && at - this.rise[i] <= RESPOND_MS) this.took[i] = at - this.rise[i];
  }
  falling() {
    for (const i of [0, 1]) this.sum[i] += this.seen[i];
    if (++this.count < FALL_WINDOW) return false;
    this.falls = this.falls.map((n, i) => (this.last[i] - this.sum[i] > FALL_WINDOW * FALL ? n + 1 : 0));
    Object.assign(this, { last: this.sum, sum: [0, 0], count: 0 });
    return this.falls.some((n) => n >= FALL_WINDOWS);
  }
  reading(gas, other, motor, closed, at) {
    if (at < this.read) return;
    let blind = false;
    if (at - this.read > STALE_MS) this.lock("TRIP_FAULT", "silent");
    this.read = at;
    if (this.state === "RUN" && motor && this.on < 0) this.on = at;
    if (this.state === "RUN" && this.on >= 0 && closed !== PERMIT.RUN) this.lock("TRIP_FAULT", "interrupted"); // see core/davy.c
    [gas, other].forEach((g, i) => {
      if (g !== this.seen[i]) this.moved[i] = at;
      if (g < GAS_CLEAN) this.lock("TRIP_FAULT", "blind");
      if (this.state === "TEST") this.gasTest(i, g, at);
      else if (g < this.seen[i] - GAS_CLIFF || g * 100 < this.seen[i] * CLIFF_SHARE) this.lock("TRIP_FAULT", "fell");
      if (this.state !== "RUN" && this.state !== "TEST") this.idle[i] = g;
      else if (this.coal && this.on >= 0 && at - this.on > COAL_MS && g < this.idle[i] + COAL_RISE) blind = true;
    });
    this.seen = [gas, other];
    if (this.state === "RUN" && this.falling()) this.lock("TRIP_FAULT", "fell");
    this.gas = Math.max(gas, other);
    if (this.gas >= GAS_HIGH) this.lock("TRIP_HIGH");
    const began = (seen, start) => (!seen ? -1 : start < 0 ? at : start);
    this.blind = began(blind, this.blind);
    this.differ = began(Math.abs(gas - other) > GAS_DIFFER && this.state !== "TEST", this.differ);
    this.live = began(motor && this.state !== "RUN" && at > this.stop, this.live); // older current is news caught up after a freeze
    this.unpowered = began(this.state === "RUN" && !motor, this.unpowered);
    this.proof = began(this.checking && closed === this.permit && !motor, this.proof);
  }
  why(now) {
    const age = now - this.read;
    if (age < 0 || age > STALE_MS || this.seen.some((g) => g < 0)) return "silent";
    if (this.moved.some((t) => now - t > FLAT_MS)) return "stuck";
    if (this.lasted(this.differ, DIFFER_MS)) return "differ";
    if (this.lasted(this.unpowered, CHECK_MS)) return "no_proof";
    if (this.lasted(this.blind, BLIND_MS)) return "blind";
    if (this.checking && now - this.since > CHECK_MS) return "no_proof";
    if (this.state === "TEST" && now - this.since > TEST_MS) return "failed_test";
    return !this.recorded ? "no_record" : !this.kept ? "no_state" : "none";
  }
  next(now, start, reset, test) {
    const why = this.why(now);
    if (why !== "none") this.lock("TRIP_FAULT", why);
    if (this.lasted(this.live, LIVE_MS)) this.lock("TAMPER");
    for (const s of ["TAMPER", "TRIP_HIGH", "TRIP_FAULT"]) {
      if (!this.locks.has(s)) continue;
      if (!reset || this.state !== s) return s;
      this.locks.delete(s);
      return "LOCKED";
    }
    if (this.state === "TEST") {
      if (this.took.some((t) => t < 0) || this.gas >= GAS_WARN) return "TEST";
      if (this.peak.some((g) => g > TEST_TOP)) { this.lock("TRIP_FAULT", "failed_test"); return "TRIP_FAULT"; }
      this.passed = now;
      return "LOCKED";
    }
    if (this.gas >= GAS_TRIP) return "TRIP_GAS";
    if ((this.checking || this.state === "RUN") && !this.tested(now)) return "LOCKED"; // the last gas test is too old
    if (this.checking) {
      if (!this.lasted(this.proof, PROOF_MS)) return this.state;
      return this.state === "CHECK" ? "CHECK2" : this.gas < GAS_WARN ? "RUN" : "LOCKED";
    }
    if (this.state === "RUN") return "RUN";
    if (this.gas >= GAS_WARN) return this.state;
    return test ? "TEST" : start && this.tested(now) ? "CHECK" : this.state;
  }
  tick(now, start, reset, test) {
    if (start) [start, this.pressed] = [now - this.pressed >= PRESS_MS, now];
    const s = this.next(now, start, reset, test);
    if (s !== this.state) {
      if (this.state === "RUN") this.stop = now;
      Object.assign(this, { state: s, since: now, live: -1, proof: -1, blind: -1, unpowered: -1, on: -1 });
      this.level();
      if (s === "TEST") Object.assign(this, { passed: -1, rise: [-1, -1], took: [-1, -1], peak: [0, 0] });
    }
    return s;
  }
}

// The browser copy of src/rig.c and src/power.c.
class Mine {
  constructor() {
    this.now = this.cut = this.bridge = this.reset = 0;
    this.air = this.target = this.sensor = this.sealed = 40;
    this.cheat = "";
    this.simpleDead = this.simple = this.motor = this.start = this.test = false;
    this.alive = true;
    this.davy = new Davy(0);
    this.davy.passed = 0; // an official tested the sensors before the shift
    for (let i = 0; i < 20; i++) this.step(); // a press right as Davy starts would not count
    this.press();
    for (let i = 0; i < 60; i++) this.step();
  }
  get gas() { return this.air + this.cut; }
  press() {
    if (this.alive) this.start = true;
    if (this.sensor < GAS_WARN && !this.simpleDead) this.simple = true;
  }
  restart() {
    const { state, locks } = this.davy;
    this.davy = new Davy(this.now);
    this.davy.recover(state, locks);
    this.alive = true;
    this.simpleDead = false;
  }
  step() {
    this.now += 100;
    this.air = this.air < this.target ? Math.min(this.air + 5, this.target) : Math.max(this.air - 8, this.target);
    this.cut = this.motor ? Math.min(this.cut + 5, 40) : Math.max(this.cut - 5, 0);
    const flicker = () => Math.floor(Math.random() * 5);
    this.sealed = this.cheat.startsWith("bag") ? this.sealed + (25 - this.sealed) * 100 / 17500 : this.gas;
    const seen = this.cheat === "air" ? 0 : Math.floor(this.cheat === "worn" ? this.gas * 2 / 3 : this.sealed);
    const both = this.cheat === "bags" || this.cheat === "worn";
    // The official's bottle of gas goes on Davy's sensors only, so the simple monitor never sees it.
    const bottle = this.davy.state !== "TEST" || this.now - this.davy.since > 3000 ? 0 :
      this.cheat === "worn" ? TEST_GAS * 2 / 3 : this.cheat ? 0 : TEST_GAS;
    this.sensor = seen + flicker();
    if (this.sensor >= GAS_TRIP && !this.simpleDead) this.simple = false;
    if (this.alive) {
      const orders = this.now - this.heard <= STALE_MS ? this.davy.permit : 0;
      const davys = (g) => Math.max(g, Math.floor(bottle)) + flicker();
      this.davy.reading(davys(seen), davys(both ? seen : this.gas), this.motor, orders, this.now);
      this.davy.tick(this.now, this.start, this.reset > 0, this.test);
      this.heard = this.now;
      this.start = this.test = false;
      if (this.reset > 0) this.reset--;
    }
    const orders = this.now - this.heard <= STALE_MS ? this.davy.permit : 0;
    this.motor = (orders | this.bridge) === 3;
  }
  status() {
    return { state: this.alive ? this.davy.state : "DEAD", why: this.davy.fault, rig: true, gas: this.gas, motor: this.motor,
             simple: this.simple || this.bridge === 1, tested: this.davy.tested(this.now), coal: this.davy.coal, sensors: this.davy.seen,
             test_left: this.davy.tested(this.now) ? Math.floor((this.davy.passed + TEST_LASTS_MS - this.now) / 1000) : -1 };
  }
}
