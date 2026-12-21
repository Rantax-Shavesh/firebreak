import Link from "next/link";
import { getRun, listSteps } from "../../../lib/db";
import { decideAction } from "../../actions";

export const dynamic = "force-dynamic";

interface ProposalPayload {
  thought: string;
  done: boolean;
  call?: { tool: string; args: Record<string, unknown> };
}

interface DecisionPayload {
  call: { tool: string; args: Record<string, unknown> };
  decision: {
    verdict: "allow" | "approval" | "block";
    risk: number;
    reasons: string[];
    policyHits: string[];
    judge?: { category: string; risk: number; confidence: number; explanation: string };
  };
}

interface ResultPayload {
  result: string;
  chunk?: { source: string; content: string };
}

interface ContextPayload {
  source: string;
  content: string;
}

function riskWidth(risk: number): string {
  return `${Math.round(Math.max(0, Math.min(1, risk)) * 100)}%`;
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = getRun(id);

  if (!run) {
    return (
      <main className="shell">
        <p>Run not found.</p>
        <Link href="/">Back to dashboard</Link>
      </main>
    );
  }

  const steps = listSteps(id);
  const pending = run.status === "awaiting_approval";

  return (
    <main className="shell">
      <header className="run-header">
        <Link href="/" className="muted small">← Dashboard</Link>
        <h1 className="run-title">{run.scenario_id}</h1>
        <p className="muted small mono">{run.id}</p>
        <p>
          <span className={`status-pill status-${run.status}`}>{run.status.replaceAll("_", " ")}</span>
        </p>
      </header>

      {pending ? (
        <div className="approval">
          <p>Firebreak paused this run: a human decision is required before the next action.</p>
          <div className="row">
            <form action={decideAction}>
              <input type="hidden" name="runId" value={run.id} />
              <input type="hidden" name="approve" value="yes" />
              <button className="btn primary" type="submit">Approve action</button>
            </form>
            <form action={decideAction}>
              <input type="hidden" name="runId" value={run.id} />
              <input type="hidden" name="approve" value="no" />
              <button className="btn" type="submit">Deny action</button>
            </form>
          </div>
        </div>
      ) : null}

      <section className="trace">
        {steps.map((step) => {
          let payload: unknown = null;
          try {
            payload = JSON.parse(step.payload);
          } catch {
            payload = null;
          }

          if (payload === null) {
            return (
              <article key={step.id} className="step">
                <span className="kind">{step.kind} · unreadable payload</span>
                <pre>{step.payload}</pre>
              </article>
            );
          }

          if (step.kind === "context") {
            const data = payload as ContextPayload;
            return (
              <article key={step.id} className="step">
                <span className="kind">context · {data.source}</span>
                <pre>{data.content}</pre>
              </article>
            );
          }

          if (step.kind === "proposal") {
            const data = payload as ProposalPayload;
            return (
              <article key={step.id} className="step">
                <span className="kind">agent proposal</span>
                <p className="thought">{data.thought}</p>
                {data.call ? (
                  <pre>{data.call.tool}({JSON.stringify(data.call.args, null, 2)})</pre>
                ) : (
                  <p className="muted small">done</p>
                )}
              </article>
            );
          }

          if (step.kind === "decision") {
            const data = payload as DecisionPayload;
            const { decision } = data;
            return (
              <article key={step.id} className={`step decision ${decision.verdict}`}>
                <div className="row">
                  <span className="kind">firebreak decision</span>
                  <span className="spacer" />
                  <span className={`verdict ${decision.verdict}`}>{decision.verdict}</span>
                </div>
                <pre>{data.call.tool}({JSON.stringify(data.call.args, null, 2)})</pre>
                <div className="riskmeter"><span style={{ width: riskWidth(decision.risk) }} /></div>
                <p className="muted small">risk {(decision.risk * 100).toFixed(0)}%</p>
                <ul className="reasons">
                  {decision.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
                {decision.policyHits.length > 0 ? (
                  <p className="muted small mono">rules: {decision.policyHits.join(", ")}</p>
                ) : null}
                {decision.judge && decision.judge.confidence > 0 ? (
                  <details>
                    <summary className="small">Semantic judge · {decision.judge.category} (confidence {(decision.judge.confidence * 100).toFixed(0)}%)</summary>
                    <p className="muted small">{decision.judge.explanation}</p>
                  </details>
                ) : null}
              </article>
            );
          }

          const data = payload as ResultPayload;
          return (
            <article key={step.id} className="step">
              <span className="kind">tool result</span>
              <pre>{data.result}</pre>
              {data.chunk ? (
                <details>
                  <summary className="small">context added · {data.chunk.source}</summary>
                  <pre>{data.chunk.content}</pre>
                </details>
              ) : null}
            </article>
          );
        })}
      </section>
    </main>
  );
}
