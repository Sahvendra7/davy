// Replays runs from the C logic through the browser copy. Usage: build/test --trace | node web/parity.mjs
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("davy.js", import.meta.url), "utf8");
const { Davy, STATES, FAULTS } = new Function(source + "; return { Davy, STATES, FAULTS }")();
let d, steps = 0, stopped = 0;
const seen = new Set();
for (const line of readFileSync(0, "utf8").trim().split("\n")) {
  const [op, ...text] = line.split(" ");
  const n = text.map(Number);
  if (op === "i") d = new Davy(n[0]);
  if (op === "k") (d = new Davy(n[0])).recover(n[1] < 0 ? undefined : STATES[n[1]], new Set(STATES.filter((_, i) => n[2] & 1 << i)));
  if (op === "r") d.reading(n[0], n[1], !!n[2], n[3], n[4]);
  if (op === "x") d.passed -= n[0];
  if (op === "t") {
    d.recorded = !!n[6];
    d.kept = !!n[8];
    d.coal = !!n[9];
    const was = d.state, want = STATES[n[4]] + FAULTS[n[5]] + !!n[7], got = d.tick(n[0], !!n[1], !!n[2], !!n[3]) + d.fault + d.tested(n[0]);
    if (want.startsWith("LOCKED") && was === "RUN") stopped++;
    seen.add(d.state).add(d.fault);
    if (got !== want) { console.error(`parity: step ${steps}: C says ${want}, browser says ${got}`); process.exit(1); }
    steps++;
  }
}
const all = [...STATES, ...FAULTS].filter((s) => s !== "out_of_step"); // the page has no separate programs
if (all.some((s) => !seen.has(s))) { console.error("parity: never happened:", ...all.filter((s) => !seen.has(s))); process.exit(1); }
if (!stopped) { console.error("parity: a test never ran out while the machine ran"); process.exit(1); }
console.log(`parity: browser copy matches C over ${steps} steps, ${stopped} of them a machine stopped because its gas test ran out`);
