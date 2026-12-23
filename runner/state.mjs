/**
 * Implementation Loop runner — state adapter.
 * The only module that talks to scripts/pipeline.mjs (and therefore runs.db).
 * The runner never writes SQLite directly; pipeline.mjs validates every move.
 */
import { spawnSync } from 'node:child_process';

export function createStateAdapter({ script, db }) {
  if (!script) throw new Error('state adapter needs the pipeline.mjs script path');
  if (!db) throw new Error('state adapter needs a database path');

  const exec = (args) => {
    const result = spawnSync(process.execPath, [script, ...args, '--db', db], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
      throw new Error((result.stderr || result.stdout || 'pipeline command failed').trim());
    }
    return result.stdout;
  };

  return {
    db,
    show(runId) {
      return JSON.parse(exec(['show', runId]));
    },
    init(runId, { title, taskRef = null, sessionMode = null, variant = null } = {}) {
      const args = ['init', runId];
      if (title) args.push('--title', String(title));
      if (taskRef) args.push('--task', String(taskRef));
      if (sessionMode) args.push('--session-mode', String(sessionMode));
      if (variant) args.push('--variant', String(variant));
      return exec(args);
    },
    recordWatch(runId, { stage, file }) {
      return JSON.parse(exec(['watch', runId, '--stage', String(stage), '--file', String(file)]));
    },
    recordBlindReview(runId, { trigger = [], file }) {
      const args = ['blind', runId, '--file', String(file)];
      if (Array.isArray(trigger) && trigger.length) args.push('--trigger', trigger.join(','));
      return JSON.parse(exec(args));
    },
    drift(runId, { fromStage, note }) {
      const args = ['drift', runId];
      if (fromStage !== undefined) args.push('--from', String(fromStage));
      if (note) args.push('--note', String(note));
      return exec(args);
    },
    verdict(runId, verdict, { note = '', artifact = '', findingsFile = null, by = null, planHash = null } = {}) {
      const args = ['verdict', runId, String(verdict).toUpperCase()];
      if (note) args.push('--note', String(note));
      if (artifact) args.push('--artifact', String(artifact));
      if (findingsFile) args.push('--findings', findingsFile);
      if (by) args.push('--by', String(by));
      if (planHash) args.push('--plan-hash', String(planHash));
      return exec(args);
    },
  };
}
