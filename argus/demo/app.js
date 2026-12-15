/*
  Argus AIV — live digital twin. Glues the simulator (sim.js) to the 3D world (world.js),
  and draws what the vehicle perceives: boxes, skeletons, predicted paths, safety fields.
*/
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildWorld } from "./world.js";

const D = window.ARGUS_DATA;
const sim = window.ARGUS_SIM.createSim(D);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const COL = { person: "#ff4d6d", forklift: "#a78bfa", vehicle: "#22d3ee", ignored: "#8b95a3", shared: "#22d3ee" };
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

const S = { mode: "argus", ghost: true, cam: "chase", speed: 1, paused: false, intro: reduce ? 0 : 1 };

/* ---------------- renderer, scene, lights ---------------- */
const host = $("gl");
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d10);
scene.fog = new THREE.Fog(0x0b0d10, 55, 140);
scene.add(new THREE.HemisphereLight(0x9fb3c8, 0x1a1410, 0.5));
scene.add(new THREE.AmbientLight(0xffffff, 0.12));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-25, 40, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 30, bottom: -30, near: 5, far: 120 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
scene.add(sun);
// warm pools of light under the ceiling fixtures
[[-18, -7], [-4, -1], [10, 4], [22, -10], [22, 11], [-18, 8]].forEach(([x, z]) => {
  const l = new THREE.PointLight(0xffe2b8, 24, 20, 1.8); l.position.set(x, 8.5, z); scene.add(l);
});

const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);
camera.position.set(70, 55, 70);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.47; controls.minDistance = 6; controls.maxDistance = 140;
controls.enabled = false;

const W = buildWorld(THREE, scene, D);

/* ---------------- moving models ---------------- */
const egoM = W.aiv({ headlight: true });
const ghostM = W.aiv({ ghost: true });
const buddyM = W.aiv({ color: 0xe8ecf1 });
const forkM = W.forklift();
[egoM, ghostM, buddyM, forkM].forEach((m) => scene.add(m.group));
const vests = [0xff6a1a, 0xc6f432, 0xff6a1a, 0xfacc15, 0xc6f432, 0xff6a1a, 0xfacc15, 0xc6f432];
const people = new Map();
function personModel(p, i) {
  const m = W.person({ vest: p.role === "Visitor" ? 0x38bdf8 : vests[i % vests.length], hat: p.role === "Supervisor" ? 0xffffff : p.role === "Visitor" ? 0xffffff : 0xfacc15 });
  scene.add(m.group);
  return m;
}

/* ---------------- perception overlays in 3D ---------------- */
const fieldMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
function gradTex(c) {
  const cv = document.createElement("canvas"); cv.width = 256; cv.height = 8;
  const x = cv.getContext("2d"), g = x.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, c + "cc"); g.addColorStop(1, c + "00"); x.fillStyle = g; x.fillRect(0, 0, 256, 8);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const fields = new THREE.Group(); scene.add(fields);
const protM = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: gradTex("#ff2d55"), transparent: true, depthWrite: false }));
const warnM = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: gradTex("#fbbf24"), transparent: true, depthWrite: false, opacity: 0.6 }));
[protM, warnM].forEach((m) => { m.rotation.x = -Math.PI / 2; fields.add(m); });
const rangeRing = new THREE.Mesh(new THREE.RingGeometry(D.perception.range - 0.06, D.perception.range, 128), fieldMat(0x22d3ee, 0.35));
rangeRing.rotation.x = -Math.PI / 2; scene.add(rangeRing);
const scanWedge = new THREE.Mesh(new THREE.CircleGeometry(D.perception.range, 48, 0, 0.5), fieldMat(0x22d3ee, 0.07));
scanWedge.rotation.x = -Math.PI / 2; scene.add(scanWedge);
const pathGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
const pathLine = new THREE.Line(pathGeo, new THREE.LineDashedMaterial({ color: 0x22d3ee, dashSize: 0.5, gapSize: 0.3, transparent: true, opacity: 0.9 }));
scene.add(pathLine);

