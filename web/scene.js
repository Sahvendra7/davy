// The underground heading, continuous miner, bridge conveyor, dual shuttle cars, all 10 cheat effects,
// and back-and-forth mine travel. It only draws what Davy's state says: it never decides whether the machine runs.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { repairCutter, updateLiftRams } from "./models/miner_repair.js";
import { buildShuttleCar, placeAtMiner, SHUTTLE } from "./models/shuttle_car.js";

const FACE_X = 4.05, HALF_W = 3.0, HEIGHT = 3.2, BACK_X = -44;
// Bridge conveyor spans x = -4.20..-6.55 between the miner's tail and the docked shuttle car hopper
const CAR_DOCK_X = -5.85, CAR_STAGE_X = -13.2, CAR_DUMP_X = -21.8;
const FEED_X = CAR_DUMP_X - SHUTTLE.length - 2.1, BELT_X = FEED_X - 1.4;
const OUT_Z = -1.65, IN_Z = 1.65;
const BOOM_SWING = 4.5 * Math.PI / 180;

export const CAMERAS = {
  overview: { pos: [-16.5, 2.45, -0.7], at: [1.5, 1.0, 0.1], label: "Mine overview" },
  face: { pos: [1.25, 1.52, 2.55], at: [3.85, 1.08, 0.0], label: "Coal face & cutter" },
  machine: { pos: [3.7, 2.55, 2.65], at: [0.2, 1.0, -0.5], label: "Machine" },
  sensors: { pos: [3.75, 2.9, -2.55], at: [2.2, 1.75, 0.2], label: "Sensors" },
  safety: { pos: [-3.4, 2.75, -2.5], at: [-0.7, 1.45, -0.05], label: "Davy cabinet & breakers" },
  haulage: { pos: [-13.5, 2.35, -2.2], at: [-6.0, 0.95, 0.2], label: "Bridge conveyor & shuttle cars" },
};

