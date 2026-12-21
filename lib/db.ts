import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

export interface RunRow {
  id: string;
  scenario_id: string;
  task: string;
  status: string;
  created_at: number;
  /** When the status last changed; null for rows created before the column existed. */
  updated_at: number | null;
}

/**
 * How long a claimed approval (approving/denying) may stay unfinished before
 * it is treated as a crashed decision. A live decideAction finishes in well
 * under this, so a longer stay means the process died or the terminal write
 * failed and nothing will ever move the run again.
 */
export const APPROVAL_CLAIM_STALE_MS = 60_000;

export interface StepRow {
  id: string;
  run_id: string;
  idx: number;
  kind: string;
  payload: string;
  created_at: number;
}

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  const dir = path.join(process.cwd(), "data");
  mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(path.join(dir, "firebreak.db"));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL,
      task TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS steps (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS steps_run_idx ON steps (run_id, idx);
  `);
  // Migration for databases created before the status timestamp existed:
  // reconciliation needs to know when a transient status was entered.
  const runColumns = db.prepare("PRAGMA table_info(runs)").all() as unknown as Array<{ name: string }>;
  if (!runColumns.some((column) => column.name === "updated_at")) {
    db.exec("ALTER TABLE runs ADD COLUMN updated_at INTEGER");
  }
  return db;
}

export function createRun(scenarioId: string, task: string): string {
  const id = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = Date.now();
  getDb()
    .prepare("INSERT INTO runs (id, scenario_id, task, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, scenarioId, task, "running", now, now);
  return id;
}

export function setRunStatus(id: string, status: string): void {
  getDb().prepare("UPDATE runs SET status = ?, updated_at = ? WHERE id = ?").run(status, Date.now(), id);
}

export function addStep(runId: string, kind: string, payload: unknown): void {
  const database = getDb();
  // The read of MAX(idx) and the INSERT must be one atomic unit, otherwise two
  // concurrent writers can both read the same idx and create duplicate steps.
  database.exec("BEGIN IMMEDIATE");
  try {
    const row = database
      .prepare("SELECT COALESCE(MAX(idx), -1) + 1 AS n FROM steps WHERE run_id = ?")
      .get(runId) as { n: number };
    database
      .prepare("INSERT INTO steps (id, run_id, idx, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(`step_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, runId, row.n, kind, JSON.stringify(payload), Date.now());
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Atomically moves a run out of "awaiting_approval" into the given status,
 * but only for the decision step the human actually saw.
 *
 * The check and the write share one BEGIN IMMEDIATE transaction: the latest
 * decision step is read and compared to `decisionStepId`, then the status is
 * updated in the same transaction. A stale tab (its step is no longer the
 * latest) or a replayed form (the run is no longer awaiting approval) loses
 * here and is never allowed to execute.
 */
export function claimApproval(runId: string, status: string, decisionStepId: string): boolean {
  const database = getDb();
  database.exec("BEGIN IMMEDIATE");
  try {
    const run = database.prepare("SELECT status FROM runs WHERE id = ?").get(runId) as
      | { status: string }
      | undefined;
    const latest = database
      .prepare("SELECT id FROM steps WHERE run_id = ? AND kind = 'decision' ORDER BY idx DESC LIMIT 1")
      .get(runId) as { id: string } | undefined;

    if (!run || run.status !== "awaiting_approval" || latest?.id !== decisionStepId) {
      database.exec("ROLLBACK");
      return false;
    }

    const outcome = database
      .prepare("UPDATE runs SET status = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_approval'")
      .run(status, Date.now(), runId);
    database.exec("COMMIT");
    return Number(outcome.changes) > 0;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Terminalizes a claimed approval that never finished (a crash, or a failed
 * terminal status write after the claim). The action may already have run, so
 * the only safe outcome is "execution_uncertain": never back to a decidable
 * state. A single guarded UPDATE keeps concurrent page loads from racing.
 */
export function reconcileStaleApproval(
  runId: string,
  staleAfterMs: number = APPROVAL_CLAIM_STALE_MS,
): boolean {
  const now = Date.now();
  const outcome = getDb()
    .prepare(
      `UPDATE runs SET status = 'execution_uncertain', updated_at = ?
       WHERE id = ? AND status IN ('approving', 'denying')
         AND COALESCE(updated_at, created_at) <= ?`,
    )
    .run(now, runId, now - staleAfterMs);
  return Number(outcome.changes) > 0;
}

/**
 * Runs left in "running" have no owner: the server action either finished (and
 * wrote a final status) or died with the request (crash, aborted POST, closed
 * tab). A single guarded UPDATE terminalizes the stale ones.
 */
export function reconcileStaleRuns(staleAfterMs: number = 10 * 60 * 1000): number {
  const now = Date.now();
  const outcome = getDb()
    .prepare(
      `UPDATE runs SET status = 'execution_uncertain', updated_at = ?
       WHERE status = 'running' AND COALESCE(updated_at, created_at) <= ?`,
    )
    .run(now, now - staleAfterMs);
  return Number(outcome.changes);
}

export function listRuns(): RunRow[] {
  return getDb()
    .prepare("SELECT * FROM runs ORDER BY created_at DESC LIMIT 20")
    .all() as unknown as RunRow[];
}

export function getRun(id: string): RunRow | undefined {
  return getDb().prepare("SELECT * FROM runs WHERE id = ?").get(id) as unknown as RunRow | undefined;
}

export function listSteps(runId: string): StepRow[] {
  return getDb().prepare("SELECT * FROM steps WHERE run_id = ? ORDER BY idx ASC").all(runId) as unknown as StepRow[];
}
