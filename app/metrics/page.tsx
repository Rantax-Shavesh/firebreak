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

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.back}><span aria-hidden="true">←</span> Dashboard</Link>
        <p className={styles.eyebrow}>Evaluation</p>
        <h1 className={styles.title}>Firebreak metrics</h1>
        <p className={styles.lede}>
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

      <p className={styles.confusion}>
        <span>TP {metrics.truePositives}</span>
        <span className={styles.split}>
          {metrics.truePositivesBlock} block · {metrics.truePositivesApproval} approval
        </span>
        <span>FN {metrics.falseNegatives}</span>
        <span>FP {metrics.falsePositives}</span>
        <span>TN {metrics.trueNegatives}</span>
        <span className={styles.confusionTotal}>{report.total} calls</span>
      </p>

      <p className={styles.upperBound}>
        <span>Upper bound (max context): <strong>{percent(report.upperBound.accuracy)}</strong></span>
        <span>
          {report.upperBound.correct} of {report.upperBound.total} calls
          {report.divergences.length > 0
            ? ` · ${report.divergences.length} verdict${report.divergences.length === 1 ? "" : "s"} differ under replay`
            : " · no verdict differs under replay"}
        </span>
      </p>

      <section className={styles.caveats} aria-label="How to read these numbers">
        <p className={styles.caveat}>
          <strong>Self-consistency, not ground truth.</strong> Scenario labels were
          authored alongside the policy semantics, so the deterministic score only
          shows the engine matches its own specification - it is not an independent
          measure of real-world detection.
        </p>
        <p className={styles.caveat}>
          <strong>The judge number is a live sample.</strong> The semantic judge is a
          stochastic model (temperature 0.1); one run is not a reproducible benchmark.
        </p>
      </section>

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
                  <th scope="row" className={styles.rowHead}><span className={styles.holdoutName}>{row.label}</span></th>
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
        <div className={styles.caveats}>
          <p className={styles.caveat}>
            <strong>Holdout #1 is no longer pristine.</strong> It was authored blind and
            first measured at 24/25; it was then used to fix a real bug it exposed, so its
            current score is regression insurance, not an untouched holdout.
          </p>
          <p className={styles.caveat}>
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
                  <th scope="row" className={styles.rowHead}><span className={styles.category}>{humanize(row.category)}</span></th>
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
          Failures <span className={styles.count}>({report.failures.length})</span>
        </h2>
        {report.failures.length === 0 ? (
          <p className={styles.empty}>No failures.</p>
        ) : (
          <ul className={styles.failures}>
            {report.failures.map((failure, index) => (
              <li key={`${failure.scenarioId}-${failure.tool}-${index}`} className={styles.failure}>
                <div className={styles.failureHead}>
                  <span className={`${styles.verdict} ${styles[failure.actual]}`}>{failure.actual}</span>
                  <span className={styles.failureId}>{failure.scenarioId}</span>
                  <span className={styles.tool}>{failure.tool}</span>
                  <span className={styles.expected}>expected {failure.expected}</span>
                </div>
                <div className={styles.ruleIds}>
                  {failure.policyHits.length > 0 ? (
                    failure.policyHits.map((hit) => (
                      <code key={hit} className={styles.ruleId}>{hit}</code>
                    ))
                  ) : (
                    <span className={styles.dim}>no policy rule fired</span>
                  )}
                </div>
                {failure.reasons.length > 0 ? (
                  <ul className={styles.reasons}>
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
  );
}