// detection boxes and predicted trails (pooled by entity id)
const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
const pool = new Map();
function detObj(id) {
  if (pool.has(id)) return pool.get(id);
  const m = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 });
  const box = new THREE.LineSegments(boxGeo, m);
  const trailGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.9 }));
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.16, 16), fieldMat(0xffffff, 0.6), 5);
  const linkGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
  const link = new THREE.Line(linkGeo, new THREE.LineDashedMaterial({ color: 0x22d3ee, dashSize: 0.4, gapSize: 0.3, transparent: true, opacity: 0.8 }));
  const x = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 24), fieldMat(0xff2d55, 0.85)); x.rotation.x = -Math.PI / 2;
  const tag = document.createElement("div"); tag.className = "tag"; $("tags").appendChild(tag);
  [box, trail, dots, link, x].forEach((o) => scene.add(o));
  const o = { box, trail, dots, link, x, tag, m };
  pool.set(id, o);
  return o;
}

/* ---------------- vision camera (picture in picture) ---------------- */
const visionCam = new THREE.PerspectiveCamera(78, 340 / 210, 0.6, 70);
const pipEl = $("pip"), pipC = $("pipc"), pctx = pipC.getContext("2d");

/* ---------------- resize ---------------- */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const r = pipEl.getBoundingClientRect();
  pipC.width = r.width * devicePixelRatio; pipC.height = r.height * devicePixelRatio;
  visionCam.aspect = r.width / r.height; visionCam.updateProjectionMatrix();
  sizeNN();
}
addEventListener("resize", resize);

/* ---------------- controls ---------------- */
function seg(id, attr, fn) {
  document.querySelectorAll(`${id} [data-${attr}]`).forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(`${id} [data-${attr}]`).forEach((x) => x.setAttribute("aria-pressed", x === b));
    fn(b.dataset[attr]);
  }));
}
seg(".mode", "mode", (v) => { S.mode = v; $("logMode").textContent = v === "argus" ? "ARGUS" : "CLASSIC AGV"; renderedEvents = -1; document.body.classList.toggle("agv", v === "agv"); });
seg("#cams", "cam", (v) => { S.cam = v; S.intro = 0; controls.enabled = v === "orbit"; document.body.classList.toggle("vision", v === "vision"); setTimeout(resize, 30); if (v === "orbit") { controls.target.copy(egoM.group.position); } });
seg("#speeds", "s", (v) => (S.speed = +v));
$("ghost").addEventListener("change", (e) => (S.ghost = e.target.checked));
$("pause").addEventListener("click", () => { S.paused = !S.paused; $("pause").textContent = S.paused ? "▶" : "❚❚"; $("pause").setAttribute("aria-label", S.paused ? "Play" : "Pause"); });
$("spawn").addEventListener("click", () => { sim.spawnAcross(sim.egos[S.mode]); });

