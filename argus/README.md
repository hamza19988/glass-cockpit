# Argus AIV

**Day 02 of Glass Cockpit.** A concept autonomous industrial vehicle (AI forklift) that sees people, predicts where they'll walk and adapts its speed, with a live 3D digital twin.

## What's inside

- **Product page** (`index.html`): what it detects, see → understand → predict → adapt, same vs different, one simulated hour computed live in the browser, the neural stack, privacy, FAQ.
- **Live digital twin** (`demo/`): a 3D warehouse (Three.js) with racks, lanes, a zebra crossing, a fenced pick & pack area, docks, eight people, a manual forklift and two vehicles.
  - Human detection: 3D boxes, labels with confidence and distance, and skeletons (15 keypoints) in the dome-camera view
  - Intent: each person's predicted path for the next 3 s, with conflict markers
  - Context: people behind the fence are recognised and ignored
  - Fleet sight: the second vehicle shares people hidden by racks
  - Neural perception stack: animated network with five heads (detect, pose, intent, context, pallet)
  - Event log that explains every slow-down and stop
  - **The same shift run by a classic AGV at the same time**, shown as a ghost with side-by-side metrics
  - Cameras: chase, orbit, top, vision · speed 1×/2×/4× · drop a person in front · `#agv`, `#top` hash links

## One simulated hour (same route, same people)

| | Argus | Classic AGV |
|---|---|---|
| Pallets per hour | 36 | 30 |
| Needless stops | 0 | 7 |
| Seconds people waited for the vehicle | 19 | 31 |
| Average speed | 1.60 m/s | 1.30 m/s |

The AGV uses laser safety fields and the fixed slow zones such vehicles are usually given in shared areas. Check it yourself: `node -e 'const D=require("./demo/data.js");console.log(require("./demo/sim.js").createSim(D).run(3600))'`

## Files

| File | What it does |
|---|---|
| `demo/data.js` | The whole warehouse: layout, routes, people, perception and AGV settings |
| `demo/sim.js` | Simulation core: both vehicles, people, prediction, context, fleet sharing (runs in Node too) |
| `demo/world.js` | 3D warehouse and models |
| `demo/app.js` | Live twin: overlays, vision camera, neural view, metrics, log |

Concept product with fictional data, inspired by Alstef Group's AIV page and a godoftech.ai reel. Not affiliated with any company. Built by Hamza Abidi.
