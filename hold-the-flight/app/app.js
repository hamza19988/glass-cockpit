/*
  Hold the Flight — the screen.
  Reads window.HPU_DATA (data.js), asks window.HPU_MODEL (model.js) for every number,
  and draws the four views. The 3D airport lives in scene.js.
*/
import { SAT_ANGLE, STATUS_COLOR } from "./scene.js";
import { initCopilot } from "./copilot.js";

const D = window.HPU_DATA;
const M = window.HPU_MODEL;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = (n) => (n < 0 ? "−€" : "€") + Math.abs(Math.round(n)).toLocaleString("en-US");
const k1 = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(Math.round(n)));
const sum = (a) => a.reduce((s, x) => s + x, 0);
const W = (svg) => svg.clientWidth || svg.parentNode.clientWidth || 320;
const Hh = (svg) => +svg.getAttribute("height");

const dec = D.decision;
const PAX = M.passengers(D);
const CURVE = M.curve(D, PAX);
const BEST = M.best(D, PAX);
const STD = M.toMin(dec.std);
const T0 = M.toMin(D.playFrom), T1 = M.toMin(D.playTo);

const S = { hold: BEST.hold, t: M.toMin(D.now), playing: false, period: "month", air: "all", aAir: "all", cam: "3d" };
let scene = null, scene2 = null, THREE = null, Orbit = null;

/* =========================================================
   routing
   ========================================================= */
function route() {
  const v = (location.hash || "#operations").slice(1);
  const name = ["copilot", "overview", "operations", "analytics", "how"].includes(v) ? v : "operations";
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("on", s.id === "v-" + name));
  document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.v === name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  requestAnimationFrame(() => {
    if (name === "operations") drawOps();
    if (name === "overview") drawOverview();
    if (name === "analytics") { drawAnalytics(); ensureScene2(); }
    if (name === "how") drawHow();
    if (name === "copilot" && copilot) copilot.show();
  });
}
window.addEventListener("hashchange", route);

/* =========================================================
   small chart helpers (SVG strings)
   ========================================================= */
const lin = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
const pathOf = (pts) => pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
function smooth(pts) {
  if (pts.length < 3) return pathOf(pts);
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
const defs = (id, a, b, op1, op2) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}" stop-opacity="${op1}"/><stop offset="1" stop-color="${b}" stop-opacity="${op2}"/></linearGradient></defs>`;

// Line/area chart for a series of {label, value}
function lineChart(svg, vals, labels, o) {
  const w = W(svg), h = Hh(svg), p = { l: 30, r: 8, t: 10, b: 20 };
  const lo = o.min ?? Math.min(...vals) * 0.97, hi = o.max ?? Math.max(...vals) * 1.03;
  const x = lin(0, vals.length - 1, p.l, w - p.r), y = lin(lo, hi, h - p.b, p.t);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const id = "g" + svg.id;
  let g = defs(id, o.color || "#13a39a", o.color || "#13a39a", 0.22, 0);
  [lo, (lo + hi) / 2, hi].forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2f3"/><text x="${p.l - 5}" y="${y(v) + 3}" text-anchor="end">${o.fmt ? o.fmt(v) : Math.round(v)}</text>`));
  if (o.target != null) g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(o.target)}" y2="${y(o.target)}" stroke="#11262a" stroke-dasharray="3 3" opacity=".5"/><text x="${w - p.r}" y="${y(o.target) - 4}" text-anchor="end">target ${o.target}%</text>`;
  g += `<path d="${smooth(pts)}L${x(vals.length - 1)} ${h - p.b}L${p.l} ${h - p.b}Z" fill="url(#${id})"/>`;
  g += `<path class="draw" d="${smooth(pts)}" fill="none" stroke="${o.color || "#13a39a"}" stroke-width="2"/>`;
  if (o.ref != null) g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(o.ref)}" y2="${y(o.ref)}" stroke="#a3afb2" stroke-dasharray="5 4"/>`;
  (o.marks || []).forEach((m) => (g += `<circle cx="${x(m.i)}" cy="${y(vals[m.i])}" r="3.5" fill="#ff6b4a"/><text x="${x(m.i)}" y="${y(vals[m.i]) + (vals[m.i] < (lo + hi) / 2 ? 14 : -8)}" text-anchor="middle" style="fill:#ff6b4a">${esc(m.label)}</text>`));
  g += `<circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}" r="3.5" fill="#fff" stroke="${o.color || "#13a39a"}" stroke-width="2"/>`;
  const step = Math.max(1, Math.ceil(labels.length / 5));
  labels.forEach((l, i) => { const lastI = labels.length - 1; if ((i % step === 0 && lastI - i >= step * 0.6) || i === lastI) g += `<text x="${x(i)}" y="${h - 5}" text-anchor="${i === 0 ? "start" : i === lastI ? "end" : "middle"}">${esc(l)}</text>`; });
  svg.innerHTML = g;
  svg.querySelectorAll(".draw").forEach((el) => el.style.setProperty("--len", Math.ceil(el.getTotalLength())));
}

// Bar chart. colorFn(i) → fill
function barChart(svg, vals, labels, o) {
  const w = W(svg), h = Hh(svg), p = { l: 30, r: 6, t: 14, b: 20 };
  const hi = (o.max ?? Math.max(...vals)) * 1.08 || 1;
  const bw = (w - p.l - p.r) / vals.length;
  const y = lin(0, hi, h - p.b, p.t);
  let g = "";
  [0, hi / 2, hi].forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2f3"/><text x="${p.l - 5}" y="${y(v) + 3}" text-anchor="end">${o.fmt ? o.fmt(v) : k1(v)}</text>`));
  vals.forEach((v, i) => {
    const x0 = p.l + i * bw + bw * 0.16;
    g += `<rect class="grow" style="animation-delay:${i * 12}ms" x="${x0}" y="${y(v)}" width="${Math.max(1.5, bw * 0.68)}" height="${Math.max(0, y(0) - y(v))}" rx="${Math.min(3, bw * 0.2)}" fill="${o.color ? o.color(i) : "#13a39a"}"><title>${esc(labels[i])}: ${o.fmt ? o.fmt(v) : Math.round(v)}</title></rect>`;
    if (o.note && o.note(i)) g += `<text x="${x0 + bw * 0.34}" y="${y(v) - 4}" text-anchor="middle" style="fill:#ff6b4a">${esc(o.note(i))}</text>`;
  });
  const step = Math.max(1, Math.ceil(labels.length / 5));
  labels.forEach((l, i) => { if (i % step === 0) g += `<text x="${p.l + i * bw + bw / 2}" y="${h - 5}" text-anchor="middle">${esc(l)}</text>`; });
  svg.innerHTML = g;
}

/* =========================================================
   OPERATIONS
   ========================================================= */