/* ---------------- neural network panel ---------------- */
const nn = $("nn"), nx = nn.getContext("2d");
let NN = null;
function sizeNN() {
  const r = nn.getBoundingClientRect();
  if (!r.width) return;
  nn.width = r.width * devicePixelRatio; nn.height = r.height * devicePixelRatio;
  const w = nn.width, h = nn.height;
  const cols = [
    { n: 4, lab: "CAMS" }, { n: 7, lab: "ENCODER" }, { n: 9, lab: "" }, { n: 7, lab: "BEV FUSION" }, { n: 5, lab: "HEADS" }, { n: 1, lab: "SPEED" }
  ];
  const layers = cols.map((c, i) => {
    const x = w * (0.07 + (i / (cols.length - 1)) * 0.86);
    return { ...c, nodes: Array.from({ length: c.n }, (_, k) => ({ x, y: h * (0.12 + (c.n === 1 ? 0.38 : (k / (c.n - 1)) * 0.76)), a: 0 })) };
  });
  NN = { layers, pulses: [], w, h };
}
const headCol = ["#ff4d6d", "#22d3ee", "#fbbf24", "#22c55e", "#a78bfa"];
function drawNN(dt, act) {
  if (!NN) return;
  const { layers, w, h } = NN, dpr = devicePixelRatio;
  nx.clearRect(0, 0, w, h);
  // edges
  nx.lineWidth = 0.6 * dpr;
  for (let i = 0; i < layers.length - 1; i++) for (const a of layers[i].nodes) for (const b of layers[i + 1].nodes) {
    nx.strokeStyle = `rgba(148,163,184,${0.05 + 0.1 * Math.min(a.a, b.a)})`;
    nx.beginPath(); nx.moveTo(a.x, a.y); nx.lineTo(b.x, b.y); nx.stroke();
  }
  // spawn pulses according to activity
  const rate = 4 + act.objects * 3 + (act.conflict ? 10 : 0);
  if (!reduce && Math.random() < rate * dt) {
    const li = 0, a = layers[li].nodes[Math.floor(Math.random() * layers[li].n)];
    NN.pulses.push({ li, a, b: layers[1].nodes[Math.floor(Math.random() * layers[1].n)], t: 0 });
  }
  for (let k = NN.pulses.length - 1; k >= 0; k--) {
    const p = NN.pulses[k];
    p.t += dt * 3.2;
    if (p.t >= 1) {
      p.b.a = 1;
      if (p.li + 1 < layers.length - 1) {
        const nl = layers[p.li + 2];
        let target = nl.nodes[Math.floor(Math.random() * nl.n)];
        if (p.li + 2 === 4) { // heads: pick an active head more often
          const on = act.heads.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
          if (on.length && Math.random() < 0.8) target = nl.nodes[on[Math.floor(Math.random() * on.length)]];
        }
        NN.pulses.push({ li: p.li + 1, a: p.b, b: target, t: 0 });
      }
      NN.pulses.splice(k, 1);
      continue;
    }
    const x = p.a.x + (p.b.x - p.a.x) * p.t, y = p.a.y + (p.b.y - p.a.y) * p.t;
    const c = p.li >= 3 ? "#ff6a1a" : "#22d3ee";
    nx.fillStyle = c; nx.shadowColor = c; nx.shadowBlur = 8 * dpr;
    nx.beginPath(); nx.arc(x, y, 2.2 * dpr, 0, 6.283); nx.fill(); nx.shadowBlur = 0;
  }
  // nodes
  layers.forEach((L, li) => L.nodes.forEach((n, k) => {
    n.a = Math.max(0, n.a - dt * 1.6);
    if (li === 4) n.a = Math.max(n.a, act.heads[k] ? 0.55 : 0);
    const base = li === 4 ? headCol[k] : li === 5 ? "#ff6a1a" : "#22d3ee";
    nx.fillStyle = `rgba(20,24,30,1)`; nx.strokeStyle = base; nx.lineWidth = 1.4 * dpr;
    nx.beginPath(); nx.arc(n.x, n.y, (li === 5 ? 7 : 4.2) * dpr, 0, 6.283); nx.fill(); nx.stroke();
    if (n.a > 0.02) { nx.fillStyle = base; nx.globalAlpha = n.a; nx.shadowColor = base; nx.shadowBlur = 12 * dpr; nx.beginPath(); nx.arc(n.x, n.y, (li === 5 ? 7 : 4.2) * dpr, 0, 6.283); nx.fill(); nx.globalAlpha = 1; nx.shadowBlur = 0; }
  }));
  nx.fillStyle = "#5d6876"; nx.font = `600 ${8.5 * dpr}px JetBrains Mono`; nx.textAlign = "center";
  layers.forEach((L) => L.lab && nx.fillText(L.lab, L.nodes[0].x, h - 3 * dpr));
  const out = layers[5].nodes[0];
  nx.fillStyle = "#fff"; nx.font = `700 ${10 * dpr}px JetBrains Mono`; nx.fillText(act.speed.toFixed(1), out.x, out.y - 12 * dpr);
}

/* ---------------- helpers ---------------- */
const tmpV = new THREE.Vector3();
function place(group, x, z, heading, y) { group.position.set(x, y || 0, z); group.rotation.y = -heading; }
function project(v, cam, w, h) { tmpV.copy(v).project(cam); return { x: ((tmpV.x + 1) / 2) * w, y: ((1 - tmpV.y) / 2) * h, z: tmpV.z }; }
const fmtT = (t) => String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(Math.floor(t % 60)).padStart(2, "0");

