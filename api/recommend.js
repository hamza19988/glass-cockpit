/*
  POST /api/recommend — live AI agents for the Hold the Flight copilot (Vercel serverless function).

  Needs one environment variable on the server (Vercel → Settings → Environment Variables):
    ANTHROPIC_API_KEY   your Claude API key (never put it in the browser)
    ANTHROPIC_MODEL     optional, defaults to claude-sonnet-5-5

  How the network runs:
    1. Orchestrator: reads the scenario and decides which specialist agents to spawn, with one task each.
    2. Specialists: spawned in parallel (Promise.all), each a separate Claude call with its own role.
    3. Synthesizer: merges every finding into one decision with actions and risks.
  The browser sends the scenario computed by model.js, so the agents reason over the same numbers the dashboard shows.
*/
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const MAX_AGENTS = 6;

async function ask(system, user, maxTokens) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens || 700, system, messages: [{ role: "user", content: user }] })
  });
  if (!r.ok) throw new Error("Claude API " + r.status + ": " + (await r.text()).slice(0, 300));
  const j = await r.json();
  return (j.content || []).map((c) => c.text || "").join("").trim();
}

function json(text, fallback) {
  const m = text.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : fallback; } catch (e) { return fallback; }
}

const DEFAULT_AGENTS = [
  { agent: "Connections", task: "For each inbound flight, how many connecting passengers reach the gate for each hold time, and who is the last one worth waiting for?" },
  { agent: "Delay propagation", task: "How does the hold pass through the aircraft's next rotations, given each turnaround's slack?" },
  { agent: "Cost", task: "Compare total cost across hold times and name the cheapest option and the runner-up." },
  { agent: "Slot & ATC", task: "What slot or ATC constraints should be checked before holding? Flag what data is missing." },
  { agent: "Passenger comms", task: "Draft the two short messages: to passengers who will make it, and to those who will not." },
  { agent: "Monitor", task: "List the events to watch after the decision and what would trigger a re-plan." }
];

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST with the scenario as JSON" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(501).json({ error: "ANTHROPIC_API_KEY is not set on the server" });
  const scenario = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const facts = JSON.stringify(scenario);

  try {
    // 1. Orchestrator plans and spawns
    const planText = await ask(
      "You are the orchestrator of an airline operations control team. Given a hold decision scenario, choose up to 6 specialist agents to spawn and give each one precise task. Reply with JSON only: {\"agents\":[{\"agent\":\"name\",\"task\":\"...\"}]}",
      facts, 500
    );
    let plan = (json(planText, {}).agents || []).filter((a) => a && a.agent && a.task).slice(0, MAX_AGENTS);
    if (!plan.length) plan = DEFAULT_AGENTS;

    // 2. Specialists run in parallel
    const findings = await Promise.all(plan.map(async (a) => {
      const finding = await ask(
        `You are the "${a.agent}" agent in an airline operations control team. Use only the numbers in the scenario. Answer your task in at most 4 short sentences, with numbers.`,
        `Task: ${a.task}\n\nScenario (JSON):\n${facts}`, 400
      );
      return { agent: a.agent, task: a.task, finding };
    }));

    // 3. Synthesizer decides
    const decText = await ask(
      "You are the duty manager's decision agent. Merge the specialists' findings into one recommendation. Reply with JSON only: {\"hold\":minutes,\"summary\":\"2-3 sentences\",\"actions\":[\"...\"],\"risks\":[\"...\"]}",
      JSON.stringify({ scenario, findings }), 700
    );
    const decision = json(decText, { summary: decText });

    res.status(200).json({ model: MODEL, plan, findings, decision });
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
};