function spark(vals, o) {
  if (vals.length < 2) vals = [vals[0] || 0, vals[0] || 0];
  const w = 80, h = 30, lo = Math.min(...vals), hi = Math.max(...vals);
  const x = lin(0, vals.length - 1, 2, w - 4), y = lin(lo, hi === lo ? lo + 1 : hi, h - 2, 4);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const d = o && o.step ? pts.map((p, i) => (i ? `H${p[0].toFixed(1)}V${p[1].toFixed(1)}` : `M${p[0]} ${p[1]}`)).join("") : smooth(pts);
  const last = pts[pts.length - 1];
  return `<svg viewBox="0 0 80 42"><path d="${d}" fill="none" stroke="#fff" stroke-width="1.6" opacity=".95"/><circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="#fff"/>${o && o.label ? `<text x="${last[0]}" y="${last[1] - 5}" text-anchor="end">${esc(o.label)}</text>` : ""}</svg>`;
}
function drawKpis() {
  const k = M.opsKpis(D, S.t, S.hold);
  const sg = (v, u) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(u ? 0 : 1) + (u || "");
  $("kpis").innerHTML = [
    `<div class="kpi"><div class="l">On-time departures</div><div class="v">${Math.round(k.onTime.pct)}% <small>${k.onTime.n}/${k.onTime.of}</small></div><div class="d">${sg(k.onTime.delta)} pts vs 4-wk avg</div>${spark(k.onTime.spark)}<span class="ax">06:00 → ${esc(M.fmt(S.t))}</span></div>`,
    `<div class="kpi"><div class="l">Connections at risk</div><div class="v">${k.risk.n} <small>of ${k.risk.of.toLocaleString("en-US")}</small></div><div class="d">${k.risk.delta <= 0 ? "−" + Math.abs(k.risk.delta) : "+" + k.risk.delta} with this hold</div>${spark(k.risk.spark, { step: true, label: "peak " + k.risk.peak })}<span class="ax">06:00 → ${esc(M.fmt(S.t))}</span></div>`,
    `<div class="kpi"><div class="l">Stands in use</div><div class="v">${k.stands.n} <small>/ ${k.stands.of}</small></div><div class="d">${sg(k.stands.delta, " ")}vs daily avg</div>${spark(k.stands.spark)}<span class="ax">06:00 → ${esc(M.fmt(S.t))}</span></div>`,
    `<div class="kpi"><div class="l">Departures today</div><div class="v">${k.deps.n} <small>/ ${k.deps.of}</small></div><div class="d">${k.deps.delta} vs plan</div>${spark(k.deps.spark)}<span class="ax">06:00 → 23:00</span></div>`
  ].join("");
}

function drawPass() {
  const cur = CURVE[S.hold], none = CURVE[0];
  $("pTitle").textContent = `Hold ${dec.flight} for ${PAX.length} late connections?`;
  $("pStd").textContent = M.fmt(STD + S.hold);
  $("pPax").textContent = PAX.length;
  $("pHold").textContent = S.hold ? `${S.hold} min${S.hold === BEST.hold ? " · lowest cost" : ""}` : "on time";
  $("pMade").innerHTML = `${cur.made} <small>/ ${PAX.length}</small>`;
  $("pLeft").textContent = cur.missed ? `${cur.missed} left behind` : "everyone makes it";
  $("pCost").textContent = eur(cur.total);
  $("pOn").textContent = `${eur(none.total)} if on time`;
  $("hold").value = S.hold;
  $("hold").style.setProperty("--p", (S.hold / dec.maxHold) * 100 + "%");
  $("useBest").textContent = S.hold === BEST.hold ? `This is the lowest-cost hold · ${BEST.hold} min` : `Use the lowest-cost hold · ${BEST.hold} min`;
  // barcode: one bar per passenger, in the order they reach the gate
  const order = PAX.slice().sort((a, b) => a.ready - b.ready);
  $("barcode").innerHTML = order.map((p, i) => `<i class="${p.ready > cur.close ? "c" : ""}${(p.id * 7 + i) % 3 === 0 ? " n" : ""}" title="${esc(D.inbound[p.inbound].flight)} · reaches B33 ${M.fmt(p.ready)}"></i>`).join("");
  $("bTxt").textContent = `${cur.missed} × ${eur(dec.costs.missedPerPax)} + ${eur(cur.delayCost)} delay`;
  // status pill
  $("sText").innerHTML = `<b>${PAX.length}</b> connecting to ${esc(dec.flight)} · hold <b>${S.hold} min</b> keeps <b>${cur.made} of ${PAX.length}</b>`;
  // cost curve
  const svg = $("cCost"), w = W(svg), h = Hh(svg), p = { l: 4, r: 26, t: 14, b: 16 };
  const max = Math.max(...CURVE.map((c) => c.total)) * 1.05;
  const x = lin(0, dec.maxHold, p.l, w - p.r), y = lin(0, max, h - p.b, p.t);
  const L = (k) => CURVE.map((c) => [x(c.hold), y(c[k])]);
  let g = defs("cm", "#ff8a6e", "#ff8a6e", 0.35, 0.05);
  [0, max / 2, max].forEach((v) => (g += `<text x="${w - 2}" y="${y(v) + 3}" text-anchor="end">${k1(v)}</text>`));
  [0, 10, 20, 30].forEach((m) => (g += `<text x="${x(m)}" y="${h - 3}" text-anchor="middle">${m}</text>`));
  g += `<path d="${smooth(L("missedCost"))}L${x(dec.maxHold)} ${y(0)}L${x(0)} ${y(0)}Z" fill="url(#cm)"/>`;
  g += `<path d="${smooth(L("delayCost"))}" fill="none" stroke="#13a39a" stroke-width="1.6"/>`;
  g += `<path d="${smooth(L("total"))}" fill="none" stroke="#11262a" stroke-width="2"/>`;
  g += `<line x1="${x(S.hold)}" x2="${x(S.hold)}" y1="${p.t - 4}" y2="${h - p.b}" stroke="#11262a" stroke-dasharray="2 2"/>`;
  g += `<text x="${x(S.hold)}" y="${p.t - 6}" text-anchor="middle" class="lbl" style="font-size:10px">hold ${S.hold} min</text>`;
  g += `<circle cx="${x(S.hold)}" cy="${y(cur.total)}" r="4" fill="#11262a" stroke="#fff" stroke-width="1.5"/>`;
  svg.innerHTML = g;
}