/* ---------------- side panels ---------------- */
let renderedEvents = -1;
const evCol = { slow: "#fbbf24", stop: "#ff2d55", go: "#22c55e", brake: "#ff2d55", context: "#22c55e", shared: "#22d3ee", pallet: "#a78bfa", drop: "#a78bfa", spawn: "#38bdf8" };
function drawPanels() {
  const s = sim.summary(), a = s.argus, g = s.agv;
  $("shiftT").textContent = fmtT(s.t);
  const rows = [
    ["Pallets moved", a.pallets, g.pallets, a.pallets >= g.pallets && a.pallets > 0],
    ["Needless stops", a.needless, g.needless, a.needless < g.needless],
    ["Hard brakes", a.hardBrakes, g.hardBrakes, a.hardBrakes < g.hardBrakes],
    ["People kept waiting", a.peopleWait.toFixed(0) + " s", g.peopleWait.toFixed(0) + " s", a.peopleWait < g.peopleWait],
    ["Average speed", a.avgSpeed.toFixed(2), g.avgSpeed.toFixed(2), a.avgSpeed > g.avgSpeed],
    ["Hidden people tracked", a.shared, "—", a.shared > 0],
    ["Barriers understood", a.contextIgnored, "—", a.contextIgnored > 0],
    ["Gave way at crossings", a.yields, g.yields, false],
    ["Closest pass (moving)", a.closest > 50 ? "—" : a.closest.toFixed(2) + " m", g.closest > 50 ? "—" : g.closest.toFixed(2) + " m", a.closest > g.closest && a.closest < 50]
  ];
  $("cmp").tBodies[0].innerHTML = rows.map((r) => `<tr class="${r[3] ? "win" : ""}"><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("");
  const ev = sim.world.events.filter((e) => e.mode === S.mode);
  if (ev.length !== renderedEvents) {
    renderedEvents = ev.length;
    $("events").innerHTML = ev.length === 0 ? `<li><em>—</em><i style="--c:#5d6876"></i><span style="color:#93a0b0">Nothing to report yet. Every slow-down, stop and decision appears here with its reason.</span></li>` : ev.slice(-9).reverse().map((e) => `<li><em>${fmtT(e.t)}</em><i style="--c:${evCol[e.type] || "#93a0b0"}"></i><span>${esc(e.text)}</span></li>`).join("");
  }
}

