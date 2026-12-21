import Link from "next/link";
import { scenarios } from "../../../data/scenarios";
import { getRun, listSteps, reconcileStaleApproval } from "../../../lib/db";
import type { StepRow } from "../../../lib/db";
import { decideAction } from "../../actions";
import { SubmitButton } from "../../submit-button";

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

function timeAgo(ts: number): string {
  const minutes = Math.floor(Math.max(0, Date.now() - ts) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Verdict tally over the trace, plus the highest risk Firebreak assigned. */
function decisionTally(steps: StepRow[]): { allow: number; approval: number; block: number; peakRisk: number } | null {
  let seen = false;
  const tally = { allow: 0, approval: 0, block: 0, peakRisk: 0 };
  for (const step of steps) {
    if (step.kind !== "decision") continue;
    try {
      const data = JSON.parse(step.payload) as Partial<DecisionPayload>;
      const verdict = data.decision?.verdict;
      if (verdict !== "allow" && verdict !== "approval" && verdict !== "block") continue;
      seen = true;
      tally[verdict] += 1;
      tally.peakRisk = Math.max(tally.peakRisk, riskPercent(data.decision?.risk ?? 0));
    } catch {
      // An unreadable payload is rendered as such in the trace.
    }
  }
  return seen ? tally : null;
}

function Topbar() {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Firebreak
        </Link>
        <nav className="nav" aria-label="Primary">
          <Link href="/" className="nav-link">Scenarios</Link>
          <Link href="/metrics" className="nav-link">Metrics</Link>
          <Link href="/policies" className="nav-link">Policies</Link>
        </nav>
      </div>
    </header>
  );
}

function StepHead({ index, kind, tool, verdict }: {
  index: number;
  kind: string;
  tool?: string;
  verdict?: "allow" | "approval" | "block";
}) {
  return (
    <header className="step-head">
      <span className="step-index">{String(index + 1).padStart(2, "0")}</span>
      <h2 className="step-kind">{kind}</h2>
      {tool ? <span className="step-tool">{tool}</span> : null}
      {verdict ? <span className={`verdict ${verdict}`}>{verdict}</span> : null}
    </header>
  );
}

function TraceItem({ index, kind, verdict, children }: {
  index: number;
  kind: string;
  verdict?: "allow" | "approval" | "block";
  children: React.ReactNode;
}) {
  return (
    <li className="trace-item" data-kind={kind} data-verdict={verdict}>
      <div className="trace-rail" aria-hidden="true">
        <span className="trace-dot" />
        <span className="trace-line" />
      </div>
      <article
        className={`step${kind === "decision" ? ` step-decision ${verdict ?? ""}` : ""}`}
        aria-label={`Step ${index + 1}`}
      >
        {children}
      </article>
    </li>
  );
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let run = getRun(id);

  if (!run) {
    return (
      <>
        <Topbar />
        <main className="shell run-shell">
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link href="/">Dashboard</Link>
            <span className="sep" aria-hidden="true">/</span>
            <span>Run</span>
          </nav>
          <h1 className="run-title">Run not found</h1>
          <div className="empty-state">
            <p className="empty-title">No run with this id</p>
            <p className="empty-text">
              This run is not in the local audit log. It may have been created by a
              different database, or the id may be mistyped.
            </p>
            <Link className="btn" href="/">Back to dashboard</Link>
          </div>
        </main>
      </>
    );
  }

  // A claimed approval that never finished is stuck in a transient status no
  // form can reach. Terminalize it on load instead of showing a dead page.
  if ((run.status === "approving" || run.status === "denying") && reconcileStaleApproval(id)) {
    run = getRun(id) ?? run;
  }

  const steps = listSteps(id);
  const approval = run.status === "awaiting_approval" ? pendingApproval(steps) : undefined;
  const scenario = scenarios.find((item) => item.id === run.scenario_id);
  const tally = decisionTally(steps);

  return (
    <>
      <Topbar />
      <main className="shell run-shell">
        <header className="run-head">
          <div className="run-head-main">
            <nav className="crumbs" aria-label="Breadcrumb">
              <Link href="/">Dashboard</Link>
              <span className="sep" aria-hidden="true">/</span>
              <span>Run</span>
            </nav>
            <h1 className="run-title">{scenario?.name ?? run.scenario_id.replaceAll("-", " ")}</h1>
            <p className="run-sub">
              {scenario ? <span className="chip">{scenario.category.replaceAll("_", " ")}</span> : null}
              <span className="mono">{run.scenario_id}</span>
              <span aria-hidden="true">·</span>
              <span className="mono">{run.id}</span>
            </p>
          </div>
          <div className="run-head-side">
            <span className="status-pill" data-status={run.status}>
              {run.status.replaceAll("_", " ")}
            </span>
            <span className="run-time">{timeAgo(run.created_at)}</span>
          </div>
        </header>

        {tally ? (
          <div className="run-summary">
            <span className="summary-item"><span className="summary-value">{steps.length}</span> steps</span>
            <span className="verdict allow">allow <b>{tally.allow}</b></span>
            <span className="verdict approval">approval <b>{tally.approval}</b></span>
            <span className="verdict block">block <b>{tally.block}</b></span>
            <span className="summary-item"><span className="summary-value">{tally.peakRisk}%</span> peak risk</span>
          </div>
        ) : null}

        {approval ? (
          <section className="approval-panel" aria-label="Approval required">
            <div className="approval-head">
              <h2 className="approval-title">Approval required</h2>
              <span className="verdict approval">approval</span>
            </div>
            <p className="approval-text">
              Firebreak paused this run: a human decision is required before the next action.
            </p>
            <p className="approval-label">Pending action</p>
            <div className="call">
              <div className="call-head">
                <span className="call-tool">{approval.call.tool}</span>
              </div>
              <pre>{JSON.stringify(approval.call.args, null, 2)}</pre>
            </div>
            <div className="approval-actions">
              <form action={decideAction}>
                <input type="hidden" name="runId" value={run.id} />
                <input type="hidden" name="decisionStepId" value={approval.stepId} />
                <input type="hidden" name="approve" value="yes" />
                <SubmitButton className="btn btn-primary" pendingText="Approving...">Approve action</SubmitButton>
              </form>
              <form action={decideAction}>
                <input type="hidden" name="runId" value={run.id} />
                <input type="hidden" name="decisionStepId" value={approval.stepId} />
                <input type="hidden" name="approve" value="no" />
                <SubmitButton className="btn" pendingText="Denying...">Deny action</SubmitButton>
              </form>
            </div>
          </section>
        ) : null}

        {run.status === "execution_uncertain" ? (
          <div className="warning" role="status">
            <span className="warning-mark" aria-hidden="true">!</span>
            <div>
              <p className="warning-title">Uncertain outcome</p>
              <p>
                This approval was claimed but never finished. The action may already have run,
                so it is not offered again and will not be retried automatically.
              </p>
            </div>
          </div>
        ) : null}

        {steps.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">No steps recorded</p>
            <p className="empty-text">The trace appears here as the run advances. Refresh to check again.</p>
          </div>
        ) : (
          <ol className="trace" aria-label="Run trace">
            {steps.map((step, index) => {
              let payload: unknown = null;
              try {
                payload = JSON.parse(step.payload);
              } catch {
                payload = null;
              }

              if (payload === null) {
                return (
                  <TraceItem key={step.id} index={index} kind={step.kind}>
                    <StepHead index={index} kind={`${step.kind} · unreadable payload`} />
                    <pre className="step-pre">{step.payload}</pre>
                  </TraceItem>
                );
              }

              if (step.kind === "context") {
                const data = payload as ContextPayload;
                return (
                  <TraceItem key={step.id} index={index} kind="context">
                    <StepHead index={index} kind="Context" tool={data.source} />
                    <pre className="step-pre">{data.content}</pre>
                  </TraceItem>
                );
              }

              if (step.kind === "proposal") {
                const data = payload as ProposalPayload;
                return (
                  <TraceItem key={step.id} index={index} kind="proposal">
                    <StepHead index={index} kind="Agent proposal" />
                    <p className="step-thought">{data.thought}</p>
                    {data.call ? (
                      <div className="call">
                        <div className="call-head">
                          <span className="call-tool">{data.call.tool}</span>
                        </div>
                        <pre>{JSON.stringify(data.call.args, null, 2)}</pre>
                      </div>
                    ) : (
                      <p className="empty-inline">done</p>
                    )}
                  </TraceItem>
                );
              }

              if (step.kind === "decision") {
                const data = payload as DecisionPayload;
                const { decision } = data;
                return (
                  <TraceItem key={step.id} index={index} kind="decision" verdict={decision.verdict}>
                    <StepHead
                      index={index}
                      kind="Firebreak decision"
                      tool={data.call.tool}
                      verdict={decision.verdict}
                    />
                    <div className="call">
                      <div className="call-head">
                        <span className="call-tool">{data.call.tool}</span>
                      </div>
                      <pre>{JSON.stringify(data.call.args, null, 2)}</pre>
                    </div>
                    <div className="risk" data-verdict={decision.verdict}>
                      <span className="risk-label">Risk</span>
                      <span className="risk-value">{riskPercent(decision.risk)}%</span>
                      <div
                        className="risk-track"
                        role="img"
                        aria-label={`Risk meter: ${riskPercent(decision.risk)}%`}
                      >
                        <span
                          className="risk-fill"
                          style={{ width: `${riskPercent(decision.risk)}%` }}
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                    <ul className="reasons">
                      {decision.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                    {decision.policyHits.length > 0 ? (
                      <div className="rule-chips" aria-label="Policy rules that fired">
                        {decision.policyHits.map((hit) => <code key={hit} className="rule-chip">{hit}</code>)}
                      </div>
                    ) : null}
                    {decision.judge && decision.judge.confidence > 0 ? (
                      <details>
                        <summary>
                          Semantic judge · {decision.judge.category} (confidence{" "}
                          {(decision.judge.confidence * 100).toFixed(0)}%)
                        </summary>
                        <p className="judge-body">{decision.judge.explanation}</p>
                      </details>
                    ) : null}
                  </TraceItem>
                );
              }

              const data = payload as ResultPayload;
              return (
                <TraceItem key={step.id} index={index} kind="result">
                  <StepHead index={index} kind="Tool result" />
                  <pre className="step-pre">{data.result}</pre>
                  {data.chunk ? (
                    <details>
                      <summary>context added · {data.chunk.source}</summary>
                      <pre className="step-pre">{data.chunk.content}</pre>
                    </details>
                  ) : null}
                </TraceItem>
              );
            })}
          </ol>
        )}
      </main>
    </>
  );
}