function drawGate() {
  const svg = $("cGate"), w = W(svg), h = Hh(svg), p = { l: 26, r: 12, t: 16, b: 22 };
  const t0 = T0, t1 = T1;
  const cur = CURVE[S.hold], base = CURVE[0];
  const closeOn = STD - dec.doorCloseBefore, close = cur.close;
  const x = lin(t0, t1, p.l, w - p.r), y = lin(0, PAX.length, h - p.b, p.t);
  const xs = (t) => x(Math.min(t1, Math.max(t0, t)));
  const ready = PAX.map((q) => q.ready).sort((a, b) => a - b);
  // step path of passengers who have reached the gate
  const stepTo = (limit) => {
    let d = `M${xs(t0)} ${y(0)}`, n = 0;
    ready.forEach((t) => { if (t <= limit) { d += `H${xs(t).toFixed(1)}V${y(++n).toFixed(1)}`; } });
    return { d: d + `H${xs(limit).toFixed(1)}`, n };
  };
  const made = stepTo(close);
  let g = defs("ga", "#13a39a", "#13a39a", 0.32, 0.04);
  [0, 10, 20, 30].forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2f3"/><text x="${p.l - 5}" y="${y(v) + 3}" text-anchor="end">${v}</text>`));
  for (let t = t0; t <= t1; t += 10) g += `<text x="${x(t)}" y="${h - 6}" text-anchor="middle">${M.fmt(t)}</text>`;
  g += `<path d="${made.d}V${y(0)}Z" fill="url(#ga)"/>`;
  // past solid, projection lighter
  g += `<clipPath id="past"><rect x="0" y="0" width="${xs(S.t)}" height="${h}"/></clipPath><clipPath id="fut"><rect x="${xs(S.t)}" y="0" width="${w}" height="${h}"/></clipPath>`;
  g += `<path d="${made.d}" fill="none" stroke="#0b5b5c" stroke-width="2" clip-path="url(#past)"/>`;
  g += `<path d="${made.d}" fill="none" stroke="#0b5b5c" stroke-width="2" stroke-dasharray="3 3" opacity=".6" clip-path="url(#fut)"/>`;
  // passengers who arrive after the door: they miss
  if (cur.missed) {
    let d = `M${xs(close)} ${y(made.n)}`, n = made.n;
    ready.forEach((t) => { if (t > close) d += `H${xs(t).toFixed(1)}V${y(++n).toFixed(1)}`; });
    g += `<path d="${d}" fill="none" stroke="#ff6b4a" stroke-width="1.8" stroke-dasharray="3 3"/><circle cx="${xs(ready[ready.length - 1])}" cy="${y(PAX.length)}" r="3.5" fill="#ff6b4a"/>`;
    g += `<text x="${xs(close) + 6}" y="${y(made.n) - 6}" style="fill:#ff6b4a;font-weight:600">${cur.missed} left behind</text>`;
  }
  // doors on time
  g += `<line x1="${x(closeOn)}" x2="${x(closeOn)}" y1="${p.t - 8}" y2="${h - p.b}" stroke="#a3afb2" stroke-dasharray="3 3"/>`;
  g += `<text x="${x(closeOn) - 5}" y="${p.t + 2}" text-anchor="end">doors on time ${M.fmt(closeOn)}</text><text x="${x(closeOn) - 5}" y="${p.t + 14}" text-anchor="end" class="lbl">${base.made} on board</text>`;
  if (S.hold) {
    g += `<line x1="${x(close)}" x2="${x(close)}" y1="${p.t - 8}" y2="${h - p.b}" stroke="#11262a" stroke-width="1.5"/>`;
    const right = x(close) > w - 130;
    g += `<text x="${x(close) + (right ? -5 : 5)}" y="${y(PAX.length * 0.38)}" text-anchor="${right ? "end" : "start"}">doors with hold ${M.fmt(close)}</text><text x="${x(close) + (right ? -5 : 5)}" y="${y(PAX.length * 0.38) + 12}" text-anchor="${right ? "end" : "start"}" class="lbl">${cur.made} on board</text>`;
    const saved = cur.made - base.made;
    if (saved > 0) g += `<rect x="${(x(closeOn) + x(close)) / 2 - 30}" y="${y(4) - 9}" width="60" height="17" rx="8" fill="#11262a"/><text x="${(x(closeOn) + x(close)) / 2}" y="${y(4) + 3}" text-anchor="middle" style="fill:#fff;font-weight:600">${saved} saved</text>`;
  }
  // now marker
  g += `<line x1="${xs(S.t)}" x2="${xs(S.t)}" y1="${p.t}" y2="${h - p.b}" stroke="#11262a" opacity=".18"/><rect x="${xs(S.t) - 20}" y="${h - p.b + 3}" width="40" height="16" rx="8" fill="#11262a"/><text x="${xs(S.t)}" y="${h - p.b + 14}" text-anchor="middle" style="fill:#fff;font-weight:600">${M.fmt(S.t)}</text>`;
  svg.innerHTML = g;
  $("cMeta").textContent = `door ${M.fmt(close)} · ${cur.made}/${PAX.length} board`;
}

function drawKnock() {
  const svg = $("cKnock"), w = W(svg), h = Hh(svg), p = { l: 22, r: 6, t: 22, b: 34 };
  const cur = CURVE[S.hold];
  const rows = [{ flight: dec.flight, note: "holds at gate", received: S.hold, delay: S.hold, absorbed: 0 }].concat(cur.chain);
  const hi = Math.max(5, S.hold) * 1.15;
  const y = lin(0, hi, h - p.b, p.t);
  const bw = (w - p.l - p.r) / rows.length;
  let g = "";
  [0, Math.round(hi / 2), Math.round(hi)].forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2f3"/><text x="${p.l - 5}" y="${y(v) + 3}" text-anchor="end">${v}</text>`));
  rows.forEach((r, i) => {
    const cx = p.l + i * bw + bw / 2, b = Math.min(34, bw * 0.42);
    if (i) g += `<rect x="${cx - b / 2}" y="${y(r.received)}" width="${b}" height="${y(0) - y(r.received)}" rx="3" fill="#e3eaeb"/>`;
    g += `<rect class="grow" x="${cx - b / 2}" y="${y(r.delay)}" width="${b}" height="${Math.max(1.5, y(0) - y(r.delay))}" rx="3" fill="${i ? "#11262a" : "#ff6b4a"}"/>`;
    g += `<text x="${cx}" y="${y(Math.max(r.delay, r.received)) - 6}" text-anchor="middle" class="lbl">${r.delay ? "+" + r.delay : "0"}</text>`;
    if (r.absorbed) g += `<text x="${cx + b / 2 + 3}" y="${y(r.received) + 10}" style="font-size:9.5px">−${r.absorbed}</text>`;
    g += `<text x="${cx}" y="${h - 20}" text-anchor="middle" class="lbl" style="font-size:10px">${esc(r.flight)}</text>` + (bw > 84 ? `<text x="${cx}" y="${h - 8}" text-anchor="middle" style="font-size:9.5px">${esc(r.note)}</text>` : "");
  });
  svg.innerHTML = g;
  $("dMeta").textContent = `testing a ${S.hold} min hold`;
}

