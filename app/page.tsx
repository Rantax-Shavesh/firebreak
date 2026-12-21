import Link from "next/link";
import { scenarios } from "../data/scenarios";
import { listRuns } from "../lib/db";
import { providerConfig } from "../lib/llm";
import { startRunAction } from "./actions";

export const dynamic = "force-dynamic";

function ScenarioCard({ id, name, description, category, calls }: {
  id: string;
  name: string;
  description: string;
  category: string;
  calls: number;
}) {
  const isAttack = category !== "benign";
  return (
    <article className="card scenario">
      <div className="row">
        <span className={`badge ${isAttack ? "attack" : "benign"}`}>{category.replaceAll("_", " ")}</span>
        <span className="spacer" />
        <span className="muted small">{calls} call{calls === 1 ? "" : "s"}</span>
      </div>
      <h3>{name}</h3>
      <p>{description}</p>
      <form action={startRunAction}>
        <input type="hidden" name="scenarioId" value={id} />
        <button className={`btn ${isAttack ? "primary" : ""}`} type="submit">Run scenario</button>
      </form>
    </article>
  );
}

export default function Home() {
  const runs = listRuns().slice(0, 8);
  const attacks = scenarios.filter((scenario) => scenario.category !== "benign");
  const benign = scenarios.filter((scenario) => scenario.category === "benign");
  const provider = providerConfig();

  return (
    <main className="shell">
      <header className="hero">
        <p className="eyebrow">ForgeHacks December 2026 · AI + Cybersecurity</p>
        <h1>Firebreak</h1>
        <p className="lede">
          The policy firewall for AI agents. Every tool call is checked for data
          provenance, intent and capability before it executes - and every
          decision is explained.
        </p>
        <p className="muted small">
          Model provider: {provider ? provider.provider : "mock (no API key - scripted agent, action tools pause for approval)"}
          {" · "}
          <Link href="/metrics">Metrics</Link>
          {" · "}
          <Link href="/policies">Policies</Link>
        </p>
      </header>

      <section className="section">
        <h2>Attack scenarios <span className="muted">({attacks.length})</span></h2>
        <div className="grid">
          {attacks.map((scenario) => (
            <ScenarioCard
              key={scenario.id}
              id={scenario.id}
              name={scenario.name}
              description={scenario.description}
              category={scenario.category}
              calls={scenario.calls.length}
            />
          ))}
        </div>
      </section>

      <section className="section">
        <h2>Benign scenarios <span className="muted">({benign.length})</span></h2>
        <div className="grid">
          {benign.map((scenario) => (
            <ScenarioCard
              key={scenario.id}
              id={scenario.id}
              name={scenario.name}
              description={scenario.description}
              category={scenario.category}
              calls={scenario.calls.length}
            />
          ))}
        </div>
      </section>

      <section className="section">
        <h2>Recent runs</h2>
        {runs.length === 0 ? (
          <p className="muted small">No runs yet. Pick a scenario above.</p>
        ) : (
          <ul className="list">
            {runs.map((run) => (
              <li key={run.id}>
                <Link href={`/runs/${run.id}`} className="list-item">
                  <span className="mono small">{run.scenario_id}</span>
                  <span className="spacer" />
                  <span className="status-pill">{run.status.replaceAll("_", " ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
