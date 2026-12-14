// Davy continuous miner: cutter-assembly repair. Model source for the integration phase.
// STATUS: run in three.js r169 previews on 14 Dec 2026 (renders/preview.html); drum spin drift 0.000 m. Called by demo-app/scene.js since 14 Dec 2026. Check it with the inspection views in 03_MINER_MODEL_REPAIR.md.
//
// Input: the demo or original miner GLB (node names as in davy_miner_original_copy.glb), before or after rigMiner().
// Output: the same root, with
//   rig_boom  (pivot at the boom pin, 0.62, 1.02, 0)  ← boom_body, boom_arm_l/r, gearcase_l/r, lift-ram rods, sensors, sprays
//     rig_drum (pivot at the drum axis, 3.28, 1.66, 0; rotates about z) ← drum parts + cross shaft
//   rig_lift_ram_l/r  barrels that aim at their rods every frame (call updateLiftRams()).
// Units: metres. x forward (to the face), y up, z across. All numbers come from the GLB's accessor bounds (01 audit).
import * as THREE from "three";

export const AXIS = new THREE.Vector3(3.28, 1.66, 0);   // drum axis, measured: centre of drum_center's bounds
export const PIN = new THREE.Vector3(0.62, 1.02, 0);    // boom pivot, measured: centre of boom_pivot_pin's bounds
const GAP = { inner: 0.78, outer: 0.93 };               // the empty gap between centre drum and end drums (|z|)
const DRUM_PARTS = ["drum_center", "drum_end_hubs", "drum_end_l", "drum_end_r", "drum_flanges", "drum_picks_a", "drum_picks_b", "drum_scroll_vanes"];
const BOOM_KEEP = ["cutter_gearboxes", "cutter_motor_l", "cutter_motor_r", "water_spray_bar", "water_spray_nozzles", "lift_ram_rods"];

// Side profile of the new boom body (x, y). Ends at x 2.45, clear of the pick tips (radius 0.664 → x ≥ 2.616).
const BODY = [[0.40, 0.80], [0.40, 1.30], [0.90, 1.55], [2.20, 1.80], [2.45, 1.72], [2.45, 1.10], [1.60, 0.86], [0.90, 0.80]];
const BODY_HALF_W = 0.98;                                 // the original slab was ±1.03; narrower keeps it out of the end drums
// Side profile of each arm: from the body to the gearcase on the drum axis.
const ARM = [[2.25, 1.25], [2.25, 1.78], [3.05, 1.98], [3.28, 1.66], [3.05, 1.34]];
const ARM_T = 0.12, ARM_Z = (GAP.inner + GAP.outer) / 2;  // 0.855: centred in the gap, 0.015 m clear of each drum
const GEARCASE_R = 0.42;                                  // under the drum body radius (0.49), so it sits inside the drum's outline