/* ---------------- main loop ---------------- */
let last = performance.now(), acc = 0, panelT = 0, fpsT = 0, frames = 0, introT = 0;
const camPos = new THREE.Vector3(70, 55, 70), camLook = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!S.paused) { acc += rdt * S.speed; let n = 0; while (acc >= 1 / 30 && n < 40) { sim.step(1 / 30); acc -= 1 / 30; n++; } }
  const ego = sim.egos[S.mode], other = sim.egos[S.mode === "argus" ? "agv" : "argus"];
  const w = sim.world;

  // vehicles
  place(egoM.group, ego.x, ego.z, ego.heading);
  egoM.car.position.y = ego.fork * 1.2 + (ego.loaded ? 0.15 : 0);
  egoM.load.visible = ego.loaded;
  const stateCol = ego.v < 0.05 && !(ego.dwellLeft > 0) ? 0xff2d55 : ego.cause ? 0xfbbf24 : 0x22c55e;
  egoM.lightM.color.setHex(stateCol);
  egoM.ring.rotation.z += rdt * 3;
  ghostM.group.visible = S.ghost;
  ghostM.lightM.color.setHex(0xffffff);
  place(ghostM.group, other.x, other.z, other.heading);
  place(buddyM.group, w.buddy.x, w.buddy.z, w.buddy.heading);
  buddyM.ring.rotation.z += rdt * 3;
  place(forkM.group, w.forklift.x, w.forklift.z, w.forklift.heading);

  // people
  const alive = new Set();
  w.people.forEach((p, i) => {
    let m = people.get(p.id);
    if (!m) { m = personModel(p, people.size); people.set(p.id, m); }
    alive.add(p.id);
    m.group.position.set(p.x, 0, p.z);
    m.group.rotation.y = Math.PI / 2 - p.heading;
    m.animate(p.phase, p.cur > 0.05);
  });
  for (const [id, m] of people) if (!alive.has(id)) { scene.remove(m.group); people.delete(id); }

  // safety fields
  const hx = Math.cos(ego.heading), hz = Math.sin(ego.heading);
  const front = 1.5;
  if (S.mode === "argus") {
    const stop = D.perception.protective + (ego.v * ego.v) / (2 * D.ego.decel) + 0.6;
    const warn = stop + ego.v * D.perception.predictHorizon * 0.6 + 1;
    setField(protM, ego, front, stop, 1.4, hx, hz);
    setField(warnM, ego, front, warn, 2.6, hx, hz);
    rangeRing.visible = scanWedge.visible = true;
  } else {
    const f = ego.fields || { Lp: 1.5, Lw: 3, w: 1.5, ww: 2.4 };
    setField(protM, ego, front - 0.2, f.Lp, f.w, hx, hz);
    setField(warnM, ego, front - 0.2, f.Lw, f.ww, hx, hz);
    rangeRing.visible = scanWedge.visible = false;
  }
  rangeRing.position.set(ego.x, 0.03, ego.z);
  scanWedge.position.set(ego.x, 0.035, ego.z);
  scanWedge.rotation.z = (now / 1000) * 1.8;
  // planned path
  const pos = pathGeo.attributes.position.array;
  const L = Math.max(4, ego.v * D.perception.predictHorizon + 3);
  for (let k = 0; k < 40; k++) { const p = ego.ahead((k / 39) * L); pos[k * 3] = p.x; pos[k * 3 + 1] = 0.06; pos[k * 3 + 2] = p.z; }
  pathGeo.attributes.position.needsUpdate = true; pathLine.computeLineDistances();
  pathLine.material.color.setHex(S.mode === "argus" ? 0x22d3ee : 0xcbd5e1);

  // detections
  const ww = innerWidth, wh = innerHeight, seen = new Set();
  const dets = ego.det || [];
  let objects = 0, conflict = false, heads = [false, false, false, false, false], persons = 0;
  for (const k of dets) {
    const e = k.e;
    if (S.mode === "agv" && !k.direct) continue;
    const o = detObj(e.id); seen.add(e.id); objects++;
    const isP = e.kind === "person";
    if (isP) persons++;
    const c = k.ignored || k.behind ? COL.ignored : COL[e.kind];
    o.m.color.set(c);
    const hgt = isP ? 1.95 : e.kind === "forklift" ? 2.5 : 2.3, wd = isP ? 0.7 : 2.6, dp = isP ? 0.7 : 1.4;
    o.box.visible = true;
    o.box.position.set(e.x, hgt / 2, e.z); o.box.scale.set(wd, hgt, dp); o.box.rotation.y = -e.heading;
    // predicted trail (Argus only)
    const showPred = S.mode === "argus" && isP && k.pred && !k.behind;
    o.trail.visible = o.dots.visible = !!showPred;
    if (showPred) {
      const tp = o.trail.geometry.attributes.position.array;
      for (let j = 0; j < 6; j++) { const q = k.pred[Math.min(j, k.pred.length - 1)]; tp[j * 3] = q.x; tp[j * 3 + 1] = 0.08; tp[j * 3 + 2] = q.z; }
      o.trail.geometry.attributes.position.needsUpdate = true; o.trail.computeLineDistances();
      o.trail.material.color.set(k.conflict ? "#ff2d55" : "#fbbf24");
      const m4 = new THREE.Object3D();
      for (let j = 0; j < 5; j++) { const q = k.pred[Math.min(j + 1, k.pred.length - 1)]; m4.position.set(q.x, 0.07, q.z); m4.rotation.x = -Math.PI / 2; m4.scale.setScalar(1 - j * 0.15); m4.updateMatrix(); o.dots.setMatrixAt(j, m4.matrix); }
      o.dots.instanceMatrix.needsUpdate = true;
      o.dots.material.color.set(k.conflict ? "#ff2d55" : "#fbbf24");
      heads[2] = true;
    }
    o.x.visible = !!(showPred && k.conflict);
    if (o.x.visible) { conflict = true; const q = k.pred[Math.min(Math.round((k.tConflict / D.perception.predictHorizon) * 4), k.pred.length - 1)]; o.x.position.set(q.x, 0.09, q.z); o.x.scale.setScalar(1 + 0.15 * Math.sin(now / 120)); }
    // fleet link
    o.link.visible = S.mode === "argus" && k.shared;
    if (o.link.visible) {
      const lp = o.link.geometry.attributes.position.array;
      lp[0] = w.buddy.x; lp[1] = 1.9; lp[2] = w.buddy.z; lp[3] = e.x; lp[4] = 1.2; lp[5] = e.z;
      o.link.geometry.attributes.position.needsUpdate = true; o.link.computeLineDistances();
    }
    // label
    const p2 = project(tmpV.set(e.x, hgt + 0.25, e.z), camera, ww, wh);
    const vis = S.cam !== "vision" && p2.z < 1 && p2.x > -50 && p2.x < ww + 50 && p2.y > 40 && p2.y < wh + 20;
    o.tag.style.display = vis ? "" : "none";
    if (vis) {
      const name = isP ? `PERSON ${Math.round(k.conf * 100)}%` : e.kind === "forklift" ? `FORKLIFT ${Math.round(k.conf * 100)}%` : `${e.id} ${Math.round(k.conf * 100)}%`;
      let sub = `${k.d.toFixed(1)} m`;
      if (k.behind) sub = S.mode === "argus" ? "behind barrier · ignored" : `${k.d.toFixed(1)} m`;
      else if (k.shared) sub = `hidden · seen by ${w.buddy.id}`;
      else if (S.mode === "argus" && k.conflict) sub = `crossing in ${k.tConflict.toFixed(1)} s`;
      else if (S.mode === "argus" && isP && e.cur > 0.05) sub = `${k.d.toFixed(1)} m · walking clear`;
      o.tag.innerHTML = `${esc(name)}<small>${esc(sub)}</small>`;
      o.tag.style.setProperty("--c", c);
      o.tag.classList.toggle("dim", !!(k.behind || k.shared));
      o.tag.style.transform = `translate(${p2.x}px, ${p2.y}px)`;
    }
    if (k.behind) heads[3] = true;
  }
  for (const [id, o] of pool) if (!seen.has(id)) { o.box.visible = o.trail.visible = o.dots.visible = o.link.visible = o.x.visible = false; o.tag.style.display = "none"; }
  heads[0] = objects > 0; heads[1] = persons > 0; heads[4] = ego.dwellLeft > 0 && ego.task === "pick";
  if (S.mode === "agv") heads = [objects > 0, false, false, false, false];

  // camera
  if (S.cam === "chase" || S.intro) {
    const want = new THREE.Vector3(ego.x - hx * 9, 5.2, ego.z - hz * 9);
    const look = new THREE.Vector3(ego.x + hx * 5, 0.8, ego.z + hz * 5);
    if (S.intro) {
      introT += rdt / 3.2;
      const k = Math.min(1, introT), e = 1 - (1 - k) ** 3;
      camPos.lerpVectors(new THREE.Vector3(48, 46, 52), want, e);
      camLook.lerpVectors(new THREE.Vector3(0, 0, 0), look, e);
      if (k >= 1) S.intro = 0;
    } else { camPos.lerp(want, 1 - Math.exp(-rdt * 3)); camLook.lerp(look, 1 - Math.exp(-rdt * 4)); }
    camera.position.copy(camPos); camera.lookAt(camLook);
  } else if (S.cam === "top") {
    camPos.lerp(new THREE.Vector3(0, 68, 16), 1 - Math.exp(-rdt * 2.5));
    camLook.lerp(new THREE.Vector3(0, 0, -1), 1 - Math.exp(-rdt * 2.5));
    camera.position.copy(camPos); camera.lookAt(camLook);
  } else if (S.cam === "orbit") { controls.update(); }

  // render main
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, ww, wh);
  if (S.cam !== "vision") renderer.render(scene, camera);

  // vision camera
  visionCam.position.set(ego.x - hx * 0.7, 2.25, ego.z - hz * 0.7);
  visionCam.lookAt(ego.x + hx * 9, 0.8, ego.z + hz * 9);
  egoM.domeG.visible = false; fields.visible = false; rangeRing.visible = false; scanWedge.visible = false; pathLine.visible = false;
  const r = pipEl.getBoundingClientRect();
  const vx = r.left, vy = wh - r.bottom, vw = r.width, vh = r.height;
  if (S.cam === "vision") { renderer.setViewport(0, 0, ww, wh); visionCam.aspect = ww / wh; visionCam.updateProjectionMatrix(); renderer.render(scene, visionCam); }
  else {
    renderer.setScissorTest(true); renderer.setScissor(vx, vy, vw, vh); renderer.setViewport(vx, vy, vw, vh);
    if (Math.abs(visionCam.aspect - vw / vh) > 0.01) { visionCam.aspect = vw / vh; visionCam.updateProjectionMatrix(); }
    renderer.render(scene, visionCam);
    renderer.setScissorTest(false);
  }
  egoM.domeG.visible = true; fields.visible = true; pathLine.visible = true;
  rangeRing.visible = scanWedge.visible = S.mode === "argus";
  drawVision(dets, vw, vh, now);

  // bottom strip
  $("spd").textContent = ego.v.toFixed(1);
  $("gauge").style.width = (ego.v / D.ego.vmax) * 100 + "%";
  $("gauge").style.background = "#" + stateCol.toString(16).padStart(6, "0");
  $("state").textContent = ego.dwellLeft > 0 ? (ego.task === "pick" ? (S.mode === "argus" ? `Picking at Rack B-14 · pallet ${ego.palletOffset ? Math.abs(ego.palletOffset.off) + " cm off, path adjusted" : "found"}` : "Picking at Rack B-14 (fixed position)") : "Placing pallet at Dock 2") : ego.reason;
  $("sub").textContent = `${S.mode === "argus" ? "Argus perception" : "Laser safety fields"} · ${objects} object${objects === 1 ? "" : "s"} · target ${ego.target ? ego.target.toFixed(1) : "0.0"} m/s`;
  const chip = ego.dwellLeft > 0 ? ["WORKING", "#a78bfa"] : ego.v < 0.05 ? ["STOPPED", "#ff2d55"] : ego.cause ? ["ADAPTING", "#fbbf24"] : ["MOVING", "#22c55e"];
  $("chip").textContent = chip[0]; $("chip").style.setProperty("--c", chip[1]);

  // panels
  drawNN(rdt, { objects, conflict, heads, speed: ego.v });
  document.querySelectorAll("#heads span").forEach((s2, i) => s2.classList.toggle("on", heads[i]));
  panelT += rdt; if (panelT > 0.25) { panelT = 0; drawPanels(); }
  frames++; fpsT += rdt; if (fpsT > 1) { $("fps").textContent = Math.round(frames / fpsT) + " fps · " + (S.mode === "argus" ? "5 heads" : "laser"); frames = 0; fpsT = 0; }
}

