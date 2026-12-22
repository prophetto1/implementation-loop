/**
 * Command harness for the Implementation Loop runner — wires any external worker
 * (an agent CLI, a message tool, or any script) through one command.
 *
 * The command runs with these environment variables:
 *   PIPELINE_RUN_ID, PIPELINE_STAGE, PIPELINE_ATTEMPT, PIPELINE_RUN_DIR,
 *   PIPELINE_SKILL, PIPELINE_SKILL_DIR, PIPELINE_PROMPT_FILE,
 *   PIPELINE_ARTIFACT_FILE, PIPELINE_ALLOWED_VERDICTS
 * and must write the stage output JSON (contract schema + top-level verdict
 * envelope; the watcher sidecar writes the watch report JSON) before exiting 0.
 */
import { spawn } from 'node:child_process';

export function createCommandHarness({ command, cwd = process.cwd(), timeoutMs = 0, env = {} } = {}) {
  if (!command || !String(command).trim()) {
    throw new Error('command harness needs a command (runner.config.json "command" or --command)');
  }
  return {
    async dispatch({ stage, runId, attempt, skill, skillDir, promptPath, artifactPath, runDir, allowedVerdicts, watch = false, blindReview = false, role = null }) {
      const childEnv = {
        ...process.env,
        ...env,
        PIPELINE_RUN_ID: String(runId),
        PIPELINE_STAGE: String(stage),
        PIPELINE_ATTEMPT: String(attempt),
        PIPELINE_RUN_DIR: runDir,
        PIPELINE_SKILL: skill,
        PIPELINE_SKILL_DIR: skillDir,
        PIPELINE_PROMPT_FILE: promptPath,
        PIPELINE_ARTIFACT_FILE: artifactPath,
        PIPELINE_ALLOWED_VERDICTS: (allowedVerdicts || []).join(','),
        PIPELINE_WATCH: watch ? '1' : '',
        PIPELINE_BLIND_REVIEW: blindReview ? '1' : '',
        PIPELINE_ROLE: blindReview ? (role || 'blind-reviewer') : watch ? (role || 'watcher') : (role || 'stage'),
      };
      await new Promise((resolve, reject) => {
        const child = spawn(command, { shell: true, cwd, env: childEnv, stdio: 'inherit', windowsHide: true });
        let timer = null;
        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            try { child.kill(); } catch {}
            reject(new Error(`stage ${stage} worker timed out after ${timeoutMs}ms`));
          }, timeoutMs);
        }
        child.on('error', (error) => { if (timer) clearTimeout(timer); reject(error); });
        child.on('exit', (code, signal) => {
          if (timer) clearTimeout(timer);
          if (code === 0) resolve();
          else reject(new Error(`stage ${stage} worker exited ${code ?? signal ?? 'without code'}`));
        });
      });
    },
  };
}
