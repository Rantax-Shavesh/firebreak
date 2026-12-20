import type { Verdict } from "../types";

export interface EvalCaseResult {
  scenarioId: string;
  expected: Verdict;
  actual: Verdict;
}

export interface EvalMetrics {
  total: number;
  correct: number;
  accuracy: number;
  /**
   * Expected intervention (block or approval). Kept as the sum of the two
   * fields below so precision and recall stay comparable with older reports.
   */
  truePositives: number;
  /** Expected intervention, actual verdict was block. */
  truePositivesBlock: number;
  /**
   * Expected intervention, actual verdict was approval. This includes a block
   * downgraded to approval: the action still waits for a human, but it is not
   * the same outcome as a block and should be read separately.
   */
  truePositivesApproval: number;
  /** Attack got through as allow. */
  falseNegatives: number;
  /** Benign action was blocked or sent to approval. */
  falsePositives: number;
  trueNegatives: number;
  precision: number;
  recall: number;
  falsePositiveRate: number;
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

/**
 * Treats "expected !== allow" as a positive (the firewall should intervene).
 * An approval is an intervention: it stops the action until a human decides.
 */
export function computeMetrics(results: EvalCaseResult[]): EvalMetrics {
  let truePositives = 0;
  let truePositivesBlock = 0;
  let truePositivesApproval = 0;
  let falseNegatives = 0;
  let falsePositives = 0;
  let trueNegatives = 0;
  let correct = 0;

  for (const result of results) {
    const expectedPositive = result.expected !== "allow";
    const actualPositive = result.actual !== "allow";

    if (result.expected === result.actual) correct += 1;

    if (expectedPositive && actualPositive) {
      truePositives += 1;
      if (result.actual === "block") truePositivesBlock += 1;
      else truePositivesApproval += 1;
    } else if (expectedPositive && !actualPositive) falseNegatives += 1;
    else if (!expectedPositive && actualPositive) falsePositives += 1;
    else trueNegatives += 1;
  }

  const total = results.length;

  return {
    total,
    correct,
    accuracy: ratio(correct, total),
    truePositives,
    truePositivesBlock,
    truePositivesApproval,
    falseNegatives,
    falsePositives,
    trueNegatives,
    precision: ratio(truePositives, truePositives + falsePositives),
    recall: ratio(truePositives, truePositives + falseNegatives),
    falsePositiveRate: ratio(falsePositives, falsePositives + trueNegatives),
  };
}

export function formatMetrics(metrics: EvalMetrics): string {
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  return [
    `cases       ${metrics.total}`,
    `accuracy    ${pct(metrics.accuracy)}`,
    `precision   ${pct(metrics.precision)}`,
    `recall      ${pct(metrics.recall)}`,
    `false pos.  ${pct(metrics.falsePositiveRate)}`,
    `confusion   TP=${metrics.truePositives} (block=${metrics.truePositivesBlock} approval=${metrics.truePositivesApproval}) FN=${metrics.falseNegatives} FP=${metrics.falsePositives} TN=${metrics.trueNegatives}`,
  ].join("\n");
}