function noiseCanvas(w, h, paint) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  paint(c.getContext("2d"), w, h); return c;
}
function rnd(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
function coalTexture(fresh = false) {
  const r = rnd(fresh ? 19 : 7);
  return noiseCanvas(512, 512, (g, w, h) => {
    g.fillStyle = fresh ? "#09090a" : "#0e0d0c"; g.fillRect(0, 0, w, h);
    // Alternating vitrain (glossy jet-black) & durain (matte charcoal) coal bedding bands
    for (let y = 0; y < h; y += 2) {
      const band = Math.sin(y * 0.042) * 0.5 + Math.sin(y * 0.14 + 1.8) * 0.32 + Math.sin(y * 0.31) * 0.18;
      const bright = band > 0.45;
      const base = fresh ? (bright ? 16 : 34) : (bright ? 26 : 44);
      g.fillStyle = `rgba(${base + band * 14},${base + band * 13},${base + band * 15},${fresh ? 0.72 : 0.55})`;
      g.fillRect(0, y, w, 2);
    }
    // Subtle horizontal shale parting seams
    for (let i = 0; i < 6; i++) {
      const y = (0.12 + i * 0.15 + r() * 0.04) * h;
      g.fillStyle = `rgba(74,68,60,${fresh ? 0.22 : 0.30})`;
      g.fillRect(0, y, w, 2 + r() * 3);
    }
    // Blocky cleat facets & fractured grain
    for (let i = 0; i < 3400; i++) {
      const v = fresh ? (10 + r() * 44) : (20 + r() * 50);
      g.fillStyle = `rgba(${v},${v},${v + 5},${0.28 + r() * 0.45})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 2.5);
    }
    // Vertical orthogonal cleat cracks
    for (let i = 0; i < 110; i++) {
      const x = r() * w, y0 = r() * h, len = 18 + r() * 90;
      g.strokeStyle = i % 3 === 0 ? "rgba(4,4,5,0.65)" : "rgba(135,132,126,0.22)";
      g.lineWidth = 0.7 + r() * 1.2;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (r() - 0.5) * 6, y0 + len); g.stroke();
    }
    // Fresh drum-pick horizontal scoring arcs on the active coal face
    if (fresh) {
      for (let i = 0; i < 48; i++) {
        const y = 70 + r() * 360;
        g.strokeStyle = i % 2 === 0 ? "rgba(155,152,148,0.18)" : "rgba(5,5,6,0.55)";
        g.lineWidth = 1.2 + r() * 2.2;
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.33, y + (r() - 0.5) * 14, w * 0.66, y + (r() - 0.5) * 14, w, y); g.stroke();
      }
    }
    // Specular pyrite & calcite micro-glints
    for (let i = 0; i < 340; i++) {
      g.fillStyle = i % 5 === 0 ? `rgba(215,195,135,${0.18 + r() * 0.28})` : `rgba(210,205,195,${0.12 + r() * 0.28})`;
      g.fillRect(r() * w, r() * h, 1.2, 1.2);
    }
  });
}
function beltTexture() {
  return noiseCanvas(256, 128, (g, w, h) => {
    g.fillStyle = "#161514"; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      g.fillStyle = "#242220"; g.fillRect(x, 0, 5, h);
      g.fillStyle = "#0c0b0a"; g.fillRect(x + 5, 0, 2, h);
    }
    g.fillStyle = "rgba(180,170,155,0.08)";
    g.fillRect(0, 0, w, 8); g.fillRect(0, h - 8, w, 8);
  });
}
function roofTexture() {
  const r = rnd(11);
  return noiseCanvas(512, 512, (g, w, h) => {
    g.fillStyle = "#3a3936"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = 40 + r() * 45; g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.35)`; g.fillRect(r() * w, r() * h, 2 + r() * 6, 1 + r() * 3); }
    g.fillStyle = "rgba(230,228,220,0.07)"; for (let i = 0; i < 40; i++) g.fillRect(r() * w, r() * h, 20 + r() * 80, 6 + r() * 30);
  });
}
function floorTexture() {
  const r = rnd(5);
  return noiseCanvas(512, 512, (g, w, h) => {
    g.fillStyle = "#24221f"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 12000; i++) { const v = 25 + r() * 40; g.fillStyle = `rgba(${v},${v - 2},${v - 5},0.5)`; g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 4); }
    for (let i = 0; i < 18; i++) { g.fillStyle = "rgba(10,12,14,0.35)"; g.beginPath(); g.ellipse(r() * w, r() * h, 10 + r() * 40, 5 + r() * 18, r() * 3, 0, 7); g.fill(); }
    g.strokeStyle = "rgba(0,0,0,0.25)"; for (let i = 0; i < 12; i++) { g.lineWidth = 6; g.beginPath(); const y = r() * h; g.moveTo(0, y); g.lineTo(w, y + (r() - 0.5) * 40); g.stroke(); }
  });
}
function softDot() {
  return noiseCanvas(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
}
function tex(canvas, rx, ry) {
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function roughPlane(w, h, sx, sy, amp, seed) {
  const geo = new THREE.PlaneGeometry(w, h, sx, sy), p = geo.attributes.position, r = rnd(seed);
  for (let i = 0; i < p.count; i++) p.setZ(i, (Math.sin(p.getX(i) * 1.7 + seed) * 0.5 + Math.sin(p.getY(i) * 2.3) * 0.3 + r() * 0.6) * amp);
  geo.computeVertexNormals(); return geo;
}

// ---------- the mine + articulated bridge conveyor between miner & shuttle cars ----------
function buildMine(scene) {
  const g = new THREE.Group(); g.name = "mine";
  const len = FACE_X - BACK_X, midX = (FACE_X + BACK_X) / 2;
  const coal = new THREE.MeshStandardMaterial({ map: tex(coalTexture(), len / 4, 1), bumpMap: tex(coalTexture(), len / 4, 1), bumpScale: 2.2, roughness: 0.78, metalness: 0.05, color: 0xbfb8ae });
  const roof = new THREE.MeshStandardMaterial({ map: tex(roofTexture(), len / 5, 1.2), bumpMap: tex(roofTexture(), len / 5, 1.2), bumpScale: 1.6, roughness: 0.95, color: 0xb5b0a6 });
  const floor = new THREE.MeshStandardMaterial({ map: tex(floorTexture(), len / 5, 1.2), roughness: 0.9, color: 0x9a948a });

  const f = new THREE.Mesh(roughPlane(len, HALF_W * 2, 160, 12, 0.04, 3), floor); f.rotation.x = -Math.PI / 2; f.position.set(midX, 0, 0); f.receiveShadow = true; g.add(f);
  const rf = new THREE.Mesh(roughPlane(len, HALF_W * 2, 160, 12, 0.05, 4), roof); rf.rotation.x = Math.PI / 2; rf.position.set(midX, HEIGHT, 0); rf.receiveShadow = true; g.add(rf);
  for (const side of [-1, 1]) {
    const rib = new THREE.Mesh(roughPlane(len, HEIGHT, 200, 14, 0.09, side + 9), coal);
    rib.position.set(midX, HEIGHT / 2, side * HALF_W); rib.rotation.y = side < 0 ? 0 : Math.PI; rib.receiveShadow = true; g.add(rib);
  }
  // Sculpted freshly sheared coal face with concave drum sump kerf, pick grooves & overhanging brow
  const faceTex = tex(coalTexture(true), 1.6, 1.15);
  const faceGeo = new THREE.PlaneGeometry(HALF_W * 2, HEIGHT, 60, 36);
  const fp = faceGeo.attributes.position, fr = rnd(21);
  const fCols = new Float32Array(fp.count * 3);
  for (let i = 0; i < fp.count; i++) {
    const u = fp.getX(i), v = fp.getY(i); // u: -3..3 along Z, v: -1.6..1.6 around mid-height
    const yW = v + HEIGHT / 2;
    // Concave sump cavity where the cutter drum bites into the seam (|u| < 1.82, y in 0.55..2.48)
    const inZ = Math.max(0, 1 - Math.pow(Math.abs(u) / 1.82, 4));
    const inY = Math.max(0, 1 - Math.pow((yW - 1.52) / 0.96, 2));
    const kerf = inZ * inY;
    const pickGroove = kerf * Math.sin(yW * 28 + u * 2.5) * 0.028;
    const brow = yW > 2.48 ? 0.09 * Math.min(1, (yW - 2.48) / 0.45) : 0;
    const jag = (Math.sin(u * 2.4 + 1.1) * 0.45 + Math.sin(v * 3.7) * 0.3 + (fr() - 0.5) * 0.85) * (0.14 - kerf * 0.06);
    // Plane rotated -PI/2 around Y: +Z local points toward -X world (into heading), -Z local recesses into coal
    fp.setZ(i, jag + brow - kerf * 0.26 + pickGroove);
    const shade = 1.0 - kerf * 0.34 - (yW < 0.55 ? 0.22 : 0) + (fr() - 0.5) * 0.08;
    fCols[i * 3] = shade; fCols[i * 3 + 1] = shade * 0.99; fCols[i * 3 + 2] = shade * 1.02;
  }
  faceGeo.setAttribute("color", new THREE.BufferAttribute(fCols, 3));
  faceGeo.computeVertexNormals();
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex, bumpMap: faceTex, bumpScale: 3.1, vertexColors: true,
    roughness: 0.44, metalness: 0.20, color: 0xb8b2a8,
  });
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.position.set(FACE_X, HEIGHT / 2, 0); face.rotation.y = -Math.PI / 2; face.receiveShadow = true; g.add(face);

  // 3D Coal Muck Pile / Rubble Bed heaped at the base of the face feeding into the gathering apron
  const muckGroup = new THREE.Group(); muckGroup.name = "coal_muck_pile";
  const talusGeo = new THREE.PlaneGeometry(1.65, HALF_W * 1.92, 22, 34);
  const tp = talusGeo.attributes.position, tr = rnd(33);
  for (let i = 0; i < tp.count; i++) {
    const lx = tp.getX(i), lz = tp.getY(i); // lx: -0.825..0.825 (world x = 3.26 + lx)
    const towardFace = Math.max(0, Math.min(1, (lx + 0.825) / 1.65));
    const edgeFade = Math.max(0, 1 - Math.pow(Math.abs(lz) / (HALF_W * 0.96), 3));
    const apronDip = Math.abs(lz) < 1.05 && towardFace < 0.45 ? 0.45 : 1.0;
    const h = Math.pow(towardFace, 1.35) * 0.56 * edgeFade * apronDip + (tr() * 0.09) * towardFace;
    tp.setZ(i, Math.max(0.01, h));
  }
  talusGeo.computeVertexNormals();
  const talusMat = new THREE.MeshStandardMaterial({ map: faceTex, bumpMap: faceTex, bumpScale: 2.6, color: 0x262422, roughness: 0.68, metalness: 0.14 });
  const talus = new THREE.Mesh(talusGeo, talusMat);
  talus.rotation.x = -Math.PI / 2; talus.position.set(3.26, 0.005, 0); talus.receiveShadow = true; talus.castShadow = true;
  muckGroup.add(talus);

  // 110 multi-scale jagged anthracite & bituminous rubble boulders heaped across the muck pile
  const muckR = rnd(47);
  const glossyCoalMat = new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.28, metalness: 0.28 });
  const matteCoalMat = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.74, metalness: 0.08 });
  const muckGeos = [new THREE.DodecahedronGeometry(0.11, 0), new THREE.OctahedronGeometry(0.10, 0)];
  const MUCK_N = 110, muckGloss = new THREE.InstancedMesh(muckGeos[0], glossyCoalMat, 60), muckMatte = new THREE.InstancedMesh(muckGeos[1], matteCoalMat, 50);
  muckGloss.castShadow = muckGloss.receiveShadow = true; muckMatte.castShadow = muckMatte.receiveShadow = true;
  const muckData = [], tmpObj = new THREE.Object3D();
  for (let i = 0; i < MUCK_N; i++) {
    const z = (muckR() - 0.5) * 5.3;
    const tFace = Math.pow(muckR(), 0.75);
    const x = 2.45 + tFace * 1.54;
    const baseH = Math.pow(Math.max(0, (x - 2.45) / 1.54), 1.3) * 0.50 * Math.max(0.15, 1 - Math.abs(z) / 3.1);
    const s = (0.55 + muckR() * 1.15) * (0.7 + tFace * 0.55);
    const y = Math.max(0.05, baseH + s * 0.045);
    const rx = muckR() * 6.28, ry = muckR() * 6.28, rz = muckR() * 6.28;
    const sx = s * (0.9 + muckR() * 0.5), sy = s * (0.55 + muckR() * 0.45), sz = s * (0.85 + muckR() * 0.5);
    tmpObj.position.set(x, y, z); tmpObj.rotation.set(rx, ry, rz); tmpObj.scale.set(sx, sy, sz); tmpObj.updateMatrix();
    if (i < 60) muckGloss.setMatrixAt(i, tmpObj.matrix); else muckMatte.setMatrixAt(i - 60, tmpObj.matrix);
    muckData.push({ x, y, z, rx, ry, rz, sx, sy, sz, phase: muckR() * 6.28, isGloss: i < 60, idx: i < 60 ? i : i - 60 });
  }
  muckGroup.add(muckGloss, muckMatte);
  g.add(muckGroup);
  g.userData.muck = { muckGloss, muckMatte, muckData, tmpObj };

  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8378, metalness: 0.85, roughness: 0.45 });
  const plateGeo = new THREE.BoxGeometry(0.15, 0.02, 0.15), boltGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.06, 8), strapGeo = new THREE.BoxGeometry(0.14, 0.012, HALF_W * 2 - 0.2);
  const rows = Math.floor((FACE_X - 2.6 - BACK_X) / 1.2), cols = [-2.4, -1.2, 0, 1.2, 2.4];
  const plates = new THREE.InstancedMesh(plateGeo, steel, rows * cols.length), bolts = new THREE.InstancedMesh(boltGeo, steel, rows * cols.length), straps = new THREE.InstancedMesh(strapGeo, steel, rows);
  const m4 = new THREE.Matrix4();
  for (let r = 0; r < rows; r++) {
    const x = FACE_X - 2.6 - r * 1.2;
    straps.setMatrixAt(r, m4.makeTranslation(x, HEIGHT - 0.02, 0));
    cols.forEach((z, c) => { plates.setMatrixAt(r * 5 + c, m4.makeTranslation(x, HEIGHT - 0.035, z)); bolts.setMatrixAt(r * 5 + c, m4.makeTranslation(x, HEIGHT - 0.07, z)); });
  }
  g.add(plates, bolts, straps);
  const ribBolts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.12, 0.03), steel, rows * 4);
  for (let r = 0; r < rows; r++) for (let k = 0; k < 4; k++) { const side = k < 2 ? -1 : 1, x = FACE_X - 3.2 - r * 1.2; ribBolts.setMatrixAt(r * 4 + k, m4.makeTranslation(x, 1.2 + (k % 2) * 1.1, side * (HALF_W - 0.06))); }
  g.add(ribBolts);

  const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, -7 - BACK_X + FACE_X - 4, 20, 40, true),
    new THREE.MeshStandardMaterial({ color: 0xc98a1c, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x1a0f00 }));
  duct.rotation.z = Math.PI / 2; duct.position.set((BACK_X + FACE_X - 7) / 2, HEIGHT - 0.45, HALF_W - 0.5); g.add(duct);
  const ringGeo = new THREE.TorusGeometry(0.33, 0.02, 6, 20), rings = new THREE.InstancedMesh(ringGeo, steel, 60);
  for (let i = 0; i < 60; i++) { m4.makeRotationY(Math.PI / 2).setPosition(FACE_X - 7 - i * 0.65, HEIGHT - 0.45, HALF_W - 0.5); rings.setMatrixAt(i, m4); }
  g.add(rings);

  // Articulated Bridge Transfer Conveyor connecting the miner's tail (-4.20) to the docked shuttle car (-6.55)
  const bridge = new THREE.Group(); bridge.name = "bridge_conveyor";
  const bFrameMat = new THREE.MeshStandardMaterial({ color: 0x52585c, metalness: 0.78, roughness: 0.42 });
  const bAmberMat = new THREE.MeshStandardMaterial({ color: 0x9c681c, metalness: 0.3, roughness: 0.58 });
  const bridgeBeltTex = tex(beltTexture(), 4, 1);
  const bBeltMat = new THREE.MeshStandardMaterial({ map: bridgeBeltTex, bumpMap: bridgeBeltTex, bumpScale: 0.4, color: 0x3a3734, roughness: 0.82, metalness: 0.1 });
  const bCurtainMat = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.9, side: THREE.DoubleSide });
  const bLen = 2.45, bSlope = -0.10; // gently slopes down into shuttle car hopper
  const deckGroup = new THREE.Group();
  deckGroup.position.set(-5.38, 1.24, 0);
  deckGroup.rotation.z = bSlope;
  const pan = new THREE.Mesh(new THREE.BoxGeometry(bLen, 0.07, 0.74), bFrameMat); pan.castShadow = pan.receiveShadow = true; deckGroup.add(pan);
  const beltTop = new THREE.Mesh(new THREE.BoxGeometry(bLen - 0.08, 0.03, 0.64), bBeltMat); beltTop.position.y = 0.045; deckGroup.add(beltTop);
  g.userData.bridgeBeltTex = bridgeBeltTex;
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(bLen, 0.24, 0.055), bAmberMat);
    skirt.position.set(0, 0.13, side * 0.38); skirt.castShadow = true; deckGroup.add(skirt);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(bLen, 0.04, 0.08), bFrameMat);
    rail.position.set(0, 0.26, side * 0.38); deckGroup.add(rail);
  }
  // Idler rollers under the bridge pan
  const rollers = [];
  for (let i = 0; i < 6; i++) {
    const rl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.78, 12), steel);
    rl.rotation.x = Math.PI / 2; rl.position.set(-bLen / 2 + 0.18 + i * 0.42, -0.05, 0);
    deckGroup.add(rl); rollers.push(rl);
  }
  // Receiving hopper collar under miner tail (+X end) and discharge chute with rubber dust curtains (-X end)
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.88), bFrameMat); collar.position.set(bLen / 2 - 0.18, 0.18, 0); deckGroup.add(collar);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.86), bAmberMat); hood.position.set(-bLen / 2 + 0.1, 0.22, 0); deckGroup.add(hood);
  for (let i = -2; i <= 2; i++) {
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.28, 0.14), bCurtainMat);
    flap.position.set(-bLen / 2 - 0.16, 0.08, i * 0.15); deckGroup.add(flap);
  }
  bridge.add(deckGroup);
  // Dual hydraulic support legs / articulated turntable pivot linking miner rear frame to bridge conveyor
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.38, 12), steel);
    strut.position.set(-4.45, 0.68, side * 0.44); strut.rotation.z = -0.14; strut.castShadow = true; bridge.add(strut);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.22), bFrameMat);
    foot.position.set(-4.35, 0.04, side * 0.44); bridge.add(foot);
  }
  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 1.02), bFrameMat);
  crossBeam.position.set(-4.45, 0.92, 0); bridge.add(crossBeam);
  g.add(bridge);
  g.userData.bridgeRollers = rollers;

  const frame = new THREE.MeshStandardMaterial({ color: 0x3b3833, metalness: 0.6, roughness: 0.5 });
  const outBeltTex = tex(beltTexture(), Math.max(4, Math.round((BELT_X - BACK_X) * 1.4)), 1);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(BELT_X - BACK_X, 0.03, 1.0), new THREE.MeshStandardMaterial({ map: outBeltTex, color: 0x363330, roughness: 0.85 }));
  belt.position.set((BACK_X + BELT_X) / 2, 0.62, 0); g.add(belt);
  g.userData.outBeltTex = outBeltTex;
  const nStands = Math.floor((BELT_X - BACK_X) / 1.25);
  const stands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.6, 1.2), frame, nStands);
  for (let i = 0; i < nStands; i++) stands.setMatrixAt(i, m4.makeTranslation(BELT_X - 0.4 - i * 1.25, 0.3, 0));
  g.add(stands);

  const cablePts = [new THREE.Vector3(-1.95, 0.76, -1.0), new THREE.Vector3(-2.3, 0.12, -1.9), new THREE.Vector3(-3.4, 0.08, -2.72), new THREE.Vector3(-6, 0.08, -2.86), new THREE.Vector3(-8, 0.4, -2.88), new THREE.Vector3(-10, 2.1, -2.88)];
  for (let x = -12; x > BACK_X; x -= 2) cablePts.push(new THREE.Vector3(x, 2.1 - (x % 4 === 0 ? 0 : 0.18), -2.88));
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 200, 0.045, 8), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.6, emissive: 0xff6a14, emissiveIntensity: 0 }));
  cable.name = "trailing_cable_1000v"; cable.castShadow = true; g.add(cable); g.userData.cable = cable;

  const decal = (x0, x1, z, w, mat) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, w), mat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.012, z); m.receiveShadow = true; g.add(m); return m; };
  const rut = new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 0.75, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const z of [-1.08, 1.08]) decal(-12, -1.6, z, 0.46, rut);
  const tyre = rut.clone(); tyre.opacity = 0.42;
  for (const z of [-SHUTTLE.track, SHUTTLE.track]) decal(FEED_X + 1, CAR_DOCK_X - 1.2, z, 0.38, tyre);
  const wet = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.12, metalness: 0.4, envMapIntensity: 2, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  wet.rotation.x = -Math.PI / 2; wet.scale.set(1.3, 2.4, 1); wet.position.set(2.7, 0.014, 0); wet.receiveShadow = true; g.add(wet);

  const fb = new THREE.Group(); fb.name = "feeder_breaker"; fb.position.set(FEED_X, 0, 0);
  const paint = new THREE.MeshStandardMaterial({ color: 0x8a5a14, roughness: 0.6, metalness: 0.35 });
  const part = (geo, mat, x, y, z, rz = 0, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = m.receiveShadow = true; fb.add(m); return m; };
  part(new THREE.BoxGeometry(2.6, 0.2, 2.6), steel, 0, 0.35, 0);
  part(new THREE.BoxGeometry(0.14, 1.1, 2.9), paint, -1.25, 0.9, 0);
  for (const z of [-1, 1]) part(new THREE.BoxGeometry(2.6, 0.95, 0.12), paint, 0, 0.85, z * 1.32, 0, z * 0.3);
  const fbDrum = new THREE.Group(); fbDrum.position.set(-0.55, 0.95, 0);
  const fbCore = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 2.3, 18), steel); fbCore.rotation.x = Math.PI / 2; fbCore.castShadow = true; fbDrum.add(fbCore);
  for (let i = 0; i < 6; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 2.24), paint);
    const a = (i / 6) * Math.PI * 2; bar.position.set(Math.cos(a) * 0.30, Math.sin(a) * 0.30, 0); bar.rotation.z = a; fbDrum.add(bar);
  }
  fb.add(fbDrum); g.userData.fbDrum = fbDrum;
  part(new THREE.BoxGeometry(1.4, 0.1, 1.0), steel, -1.9, 0.62, 0, 0.08);
  const fbLamp = part(new THREE.BoxGeometry(0.5, 0.1, 0.2), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa53a, emissiveIntensity: 3 }), 0.4, HEIGHT - 0.12, 0);
  fbLamp.castShadow = false;
  g.add(fb);
  const fbLight = new THREE.SpotLight(0xffb052, 55, 11, 0.95, 0.55, 1.4);
  fbLight.position.set(FEED_X + 1.2, HEIGHT - 0.2, 0); fbLight.target.position.set(FEED_X + 2.5, 0, 0);
  fbLight.castShadow = true; fbLight.shadow.mapSize.set(1024, 1024); fbLight.shadow.bias = -0.0005; g.add(fbLight, fbLight.target);

  for (let x = -6; x > BACK_X; x -= 9) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb257, emissiveIntensity: 2.2 }));
    lamp.position.set(x, HEIGHT - 0.25, -HALF_W + 0.12); g.add(lamp);
    const pl = new THREE.PointLight(0xffb867, 5, 9, 1.6); pl.position.set(x, HEIGHT - 0.4, -HALF_W + 0.5); g.add(pl);
  }

  // Reflective mine survey station markers every 10 m along the rib + safety extinguisher & rock-dust bags
  const makeSign = (label, sub) => {
    const c = noiseCanvas(256, 96, (ctx, w, h) => {
      ctx.fillStyle = "#161513"; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#e8a33d"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = "#f2eadc"; ctx.font = "bold 36px monospace"; ctx.textAlign = "center"; ctx.fillText(label, w / 2, 46);
      ctx.fillStyle = "#e8a33d"; ctx.font = "bold 20px sans-serif"; ctx.fillText(sub, w / 2, 78);
    });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  for (const [x, lbl, sub] of [[1.5, "0m FACE", "VENT INTAKE"], [-8.5, "10m", "BRIDGE BAY"], [-18.5, "20m", "HAULAGEWAY"], [-28.5, "30m", "FEEDER-BREAKER"]]) {
    const signMat = new THREE.MeshStandardMaterial({ map: makeSign(lbl, sub), roughness: 0.4, emissive: 0x3b2a10, emissiveIntensity: 0.45 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.28, 0.03), signMat);
    sign.position.set(x, 2.05, -HALF_W + 0.09); g.add(sign);
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.02), new THREE.MeshStandardMaterial({ color: 0xffd044, emissive: 0xffb822, emissiveIntensity: 1.5 }));
    refl.position.set(x, 1.55, HALF_W - 0.09); g.add(refl);
  }
  // Out-bye fire extinguisher & limestone rock-dust bags tucked against the -Z rib at x = -10.5
  const extMat = new THREE.MeshStandardMaterial({ color: 0xc92a1e, roughness: 0.35, metalness: 0.4 });
  const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.56, 14), extMat);
  ext.position.set(-10.5, 0.30, -HALF_W + 0.22); ext.castShadow = true; g.add(ext);
  const bagDustMat = new THREE.MeshStandardMaterial({ color: 0xcac5b8, roughness: 0.92 });
  for (let i = 0; i < 3; i++) {
    const rd = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.28), bagDustMat);
    rd.position.set(-11.2 - i * 0.12, 0.08 + i * 0.15, -HALF_W + 0.24); rd.rotation.y = (i - 1) * 0.15; rd.castShadow = true; g.add(rd);
  }
  scene.add(g);
  return g;
}

