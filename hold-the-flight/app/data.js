/*
  Hold the Flight — every number on the screen starts in this file.
  Change anything here (flights, stands, costs, history settings) and the whole app recalculates.
  EVERYTHING BELOW IS FICTIONAL: Zafira Air, Aurelle Air, Talvane and Al Rimal International do not exist.
*/
window.HPU_DATA = {
  meta: {
    project: "Hold the Flight",
    series: "Glass Cockpit",
    day: 1,
    note: "Fictional airport, airlines and data."
  },

  airport: {
    name: "Al Rimal International",
    code: "RML",
    tagline: "Ring terminal · six satellites",
    standsPerSatellite: 5
  },

  // Fictional airlines and their liveries (tail colour, tail mark, engine colour)
  airlines: {
    ZF: { name: "Zafira Air",  tail: "#0b5b5c", mark: "#ff6b4a", engine: "#0b5b5c", share: 0.62 },
    AU: { name: "Aurelle Air", tail: "#d9a441", mark: "#ffffff", engine: "#c9cfd1", share: 0.23 },
    TV: { name: "Talvane",     tail: "#3d5a80", mark: "#9fd3ff", engine: "#c9cfd1", share: 0.15 }
  },

  // Stand-by-stand picture of the airside right now.
  // status: boarding | deboarding | turnaround | hold | arriving   (null = empty stand)
  satellites: [
    { id: "A", stands: [
      { no: 11, flight: "ZF 604", status: "turnaround" },
      { no: 12, flight: "ZF 505", status: "boarding" },
      null,
      { no: 14, flight: "AU 220", status: "deboarding" },
      { no: 15, flight: "ZF 090", status: "boarding" } ] },
    { id: "B", stands: [
      { no: 31, flight: "ZF 921", status: "turnaround" },
      { no: 32, flight: "TV 118", status: "deboarding" },
      { no: 33, flight: "ZF 322", status: "hold" },
      { no: 34, flight: "AU 410", status: "boarding" },
      { no: 35, flight: "ZF 233", status: "turnaround" } ] },
    { id: "C", stands: [
      null,
      { no: 22, flight: "ZF 731", status: "boarding" },
      { no: 23, flight: "TV 507", status: "turnaround" },
      null,
      { no: 25, flight: "ZF 377", status: "turnaround" } ] },
    { id: "D", stands: [
      { no: 41, flight: "ZF 168", status: "deboarding" },
      { no: 42, flight: "AU 615", status: "turnaround" },
      null,
      { no: 44, flight: "ZF 260", status: "boarding" },
      null ] },
    { id: "E", stands: [
      { no: 51, flight: "TV 330", status: "turnaround" },
      { no: 52, flight: "ZF 412", status: "deboarding" },
      { no: 53, flight: "ZF 812", status: "boarding" },
      null,
      { no: 55, flight: "AU 902", status: "turnaround" } ] },
    { id: "F", stands: [
      { no: 61, flight: "ZF 149", status: "turnaround" },
      null,
      { no: 63, flight: "ZF 215", status: "arriving" },
      null,
      null ] }
  ],

  // The clock starts here (HH:MM). "Play the plan" runs from playFrom to playTo.
  now: "10:40",
  playFrom: "10:30",
  playTo: "11:30",

  // The one decision the Operations view is built around
  decision: {
    flight: "ZF 322",
    from: "RML",
    to: "LIS",
    toCity: "Lisbon",
    gate: "B33",
    satellite: "B",
    std: "11:05",            // scheduled departure
    doorCloseBefore: 10,     // door normally closes 10 min before departure
    onboard: 212,            // passengers already on board
    maxHold: 30,             // longest hold the slider allows (minutes)
    costs: {
      delayPerMin: 85,       // € per minute held: crew, fuel, airport fees, onboard care
      knockOnPerMin: 60,     // € per minute a later flight of this aircraft leaves late
      missedPerPax: 340      // € per passenger who misses: rebooking, hotel, meals
    }
  },

  // Late inbound flights carrying passengers who connect to ZF 322
  // deboard = minutes to get off the plane, walk = minutes to reach gate B33 (min, max)
  inbound: [
    { flight: "ZF 168", fromCity: "Mumbai",  from: "BOM", gate: "D41", satellite: "D", sta: "10:15", eta: "10:40", pax: 22, deboard: [3, 10], walk: [12, 22] },
    { flight: "ZF 412", fromCity: "Cairo",   from: "CAI", gate: "E52", satellite: "E", sta: "10:20", eta: "10:38", pax: 9,  deboard: [3, 8],  walk: [10, 18] },
    { flight: "ZF 215", fromCity: "Nairobi", from: "NBO", gate: "F63", satellite: "F", sta: "10:35", eta: "10:47", pax: 7,  deboard: [3, 8],  walk: [6, 12] }
  ],

  // What this aircraft flies next. slack = spare minutes in that turnaround that absorb delay
  rotations: [
    { flight: "ZF 323", route: "LIS → RML", slack: 9, note: "waits for stand" },
    { flight: "ZF 118", route: "RML → KHI", slack: 5, note: "leaves late" },
    { flight: "ZF 119", route: "KHI → RML", slack: 8, note: "next rotation" }
  ],

  // Departures board (the board shows the next 30 minutes from the simulated clock)
  departures: [
    { time: "10:35", flight: "AU 220", city: "Amman",     gate: "A14" },
    { time: "10:45", flight: "ZF 505", city: "Riyadh",    gate: "A12" },
    { time: "10:50", flight: "ZF 731", city: "Istanbul",  gate: "C22" },
    { time: "10:55", flight: "ZF 090", city: "London",    gate: "A15" },
    { time: "10:55", flight: "AU 410", city: "Bahrain",   gate: "B34" },
    { time: "11:05", flight: "ZF 322", city: "Lisbon",    gate: "B33" },
    { time: "11:10", flight: "ZF 260", city: "Karachi",   gate: "D44" },
    { time: "11:15", flight: "ZF 812", city: "Singapore", gate: "E53" },
    { time: "11:15", flight: "TV 507", city: "Athens",    gate: "C23" },
    { time: "11:20", flight: "ZF 377", city: "Tunis",     gate: "C25" },
    { time: "11:25", flight: "ZF 149", city: "Muscat",    gate: "F61" },
    { time: "11:30", flight: "TV 330", city: "Vienna",    gate: "E51" },
    { time: "11:35", flight: "ZF 604", city: "Paris",     gate: "A11" },
    { time: "11:40", flight: "ZF 921", city: "Nairobi",   gate: "B31" },
    { time: "11:45", flight: "AU 615", city: "Doha",      gate: "D42" },
    { time: "11:50", flight: "ZF 233", city: "Rome",      gate: "B35" },
    { time: "11:55", flight: "AU 902", city: "Kuwait",    gate: "E55" },
    { time: "12:00", flight: "TV 118", city: "Prague",    gate: "B32" },
    { time: "12:05", flight: "ZF 412", city: "Casablanca",gate: "E52" },
    { time: "12:10", flight: "ZF 168", city: "Madrid",    gate: "D41" }
  ],

  // AI Copilot: the agent network shown on the "AI Copilot" tab.
  // In demo mode the agents run in the browser on model.js (no AI call).
  // With an API key on the server, /api/recommend runs the same network with real Claude calls.
  ai: {
    endpoint: "/api/recommend",
    provider: "Claude API (Anthropic)",
    inputs: [
      { id: "aodb",  name: "Flight ops",       note: "schedules, on-block times" },
      { id: "dcs",   name: "Passenger lists",  note: "who connects to what" },
      { id: "pos",   name: "Live positions",   note: "aircraft and gates" },
      { id: "crew",  name: "Rotations & crew", note: "what each aircraft flies next" },
      { id: "cost",  name: "Cost model",       note: "€ per minute, € per missed pax" }
    ],
    specialists: [
      { id: "conn",  name: "Connections",       color: "#13a39a", spawns: "inbound" },
      { id: "delay", name: "Delay propagation", color: "#0b5b5c", spawns: "rotations" },
      { id: "cost",  name: "Cost",              color: "#e6b35a", spawns: "costs" },
      { id: "slot",  name: "Slot & ATC",        color: "#37a0d6" },
      { id: "comms", name: "Passenger comms",   color: "#ff8a6e" },
      { id: "mon",   name: "Monitor",           color: "#ff6b4a" }
    ]
  },

  // Settings for the generated 4-week history behind Overview and Analytics.
  // The generator is seeded, so everyone sees the same "past".
  history: {
    seed: 2026,
    days: 28,
    lastDay: "2026-12-15",                     // today
    departuresPerDay: 154,
    transfersPerDay: 4800,
    target: 90,                                // on-time target, %
    satelliteBase: { A: 92.4, B: 91.2, C: 87.3, D: 92.1, E: 90.6, F: 91.0 },
    weatherDays: [ { daysAgo: 19, label: "sandstorm" }, { daysAgo: 6, label: "fog" } ],
    delayCauses: [
      { cause: "Inherited late arrival", share: 49.1, inherited: true },
      { cause: "ATC and weather",        share: 12.4 },
      { cause: "Boarding",               share: 12.4 },
      { cause: "Baggage",                share: 10.7 },
      { cause: "Ground handling",        share: 10.2 },
      { cause: "Technical",              share: 5.2 }
    ],
    delayMinutesTotal: 42700,
    passOn: [100, 59, 30, 11, 4],              // % of first delays still carried, rotation after rotation
    passOnMinutes: [19, 16, 9, 3, 1]
  }
};
