/*
  Hold the Flight — AI Copilot tab.
  An orchestrator agent spawns specialist agents, which spawn sub-agents; their findings
  merge into one recommendation, and a Monitor agent follows the plan as the clock runs.

  DEMO MODE (default): every agent "finding" is computed in the browser from model.js,
  so the numbers are exact and repeatable, but no AI model is called.
  LIVE MODE: with ANTHROPIC_API_KEY set on the server, /api/recommend (api/recommend.js)
  runs the same network with real Claude calls. See the "Make it real" card.
*/
export function initCopilot(ctx) {
  const { D, M, CURVE, BEST, PAX, getState, setHold } = ctx;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const eur = (n) => (n < 0 ? "−€" : "€") + Math.abs(Math.round(n)).toLocaleString("en-US");
  const dec = D.decision, AI = D.ai, STD = M.toMin(dec.std);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- agent findings, all from the model ---------------- */
  const none = CURVE[0], best = BEST;
  const nextBest = CURVE.filter((c) => c.hold !== best.hold).reduce((a, b) => (b.total < a.total ? b : a));
  function inboundStats(h) {
    const close = STD - dec.doorCloseBefore + h;
    return D.inbound.map((f, i) => {
      const ps = PAX.filter((p) => p.inbound === i);
      const last = Math.max(...ps.map((p) => p.ready));
      return { f, n: ps.length, made: ps.filter((p) => p.ready <= close).length, last };
    });
  }
  const ib = inboundStats(best.hold);
  const subs = {
    inbound: ib.map((x) => ({ id: "s-" + x.f.flight, name: x.f.flight, parent: "conn", finding: `${x.f.flight} from ${x.f.fromCity}: lands ${x.f.eta}, ${x.made} of ${x.n} reach B33 by ${M.fmt(best.close)}` })),
    rotations: best.chain.map((c) => ({ id: "s-" + c.flight, name: c.flight, parent: "delay", finding: `${c.flight} ${c.route}: receives +${c.received} min, absorbs ${c.absorbed}, passes on +${c.delay}` })),
    costs: [
      { id: "s-dcost", name: "Delay €", parent: "cost", finding: `Holding ${best.hold} min costs ${eur(best.delayCost)} (crew, fuel, fees, knock-on)` },
      { id: "s-rcost", name: "Rebooking €", parent: "cost", finding: `${best.missed} missed × ${eur(dec.costs.missedPerPax)} = ${eur(best.missedCost)}` }
    ]
  };
  const specFinding = {
    conn: `Tracking ${PAX.length} connecting passengers on ${D.inbound.length} late flights. With no hold, ${none.missed} miss the door at ${M.fmt(STD - dec.doorCloseBefore)}.`,
    delay: `A ${best.hold} min hold dies out after ${best.chain.filter((c) => c.delay > 0).length} rotations: ${best.chain.map((c) => "+" + c.delay).join(" → ")} min.`,
    cost: `Total cost curve 0–${dec.maxHold} min: lowest ${eur(best.total)} at ${best.hold} min, next best ${eur(nextBest.total)} at ${nextBest.hold} min.`,
    slot: `No live slot feed in demo mode: assumed a hold of up to ${dec.maxHold} min is allowed. Connect a slot/ATC feed to check it.`,
    comms: `Drafted 2 messages: ${best.made} passengers (“run, gate B33 is holding”) and ${best.missed} rebooking offer${best.missed === 1 ? "" : "s"}.`,
    mon: `Watching: ZF 215 on blocks, last saveable passenger at B33, door close ${M.fmt(best.close)}, pushback. Re-plans if anything moves.`
  };
  const decision = `Hold ${dec.flight} for ${best.hold} min: ${best.made} of ${PAX.length} connect, total ${eur(best.total)}, ${eur(none.total - best.total)} cheaper than closing on time. Margin over the next option: ${eur(nextBest.total - best.total)}.`;

  /* ---------------- network layout (SVG, viewBox 1000 × 520) ---------------- */
  const X = { inp: 150, orch: 318, spec: 520, sub: 722, dec: 905 };
  const nodes = [];
  AI.inputs.forEach((n, i) => nodes.push({ id: "i-" + n.id, kind: "inp", name: n.name, note: n.note, x: X.inp, y: 86 + i * 116, r: 15, color: "#8a9a9d" }));
  nodes.push({ id: "orch", kind: "orch", name: "Orchestrator", note: "plans · spawns · merges", x: X.orch, y: 318, r: 30, color: "#0b5b5c" });
  AI.specialists.forEach((s, i) => nodes.push({ id: s.id, kind: "spec", name: s.name, x: X.spec, y: 62 + i * 103, r: 21, color: s.color, spawns: s.spawns }));
  const subList = [].concat(subs.inbound, subs.rotations, subs.costs);
  subList.forEach((s, i) => nodes.push({ ...s, kind: "sub", x: X.sub, y: 44 + i * 50, r: 12, color: nodes.find((n) => n.id === s.parent).color }));
  nodes.push({ id: "dec", kind: "dec", name: "Decision", note: "synthesizer", x: X.dec, y: 318, r: 30, color: "#ff6b4a" });
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const edges = [];
  AI.inputs.forEach((n) => edges.push({ a: "i-" + n.id, b: "orch", w: 1.2 }));
  AI.specialists.forEach((s) => edges.push({ a: "orch", b: s.id, w: 1.6, spawn: true }));
  subList.forEach((s) => edges.push({ a: s.parent, b: s.id, w: 1.2, spawn: true }));
  subList.forEach((s) => edges.push({ a: s.id, b: "dec", w: 0.8 }));
  AI.specialists.filter((s) => !s.spawns).forEach((s) => edges.push({ a: s.id, b: "dec", w: 1.2 }));
  const curve = (a, b) => { const dx = (b.x - a.x) * 0.5; return `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`; };

  const svg = $("aiNet");
  function initials(n) { return n.kind === "sub" ? "" : n.name.split(/[ &]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase(); }
  svg.innerHTML = `
    <defs>
      <linearGradient id="aiG" x1="0" x2="1"><stop offset="0" stop-color="#0b5b5c"/><stop offset=".55" stop-color="#1d8f87"/><stop offset="1" stop-color="#ff8a6e"/></linearGradient>
      <radialGradient id="aiGlow"><stop offset="0" stop-color="#ff8a6e" stop-opacity=".35"/><stop offset="1" stop-color="#ff8a6e" stop-opacity="0"/></radialGradient>
      <filter id="aiSh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#10262a" flood-opacity=".14"/></filter>
    </defs>
    ${[X.inp, X.orch, X.spec, X.sub, X.dec].map((x, i) => `<text x="${x}" y="628" text-anchor="middle" class="col">${["DATA FEEDS", "ORCHESTRATOR", "SPECIALIST AGENTS", "SUB-AGENTS", "DECISION"][i]}</text>`).join("")}
    <g id="aiEdges">${edges.map((e, i) => `<path id="e${i}" d="${curve(byId[e.a], byId[e.b])}" class="edge${e.spawn ? " sp" : ""}" stroke-width="${e.w}" data-i="${i}"/>`).join("")}</g>
    <circle cx="${X.dec}" cy="318" r="80" fill="url(#aiGlow)" class="glow" id="aiGlowC"/>
    <g id="aiNodes">${nodes.map((n) => `
      <g transform="translate(${n.x} ${n.y})"><g class="node ${n.kind}" id="n-${n.id}" style="--c:${n.color}">
        ${n.kind === "orch" || n.kind === "dec" ? `<circle r="${n.r + 7}" class="halo"/>` : ""}
        <circle r="${n.r}" class="core" filter="url(#aiSh)"/>
        <text class="ini" dy="${n.kind === "sub" ? 3 : 4}">${esc(initials(n))}</text>
        ${n.kind === "inp" ? `<text class="nm" x="-24" dy="-2" text-anchor="end">${esc(n.name)}</text><text class="nt" x="-24" dy="11" text-anchor="end">${esc(n.note)}</text>` : ""}
        ${n.kind === "orch" || n.kind === "dec" ? `<text class="nm" dy="${n.r + 22}" text-anchor="middle">${esc(n.name)}</text><text class="nt" dy="${n.r + 35}" text-anchor="middle">${esc(n.note)}</text>` : ""}
        ${n.kind === "spec" ? `<text class="nm" x="0" dy="${-n.r - 8}" text-anchor="middle">${esc(n.name)}</text>` : ""}
        ${n.kind === "sub" ? `<text class="nt sb" x="18" dy="3.5">${esc(n.name)}</text>` : ""}
        <path class="tick" d="M-5 0l3.5 3.5 6.5-7" transform="translate(${n.r * 0.72} ${-n.r * 0.72})"/>
      </g></g>`).join("")}</g>
    <g id="aiPulses"></g>`;
  const pulseG = $("aiPulses");
  const edgeEls = edges.map((e, i) => svg.querySelector("#e" + i));
  const nodeEl = (id) => svg.querySelector("#n-" + CSS.escape(id));

  /* ---------------- pulses ---------------- */
  const pulses = [];
  function pulse(i, color, dur, back) {
    if (reduce) return;
    const el = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    el.setAttribute("r", 3.2);
    el.setAttribute("fill", color || "#13a39a");
    pulseG.appendChild(el);
    pulses.push({ el, path: edgeEls[i], len: edgeEls[i].getTotalLength(), t0: performance.now(), dur: dur || 900, back });
  }
  function animate(now) {
    for (let k = pulses.length - 1; k >= 0; k--) {
      const p = pulses[k], f = (now - p.t0) / p.dur;
      if (f >= 1) { p.el.remove(); pulses.splice(k, 1); continue; }
      const pt = p.path.getPointAtLength((p.back ? 1 - f : f) * p.len);
      p.el.setAttribute("cx", pt.x); p.el.setAttribute("cy", pt.y);
      p.el.setAttribute("opacity", Math.sin(f * Math.PI));
    }
    if (follow && !running && now - lastIdle > 420 && $("v-copilot").classList.contains("on")) {
      lastIdle = now;
      const pool = edges.map((e, i) => i).filter((i) => !edges[i].hidden);
      const i = pool[Math.floor(Math.random() * pool.length)];
      pulse(i, edges[i].b === "dec" ? "#ff8a6e" : "#13a39a", 1100);
    }
    requestAnimationFrame(animate);
  }
  let lastIdle = 0;
  requestAnimationFrame(animate);

  /* ---------------- trace log ---------------- */
  const trace = $("aiTrace");
  function log(agentId, text, kind) {
    const n = byId[agentId] || { name: agentId, color: "#11262a" };
    const row = document.createElement("div");
    row.className = "tr-row" + (kind ? " " + kind : "");
    row.innerHTML = `<span class="tr-t">${esc(M.fmt(getState().t))}</span><span class="tr-a" style="--c:${n.color}">${esc(n.name)}</span><span class="tr-x">${esc(text)}</span>`;
    trace.appendChild(row);
    trace.scrollTop = trace.scrollHeight;
  }

  /* ---------------- run: spawn the network ---------------- */
  let running = false, done = false, follow = true;
  const timers = [];
  function setVis(id, on) { const el = nodeEl(id); if (el) el.classList.toggle("on", on); }
  function setDone(id) { const el = nodeEl(id); if (el) el.classList.add("done"); }
  function edgeIdx(a, b) { return edges.findIndex((e) => e.a === a && e.b === b); }
  function showEdge(a, b, on) { const i = edgeIdx(a, b); if (i >= 0) { edgeEls[i].classList.toggle("on", on); edges[i].hidden = !on; } }

  function reset() {
    timers.forEach(clearTimeout); timers.length = 0;
    nodes.forEach((n) => { const el = nodeEl(n.id); el.classList.remove("on", "done", "busy"); });
    edges.forEach((e, i) => { edgeEls[i].classList.remove("on"); e.hidden = true; });
    AI.inputs.forEach((n) => { setVis("i-" + n.id, true); showEdge("i-" + n.id, "orch", true); });
    setVis("orch", true);
    trace.innerHTML = "";
    $("aiRec").classList.add("wait");
    $("aiGlowC").classList.remove("on");
  }
  function run() {
    reset();
    running = true; done = false;
    $("aiRun").textContent = "Running…";
    $("aiRun").disabled = true;
    const sp = reduce ? 0.05 : 1;
    let t = 0;
    const at = (ms, fn) => timers.push(setTimeout(fn, (t += ms) * sp));
    at(100, () => {
      AI.inputs.forEach((n) => pulse(edgeIdx("i-" + n.id, "orch"), "#8a9a9d", 800));
      nodeEl("orch").classList.add("busy");
      log("orch", `Goal: decide the hold for ${dec.flight} (STD ${dec.std}, door ${M.fmt(STD - dec.doorCloseBefore)}). Reading ${AI.inputs.length} data feeds.`);
    });
    at(900, () => log("orch", `${none.missed} of ${PAX.length} connections at risk. Spawning ${AI.specialists.length} specialist agents.`));
    AI.specialists.forEach((s) => at(260, () => {
      showEdge("orch", s.id, true); setVis(s.id, true); nodeEl(s.id).classList.add("busy");
      pulse(edgeIdx("orch", s.id), s.color, 600);
      log(s.id, "spawned", "dim");
    }));
    // sub-agents
    AI.specialists.filter((s) => s.spawns).forEach((s) => {
      const kids = subList.filter((k) => k.parent === s.id);
      at(380, () => log(s.id, `spawning ${kids.length} sub-agents: ${kids.map((k) => k.name).join(", ")}`, "dim"));
      kids.forEach((k) => at(170, () => { showEdge(s.id, k.id, true); setVis(k.id, true); nodeEl(k.id).classList.add("busy"); pulse(edgeIdx(s.id, k.id), s.color, 500); }));
    });
    // sub-agents report
    subList.forEach((k) => at(260, () => {
      nodeEl(k.id).classList.remove("busy"); setDone(k.id);
      pulse(edgeIdx(k.parent, k.id), byId[k.parent].color, 600, true);
      log(k.id, k.finding);
    }));
    // specialists report
    AI.specialists.forEach((s) => at(330, () => {
      nodeEl(s.id).classList.remove("busy"); setDone(s.id);
      log(s.id, specFinding[s.id]);
      if (s.spawns) subList.filter((k) => k.parent === s.id).forEach((k) => { showEdge(k.id, "dec", true); pulse(edgeIdx(k.id, "dec"), "#ff8a6e", 800); });
      else { showEdge(s.id, "dec", true); pulse(edgeIdx(s.id, "dec"), "#ff8a6e", 800); }
    }));
    at(500, () => { nodeEl("orch").classList.remove("busy"); setDone("orch"); setVis("dec", true); nodeEl("dec").classList.add("busy"); log("dec", "Merging findings from all agents."); });
    at(900, () => {
      nodeEl("dec").classList.remove("busy"); setDone("dec");
      $("aiGlowC").classList.add("on");
      log("dec", decision, "hl");
      $("aiRec").classList.remove("wait");
      running = false; done = true;
      $("aiRun").textContent = "↻ Run again";
      $("aiRun").disabled = false;
      renderFollow();
    });
  }

  /* ---------------- recommendation card ---------------- */
  function renderRec() {
    const st = getState();
    $("aiHead").innerHTML = `Hold <span class="g">${esc(dec.flight)}</span> for <span class="g">${best.hold} min</span>`;
    $("aiKeys").innerHTML = [
      [`${best.made}<small>/${PAX.length}</small>`, "connections kept"],
      [eur(best.total), "total cost"],
      [eur(none.total - best.total), "saved vs on time"]
    ].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("");
    $("aiWhy").innerHTML = [
      `${none.missed} passengers miss Lisbon if the door closes on time (${eur(none.total)}).`,
      `By ${M.fmt(best.close)} all but ${best.missed} reach B33. The last one arrives ${M.fmt(Math.max(...PAX.map((p) => p.ready)))}, too late to be worth waiting for.`,
      `The delay fades: ${best.chain.map((c) => `${c.flight} +${c.delay}`).join(", ")} min.`,
      `${eur(nextBest.total - best.total)} better than the next best option (${nextBest.hold} min).`
    ].map((t) => `<li>${esc(t)}</li>`).join("");
    const alts = [0, 10, best.hold, 20, 25].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    $("aiAlts").innerHTML = alts.map((h) => {
      const c = CURVE[h];
      return `<tr class="${h === best.hold ? "b" : ""}"><td>${h ? h + " min" : "On time"}</td><td>${c.made}/${PAX.length}</td><td>${eur(c.total)}</td><td><i style="width:${(c.total / none.total) * 100}%"></i></td></tr>`;
    }).join("");
    const actions = [
      `Tell gate B33 and the crew: door now closes ${M.fmt(best.close)}, new STD ${M.fmt(STD + best.hold)}`,
      `Message ${best.made} connecting passengers: “B33 is holding, follow the signs”`,
      `Offer ${best.missed} passenger${best.missed === 1 ? "" : "s"} a seat on the next Lisbon flight`,
      `Warn ${best.chain[0].flight} ops: expect +${best.chain[0].delay} min at ${best.chain[0].route.split(" → ")[0]}`,
      `Ask ATC for a revised departure slot`
    ];
    $("aiActs").innerHTML = actions.map((a, i) => `<li><input type="checkbox" id="act${i}" checked><label for="act${i}">${esc(a)}</label></li>`).join("");
    $("aiCur").textContent = st.hold === best.hold ? `The Operations slider is already on ${best.hold} min.` : `The Operations slider is on ${st.hold} min.`;
  }

  /* ---------------- follow mode ---------------- */
  function events() {
    const h = getState().hold, ev = CURVE[h], close = ev.close;
    const ready = PAX.map((p) => p.ready).sort((a, b) => a - b);
    const lastSaved = ready.filter((r) => r <= close).pop();
    const atMid = (t) => ready.filter((r) => r <= t).length;
    const list = D.inbound.map((f) => ({ t: M.toMin(f.eta), a: "conn", x: `${f.flight} from ${f.fromCity} on blocks at ${f.gate} · ${f.pax} connecting to ${dec.flight}` }));
    list.push({ t: M.toMin(D.now), a: "orch", x: `${none.missed} of ${PAX.length} at risk → network spawned, plan: hold ${h} min` });
    list.push({ t: ready[0], a: "mon", x: `First connecting passenger reaches B33` });
    list.push({ t: STD - dec.doorCloseBefore, a: "mon", x: h ? `Original door time passed · holding ${h} min · ${atMid(STD - dec.doorCloseBefore)} at the gate` : `Door closes on time · ${ev.made} on board` });
    list.push({ t: STD - dec.doorCloseBefore + 5, a: "mon", x: `${atMid(STD - dec.doorCloseBefore + 5)} of ${PAX.length} at B33 · plan on track` });
    if (lastSaved) list.push({ t: lastSaved, a: "conn", x: `Last passenger who can make it reaches B33` });
    if (h) list.push({ t: close, a: "dec", x: `Door closes · ${ev.made} on board · ${ev.missed} rebooking offer${ev.missed === 1 ? "" : "s"} sent` });
    list.push({ t: close + 1.5, a: "mon", x: `${dec.flight} pushes back` });
    list.push({ t: close + 6.5, a: "delay", x: `${ev.chain[0].flight}: expect +${ev.chain[0].delay} min at LIS, ${ev.chain[0].absorbed} absorbed in the turnaround` });
    return list.sort((a, b) => a.t - b.t);
  }
  function renderFollow() {
    const t = getState().t;
    const list = events();
    const nextI = list.findIndex((e) => e.t > t);
    $("aiFollow").innerHTML = list.map((e, i) => {
      const st = e.t <= t ? "past" : i === nextI ? "next" : "";
      const n = byId[e.a];
      return `<li class="${st}"><span class="ft">${M.fmt(e.t)}</span><span class="fd" style="--c:${n.color}"></span><span><b>${esc(n.name)}</b> ${esc(e.x)}${i === nextI ? ` <em>in ${Math.max(1, Math.round(e.t - t))} min</em>` : ""}</span></li>`;
    }).join("");
    $("aiFollowT").textContent = M.fmt(t);
  }

  /* ---------------- live API ---------------- */
  async function testApi() {
    const out = $("aiApiOut");
    out.className = "api-out";
    out.textContent = `POST ${AI.endpoint} …`;
    const scenario = {
      flight: dec.flight, to: dec.toCity, std: dec.std, doorCloseBefore: dec.doorCloseBefore, costs: dec.costs,
      inbound: inboundStats(best.hold).map((x) => ({ flight: x.f.flight, from: x.f.fromCity, eta: x.f.eta, pax: x.n, lastAtGate: M.fmt(x.last) })),
      curve: CURVE.map((c) => ({ hold: c.hold, made: c.made, total: Math.round(c.total) })),
      rotations: D.rotations
    };
    try {
      const r = await fetch(AI.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(scenario) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      out.classList.add("ok");
      out.textContent = `Connected to ${j.model || "Claude"}. ${j.plan ? j.plan.length : 0} agents spawned.\n\n${j.decision && j.decision.summary ? j.decision.summary : JSON.stringify(j.decision || j, null, 2)}`;
      (j.findings || []).forEach((f) => log("orch", `LIVE · ${f.agent}: ${String(f.finding).slice(0, 220)}`, "hl"));
      $("aiMode").textContent = "Live · Claude API";
      $("aiMode").classList.add("live");
    } catch (e) {
      out.classList.add("err");
      out.textContent = `Not connected: ${e.message}.\nThis preview has no server. Deploy the project on Vercel and add ANTHROPIC_API_KEY to switch from demo agents to live ones.`;
    }
  }

  /* ---------------- wire up ---------------- */
  $("aiRun").addEventListener("click", run);
  $("aiFollowBtn").addEventListener("click", () => {
    follow = !follow;
    $("aiFollowBtn").setAttribute("aria-pressed", follow);
    $("aiFollowBtn").textContent = follow ? "● Following ZF 322" : "Follow ZF 322";
  });
  $("aiApply").addEventListener("click", () => { setHold(best.hold); renderRec(); renderFollow(); $("aiApply").textContent = `Applied · ${best.hold} min`; setTimeout(() => ($("aiApply").textContent = `Apply ${best.hold} min to Operations`), 2200); });
  $("aiApprove").addEventListener("click", () => {
    const n = [...document.querySelectorAll("#aiActs input:checked")].length;
    log("dec", `${n} action${n === 1 ? "" : "s"} approved by the duty manager (demo: nothing is sent).`, "hl");
    $("aiApprove").textContent = `Approved · ${n} logged`;
  });
  $("aiTest").addEventListener("click", testApi);
  $("aiApply").textContent = `Apply ${best.hold} min to Operations`;
  renderRec(); reset(); renderFollow();
  if (getState().t) renderFollow();

  let ran = false;
  return {
    show() { renderRec(); renderFollow(); if (!ran) { ran = true; run(); } },
    tick() { if ($("v-copilot").classList.contains("on")) renderFollow(); },
    holdChanged() { renderRec(); renderFollow(); }
  };
}