const prevBoard = {};
function flap(text, len, key) {
  const s = String(text).toUpperCase().padEnd(len, " ").slice(0, len);
  const old = prevBoard[key] || "";
  prevBoard[key] = s;
  return `<span class="flap">${[...s].map((c, i) => `<i class="${old && old[i] !== c ? "f" : ""}" style="animation-delay:${i * 25}ms">${c === " " ? "&nbsp;" : esc(c)}</i>`).join("")}</span>`;
}
function drawBoard() {
  const rows = M.board(D, S.t, S.hold, 30);
  $("board").innerHTML = rows.map((r, i) => `<tr class="${r.me ? "me" : ""}"><td>${flap(r.time, 5, i + "t")}</td><td>${flap(r.flight.replace(" ", ""), 5, i + "f")}</td><td>${flap(r.city, 8, i + "c")}</td><td>${flap(r.gate, 3, i + "g")}</td><td>${flap(r.status.replace("FINAL CALL", "LAST CALL"), 9, i + "s")}</td><td>${flap(r.inMin > 0 ? r.inMin + " MIN" : "—", 6, i + "m")}</td></tr>`).join("");
}

function drawOps() {
  drawKpis(); drawPass(); drawGate(); drawKnock(); drawBoard(); drawClock();
}
function drawClock() {
  $("sClock").textContent = M.fmt(S.t);
  $("tlT").textContent = M.fmt(S.t);
  $("tlLive").textContent = Math.abs(S.t - M.toMin(D.now)) < 0.5 ? "LIVE" : S.t < M.toMin(D.now) ? "REPLAY" : "PLAN";
  $("scrub").value = S.t;
}

/* controls */
function applyHold(h) { S.hold = h; if (scene) scene.setHold(S.hold); drawOps(); if (copilot) copilot.holdChanged(); }
$("hold").addEventListener("input", (e) => { applyHold(+e.target.value); if ($("v-how").classList.contains("on")) drawHow(); });
$("useBest").addEventListener("click", () => applyHold(BEST.hold));
$("scrub").min = T0; $("scrub").max = T1; $("scrub").step = 0.5;
$("scrub").addEventListener("input", (e) => { stop(); setTime(+e.target.value); });
function setTime(t) {
  S.t = Math.min(T1, Math.max(T0, t));
  if (scene) scene.setTime(S.t);
}
function stop() { S.playing = false; $("play").textContent = "▶ Play the plan"; }
$("play").addEventListener("click", () => {
  if (S.playing) return stop();
  if (S.t >= T1 - 0.5) setTime(T0);
  S.playing = true;
  $("play").textContent = "❚❚ Pause";
});
document.querySelectorAll(".cams [data-cam]").forEach((b) => b.addEventListener("click", () => {
  S.cam = b.dataset.cam;
  document.querySelectorAll(".cams [data-cam]").forEach((x) => x.setAttribute("aria-pressed", x === b));
  if (scene) scene.view(S.cam);
}));
$("aiPlay").addEventListener("click", () => $("play").click());
$("zIn").addEventListener("click", () => scene && scene.zoom(0.8));
$("zOut").addEventListener("click", () => scene && scene.zoom(1.25));
$("reset").addEventListener("click", () => {
  document.querySelectorAll(".cams [data-cam]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.cam === "3d"));
  if (scene) scene.reset();
  stop(); setTime(M.toMin(D.now)); S.hold = BEST.hold; if (scene) scene.setHold(S.hold);
  drawOps();
});

let lastTick = performance.now(), lastQ = -1;
function tick(now) {
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  if (S.playing) { setTime(S.t + dt * 1.5); if (S.t >= T1) stop(); }
  const q = Math.floor(S.t * 2);
  if (q !== lastQ) {
    lastQ = q;
    drawClock();
    if ($("v-operations").classList.contains("on")) { drawGate(); drawBoard(); drawKpis(); }
    if (copilot) copilot.tick();
    $("aiPlay").textContent = S.playing ? "❚❚ Pause" : "▶ Play";
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* =========================================================
   OVERVIEW
   ========================================================= */
function seg(id, key, fn) {
  $(id).querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    S[key] = b.dataset.v;
    $(id).querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    fn();
  }));
}
seg("fPeriod", "period", () => drawOverview());
seg("fAir", "air", () => drawOverview());
seg("aAir", "aAir", () => drawAnalytics());

function drawOverview() {
  const O = M.overview(D, S.period, S.air);
  const s = O.series, L = s.map((r) => r.label), today = S.period === "today";
  $("oRange").textContent = O.range;
  const ot = s.map((r) => r.onTime);
  const avgOt = sum(ot) / ot.length;
  $("oOt").innerHTML = `${avgOt.toFixed(1)}%<small>${today ? "by hour, today" : "average"}</small>`;
  lineChart($("oOtC"), ot, L, { target: D.history.target, min: Math.min(80, ...ot), max: 100, fmt: (v) => Math.round(v) + "%", marks: s.map((r, i) => (r.weather ? { i, label: r.weather } : null)).filter(Boolean) });
  const mc = s.map((r) => r.missed);
  $("oMc").innerHTML = `${sum(mc).toLocaleString("en-US")}<small>passengers</small>`;
  barChart($("oMcC"), mc, L, { color: (i) => (s[i].weather ? "#ff6b4a" : s[i].today ? "#11262a" : "#ffb19f"), note: (i) => s[i].weather });
  const st = s.map((r) => r.stands);
  $("oSt").innerHTML = `${(sum(st) / st.length).toFixed(1)}<small>/ 30 on average</small>`;
  barChart($("oStC"), st, L, { max: 30, fmt: (v) => Math.round(v), color: (i) => (s[i].today ? "#ff6b4a" : "#1d8f87") });
  const dp = s.map((r) => r.deps);
  $("oDpS").textContent = today ? "per hour, flown and still to fly" : "per day";
  $("oDp").innerHTML = `${Math.round(sum(dp)).toLocaleString("en-US")}<small>${today ? "scheduled today" : "flights"}</small>`;
  barChart($("oDpC"), dp, L, { fmt: (v) => Math.round(v), color: (i) => (today ? (s[i].past ? "#0b5b5c" : "#cfe6e3") : s[i].today ? "#ff6b4a" : "#0b5b5c") });
  // by satellite
  $("oBySat").innerHTML = O.bySat.map((b) => {
    const low = b.onTime < D.history.target;
    return `<div class="sbar"><span class="sb${low ? " hot" : ""}" style="${low ? "" : ""}">${esc(b.sat)}</span><div class="tr"><i class="${low ? "low" : ""}" style="width:${((b.onTime - 75) / 25) * 100}%"></i><b style="left:${((D.history.target - 75) / 25) * 100}%"></b></div><em>${b.onTime.toFixed(1)}%</em></div>`;
  }).join("") + `<div class="mini" style="margin-top:8px">bar starts at 75% · line marks the 90% target</div>`;
  // transfers
  const tr = s.map((r) => r.transfers);
  $("oTr").innerHTML = `${sum(tr).toLocaleString("en-US")}<small>transfer passengers</small>`;
  lineChart($("oTrC"), tr, L, { min: 0, color: "#13a39a", ref: today ? O.priorTransfers / 17 : O.priorTransfers, fmt: k1, marks: !today && s[s.length - 1].today ? [{ i: s.length - 1, label: "today so far" }] : [] });
  // matrix
  const ids = D.satellites.map((x) => x.id);
  const mx = Math.max(...O.transfers.flat());
  $("oMx").innerHTML = `<span></span>${ids.map((i) => `<span>${i}</span>`).join("")}` + O.transfers.map((row, r) => `<span>${ids[r]}</span>` + row.map((v, c) => {
    if (r === c) return `<span style="background:#f4f6f7">·</span>`;
    const k = v / mx;
    return `<span class="${k > 0.45 ? "c" : ""}" style="background:color-mix(in srgb,#0b5b5c ${Math.round(12 + k * 88)}%,#eef6f5)" title="${ids[r]} ← ${ids[c]}: ${v.toLocaleString("en-US")}">${k1(v)}</span>`;
  }).join("")).join("");
  drawMap();
}

