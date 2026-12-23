/**
 * Implementation Loop — SQLite storage helper (scripts/pipeline-db.mjs).
 * Uses Node's built-in node:sqlite (Node 22.5+ / 24); no dependencies.
 * The schema mirrors storage/schema.sql and is ensured on open.
 * Schema changes are applied as migrations and tracked with PRAGMA user_version.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 4;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  task_ref TEXT,
  stage INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  attempt INTEGER NOT NULL DEFAULT 1,
  repair_attempt INTEGER NOT NULL DEFAULT 0,
  loop_variant TEXT NOT NULL DEFAULT 'type1',
  back_attempts INTEGER NOT NULL DEFAULT 0,
  session_mode TEXT,
  plan_hash TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  stage INTEGER NOT NULL,
  action TEXT NOT NULL,
  verdict TEXT,
  note TEXT,
  artifact TEXT,
  artifact_sha256 TEXT,
  attempt INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS findings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  stage INTEGER NOT NULL,
  finding_id TEXT,
  severity TEXT,
  requirement TEXT,
  summary TEXT NOT NULL,
  disposition TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS watch_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  watch_stage INTEGER NOT NULL,
  status TEXT NOT NULL,
  irregularity_count INTEGER NOT NULL DEFAULT 0,
  artifact_sha256 TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS watch_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  watch_stage INTEGER NOT NULL,
  w_id TEXT,
  category TEXT,
  observation TEXT,
  evidence TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS blind_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  triggered_by TEXT,
  assessment TEXT,
  findings_count INTEGER NOT NULL DEFAULT 0,
  blocking INTEGER NOT NULL DEFAULT 0,
  artifact_sha256 TEXT,
  created_at TEXT NOT NULL
);
`;

function columnNames(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
}

function ensureColumn(db, table, column, definition) {
  if (!columnNames(db, table).has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/** Apply schema migrations for databases created by earlier plugin versions. */