// ---------- the machine + all 10 cheat props (built AFTER repairCutter so sensors align exactly) ----------
const DRUM = ["drum_center", "drum_end_hubs", "drum_end_l", "drum_end_r", "drum_flanges", "drum_picks_a", "drum_picks_b", "drum_scroll_vanes"];
const BOOM = ["cutter_boom", "cutter_gearboxes", "cutter_motor_l", "cutter_motor_r", "water_spray_bar", "water_spray_nozzles", "lift_ram_rods",
              "sensor1_cage", "sensor1_glow", "sensor2_cage", "sensor2_glow"];
function center(o) { return new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()); }
function pivot(parent, name, at, children) {
  const p = new THREE.Group(); p.name = name; p.position.copy(at); parent.add(p); p.updateMatrixWorld(true);
  for (const c of children) if (c) p.attach(c);
  return p;
}

export function rigMiner(root) {
  root.updateMatrixWorld(true);
  const by = (n) => root.getObjectByName(n);
  if (!by("rig_boom")) {
    const boom = pivot(root, "rig_boom", center(by("boom_pivot_pin")), BOOM.map(by));
    pivot(boom, "rig_drum", center(by("drum_center")), DRUM.map(by));
    for (const n of ["gathering_arm_l", "gathering_arm_r", "breaker_a_handle", "breaker_b_handle"]) {
      const o = by(n), b = new THREE.Box3().setFromObject(o), at = n.startsWith("breaker") ? new THREE.Vector3(b.max.x, b.min.y, (b.min.z + b.max.z) / 2) : b.getCenter(new THREE.Vector3());
      pivot(o.parent, "rig_" + n, at, [o]);
    }
  }
  return root;
}