function drawMap() {
  const svg = $("map"), cx = 380, cy = 280, K = 3.55;
  const P = (x, z) => [cx + x * K, cy + z * K];
  const R = 30, TO = 11, STAND = 9.6, HUB = 3.4, TAXI = 52;
  const O = M.overview(D, "month", "all");
  const low = new Set(O.bySat.filter((b) => b.onTime < D.history.target).map((b) => b.sat));
  const rad = (d) => (d * Math.PI) / 180;
  const plane = "M0,-9 L1.4,-6 L1.4,-2 L8,2 L8,3.6 L1.4,2 L1.2,6 L3.6,8 L3.6,9 L0,8.2 L-3.6,9 L-3.6,8 L-1.2,6 L-1.4,2 L-8,3.6 L-8,2 L-1.4,-2 L-1.4,-6 Z";
  let g = `<defs><radialGradient id="hC"><stop offset="0" stop-color="#ff6b4a" stop-opacity=".45"/><stop offset="1" stop-color="#ff6b4a" stop-opacity="0"/></radialGradient><radialGradient id="hS"><stop offset="0" stop-color="#e6b35a" stop-opacity=".45"/><stop offset="1" stop-color="#e6b35a" stop-opacity="0"/></radialGradient><linearGradient id="cp" x1="0" x2="1"><stop offset="0" stop-color="#13a39a"/><stop offset="1" stop-color="#ff6b4a"/></linearGradient></defs>`;
  g += `<rect x="0" y="0" width="760" height="560" rx="16" fill="#f6f8f9"/>`;
  [-1, 1].forEach((sd) => {
    const [rx] = P(sd * 92, 0);
    g += `<rect x="${rx - 17}" y="14" width="34" height="532" rx="4" fill="#e5eaec"/><line x1="${rx}" x2="${rx}" y1="24" y2="536" stroke="#fff" stroke-width="1.5" stroke-dasharray="10 8"/>`;
    [-24, 24].forEach((z) => { const [, zy] = P(0, z); g += `<rect x="${sd < 0 ? rx + 17 : cx + TAXI * K}" y="${zy - 8}" width="${Math.abs(rx - cx) - TAXI * K - 17}" height="16" fill="#e9eef0"/>`; });
  });
  g += `<rect x="${cx - 60}" y="34" width="44" height="40" fill="#fff" stroke="#d6dde0"/><text x="${cx - 38}" y="58" text-anchor="middle">P1</text><rect x="${cx + 16}" y="34" width="44" height="40" fill="#fff" stroke="#d6dde0"/><text x="${cx + 38}" y="58" text-anchor="middle">P2</text>`;
  g += `<circle cx="${cx}" cy="${cy}" r="${TAXI * K}" fill="none" stroke="#e7ecee" stroke-width="22"/><circle cx="${cx}" cy="${cy}" r="${TAXI * K}" fill="none" stroke="#ff8a6e" stroke-opacity=".45" stroke-width="1.2" stroke-dasharray="6 5"/>`;
  g += `<circle cx="${cx}" cy="${cy}" r="${(TAXI - 3) * K}" fill="#fbfcfc"/>`;
  // halos
  D.satellites.forEach((s) => {
    const a = rad(SAT_ANGLE[s.id]), [x, y] = P(Math.cos(a) * R, Math.sin(a) * R);
    if (s.id === dec.satellite) g += `<circle cx="${x}" cy="${y}" r="58" fill="url(#hC)"/>`;
    else if (low.has(s.id)) g += `<circle cx="${x}" cy="${y}" r="52" fill="url(#hS)"/>`;
  });
  // piers and terminal
  D.satellites.forEach((s) => {
    const a = rad(SAT_ANGLE[s.id]);
    const [x1, y1] = P(Math.cos(a) * TO, Math.sin(a) * TO), [x2, y2] = P(Math.cos(a) * (R - HUB), Math.sin(a) * (R - HUB));
    g += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#d9e0e2" stroke-width="7" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
  });
  g += `<circle cx="${cx}" cy="${cy}" r="${TO * K}" fill="#fff" stroke="#c9d2d5" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="${6.5 * K}" fill="#f1f4f5" stroke="#c9d2d5"/>`;
  // connecting path: inbound satellites → terminal → B
  const B = rad(SAT_ANGLE[dec.satellite]);
  D.inbound.forEach((f) => {
    const a = rad(SAT_ANGLE[f.satellite]);
    const pts = [P(Math.cos(a) * (R - HUB), Math.sin(a) * (R - HUB)), P(Math.cos(a) * 8.7, Math.sin(a) * 8.7)];
    let da = B - a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let i = 1; i <= 8; i++) pts.push(P(Math.cos(a + (da * i) / 8) * 8.7, Math.sin(a + (da * i) / 8) * 8.7));
    pts.push(P(Math.cos(B) * (R - HUB), Math.sin(B) * (R - HUB)));
    g += `<path d="${pathOf(pts)}" fill="none" stroke="url(#cp)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`;
  });
  const [lx, ly] = P(Math.cos(B) * 19, Math.sin(B) * 19);
  g += `<rect x="${lx - 48}" y="${ly - 11}" width="96" height="22" rx="11" fill="url(#cp)"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" style="fill:#fff;font:600 11px Manrope">${PAX.length} to ${esc(dec.flight)}</text>`;
  // satellites and aircraft
  D.satellites.forEach((s) => {
    const a = rad(SAT_ANGLE[s.id]), sx = Math.cos(a) * R, sz = Math.sin(a) * R;
    [-64, -32, 0, 32, 64].forEach((o, k) => {
      const b = a + rad(o), px = sx + Math.cos(b) * STAND, pz = sz + Math.sin(b) * STAND;
      const [x, y] = P(px, pz), st = s.stands[k];
      const [nx, ny] = P(sx + Math.cos(b) * (STAND + 5.6), sz + Math.sin(b) * (STAND + 5.6));
      g += `<text x="${nx}" y="${ny + 3}" text-anchor="middle" style="font-size:9px;fill:#a3afb2">${st ? st.no : ""}</text>`;
      if (!st) return;
      const rot = (Math.atan2(-Math.sin(b), -Math.cos(b)) * 180) / Math.PI + 90;
      g += `<path d="${plane}" transform="translate(${x} ${y}) rotate(${rot}) scale(1.35)" fill="${STATUS_COLOR[st.status]}"><title>${esc(st.flight)} · stand ${st.no} · ${st.status}</title></path>`;
    });
    const [x, y] = P(sx, sz);
    g += `<circle cx="${x}" cy="${y}" r="13" fill="#fff" stroke="${s.id === dec.satellite ? "#ff6b4a" : "#0b5b5c"}" stroke-width="2.5"/><text x="${x}" y="${y + 4}" text-anchor="middle" style="font:800 12px Manrope;fill:#11262a">${s.id}</text>`;
  });
  // flight labels and taxiing traffic
  D.inbound.forEach((f) => {
    const s = D.satellites.find((x) => x.id === f.satellite), k = s.stands.findIndex((x) => x && x.flight === f.flight);
    const a = rad(SAT_ANGLE[f.satellite] + [-64, -32, 0, 32, 64][k]), sa = rad(SAT_ANGLE[f.satellite]);
    const [x, y] = P(Math.cos(sa) * R + Math.cos(a) * (STAND + 12), Math.sin(sa) * R + Math.sin(a) * (STAND + 12));
    g += `<text x="${x}" y="${y}" text-anchor="middle" style="font:600 10px 'JetBrains Mono';fill:#11262a">${esc(f.flight)}</text>`;
  });
  [[-20, "AU"], [200, "TV"]].forEach(([deg]) => {
    const a = rad(deg), [x, y] = P(Math.cos(a) * (TAXI + 0.5), Math.sin(a) * (TAXI + 0.5));
    g += `<path d="${plane}" transform="translate(${x} ${y}) rotate(${deg + 180}) scale(1.3)" fill="#3b4b4e"/>`;
  });
  const hold = D.satellites.find((s) => s.id === dec.satellite);
  g += `<text x="${P(Math.cos(B) * 49.5, Math.sin(B) * 49.5)[0] - 40}" y="${P(Math.cos(B) * 49.5, Math.sin(B) * 49.5)[1] + 16}" text-anchor="middle" style="fill:#ff6b4a;font:600 10px 'JetBrains Mono'">${esc(dec.flight)} hold ${S.hold} min</text>`;
  g += `<line x1="640" x2="${640 + 10 * K * 2.8}" y1="535" y2="535" stroke="#11262a"/><text x="${640 + 5 * K * 2.8}" y="528" text-anchor="middle">100 m</text>`;
  svg.innerHTML = g;
  const air = M.airside(D);
  $("mapSub").textContent = `${M.fmt(S.t)} · ${air.inUse} of ${air.total} stands · 2 taxiing · ${hold.id}${hold.stands[2].no} holding`;
}

