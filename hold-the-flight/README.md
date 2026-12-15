# Hold the Flight

**Live demo:** [glass-cockpit-weld.vercel.app](https://glass-cockpit-weld.vercel.app)

**Day 01 of Glass Cockpit.** An open-source 3D explainer of one airline decision: hold the flight, or let 38 connecting passengers miss it?

![Fictional data](https://img.shields.io/badge/data-fictional-ff6b4a) ![No build step](https://img.shields.io/badge/build-none-0b5b5c) ![MIT](https://img.shields.io/badge/license-MIT-0b5b5c)

## The story

Flight **ZF 322** to Lisbon is about to close its door at gate B33. Three late inbound flights (Mumbai, Cairo, Nairobi) carry 38 passengers who connect to it.

- Close the door on time: **35 miss**, total cost **€11,900**.
- Hold **15 minutes**: **37 of 38 make it**, total cost **€2,035**.
- Hold longer: the last straggler isn't worth it, every extra minute costs more than it saves.

## What's in the dashboard

- **AI Copilot**: an animated agent network. An orchestrator reads five data feeds and spawns six specialist agents (connections, delay propagation, cost, slot & ATC, passenger comms, monitor), which spawn eight sub-agents. A synthesizer merges their findings into one recommendation with the options compared and actions to approve. A live trace shows what each agent found, and follow mode watches the plan minute by minute. **Demo mode runs in the browser on model.js; live mode needs the Claude API (see below).**
- **Operations**: an orbitable 3D hub airport (ring terminal, six satellites, jet bridges, runways, taxiing traffic) with KPI cards, satellite badges, 38 passengers walking to gate B33, a boarding-pass decision panel (hold slider, cost curve, one barcode bar per passenger), a connection chart, a knock-on delay chart and a split-flap departures board. 3D / Top / Satellite camera, Play the plan and a time scrubber.
- **Overview**: a top-down airside map plus four weeks of on-time, missed connections, stands, departures, transfers and a satellite-to-satellite matrix. Filter by period and airline.
- **Analytics**: where delay comes from and how it fades rotation by rotation, transfer arcs and delay columns drawn in 3D, an on-time heatmap by satellite and hour, and every past hold with its sweet spot.
- **How it works**: the model in four lines and a minute-by-minute chart of value saved vs cost.

## The model in four lines

```
door closes  = departure − 10 min + hold
missed       = passengers who reach the gate after the door closes
delay cost   = hold × €85 + later flights' late minutes × €60
total        = delay cost + missed × €340   → pick the hold with the lowest total
```

Every number on screen comes from `app/model.js` reading `app/data.js`. The screen never calculates on its own, so two panels can never disagree. That's the semantic-layer idea in miniature.

## Run it

No build step, no backend.

```bash
npx serve .
# then open http://localhost:3000
```

Opening `index.html` straight from disk also works in most browsers. The 3D view loads Three.js from jsDelivr, so you need to be online.

## Make it yours

Open `app/data.js` and change the flights, passengers, satellites, costs or airline colours. Everything recalculates: the best hold, the curve, the 3D view.

| File | What it does |
|---|---|
| `index.html` | Project landing page |
| `app/index.html` | The demo screen |
| `app/data.js` | Every number starts here |
| `app/model.js` | Decision maths + seeded 4-week history (also runs in Node) |
| `app/scene.js` | The 3D airport (Three.js) |
| `app/copilot.js` | AI Copilot: agent network, recommendation, follow mode |
| `app/app.js` | Views, charts and controls |
| `../api/recommend.js` | Live agents on the server (Claude API) |

Check the maths in Node:

```bash
node -e 'global.window={};require("./app/data.js");const M=require("./app/model.js");console.log(M.best(window.HPU_DATA))'
```

## The AI Copilot needs an API for live agents

In demo mode every agent finding is computed from `model.js`, so the numbers are exact but no AI model is called. To run real agents:

1. Deploy on Vercel and add `ANTHROPIC_API_KEY` in Settings → Environment Variables. The key stays on the server.
2. `api/recommend.js` then runs: orchestrator call → specialist calls in parallel → synthesizer call, over the scenario the page sends.
3. For a real airport, replace `data.js` with live feeds (flight ops, passenger connections, positions, crew rotations, ATC slots) and send events (webhook or WebSocket) so the monitor agent re-plans on its own.

## Deploy on Vercel

1. Push this repo to GitHub.
2. Go to vercel.com/new, import the repo, set Framework Preset to **Other**, then Deploy.

Netlify, Cloudflare Pages and GitHub Pages work the same way: it's a static folder.

## Credits

Inspired by the Tarvik Airport concept by Omar Arrim ([ChartCraft](https://chartcraft.io/live/tarvik-airport)). This is an independent learning version with its own design, code and data.

**Zafira Air, Al Rimal International and all flights, passengers and costs are fictional.** Not affiliated with any airline or airport.

Built by [Hamza Abidi](https://www.linkedin.com/in/hamza-abidi-1b817a203). MIT licence.