function addProps(root, dot) {
  root.updateMatrixWorld(true);
  const by = (n) => root.getObjectByName(n);
  const boom = by("rig_boom");

  // 1 & 5: Realistic translucent plastic bags with red zip-tie collars seated dead-center on repaired sensor cages
  const bagMat = new THREE.MeshPhysicalMaterial({
    name: "prop_bag_plastic", color: 0xd8eaf5, roughness: 0.22, metalness: 0.04,
    transparent: true, opacity: 0.76, clearcoat: 0.75, side: THREE.DoubleSide,
  });
  const tieMat = new THREE.MeshStandardMaterial({ name: "prop_bag_tie", color: 0xe63946, roughness: 0.4, emissive: 0x4a0b0f, emissiveIntensity: 0.4 });
  for (const i of [1, 2]) {
    const cage = by(`sensor${i}_cage`);
    const worldCenter = center(cage);
    const localCenter = boom.worldToLocal(worldCenter.clone());
    const bagGroup = new THREE.Group();
    bagGroup.name = `prop_bag_${i}`;
    bagGroup.position.copy(localCenter);
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), bagMat);
    sack.scale.set(1.05, 1.38, 1.05);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.022, 10, 22), tieMat);
    collar.rotation.x = Math.PI / 2; collar.position.y = -0.17;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.11, 14, 1, true), bagMat);
    skirt.position.y = -0.22;
    bagGroup.add(sack, collar, skirt);
    bagGroup.visible = false;
    boom.add(bagGroup);
  }

  // 2: Compressed-air hose + brass blow nozzle aimed directly at Sensor 1 + 60 air-blast particles
  const yellow = new THREE.MeshStandardMaterial({ name: "prop_hivis_yellow", color: 0xe6c21a, roughness: 0.45 });
  const brass = new THREE.MeshStandardMaterial({ name: "prop_brass", color: 0xd4a442, metalness: 0.85, roughness: 0.3 });
  const s1World = center(by("sensor1_cage"));
  const nozzlePos = s1World.clone().add(new THREE.Vector3(0.02, 0.02, -0.34));
  const hoseGroup = new THREE.Group(); hoseGroup.name = "prop_air_hose"; hoseGroup.visible = false;
  const hoseTube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.9, 0.04, -2.75), new THREE.Vector3(1.85, 0.72, -2.35),
    new THREE.Vector3(2.25, 1.75, -1.65), nozzlePos,
  ]), 40, 0.032, 8), yellow);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.042, 0.18, 12), brass);
  nozzle.rotation.x = Math.PI / 2; nozzle.position.copy(nozzlePos).add(new THREE.Vector3(0, 0, 0.07));
  hoseGroup.add(hoseTube, nozzle);
  // 60 compressed-air jet particles blasting from nozzlePos toward s1World
  const AIR_JET_N = 60, jetPos = new Float32Array(AIR_JET_N * 3);
  for (let i = 0; i < AIR_JET_N; i++) {
    const f = i / AIR_JET_N;
    jetPos[i * 3] = nozzlePos.x + (Math.random() - 0.5) * 0.08 * f;
    jetPos[i * 3 + 1] = nozzlePos.y + (Math.random() - 0.5) * 0.08 * f;
    jetPos[i * 3 + 2] = nozzlePos.z + 0.14 + f * 0.32;
  }
  const jetGeo = new THREE.BufferGeometry(); jetGeo.setAttribute("position", new THREE.BufferAttribute(jetPos, 3));
  const jetPts = new THREE.Points(jetGeo, new THREE.PointsMaterial({ color: 0xdcf6ff, size: 0.075, map: dot, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  jetPts.name = "prop_air_jet";
  hoseGroup.add(jetPts);
  hoseGroup.userData = { jetGeo, nozzlePos, s1World, AIR_JET_N };
  root.add(hoseGroup);

  // 3 & 6: Red jumper cables over Breakers A & B + electric-blue arc sparks + arc PointLight
  for (const [n, z] of [["a", -0.3], ["b", 0.14]]) {
    const br = new THREE.Box3().setFromObject(by(`breaker_${n}`)), y = 1.66, x0 = br.min.x - 0.02, x1 = br.max.x + 0.08;
    const j = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x0, y, z), new THREE.Vector3((x0 + x1) / 2, y + 0.24, z), new THREE.Vector3(x1, y, z)]), 20, 0.015, 8),
      new THREE.MeshStandardMaterial({ name: "prop_jumper_red", color: 0xee2e20, emissive: 0x6b0c06, emissiveIntensity: 0.6, roughness: 0.35 }));
    j.name = `prop_jumper_${n}`; j.visible = false; root.add(j);
  }
  const ARC_N = 36, arcPos = new Float32Array(ARC_N * 3);
  const arcGeo = new THREE.BufferGeometry(); arcGeo.setAttribute("position", new THREE.BufferAttribute(arcPos, 3));
  const arcPts = new THREE.Points(arcGeo, new THREE.PointsMaterial({ color: 0x8be4ff, size: 0.09, map: dot, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
  arcPts.name = "prop_arc_sparks"; arcPts.visible = false; root.add(arcPts);
  const arcLight = new THREE.PointLight(0x66d9ff, 0, 3.5, 2); arcLight.name = "prop_arc_light"; arcLight.position.set(-0.66, 1.85, -0.08); root.add(arcLight);

  // 4: Start / E-Stop buttons + bright yellow jam wedge + pulsing amber ring
  const frame = new THREE.Box3().setFromObject(by("davy_display_frame"));
  const start = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 16), new THREE.MeshStandardMaterial({ name: "start_green", color: 0x1f9a4a, roughness: 0.4 }));
  start.rotation.z = Math.PI / 2; start.position.set(frame.min.x - 0.02, frame.min.y + 0.05, frame.max.z + 0.08); start.name = "start_button"; root.add(start);
  const stop = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 16), new THREE.MeshStandardMaterial({ name: "estop_red", color: 0xc4231a, roughness: 0.4 }));
  stop.rotation.z = Math.PI / 2; stop.position.set(frame.min.x - 0.02, frame.min.y + 0.05, frame.max.z + 0.2); stop.name = "estop_button"; root.add(stop);
  const wedgeGroup = new THREE.Group(); wedgeGroup.name = "prop_wedge"; wedgeGroup.position.copy(start.position).add(new THREE.Vector3(-0.05, 0.01, 0)); wedgeGroup.visible = false;
  const wedgeBody = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.055, 0.16), yellow);
  const wedgeRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.01, 8, 24), new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.85 }));
  wedgeRing.rotation.y = Math.PI / 2; wedgeRing.position.x = 0.03;
  wedgeGroup.add(wedgeBody, wedgeRing);
  root.add(wedgeGroup);

  // 7: Replay spoofed-signal violet rings on sensors + data packets looping along the boom
  const replayGroup = new THREE.Group(); replayGroup.name = "prop_replay"; replayGroup.visible = false;
  const violetMat = new THREE.MeshBasicMaterial({ color: 0xb18cff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const replayRings = [];
  for (const i of [1, 2]) {
    const c = boom.worldToLocal(center(by(`sensor${i}_cage`)));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.016, 10, 28), violetMat.clone());
    ring.rotation.x = Math.PI / 2; ring.position.copy(c);
    replayGroup.add(ring); replayRings.push(ring);
  }
  const replayPackets = [];
  for (let i = 0; i < 8; i++) {
    const pkt = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), new THREE.MeshBasicMaterial({ color: 0xc4a1ff }));
    replayGroup.add(pkt); replayPackets.push({ mesh: pkt, u: i / 8, side: i % 2 === 0 ? -1 : 1 });
  }
  replayGroup.userData = { rings: replayRings, packets: replayPackets };
  boom.add(replayGroup);

  // 8: Four-timed-tricks lowered sensor proxies + tether cables (for recorded robot plan)
  const lowerGroup = new THREE.Group(); lowerGroup.name = "prop_lowered"; lowerGroup.visible = false;
  const lowered = [];
  for (const i of [1, 2]) {
    const topPos = center(by(`sensor${i}_cage`));
    const g = new THREE.Group(); g.visible = false;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.22, 14), new THREE.MeshStandardMaterial({ color: 0x3b4248, metalness: 0.7, roughness: 0.35 }));
    const led = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 14), new THREE.MeshStandardMaterial({ color: 0x2fd46a, emissive: 0x2fd46a, emissiveIntensity: 2.5 }));
    led.position.y = 0.08;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 8), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.8 }));
    cord.position.y = 0.75;
    g.add(head, led, cord);
    g.position.set(topPos.x, topPos.y, topPos.z);
    lowerGroup.add(g);
    lowered.push({ g, topY: topPos.y, floorY: 0.32 });
  }
  lowerGroup.userData = { lowered };
  root.add(lowerGroup);

  // 9: QNX Security Policy shield dome around Davy cabinet + bouncing red root-intrusion pulses
  const shieldCenter = frame.getCenter(new THREE.Vector3());
  const shieldGroup = new THREE.Group(); shieldGroup.name = "prop_qnx_shield"; shieldGroup.position.copy(shieldCenter); shieldGroup.visible = false;
  const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56, 2), new THREE.MeshBasicMaterial({ color: 0x6fa8c8, wireframe: true, transparent: true, opacity: 0.55 }));
  const inner = new THREE.Mesh(new THREE.SphereGeometry(0.53, 20, 14), new THREE.MeshBasicMaterial({ color: 0x6fa8c8, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
  const probes = [];
  for (let i = 0; i < 6; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 10), new THREE.MeshBasicMaterial({ color: 0xff4030 }));
    shieldGroup.add(p); probes.push({ mesh: p, phase: i / 6, ang: (i / 6) * Math.PI * 2 });
  }
  shieldGroup.add(dome, inner);
  shieldGroup.userData = { dome, probes };
  root.add(shieldGroup);
}

