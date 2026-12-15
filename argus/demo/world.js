/*
  Argus AIV — the 3D warehouse (Three.js). Builds the static world and the moving models.
  Everything is drawn from data.js, so a new layout there is a new warehouse here.
*/
export function buildWorld(THREE, scene, D) {
  const F = D.floor, W = F.x1 - F.x0, H = F.z1 - F.z0;
  const mat = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.1, ...(o || {}) });
  const add = (m, cast = true, recv = true) => { m.castShadow = cast; m.receiveShadow = recv; scene.add(m); return m; };

  /* ---------------- floor: one painted canvas ---------------- */
  const PX = 32, cw = Math.round(W * PX), ch = Math.round(H * PX);
  const cv = document.createElement("canvas");
  cv.width = cw; cv.height = ch;
  const g = cv.getContext("2d");
  const X = (x) => (x - F.x0) * PX, Z = (z) => (z - F.z0) * PX;
  g.fillStyle = "#16191e"; g.fillRect(0, 0, cw, ch);
  // concrete speckle
  for (let i = 0; i < 26000; i++) {
    const v = 20 + Math.random() * 18;
    g.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.25 + Math.random() * 0.35})`;
    g.fillRect(Math.random() * cw, Math.random() * ch, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  // slab joints
  g.strokeStyle = "rgba(255,255,255,0.045)"; g.lineWidth = 2;
  for (let x = Math.ceil(F.x0 / 6) * 6; x < F.x1; x += 6) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), ch); g.stroke(); }
  for (let z = Math.ceil(F.z0 / 6) * 6; z < F.z1; z += 6) { g.beginPath(); g.moveTo(0, Z(z)); g.lineTo(cw, Z(z)); g.stroke(); }
  // zones
  for (const zn of D.zones) {
    if (zn.id === "pack") { g.fillStyle = "rgba(34,197,94,0.07)"; g.fillRect(X(zn.x0), Z(zn.z0), (zn.x1 - zn.x0) * PX, (zn.z1 - zn.z0) * PX); }
    if (zn.id === "dock") {
      g.fillStyle = "rgba(245,197,24,0.05)"; g.fillRect(X(zn.x0), Z(zn.z0), (zn.x1 - zn.x0) * PX, (zn.z1 - zn.z0) * PX);
    }
  }
  // lanes along the vehicle route: yellow borders, white arrows
  const lane = (pts, closed, wdt) => {
    g.lineCap = "round"; g.lineJoin = "round";
    const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); if (closed) g.closePath(); };
    g.strokeStyle = "#e9b308"; g.lineWidth = wdt * PX + 7; path(); g.stroke();
    g.strokeStyle = "#1b1f25"; g.lineWidth = wdt * PX; path(); g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.05)"; g.lineWidth = wdt * PX - 10; path(); g.stroke();
  };
  lane(D.ego.route, true, 1.7);
  lane(D.buddy.route, false, 1.6);
  lane(D.forklift.route, false, 2.1);
  const arrow = (x, z, ang) => {
    g.save(); g.translate(X(x), Z(z)); g.rotate(ang); g.fillStyle = "rgba(255,255,255,0.55)";
    g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, -10); g.lineTo(-3, 0); g.lineTo(-8, 10); g.closePath(); g.fill(); g.restore();
  };
  const R = D.ego.route;
  R.forEach((p, i) => {
    const q = R[(i + 1) % R.length], len = Math.hypot(q.x - p.x, q.z - p.z), a = Math.atan2(q.z - p.z, q.x - p.x);
    for (let s = 3; s < len - 2; s += 6) arrow(p.x + ((q.x - p.x) * s) / len, p.z + ((q.z - p.z) * s) / len, a);
  });
  // zebra crossings
  for (const c of D.crossings) {
    g.fillStyle = "rgba(240,240,240,0.86)";
    for (let x = c.x0; x < c.x1; x += 0.5) g.fillRect(X(x), Z(c.z0), 0.28 * PX, (c.z1 - c.z0) * PX);
  }
  // painted labels
  g.fillStyle = "rgba(255,255,255,0.16)"; g.font = `800 ${PX * 1.1}px Inter, Arial`; g.textAlign = "center";
  g.fillText("PICK & PACK", X(21), Z(-6.5));
  g.fillText("DOCK 2", X(24), Z(15.1));
  g.font = `800 ${PX * 0.8}px Inter, Arial`;
  ["AISLE A", "AISLE B", "AISLE C"].forEach((t, i) => g.fillText(t, X(5.6), Z([-7, -1, 5][i]) + 8));
  // hatching under racks
  for (const r of D.racks) {
    g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * PX, (r.z1 - r.z0) * PX);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0.05 })), false, true);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((F.x0 + F.x1) / 2, 0, (F.z0 + F.z1) / 2);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mat(0x0c0e11, { roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; scene.add(outer);

  /* ---------------- walls with window strips ---------------- */
  const wallM = mat(0x1d222a, { roughness: 0.9 });
  const winM = new THREE.MeshStandardMaterial({ color: 0x9fb7c9, emissive: 0x6d8aa3, emissiveIntensity: 0.55, roughness: 0.2 });
  const wall = (x, z, w, d) => { const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, 9, d), wallM)); m.position.set(x, 4.5, z); return m; };
  wall((F.x0 + F.x1) / 2, F.z0 - 0.3, W + 1.2, 0.6);
  wall(F.x0 - 0.3, (F.z0 + F.z1) / 2, 0.6, H);
  wall(F.x1 + 0.3, (F.z0 + F.z1) / 2, 0.6, H);
  for (let x = F.x0 + 3; x < F.x1 - 2; x += 6) { const w = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.6, 0.05), winM); w.position.set(x, 7.2, F.z0 + 0.02); scene.add(w); }
  for (let z = F.z0 + 3; z < F.z1 - 2; z += 6) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 4.6), winM); w.position.set(F.x0 + 0.02, 7.2, z); scene.add(w); }
  // south wall low with dock doors
  const doorM = mat(0x2a3039), stripe = (() => { const c = document.createElement("canvas"); c.width = 64; c.height = 64; const x = c.getContext("2d"); x.fillStyle = "#f5c518"; x.fillRect(0, 0, 64, 64); x.fillStyle = "#111"; for (let i = -64; i < 128; i += 22) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 11, 0); x.lineTo(i + 11 - 64, 64); x.lineTo(i - 64, 64); x.fill(); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 0.3); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const sw = add(new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, 1.2, 0.6), wallM)); sw.position.set((F.x0 + F.x1) / 2, 0.6, F.z1 + 0.3);
  [18, 24].forEach((x) => {
    const d = add(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, 0.7), new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 }))); d.position.set(x, 1.3, F.z1 + 0.3);
    const lev = add(new THREE.Mesh(new THREE.BoxGeometry(3, 0.06, 1.6), doorM), false, true); lev.position.set(x, 0.03, F.z1 - 0.8);
  });

  /* ---------------- racks with pallets ---------------- */
  const upM = mat(0x22406e, { metalness: 0.5, roughness: 0.45 });
  const beamM = mat(0xe8590c, { metalness: 0.35, roughness: 0.45 });
  const palM = mat(0x8a6a45, { roughness: 0.9 });
  const levels = [0.12, 1.85, 3.6, 5.35];
  const ups = [], beams = [], pals = [], boxes = [];
  for (const r of D.racks) {
    const bay = 2.75, n = Math.round((r.x1 - r.x0) / bay);
    for (let i = 0; i <= n; i++) { const x = r.x0 + i * ((r.x1 - r.x0) / n); ups.push([x, r.z0 + 0.06]); ups.push([x, r.z1 - 0.06]); }
    for (let i = 0; i < n; i++) {
      const xm = r.x0 + (i + 0.5) * ((r.x1 - r.x0) / n);
      levels.forEach((y, li) => {
        if (li > 0) { beams.push([xm, y, r.z0 + 0.06]); beams.push([xm, y, r.z1 - 0.06]); }
        const fill = Math.sin(i * 12.9898 + li * 78.233 + r.z0) * 43758.5453;
        if (fill - Math.floor(fill) < 0.84) {
          [-0.62, 0.62].forEach((dx) => {
            pals.push([xm + dx, y + (li ? 0.07 : 0.07), (r.z0 + r.z1) / 2]);
            const h = 0.55 + ((fill * 7) % 1) * 0.7;
            boxes.push([xm + dx, y + 0.14 + h / 2, (r.z0 + r.z1) / 2, h, (fill * 3) % 1]);
          });
        }
      });
    }
  }
  const inst = (geo, m, list, set) => { const im = new THREE.InstancedMesh(geo, m, list.length); const o = new THREE.Object3D(); list.forEach((p, i) => { set(o, p); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.castShadow = im.receiveShadow = true; scene.add(im); return im; };
  inst(new THREE.BoxGeometry(0.1, 7, 0.1), upM, ups, (o, p) => o.position.set(p[0], 3.5, p[1]));
  const bayW = (D.racks[0].x1 - D.racks[0].x0) / Math.round((D.racks[0].x1 - D.racks[0].x0) / 2.75);
  inst(new THREE.BoxGeometry(bayW - 0.1, 0.12, 0.08), beamM, beams, (o, p) => o.position.set(p[0], p[1], p[2]));
  inst(new THREE.BoxGeometry(1.15, 0.14, 1.15), palM, pals, (o, p) => o.position.set(p[0], p[1], p[2]));
  const boxIm = inst(new THREE.BoxGeometry(1.1, 1, 1.1), mat(0xffffff, { roughness: 0.95 }), boxes, (o, p) => { o.position.set(p[0], p[1], p[2]); o.scale.set(1, p[3], 1); });
  const boxCols = [0xa9814f, 0x9a7144, 0xb38d5e, 0x8c643c, 0xbc9a6e];
  boxes.forEach((b, i) => boxIm.setColorAt(i, new THREE.Color(boxCols[Math.floor(b[4] * boxCols.length)])));
  boxIm.instanceColor.needsUpdate = true;

  /* ---------------- pick & pack, fence ---------------- */
  const tableM = mat(0x3a4250, { metalness: 0.3 });
  [[17, -14], [20.5, -14], [24, -14], [17, -9.5], [20.5, -9.5], [24, -9.5]].forEach(([x, z]) => {
    const t = add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.1), tableM)); t.position.set(x, 0.45, z);
    for (let k = 0; k < 3; k++) { const b = add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.4), mat(boxCols[k + 1]))); b.position.set(x - 0.8 + k * 0.75, 1.08, z + (k % 2 ? 0.15 : -0.15)); }
  });
  const conv = add(new THREE.Mesh(new THREE.BoxGeometry(12, 0.7, 0.9), mat(0x2b3240, { metalness: 0.5 }))); conv.position.set(21, 0.35, -11.8);
  const rollM = mat(0x8892a0, { metalness: 0.8, roughness: 0.3 });
  for (let x = 15.2; x < 26.9; x += 0.5) { const rl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.86, 8), rollM); rl.rotation.x = Math.PI / 2; rl.position.set(x, 0.72, -11.8); scene.add(rl); }
  // fence: posts + mesh panels (transparent pattern)
  const meshTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"); x.strokeStyle = "rgba(230,200,60,0.9)"; x.lineWidth = 2; for (let i = 0; i <= 64; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 64); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(64, i); x.stroke(); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const fenceMeshes = [];
  for (const f of D.fences) {
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0), ang = Math.atan2(f.z1 - f.z0, f.x1 - f.x0);
    const t = meshTex.clone(); t.needsUpdate = true; t.repeat.set(len / 0.45, 2.2 / 0.45);
    const pm = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, emissive: 0x332a00, roughness: 0.5 });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.2), pm);
    panel.position.set((f.x0 + f.x1) / 2, 1.1, (f.z0 + f.z1) / 2); panel.rotation.y = -ang; scene.add(panel);
    fenceMeshes.push(panel);
    const n = Math.ceil(len / 2.5);
    for (let i = 0; i <= n; i++) { const p = add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.1), mat(0xf5c518))); p.position.set(f.x0 + ((f.x1 - f.x0) * i) / n, 1.15, f.z0 + ((f.z1 - f.z0) * i) / n); }
    const rail = add(new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.08), mat(0xf5c518))); rail.position.set((f.x0 + f.x1) / 2, 2.25, (f.z0 + f.z1) / 2); rail.rotation.y = -ang;
  }
  // a few pallets waiting at the docks
  [[19, 13.2], [20.6, 13.2], [27.2, 10.5]].forEach(([x, z]) => {
    const p = add(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 1.15), palM)); p.position.set(x, 0.07, z);
    const b = add(new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.1, 1.08), mat(boxCols[2]))); b.position.set(x, 0.7, z);
  });

  /* ---------------- ceiling light fixtures (emissive strips) ---------------- */
  const lampM = new THREE.MeshBasicMaterial({ color: 0xfff4e0 });
  for (let x = -27; x <= 27; x += 9) for (let z = -13; z <= 12; z += 8.5) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.25), lampM); l.position.set(x, 9.2, z); scene.add(l);
  }

  /* ---------------- models ---------------- */
  function aiv(opts) {
    opts = opts || {};
    const g = new THREE.Group();
    const body = opts.ghost ? new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false }) : mat(opts.color || 0xff6a1a, { roughness: 0.35, metalness: 0.2 });
    const dark = opts.ghost ? new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false }) : mat(0x15181d, { roughness: 0.5, metalness: 0.4 });
    const steel = opts.ghost ? dark : mat(0x9aa4b2, { metalness: 0.85, roughness: 0.3 });
    const part = (geo, m, x, y, z) => { const p = new THREE.Mesh(geo, m); p.position.set(x, y, z); p.castShadow = !opts.ghost; g.add(p); return p; };
    // chassis (rear = -x, forks at +x)
    part(new THREE.BoxGeometry(1.5, 0.75, 1.15), body, -0.45, 0.48, 0);
    part(new THREE.BoxGeometry(1.52, 0.18, 1.17), dark, -0.45, 0.12, 0);
    part(new THREE.BoxGeometry(0.5, 1.15, 1.05), body, -1.05, 1.1, 0);           // rear tower
    part(new THREE.BoxGeometry(0.08, 0.28, 1.2), dark, -1.25, 0.32, 0);           // rear bumper
    part(new THREE.BoxGeometry(0.52, 0.06, 1.07), dark, -1.05, 1.7, 0);           // tower cap
    part(new THREE.BoxGeometry(0.02, 0.5, 0.7), opts.ghost ? dark : new THREE.MeshBasicMaterial({ color: 0x0b0d10 }), -1.31, 1.15, 0); // rear screen
    [-0.6, 0.6].forEach((z) => part(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 18), dark, -0.85, 0.17, z).rotation.x = Math.PI / 2);
    // status light strip
    const lightM = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: !!opts.ghost, opacity: opts.ghost ? 0.25 : 1, depthWrite: !opts.ghost });
    const strip = part(new THREE.BoxGeometry(1.54, 0.05, 1.19), lightM, -0.45, 0.62, 0);
    // mast + carriage + forks
    const mast = new THREE.Group(); mast.position.set(0.32, 0, 0); g.add(mast);
    [-0.42, 0.42].forEach((z) => { const r = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 0.1), steel); r.position.set(0, 1.15, z); r.castShadow = !opts.ghost; mast.add(r); });
    const car = new THREE.Group(); mast.add(car);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 1.0), dark); plate.position.set(0.06, 0.4, 0); car.add(plate);
    [-0.3, 0.3].forEach((z) => { const f = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.16), steel); f.position.set(0.72, 0.18, z); f.castShadow = !opts.ghost; car.add(f); });
    const load = new THREE.Group(); load.position.set(0.75, 0.24, 0); car.add(load);
    if (!opts.ghost) {
      const lp = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 1.15), palM); load.add(lp);
      const lb = new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.0, 1.08), mat(boxCols[0])); lb.position.y = 0.57; lb.castShadow = true; load.add(lb);
    }
    load.visible = false;
    // perception dome
    const domeG = new THREE.Group(); domeG.position.set(-1.05, 1.85, 0); g.add(domeG);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.18, 20), dark); ped.position.y = -0.05; domeG.add(ped);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.26, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), opts.ghost ? dark : new THREE.MeshPhysicalMaterial({ color: 0x0b2530, roughness: 0.05, metalness: 0, transmission: 0.0, clearcoat: 1, emissive: 0x0e7490, emissiveIntensity: 0.6 }));
    dome.position.y = 0.04; domeG.add(dome);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.018, 8, 40), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.06; domeG.add(ring);
    // camera eyes around the dome
    for (let k = 0; k < 4; k++) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0x67e8f9 })); const a = (k * Math.PI) / 2; e.position.set(Math.cos(a) * 0.22, 0.1, Math.sin(a) * 0.22); domeG.add(e); }
    // headlight
    let head = null;
    if (!opts.ghost && opts.headlight) {
      head = new THREE.SpotLight(0xdff6ff, 18, 16, 0.5, 0.6, 1.2); head.position.set(0.2, 1.2, 0); head.target.position.set(6, 0, 0);
      g.add(head); g.add(head.target);
    }
    return { group: g, strip, lightM, car, load, ring, domeG, head };
  }

  function forklift() {
    const g = new THREE.Group();
    const y = mat(0xf2b705, { roughness: 0.45 }), k = mat(0x1a1d22), s = mat(0x9aa4b2, { metalness: 0.85, roughness: 0.3 });
    const p = (geo, m, x, yy, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, yy, z); o.castShadow = true; g.add(o); return o; };
    p(new THREE.BoxGeometry(1.9, 0.8, 1.15), y, -0.2, 0.55, 0);
    p(new THREE.BoxGeometry(0.8, 0.9, 1.15), k, -0.9, 0.7, 0);         // counterweight
    [-0.5, 0.5].forEach((z) => [[-0.75, 1.55], [0.45, 1.55]].forEach(([x]) => p(new THREE.BoxGeometry(0.06, 1.4, 0.06), k, x, 1.6, z)));
    p(new THREE.BoxGeometry(1.3, 0.06, 1.1), k, -0.15, 2.3, 0);        // roof cage
    p(new THREE.CylinderGeometry(0.28, 0.28, 0.25, 16), k, 0.45, 0.28, 0.6).rotation.x = Math.PI / 2;
    p(new THREE.CylinderGeometry(0.28, 0.28, 0.25, 16), k, 0.45, 0.28, -0.6).rotation.x = Math.PI / 2;
    [-0.42, 0.42].forEach((z) => p(new THREE.BoxGeometry(0.1, 2.4, 0.1), s, 0.85, 1.2, z));
    [-0.3, 0.3].forEach((z) => p(new THREE.BoxGeometry(1.1, 0.06, 0.15), s, 1.45, 0.12, z));
    // driver
    const dr = person({ vest: 0xff6a1a, hat: 0xf5f5f5, seated: true });
    dr.group.position.set(-0.25, 0.85, 0); dr.group.rotation.y = -Math.PI / 2; g.add(dr.group);
    return { group: g };
  }

  const skin = [0x8d5524, 0xc68642, 0xe0ac69, 0xf1c27d, 0x5c3a21];
  function person(opts) {
    opts = opts || {};
    const g = new THREE.Group();
    const vest = mat(opts.vest || 0xff6a1a, { roughness: 0.5, emissive: opts.vest || 0xff6a1a, emissiveIntensity: 0.08 });
    const pants = mat(0x232a36), skinM = mat(opts.skin || skin[Math.floor(Math.random() * skin.length)], { roughness: 0.8 });
    const hat = mat(opts.hat || 0xfacc15, { roughness: 0.35 });
    const reflect = new THREE.MeshBasicMaterial({ color: 0xe5e7eb });
    const marker = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
    const J = {};
    const pelvis = new THREE.Group(); pelvis.position.y = opts.seated ? 0 : 0.92; g.add(pelvis);
    J.pelvis = marker(pelvis, 0, 0, 0);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), vest); torso.position.y = 0.32; torso.castShadow = true; pelvis.add(torso);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.04, 0.245), reflect); band.position.y = 0.2; pelvis.add(band);
    const band2 = band.clone(); band2.position.y = 0.38; pelvis.add(band2);
    J.neck = marker(pelvis, 0, 0.62, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skinM); head.position.y = 0.76; head.castShadow = true; pelvis.add(head);
    J.head = marker(pelvis, 0, 0.8, 0);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hat); helmet.position.y = 0.8; pelvis.add(helmet);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.015, 18), hat); brim.position.y = 0.8; pelvis.add(brim);
    const limb = (side, isArm) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * (isArm ? 0.27 : 0.11), isArm ? 0.56 : 0, 0);
      pelvis.add(pivot);
      const len = isArm ? 0.56 : 0.86;
      const m = new THREE.Mesh(new THREE.BoxGeometry(isArm ? 0.1 : 0.14, len, isArm ? 0.1 : 0.15), isArm ? vest : pants);
      m.position.y = -len / 2; m.castShadow = true; pivot.add(m);
      if (isArm) { const hnd = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skinM); hnd.position.y = -len; pivot.add(hnd); }
      else { const boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.26), mat(0x111317)); boot.position.set(0, -len + 0.02, 0.05); pivot.add(boot); }
      const mid = marker(pivot, 0, -len * 0.5, 0), end = marker(pivot, 0, -len, 0), top = marker(pivot, 0, 0, 0);
      return { pivot, mid, end, top };
    };
    const lArm = limb(-1, true), rArm = limb(1, true), lLeg = limb(-1, false), rLeg = limb(1, false);
    if (opts.seated) { lLeg.pivot.rotation.x = rLeg.pivot.rotation.x = -Math.PI / 2; lArm.pivot.rotation.x = rArm.pivot.rotation.x = -0.9; }
    // skeleton keypoints (for the vision overlay)
    const bones = [["head", "neck"], ["neck", "lS"], ["neck", "rS"], ["lS", "lE"], ["lE", "lH"], ["rS", "rE"], ["rE", "rH"], ["neck", "pelvis"], ["pelvis", "lHip"], ["pelvis", "rHip"], ["lHip", "lK"], ["lK", "lF"], ["rHip", "rK"], ["rK", "rF"]];
    const K = { head: J.head, neck: J.neck, pelvis: J.pelvis, lS: lArm.top, rS: rArm.top, lE: lArm.mid, rE: rArm.mid, lH: lArm.end, rH: rArm.end, lHip: lLeg.top, rHip: rLeg.top, lK: lLeg.mid, rK: rLeg.mid, lF: lLeg.end, rF: rLeg.end };
    function animate(phase, moving) {
      const a = moving ? Math.sin(phase) * 0.55 : 0;
      lLeg.pivot.rotation.x = a; rLeg.pivot.rotation.x = -a;
      lArm.pivot.rotation.x = -a * 0.8; rArm.pivot.rotation.x = a * 0.8;
      pelvis.position.y = (opts.seated ? 0 : 0.92) + (moving ? Math.abs(Math.cos(phase)) * 0.03 : 0);
    }
    return { group: g, K, bones, animate };
  }

  return { aiv, forklift, person, fenceMeshes, floor };
}