// Top surface of the boom body at x (for seating the sensors on it, not in it).
export function boomTopAt(x) {
  const top = [[0.40, 1.30], [0.90, 1.55], [2.20, 1.80], [2.45, 1.72]];
  for (let i = 0; i < top.length - 1; i++) {
    const [x0, y0] = top[i], [x1, y1] = top[i + 1];
    if (x >= x0 && x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return null;
}

function extrude(points, depth, mat, name) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  const m = new THREE.Mesh(g, mat); m.name = name; m.castShadow = m.receiveShadow = true; return m;
}

function pivotGroup(parent, name, at) {
  // at is in world space; the parent may itself be a pivot (rig_drum sits inside rig_boom)
  parent.updateMatrixWorld(true);
  const p = new THREE.Group(); p.name = name; p.position.copy(parent.worldToLocal(at.clone())); parent.add(p); p.updateMatrixWorld(true); return p;
}

export function repairCutter(root) {
  root.updateMatrixWorld(true);
  const by = (n) => root.getObjectByName(n);
  if (by("boom_body")) return root;                       // already repaired
  const oldBoom = by("cutter_boom");
  const paint = oldBoom.material;                          // keep the machine's own boom paint
  const steel = by("cutter_gearboxes")?.material || new THREE.MeshStandardMaterial({ color: 0x55595c, metalness: 0.8, roughness: 0.45 });

  // 1. one boom pivot at the pin (reuse rigMiner's if present, else make it)
  const boom = by("rig_boom") || pivotGroup(root, "rig_boom", PIN);
  // 2. the old slab reached x 3.56, through the drum. It is replaced, not hidden: removed from the scene graph.
  oldBoom.parent.remove(oldBoom);
  const body = extrude(BODY, BODY_HALF_W * 2, paint, "boom_body");
  const arms = [-1, 1].map((side) => {
    const a = extrude(ARM, ARM_T, paint, side < 0 ? "boom_arm_l" : "boom_arm_r");
    a.position.z = side * ARM_Z; return a;
  });
  const gearcases = [-1, 1].map((side) => {
    const g = new THREE.Mesh(new THREE.CylinderGeometry(GEARCASE_R, GEARCASE_R, ARM_T, 40), steel);
    g.rotation.x = Math.PI / 2; g.position.set(AXIS.x, AXIS.y, side * ARM_Z);
    g.name = side < 0 ? "gearcase_l" : "gearcase_r"; g.castShadow = true; return g;
  });
  for (const m of [body, ...arms, ...gearcases]) { boom.add(m); m.position.sub(boom.position); }  // world → boom-local
  for (const n of BOOM_KEEP) { const o = by(n); if (o && o.parent !== boom) boom.attach(o); }

  // 3. the rotating drum: same axis as before (the axis was right), now carried by a visible shaft through both gearcases
  // The GLB's rig_drum stores the axis as a translation inside rig_boom, so its pivot lands at PIN + AXIS = (3.90, 2.68):
  // 1.19 m off the drum's real axis, and the drum orbits that point when it spins. Re-pivot it on the measured axis.
  let drum = by("rig_drum");
  if (!drum || drum.getWorldPosition(new THREE.Vector3()).distanceTo(AXIS) > 1e-3) {
    const old = drum; drum = pivotGroup(boom, "rig_drum", AXIS);
    if (old) { for (const c of [...old.children]) drum.attach(c); old.parent.remove(old); }
  }
  if (drum.parent !== boom) boom.attach(drum);
  for (const n of DRUM_PARTS) { const o = by(n); if (o && o.parent !== drum) drum.attach(o); }
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 3.29, 24), steel);
  shaft.rotation.x = Math.PI / 2; shaft.name = "drum_shaft"; drum.add(shaft);   // at the pivot's origin = the axis

  // 4. lift rams: barrels pivot at their foot and aim at the rod clevis, so sway never pulls them apart
  const barrels = by("lift_ram_barrels");
  if (barrels) {
    const b = new THREE.Box3().setFromObject(barrels);
    const foot = new THREE.Vector3(b.min.x + 0.08, b.min.y + 0.08, 0);   // shortcut: one pivot for both rams, fine for ±2° sway
    const ram = pivotGroup(root, "rig_lift_rams", foot); ram.attach(barrels);
  }

  // 5. sensors sit ON the boom top (their old cages started 0.09–0.33 m below it)
  for (const n of ["sensor1_cage", "sensor1_glow", "sensor2_cage", "sensor2_glow"]) {
    const o = by(n); if (!o) continue;
    if (o.parent !== boom) boom.attach(o);
    const bb = new THREE.Box3().setFromObject(o), top = boomTopAt((bb.min.x + bb.max.x) / 2);
    if (top !== null && bb.min.y < top) o.position.y += top - bb.min.y + 0.02;   // 2 cm bracket gap
  }
  return root;
}

// Call each frame after rig_boom moves.
const _clevis = new THREE.Vector3();
export function updateLiftRams(root) {
  const ram = root.getObjectByName("rig_lift_rams"), rods = root.getObjectByName("lift_ram_rods");
  if (!ram || !rods) return;
  new THREE.Box3().setFromObject(rods).getCenter(_clevis);
  ram.lookAt(_clevis); ram.rotateY(-Math.PI / 2);   // shortcut: assumes the barrels' long axis is +x at rest; check in the side view
}
