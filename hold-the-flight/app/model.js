/*
  Hold the Flight — the model. Pure functions, no drawing.
  Works in the browser (window.HPU_MODEL) and in Node (require).

  Decision in one line:
    total cost of holding H minutes = cost of the delay + cost of the passengers who still miss.
  The best hold is the H with the lowest total.

  History: a seeded generator turns data.history into 4 weeks of believable, repeatable numbers
  for the Overview and Analytics views. Same seed, same past, for everyone.
*/
(function (root) {
  function toMin(hhmm) { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; }
  function fmt(min) {
    const m = ((Math.round(min) % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  }
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const sum = (a) => a.reduce((s, x) => s + x, 0);

  /* ---------------- the decision ---------------- */

  function passengers(data) {
    const r = rng(322);
    const list = [];
    data.inbound.forEach((f, fi) => {
      for (let i = 0; i < f.pax; i++) {
        const deboard = f.deboard[0] + r() * (f.deboard[1] - f.deboard[0]);
        const slow = r() < 0.1 ? 4 + r() * 6 : 0;       // families, wheelchairs, lost in duty free
        const walk = f.walk[0] + r() * (f.walk[1] - f.walk[0]) + slow;
        const leave = toMin(f.eta) + deboard;
        list.push({ id: fi * 100 + i, inbound: fi, from: f.satellite, leave, walk, ready: leave + walk });
      }
    });
    return list;
  }

  function knockOn(data, hold) {
    let d = hold;
    return data.rotations.map((rot) => {
      const received = d;
      d = Math.max(0, d - rot.slack);
      return { flight: rot.flight, route: rot.route, note: rot.note, received, delay: d, absorbed: received - d };
    });
  }

  function evaluate(data, hold, pax) {
    pax = pax || passengers(data);
    const dec = data.decision;
    const close = toMin(dec.std) - dec.doorCloseBefore + hold;
    const made = pax.filter((p) => p.ready <= close).length;
    const missed = pax.length - made;
    const chain = knockOn(data, hold);
    const knockMin = sum(chain.map((c) => c.delay));
    const delayCost = hold * dec.costs.delayPerMin + knockMin * dec.costs.knockOnPerMin;
    const missedCost = missed * dec.costs.missedPerPax;
    return { hold, close, made, missed, delayCost, missedCost, total: delayCost + missedCost, chain };
  }

  function curve(data, pax) {
    pax = pax || passengers(data);
    const out = [];
    for (let h = 0; h <= data.decision.maxHold; h++) out.push(evaluate(data, h, pax));
    return out;
  }
  function best(data, pax) { return curve(data, pax).reduce((a, b) => (b.total < a.total ? b : a)); }

  // Where each connecting passenger is at a given minute
  function paxState(p, t, close) {
    if (t > close && p.ready > close) return "missed";   // door already shut: cannot make it any more
    if (t < p.leave) return "onboard";          // still on the inbound plane
    if (t < p.ready) return "walking";
    return p.ready <= close ? "boarded" : "missed";
  }

  /* ---------------- airside right now ---------------- */

  function airside(data) {
    const stands = [];
    data.satellites.forEach((s) => s.stands.forEach((st, k) => stands.push({ sat: s.id, slot: k, ...(st || {}), empty: !st })));
    const used = stands.filter((s) => !s.empty);
    return { stands, inUse: used.length, total: stands.length };
  }

  function nextDeparture(data, satId, t) {
    const f = data.departures.find((d) => d.gate[0] === satId && toMin(d.time) >= t);
    return f ? f.time : "—";
  }

  // Departures board for the next window minutes, with live status
  function board(data, t, hold, window) {
    window = window || 30;
    const dec = data.decision;
    return data.departures
      .map((d) => {
        const me = d.flight === dec.flight;
        const dep = toMin(d.time) + (me ? hold : 0);
        const inMin = Math.round(dep - t);
        let status = inMin <= 0 ? "DEPARTED" : inMin <= 10 ? "FINAL CALL" : inMin <= 30 ? "BOARDING" : "ON TIME";
        if (me && hold > 0 && inMin > 0) status = "HOLD +" + hold;
        return { ...d, time: fmt(dep), me, inMin, status };
      })
      .sort((a, b) => a.inMin - b.inMin)
      .filter((d) => d.inMin > -3 && d.inMin <= window + 25)
      .slice(0, 7);
  }

  /* ---------------- 4 weeks of history ---------------- */

  const HOURS = [];
  for (let h = 6; h <= 22; h++) HOURS.push(h);
  const peak = (h) => Math.exp(-(((h - 9) / 2.2) ** 2)) + 0.8 * Math.exp(-(((h - 18) / 2.6) ** 2));

  function addDays(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt;
  }
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayLabel = (dt) => dt.getUTCDate() + " " + MON[dt.getUTCMonth()];
  const dayLong = (dt) => WD[dt.getUTCDay()] + " " + dt.getUTCDate() + " " + MON[dt.getUTCMonth()] + " " + dt.getUTCFullYear();

  let cache = null;
  function history(data) {
    if (cache && cache.data === data) return cache.h;
    const H = data.history, r = rng(H.seed);
    const satIds = data.satellites.map((s) => s.id);
    const days = [];
    for (let i = H.days - 1; i >= 0; i--) {
      const dt = addDays(H.lastDay, -i);
      const weather = H.weatherDays.find((w) => w.daysAgo === i);
      const wkend = dt.getUTCDay() === 5 || dt.getUTCDay() === 6;
      const shock = weather ? 9 + r() * 4 : 0;
      // on-time % per satellite per hour
      const grid = {};
      satIds.forEach((s) => {
        grid[s] = HOURS.map((h) => {
          const v = H.satelliteBase[s] + 2.2 - peak(h) * 4.2 - (wkend ? 1 : 0) - shock * (h > 7 && h < 15 ? 1 : 0.4) + (r() - 0.5) * 3;
          return Math.max(62, Math.min(99, v));
        });
      });
      const perHour = HOURS.map((h) => Math.max(2, Math.round(3 + peak(h) * 9.5 + (r() - 0.5) * 2)));
      const scale = H.departuresPerDay / sum(perHour);
      const deps = perHour.map((n) => n * scale);
      const otAll = sum(satIds.map((s) => sum(grid[s].map((v, k) => v * deps[k])))) / (satIds.length * sum(deps));
      const missed = Math.round(38 + (100 - otAll) * 2.1 + (weather ? 55 + r() * 20 : 0) + (r() - 0.5) * 10);
      const holds = Math.max(0, Math.round(1.4 + (r() - 0.5) * 2.6 + (weather ? 2 : 0)));
      days.push({
        date: dt, label: dayLabel(dt), weather: weather ? weather.label : null, today: i === 0,
        grid, deps, onTime: otAll, missed, holds,
        standsAvg: 19 + peak(10) * 2 + (r() - 0.5) * 3.2 - (wkend ? 1.2 : 0),
        transfers: Math.round(H.transfersPerDay * (1 + (wkend ? 0.08 : 0) + (r() - 0.5) * 0.12) * (i === 0 ? 0.42 : 1))
      });
    }
    // transfers between satellites (arriving at row, leaving from column), 4 weeks
    const transfers = satIds.map((a, i) => satIds.map((b, j) => (i === j ? 0 : Math.round(2300 + r() * 2500))));
    const bi = satIds.indexOf("B"), ei = satIds.indexOf("E");
    transfers[ei][bi] = 5310; transfers[bi][ei] = 4943;               // busiest pair: E ↔ B
    // delay minutes created at each satellite vs inherited
    const delayBySat = satIds.map((s) => {
      const tot = Math.round(6000 + (95 - H.satelliteBase[s]) * 260 + r() * 900);
      return { sat: s, total: tot, inherited: Math.round(tot * (0.42 + r() * 0.14)) };
    });
    // holds over 4 weeks, one dot each
    const holdList = [];
    days.forEach((d) => {
      for (let k = 0; k < d.holds; k++) {
        const atRisk = Math.round(4 + r() * 38);
        const hold = Math.max(2, Math.min(30, Math.round(2 + atRisk * 0.5 + (r() - 0.5) * 12)));
        const saved = Math.min(atRisk, Math.round(atRisk * (1 - Math.exp(-hold / (6 + atRisk * 0.25))) * (0.3 + r() * 0.75)));
        const c = data.decision.costs;
        const net = saved * c.missedPerPax - hold * c.delayPerMin - Math.max(0, hold - 9) * c.knockOnPerMin;
        holdList.push({ day: d.label, atRisk, hold, saved, net, today: false });
      }
    });
    const h = { days, transfers, delayBySat, holdList, satIds, HOURS, range: dayLong(days[0].date) + " → " + dayLong(days[days.length - 1].date) };
    cache = { data, h };
    return h;
  }

  // Overview tiles, filtered by period and airline
  function overview(data, period, airline) {
    const H = history(data);
    const n = period === "today" ? 1 : period === "week" ? 7 : 28;
    const days = H.days.slice(-n);
    const share = airline === "all" ? 1 : data.airlines[airline].share;
    const tweak = airline === "all" ? 0 : { ZF: 0.8, AU: -1.4, TV: -0.6 }[airline] || 0;
    const ot = (v) => Math.min(99, v + tweak);
    const bySat = H.satIds.map((s) => {
      let num = 0, den = 0;
      days.forEach((d) => d.grid[s].forEach((v, k) => { num += ot(v) * d.deps[k]; den += d.deps[k]; }));
      return { sat: s, onTime: num / den };
    });
    const series = n === 1
      ? H.HOURS.map((hr, k) => {
          const d = days[0];
          return { label: String(hr).padStart(2, "0") + ":00", onTime: ot(sum(H.satIds.map((s) => d.grid[s][k])) / H.satIds.length), deps: d.deps[k] * share, missed: Math.round((d.missed / 17) * share * (0.6 + peak(hr))), stands: 14 + peak(hr) * 10, transfers: Math.round((d.transfers / 17) * share * (0.6 + peak(hr))), past: hr < 11 };
        })
      : days.map((d) => ({ label: d.label, onTime: ot(d.onTime), deps: sum(d.deps) * share, missed: Math.round(d.missed * share), stands: d.standsAvg, transfers: Math.round(d.transfers * share), weather: d.weather, today: d.today }));
    const prior = H.days.slice(0, 28).map((d) => d.transfers);
    return {
      series, bySat,
      transfers: H.transfers.map((row) => row.map((v) => Math.round(v * share * (n / 28)))),
      priorTransfers: Math.round(sum(prior) / prior.length * share),
      range: n === 1 ? dayLong(days[0].date) + ", today so far" : dayLong(days[0].date) + " → " + dayLong(days[days.length - 1].date)
    };
  }

  // Analytics view
  function analytics(data, airline, todayBest) {
    const H = history(data);
    const share = airline === "all" ? 1 : data.airlines[airline].share;
    const total = data.history.delayMinutesTotal * share;
    const causes = data.history.delayCauses.map((c) => ({ ...c, minutes: Math.round((total * c.share) / 100) }));
    const holds = H.holdList.map((h) => ({ ...h }));
    if (todayBest) holds.push({ day: "today", atRisk: todayBest.atRisk, hold: todayBest.hold, saved: todayBest.made, net: todayBest.net, today: true });
    const groups = [
      { label: "under 15", test: (h) => h.atRisk < 15 },
      { label: "15 to 30", test: (h) => h.atRisk >= 15 && h.atRisk <= 30 },
      { label: "over 30",  test: (h) => h.atRisk > 30 }
    ].map((g) => {
      const good = holds.filter((h) => g.test(h) && h.net > 0).map((h) => h.hold).sort((a, b) => a - b);
      const lo = good.length ? good[Math.floor(good.length * 0.15)] : 0;
      const hi = good.length ? good[Math.ceil(good.length * 0.85) - 1] : 0;
      return { label: g.label, lo, hi, n: holds.filter(g.test).length };
    });
    const heat = H.satIds.map((s) => ({
      sat: s,
      hours: H.HOURS.map((hr, k) => sum(H.days.map((d) => d.grid[s][k])) / H.days.length),
      all: sum(H.days.map((d) => sum(d.grid[s].map((v, k) => v * d.deps[k])) / sum(d.deps))) / H.days.length
    }));
    return {
      causes, holds, groups, heat, HOURS: H.HOURS,
      inheritedPct: data.history.delayCauses.find((c) => c.inherited).share,
      passOn: data.history.passOn, passOnMinutes: data.history.passOnMinutes,
      delayBySat: H.delayBySat.map((d) => ({ ...d, total: Math.round(d.total * share), inherited: Math.round(d.inherited * share) })),
      transfers: H.transfers,
      daily: H.days.map((d) => ({ label: d.label, missed: Math.round(d.missed * share), holds: d.holds, weather: d.weather, today: d.today })),
      totals: { holds: holds.length, saved: Math.round(sum(holds.filter((h) => h.net > 0).map((h) => h.net)) * share) },
      range: "Last 4 weeks · " + H.range
    };
  }

  // Headline cards on the Operations view, for the simulated clock t (minutes)
  function opsKpis(data, t, hold) {
    const H = history(data);
    const today = H.days[H.days.length - 1];
    const hr = t / 60;
    const w = H.HOURS.map((h) => Math.max(0, Math.min(1, hr - h)));          // share of each hour already gone
    const spanDone = sum(w) / H.HOURS.length;
    const satOt = (k) => sum(H.satIds.map((s) => today.grid[s][k])) / H.satIds.length;
    const done = sum(today.deps.map((d, k) => d * w[k]));
    const ot = sum(today.deps.map((d, k) => d * w[k] * satOt(k))) / (done || 1);
    const avg = sum(H.days.slice(0, -1).map((d) => d.onTime)) / (H.days.length - 1);
    const spark = (f) => H.HOURS.filter((h, k) => w[k] > 0).map((h, k) => f(k));
    let c1 = 0, c2 = 0;
    const otSpark = spark((k) => { c1 += today.deps[k] * w[k] * satOt(k); c2 += today.deps[k] * w[k]; return c1 / c2; });
    const ev = evaluate(data, hold);
    const transfers = today.transfers;                                      // connecting passengers so far today
    const otherRisk = Math.round(today.missed * spanDone * 0.55);
    let rc = 0;
    const riskSpark = spark((k) => (rc += (today.missed / H.HOURS.length) * 0.55 * w[k]) + (H.HOURS[k] >= 10 ? ev.missed : 0));
    const air = airside(data);
    const avgStands = sum(H.days.slice(0, -1).map((d) => d.standsAvg)) / (H.days.length - 1);
    const standSpark = spark((k) => 13 + Math.exp(-(((H.HOURS[k] - 9) / 2.2) ** 2)) * 9 + (k % 3) * 0.6);
    const late = Math.round(done * (1 - ot / 100) * 0.35);
    let dc = 0;
    const depSpark = spark((k) => (dc += today.deps[k] * w[k]));
    return {
      onTime: { pct: ot, n: Math.round(done * ot / 100), of: Math.round(done), delta: ot - avg, spark: otSpark },
      risk: { n: otherRisk + ev.missed, of: transfers, spark: riskSpark, peak: Math.round(Math.max(...riskSpark, 0)), delta: ev.missed - evaluate(data, 0).missed },
      stands: { n: air.inUse, of: air.total, delta: air.inUse - avgStands, spark: standSpark },
      deps: { n: Math.round(done) - late, of: data.history.departuresPerDay, delta: -late, spark: depSpark }
    };
  }

  const api = { toMin, fmt, rng, passengers, knockOn, evaluate, curve, best, paxState, opsKpis, airside, nextDeparture, board, history, overview, analytics };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HPU_MODEL = api;
})(typeof window !== "undefined" ? window : this);