function migrate(db) {
  db.exec(SCHEMA);
  // v1 -> v2: repair cycle counter + artifact hash on stage events
  ensureColumn(db, 'runs', 'repair_attempt', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'runs', 'session_mode', 'TEXT');
  ensureColumn(db, 'stage_events', 'artifact_sha256', 'TEXT');
  // v2 -> v3: watchtower + blind review telemetry tables are created by SCHEMA above.
  // v3 -> v4: loop variant profile + shared back-edge attempt counter (Type 2).
  ensureColumn(db, 'runs', 'loop_variant', "TEXT NOT NULL DEFAULT 'type1'");
  ensureColumn(db, 'runs', 'back_attempts', 'INTEGER NOT NULL DEFAULT 0');
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (Number(current) < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
}

export function openPipelineDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

export function nowIso() {
  return new Date().toISOString();
}

export function createRun(db, { id, title, taskRef = null, sessionMode = null, variant = 'type1', at = nowIso() }) {
  db.prepare('INSERT INTO runs (id, title, task_ref, stage, status, attempt, repair_attempt, loop_variant, back_attempts, session_mode, created_at, updated_at) VALUES (?, ?, ?, 1, ?, 1, 0, ?, 0, ?, ?, ?)')
    .run(id, title, taskRef, 'active', variant, sessionMode, at, at);
  addEvent(db, { runId: id, stage: 1, action: 'enter', attempt: 1, at });
  return getRun(db, id);
}

export function getRun(db, id) {
  const row = db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
  return row ? { ...row } : null;
}

export function addEvent(db, { runId, stage, action, verdict = null, note = null, artifact = null, artifactSha256 = null, attempt = null, at = nowIso() }) {
  db.prepare('INSERT INTO stage_events (run_id, stage, action, verdict, note, artifact, artifact_sha256, attempt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(runId, stage, action, verdict, note, artifact, artifactSha256, attempt, at);
}

export function updateRun(db, id, fields) {
  const allowed = ['stage', 'status', 'attempt', 'repair_attempt', 'back_attempts', 'session_mode', 'plan_hash', 'approved_by', 'approved_at', 'updated_at'];
  const keys = Object.keys(fields).filter((k) => allowed.includes(k));
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE runs SET ${sets} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
}

export function addFindings(db, { runId, stage, findings = [], at = nowIso() }) {
  const stmt = db.prepare('INSERT INTO findings (run_id, stage, finding_id, severity, requirement, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  // Schema-valid findings may omit the optional summary; fall back to the
  // descriptive fields required by findings.schema.json so nothing is dropped.
  const summaryOf = (f) => [f.summary, f.observed, f.requiredChange, f.expected, f.text, f.note]
    .find((value) => typeof value === 'string' && value.trim());
  for (const f of findings) {
    if (!f || typeof f !== 'object') continue;
    const summary = summaryOf(f);
    if (!summary) continue;
    stmt.run(runId, stage, f.id ?? f.finding_id ?? null, f.severity ?? null, f.requirement ?? null, summary.trim(), at);
  }
}

export function resolveFindings(db, runId, stages = null) {
  if (Array.isArray(stages) && stages.length) {
    const placeholders = stages.map(() => '?').join(', ');
    db.prepare(`UPDATE findings SET disposition = 'fixed', resolved_at = COALESCE(resolved_at, ?) WHERE run_id = ? AND disposition = 'open' AND stage IN (${placeholders})`)
      .run(nowIso(), runId, ...stages);
    return;
  }
  db.prepare("UPDATE findings SET disposition = 'fixed', resolved_at = COALESCE(resolved_at, ?) WHERE run_id = ? AND disposition = 'open'")
    .run(nowIso(), runId);
}

/** Persist a watchtower report summary + its irregularity rows (W-xx). */
export function addWatchReport(db, { runId, watchStage, report = {}, artifactSha256 = null, at = nowIso() }) {
  const irregularities = Array.isArray(report.irregularities) ? report.irregularities : [];
  db.prepare('INSERT INTO watch_reports (run_id, watch_stage, status, irregularity_count, artifact_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(runId, Number(watchStage), String(report.status || 'DONE'), irregularities.length, artifactSha256, at);
  const stmt = db.prepare('INSERT INTO watch_events (run_id, watch_stage, w_id, category, observation, evidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const item of irregularities) {
    if (!item || typeof item !== 'object') continue;
    stmt.run(runId, Number(watchStage), item.id ?? null, item.category ?? null, item.observation ?? null, item.evidence ?? null, at);
  }
  return { watchStage: Number(watchStage), irregularities: irregularities.length };
}

/** Persist a triggered blind review summary. */
export function addBlindReview(db, { runId, triggeredBy = [], report = {}, artifactSha256 = null, at = nowIso() }) {
  const findings = Array.isArray(report.findings) ? report.findings : [];
  const blocking = ['Incomplete', 'Needs rethinking'].includes(report.assessment)
    || findings.some((f) => f && f.severity === 'critical');
  const reasons = Array.isArray(triggeredBy) && triggeredBy.length
    ? triggeredBy.join(',')
    : (Array.isArray(report.triggeredBy) ? report.triggeredBy.join(',') : '');
  db.prepare('INSERT INTO blind_reviews (run_id, triggered_by, assessment, findings_count, blocking, artifact_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(runId, reasons, String(report.assessment || ''), findings.length, blocking ? 1 : 0, artifactSha256, at);
  return { assessment: report.assessment || null, findings: findings.length, blocking };
}

export function runSummary(db, id) {
  const run = getRun(db, id);
  if (!run) return null;
  const events = db.prepare('SELECT stage, action, verdict, note, artifact, artifact_sha256, attempt, created_at FROM stage_events WHERE run_id = ? ORDER BY id').all(id).map((r) => ({ ...r }));
  const findings = db.prepare('SELECT id, stage, finding_id, severity, requirement, summary, disposition, created_at, resolved_at FROM findings WHERE run_id = ? ORDER BY id').all(id).map((r) => ({ ...r }));
  const watchReports = db.prepare('SELECT id, watch_stage, status, irregularity_count, artifact_sha256, created_at FROM watch_reports WHERE run_id = ? ORDER BY id').all(id).map((r) => ({ ...r }));
  const watchEvents = db.prepare('SELECT id, watch_stage, w_id, category, observation, evidence, created_at FROM watch_events WHERE run_id = ? ORDER BY id').all(id).map((r) => ({ ...r }));
  const blindReviews = db.prepare('SELECT id, triggered_by, assessment, findings_count, blocking, artifact_sha256, created_at FROM blind_reviews WHERE run_id = ? ORDER BY id').all(id).map((r) => ({ ...r }));
  return { run, events, findings, watchReports, watchEvents, blindReviews };
}