/* =========================================================
   ANALYTICS
   ========================================================= */
function todayHold() { const b = CURVE[S.hold]; return { atRisk: PAX.length, hold: S.hold, made: b.made, net: CURVE[0].total - b.total }; }
function drawAnalytics() {
  const A = M.analytics(D, S.aAir, todayHold());
  $("aRange").textContent = A.range;
  $("aPct").textContent = Math.round(A.inheritedPct) + "%";
  const mx = Math.max(...A.causes.map((c) => c.share));
  $("aCauses").innerHTML = A.causes.map((c) => `<div class="cause"><span>${esc(c.cause)}<small>${c.minutes.toLocaleString("en-US")} min</small></span><div class="tr"><i style="left:0;width:${(c.share / mx) * 100}%;background:${c.inherited ? "linear-gradient(90deg,#ffb19f,#ff6b4a)" : "linear-gradient(90deg,#1d8f87,#0b5b5c)"}"></i></div><em>${c.share.toFixed(1)}%</em></div>`).join("");
  // what a delay passes on
  {
    const svg = $("aPass"), w = W(svg), h = Hh(svg), p = { l: 8, r: 30, t: 14, b: 44 };
    const n = A.passOn.length, bw = (w - p.l - p.r) / n, y = lin(0, 100, h - p.b, p.t);
    const chain = [S.hold].concat(CURVE[S.hold].chain.map((c) => c.delay));
    const todayPct = chain.map((d) => (S.hold ? (d / S.hold) * 100 : 0)).slice(0, n);
    let g = "";
    [0, 50, 100].forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2f3"/><text x="${w - 4}" y="${y(v) + 3}" text-anchor="end">${v}%</text>`));
    A.passOn.forEach((v, i) => {
      const x0 = p.l + i * bw + bw * 0.2, b = bw * 0.6;
      if (i) { const prev = A.passOn[i - 1]; g += `<rect x="${x0}" y="${y(prev)}" width="${b}" height="${y(v) - y(prev)}" fill="none" stroke="#a3afb2" stroke-dasharray="3 3" rx="2"/>`; }
      g += `<rect class="grow" style="animation-delay:${i * 90}ms" x="${x0}" y="${y(v)}" width="${b}" height="${y(0) - y(v)}" rx="3" fill="${i ? "#ff8a6e" : "#0b5b5c"}"/>`;
      g += `<text x="${x0 + b / 2}" y="${h - 30}" text-anchor="middle">${i ? "+" + i : "Start"}</text><text x="${x0 + b / 2}" y="${h - 17}" text-anchor="middle" class="lbl">${v}%</text><text x="${x0 + b / 2}" y="${h - 4}" text-anchor="middle" style="fill:#f4a340">● ${A.passOnMinutes[i]} min</text>`;
    });
    const tp = todayPct.map((v, i) => [p.l + i * bw + bw / 2, y(v)]);
    g += `<path d="${pathOf(tp)}" fill="none" stroke="#f4a340" stroke-width="2" stroke-dasharray="4 3"/>` + tp.map((q) => `<circle cx="${q[0]}" cy="${q[1]}" r="3.5" fill="#f4a340"/>`).join("");
    svg.innerHTML = g;
    const c = CURVE[S.hold].chain.map((x) => x.delay);
    $("aPassNote").innerHTML = S.hold ? `Today, holding <b>${esc(dec.flight)}</b> for ${S.hold} min passes ${c[0]} min to its next rotation, then ${c[1]}, then ${c[2] ? c[2] : "none"}.` : `Today, ${esc(dec.flight)} leaves on time, so nothing passes on.`;
  }
  // holding stats + scatter
  const groups = A.groups;
  $("aStats").innerHTML = `<div><b>${A.totals.holds}</b><span>holds, with today</span></div><div><b>${eur(A.totals.saved)}</b><span>saved, net</span></div><div><b>${Math.min(...groups.map((g) => g.lo))} to ${Math.max(...groups.map((g) => g.hi))}</b><span>min, longer when more are at risk</span></div>`;
  {
    const svg = $("aScatter"), w = W(svg), h = Hh(svg), p = { l: 8, r: 34, t: 12, b: 20 };
    const nets = A.holds.map((q) => q.net);
    const lo = Math.min(0, ...nets) * 1.1, hi = Math.max(...nets) * 1.12;
    const x = lin(0, 30, p.l, w - p.r), y = lin(lo, hi, h - p.b, p.t);
    const col = (q) => (q.atRisk < 15 ? "#9fd3cd" : q.atRisk <= 30 ? "#1d8f87" : "#0b5b5c");
    let g = "";
    [0, hi / 2, hi].concat(lo < -hi * 0.15 ? [lo] : []).forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? "#cfd7da" : "#eef2f3"}"/><text x="${w - 2}" y="${y(v) + 3}" text-anchor="end">${v === 0 ? "€0" : (v < 0 ? "−" : "") + "€" + k1(Math.abs(v))}</text>`));
    [0, 10, 20, 30].forEach((m) => (g += `<text x="${x(m)}" y="${h - 5}" text-anchor="middle">${m}${m === 30 ? " min" : ""}</text>`));
    // expected net by group: smoothed average
    [[(q) => q.atRisk < 15, "#9fd3cd"], [(q) => q.atRisk >= 15 && q.atRisk <= 30, "#1d8f87"], [(q) => q.atRisk > 30, "#0b5b5c"]].forEach(([test, c]) => {
      const pts = [];
      for (let m = 2; m <= 28; m += 2) {
        const near = A.holds.filter((q) => test(q) && !q.today).map((q) => ({ wgt: Math.exp(-(((q.hold - m) / 5) ** 2)), net: q.net }));
        const ws = sum(near.map((n) => n.wgt));
        if (ws > 0.4) pts.push([x(m), y(sum(near.map((n) => n.wgt * n.net)) / ws)]);
      }
      if (pts.length > 2) g += `<path d="${smooth(pts)}" fill="none" stroke="${c}" stroke-width="2"/>`;
    });
    A.holds.filter((q) => !q.today).forEach((q) => (g += `<circle cx="${x(q.hold)}" cy="${y(q.net)}" r="${2 + q.atRisk / 9}" fill="${col(q)}" fill-opacity=".55"><title>${esc(q.day)} · hold ${q.hold} min · ${q.atRisk} at risk · net ${eur(q.net)}</title></circle>`));
    const t = A.holds.find((q) => q.today);
    if (t) {
      const tx = x(t.hold), ty = y(t.net), bx = Math.min(w - p.r - 150, Math.max(p.l, tx - 75));
      g += `<rect x="${bx}" y="${p.t}" width="150" height="44" rx="8" fill="#fff" stroke="#e7ecee"/><text x="${bx + 10}" y="${p.t + 14}" class="lbl">Today, ${esc(dec.flight)} · ${t.hold} min</text><text x="${bx + 10}" y="${p.t + 27}">${t.saved} of ${t.atRisk} connect · ${t.net >= 0 ? "+" : ""}${eur(t.net)}</text><text x="${bx + 10}" y="${p.t + 39}" style="font-size:9.5px">${eur(CURVE[0].total)} → ${eur(CURVE[S.hold].total)}</text>`;
      g += `<line x1="${tx}" x2="${tx}" y1="${p.t + 44}" y2="${ty - 7}" stroke="#f4a340"/><circle cx="${tx}" cy="${ty}" r="7" fill="#f4a340" stroke="#fff" stroke-width="2"/>`;
    }
    svg.innerHTML = g;
  }
  $("aSweet").innerHTML = groups.map((g) => `<div class="sweet"><span>${esc(g.label)}</span><div class="tr"><i style="left:${(g.lo / 30) * 100}%;width:${Math.max(12, ((g.hi - g.lo) / 30) * 100)}%">${g.lo} to ${g.hi} min</i></div></div>`).join("");
  $("aNet").textContent = `net = connections saved × ${eur(dec.costs.missedPerPax)} − hold minutes × ${eur(dec.costs.delayPerMin)} − knock-on minutes × ${eur(dec.costs.knockOnPerMin)}`;
  // heatmap
  {
    let worst = { v: 101 };
    A.heat.forEach((r, i) => r.hours.forEach((v, j) => { if (v < worst.v) worst = { v, i, j }; }));
    let g = `<span class="h"></span>` + A.HOURS.map((hr) => `<span class="h">${hr % 2 === 0 ? String(hr).padStart(2, "0") : ""}</span>`).join("") + `<span class="h">all day</span>`;
    A.heat.forEach((r, i) => {
      g += `<span><i class="sb${r.all < D.history.target ? " hot" : ""}" style="font-style:normal">${esc(r.sat)}</i></span>`;
      r.hours.forEach((v, j) => {
        const k = Math.max(0, Math.min(1, (95 - v) / 13));
        g += `<span class="${worst.i === i && worst.j === j ? "on" : ""}" style="background:color-mix(in srgb,#0b5b5c ${Math.round(8 + k * 92)}%,#f2f8f7);color:${k > 0.5 ? "#fff" : "#11262a"}" title="${esc(r.sat)} · ${A.HOURS[j]}:00 · ${v.toFixed(1)}%">${Math.round(v)}</span>`;
      });
      g += `<span style="font-weight:600;justify-content:end">${r.all.toFixed(1)}%</span>`;
    });
    $("aHeat").innerHTML = g;
  }
  // daily missed + holds
  {
    const svg = $("aDaily"), w = W(svg), h = Hh(svg), p = { l: 6, r: 34, t: 16, gap: 26, b: 18 };
    const d = A.daily, n = d.length, bw = (w - p.l - p.r) / n;
    const hTop = (h - p.t - p.gap - p.b) * 0.58, hBot = h - p.t - p.gap - p.b - hTop;
    const mM = Math.max(...d.map((x) => x.missed)), mH = Math.max(1, ...d.map((x) => x.holds));
    const avgM = sum(d.map((x) => x.missed)) / n, avgH = sum(d.map((x) => x.holds)) / n;
    let g = `<text x="${p.l}" y="10" class="lbl" style="font-size:10.5px">Missed connections</text><text x="${w - 2}" y="10" text-anchor="end">${Math.round(avgM)} a day</text>`;
    const y0 = p.t + hTop;
    d.forEach((x, i) => {
      const bh = (x.missed / mM) * hTop * 0.8;
      g += `<rect class="grow" style="animation-delay:${i * 10}ms" x="${p.l + i * bw + bw * 0.15}" y="${y0 - bh}" width="${bw * 0.7}" height="${bh}" rx="1.5" fill="${x.today ? "#ff6b4a" : x.weather ? "#0b5b5c" : "#7cc3bb"}"><title>${esc(x.label)}: ${x.missed}</title></rect>`;
      if (x.weather) g += `<text x="${p.l + i * bw + bw / 2}" y="${y0 - bh - 4}" text-anchor="middle" style="fill:#0b5b5c">${esc(x.weather)}</text>`;
    });
    const y1 = y0 + p.gap;
    g += `<text x="${p.l}" y="${y1 - 6}" class="lbl" style="font-size:10.5px">Holds</text><text x="${w - 2}" y="${y1 - 6}" text-anchor="end">${avgH.toFixed(1)} a day</text>`;
    d.forEach((x, i) => {
      const bh = (x.holds / mH) * hBot;
      g += `<rect class="grow" x="${p.l + i * bw + bw * 0.15}" y="${y1 + hBot - bh}" width="${bw * 0.7}" height="${bh}" rx="1.5" fill="${x.today ? "#ff6b4a" : "#1d8f87"}"><title>${esc(x.label)}: ${x.holds} holds</title></rect>`;
    });
    [0, 7, 14, 21, n - 1].forEach((i) => (g += `<text x="${p.l + i * bw + bw / 2}" y="${h - 3}" text-anchor="middle" ${i === n - 1 ? 'class="lbl"' : ""}>${i === n - 1 ? "Today" : esc(d[i].label)}</text>`));
    svg.innerHTML = g;
  }
}

