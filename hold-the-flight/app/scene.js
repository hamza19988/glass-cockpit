/*
  Hold the Flight — the 3D airport (Three.js).
  createAirport(THREE, OrbitControls, host, overlay, opts) builds one airport scene inside `host`
  and draws its HTML labels inside `overlay`.
    opts.mode = "ops"        → walking passengers, flight tags, satellite badges, camera modes
    opts.mode = "analytics"  → transfer arcs between satellites and delay columns
*/
export const SAT_ANGLE = { A: 60, B: 120, C: 180, D: 240, E: 300, F: 0 };   // degrees, 90 = towards the viewer
export const STATUS_COLOR = { boarding: "#0b7a75", deboarding: "#37a0d6", turnaround: "#b8c2c4", hold: "#ff6b4a", arriving: "#37a0d6" };

const R = 30;                 // satellite ring radius
const T_OUT = 11, T_IN = 6.5, T_H = 3.6;  // terminal ring
const HUB = 3.4;              // satellite hub radius
const STAND = 9.6;            // stand distance from hub centre
const TAXI = 52;              // taxiway ring radius
const OFFS = [-64, -32, 0, 32, 64];

export function createAirport(THREE, OrbitControls, host, overlay, opts) {
  const D = opts.data, M = opts.model;
  const ops = opts.mode !== "analytics";
  const rad = (d) => (d * Math.PI) / 180;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- renderer, camera, light ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const BG = 0xf1f4f5;
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 150, 330);

  const camera = new THREE.PerspectiveCamera(34, 1, 1, 900);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = rad(82);
  controls.minDistance = 18;
  controls.maxDistance = 260;
  controls.screenSpacePanning = false;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9e0e2, 1.25));
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(-60, 110, 70);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 10, far: 320 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  scene.add(sun);

  /* ---------- materials ---------- */
  const mat = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0, ...(o || {}) });
  const M_WHITE = mat(0xfbfbfa, { roughness: 0.55 });
  const M_SHADE = mat(0xe4e8e9);
  const M_GLASS = mat(0x5f7478, { roughness: 0.25, metalness: 0.35 });
  const M_GROUND = mat(0xe7ebec, { roughness: 1 });
  const M_APRON = mat(0xf6f7f7, { roughness: 1 });
  const M_TAXI = mat(0xd6dcde, { roughness: 1 });
  const M_RUNWAY = mat(0xc9d0d3, { roughness: 1 });
  const flat = (c, o) => new THREE.MeshBasicMaterial({ color: c, ...(o || {}) });

  function textTex(text, opt) {
    opt = Object.assign({ w: 256, h: 128, font: "700 72px Manrope, Inter, sans-serif", color: "#3c4b4e", bg: null, italic: false }, opt);
    const c = document.createElement("canvas");
    c.width = opt.w; c.height = opt.h;
    const x = c.getContext("2d");
    if (opt.bg) { x.fillStyle = opt.bg; x.fillRect(0, 0, opt.w, opt.h); }
    x.fillStyle = opt.color; x.font = (opt.italic ? "italic " : "") + opt.font;
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(text, opt.w / 2, opt.h / 2 + 4);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
  function groundText(text, x, z, size, rot, opt) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size * 2, size), new THREE.MeshBasicMaterial({ map: textTex(text, opt), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rot || 0;
    m.position.set(x, 0.06, z);
    scene.add(m);
    return m;
  }

  /* ---------- ground: apron, taxiway, runways, roads, garages ---------- */
  const ground = new THREE.Mesh(new THREE.CircleGeometry(330, 72), M_GROUND);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const apron = new THREE.Mesh(new THREE.CircleGeometry(TAXI - 2.5, 96), M_APRON);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = 0.02;
  apron.receiveShadow = true;
  scene.add(apron);

  const taxi = new THREE.Mesh(new THREE.RingGeometry(TAXI - 2.5, TAXI + 3.5, 128), M_TAXI);
  taxi.rotation.x = -Math.PI / 2;
  taxi.position.y = 0.03;
  taxi.receiveShadow = true;
  scene.add(taxi);

  // dashed yellow centre line on the taxiway ring
  {
    const pts = [];
    for (let i = 0; i <= 256; i++) { const a = (i / 256) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * (TAXI + 0.5), 0.07, Math.sin(a) * (TAXI + 0.5))); }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xe8b23a, dashSize: 2.2, gapSize: 1.6 }));
    line.computeLineDistances();
    scene.add(line);
  }
  // service road ring inside the apron
  {
    const road = new THREE.Mesh(new THREE.RingGeometry(T_OUT + 2.5, T_OUT + 4.2, 96), mat(0xeceff0, { roughness: 1 }));
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.04;
    road.receiveShadow = true;
    scene.add(road);
  }
  // runways on both sides, with centre dashes and threshold bars
  [-1, 1].forEach((side) => {
    const x0 = side * 92;
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(10, 230), M_RUNWAY);
    rw.rotation.x = -Math.PI / 2;
    rw.position.set(x0, 0.03, 0);
    rw.receiveShadow = true;
    scene.add(rw);
    const dashM = flat(0xffffff);
    for (let z = -100; z <= 100; z += 9) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 4.5), dashM);
      d.rotation.x = -Math.PI / 2;
      d.position.set(x0, 0.05, z);
      scene.add(d);
    }
    [-112, 112].forEach((z) => {
      for (let k = -3; k <= 3; k++) {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 5), dashM);
        b.rotation.x = -Math.PI / 2;
        b.position.set(x0 + k * 1.2, 0.05, z - Math.sign(z) * 3);
        scene.add(b);
      }
    });
    groundText(side < 0 ? "09L" : "27R", x0, side < 0 ? 100 : -100, 5, side < 0 ? 0 : Math.PI, { color: "#ffffff", font: "700 80px Manrope" });
    // connector taxiways from ring to runway
    [-24, 24].forEach((z) => {
      const len = Math.abs(x0) - TAXI - 6;
      const c = new THREE.Mesh(new THREE.PlaneGeometry(len + 4, 5), M_TAXI);
      c.rotation.x = -Math.PI / 2;
      c.position.set(side * (TAXI + 1 + len / 2), 0.025, z);
      c.receiveShadow = true;
      scene.add(c);
    });
  });
  // landside: road and two parking garages behind the terminal (top of the view)
  {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(7, 120), mat(0xdfe4e6, { roughness: 1 }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.035, -T_OUT - 60);
    road.receiveShadow = true;
    scene.add(road);
    const c = document.createElement("canvas");
    c.width = 256; c.height = 128;
    const x = c.getContext("2d");
    x.fillStyle = "#f7f8f8"; x.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 4; i++) { x.fillStyle = "#6f7f82"; x.fillRect(0, 14 + i * 28, 256, 9); }
    for (let i = 0; i < 256; i += 12) { x.fillStyle = "#f7f8f8"; x.fillRect(i, 0, 3, 128); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const side = mat(0xffffff, { map: tex, roughness: 0.8 });
    const garage = new THREE.BoxGeometry(18, 7, 12);
    [-13, 13].forEach((gx) => {
      const g = new THREE.Mesh(garage, [side, side, M_WHITE, M_WHITE, side, side]);
      g.position.set(gx, 3.5, -T_OUT - 54);
      g.castShadow = g.receiveShadow = true;
      scene.add(g);
      groundText(gx < 0 ? "P1" : "P2", gx, -T_OUT - 54 + 8.5, 2.2, 0, { color: "#6c7a7d" });
    });
  }

  /* ---------- terminal ring ---------- */
  function ring(rOut, rIn, h, m) {
    const s = new THREE.Shape();
    s.absarc(0, 0, rOut, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, rIn, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 72 });
    g.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
  for (let f = 0; f < 3; f++) {
    const slab = ring(T_OUT - f * 0.05, T_IN, 0.85, M_WHITE);
    slab.position.y = f * 1.2;
    scene.add(slab);
    const band = ring(T_OUT - 0.25 - f * 0.05, T_IN + 0.25, 0.34, M_GLASS);
    band.position.y = f * 1.2 + 0.855;
    scene.add(band);
  }
  const roofRing = ring(T_OUT - 0.15, T_IN, 0.25, M_WHITE);
  roofRing.position.y = T_H;
  scene.add(roofRing);
  // atrium floor and cross beams
  const atrium = new THREE.Mesh(new THREE.CircleGeometry(T_IN, 48), mat(0xdfe5e6));
  atrium.rotation.x = -Math.PI / 2;
  atrium.position.y = 0.05;
  scene.add(atrium);
  [0, 45, 90, 135].forEach((a) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(T_IN * 2, 0.35, 0.35), M_WHITE);
    b.position.y = T_H + 0.1;
    b.rotation.y = rad(a);
    b.castShadow = true;
    scene.add(b);
  });
  const name = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), new THREE.MeshBasicMaterial({ map: textTex("AL RIMAL", { w: 512, h: 90, font: "600 58px Manrope", color: "#5b6b6e" }), transparent: true }));
  name.rotation.x = -Math.PI / 2;
  name.position.set(0, T_H + 0.27, (T_OUT + T_IN) / 2);
  scene.add(name);

  /* ---------- satellites, piers, stands ---------- */
  const sats = {};
  const satMeshes = [];
  D.satellites.forEach((s) => {
    const a = rad(SAT_ANGLE[s.id]);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const pos = dir.clone().multiplyScalar(R);
    const pierLen = R - T_OUT - HUB + 0.6;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(pierLen, 1.5, 2.2), M_WHITE);
    pier.position.copy(dir.clone().multiplyScalar(T_OUT - 0.3 + pierLen / 2)).setY(0.75);
    pier.rotation.y = -a;
    pier.castShadow = pier.receiveShadow = true;
    scene.add(pier);
    const sky = new THREE.Mesh(new THREE.BoxGeometry(pierLen, 0.08, 0.7), M_GLASS);
    sky.position.copy(pier.position).setY(1.54);
    sky.rotation.y = -a;
    scene.add(sky);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(HUB, HUB + 0.2, 2.1, 48), M_WHITE);
    hub.position.copy(pos).setY(1.05);
    hub.castShadow = hub.receiveShadow = true;
    hub.userData.sat = s.id;
    scene.add(hub);
    satMeshes.push(hub);
    const hubGlass = new THREE.Mesh(new THREE.CylinderGeometry(HUB + 0.05, HUB + 0.05, 0.4, 48), M_GLASS);
    hubGlass.position.copy(pos).setY(1.5);
    scene.add(hubGlass);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(HUB - 0.6, HUB - 0.3, 0.5, 40), M_SHADE);
    cap.position.copy(pos).setY(2.35);
    cap.castShadow = true;
    scene.add(cap);
    const num = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: textTex(s.id, { w: 128, h: 128, font: "800 96px Manrope", color: "#2f3d40" }), transparent: true }));
    num.rotation.x = -Math.PI / 2;
    num.position.copy(pos).setY(2.62);
    scene.add(num);

    const stands = OFFS.map((o, k) => {
      const sd = new THREE.Vector3(Math.cos(a + rad(o)), 0, Math.sin(a + rad(o)));
      const p = pos.clone().add(sd.clone().multiplyScalar(STAND));
      // stand marking: lead-in line and stop bar
      const lead = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 9), flat(0xe8b23a));
      lead.rotation.x = -Math.PI / 2;
      lead.rotation.z = -(a + rad(o)) + Math.PI / 2;
      lead.position.copy(p.clone().add(sd.clone().multiplyScalar(1.5))).setY(0.06);
      scene.add(lead);
      const st = s.stands[k];
      const no = st ? st.no : Number(String(s.id.charCodeAt(0) - 64) + (k + 1));
      groundText(String(st ? st.no : no), ...p.clone().add(sd.clone().multiplyScalar(5.6)).toArray().filter((_, i) => i !== 1), 1.4, 0, { color: "#8a979a", font: "600 70px Manrope" });
      return { pos: p, dir: sd, angle: a + rad(o) };
    });
    // taxiway numbers on the ring, like painted markings
    groundText(String(10 + SAT_ANGLE[s.id] / 6 | 0), Math.cos(a + rad(30)) * (TAXI + 0.5), Math.sin(a + rad(30)) * (TAXI + 0.5), 3, -(a + rad(30)) + Math.PI / 2, { color: "#2f3d40", font: "italic 800 84px Manrope" });
    sats[s.id] = { id: s.id, a, dir, pos, stands, data: s };
  });

  /* ---------- aircraft ---------- */
  const geo = {};
  {
    const prof = [[0, -3.7], [0.16, -3.55], [0.3, -3.1], [0.42, -2.4], [0.47, -1.6], [0.47, 2.3], [0.44, 2.85], [0.35, 3.25], [0.18, 3.55], [0, 3.66]].map(([r, y]) => new THREE.Vector2(r, y));
    geo.fus = new THREE.LatheGeometry(prof, 20).rotateX(Math.PI / 2);
    const wing = new THREE.Shape([[-3.7, -0.6], [-0.35, 1.0], [0.35, 1.0], [3.7, -0.6], [3.7, -1.05], [0.35, -0.85], [-0.35, -0.85], [-3.7, -1.05]].map(([x, y]) => new THREE.Vector2(x, y)));
    geo.wing = new THREE.ExtrudeGeometry(wing, { depth: 0.09, bevelEnabled: false }).rotateX(Math.PI / 2);
    const stab = new THREE.Shape([[-1.5, -0.35], [-0.2, 0.35], [0.2, 0.35], [1.5, -0.35], [1.5, -0.6], [-1.5, -0.6]].map(([x, y]) => new THREE.Vector2(x, y)));
    geo.stab = new THREE.ExtrudeGeometry(stab, { depth: 0.06, bevelEnabled: false }).rotateX(Math.PI / 2);
    const fin = new THREE.Shape([[-2.3, 0.3], [-3.05, 2.05], [-3.6, 2.05], [-3.6, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)));
    geo.fin = new THREE.ExtrudeGeometry(fin, { depth: 0.1, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.05, 0, 0);
    geo.eng = new THREE.CylinderGeometry(0.27, 0.23, 1.05, 18).rotateX(Math.PI / 2);
    geo.intake = new THREE.CircleGeometry(0.22, 18);
    geo.mark = new THREE.CircleGeometry(0.3, 20);
    geo.windows = new THREE.BoxGeometry(0.02, 0.07, 4.6);
    geo.winglet = new THREE.BoxGeometry(0.06, 0.5, 0.35);
  }
  const M_BODY = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.05 });
  const M_WIN = flat(0x2e3a3d);
  const M_INTAKE = flat(0x30393b);
  const liveries = {};
  Object.entries(D.airlines).forEach(([k, v]) => {
    liveries[k] = { tail: mat(v.tail, { roughness: 0.4 }), mark: flat(v.mark), eng: mat(v.engine, { roughness: 0.4 }) };
  });
  function plane(airline) {
    const L = liveries[airline] || liveries.ZF;
    const g = new THREE.Group();
    const add = (m) => { m.castShadow = true; g.add(m); return m; };
    add(new THREE.Mesh(geo.fus, M_BODY));
    add(new THREE.Mesh(geo.wing, M_BODY)).position.set(0, -0.12, 0.25);
    add(new THREE.Mesh(geo.stab, M_BODY)).position.set(0, 0.2, -3.05);
    add(new THREE.Mesh(geo.fin, L.tail)).position.set(0, 0.15, 0);
    [-1, 1].forEach((sd) => {
      const e = add(new THREE.Mesh(geo.eng, L.eng));
      e.position.set(sd * 1.35, -0.42, 0.75);
      const i = new THREE.Mesh(geo.intake, M_INTAKE);
      i.position.set(sd * 1.35, -0.42, 1.28);
      g.add(i);
      const w = new THREE.Mesh(geo.windows, M_WIN);
      w.position.set(sd * 0.465, 0.14, 0.3);
      g.add(w);
      const wl = add(new THREE.Mesh(geo.winglet, L.tail));
      wl.position.set(sd * 3.68, 0.1, -0.85);
      const m = new THREE.Mesh(geo.mark, L.mark);
      m.position.set(sd * 0.11, 1.55, -3.05);
      m.rotation.y = (sd * Math.PI) / 2;
      g.add(m);
    });
    g.position.y = 1.0;
    return g;
  }

  // ground vehicles around busy aircraft (instanced for speed)
  const vehGeo = new THREE.BoxGeometry(0.8, 0.6, 1.5);
  const vehicles = new THREE.InstancedMesh(vehGeo, mat(0xffffff, { roughness: 0.5 }), 160);
  vehicles.castShadow = true;
  let vCount = 0;
  const vTmp = new THREE.Object3D();
  function vehicle(p, rotY) {
    if (vCount >= 160) return;
    vTmp.position.set(p.x, 0.35, p.z);
    vTmp.rotation.set(0, rotY, 0);
    vTmp.updateMatrix();
    vehicles.setMatrixAt(vCount++, vTmp.matrix);
  }

  const planes = {};   // by flight
  const jetBridgeM = mat(0xeef1f2);
  D.satellites.forEach((s) => {
    const S = sats[s.id];
    s.stands.forEach((st, k) => {
      if (!st) return;
      const sp = S.stands[k];
      const p = plane(st.flight.slice(0, 2));
      p.position.x = sp.pos.x;
      p.position.z = sp.pos.z;
      p.lookAt(S.pos.x, 1, S.pos.z);
      scene.add(p);
      planes[st.flight] = { obj: p, stand: sp, sat: S, status: st.status, flight: st.flight };
      // jet bridge from the hub to the forward door
      const from = S.pos.clone().add(sp.dir.clone().multiplyScalar(HUB));
      const to = sp.pos.clone().add(sp.dir.clone().multiplyScalar(-2.6)).add(new THREE.Vector3(-sp.dir.z, 0, sp.dir.x).multiplyScalar(0.9));
      const len = from.distanceTo(to);
      const jb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, len), jetBridgeM);
      jb.position.copy(from.clone().lerp(to, 0.5)).setY(1.15);
      jb.lookAt(to.x, 1.15, to.z);
      jb.castShadow = true;
      scene.add(jb);
      if (st.status !== "arriving") {
        const side = new THREE.Vector3(-sp.dir.z, 0, sp.dir.x);
        vehicle(sp.pos.clone().add(side.clone().multiplyScalar(-2.2)).add(sp.dir.clone().multiplyScalar(1.2)), -sp.angle);
        vehicle(sp.pos.clone().add(side.clone().multiplyScalar(-2.9)).add(sp.dir.clone().multiplyScalar(-0.6)), -sp.angle);
        if (st.status === "turnaround") vehicle(sp.pos.clone().add(side.clone().multiplyScalar(2.6)).add(sp.dir.clone().multiplyScalar(0.4)), -sp.angle + 0.4);
      }
    });
  });
  vehicles.count = vCount;
  vehicles.instanceMatrix.needsUpdate = true;
  scene.add(vehicles);

  // background traffic taxiing round the ring
  const taxiing = ops ? [plane("AU"), plane("TV")] : [];
  taxiing.forEach((p) => scene.add(p));

  /* ---------- operations layer: passengers and paths ---------- */
  const dec = D.decision;
  const STD = M.toMin(dec.std);
  const B = sats[dec.satellite];
  let pax = [], paths = [], people = null;
  const tmp = new THREE.Object3D();
  function routeFor(fromSat) {
    const S = sats[fromSat];
    const pts = [];
    const ringR = (T_OUT + T_IN) / 2;
    pts.push(S.pos.clone().setY(2.75));
    pts.push(S.dir.clone().multiplyScalar(R - HUB).setY(1.75));
    pts.push(S.dir.clone().multiplyScalar(T_OUT + 0.2).setY(1.75));
    pts.push(S.dir.clone().multiplyScalar(ringR).setY(T_H + 0.45));
    // walk round the ring roof the short way to B's pier
    let a0 = S.a, a1 = B.a;
    let da = a1 - a0;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const steps = Math.max(2, Math.round(Math.abs(da) / rad(8)));
    for (let i = 1; i <= steps; i++) { const ang = a0 + (da * i) / steps; pts.push(new THREE.Vector3(Math.cos(ang) * ringR, T_H + 0.45, Math.sin(ang) * ringR)); }
    pts.push(B.dir.clone().multiplyScalar(T_OUT + 0.2).setY(1.75));
    pts.push(B.dir.clone().multiplyScalar(R - HUB).setY(1.75));
    pts.push(B.pos.clone().setY(2.75));
    return pts;
  }
  if (ops) {
    pax = M.passengers(D);
    const routes = {};
    D.inbound.forEach((f) => (routes[f.satellite] = routeFor(f.satellite)));
    // glowing route lines
    Object.values(routes).forEach((pts) => {
      const path = new THREE.CurvePath();
      for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, pts.length * 6, 0.14, 6, false), flat(0x13a39a, { transparent: true, opacity: 0.85 }));
      scene.add(tube);
    });
    {
      const pts = [B.dir.clone().multiplyScalar(T_OUT + 0.2).setY(1.8), B.dir.clone().multiplyScalar(R - HUB).setY(1.8)];
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(pts[0], pts[1]), 8, 0.2, 8, false), flat(0xff6b4a));
      scene.add(tube);
    }
    paths = pax.map((p, i) => {
      const pts = routes[p.from];
      const lens = pts.slice(1).map((q, k) => q.distanceTo(pts[k]));
      const side = ((i * 37) % 7) / 7 - 0.5;
      return { pts, lens, total: lens.reduce((a, b) => a + b, 0), side };
    });
    people = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.42, 3, 8), new THREE.MeshStandardMaterial({ roughness: 0.6 }), pax.length);
    people.castShadow = true;
    scene.add(people);
    // hold ring around ZF 322
    const zf = planes[dec.flight];
    if (zf) {
      const ringM = new THREE.Mesh(new THREE.RingGeometry(4.4, 4.75, 64), flat(0xff6b4a, { transparent: true, opacity: 0.9 }));
      ringM.rotation.x = -Math.PI / 2;
      ringM.position.set(zf.stand.pos.x, 0.08, zf.stand.pos.z);
      scene.add(ringM);
      zf.ring = ringM;
    }
  }
  const C_INK = new THREE.Color(0x15302f), C_RISK = new THREE.Color(0xff6b4a), C_MISS = new THREE.Color(0xa2abad);
  function along(i, f) {
    const P = paths[i];
    let d = f * P.total;
    for (let k = 0; k < P.lens.length; k++) {
      if (d <= P.lens[k]) return P.pts[k].clone().lerp(P.pts[k + 1], d / P.lens[k]);
      d -= P.lens[k];
    }
    return P.pts[P.pts.length - 1].clone();
  }

  /* ---------- analytics layer: transfer arcs and delay columns ---------- */
  const analyticsLabels = [];
  if (!ops) {
    const A = opts.analytics;
    const ids = D.satellites.map((s) => s.id);
    let maxT = 0, busiest = null;
    const pairs = [];
    ids.forEach((a, i) => ids.forEach((b, j) => {
      if (j <= i) return;
      const t = A.transfers[i][j] + A.transfers[j][i];
      pairs.push({ a, b, t });
      if (t > maxT) { maxT = t; busiest = { a, b, t }; }
    }));
    pairs.forEach((p) => {
      const pa = sats[p.a].pos.clone().setY(3), pb = sats[p.b].pos.clone().setY(3);
      const mid = pa.clone().lerp(pb, 0.5);
      mid.y = 10 + pa.distanceTo(pb) * 0.38;
      const hot = p === pairs.find((q) => q.a === busiest.a && q.b === busiest.b);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(pa, mid, pb), 48, 0.08 + (p.t / maxT) * 0.38, 8, false),
        flat(hot ? 0xff6b4a : 0x1b8d86, { transparent: true, opacity: hot ? 0.95 : 0.55 })
      );
      scene.add(tube);
      if (hot) analyticsLabels.push({ pos: mid.clone(), html: `<b>${esc(p.a)} ↔ ${esc(p.b)}</b> · ${p.t.toLocaleString("en-US")} transfers, the busiest pair`, cls: "atag hot" });
    });
    const maxD = Math.max(...A.delayBySat.map((d) => d.total));
    A.delayBySat.forEach((d) => {
      const S = sats[d.sat];
      const hT = (d.total / maxD) * 14, hI = (d.inherited / maxD) * 14;
      const inh = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, hI, 24), mat(0xff8a6e, { roughness: 0.4 }));
      inh.position.copy(S.pos).setY(2.6 + hI / 2);
      inh.castShadow = true;
      scene.add(inh);
      const cr = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, hT - hI, 24), mat(0x0f6e6c, { roughness: 0.4 }));
      cr.position.copy(S.pos).setY(2.6 + hI + (hT - hI) / 2);
      cr.castShadow = true;
      scene.add(cr);
      analyticsLabels.push({ pos: S.pos.clone().setY(2.6 + hT + 1.2), html: `${(d.total / 1000).toFixed(1)}k min`, cls: "atag" });
    });
  }

  /* ---------- HTML overlays ---------- */
  const v3 = new THREE.Vector3();
  let overlayNodes = [];
  function buildOverlays() {
    const items = [];
    if (ops) {
      D.satellites.forEach((s) => items.push({ kind: "sat", id: s.id, pos: sats[s.id].pos.clone().setY(9) }));
      items.push({ kind: "center", pos: new THREE.Vector3(0, T_H + 6, 0) });
      D.inbound.forEach((f) => planes[f.flight] && items.push({ kind: "flight", f, obj: planes[f.flight].obj }));
      if (planes[dec.flight]) items.push({ kind: "main", obj: planes[dec.flight].obj });
    } else {
      analyticsLabels.forEach((l) => items.push({ kind: "a", ...l }));
    }
    overlay.innerHTML = items.map((it, i) => `<div class="ov ov-${it.kind}${it.cls ? " " + it.cls : ""}" data-i="${i}"></div>`).join("");
    overlayNodes = [...overlay.children];
    items.forEach((it, i) => { it.node = overlayNodes[i]; if (it.kind === "a") it.node.innerHTML = it.html; });
    overlayNodes.forEach((n, i) => {
      const it = items[i];
      if (it.kind === "sat") n.addEventListener("click", () => fly(it.id));
    });
    return items;
  }
  const items = buildOverlays();

  /* ---------- state + per-frame update ---------- */
  const state = { t: M.toMin(D.now), hold: 0 };
  function updateOps() {
    const t = state.t, close = STD - dec.doorCloseBefore + state.hold;
    // passengers
    let walking = 0, onboardInbound = {}, boarded = 0, missedN = 0;
    pax.forEach((p, i) => {
      const st = M.paxState(p, t, close);
      if (st === "onboard") onboardInbound[p.inbound] = (onboardInbound[p.inbound] || 0) + 1;
      if (st === "walking") walking++;
      if (st === "boarded") boarded++;
      if (st === "missed") missedN++;
      const show = st === "walking" || (st === "missed" && t >= p.leave);
      const f = Math.min(1, Math.max(0, (t - p.leave) / p.walk));
      const v = along(i, f);
      const P = paths[i];
      const nx = -(v.z) / (Math.hypot(v.x, v.z) || 1), nz = v.x / (Math.hypot(v.x, v.z) || 1);
      tmp.position.set(v.x + nx * P.side * 0.9, v.y + 0.4, v.z + nz * P.side * 0.9);
      tmp.scale.setScalar(show ? 1 : 0.0001);
      tmp.updateMatrix();
      people.setMatrixAt(i, tmp.matrix);
      people.setColorAt(i, st === "missed" ? C_MISS : p.ready <= close ? C_INK : C_RISK);
    });
    people.instanceMatrix.needsUpdate = true;
    if (people.instanceColor) people.instanceColor.needsUpdate = true;

    // ZF 322: hold ring, pushback, taxi away
    const zf = planes[dec.flight];
    if (zf) {
      const s = zf.stand;
      const push = Math.min(1, Math.max(0, (t - close - 1.5) / 5));
      const startR = Math.hypot(s.pos.x, s.pos.z), endR = TAXI + 0.5;
      const r = startR + (endR - startR) * push;
      const ang = s.angle + (t > close + 6.5 ? rad((t - close - 6.5) * 6) : 0);
      const ox = s.pos.x / startR, oz = s.pos.z / startR;
      if (t <= close + 6.5) {
        zf.obj.position.set(ox * r, 1, oz * r);
        zf.obj.lookAt(0, 1, 0);
        if (push > 0.6) zf.obj.rotateY(((push - 0.6) / 0.4) * (Math.PI / 2));
      } else {
        const a = Math.atan2(oz, ox) + (ang - s.angle);
        zf.obj.position.set(Math.cos(a) * endR, 1, Math.sin(a) * endR);
        zf.obj.lookAt(Math.cos(a + 0.1) * endR, 1, Math.sin(a + 0.1) * endR);
      }
      zf.ring.material.opacity = t > close + 1.5 ? 0.25 : 0.9;
    }
    // ZF 215 taxis in to F63
    const inF = D.inbound.find((f) => f.satellite === "F");
    const pl = inF && planes[inF.flight];
    if (pl) {
      const eta = M.toMin(inF.eta);
      const s = pl.stand, sr = Math.hypot(s.pos.x, s.pos.z);
      const k = Math.min(1, Math.max(0, (t - (eta - 6)) / 6));
      if (t < eta - 6) {
        const a = Math.atan2(s.pos.z, s.pos.x) - rad((eta - 6 - t) * 5);
        pl.obj.position.set(Math.cos(a) * (TAXI + 0.5), 1, Math.sin(a) * (TAXI + 0.5));
        pl.obj.lookAt(Math.cos(a + 0.1) * (TAXI + 0.5), 1, Math.sin(a + 0.1) * (TAXI + 0.5));
      } else {
        const r = TAXI + 0.5 + (sr - TAXI - 0.5) * k;
        pl.obj.position.set((s.pos.x / sr) * r, 1, (s.pos.z / sr) * r);
        pl.obj.lookAt(0, 1, 0);
      }
    }
    // background taxiing traffic
    taxiing.forEach((p, i) => {
      const a = rad(t * 2.2 * (i ? -1 : 1) + i * 150 + 20);
      p.position.set(Math.cos(a) * (TAXI + 0.5), 1, Math.sin(a) * (TAXI + 0.5));
      const a2 = a + (i ? -0.1 : 0.1);
      p.lookAt(Math.cos(a2) * (TAXI + 0.5), 1, Math.sin(a2) * (TAXI + 0.5));
    });

    // overlay text
    const cur = { walking, onboardInbound, boarded, missedN, close };
    items.forEach((it) => {
      if (it.kind === "sat") {
        const s = sats[it.id].data;
        const used = s.stands.filter(Boolean);
        it.node.innerHTML = `<span class="sb${it.id === dec.satellite ? " hot" : ""}">${esc(it.id)}</span><span class="dots">${used.map((u) => `<i style="background:${STATUS_COLOR[u.status]}"></i>`).join("")}</span><b>${used.length}/${s.stands.length}</b><small>next ${esc(M.nextDeparture(D, it.id, t))}</small>`;
      } else if (it.kind === "center") {
        const onb = Object.values(onboardInbound).reduce((a, b) => a + b, 0);
        const still = onb ? `${onb} still on inbound flights` : "";
        const sub = t < close ? [walking ? `${walking} walking` : "", still].filter(Boolean).join(" · ") || `${boarded} on board` : `${boarded} on board · ${missedN} left behind`;
        it.node.innerHTML = `<span class="cn">${pax.length}</span><span><b>connecting to ${esc(dec.flight)}</b><small>${sub}</small></span>`;
      } else if (it.kind === "flight") {
        const late = M.toMin(it.f.eta) - M.toMin(it.f.sta);
        const arrived = t >= M.toMin(it.f.eta);
        it.node.innerHTML = `${esc(it.f.flight)} · ${esc(it.f.from)} · <span class="late">${arrived ? "+" + late + " min" : "lands " + esc(it.f.eta)}</span>`;
      } else if (it.kind === "main") {
        const left = Math.round(close - t);
        const line = t < close ? `STD ${esc(M.fmt(STD + state.hold))} · boarding · door in ${left} min` : t < close + 6.5 ? `Door closed ${esc(M.fmt(close))} · pushing back` : `Taxiing · stand ${esc(dec.gate)} free`;
        it.node.innerHTML = `<b>${esc(dec.flight)} · ${esc(dec.to)} · ${esc(dec.gate)}</b><small>${line}</small>`;
      }
    });
    return cur;
  }

  /* ---------- camera moves ---------- */
  const views = {
    "3d": { pos: [0, 66, 92], target: [0, 0, 6] },
    top: { pos: [0, 150, 0.1], target: [0, 0, 0] }
  };
  let anim = null;
  function moveTo(pos, target, ms) {
    anim = { p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...target), start: performance.now(), ms: ms || 1200 };
  }
  function satView(id) {
    const S = sats[id];
    const p = S.pos.clone().add(S.dir.clone().multiplyScalar(22)).add(new THREE.Vector3(0, 20, 0)).add(new THREE.Vector3(-S.dir.z, 0, S.dir.x).multiplyScalar(10));
    return { pos: p.toArray(), target: S.pos.clone().add(S.dir.clone().multiplyScalar(4)).toArray() };
  }
  function view(name) {
    const v = name === "satellite" ? satView(dec.satellite) : views[name] || views["3d"];
    moveTo(v.pos, v.target);
  }
  function fly(id) { const v = satView(id); moveTo(v.pos, v.target); if (opts.onSatellite) opts.onSatellite(id); }
  function zoom(f) {
    const off = camera.position.clone().sub(controls.target).multiplyScalar(f);
    moveTo(controls.target.clone().add(off).toArray(), controls.target.toArray(), 500);
  }
  if (ops) {
    camera.position.set(0, 180, 210);
    controls.target.set(0, 0, 0);
    view("3d");
  } else {
    camera.position.set(0, 74, 86);
    controls.target.set(0, 4, 0);
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.4;
    controls.addEventListener("start", () => (controls.autoRotate = false));
  }

  // click a satellite hub in the scene
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!ops || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(satMeshes)[0];
    if (hit) fly(hit.object.userData.sat);
  });

  /* ---------- size + loop ---------- */
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + "px";
    renderer.domElement.style.height = h + "px";
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  let last = null;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!host.offsetParent) return;               // view hidden: skip work
    if (anim) {
      const k = Math.min(1, (now - anim.start) / anim.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      camera.position.lerpVectors(anim.p0, anim.p1, e);
      controls.target.lerpVectors(anim.t0, anim.t1, e);
      if (k >= 1) anim = null;
    }
    controls.update();
    if (ops) last = updateOps();
    renderer.render(scene, camera);
    const w = host.clientWidth, h = host.clientHeight;
    items.forEach((it) => {
      if (it.obj) { it.obj.getWorldPosition(v3); v3.y += it.kind === "main" ? 3.2 : 2.6; }
      else v3.copy(it.pos);
      v3.project(camera);
      const vis = v3.z < 1 && Math.abs(v3.x) < 1.15 && Math.abs(v3.y) < 1.15;
      it.node.style.display = vis ? "" : "none";
      if (vis) it.node.style.transform = `translate(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h}px)`;
    });
  }
  requestAnimationFrame(frame);

  return {
    setTime(t) { state.t = t; },
    setHold(h) { state.hold = h; },
    view, fly, zoom,
    reset() { view("3d"); },
    stats: () => last,
    resize
  };
}
