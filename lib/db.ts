import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

export interface RunRow {
  id: string;
  scenario_id: string;
  task: string;
  status: string;
  created_at: number;
}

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
  return db;
}

export function createRun(scenarioId: string, task: string): string {
  const id = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  getDb()
    .prepare("INSERT INTO runs (id, scenario_id, task, status, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, scenarioId, task, "running", Date.now());
  return id;
}

export function setRunStatus(id: string, status: string): void {
  getDb().prepare("UPDATE runs SET status = ? WHERE id = ?").run(status, id);
}

export function addStep(runId: string, kind: string, payload: unknown): void {
  const row = getDb()
    .prepare("SELECT COALESCE(MAX(idx), -1) + 1 AS n FROM steps WHERE run_id = ?")
    .get(runId) as { n: number };
  getDb()
    .prepare("INSERT INTO steps (id, run_id, idx, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(`step_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, runId, row.n, kind, JSON.stringify(payload), Date.now());
}

export function listRuns(): RunRow[] {
  return getDb().prepare("SELECT * FROM runs ORDER BY created_at DESC").all() as unknown as RunRow[];
}

export function getRun(id: string): RunRow | undefined {
  return getDb().prepare("SELECT * FROM runs WHERE id = ?").get(id) as unknown as RunRow | undefined;
}

export function listSteps(runId: string): StepRow[] {
  return getDb().prepare("SELECT * FROM steps WHERE run_id = ? ORDER BY idx ASC").all(runId) as unknown as StepRow[];
}
