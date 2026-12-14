// Davy shuttle car: an original, generic electric shuttle car for the room-and-pillar scene. Model source.
// STATUS: written in the visual sprint, NOT YET RUN OR RENDERED. Dimensions are design choices sized to the miner and
// the 6 m roadway (see 04_SHUTTLE_CAR_DESIGN.md), not a manufacturer's specification. No brand, logo or copied design.
//
// Local axes: x along the car, +x = receiving (inby) end, which goes under the miner's discharge conveyor;
// y up, ground at y = 0; z across. Origin: ground level, centre of the receiving end's bumper face.
// Named groups: body, payload_conveyor, discharge_boom (pivot: discharge_hinge), wheel_fl/fr/rl/rr, operator_cab,
// cable_reel, lights_inby, lights_outby, beacon, coal_load. Approx. 9–11k triangles.
import * as THREE from "three";

export const SHUTTLE = {
  length: 8.6, width: 2.9, wheelR: 0.5, wheelW: 0.45, wheelX: [-1.4, -7.2], track: 1.2,
  deckInby: 0.30, sideInby: 0.55, sideMid: 1.0, canopy: 1.45, dischargeTip: 1.30,
};

const M = {
  paint: new THREE.MeshStandardMaterial({ name: "sc_graphite_paint", color: 0x3a3d40, roughness: 0.62, metalness: 0.35 }),
  trim: new THREE.MeshStandardMaterial({ name: "sc_safety_orange", color: 0xc8611f, roughness: 0.55, metalness: 0.2 }),
  steel: new THREE.MeshStandardMaterial({ name: "sc_worn_steel", color: 0x6b6e70, roughness: 0.45, metalness: 0.85 }),
  rubber: new THREE.MeshStandardMaterial({ name: "sc_tyre_rubber", color: 0x121212, roughness: 0.92, metalness: 0.0 }),
  cable: new THREE.MeshStandardMaterial({ name: "sc_trailing_cable", color: 0x0d0d0d, roughness: 0.7 }),
  coal: new THREE.MeshStandardMaterial({ name: "sc_coal_load", color: 0x15140f, roughness: 0.78, metalness: 0.1, flatShading: true }),
  lens: new THREE.MeshStandardMaterial({ name: "sc_headlight", color: 0xfff1d6, emissive: 0xffe2b0, emissiveIntensity: 1.6 }),
  marker: new THREE.MeshStandardMaterial({ name: "sc_marker_red", color: 0x6a0d08, emissive: 0xd0261a, emissiveIntensity: 1.2 }),
  amber: new THREE.MeshStandardMaterial({ name: "sc_beacon_amber", color: 0x7a4a08, emissive: 0xffa21f, emissiveIntensity: 0.0, transparent: true, opacity: 0.85 }),
};

const box = (name, w, h, d, mat, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.name = name; m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true; return m;
};

// A side wall whose height falls from sideMid to sideInby over the receiving end (so the miner's tail can reach in).
function sideWall(name, z) {
  const S = SHUTTLE, s = new THREE.Shape();
  s.moveTo(0, 0.25); s.lineTo(0, S.sideInby); s.lineTo(-1.8, S.sideMid); s.lineTo(-S.length + 1.7, S.sideMid);
  s.lineTo(-S.length + 1.7, 0.25); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false }); g.translate(0, 0, -0.04);
  const m = new THREE.Mesh(g, M.paint); m.name = name; m.position.z = z; m.castShadow = true; return m;
}

function wheel(name, x, z) {
  const S = SHUTTLE, w = new THREE.Group(); w.name = name; w.position.set(x, S.wheelR, z);
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(S.wheelR, S.wheelR, S.wheelW, 32), M.rubber); tyre.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, S.wheelW + 0.02, 16), M.steel); rim.rotation.x = Math.PI / 2;
  for (let i = 0; i < 16; i++) {                                    // tread lugs, so the wheel visibly turns
    const lug = box("lug", 0.08, 0.04, S.wheelW * 0.9, M.rubber, 0, 0, 0);
    const a = (i / 16) * Math.PI * 2; lug.position.set(Math.cos(a) * S.wheelR, Math.sin(a) * S.wheelR, 0); lug.rotation.z = a; w.add(lug);
  }
  w.add(tyre, rim); return w;
}

