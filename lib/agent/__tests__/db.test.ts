import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  addStep,
  claimApproval,
  createRun,
  getDb,
  getRun,
  listRuns,
  listSteps,
  setRunStatus,
} from "../../db";

const tempDir = mkdtempSync(path.join(tmpdir(), "firebreak-db-"));

beforeAll(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tempDir);
});

afterAll(() => {
  vi.restoreAllMocks();
  try {
    rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // The sqlite handle is still open on Windows; the OS temp folder can clean it up later.
  }
});

describe("db", () => {
  it("enables WAL and a busy timeout on open", () => {
    const db = getDb();
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    expect(db.prepare("PRAGMA busy_timeout").get()).toEqual({ timeout: 5000 });
  });

  it("assigns sequential step indexes per run", () => {
    const runId = createRun("scenario", "task");
    addStep(runId, "context", { n: 1 });
    addStep(runId, "proposal", { n: 2 });
    addStep(runId, "result", { n: 3 });

    expect(listSteps(runId).map((step) => step.idx)).toEqual([0, 1, 2]);
  });

  it("claims a pending approval exactly once", () => {
    const runId = createRun("scenario", "task");
    addStep(runId, "decision", { call: {}, decision: { verdict: "approval" } });
    const stepId = listSteps(runId).at(-1)!.id;
    setRunStatus(runId, "awaiting_approval");

    expect(claimApproval(runId, "approving", stepId)).toBe(true);
    expect(claimApproval(runId, "approving", stepId)).toBe(false);
    expect(getRun(runId)?.status).toBe("approving");
  });

  it("lists at most 20 runs", () => {
    for (let i = 0; i < 25; i += 1) createRun("scenario", "task");
    expect(listRuns()).toHaveLength(20);
  });
});
