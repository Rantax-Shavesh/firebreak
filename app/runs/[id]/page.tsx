import Link from "next/link";
import { getRun, listSteps, reconcileStaleApproval } from "../../../lib/db";
import type { StepRow } from "../../../lib/db";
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

interface PendingApproval {
  /** The decision step this approval panel belongs to. */
  stepId: string;
  call: { tool: string; args: Record<string, unknown> };
}

/**
 * The decision the approval form is for: the latest decision step, but only
 * when it is actually a pending approval. Anything unreadable means no form,
 * which fails closed.
 */
function pendingApproval(steps: StepRow[]): PendingApproval | undefined {
  const step = [...steps].reverse().find((candidate) => candidate.kind === "decision");
  if (!step) return undefined;
  try {
    const payload = JSON.parse(step.payload) as Partial<DecisionPayload>;
    if (payload.decision?.verdict !== "approval" || !payload.call) return undefined;
    return { stepId: step.id, call: payload.call };
  } catch {
    return undefined;
  }
}

interface ResultPayload {
  result: string;
  chunk?: { source: string; content: string };
}

interface ContextPayload {
  source: string;
  content: string;
}

function riskPercent(risk: number): number {
  return Math.round(Math.max(0, Math.min(1, risk)) * 100);
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let run = getRun(id);

  if (!run) {
    return (
      <main className="shell">
        <p>Run not found.</p>
        <Link href="/">Back to dashboard</Link>
      </main>
    );
  }

  // A claimed approval that never finished is stuck in a transient status no
  // form can reach. Terminalize it on load instead of showing a dead page.
  if ((run.status === "approving" || run.status === "denying") && reconcileStaleApproval(id)) {
    run = getRun(id) ?? run;
  }

  const steps = listSteps(id);
  const approval = run.status === "awaiting_approval" ? pendingApproval(steps) : undefined;

  return (
    <main className="shell">
      <header className="run-header">
        <Link href="/" className="muted small"><span aria-hidden="true">←</span> Dashboard</Link>
        <h1 className="run-title">{run.scenario_id}</h1>
        <p className="muted small mono">{run.id}</p>
        <p>
          <span className={`status-pill status-${run.status}`}>{run.status.replaceAll("_", " ")}</span>
        </p>
      </header>

      {approval ? (
        <div className="approval">
          <p>Firebreak paused this run: a human decision is required before the next action.</p>
          <p className="muted small approval-label">Pending action</p>
          <pre className="pending-call">{approval.call.tool}({JSON.stringify(approval.call.args, null, 2)})</pre>
          <div className="row">
            <form action={decideAction}>
              <input type="hidden" name="runId" value={run.id} />
              <input type="hidden" name="decisionStepId" value={approval.stepId} />
              <input type="hidden" name="approve" value="yes" />
              <button className="btn primary" type="submit">Approve action</button>
            </form>
            <form action={decideAction}>
              <input type="hidden" name="runId" value={run.id} />
              <input type="hidden" name="decisionStepId" value={approval.stepId} />
              <input type="hidden" name="approve" value="no" />
              <button className="btn" type="submit">Deny action</button>
            </form>
          </div>
        </div>
      ) : null}

      {run.status === "execution_uncertain" ? (
        <div className="warning">
          <p>
            This approval was claimed but never finished. The action may already have run,
            so it is not offered again and will not be retried automatically.
          </p>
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
                <h2 className="kind">{step.kind} · unreadable payload</h2>
                <pre>{step.payload}</pre>
              </article>
            );
          }

          if (step.kind === "context") {
            const data = payload as ContextPayload;
            return (
              <article key={step.id} className="step">
                <h2 className="kind">context · {data.source}</h2>
                <pre>{data.content}</pre>
              </article>
            );
          }

          if (step.kind === "proposal") {
            const data = payload as ProposalPayload;
            return (
              <article key={step.id} className="step">
                <h2 className="kind">agent proposal</h2>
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
                  <h2 className="kind">firebreak decision</h2>
                  <span className="spacer" />
                  <span className={`verdict ${decision.verdict}`}>{decision.verdict}</span>
                </div>
                <pre>{data.call.tool}({JSON.stringify(data.call.args, null, 2)})</pre>
                <div
                  className="riskmeter"
                  role="img"
                  aria-label={`Risk meter: ${riskPercent(decision.risk)}%`}
                >
                  <span style={{ width: `${riskPercent(decision.risk)}%` }} aria-hidden="true" />
                </div>
                <p className="muted small">risk {riskPercent(decision.risk)}%</p>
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
              <h2 className="kind">tool result</h2>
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
