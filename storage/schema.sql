-- Implementation Loop — SQLite run state (runs.db)
-- Created automatically on first run by scripts/pipeline-db.mjs (Node built-in sqlite).
-- Schema version is tracked with PRAGMA user_version (see pipeline-db.mjs MIGRATIONS).

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  task_ref TEXT,
  stage INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active', -- active | done | stopped
  attempt INTEGER NOT NULL DEFAULT 1,    -- plan rework attempts (stage 3 -> 2), capped at 5
  repair_attempt INTEGER NOT NULL DEFAULT 0, -- implementation repair cycles (5 <-> 6, 7 -> 6), capped at 5
  session_mode TEXT,                     -- optional label, e.g. "4 (builder, watcher, evaluator, verifier)"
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
  action TEXT NOT NULL,                    -- enter | verdict | loop | approve | gate | done
  verdict TEXT,
  note TEXT,
  artifact TEXT,
  artifact_sha256 TEXT,                    -- hash of the artifact file when it exists
  attempt INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS findings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  stage INTEGER NOT NULL,                  -- 3 (plan review), 5 (implementation review) or 7 (verification)
  finding_id TEXT,
  severity TEXT,
  requirement TEXT,
  summary TEXT NOT NULL,
  disposition TEXT NOT NULL DEFAULT 'open', -- open | fixed | rejected
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS watch_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  watch_stage INTEGER NOT NULL,            -- 4 (implementation) or 6 (remediation)
  status TEXT NOT NULL,
  irregularity_count INTEGER NOT NULL DEFAULT 0,
  artifact_sha256 TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  watch_stage INTEGER NOT NULL,
  w_id TEXT,                               -- W-xx
  category TEXT,                           -- drift | stall | scope_creep | unverified_claim | unsafe_move
  observation TEXT,
  evidence TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blind_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  triggered_by TEXT,                       -- iffy,periodic
  assessment TEXT,                         -- Solid | Functional but needs hardening | Incomplete | Needs rethinking
  findings_count INTEGER NOT NULL DEFAULT 0,
  blocking INTEGER NOT NULL DEFAULT 0,
  artifact_sha256 TEXT,
  created_at TEXT NOT NULL
);
