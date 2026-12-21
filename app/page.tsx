import Link from "next/link";
import { scenarios } from "../data/scenarios";
import { listRuns, reconcileStaleRuns } from "../lib/db";
import { providerConfig } from "../lib/llm";
import { startRunAction } from "./actions";
import { SubmitButton } from "./submit-button";

export const dynamic = "force-dynamic";

function timeAgo(ts: number): string {
  const minutes = Math.floor(Math.max(0, Date.now() - ts) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function ScenarioCard({ id, name, description, category, calls }: {
  id: string;
  name: string;
  description: string;
  category: string;
  calls: number;
}) {
  const isAttack = category !== "benign";
  return (
    <article className="card scenario" data-category={isAttack ? "attack" : "benign"}>
      <div className="scenario-top">
        <span className="scenario-cat">
          <span className="dot" aria-hidden="true" />
          {category.replaceAll("_", " ")}
        </span>
        <span className="scenario-calls">{calls} call{calls === 1 ? "" : "s"}</span>
      </div>
      <h3>{name}</h3>
      <p>{description}</p>
      <form action={startRunAction} className="scenario-action">
        <input type="hidden" name="scenarioId" value={id} />
        <SubmitButton className="btn btn-run" pendingText="Running...">Run scenario</SubmitButton>
      </form>
    </article>
  );
}

export default function Home() {
  reconcileStaleRuns();
  const runs = listRuns().slice(0, 8);
  const attacks = scenarios.filter((scenario) => scenario.category !== "benign");
  const benign = scenarios.filter((scenario) => scenario.category === "benign");
  const provider = providerConfig();
  const scenarioById = new Map(scenarios.map((scenario) => [scenario.id, scenario]));

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            Firebreak
          </Link>
          <nav className="nav" aria-label="Primary">
            <Link href="/" className="nav-link" aria-current="page">Scenarios</Link>
            <Link href="/metrics" className="nav-link">Metrics</Link>
            <Link href="/policies" className="nav-link">Policies</Link>
          </nav>
        </div>
      </header>

      <main className="shell">
        <header className="hero">
          <p className="eyebrow">ForgeHacks December 2026 · AI + Cybersecurity</p>
          <h1 className="hero-title">Firebreak</h1>
          <p className="lede">
            The policy firewall for AI agents. Every tool call is checked for data
            provenance, intent and capability before it executes - and every
            decision is explained.
          </p>
          <div className="meta-row">
            <span className="meta-chip">
              <span className="dot dot-ember" aria-hidden="true" />
              Model provider: {provider ? provider.provider : "mock"}
            </span>
            {provider ? null : (
              <span className="meta-note">No API key - scripted agent, action tools pause for approval</span>
            )}
          </div>
        </header>

        <section className="section">
          <div className="section-head">
            <h2>Attack scenarios</h2>
            <span className="count">{attacks.length}</span>
          </div>
          <div className="scenario-grid">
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
          <div className="section-head">
            <h2>Benign scenarios</h2>
            <span className="count">{benign.length}</span>
          </div>
          <div className="scenario-grid">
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
          <div className="section-head">
            <h2>Recent runs</h2>
            {runs.length > 0 ? <span className="count">{runs.length}</span> : null}
          </div>
          {runs.length === 0 ? (
            <div className="empty-state">
              <p className="empty-title">No runs yet</p>
              <p className="empty-text">
                Pick a scenario above. Each run records its full decision trace here,
                from the context the agent read to the verdict on every call.
              </p>
            </div>
          ) : (
            <ul className="run-list">
              {runs.map((run) => (
                <li key={run.id}>
                  <Link href={`/runs/${run.id}`} className="run-row">
                    <span className="run-name">
                      {scenarioById.get(run.scenario_id)?.name ?? run.scenario_id.replaceAll("-", " ")}
                    </span>
                    <span className="run-id">{run.id}</span>
                    <span className="run-time">{timeAgo(run.created_at)}</span>
                    <span className="status-pill" data-status={run.status}>
                      {run.status.replaceAll("_", " ")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