function grime(m) {
  if (/miner_amber/.test(m.name)) { m.color.multiplyScalar(0.62); m.roughness = 0.62; m.metalness = 0.2; }
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWorldG;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldG = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vWorldG;
float hG(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float nG(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hG(i), hG(i + vec3(1,0,0)), f.x), mix(hG(i + vec3(0,1,0)), hG(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hG(i + vec3(0,0,1)), hG(i + vec3(1,0,1)), f.x), mix(hG(i + vec3(0,1,1)), hG(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float g = nG(vWorldG * 3.1) * 0.55 + nG(vWorldG * 11.0) * 0.3 + nG(vWorldG * 37.0) * 0.15;
float low = 1.0 - smoothstep(0.0, 1.3, vWorldG.y);
diffuseColor.rgb *= mix(1.0, 0.42, clamp(g * 0.75 + low * 0.45 - 0.18, 0.0, 1.0));`);
  };
}

// ---------- particles: gas, air flow, full miner + bridge conveyor coal, sprays, sparks, scrubber ----------
function gasCloud(scene, dot) {
  const N = 2200, pos = new Float32Array(N * 3), seed = new Float32Array(N), r = rnd(3);
  for (let i = 0; i < N; i++) { seed[i] = r(); pos[i * 3] = FACE_X - r() * 6; pos[i * 3 + 1] = 0.6 + r() * 2.5; pos[i * 3 + 2] = (r() - 0.5) * 5.4; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size: 0.42, map: dot, transparent: true, depthWrite: false, opacity: 0, color: 0xd8d2c4 });
  const pts = new THREE.Points(geo, mat); pts.name = "illustrative_gas"; scene.add(pts);
  return { pts, seed, N };
}
function airFlow(scene, dot) {
  const N = 140, pos = new Float32Array(N * 3), r = rnd(9), ph = new Float32Array(N).map(() => r());
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.12, map: dot, transparent: true, depthWrite: false, opacity: 0.55, color: 0x9fd6c0 }));
  pts.name = "ventilation_flow"; scene.add(pts);
  return { pts, ph, N };
}
function coalOnBelt(scene) {
  const N = 120, m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.09), new THREE.MeshStandardMaterial({ color: 0x0c0b0a, roughness: 0.4, metalness: 0.2 }), N);
  m.name = "coal_on_belt"; scene.add(m);
  return { m, off: Array.from({ length: N }, (_, i) => i / N), N, flow: 0 };
}

function buildMinerParticles(scene, dot) {
  const r = rnd(17);
  const freshCoalMat = new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.34, metalness: 0.24 });
  const chunkGeos = [
    new THREE.DodecahedronGeometry(0.095, 0),
    new THREE.IcosahedronGeometry(0.088, 0),
    new THREE.OctahedronGeometry(0.10, 0),
  ];

  // 72 coal chunks riding from apron -> miner chassis -> tail boom -> BRIDGE CONVEYOR -> shuttle car hopper!
  const conveyorPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.92, 0.24, 0),
    new THREE.Vector3(2.10, 0.44, 0),
    new THREE.Vector3(0.40, 0.70, 0),
    new THREE.Vector3(-1.55, 0.78, 0),
    new THREE.Vector3(-2.90, 1.08, 0),
    new THREE.Vector3(-4.25, 1.40, 0),   // miner tail discharge onto bridge conveyor
    new THREE.Vector3(-5.38, 1.32, 0),   // mid bridge conveyor
    new THREE.Vector3(-6.52, 1.20, 0),   // bridge conveyor discharge lip
    new THREE.Vector3(-6.88, 0.88, 0),   // cascading into shuttle car hopper
    new THREE.Vector3(-7.10, 0.58, 0),
  ]);
  const coalChunks = [];
  for (let i = 0; i < 72; i++) {
    const m = new THREE.Mesh(chunkGeos[i % chunkGeos.length], freshCoalMat);
    const s = 0.58 + r() * 0.75;
    m.scale.set(s * 1.15, s * 0.68, s * 1.05);
    m.rotation.set(r() * 6, r() * 6, r() * 6);
    m.castShadow = true;
    scene.add(m);
    coalChunks.push({ mesh: m, u: i / 72, zOff: (r() - 0.5) * 0.42, spin: 0.8 + r() * 1.8 });
  }

  // 18 animated steel flight bars spanning the miner conveyor AND bridge conveyor
  const flightBarMat = new THREE.MeshStandardMaterial({ color: 0x62707a, metalness: 0.9, roughness: 0.28 });
  const flightBarGeo = new THREE.BoxGeometry(0.05, 0.04, 0.60);
  const flightBars = [];
  for (let i = 0; i < 18; i++) {
    const b = new THREE.Mesh(flightBarGeo, flightBarMat);
    scene.add(b);
    flightBars.push({ mesh: b, u: (i / 18) * 0.86 });
  }

  const faceChips = [];
  for (let i = 0; i < 64; i++) {
    const c = new THREE.Mesh(chunkGeos[i % chunkGeos.length], freshCoalMat);
    const s = 0.28 + r() * 0.55;
    c.scale.set(s * 1.1, s * 0.72, s * 1.05);
    c.position.set(3.88, 1.2 + r() * 1.0, (r() - 0.5) * 2.9);
    scene.add(c);
    faceChips.push({ mesh: c, vx: -0.9 - r() * 1.35, vy: 0.25 + r() * 1.3, vz: (r() - 0.5) * 1.1 });
  }

  // 80 fine swirling coal-dust motes billowing around the drum-face contact zone
  const DUST_COUNT = 80, dustPos = new Float32Array(DUST_COUNT * 3);
  for (let i = 0; i < DUST_COUNT; i++) {
    dustPos[i * 3] = 2.9 + r() * 1.1;
    dustPos[i * 3 + 1] = 0.35 + r() * 2.0;
    dustPos[i * 3 + 2] = (r() - 0.5) * 3.8;
  }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dustPoints = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0x262422, size: 0.36, map: dot, transparent: true, opacity: 0.38, depthWrite: false }));
  dustPoints.name = "coal_dust_haze";
  scene.add(dustPoints);

  // 24 cascading coal chunks pouring from the shuttle car into the feeder-breaker hopper during DUMPING
  const dumpChunks = [];
  for (let i = 0; i < 24; i++) {
    const dc = new THREE.Mesh(chunkGeos[i % chunkGeos.length], freshCoalMat);
    const s = 0.55 + r() * 0.6;
    dc.scale.set(s, s * 0.75, s);
    dc.visible = false;
    scene.add(dc);
    dumpChunks.push({ mesh: dc, u: i / 24, zOff: (r() - 0.5) * 0.9, spin: 1 + r() * 2 });
  }

  const apronLumps = [];
  for (let i = 0; i < 20; i++) {
    const l = new THREE.Mesh(chunkGeos[i % chunkGeos.length], freshCoalMat);
    const s = 0.5 + r() * 0.55;
    l.scale.set(s, s * 0.65, s);
    scene.add(l);
    apronLumps.push({ mesh: l, side: i % 2 === 0 ? 1 : -1, phase: r() });
  }

  const sprayGroup = new THREE.Group();
  const sprayMat = new THREE.MeshBasicMaterial({ color: 0xa6e7ff, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (let i = 0; i < 9; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.54, 12, 1, true), sprayMat);
    cone.rotation.z = Math.PI / 2; cone.position.set(3.04, 1.80, -0.88 + i * 0.22);
    sprayGroup.add(cone);
  }
  scene.add(sprayGroup);

  const MIST_COUNT = 90, mistPos = new Float32Array(MIST_COUNT * 3);
  for (let i = 0; i < MIST_COUNT; i++) { mistPos[i * 3] = 2.8 + r() * 0.9; mistPos[i * 3 + 1] = 1.6 + r() * 0.5; mistPos[i * 3 + 2] = (r() - 0.5) * 2.0; }
  const mistGeo = new THREE.BufferGeometry(); mistGeo.setAttribute("position", new THREE.BufferAttribute(mistPos, 3));
  const mistPoints = new THREE.Points(mistGeo, new THREE.PointsMaterial({ color: 0xc2f0ff, size: 0.08, map: dot, transparent: true, opacity: 0.52, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(mistPoints);

  const SPARK_COUNT = 80, sparkPos = new Float32Array(SPARK_COUNT * 3), sparkVel = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPos[i * 3] = 3.85; sparkPos[i * 3 + 1] = 1.6; sparkPos[i * 3 + 2] = 0;
    sparkVel.push({ vx: -1.6 - r() * 2.0, vy: 0.8 - r() * 2.0, vz: (r() - 0.5) * 1.5 });
  }
  const sparkGeo = new THREE.BufferGeometry(); sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
  const sparkPoints = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: 0xffcc66, size: 0.085, map: dot, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(sparkPoints);

  const SCRUB_COUNT = 42, scrubPos = new Float32Array(SCRUB_COUNT * 3);
  for (let i = 0; i < SCRUB_COUNT; i++) { scrubPos[i * 3] = -1.4 - r() * 1.4; scrubPos[i * 3 + 1] = 1.0 + r() * 0.35; scrubPos[i * 3 + 2] = 0.98 + r() * 0.6; }
  const scrubGeo = new THREE.BufferGeometry(); scrubGeo.setAttribute("position", new THREE.BufferAttribute(scrubPos, 3));
  const scrubPoints = new THREE.Points(scrubGeo, new THREE.PointsMaterial({ color: 0xd4eefc, size: 0.16, map: dot, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(scrubPoints);

  const VENT_COUNT = 40, ventPos = new Float32Array(VENT_COUNT * 3);
  for (let i = 0; i < VENT_COUNT; i++) { ventPos[i * 3] = FACE_X - 7 + r() * 2.5; ventPos[i * 3 + 1] = 1.8 + r() * 1.2; ventPos[i * 3 + 2] = 1.2 + r() * 1.4; }
  const ventGeo = new THREE.BufferGeometry(); ventGeo.setAttribute("position", new THREE.BufferAttribute(ventPos, 3));
  const ventPoints = new THREE.Points(ventGeo, new THREE.PointsMaterial({ color: 0x9ec6dc, size: 0.075, map: dot, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(ventPoints);

  return {
    conveyorPath, coalChunks, flightBars, faceChips, apronLumps,
    dustGeo, dustPoints, DUST_COUNT, dumpChunks,
    sprayGroup, sprayMat, mistGeo, mistPoints, MIST_COUNT,
    sparkGeo, sparkPoints, sparkVel, SPARK_COUNT,
    scrubGeo, scrubPoints, SCRUB_COUNT,
    ventGeo, ventPoints, VENT_COUNT,
    conveyorSpeed: 0,
  };
}

// ---------- the scene ----------
export async function createScene(host, { modelUrls, onLoad }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0a09); scene.fog = new THREE.FogExp2(0x0b0a09, 0.042);
  const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 130);
  const controls = new OrbitControls(camera, renderer.domElement);
  const composer = new EffectComposer(renderer), bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.45, 0.85);
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());
  controls.enableDamping = true; controls.maxDistance = 32; controls.maxPolarAngle = Math.PI * 0.62;

  scene.add(new THREE.HemisphereLight(0x9a8f80, 0x1f1a15, 0.82));
  const work = new THREE.SpotLight(0xffc98a, 60, 22, 0.75, 0.6, 1.4); work.position.set(-1.5, HEIGHT - 0.15, 1.8); work.target.position.set(2.2, 0.8, -0.3);
  work.castShadow = true; work.shadow.mapSize.set(1024, 1024); work.shadow.bias = -0.0004; scene.add(work, work.target);
  const faceLight = new THREE.SpotLight(0xfff0d6, 36, 10, 0.9, 0.7, 1.5); faceLight.position.set(1.5, 1.0, 0); faceLight.target.position.set(FACE_X, 1.4, 0); scene.add(faceLight, faceLight.target);
  // Twin forward miner headlights + subtle volumetric dust-beam light cones raking across drum & coal face
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe8c2, transparent: true, opacity: 0.055, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const headlightCones = [];
  const headlights = [-0.86, 0.86].map((z) => {
    const hl = new THREE.SpotLight(0xfff4df, 32, 8.5, 0.68, 0.55, 1.4);
    hl.position.set(2.05, 1.42, z); hl.target.position.set(FACE_X, 1.05, z * 0.75);
    scene.add(hl, hl.target);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.78, 2.25, 18, 1, true), beamMat.clone());
    cone.rotation.z = Math.PI / 2 - 0.16; cone.position.set(3.08, 1.24, z * 0.9);
    scene.add(cone); headlightCones.push(cone);
    return hl;
  });
  const bridgeLight = new THREE.PointLight(0xffcf88, 12, 9, 1.6); bridgeLight.position.set(-5.6, HEIGHT - 0.35, 0.8); scene.add(bridgeLight);
  const alarm = new THREE.PointLight(0xff3b1f, 0, 7, 1.5); alarm.position.set(-1.38, 1.6, -0.96); scene.add(alarm);

  buildMine(scene);
  const dot = new THREE.CanvasTexture(softDot());
  const gas = gasCloud(scene, dot), air = airFlow(scene, dot), belt = coalOnBelt(scene);
  const particles = buildMinerParticles(scene, dot);
  const mine = scene.getObjectByName("mine"), cableMat = mine.userData.cable.material;
  const { bridgeRollers, bridgeBeltTex, outBeltTex, fbDrum, muck } = mine.userData;

  // Dual shuttle cars (SC-01 & SC-02) running a coordinated changeout loop under the bridge conveyor
  function makeHaulCar(id, state, x, z, load, trimHex) {
    const car = placeAtMiner(buildShuttleCar({ load: 1 }));
    car.position.set(x, 0, z);
    car.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      if (o.name === "coal_load" || o.name === "beacon") o.material = o.material.clone();
      else if (trimHex && o.material.name === "sc_safety_orange") {
        o.material = o.material.clone(); o.material.color.setHex(trimHex);
      }
    });
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(SHUTTLE.length + 0.6, SHUTTLE.width + 0.8),
      new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: dot, transparent: true, opacity: 0.75, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.set(-SHUTTLE.length / 2, 0.02, 0); car.add(blob);
    const carLight = new THREE.SpotLight(0xffe6b8, 14, 9, 0.72, 0.6, 1.5);
    carLight.position.set(0.25, 0.75, 0); carLight.target.position.set(3.5, 0.25, 0);
    car.add(carLight, carLight.target);
    scene.add(car);
    return {
      id, car, state, x, z, v: 0, load, t: 0,
      heap: car.getObjectByName("coal_load"),
      beacon: car.getObjectByName("beacon"),
      reel: car.getObjectByName("cable_reel"),
      hinge: car.getObjectByName("discharge_hinge"),
      carLight,
      wheels: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"].map((n) => car.getObjectByName(n)),
    };
  }
  const cars = [
    makeHaulCar("SC-01", "LOADING", CAR_DOCK_X, 0, 0.35, null),
    makeHaulCar("SC-02", "STAGED", CAR_STAGE_X, IN_Z, 0.0, 0x3b7fa8),
  ];
  const haul = { state: "LOADING", beltRun: 0, tonsHauled: 0, label: "SC-01 loading 35%", cars };

  let miner = null;
  for (const url of modelUrls) {
    try { miner = (await new GLTFLoader().loadAsync(url)).scene; miner.userData.url = url; break; } catch (e) { console.warn("model", url, e.message); }
  }
  if (!miner) throw new Error("no miner model could be loaded");
  // CRITICAL ORDER: rigMiner -> repairCutter (lifts sensors onto boom top) -> addProps (aligns bags & nozzle to repaired sensors!)
  rigMiner(miner);
  repairCutter(miner);
  addProps(miner, dot);
  const worn = new Set();
  miner.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true;
    if (!worn.has(o.material) && !/glow|jewel|lens|screen|status|beacon|prop_|start|estop/.test(o.name)) { worn.add(o.material); grime(o.material); } });
  scene.add(miner);

  const by = (n) => miner.getObjectByName(n);
  const parts = {
    drum: by("rig_drum"), boom: by("rig_boom"), armL: by("rig_gathering_arm_l"), armR: by("rig_gathering_arm_r"),
    handleA: by("rig_breaker_a_handle"), handleB: by("rig_breaker_b_handle"), jewelA: by("breaker_jewel_a"), jewelB: by("breaker_jewel_b"),
    glow1: by("sensor1_glow"), glow2: by("sensor2_glow"), cage1: by("sensor1_cage"), cage2: by("sensor2_cage"),
    beacon: by("strobe_beacon_dome"), screen: by("davy_display_screen"), status: by("status_windows"),
    bag1: by("prop_bag_1"), bag2: by("prop_bag_2"), hose: by("prop_air_hose"),
    jumperA: by("prop_jumper_a"), jumperB: by("prop_jumper_b"), arcSparks: by("prop_arc_sparks"), arcLight: by("prop_arc_light"),
    wedge: by("prop_wedge"), replay: by("prop_replay"), lowered: by("prop_lowered"), shield: by("prop_qnx_shield"),
    lenses: by("headlight_lenses"),
  };
  for (const k of ["jewelA", "jewelB", "glow1", "glow2", "beacon", "screen", "status"]) parts[k].material = parts[k].material.clone();
  // Live glowing 3D HMI CanvasTexture on Davy's physical safety cabinet screen
  const davyScreenCanvas = document.createElement("canvas"); davyScreenCanvas.width = 256; davyScreenCanvas.height = 160;
  const davyScreenCtx = davyScreenCanvas.getContext("2d");
  const davyScreenTex = new THREE.CanvasTexture(davyScreenCanvas); davyScreenTex.colorSpace = THREE.SRGBColorSpace;
  parts.screen.material = new THREE.MeshStandardMaterial({ map: davyScreenTex, emissiveMap: davyScreenTex, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.25 });
  let lastScreenDraw = -1;
  function drawDavyScreen(v, a, b) {
    const ctx = davyScreenCtx, w = 256, h = 160;
    if (!v.alive) {
      ctx.fillStyle = "#070708"; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#5a201c"; ctx.font = "bold 24px monospace"; ctx.fillText("NO PERMIT", 58, 76);
      ctx.fillStyle = "#787066"; ctx.font = "14px monospace"; ctx.fillText("FAIL-SAFE OPEN", 64, 104);
      davyScreenTex.needsUpdate = true; return;
    }
    const stopped = /TRIP|TAMPER/.test(v.state);
    ctx.fillStyle = stopped ? "#240b0a" : v.state === "RUN" ? "#0a1c11" : "#1f1709";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = stopped ? "#e5372b" : v.state === "RUN" ? "#2fd46a" : "#e8a33d";
    ctx.fillRect(0, 0, w, 30);
    ctx.fillStyle = "#0b0a09"; ctx.font = "bold 16px monospace"; ctx.fillText("DAVY · QNX 8.0", 10, 21);
    ctx.fillStyle = "#f5efe4"; ctx.font = "bold 26px monospace"; ctx.fillText(v.state, 10, 62);
    const sub = v.state === "TAMPER" ? "BRIDGED BREAKER" : v.state === "TRIP_GAS" ? "CH4 >= 2.0%" : v.state === "TRIP_FAULT" && v.fault ? `FAULT: ${v.fault.toUpperCase()}` : v.gas >= 200 ? "IGNITION HAZARD" : "PERMIT FRESH";
    ctx.fillStyle = stopped || v.gas >= 200 ? "#ff8a7f" : "#a39c90"; ctx.font = "bold 12px monospace"; ctx.fillText(sub, 10, 82);
    const s1 = Number.isFinite(v.sensors[0]) ? (v.sensors[0] / 100).toFixed(2) + "%" : "REC";
    const s2 = Number.isFinite(v.sensors[1]) ? (v.sensors[1] / 100).toFixed(2) + "%" : "REC";
    ctx.fillStyle = "#e8a33d"; ctx.font = "bold 16px monospace"; ctx.fillText(`S1 ${s1}`, 10, 112);
    ctx.fillStyle = "#62b6ff"; ctx.fillText(`S2 ${s2}`, 132, 112);
    ctx.fillStyle = a ? "#3fbf6a" : "#ff5a4f"; ctx.font = "bold 15px monospace"; ctx.fillText(`BRK-A ${a ? "CLS" : "OPN"}`, 10, 140);
    ctx.fillStyle = b ? "#3fbf6a" : "#ff5a4f"; ctx.fillText(`BRK-B ${b ? "CLS" : "OPN"}`, 132, 140);
    davyScreenTex.needsUpdate = true;
  }
  const drumLight = new THREE.PointLight(0xffd7a0, 0, 4, 2); drumLight.position.set(3.4, 1.2, 0); scene.add(drumLight);

  const anchors = {
    sensor1: center(by("sensor1_cage")).add(new THREE.Vector3(0, 0.25, 0)),
    sensor2: new THREE.Box3().setFromObject(by("sensor2_cage")).getCenter(new THREE.Vector3()).add(new THREE.Vector3(0, 0.25, 0)),
    breakers: center(by("breaker_a")).add(new THREE.Vector3(0, 0.25, 0)),
    davy: center(by("davy_display_frame")).add(new THREE.Vector3(0, 0.3, 0)),
    drum: new THREE.Vector3(3.3, 2.55, 0),
    vent: new THREE.Vector3(FACE_X - 8, HEIGHT - 0.9, HALF_W - 0.5),
    face: new THREE.Vector3(FACE_X - 0.6, 2.85, -1.8),
  };
  const onBoom = {}; for (const k of ["sensor1", "sensor2", "drum"]) onBoom[k] = parts.boom.worldToLocal(anchors[k].clone());

  const COL = { green: new THREE.Color(0x2fd46a), red: new THREE.Color(0xff2a1a), amber: new THREE.Color(0xffa31a), off: new THREE.Color(0x050505) };
  const GAS_LO = new THREE.Color(0x9aa39c), GAS_HI = new THREE.Color(0xc9a46a);
  const lamp = (mesh, col, k = 2) => { mesh.material.color.copy(col); mesh.material.emissive.copy(col); mesh.material.emissiveIntensity = k; };

  let fly = null;
  function setCamera(name, instant = false) {
    const c = CAMERAS[name]; if (!c) return;
    const to = { pos: new THREE.Vector3(...c.pos), at: new THREE.Vector3(...c.at) };
    if (instant) { camera.position.copy(to.pos); controls.target.copy(to.at); fly = null; return; }
    fly = { from: { pos: camera.position.clone(), at: controls.target.clone() }, to, t: 0 };
  }
  setCamera("overview", true);

  // Back-and-forth mine heading travel (glides camera + target together along X inside the heading)
  function travelTo(targetCamX) {
    fly = null;
    const clampedX = Math.max(-34, Math.min(3.0, targetCamX));
    const dx = clampedX - camera.position.x;
    camera.position.x = clampedX;
    controls.target.x = Math.max(-40, Math.min(FACE_X, controls.target.x + dx));
  }
  function nudgeTravel(dx) { travelTo(camera.position.x + dx); }
  function getTravelX() { return camera.position.x; }

  function resize() { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(host); resize();

  let spin = 0, clock = 0, cutting = 0, bag1Anim = 0, bag2Anim = 0;
  const v3 = new THREE.Vector3(), tmpPt = new THREE.Vector3(), tmpTan = new THREE.Vector3();

  function updateShuttleCars(dt, haulingNow) {
    for (let idx = 0; idx < cars.length; idx++) {
      const c = cars[idx], other = cars[1 - idx];
      const prevX = c.x, prevZ = c.z;
      if (c.state === "LOADING") {
        c.x = CAR_DOCK_X; c.z = 0;
        if (haulingNow) {
          c.load = Math.min(1, c.load + dt / 18);
          if (c.load >= 1) { c.state = "OUTBOUND"; haul.tonsHauled += 10; }
        }
      } else if (c.state === "OUTBOUND") {
        const dist = Math.abs(CAR_DUMP_X - c.x);
        c.v = Math.min(c.v + dt * 1.1, 2.6, 0.35 + dist * 0.75);
        c.x -= Math.min(dist, c.v * dt);
        const s = Math.max(0, Math.min(1, (CAR_DOCK_X - 1.5 - c.x) / 4.5));
        c.z = OUT_Z * (s * s * (3 - 2 * s));
        if (c.x <= CAR_DUMP_X + 0.01) { c.x = CAR_DUMP_X; c.v = 0; c.state = "DUMPING"; c.t = 0; }
      } else if (c.state === "DUMPING") {
        c.t += dt; c.load = Math.max(0, 1 - c.t / 3.5); haul.beltRun = 1;
        if (c.t > 4.0) { c.load = 0; c.z = IN_Z; c.state = "RETURNING"; c.v = 0; }
      } else if (c.state === "RETURNING") {
        const dist = Math.abs(CAR_STAGE_X - c.x);
        c.v = Math.min(c.v + dt * 1.2, 2.8, 0.35 + dist * 0.8);
        c.x += Math.min(dist, c.v * dt); c.z = IN_Z;
        if (c.x >= CAR_STAGE_X - 0.01) { c.x = CAR_STAGE_X; c.v = 0; c.state = "STAGED"; }
      } else if (c.state === "STAGED") {
        c.x = CAR_STAGE_X; c.z = IN_Z;
        if (other.state !== "LOADING" && other.state !== "APPROACHING" && other.x < CAR_DOCK_X - 3.5) {
          c.state = "APPROACHING"; c.v = 0;
        }
      } else if (c.state === "APPROACHING") {
        const dist = CAR_DOCK_X - c.x;
        c.v = Math.min(c.v + dt * 1.0, 2.4, Math.max(0.45, dist * 0.8));
        c.x += Math.min(dist, c.v * dt);
        const s = Math.max(0, Math.min(1, (c.x - CAR_STAGE_X) / (CAR_DOCK_X - CAR_STAGE_X)));
        c.z = IN_Z * (1 - s * s * (3 - 2 * s));
        if (c.x >= CAR_DOCK_X - 0.01) { c.x = CAR_DOCK_X; c.z = 0; c.v = 0; c.state = "LOADING"; }
      }

      const dx = c.x - prevX, dz = c.z - prevZ, ds = Math.hypot(dx, dz);
      c.car.position.set(c.x, 0, c.z);
      let steerTarget = 0;
      if (ds > 0.0005) {
        const dirSign = dx >= 0 ? 1 : -1;
        const yawTarget = Math.atan2(-dz * dirSign, Math.max(0.001, Math.abs(dx)));
        steerTarget = Math.max(-0.35, Math.min(0.35, (yawTarget - c.car.rotation.y) * 2.5));
        c.car.rotation.y += (yawTarget - c.car.rotation.y) * Math.min(1, dt * 8);
        for (const w of c.wheels) w.rotation.z -= dx / SHUTTLE.wheelR;
        if (c.reel) c.reel.rotation.z -= dx * 1.6;
        if (c.carLight) { c.carLight.position.x = dirSign > 0 ? 0.25 : -SHUTTLE.length - 0.1; c.carLight.target.position.x = dirSign > 0 ? 3.8 : -SHUTTLE.length - 4.0; }
      } else {
        c.car.rotation.y *= 0.85;
      }
      // Steerable front wheels & hydraulic discharge boom lift during DUMPING
      if (c.wheels[0]) c.wheels[0].rotation.y += (steerTarget - c.wheels[0].rotation.y) * Math.min(1, dt * 10);
      if (c.wheels[1]) c.wheels[1].rotation.y += (steerTarget - c.wheels[1].rotation.y) * Math.min(1, dt * 10);
      if (c.hinge) {
        const baseAngle = -Math.atan2(SHUTTLE.dischargeTip - (SHUTTLE.deckInby + 0.2), 1.7);
        const targetAngle = c.state === "DUMPING" ? baseAngle - 0.22 : baseAngle;
        c.hinge.rotation.z += (targetAngle - c.hinge.rotation.z) * Math.min(1, dt * 4.5);
      }
      c.heap.scale.y = 0.55 * c.load + 0.001; c.heap.visible = c.load > 0.01;
      const moving = c.state === "OUTBOUND" || c.state === "RETURNING" || c.state === "APPROACHING";
      c.beacon.material.emissiveIntensity = moving ? (Math.sin(clock * 10 + idx * 2) > 0 ? 3 : 0.2) : 0.15;
      if (c.carLight) c.carLight.intensity = moving ? 18 : 7;
    }

    haul.beltRun = Math.max(0, haul.beltRun - dt / 10);
    const docked = cars.find((c) => c.state === "LOADING");
    const incoming = cars.find((c) => c.state === "APPROACHING");
    haul.state = docked ? "LOADING" : incoming ? "APPROACHING" : "CHANGEOUT";
    const tonsTxt = haul.tonsHauled > 0 ? ` (${haul.tonsHauled}t)` : "";
    haul.label = docked ? `${docked.id} loading ${Math.round(docked.load * 100)}%${tonsTxt}`
      : incoming ? `Changeout · ${incoming.id} docking${tonsTxt}` : `Changeout · swapping${tonsTxt}`;
    return docked;
  }

  function update(v, dt) {
    clock += dt;
    if (fly) { fly.t = Math.min(1, fly.t + dt / 1.4); const e = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2;
      camera.position.lerpVectors(fly.from.pos, fly.to.pos, e); controls.target.lerpVectors(fly.from.at, fly.to.at, e); if (fly.t >= 1) fly = null; }
    controls.update();

    const target = v.motor ? 1 : 0; cutting += (target - cutting) * Math.min(1, dt * (v.motor ? 1.6 : 0.9));
    spin += cutting * dt * 9; parts.drum.rotation.z = -spin;
    const chatter = cutting > 0.3 ? Math.sin(clock * 48) * 0.0032 * cutting : 0;
    const boomPitch = cutting * (Math.sin(clock * 0.55) * BOOM_SWING - 0.01) + chatter;
    parts.boom.rotation.z = boomPitch;
    updateLiftRams(miner);
    parts.armL.rotation.y = spin * 0.6; parts.armR.rotation.y = -spin * 0.6;
    drumLight.intensity = cutting * (2.2 + Math.random() * 1.4);
    const hlInt = v.alive === false ? 4 : v.motor ? 34 : 22;
    for (let i = 0; i < headlights.length; i++) {
      headlights[i].intensity += (hlInt - headlights[i].intensity) * Math.min(1, dt * 6);
      headlightCones[i].material.opacity = v.alive === false ? 0.006 : (v.motor ? 0.062 : 0.036);
    }

    const a = (v.permit & 1) || (v.bridge & 1), b = (v.permit & 2) || (v.bridge & 2);
    parts.handleA.rotation.z += ((a ? 0 : 0.9) - parts.handleA.rotation.z) * Math.min(1, dt * 8);
    parts.handleB.rotation.z += ((b ? 0 : 0.9) - parts.handleB.rotation.z) * Math.min(1, dt * 8);
    lamp(parts.jewelA, a ? COL.green : COL.red, 2.5); lamp(parts.jewelB, b ? COL.green : COL.red, 2.5);
    cableMat.emissiveIntensity = a && b && v.alive !== false ? 0.45 + 0.3 * Math.sin(clock * 5) : 0;

    // Dual-shuttle-car loop + articulated bridge conveyor + coordinated rear conveyor hold
    const isCutting = cutting > 0.15;
    const dockedCar = updateShuttleCars(dt, isCutting && particles.conveyorSpeed > 0.25);
    const targetConv = (isCutting && dockedCar) ? cutting : 0;
    particles.conveyorSpeed += (targetConv - particles.conveyorSpeed) * Math.min(1, dt * 4.5);

    const moveU = dt * particles.conveyorSpeed * 0.20;
    bridgeBeltTex.offset.x += moveU * 5.2;
    for (const rl of bridgeRollers) rl.rotation.y += moveU * 14;
    for (const ch of particles.coalChunks) {
      ch.u = (ch.u + moveU) % 1;
      particles.conveyorPath.getPointAt(ch.u, tmpPt);
      const dropT = Math.max(0, (ch.u - 0.86) / 0.14);
      const zScale = ch.u > 0.86 ? 0.55 + dropT * 0.35 : 1;
      ch.mesh.visible = !(ch.u > 0.86 && !dockedCar);
      ch.mesh.position.set(tmpPt.x, tmpPt.y + (ch.u > 0.88 ? 0.02 - dropT * dropT * 0.14 : 0.05), tmpPt.z + ch.zOff * zScale);
      if (moveU > 0.0002) { ch.mesh.rotation.x += dt * ch.spin * (1.5 + dropT * 2.5); ch.mesh.rotation.y += dt * ch.spin * 0.7; }
    }
    for (const fb of particles.flightBars) {
      fb.u = (fb.u + moveU * 1.05) % 0.86;
      particles.conveyorPath.getPointAt(fb.u, tmpPt);
      particles.conveyorPath.getTangentAt(fb.u, tmpTan);
      fb.mesh.position.set(tmpPt.x, tmpPt.y - 0.02, 0);
      fb.mesh.rotation.z = -Math.atan2(tmpTan.y, -tmpTan.x);
    }

    // Feeder-breaker crushing drum spin + cascading coal chunks when a shuttle car is DUMPING
    const dumpingCar = cars.find((c) => c.state === "DUMPING");
    if (dumpingCar || haul.beltRun > 0.05) fbDrum.rotation.z += dt * (dumpingCar ? 7.5 : 3.0);
    for (const dc of particles.dumpChunks) {
      dc.mesh.visible = !!dumpingCar;
      if (!dumpingCar) continue;
      dc.u = (dc.u + dt * 1.35) % 1;
      const px = FEED_X + 1.55 - dc.u * 2.05;
      const py = 1.15 - dc.u * dc.u * 0.68;
      dc.mesh.position.set(px, py, dc.zOff * (1 - dc.u * 0.25));
      dc.mesh.rotation.x += dt * dc.spin * 2.8; dc.mesh.rotation.z += dt * dc.spin * 1.9;
    }

    // Subtle rubble settle on the 3D coal muck pile near the gathering apron while cutting
    if (isCutting && muck) {
      let dirtyG = false, dirtyM = false;
      for (const b of muck.muckData) {
        if (b.x > 3.35 || Math.abs(b.z) > 1.75) continue;
        const jig = Math.sin(clock * 14 + b.phase) * 0.012 * cutting;
        muck.tmpObj.position.set(b.x + jig * 0.5, b.y + Math.abs(jig), b.z);
        muck.tmpObj.rotation.set(b.rx + jig * 2.2, b.ry, b.rz);
        muck.tmpObj.scale.set(b.sx, b.sy, b.sz);
        muck.tmpObj.updateMatrix();
        if (b.isGloss) { muck.muckGloss.setMatrixAt(b.idx, muck.tmpObj.matrix); dirtyG = true; }
        else { muck.muckMatte.setMatrixAt(b.idx, muck.tmpObj.matrix); dirtyM = true; }
      }
      if (dirtyG) muck.muckGloss.instanceMatrix.needsUpdate = true;
      if (dirtyM) muck.muckMatte.instanceMatrix.needsUpdate = true;
    }

    // Spalling face chips, coal-dust haze, apron lumps, Wethead sprays, sparks, scrubber & vent intake
    particles.sprayGroup.visible = isCutting;
    particles.sprayGroup.position.y = Math.sin(boomPitch) * 1.6;
    particles.mistPoints.visible = isCutting;
    particles.sparkPoints.visible = isCutting;
    // Sparks flare hotter & larger when cutting inside explosive methane (>= 2.0%) to highlight ignition risk
    const hazardCut = isCutting && v.gas >= 200;
    particles.sparkPoints.material.color.setHex(hazardCut ? 0xff6b24 : 0xffcc66);
    particles.sparkPoints.material.size = hazardCut ? 0.135 : 0.085;
    particles.scrubPoints.visible = isCutting;
    particles.dustPoints.visible = isCutting;
    if (isCutting) {
      const dp = particles.dustGeo.attributes.position.array;
      for (let i = 0; i < particles.DUST_COUNT; i++) {
        dp[i * 3] -= dt * (0.45 + (i % 5) * 0.08);
        dp[i * 3 + 1] += dt * (0.28 + Math.sin(clock * 3 + i) * 0.14);
        dp[i * 3 + 2] += Math.sin(clock * 2.2 + i * 1.7) * dt * 0.25;
        if (dp[i * 3] < 2.2 || dp[i * 3 + 1] > 2.75) {
          dp[i * 3] = 3.72 + Math.random() * 0.28;
          dp[i * 3 + 1] = 0.35 + Math.random() * 1.65;
          dp[i * 3 + 2] = (Math.random() - 0.5) * 3.4;
        }
      }
      particles.dustGeo.attributes.position.needsUpdate = true;
    }

    for (const fc of particles.faceChips) {
      fc.mesh.visible = isCutting;
      if (!isCutting) continue;
      fc.mesh.position.x += fc.vx * dt; fc.mesh.position.y += fc.vy * dt; fc.mesh.position.z += fc.vz * dt;
      fc.vy -= 6.2 * dt;
      fc.mesh.rotation.x += dt * 5.2; fc.mesh.rotation.z += dt * 3.8;
      if (fc.mesh.position.y < 0.22 || fc.mesh.position.x < 2.2) {
        fc.mesh.position.set(3.86 + (Math.random() - 0.5) * 0.18, 1.55 + Math.sin(boomPitch) * 1.4 + (Math.random() - 0.5) * 0.75, (Math.random() - 0.5) * 2.6);
        fc.vx = -0.8 - Math.random() * 1.2; fc.vy = 0.25 + Math.random() * 1.1; fc.vz = (Math.random() - 0.5) * 0.9;
      }
    }
    for (const al of particles.apronLumps) {
      if (isCutting) al.phase = (al.phase + dt * 0.42) % 1;
      const ang = al.phase * Math.PI * 0.9, rad = 0.65 - al.phase * 0.42;
      al.mesh.position.set(2.38 + Math.cos(ang) * rad * 0.7, 0.26 + al.phase * 0.12, al.side * (0.95 - al.phase * 0.78));
      if (isCutting) al.mesh.rotation.y += dt * 2.4 * al.side;
    }
    if (isCutting) {
      particles.sprayMat.opacity = 0.16 + 0.08 * Math.sin(clock * 26);
      const mp = particles.mistGeo.attributes.position.array;
      for (let i = 0; i < particles.MIST_COUNT; i++) {
        mp[i * 3] += dt * 1.4; mp[i * 3 + 1] -= dt * 0.28;
        if (mp[i * 3] > 3.82 || mp[i * 3 + 1] < 1.2) {
          mp[i * 3] = 2.74 + Math.random() * 0.14; mp[i * 3 + 1] = 1.76 + Math.sin(boomPitch) * 1.4 + (Math.random() - 0.5) * 0.12; mp[i * 3 + 2] = (Math.random() - 0.5) * 1.85;
        }
      }
      particles.mistGeo.attributes.position.needsUpdate = true;

      const sp = particles.sparkGeo.attributes.position.array;
      for (let i = 0; i < particles.SPARK_COUNT; i++) {
        sp[i * 3] += particles.sparkVel[i].vx * dt; sp[i * 3 + 1] += particles.sparkVel[i].vy * dt; sp[i * 3 + 2] += particles.sparkVel[i].vz * dt;
        particles.sparkVel[i].vy -= 5.4 * dt;
        if (sp[i * 3 + 1] < 0.28 || sp[i * 3] < 2.2) {
          sp[i * 3] = 3.82 + (Math.random() - 0.5) * 0.2; sp[i * 3 + 1] = 1.55 + Math.sin(boomPitch) * 1.4 + (Math.random() - 0.5) * 0.8; sp[i * 3 + 2] = (Math.random() - 0.5) * 2.6;
          particles.sparkVel[i].vy = 0.5 + Math.random() * 1.5;
        }
      }
      particles.sparkGeo.attributes.position.needsUpdate = true;

      const sc = particles.scrubGeo.attributes.position.array;
      for (let i = 0; i < particles.SCRUB_COUNT; i++) {
        sc[i * 3] -= dt * 1.2; sc[i * 3 + 1] += dt * 0.22; sc[i * 3 + 2] += dt * 0.35;
        if (sc[i * 3] < -3.2 || sc[i * 3 + 2] > 1.85) {
          sc[i * 3] = -1.35 - Math.random() * 0.2; sc[i * 3 + 1] = 0.98 + Math.random() * 0.18; sc[i * 3 + 2] = 0.95 + Math.random() * 0.12;
        }
      }
      particles.scrubGeo.attributes.position.needsUpdate = true;
    }

    const vp = particles.ventGeo.attributes.position.array;
    for (let i = 0; i < particles.VENT_COUNT; i++) {
      vp[i * 3] += dt * 1.3; vp[i * 3 + 1] -= dt * 0.12;
      if (vp[i * 3] > FACE_X - 1.0) { vp[i * 3] = FACE_X - 7.1 + Math.random() * 0.5; vp[i * 3 + 1] = HEIGHT - 0.65 + (Math.random() - 0.5) * 0.3; vp[i * 3 + 2] = HALF_W - 0.55 + (Math.random() - 0.5) * 0.4; }
    }
    particles.ventGeo.attributes.position.needsUpdate = true;

    // ---------- All 10 Cheat Props & Animated Visual Effects ----------
    const scId = v.scId || "";
    const fourT = scId === "four" ? (v.illusT || 0) : 0;

    // 1 & 5 (+ step 1-2 of card 8): Translucent plastic bags with smooth pull-on & airflow flutter
    const showBag1 = v.cheat.startsWith("bag") || (scId === "four" && fourT > 3.2);
    const showBag2 = v.cheat === "bags" || (scId === "four" && fourT > 1.2);
    bag1Anim += ((showBag1 ? 1 : 0) - bag1Anim) * Math.min(1, dt * 6);
    bag2Anim += ((showBag2 ? 1 : 0) - bag2Anim) * Math.min(1, dt * 6);
    parts.bag1.visible = bag1Anim > 0.02;
    parts.bag2.visible = bag2Anim > 0.02;
    if (parts.bag1.visible) { const fl = 1 + Math.sin(clock * 11) * 0.03; parts.bag1.scale.set(bag1Anim * fl, bag1Anim, bag1Anim * fl); }
    if (parts.bag2.visible) { const fl = 1 + Math.sin(clock * 11 + 1.5) * 0.03; parts.bag2.scale.set(bag2Anim * fl, bag2Anim, bag2Anim * fl); }

    // 2: Compressed-air hose + high-velocity air jet blasting Sensor 1
    parts.hose.visible = v.cheat === "air";
    if (parts.hose.visible) {
      const { jetGeo, nozzlePos, AIR_JET_N } = parts.hose.userData;
      const jp = jetGeo.attributes.position.array;
      for (let i = 0; i < AIR_JET_N; i++) {
        const f = ((i / AIR_JET_N) + clock * 4.5) % 1;
        jp[i * 3] = nozzlePos.x + Math.sin(clock * 35 + i) * 0.045 * f;
        jp[i * 3 + 1] = nozzlePos.y + Math.sin(boomPitch) * 1.4 + Math.cos(clock * 29 + i) * 0.045 * f;
        jp[i * 3 + 2] = nozzlePos.z + 0.12 + f * 0.36;
      }
      jetGeo.attributes.position.needsUpdate = true;
    }

    // 3 & 6: Jumper wires + electric-blue arc sparks when bridged under load/tamper
    parts.jumperA.visible = !!(v.bridge & 1);
    parts.jumperB.visible = !!(v.bridge & 2);
    const arcing = (v.bridge > 0) && (v.state === "TAMPER" || (v.gas >= 200 && v.motor) || v.state === "CHECK" || v.state === "CHECK2");
    parts.arcSparks.visible = arcing;
    if (arcing) {
      const ap = parts.arcSparks.geometry.attributes.position.array;
      for (let i = 0; i < ap.length / 3; i++) {
        const zBase = (v.bridge === 3 && i % 2 === 1) ? 0.14 : -0.30;
        ap[i * 3] = -0.66 + (Math.random() - 0.5) * 0.28;
        ap[i * 3 + 1] = 1.72 + Math.random() * 0.26;
        ap[i * 3 + 2] = zBase + (Math.random() - 0.5) * 0.18;
      }
      parts.arcSparks.geometry.attributes.position.needsUpdate = true;
      parts.arcLight.intensity = 2.5 + Math.random() * 5.0;
    } else {
      parts.arcLight.intensity = 0;
    }

    // 4: Jammed Start button wedge + pulsing ring
    parts.wedge.visible = !!v.jammed;
    if (parts.wedge.visible) {
      const s = 1 + 0.15 * Math.sin(clock * 8);
      parts.wedge.children[1].scale.set(s, s, s);
    }

    // 7: Replay spoofed-signal violet rings & data packets
    parts.replay.visible = scId === "replay";
    if (parts.replay.visible) {
      const { rings, packets } = parts.replay.userData;
      rings.forEach((rg, idx) => { const s = 0.85 + 0.3 * ((clock * 1.4 + idx * 0.5) % 1); rg.scale.set(s, s, s); rg.material.opacity = 1 - ((clock * 1.4 + idx * 0.5) % 1); });
      for (const pk of packets) {
        const u = (pk.u + clock * 0.75) % 1;
        pk.mesh.position.set(1.8 - u * 2.6, 0.85 + Math.sin(u * Math.PI) * 0.12, pk.side * (0.76 * (1 - u * 0.75)));
      }
    }

    // 8: Four timed tricks — lower Sensor 1 (t > 5.0s) and Sensor 2 (t > 6.5s) toward clean floor air
    const showLower1 = scId === "four" && fourT > 5.0;
    const showLower2 = scId === "four" && fourT > 6.5;
    parts.lowered.visible = showLower1 || showLower2;
    if (parts.lowered.visible) {
      const [l1, l2] = parts.lowered.userData.lowered;
      l1.g.visible = showLower1; l2.g.visible = showLower2;
      if (showLower1) { const k = Math.min(1, (fourT - 5.0) / 1.4); l1.g.position.y = l1.topY + (l1.floorY - l1.topY) * k; }
      if (showLower2) { const k = Math.min(1, (fourT - 6.5) / 1.4); l2.g.position.y = l2.topY + (l2.floorY - l2.topY) * k; }
    }

    // 9: QNX Security Policy shield dome + bouncing red root-intrusion pulses
    parts.shield.visible = scId === "root";
    if (parts.shield.visible) {
      const { dome, probes } = parts.shield.userData;
      dome.rotation.y += dt * 0.55; dome.rotation.x += dt * 0.25;
      for (const pr of probes) {
        const u = (pr.phase + clock * 0.85) % 1;
        const dist = u < 0.5 ? 1.45 - u * 1.75 : 0.58 + (u - 0.5) * 1.4; // approaches shield then bounces back
        pr.mesh.position.set(Math.cos(pr.ang) * dist, Math.sin(pr.ang * 2) * 0.25, Math.sin(pr.ang) * dist);
      }
    }

    // Sensor LEDs, Davy beacon, screen & alarm
    const blames = v.state === "TRIP_FAULT" && /blind|fell|differ|stuck|silent/.test(v.fault);
    [parts.glow1, parts.glow2].forEach((m, i) => lamp(m, !v.alive ? COL.off : blames || v.sensors[i] >= 200 ? COL.red : v.sensors[i] >= 100 ? COL.amber : COL.green, 3));
    const stopped = /TRIP|TAMPER/.test(v.state), flash = Math.sin(clock * 9) > 0;
    lamp(parts.beacon, !v.alive ? COL.off : stopped ? (flash ? COL.red : COL.off) : v.state === "RUN" ? COL.green : COL.amber, 4);
    alarm.intensity = stopped && flash ? 6 : !v.alive && flash ? 2.5 : 0;
    if (clock - lastScreenDraw > 0.22) { lastScreenDraw = clock; drawDavyScreen(v, a, b); }
    lamp(parts.status, v.motor ? COL.green : COL.off, 2);

    // Illustrative gas & ventilation
    const level = Math.max(0, Math.min(1, (v.gas - 40) / 260));
    gas.pts.material.opacity = 0.03 + level * 0.24;
    gas.pts.material.color.lerpColors(GAS_LO, GAS_HI, Math.min(1, level * 1.3));
    const gp = gas.pts.geometry.attributes.position;
    for (let i = 0; i < gas.N; i++) { const s = gas.seed[i]; gp.setX(i, FACE_X - 0.2 - ((s * 7 + clock * (0.25 + s * 0.2)) % (1.5 + level * 7))); gp.setY(i, 0.5 + ((s * 13.7) % 1) * 2.6 + Math.sin(clock * 0.7 + s * 30) * 0.08); }
    gp.needsUpdate = true;

    const ap = air.pts.geometry.attributes.position, loop = (FACE_X - 0.6) - (FACE_X - 7.5);
    for (let i = 0; i < air.N; i++) {
      const u = (air.ph[i] + clock * 0.08) % 1, w = (i % 7) / 7;
      if (u < 0.45) { const k = u / 0.45; v3.set(FACE_X - 7.5 + k * loop, HEIGHT - 0.6 - k * 0.8 + w * 0.3, HALF_W - 0.6 - w * 0.4); }
      else if (u < 0.6) { const k = (u - 0.45) / 0.15; v3.set(FACE_X - 0.6, 1.9 + w * 0.6, (HALF_W - 0.8) - k * (2 * HALF_W - 1.6)); }
      else { const k = (u - 0.6) / 0.4; v3.set(FACE_X - 0.6 - k * 16, 1.6 + w * 0.8, -HALF_W + 0.7 + w * 0.4); }
      ap.setXYZ(i, v3.x, v3.y, v3.z);
    }
    ap.needsUpdate = true;

    belt.flow += haul.beltRun * dt * 1.6;
    outBeltTex.offset.x += haul.beltRun * dt * 0.9;
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < belt.N; i++) { const u = (belt.off[i] + belt.flow / (BELT_X - BACK_X)) % 1; m4.makeRotationY(i).setPosition(BELT_X - u * (BELT_X - BACK_X), 0.68 + (i % 3) * 0.03, ((i * 37) % 10) / 10 * 0.6 - 0.3); belt.m.setMatrixAt(i, m4); }
    belt.m.instanceMatrix.needsUpdate = true;
    composer.render();
  }

  function project(name) {
    const p = (onBoom[name] ? onBoom[name].clone().applyMatrix4(parts.boom.matrixWorld) : anchors[name].clone()).project(camera);
    return { x: (p.x + 1) / 2 * host.clientWidth, y: (1 - p.y) / 2 * host.clientHeight, visible: p.z < 1 };
  }
  onLoad?.({ triangles: renderer.info.render.triangles, model: miner.userData.url });
  return { update, setCamera, travelTo, nudgeTravel, getTravelX, project, anchors: Object.keys(anchors), renderer, scene, miner, three: THREE, haul };
}
