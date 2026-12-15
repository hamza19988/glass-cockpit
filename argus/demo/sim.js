/*
  Argus AIV — simulation core (no drawing). Runs in the browser (window.ARGUS_SIM) and in Node.

  One warehouse, two vehicles on the same route at the same time:
    • ARGUS  : AI perception dome. Sees people around corners via the fleet, understands barriers,
               predicts where each person will be in the next 3 s, and slows only for real conflicts.
    • AGV    : classic laser safety fields. Stops for anything inside a rectangle in front of it,
               including people behind a fence, and has no idea where anyone is going.
  People, the forklift and the second vehicle move exactly the same way for both, so the
  comparison is fair: same shift, same people, same moments.
*/
(function (root) {
  const hyp = Math.hypot;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------------- geometry ---------------- */
  function segBox(ax, az, bx, bz, r, pad) {
    // does segment a→b cross box r (expanded by pad)?
    const x0 = r.x0 - pad, x1 = r.x1 + pad, z0 = r.z0 - pad, z1 = r.z1 + pad;
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az;
    const p = [-dx, dx, -dz, dz], q = [ax - x0, x1 - ax, az - z0, z1 - az];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return false; continue; }
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t0 <= t1;
  }
  function segSeg(ax, az, bx, bz, cx, cz, dx, dz) {
    const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
    if (Math.abs(d) < 1e-9) return false;
    const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d;
    const v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
    return u > 0 && u < 1 && v > 0 && v < 1;
  }

  /* ---------------- walkers: people, forklift, second vehicle ---------------- */
  function Walker(def, kind) {
    this.def = def; this.kind = kind; this.id = def.id; this.role = def.role || def.id;
    this.pts = def.route; this.i = 1; this.dir = 1; this.pause = 0;
    this.x = def.route[0].x; this.z = def.route[0].z; this.vx = 0; this.vz = 0;
    this.heading = Math.atan2(def.route[1].z - this.z, def.route[1].x - this.x);
    this.phase = 0; this.speed = def.speed || def.vmax || 1; this.cur = 0; this.alive = true; this.ttl = def.ttl || 0;
    this.radius = kind === "person" ? 0.32 : kind === "forklift" ? 1.1 : 1.0;
  }
  Walker.prototype.step = function (dt, world) {
    if (this.ttl) { this.ttl -= dt; if (this.ttl <= 0) { this.alive = false; return; } }
    if (this.pause > 0) { this.pause -= dt; this.vx = this.vz = 0; this.cur = 0; return; }
    const t = this.pts[this.i];
    const dx = t.x - this.x, dz = t.z - this.z, d = hyp(dx, dz);
    let v = this.speed;
    if (this.kind === "person" && world && world.vehicles) {
      for (const o of world.vehicles()) {
        const rx = o.x - this.x, rz = o.z - this.z, rd = hyp(rx, rz);
        const ov = o.v != null ? o.v : o.cur;
        if (rd > 2.4 || ov < 0.15) continue;      // a stopped vehicle: walk past it
        const ahead = (rx * dx + rz * dz) / (d + 1e-6), lat = Math.abs((-rx * dz + rz * dx) / (d + 1e-6));
        if (ahead > 0 && lat < 1.5) { v = 0; if (o.m) o.m.peopleWait += dt; break; }
      }
    }
    if (this.kind === "vehicle" && world) {
      // the second Argus vehicle waits for anyone close in front of it
      for (const p of world.people) {
        const rx = p.x - this.x, rz = p.z - this.z, rd = hyp(rx, rz);
        const lat = Math.abs((-rx * dz + rz * dx) / (d + 1e-6)); if (rd < 3.2 && (rx * dx + rz * dz) > 0 && lat < 1.1) v = 0;
      }
    }
    if (d < 1e-3 || v * dt >= d) {
      this.x = t.x; this.z = t.z;
      const n = this.pts.length;
      const end = this.def.pingpong ? (this.i === n - 1 && this.dir > 0) || (this.i === 0 && this.dir < 0) : this.i === 0;
      if (this.def.pingpong) {
        if (end) this.dir *= -1;
        this.i += this.dir;
      } else this.i = (this.i + 1) % n;
      if (end) this.pause = this.def.pause || this.def.dwell || 0;
      this.vx = this.vz = 0; this.cur = 0;
      return;
    }
    this.vx = (dx / d) * v; this.vz = (dz / d) * v; this.cur = v;
    this.x += this.vx * dt; this.z += this.vz * dt;
    if (v > 0.05) this.heading = Math.atan2(this.vz, this.vx);
    this.phase += dt * v * 2.6;
  };

  /* ---------------- the vehicle under test ---------------- */
  function Ego(D, mode) {
    const e = D.ego;
    this.mode = mode; this.D = D;
    this.route = e.route; this.i = 1; this.x = e.route[0].x; this.z = e.route[0].z;
    this.heading = Math.atan2(e.route[1].z - this.z, e.route[1].x - this.x);
    this.v = 0; this.dwell = e.dwell; this.task = "drop"; this.loaded = false; this.fork = 0;
    this.stopped = false; this.braking = false; this.cause = null; this.reason = "Leaving Dock 2";
    this.m = { time: 0, dist: 0, yields: 0, peopleWait: 0, pallets: 0, picks: 0, stops: 0, needless: 0, hardBrakes: 0, waited: 0, closest: 99, slowEvents: 0, contextIgnored: 0, shared: 0, detections: 0 };
    this.det = []; this.fields = null; this.target = e.vmax;
    this.palletOffset = null;
  }
  // point at distance s ahead along the route (from current position)
  Ego.prototype.ahead = function (s) {
    let x = this.x, z = this.z, i = this.i, left = s;
    for (let k = 0; k < this.route.length + 1; k++) {
      const t = this.route[i];
      const d = hyp(t.x - x, t.z - z);
      if (left <= d) { const f = d ? left / d : 0; return { x: x + (t.x - x) * f, z: z + (t.z - z) * f }; }
      left -= d; x = t.x; z = t.z; i = (i + 1) % this.route.length;
    }
    return { x, z };
  };

  /* ---------------- the world ---------------- */
  function createSim(D, opts) {
    opts = opts || {};
    const world = {
      t: 0, D,
      people: D.people.map((p) => new Walker(p, "person")),
      forklift: new Walker(D.forklift, "forklift"),
      buddy: new Walker(D.buddy, "vehicle"),
      events: [], spawnCount: 0
    };
    const egos = { argus: new Ego(D, "argus"), agv: new Ego(D, "agv") };
    world.vehicles = () => [egos.argus, egos.agv, world.forklift, world.buddy];
    const P = D.perception, A = D.agv, E = D.ego;

    const log = (ego, type, text, who) => {
      world.events.push({ t: world.t, mode: ego.mode, type, text, who });
      if (world.events.length > 400) world.events.splice(0, 100);
    };
    const losClear = (ax, az, bx, bz) => !D.racks.some((r) => segBox(ax, az, bx, bz, r, 0.05));
    const barrierBetween = (ax, az, bx, bz) => D.fences.some((f) => segSeg(ax, az, bx, bz, f.x0, f.z0, f.x1, f.z1));
    const entities = () => world.people.filter((p) => p.alive).concat([world.forklift, world.buddy]);

    // what a vehicle at (x,z) can see directly
    const sees = (x, z, e, range) => hyp(e.x - x, e.z - z) <= range && losClear(x, z, e.x, e.z);

    function perceive(ego) {
      const out = [];
      const b = world.buddy;
      for (const e of entities()) {
        const d = hyp(e.x - ego.x, e.z - ego.z);
        if (d > P.range + 4) continue;
        const direct = d <= P.range && losClear(ego.x, ego.z, e.x, e.z);
        const viaFleet = !direct && e !== b && sees(b.x, b.z, e, P.range) && d <= P.range + 4;
        if (!direct && !viaFleet) continue;
        const behind = barrierBetween(ego.x, ego.z, e.x, e.z);
        const n = Math.sin(world.t * 1.7 + e.id.length * 3.1 + e.x) * 0.012;
        const conf = clamp(0.985 - 0.22 * (d / P.range) ** 2 - (viaFleet ? 0.07 : 0) + n, 0.55, 0.995);
        out.push({ e, d, direct, shared: viaFleet, behind, conf });
      }
      return out;
    }

    // ARGUS: intent prediction + context
    function argusTarget(ego, dets) {
      let target = E.vmax, cause = null, why = "Clear path", stopNow = false, conflict = null;
      const vplan = Math.max(ego.v, 1.1);
      const H = P.predictHorizon, steps = 12;
      const hx = Math.cos(ego.heading), hz = Math.sin(ego.heading);
      for (const k of dets) {
        const e = k.e;
        if (e === world.buddy) continue;
        if (k.behind) { k.ignored = true; continue; }
        // predicted path of the person and of the vehicle
        let minG = 1e9, tC = 0;
        k.pred = [];
        for (let s = 0; s <= steps; s++) {
          const t = (s / steps) * H;
          const px = e.x + e.vx * t, pz = e.z + e.vz * t;
          const q = ego.ahead(vplan * t);
          const g = hyp(px - q.x, pz - q.z) - e.radius - 0.7;
          if (s % 3 === 0) k.pred.push({ x: px, z: pz });
          if (g < minG) { minG = g; tC = t; }
        }
        const front = ((e.x - ego.x) * hx + (e.z - ego.z) * hz) / (k.d || 1);
        const stopDist = P.protective + (ego.v * ego.v) / (2 * E.decel) + e.radius + 0.9;
        const gapNeed = e.kind === "person" ? P.conflictGap : 1.6;
        k.minGap = minG; k.tConflict = tC; k.conflict = minG < gapNeed;
        const lat = Math.abs(-(e.x - ego.x) * hz + (e.z - ego.z) * hx);
        if (k.d < stopDist && front > 0.35 && (k.conflict || lat < 1.25)) {
          if (target > 0) { target = 0; cause = k; stopNow = true; why = `${label(e)} ${k.d.toFixed(1)} m ahead: holding`; }
        } else if (!k.conflict && e.kind === "person" && k.d < 6 && front > 0 && minG < 1.6) {
          if (P.passCap < target) { target = P.passCap; cause = k; why = `Passing ${label(e)} with ${minG.toFixed(1)} m clearance: easing off`; }
        } else if (k.conflict) {
          const v = tC < 0.8 ? 0.35 : clamp(0.35 + (tC / H) * (E.vmax - 0.35) * 0.75, 0.35, E.vmax);
          if (v < target) { target = v; cause = k; conflict = k; why = `${label(e)} will cross in ${tC.toFixed(1)} s: slowing`; }
        }
      }
      // pedestrian crossings: recognised from the paint, no configuration
      for (const c of D.crossings) {
        let sEnter = -1;
        const inside = (q, pad) => q.x > c.x0 - pad && q.x < c.x1 + pad && q.z > c.z0 - pad && q.z < c.z1 + pad;
        if (inside(ego, 0)) continue;
        for (let s2 = 0; s2 <= 9; s2 += 0.3) { if (inside(ego.ahead(s2), 0.2)) { sEnter = s2; break; } }
        if (sEnter < 0) continue;
        if (sEnter < 7 && 1.4 < target) { target = 1.4; why = "Pedestrian crossing ahead: slowing"; }
        const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
        for (const pp of world.people) {
          if (!pp.alive) continue;
          const near = inside(pp, 3.6);
          if (!near) continue;
          const towards = (cx - pp.x) * pp.vx + (cz - pp.z) * pp.vz > 0 || inside(pp, 0.4);
          if (!towards) continue;
          const v = Math.sqrt(2 * E.decel * 0.7 * Math.max(0, sEnter - 1.4));
          if (v < target) {
            target = v; why = `${label(pp)} at the crossing: giving way`;
            const k = dets.find((d) => d.e === pp) || { e: pp, d: hyp(pp.x - ego.x, pp.z - ego.z), conf: 0.9, direct: true };
            cause = k;
          }
        }
      }
      return { target, cause, why, stopNow };
    }

    // AGV: rectangles in front, no idea of intent or barriers
    function agvTarget(ego, dets) {
      const hx = Math.cos(ego.heading), hz = Math.sin(ego.heading);
      const front0 = E.length / 2;
      const Lp = A.base + A.perMs * ego.v, Lw = Lp * A.warnFactor;
      ego.fields = { Lp, Lw, w: A.width, ww: A.warnWidth };
      let target = E.vmax, cause = null, why = "Field clear";
      for (const k of dets) {
        if (!k.direct) continue;                 // lasers cannot see around racks
        const e = k.e;
        if (e === world.buddy) continue;
        const rx = e.x - ego.x, rz = e.z - ego.z;
        const along = rx * hx + rz * hz - front0, lat = Math.abs(-rx * hz + rz * hx);
        if (along < -0.3) continue;
        if (along <= Lp + e.radius && lat <= A.width / 2 + e.radius) {
          target = 0; cause = k; why = `${label(e)} in protective field: stop`; break;
        }
        if (along <= Lw + e.radius && lat <= A.warnWidth / 2 + e.radius && E.vmax * A.slow < target) {
          target = E.vmax * A.slow; cause = k; why = `${label(e)} in warning field: slow`;
        }
      }
      return { target, cause, why, stopNow: target === 0 };
    }

    function label(e) { return e.kind === "person" ? `${e.role} ${e.id}` : e.id; }

    function stepEgo(ego, dt) {
      const m = ego.m;
      m.time += dt;
      // tasks at route points
      if (ego.dwellLeft > 0) {
        ego.dwellLeft -= dt; ego.v = 0;
        ego.fork = clamp(ego.fork + (ego.task === "pick" ? dt / 2 : -dt / 2), 0, 1);
        if (ego.dwellLeft <= 0) {
          if (ego.task === "pick") { ego.loaded = true; m.picks++; }
          else { if (ego.loaded) m.pallets++; ego.loaded = false; }
          ego.reason = ego.task === "pick" ? "Pallet on forks, heading to Dock 2" : "Pallet delivered, heading to the racks";
        }
        ego.det = perceive(ego);
        return;
      }
      const dets = perceive(ego);
      ego.det = dets;
      m.detections = dets.length;
      const r = ego.mode === "argus" ? argusTarget(ego, dets) : agvTarget(ego, dets);
      // corners and task points: plan the slow-down with normal braking
      const t = ego.route[ego.i], dT = hyp(t.x - ego.x, t.z - ego.z);
      const vc = t.task ? 0.15 : 1.0;
      const corner = Math.sqrt(vc * vc + 2 * E.decel * 0.75 * Math.max(0, dT - (t.task ? 0.15 : 0.6)));
      let target = Math.min(r.target, corner);
      if (ego.mode === "agv") for (const z of A.slowZones || []) if (ego.x > z.x0 && ego.x < z.x1 && ego.z > z.z0 && ego.z < z.z1) { if (z.vmax < target) { target = z.vmax; if (!r.cause) ego.zoneWhy = `${z.name}: fixed slow zone`; } }
      // speed control
      let a, need = 0;
      if (r.stopNow && ego.v > 0.02) {
        const room = r.cause ? Math.max(0.25, r.cause.d - r.cause.e.radius - 1.7) : 1;
        need = (ego.v * ego.v) / (2 * room);
        a = -clamp(need, E.decel * 0.7, E.emergency * 1.8);
      } else a = clamp((target - ego.v) / 0.6, -E.decel, E.accel);
      const hard = r.stopNow && need > E.decel * 1.05 && ego.v > 0.5;
      if (hard && !ego.braking) { m.hardBrakes++; ego.braking = true; log(ego, "brake", `Hard brake: ${r.why}`, r.cause && r.cause.e.id); }
      if (!r.stopNow) ego.braking = false;
      ego.v = clamp(ego.v + a * dt, 0, E.vmax);
      // stops (not counting planned dwell)
      if (ego.v < 0.05 && target === 0) {
        m.waited += dt;
        if (!ego.stopped) {
          ego.stopped = true; m.stops++;
          const c = r.cause;
          let needless = false;
          if (c) {
            const e = c.e;
            const behind = barrierBetween(ego.x, ego.z, e.x, e.z);
            // would a predictive check have found a real conflict?
            let minG = 1e9;
            for (let s = 0; s <= 12; s++) {
              const tt = (s / 12) * P.predictHorizon;
              const q = ego.ahead(1.1 * tt);
              minG = Math.min(minG, hyp(e.x + e.vx * tt - q.x, e.z + e.vz * tt - q.z) - e.radius - 0.7);
            }
            const hx2 = Math.cos(ego.heading), hz2 = Math.sin(ego.heading);
            const latC = Math.abs(-(e.x - ego.x) * hz2 + (e.z - ego.z) * hx2);
            needless = behind || (minG >= (e.kind === "person" ? P.conflictGap : 1.6) && latC >= 1.25);
            if (/crossing/.test(r.why)) { needless = false; m.yields++; }
            ego.stopCause = { id: e.id, behind, needless };
          }
          if (needless) m.needless++;
          log(ego, "stop", `${needless ? "Needless stop" : "Stop"}: ${r.why}`, c && c.e.id);
        }
      } else if (ego.stopped && ego.v > 0.3) { ego.stopped = false; log(ego, "go", "Path clear: moving again"); }
      // slow events
      if (r.cause && r.target > 0 && r.target < E.vmax * 0.95) {
        ego.slowT = (ego.slowT || 0) + dt;
        const key = r.cause.e.id;
        if (ego.lastSlow !== key || world.t - (ego.lastSlowAt || -99) > 8) { m.slowEvents++; log(ego, "slow", r.why, key); }
        ego.lastSlow = key; ego.lastSlowAt = world.t;
      }
      // context and fleet sharing (Argus explains what it chose not to react to)
      if (ego.mode === "argus") {
        for (const k of dets) {
          if (k.e === world.buddy) continue;
          const key = k.e.id;
          ego.seen = ego.seen || {};
          const st = ego.seen[key] || (ego.seen[key] = {});
          if (k.behind && k.d < 7 && !st.ctx) { st.ctx = true; m.contextIgnored++; log(ego, "context", `${label(k.e)} is behind a barrier: no need to slow`, key); }
          if (k.d > 9) st.ctx = false;
          if (k.shared && !st.shared && !k.behind) { st.shared = true; m.shared++; log(ego, "shared", `${label(k.e)} hidden by racks, seen by ${world.buddy.id}: tracking`, key); }
          if (k.direct) st.shared = false;
        }
      }
      ego.reason = r.cause ? r.why : ego.mode === "agv" && target < E.vmax * 0.95 && ego.zoneWhy && target > 0.3 ? ego.zoneWhy : ego.loaded ? "Pallet on forks, heading to Dock 2" : "Heading to Rack B-14";
      ego.cause = r.cause; ego.target = target;
      // move along the route
      let step = ego.v * dt;
      m.dist += step;
      while (step > 0) {
        const tp = ego.route[ego.i];
        const dx = tp.x - ego.x, dz = tp.z - ego.z, d = hyp(dx, dz);
        if (d <= step) {
          ego.x = tp.x; ego.z = tp.z; step -= d;
          if (tp.task) {
            ego.task = tp.task; ego.dwellLeft = E.dwell; ego.v = 0;
            if (tp.task === "pick") {
              const off = +(Math.sin(world.t * 0.37 + m.picks) * 4.2).toFixed(1), rot = +(Math.cos(world.t * 0.21 + m.picks) * 1.6).toFixed(1);
              ego.palletOffset = { off, rot };
              if (ego.mode === "argus") log(ego, "pallet", `Pallet found ${Math.abs(off)} cm ${off > 0 ? "left" : "right"}, ${Math.abs(rot)}° skew: docking path adjusted`);
              else log(ego, "pallet", `Picking at fixed position (no pallet sensing)`);
            } else log(ego, "drop", ego.mode === "argus" ? "At Dock 2: checked the drop spot is clear, placing pallet" : "At Dock 2: placing pallet");
            ego.i = (ego.i + 1) % ego.route.length;
            step = 0;
          } else ego.i = (ego.i + 1) % ego.route.length;
          const nt = ego.route[ego.i];
          ego.headingTarget = Math.atan2(nt.z - ego.z, nt.x - ego.x);
        } else {
          ego.x += (dx / d) * step; ego.z += (dz / d) * step; step = 0;
          ego.headingTarget = Math.atan2(dz, dx);
        }
      }
      // smooth heading
      if (ego.headingTarget != null) {
        let dh = ego.headingTarget - ego.heading;
        while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
        ego.heading += dh * Math.min(1, dt * 6);
      }
      // closest approach to any person
      if (ego.v > 0.2) for (const p of world.people) if (p.alive) { const c = hyp(p.x - ego.x, p.z - ego.z) - 0.9; if (c < m.closest) { m.closest = c; m.closestWho = p.id; m.closestAt = world.t; } }
    }

    function step(dt) {
      world.t += dt;
      world.people.forEach((p) => p.alive && p.step(dt, world));
      world.people = world.people.filter((p) => p.alive);
      world.forklift.step(dt, world);
      world.buddy.step(dt, world);
      stepEgo(egos.argus, dt);
      stepEgo(egos.agv, dt);
    }

    // drop a person who will walk across the path in front of a vehicle
    function spawnAcross(ego) {
      const a = ego.ahead(9), b = ego.ahead(10);
      const dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz) || 1;
      const nx = -dz / d, nz = dx / d;
      world.spawnCount++;
      const id = "V" + world.spawnCount;
      const def = { id, role: "Visitor", speed: 1.2, ttl: 14, route: [{ x: a.x + nx * 4.5, z: a.z + nz * 4.5 }, { x: a.x - nx * 5, z: a.z - nz * 5 }], pause: 0 };
      if (losClear(def.route[0].x, def.route[0].z, def.route[1].x, def.route[1].z) || true) {
        const w = new Walker(def, "person");
        world.people.push(w);
        log(egos.argus, "spawn", `Visitor ${id} steps out ahead of the vehicle`, id);
      }
      return id;
    }

    function run(seconds, dt) { dt = dt || 1 / 20; const n = Math.round(seconds / dt); for (let i = 0; i < n; i++) step(dt); return summary(); }
    function summary() {
      const s = (e) => ({ ...e.m, avgSpeed: e.m.dist / Math.max(1, e.m.time), palletsPerHour: (e.m.pallets / Math.max(1, e.m.time)) * 3600 });
      return { argus: s(egos.argus), agv: s(egos.agv), t: world.t };
    }

    return { world, egos, step, run, summary, spawnAcross, label, losClear, barrierBetween };
  }

  const api = { createSim };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ARGUS_SIM = api;
})(typeof window !== "undefined" ? window : this);