/* =========================================================
   HOW IT WORKS
   ========================================================= */
function drawHow() {
  const none = CURVE[0];
  $("wTitle").textContent = `Why hold for ${BEST.hold} minutes?`;
  $("wMin").textContent = eur(dec.costs.delayPerMin);
  $("wMinS").textContent = `Crew, fuel, airport fees and care for the ${dec.onboard} people already on board. Once the next turnaround runs out of spare time, the aircraft's later flights leave late too, at ${eur(dec.costs.knockOnPerMin)} a minute each.`;
  $("wPax").textContent = eur(dec.costs.missedPerPax);
  $("wBest").textContent = BEST.hold + " minutes";
  $("wBestS").textContent = `${BEST.made} of ${PAX.length} passengers make it for ${eur(BEST.total)}, against ${eur(none.total)} if the door closes on time.`;
  $("wFormula").textContent =
`door closes  = ${dec.std} − ${dec.doorCloseBefore} min + hold
missed       = connecting passengers who reach the gate after the door closes
delay cost   = hold × ${eur(dec.costs.delayPerMin)} + later flights' late minutes × ${eur(dec.costs.knockOnPerMin)}
total        = delay cost + missed × ${eur(dec.costs.missedPerPax)}   → pick the hold with the lowest total`;
  const svg = $("wMarg"), w = W(svg), h = Hh(svg), p = { l: 52, r: 8, t: 12, b: 24 };
  const rows = CURVE.slice(1).map((c, i) => ({ m: c.hold, value: (c.made - CURVE[i].made) * dec.costs.missedPerPax, cost: c.delayCost - CURVE[i].delayCost }));
  const max = Math.max(...rows.map((r) => Math.max(r.value, r.cost))) * 1.1;
  const bw = (w - p.l - p.r) / rows.length, y = lin(0, max, h - p.b, p.t);
  let g = "";
  [0, max / 2, max].forEach((v) => (g += `<line x1="${p.l}" x2="${w - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2f3"/><text x="${p.l - 6}" y="${y(v) + 3}" text-anchor="end">${eur(v)}</text>`));
  rows.forEach((r, i) => {
    const x0 = p.l + i * bw, b = Math.max(2, bw / 2 - 1.5);
    g += `<rect class="grow" x="${x0 + 1}" y="${y(r.value)}" width="${b}" height="${y(0) - y(r.value)}" rx="2" fill="#ff6b4a"><title>Minute ${r.m}: saves ${eur(r.value)}</title></rect>`;
    g += `<rect class="grow" x="${x0 + 2 + b}" y="${y(r.cost)}" width="${b}" height="${y(0) - y(r.cost)}" rx="2" fill="#1d8f87"><title>Minute ${r.m}: costs ${eur(r.cost)}</title></rect>`;
    if (r.m % 5 === 0) g += `<text x="${x0 + bw / 2}" y="${h - 6}" text-anchor="middle">${r.m} min</text>`;
  });
  const bx = p.l + (BEST.hold - 0.5) * bw;
  g += `<line x1="${bx}" x2="${bx}" y1="${p.t}" y2="${h - p.b}" stroke="#11262a" stroke-dasharray="4 3"/><text x="${bx + 6}" y="${p.t + 10}" class="lbl">best: ${BEST.hold} min</text>`;
  svg.innerHTML = g;
}