export function buildShuttleCar({ load = 0.6 } = {}) {
  const S = SHUTTLE, car = new THREE.Group(); car.name = "shuttle_car";
  const body = new THREE.Group(); body.name = "body"; car.add(body);
  const halfW = S.width / 2;

  // chassis and wheel pods (wheels sit inside the body line, as on low-seam haulage cars)
  body.add(box("chassis", S.length - 0.2, 0.22, S.width - 0.5, M.paint, -S.length / 2, 0.36, 0));
  for (const x of S.wheelX) for (const z of [-1, 1]) body.add(box("wheel_pod", 1.35, 0.55, 0.12, M.paint, x, 0.62, z * (halfW - 0.06)));
  body.add(sideWall("side_wall_l", -halfW + 0.04), sideWall("side_wall_r", halfW - 0.04));

  // payload: a chain conveyor floor running the full length, flights every 0.45 m
  const conv = new THREE.Group(); conv.name = "payload_conveyor"; car.add(conv);
  conv.add(box("conveyor_pan", S.length - 1.9, 0.04, S.width - 0.7, M.steel, -S.length / 2 + 0.1, S.deckInby, 0));
  for (let x = -0.3; x > -S.length + 1.9; x -= 0.45) conv.add(box("flight", 0.05, 0.05, S.width - 0.8, M.steel, x, S.deckInby + 0.045, 0));

  // receiving end: low apron and bumper
  body.add(box("receiving_apron", 0.35, 0.06, S.width - 0.4, M.steel, -0.2, S.deckInby - 0.02, 0));
  body.add(box("bumper_inby", 0.18, 0.28, S.width, M.trim, 0.09, 0.42, 0));

  // discharge boom (outby end), hinged so it can lift over the feeder-breaker
  const hinge = new THREE.Group(); hinge.name = "discharge_hinge"; hinge.position.set(-S.length + 1.8, S.deckInby + 0.2, 0); car.add(hinge);
  const boom = new THREE.Group(); boom.name = "discharge_boom"; hinge.add(boom);
  boom.add(box("discharge_pan", 1.7, 0.05, S.width - 0.9, M.steel, -0.85, 0, 0));
  boom.add(box("discharge_side_l", 1.7, 0.35, 0.06, M.paint, -0.85, 0.17, -(S.width - 0.9) / 2));
  boom.add(box("discharge_side_r", 1.7, 0.35, 0.06, M.paint, -0.85, 0.17, (S.width - 0.9) / 2));
  hinge.rotation.z = -Math.atan2(S.dischargeTip - (S.deckInby + 0.2), 1.7);   // tip up to dischargeTip
  body.add(box("bumper_outby", 0.18, 0.28, S.width, M.trim, -S.length + 0.09, 0.42, 0));

  // wheels: permanent four-wheel drive, all four turn; front pair steers
  for (const [n, x, z] of [["wheel_fl", S.wheelX[0], -S.track], ["wheel_fr", S.wheelX[0], S.track], ["wheel_rl", S.wheelX[1], -S.track], ["wheel_rr", S.wheelX[1], S.track]])
    car.add(wheel(n, x, z));

  // operator compartment on the -z side, mid-length; the operator sits across the car and drives both ways
  const cab = new THREE.Group(); cab.name = "operator_cab"; cab.position.set(-4.4, 0, -halfW - 0.05); car.add(cab);
  cab.add(box("cab_deck", 1.5, 0.08, 0.75, M.paint, 0, 0.55, -0.3));
  cab.add(box("cab_seat", 0.45, 0.35, 0.45, M.rubber, 0, 0.78, -0.35));
  cab.add(box("cab_controls", 0.5, 0.25, 0.2, M.steel, 0.55, 0.9, -0.15));
  for (const [x, z] of [[-0.7, -0.62], [0.7, -0.62], [-0.7, 0.02], [0.7, 0.02]]) cab.add(box("canopy_post", 0.07, S.canopy - 0.55, 0.07, M.trim, x, (S.canopy + 0.55) / 2, z));
  cab.add(box("canopy_roof", 1.6, 0.06, 0.8, M.paint, 0, S.canopy, -0.3));
  cab.add(box("cab_step", 0.5, 0.04, 0.3, M.steel, 0, 0.3, -0.75));
  cab.add(box("cab_grab_rail", 1.2, 0.035, 0.035, M.trim, 0, 1.12, -0.7));

  // cable reel on the +z side near the outby end (electric car; the trailing cable pays out to the power centre)
  const reel = new THREE.Group(); reel.name = "cable_reel"; reel.position.set(-6.5, 0.75, halfW + 0.05); car.add(reel);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 32), M.steel); drum.rotation.x = Math.PI / 2; reel.add(drum);
  const wound = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.12, 10, 32), M.cable); reel.add(wound);

  // lights: headlights both ends (it drives both ways), red markers, amber beacon on the canopy
  for (const [g, x] of [["lights_inby", 0.19], ["lights_outby", -S.length - 0.01]]) {
    const L = new THREE.Group(); L.name = g; car.add(L);
    for (const z of [-0.95, 0.95]) {
      L.add(box("headlight", 0.04, 0.12, 0.22, M.lens, x, 0.62, z));
      L.add(box("headlight_guard", 0.06, 0.18, 0.28, M.steel, x + (x > 0 ? 0.03 : -0.03), 0.62, z));
      L.add(box("marker", 0.03, 0.06, 0.08, M.marker, x, 0.40, z * 1.35));
    }
  }
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 16), M.amber); beacon.name = "beacon";
  beacon.position.set(-4.4, S.canopy + 0.09, -halfW - 0.35); car.add(beacon);

  // coal load: a low heap, scaled by `load` (0 empty … 1 full)
  const heap = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), M.coal); heap.name = "coal_load";
  heap.scale.set((S.length - 2.6) / 2, 0.55 * load + 0.001, (S.width - 0.9) / 2); heap.position.set(-S.length / 2 + 0.2, S.deckInby + 0.1, 0);
  heap.visible = load > 0; car.add(heap);
  return car;
}

// Where it goes in the demo's world (x to the face, ground y = 0): receiving end 0.6 m under the miner's
// discharge conveyor (its tail ends at x -4.55, underside y 0.69; the car's receiving deck is at 0.30, side walls 0.55).
export function placeAtMiner(car) {
  car.position.set(-3.95, 0, 0); car.rotation.y = 0; return car;  // +x of the car faces the miner
}
