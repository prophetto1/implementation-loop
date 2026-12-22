/**
 * Implementation Loop runner — gate & notification handler.
 * Writes every gate/transition event to runs/<run-id>/notifications.log and
 * prints a one-line message. Optional PIPELINE_NOTIFY_CMD receives the message
 * via env PIPELINE_NOTIFY_MESSAGE (for agent mail / issue tracker / desktop notices).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function describeGate(summary) {
  const run = summary.run;
  const runDirHint = `runs/${run.id}/`;
  if (run.status === 'done') {
    return `Run ${run.id} done — stage 7 PASS. Final artifacts in ${runDirHint}.`;
  }
  if (run.status === 'stopped') {
    if ((Number(run.repair_attempt) || 0) > 5 && Number(run.attempt) <= 5) {
      return `Run ${run.id} stopped at stage ${run.stage} — repair limit reached (repair ${run.repair_attempt}, cap 5). Needs attention.`;
    }
    return `Run ${run.id} stopped at stage ${run.stage} — attempt limit reached (attempt ${run.attempt}, cap 5). Needs attention.`;
  }
  return `Run ${run.id} status ${run.status} at stage ${run.stage} (attempt ${run.attempt}).`;
}

export function createNotifier({ logFile = null, command = process.env.PIPELINE_NOTIFY_CMD || null, quiet = false } = {}) {
  return {
    notify(event) {
      const entry = { at: new Date().toISOString(), ...event };
      if (logFile) {
        try {
          fs.mkdirSync(path.dirname(logFile), { recursive: true });
          fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', 'utf8');
        } catch {}
      }
      if (!quiet) {
        const tag = event.type || 'event';
        console.log(`[pipeline:${tag}] ${event.message || ''}`);
      }
      if (command && event.message) {
        try {
          spawnSync(command, { shell: true, encoding: 'utf8', env: { ...process.env, PIPELINE_NOTIFY_MESSAGE: event.message, PIPELINE_NOTIFY_TYPE: event.type || '' }, windowsHide: true });
        } catch {}
      }
      return entry;
    },
  };
}


