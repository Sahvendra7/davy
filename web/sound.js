// Optional synthesized sound (Web Audio, no audio files, 100% offline). Off until the user turns it on.
// Synthesizes drum rumble + coal-shearing crackle, breaker contactor clunk, compressed-air hiss,
// electrical arc buzz on bridged breakers, and distinct methane klaxon vs. tamper alarm.
export function createSound() {
  let ctx = null, rumble, crackle, airHiss, arcBuzz, arcOsc, klaxon, tone, wasPowered = null, on = false;

  function makeNoiseBuffer(seconds, brown = false) {
    const len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else d[i] = w;
    }
    return buf;
  }

  function start() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const brownBuf = makeNoiseBuffer(2, true), whiteBuf = makeNoiseBuffer(2, false);

    // 1. Cutter drum rumble (brown noise + 42 Hz sawtooth hum)
    const noise = ctx.createBufferSource(); noise.buffer = brownBuf; noise.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 140;
    const hum = ctx.createOscillator(); hum.type = "sawtooth"; hum.frequency.value = 42;
    const humLp = ctx.createBiquadFilter(); humLp.type = "lowpass"; humLp.frequency.value = 90;
    rumble = ctx.createGain(); rumble.gain.value = 0;
    noise.connect(lp).connect(rumble); hum.connect(humLp).connect(rumble); rumble.connect(ctx.destination);

    // 2. Coal-shearing & rock-pick crackle (bandpass white noise)
    const cSrc = ctx.createBufferSource(); cSrc.buffer = whiteBuf; cSrc.loop = true;
    const cBp = ctx.createBiquadFilter(); cBp.type = "bandpass"; cBp.frequency.value = 1150; cBp.Q.value = 1.6;
    crackle = ctx.createGain(); crackle.gain.value = 0;
    cSrc.connect(cBp).connect(crackle); crackle.connect(ctx.destination);

    // 3. Compressed-air hose hiss (high-pass white noise)
    const aSrc = ctx.createBufferSource(); aSrc.buffer = whiteBuf; aSrc.loop = true;
    const aHp = ctx.createBiquadFilter(); aHp.type = "highpass"; aHp.frequency.value = 2600;
    airHiss = ctx.createGain(); airHiss.gain.value = 0;
    aSrc.connect(aHp).connect(airHiss); airHiss.connect(ctx.destination);

    // 4. Bridged-breaker electrical arc buzz (120 Hz sawtooth + high-pass crackle)
    arcOsc = ctx.createOscillator(); arcOsc.type = "sawtooth"; arcOsc.frequency.value = 120;
    const arcBp = ctx.createBiquadFilter(); arcBp.type = "bandpass"; arcBp.frequency.value = 1800; arcBp.Q.value = 2.0;
    arcBuzz = ctx.createGain(); arcBuzz.gain.value = 0;
    arcOsc.connect(arcBp).connect(arcBuzz); arcBuzz.connect(ctx.destination);

    // 5. Two-tone methane klaxon / rapid tamper siren
    tone = ctx.createOscillator(); tone.type = "square"; tone.frequency.value = 660;
    klaxon = ctx.createGain(); klaxon.gain.value = 0;
    tone.connect(klaxon).connect(ctx.destination);

    noise.start(); hum.start(); cSrc.start(); aSrc.start(); arcOsc.start(); tone.start();
  }

  function clunk() {
    const now = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(115, now); o.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    g.gain.setValueAtTime(0.65, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    o.connect(g).connect(ctx.destination); o.start(now); o.stop(now + 0.3);
  }

  return {
    toggle() { on = !on; if (on && !ctx) start(); if (ctx) on ? ctx.resume() : ctx.suspend(); return on; },
    update(v) {
      const powered = !!(((v.permit & 1) || (v.bridge & 1)) && ((v.permit & 2) || (v.bridge & 2)));
      if (!on || !ctx) { wasPowered = powered; return; }
      const now = ctx.currentTime;
      rumble.gain.setTargetAtTime(v.motor ? 0.22 : 0, now, v.motor ? 0.55 : 0.22);
      crackle.gain.setTargetAtTime(v.motor ? 0.028 + Math.random() * 0.018 : 0, now, 0.08);
      airHiss.gain.setTargetAtTime(v.cheat === "air" ? 0.055 : 0, now, 0.06);
      const arcing = (v.bridge > 0) && (v.state === "TAMPER" || (v.gas >= 200 && v.motor) || v.state === "CHECK" || v.state === "CHECK2");
      arcBuzz.gain.setTargetAtTime(arcing ? 0.05 + Math.random() * 0.04 : 0, now, 0.03);
      if (arcing) arcOsc.frequency.setValueAtTime(110 + Math.random() * 60, now);

      if (wasPowered && !powered) clunk();
      wasPowered = powered;

      const tamper = v.state === "TAMPER" || v.state === "TRIP_FAULT";
      const gasAlarm = v.gas >= 200;
      if (gasAlarm) {
        klaxon.gain.setTargetAtTime(0.04, now, 0.03);
        tone.frequency.setValueAtTime(Math.floor(now * 2) % 2 ? 880 : 660, now);
      } else if (tamper) {
        klaxon.gain.setTargetAtTime(Math.floor(now * 5) % 2 ? 0.032 : 0.004, now, 0.02);
        tone.frequency.setValueAtTime(980, now);
      } else {
        klaxon.gain.setTargetAtTime(0, now, 0.04);
      }
    },
  };
}
