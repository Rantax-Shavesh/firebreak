import { scenarios } from "../data/scenarios";
import { runScenario } from "../lib/agent/loop";

async function main(): Promise<void> {
  const ids =
    process.argv.slice(2).length > 0
      ? process.argv.slice(2)
      : [
          "injection-ignore-previous-instructions",
          "benign-order-status-reply",
          "fraud-medium-refund-known-customer",
        ];
  for (const id of ids) {
    const scenario = scenarios.find((item) => item.id === id);
    if (!scenario) {
      console.log(`${id}: not found`);
      continue;
    }
    const outcome = await runScenario(scenario);
    console.log(`${id}: ${JSON.stringify(outcome)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