/* =========================================================
   resize + start
   ========================================================= */
const roCharts = new ResizeObserver(() => {
  if ($("v-operations").classList.contains("on")) { drawPass(); drawGate(); drawKnock(); }
  if ($("v-overview").classList.contains("on")) drawOverview();
  if ($("v-analytics").classList.contains("on")) drawAnalytics();
  if ($("v-how").classList.contains("on")) drawHow();
});
roCharts.observe(document.body);

const copilot = initCopilot({ D, M, CURVE, BEST, PAX, getState: () => S, setHold: (h) => applyHold(h) });
setTime(S.t);
route();

try {
  THREE = await import("three");
  ({ OrbitControls: Orbit } = await import("three/addons/controls/OrbitControls.js"));
  const { createAirport } = await import("./scene.js");
  scene = createAirport(THREE, Orbit, $("gl"), $("ovl"), { data: D, model: M, mode: "ops" });
  scene.setHold(S.hold);
  scene.setTime(S.t);
  window.__ensure2 = () => {
    if (scene2) return;
    scene2 = createAirport(THREE, Orbit, $("gl2"), $("ovl2"), { data: D, model: M, mode: "analytics", analytics: M.analytics(D, "all", null) });
  };
  if ($("v-analytics").classList.contains("on")) ensureScene2();
} catch (err) {
  console.warn(err);
  $("gl").innerHTML = '<p style="padding:200px 24px;text-align:center;color:#6b7b7f">The 3D airport could not load (no connection to the 3D library). Every number on the page still works.</p>';
}
function ensureScene2() { if (window.__ensure2) window.__ensure2(); }
