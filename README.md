# Glass Cockpit

**Every instrument in view.** One project a day: take a dashboard or idea worth learning from, rebuild it in the open, explain how it works, and hand over the code so anyone can build on it.

| Day | Project | What it explains |
|---|---|---|
| 02 | [Argus AIV](argus/) | Warehouse automation: an AI forklift that detects people, predicts their path and adapts its speed, vs a classic AGV on the same shift. |
| 01 | [Hold the Flight](hold-the-flight/) | Airline ops: how long should a plane wait for late connecting passengers? 3D airport, three dashboard views and an AI copilot that spawns agents. |

Every project is plain HTML and JavaScript, no build step, fictional data, MIT licence.

## Run any project

```bash
npx serve .
```

Then open the project folder in your browser.

## Deploy

Import this repo at vercel.com/new (Framework Preset: Other). The root page lists every project.

## Live AI agents (optional)

`api/recommend.js` is a Vercel serverless function that runs the Hold the Flight copilot with real Claude calls: an orchestrator spawns specialist agents in parallel and a synthesizer writes the decision.

1. Vercel → your project → Settings → Environment Variables
2. Add `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`)
3. Redeploy, open the AI Copilot tab and press **Test the API connection**

Without a key, the copilot runs its agents in demo mode in the browser.

## Suggest a project

Open an issue with a decision or dashboard you'd like explained.

**Live:** [glass-cockpit-weld.vercel.app](https://glass-cockpit-weld.vercel.app) · **Code:** [github.com/hamza19988/glass-cockpit](https://github.com/hamza19988/glass-cockpit)

Built by [Hamza Abidi](https://www.linkedin.com/in/hamza-abidi-1b817a203).