function setField(mesh, ego, front, len, width, hx, hz) {
  const cx = ego.x + hx * (front + len / 2), cz = ego.z + hz * (front + len / 2);
  mesh.position.set(cx, 0.04, cz);
  mesh.scale.set(len, width, 1);
  mesh.rotation.z = -ego.heading;
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = len > 0.05;
}

/* ---------------- vision overlay: boxes and skeletons ---------------- */
function drawVision(dets, vw, vh, now) {
  const dpr = devicePixelRatio, W2 = pipC.width, H2 = pipC.height;
  const full = S.cam === "vision";
  const cw = full ? innerWidth : vw, chh = full ? innerHeight : vh;
  if (full && (pipC.width !== innerWidth * dpr)) { pipC.width = innerWidth * dpr; pipC.height = innerHeight * dpr; }
  pctx.setTransform(1, 0, 0, 1, 0, 0);
  pctx.clearRect(0, 0, pipC.width, pipC.height);
  pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // scan lines + tint
  pctx.fillStyle = "rgba(6,30,40,.18)"; pctx.fillRect(0, 0, cw, chh);
  pctx.strokeStyle = "rgba(34,211,238,.07)";
  for (let y = (now / 40) % 6; y < chh; y += 6) { pctx.beginPath(); pctx.moveTo(0, y); pctx.lineTo(cw, y); pctx.stroke(); }
  let count = 0;
  for (const k of dets) {
    if (S.mode === "agv") continue;           // the AGV has no camera
    if (!k.direct) continue;
    const e = k.e, isP = e.kind === "person";
    const hgt = isP ? 1.9 : 2.4, half = isP ? 0.35 : 1.3;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, behindCam = false;
    for (const sx of [-half, half]) for (const sz of [-half, half]) for (const sy of [0, hgt]) {
      const p = project(tmpV.set(e.x + sx, sy, e.z + sz), visionCam, cw, chh);
      if (p.z > 1) behindCam = true;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    if (behindCam || x1 < 0 || x0 > cw || y1 < 0 || y0 > chh) continue;
    count++;
    const c = k.behind ? COL.ignored : COL[e.kind];
    // corner brackets
    pctx.strokeStyle = c; pctx.lineWidth = 1.6;
    const L = Math.min(14, (x1 - x0) / 3);
    pctx.beginPath();
    pctx.moveTo(x0, y0 + L); pctx.lineTo(x0, y0); pctx.lineTo(x0 + L, y0);
    pctx.moveTo(x1 - L, y0); pctx.lineTo(x1, y0); pctx.lineTo(x1, y0 + L);
    pctx.moveTo(x1, y1 - L); pctx.lineTo(x1, y1); pctx.lineTo(x1 - L, y1);
    pctx.moveTo(x0 + L, y1); pctx.lineTo(x0, y1); pctx.lineTo(x0, y1 - L);
    pctx.stroke();
    pctx.fillStyle = c + "22"; pctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // skeleton (pose head)
    if (isP) {
      const m = people.get(e.id);
      if (m) {
        const pts = {};
        for (const key in m.K) { m.K[key].getWorldPosition(tmpV); const p = project(tmpV, visionCam, cw, chh); pts[key] = p; }
        pctx.strokeStyle = "#22d3ee"; pctx.lineWidth = 1.5; pctx.shadowColor = "#22d3ee"; pctx.shadowBlur = 6;
        pctx.beginPath();
        for (const [a, b] of m.bones) { pctx.moveTo(pts[a].x, pts[a].y); pctx.lineTo(pts[b].x, pts[b].y); }
        pctx.stroke(); pctx.shadowBlur = 0;
        pctx.fillStyle = "#fff";
        for (const key in pts) { pctx.beginPath(); pctx.arc(pts[key].x, pts[key].y, 1.8, 0, 6.283); pctx.fill(); }
      }
    }
    // label
    const txt = `${isP ? "PERSON" : e.kind === "forklift" ? "FORKLIFT" : "AIV"} ${Math.round(k.conf * 100)}%`;
    const sub = k.behind ? "BEHIND BARRIER" : `${k.d.toFixed(1)} m${k.conflict ? " · CONFLICT " + k.tConflict.toFixed(1) + "s" : ""}`;
    pctx.font = "600 10px JetBrains Mono";
    const tw = Math.max(pctx.measureText(txt).width, pctx.measureText(sub).width) + 10;
    const ly = Math.max(0, y0 - 28);
    pctx.fillStyle = "rgba(8,10,14,.85)"; pctx.fillRect(x0, ly, tw, 26);
    pctx.fillStyle = c; pctx.fillRect(x0, ly, 2, 26);
    pctx.fillStyle = "#fff"; pctx.fillText(txt, x0 + 6, ly + 11);
    pctx.fillStyle = k.conflict ? "#ff2d55" : "#9fb3c8"; pctx.fillText(sub, x0 + 6, ly + 22);
  }
  // HUD
  pctx.fillStyle = "rgba(34,211,238,.9)"; pctx.font = "600 10px JetBrains Mono";
  const ego = sim.egos[S.mode];
  if (S.mode === "agv") {
    pctx.fillStyle = "rgba(8,10,14,.75)"; pctx.fillRect(0, 0, cw, chh);
    pctx.fillStyle = "#cbd5e1"; pctx.textAlign = "center"; pctx.font = "600 12px Inter";
    pctx.fillText("Classic AGV: no camera, laser fields only", cw / 2, chh / 2);
    pctx.textAlign = "left";
  } else {
    pctx.fillText(`${count} TRACKED · ${ego.v.toFixed(1)} M/S · ${Math.round(28 + Math.sin(now / 900) * 2)} FPS`, 10, chh - 10);
    // crosshair
    pctx.strokeStyle = "rgba(34,211,238,.35)"; pctx.beginPath(); pctx.moveTo(cw / 2 - 8, chh / 2); pctx.lineTo(cw / 2 + 8, chh / 2); pctx.moveTo(cw / 2, chh / 2 - 8); pctx.lineTo(cw / 2, chh / 2 + 8); pctx.stroke();
  }
}

resize();
{
  const h = location.hash.slice(1).split(",");
  if (h.includes("agv")) document.querySelector('.mode [data-mode="agv"]').click();
  for (const c of ["orbit", "top", "vision"]) if (h.includes(c)) document.querySelector(`#cams [data-cam="${c}"]`).click();
}
requestAnimationFrame(frame);
// keyboard
addEventListener("keydown", (e) => {
  if (e.key === " ") { e.preventDefault(); $("pause").click(); }
  if (e.key === "p" || e.key === "P") $("spawn").click();
});
