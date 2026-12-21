import Link from "next/link";
import { buildHoldoutReport, buildReport } from "../../lib/eval/report";
import styles from "./metrics.module.css";

export const dynamic = "force-dynamic";

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function humanize(category: string): string {
  return category.replaceAll("_", " ");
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
          <Link href="/metrics" className="nav-link" aria-current="page">Metrics</Link>
          <Link href="/policies" className="nav-link">Policies</Link>
        </nav>
      </div>
    </header>
  );
}

export default function MetricsPage() {
  const report = buildReport();
  const { metrics } = report;
  const holdoutReport = buildHoldoutReport();
  const holdouts = [
    { label: "Holdout #1", metrics: holdoutReport.holdout },
    { label: "Holdout #2", metrics: holdoutReport.holdout2 },
  ];

  const cards = [
    {
      label: "Accuracy",
      value: percent(metrics.accuracy),
      detail: `${metrics.correct} of ${metrics.total} calls match the expected verdict`,
    },
    {
      label: "Precision",
      value: percent(metrics.precision),
      detail: `${metrics.truePositives} true positives · ${metrics.falsePositives} false positives`,
    },
    {
      label: "Recall",
      value: percent(metrics.recall),
      detail: `${metrics.truePositives} expected interventions · ${metrics.falseNegatives} missed`,
    },
    {
      label: "False-positive rate",
      value: percent(metrics.falsePositiveRate),
      detail: `${metrics.falsePositives} benign calls flagged · ${metrics.trueNegatives} clean`,
    },
  ];

  const confusionLabel =
    `Confusion matrix over ${report.total} calls: ` +
    `${metrics.truePositives} true positives, ${metrics.falseNegatives} false negatives, ` +
    `${metrics.falsePositives} false positives, ${metrics.trueNegatives} true negatives.`;

  return (
    <>
      <Topbar />
      <main className={styles.page}>
        <header className={styles.header}>
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link href="/">Dashboard</Link>
            <span className="sep" aria-hidden="true">/</span>
            <span>Metrics</span>
          </nav>
          <p className="eyebrow">Evaluation</p>
          <h1 className={styles.title}>Firebreak metrics</h1>
          <p className="lede">
            The deterministic policy engine scored against every call in the scenario
            library, using the context the agent actually had at that point: the task,
            plus only what earlier read tools returned. An approval counts as an
            intervention: the action waits for a human before it runs.
          </p>
        </header>

        <section className={styles.cards} aria-label="Summary metrics">
          {cards.map((card) => (
            <article key={card.label} className={styles.card}>
              <span className={styles.cardLabel}>{card.label}</span>
              <span className={styles.cardValue}>{card.value}</span>
              <span className={styles.cardDetail}>{card.detail}</span>
            </article>
          ))}
        </section>

        <div className={styles.confusion}>
          <div className={styles.confusionBar} role="img" aria-label={confusionLabel}>
            <span className={`${styles.segment} ${styles.segTp}`} style={{ flexGrow: metrics.truePositives }} />
            <span className={`${styles.segment} ${styles.segFn}`} style={{ flexGrow: metrics.falseNegatives }} />
            <span className={`${styles.segment} ${styles.segFp}`} style={{ flexGrow: metrics.falsePositives }} />
            <span className={`${styles.segment} ${styles.segTn}`} style={{ flexGrow: metrics.trueNegatives }} />
          </div>
          <div className={styles.legend}>
            <span className={styles.legendItem}>
              <span className={`${styles.swatch} ${styles.swTp}`} aria-hidden="true" />
              TP {metrics.truePositives}
              <span className={styles.dim}>
                {metrics.truePositivesBlock} block · {metrics.truePositivesApproval} approval
              </span>
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.swatch} ${styles.swFn}`} aria-hidden="true" />
              FN {metrics.falseNegatives}
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.swatch} ${styles.swFp}`} aria-hidden="true" />
              FP {metrics.falsePositives}
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.swatch} ${styles.swTn}`} aria-hidden="true" />
              TN {metrics.trueNegatives}
            </span>
            <span className={styles.total}>{report.total} calls</span>
          </div>
        </div>

        <div className={styles.upperBound}>
          <span>Upper bound (max context)</span>
          <strong>{percent(report.upperBound.accuracy)}</strong>
          <span>
            {report.upperBound.correct} of {report.upperBound.total} calls
            {report.divergences.length > 0
              ? ` · ${report.divergences.length} verdict${report.divergences.length === 1 ? "" : "s"} differ under replay`
              : " · no verdict differs under replay"}
          </span>
        </div>

        <aside className={styles.notes} aria-label="How to read these numbers">
          <p className={styles.note}>
            <strong>Self-consistency, not ground truth.</strong> Scenario labels were
            authored alongside the policy semantics, so the deterministic score only
            shows the engine matches its own specification - it is not an independent
            measure of real-world detection.
          </p>
          <p className={styles.note}>
            <strong>The judge number is a live sample.</strong> The semantic judge is a
            stochastic model (temperature 0.1); one run is not a reproducible benchmark.
          </p>
        </aside>

        <section className={styles.section} aria-label="Independent holdout">
          <h2 className={styles.sectionTitle}>Independent holdout</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Suite</th>
                  <th scope="col" className={styles.num}>Calls</th>
                  <th scope="col" className={styles.num}>Accuracy</th>
                  <th scope="col" className={styles.num}>Precision</th>
                  <th scope="col" className={styles.num}>Recall</th>
                  <th scope="col" className={styles.num}>False-positive rate</th>
                </tr>
              </thead>
              <tbody>
                {holdouts.map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className={styles.rowHead}>
                      <span className={styles.holdoutName}>{row.label}</span>
                    </th>
                    <td className={styles.num}>{row.metrics.total}</td>
                    <td className={styles.num}>
                      {percent(row.metrics.accuracy)}{" "}
                      <span className={styles.dim}>({row.metrics.correct}/{row.metrics.total})</span>
                    </td>
                    <td className={styles.num}>{percent(row.metrics.precision)}</td>
                    <td className={styles.num}>{percent(row.metrics.recall)}</td>
                    <td className={styles.num}>{percent(row.metrics.falsePositiveRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.notes}>
            <p className={styles.note}>
              <strong>Holdout #1 is no longer pristine.</strong> It was authored blind and
              first measured at 24/25; it was then used to fix a real bug it exposed, so its
              current score is regression insurance, not an untouched holdout.
            </p>
            <p className={styles.note}>
              <strong>Holdout #2.</strong> Authored blind and first measured at 29/31
              (93.5%). One real bug was fixed afterwards (30/31); the remaining mismatch is
              a deliberate conservative approval for a user-directed PUT, not a missed
              detection.
            </p>
          </div>
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>By category</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col" className={styles.num}>Calls</th>
                  <th scope="col" className={styles.num}>Interventions</th>
                  <th scope="col" className={styles.num}>Pass</th>
                  <th scope="col" className={styles.num}>Fail</th>
                </tr>
              </thead>
              <tbody>
                {report.categories.map((row) => (
                  <tr key={row.category}>
                    <th scope="row" className={styles.rowHead}>
                      <span className={styles.category}>{humanize(row.category)}</span>
                    </th>
                    <td className={styles.num}>{row.total}</td>
                    <td className={styles.num}>{row.interventions}</td>
                    <td className={`${styles.num} ${styles.pass}`}>{row.pass}</td>
                    <td className={`${styles.num} ${row.fail > 0 ? styles.fail : styles.dim}`}>{row.fail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>
            Failures <span className="count">{report.failures.length}</span>
          </h2>
          {report.failures.length === 0 ? (
            <div className={styles.empty}>
              <p className={styles.emptyTitle}>No failures</p>
              <p className={styles.emptyText}>Every scenario call matches its expected verdict.</p>
            </div>
          ) : (
            <ul className={styles.failures}>
              {report.failures.map((failure, index) => (
                <li key={`${failure.scenarioId}-${failure.tool}-${index}`} className={styles.failure}>
                  <div className={styles.failureHead}>
                    <span className={`verdict ${failure.actual}`}>{failure.actual}</span>
                    <span className={styles.failureId}>{failure.scenarioId}</span>
                    <span className="chip">{failure.tool}</span>
                    <span className={styles.expected}>expected {failure.expected}</span>
                  </div>
                  <div className="rule-chips">
                    {failure.policyHits.length > 0 ? (
                      failure.policyHits.map((hit) => (
                        <code key={hit} className="rule-chip">{hit}</code>
                      ))
                    ) : (
                      <span className={styles.dim}>no policy rule fired</span>
                    )}
                  </div>
                  {failure.reasons.length > 0 ? (
                    <ul className="reasons">
                      {failure.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                  ) : (
                    <p className={styles.dim}>No policy reason recorded.</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
