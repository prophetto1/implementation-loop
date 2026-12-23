/**
 * Launcher harness for the Implementation Loop runner — runs a local agent CLI
 * as a stage worker.
 *
 * Each dispatch is a fresh headless process in the target working directory.
 * The worker profile's `family` selects the CLI argument shape:
 *   prompt-file   <launcher> --prompt-file <prompt> --permission-mode bypassPermissions --no-memory
 *                 (Grok Build style; session ids via --session-id / --resume)
 *   query-file    <launcher> --query-file <prompt> --oneshot
 *                 (Hermes style; first call has no session flag and the
 *                 `session_id: ...` line in its output is captured into
 *                 sessions.json, later calls pass --resume <id>)
 *   stdin-dash    <launcher> -p -            (prompt on stdin; --session-id / --resume)
 *   stdin-print   <launcher> -p              (prompt on stdin; --session-id / --resume)
 * stdout + stderr are logged to runs/<run-id>/stage-<N>.worker.log.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

export const LAUNCHER_FAMILIES = {
  'prompt-file': (promptPath, extra = []) => ['--prompt-file', promptPath, '--permission-mode', 'bypassPermissions', '--no-memory', ...extra],
  'query-file': (promptPath, extra = []) => ['--query-file', promptPath, '--oneshot', ...extra],
  'stdin-dash': (promptPath, extra = []) => ['-p', '-', ...extra],
  'stdin-print': (promptPath, extra = []) => ['-p', ...extra],
};

export function launcherFamily(launcher, family = null) {
  const wanted = String(family || '').toLowerCase();
  if (Object.hasOwn(LAUNCHER_FAMILIES, wanted)) return wanted;
  const name = path.basename(String(launcher || '')).toLowerCase().replace(/\.(cmd|exe|bat)$/, '');
  for (const known of Object.keys(LAUNCHER_FAMILIES)) if (name.includes(known)) return known;
  throw new Error(`unknown launcher family for "${launcher}" (set "family" to ${Object.keys(LAUNCHER_FAMILIES).join(' | ')})`);
}

export function launcherArgs(family, promptPath, extraArgs = []) {
  const shape = LAUNCHER_FAMILIES[family];
  if (!shape) throw new Error(`unknown launcher family "${family}"`);
  return shape(promptPath, extraArgs);
}

// Families whose CLI accepts `--session-id <new uuid>` and `--resume <uuid>`.
const UUID_SESSION_FAMILIES = new Set(['prompt-file', 'stdin-print', 'stdin-dash']);
// Families whose CLI creates its own session id and prints `session_id: <id>`
// (Hermes); the id is captured from the output and passed back with --resume.
const CAPTURED_SESSION_FAMILIES = new Set(['query-file']);

function readSessions(runDir) {
  try { return JSON.parse(fs.readFileSync(path.join(runDir, 'sessions.json'), 'utf8')); } catch { return {}; }
}
function writeSessions(runDir, sessions) {
  fs.writeFileSync(path.join(runDir, 'sessions.json'), JSON.stringify(sessions, null, 2) + '\n', 'utf8');
}

/** Read or create the session id for a session key under runs/<run-id>/sessions.json. */
function promptSessionArgs(runDir, sessionKey, log, cwd = process.cwd()) {
  if (!sessionKey) return [];
  const sessions = readSessions(runDir);
  if (sessions[sessionKey] && sessions[sessionKey].id) {
    log.write(`[launcher] resume session ${sessionKey} -> ${sessions[sessionKey].id}\n`);
    return ['--resume', sessions[sessionKey].id];
  }
  const id = randomUUID();
  sessions[sessionKey] = { id, harness: 'uuid', cwd, startedAt: new Date().toISOString() };
  writeSessions(runDir, sessions);
  log.write(`[launcher] new session ${sessionKey} -> ${id}\n`);
  return ['--session-id', id];
}

/** Hermes-style: resume with the stored id, or start plain and capture the id from output. */
function capturedSessionArgs(runDir, sessionKey, log) {
  if (!sessionKey) return [];
  const sessions = readSessions(runDir);
  if (sessions[sessionKey] && sessions[sessionKey].id) {
    log.write(`[launcher] resume session ${sessionKey} -> ${sessions[sessionKey].id}\n`);
    return ['--resume', sessions[sessionKey].id];
  }
  log.write(`[launcher] new session ${sessionKey} (id captured from launcher output)\n`);
  return [];
}

function recordCapturedSession(runDir, sessionKey, id, log, cwd = process.cwd()) {
  if (!sessionKey || !id) return;
  const sessions = readSessions(runDir);
  if (sessions[sessionKey] && sessions[sessionKey].id) return;
  sessions[sessionKey] = { id, harness: 'captured', cwd, startedAt: new Date().toISOString() };
  writeSessions(runDir, sessions);
  log.write(`[launcher] captured session ${sessionKey} -> ${id}\n`);
}

export function createLauncherHarness({ launcher, family = null, cwd = process.cwd(), timeoutMs = 0, extraArgs = [], env = {}, sessionKey = null } = {}) {
  if (!launcher) throw new Error('launcher harness needs a launcher command (see workerProfiles in runner.config.json)');
  const fam = launcherFamily(launcher, family);
  return {
    launcher,
    family: fam,
    sessionKey,
    async dispatch({ stage, runId, attempt, skill, promptPath, artifactPath, runDir, allowedVerdicts, watch = false, blindReview = false, role = null }) {
      const logPath = path.join(runDir, blindReview ? 'blind-review.worker.log' : watch ? `stage-${stage}.watch.worker.log` : `stage-${stage}.worker.log`);
      const log = fs.createWriteStream(logPath, { flags: 'a' });
      log.write(`[launcher] ${launcher} (${fam})${sessionKey ? ' session ' + sessionKey : ''} · run ${runId} · stage ${stage} · attempt ${attempt} · skill ${skill}\n`);
      let sessionArgs = [];
      if (sessionKey && UUID_SESSION_FAMILIES.has(fam)) sessionArgs = promptSessionArgs(runDir, sessionKey, log, cwd);
      else if (sessionKey && CAPTURED_SESSION_FAMILIES.has(fam)) sessionArgs = capturedSessionArgs(runDir, sessionKey, log);
      const args = [...sessionArgs, ...launcherArgs(fam, promptPath, extraArgs)];
      log.write(`[launcher] cwd ${cwd}\n[launcher] args ${args.map((a) => JSON.stringify(a)).join(' ')}\n`);
      let input = null;
      if (fam === 'stdin-dash' || fam === 'stdin-print') input = fs.readFileSync(promptPath, 'utf8');
      const childEnv = {
        ...process.env,
        ...env,
        PIPELINE_RUN_ID: String(runId),
        PIPELINE_STAGE: String(stage),
        PIPELINE_ATTEMPT: String(attempt),
        PIPELINE_RUN_DIR: runDir,
        PIPELINE_SKILL: skill,
        PIPELINE_PROMPT_FILE: promptPath,
        PIPELINE_ARTIFACT_FILE: artifactPath,
        PIPELINE_ALLOWED_VERDICTS: (allowedVerdicts || []).join(','),
        PIPELINE_WATCH: watch ? '1' : '',
        PIPELINE_BLIND_REVIEW: blindReview ? '1' : '',
        PIPELINE_ROLE: blindReview ? (role || 'blind-reviewer') : watch ? (role || 'watcher') : (role || 'stage'),
      };
      const isWindows = process.platform === 'win32';
      const command = isWindows ? (process.env.ComSpec || 'cmd.exe') : launcher;
      const quoteForCmd = (part) => {
        const text = String(part);
        return /[\s"&|<>^()]/.test(text) ? `"${text.replace(/"/g, '')}"` : text;
      };
      const commandLine = [launcher, ...args].map(quoteForCmd).join(' ');
      const commandArgs = isWindows ? ['/d', '/s', '/c', commandLine] : args;
      await new Promise((resolve, reject) => {
        const child = spawn(command, commandArgs, { shell: false, cwd, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: isWindows });
        let timedOut = false;
        let timer = null;
        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            timedOut = true;
            try { child.kill(); } catch {}
          }, timeoutMs);
        }
        // Captured-session launchers (Hermes) print `session_id: <id>` in their
        // output; keep the combined output so the id can be stored for resume.
        let outputText = '';
        const capture = CAPTURED_SESSION_FAMILIES.has(fam) && sessionKey;
        child.stdout.on('data', (chunk) => { log.write(chunk); if (capture) outputText += chunk.toString(); });
        child.stderr.on('data', (chunk) => { log.write(chunk); if (capture) outputText += chunk.toString(); });
        child.on('error', (error) => { if (timer) clearTimeout(timer); log.end(); reject(error); });
        child.on('exit', (code, signal) => {
          if (timer) clearTimeout(timer);
          // Capture the printed session id before closing the log stream.
          if (!timedOut && code === 0 && capture) {
            const match = outputText.match(/session_id:\s*([A-Za-z0-9._-]+)/);
            if (match) recordCapturedSession(runDir, sessionKey, match[1], log, cwd);
          }
          log.write(`\n[launcher] exit ${code ?? signal ?? '?'}${timedOut ? ' (timeout)' : ''}\n`);
          log.end();
          if (timedOut) reject(new Error(`stage ${stage} worker ${launcher} timed out after ${timeoutMs}ms`));
          else if (code === 0) resolve();
          else reject(new Error(`stage ${stage} worker ${launcher} exited ${code ?? signal ?? 'without code'} (see ${logPath})`));
        });
        if (input !== null) child.stdin.end(input); else child.stdin.end();
      });
      if (!fs.existsSync(artifactPath)) throw new Error(`stage ${stage} ${blindReview ? 'blind reviewer' : watch ? 'watcher' : 'worker'} ${launcher} finished without writing the output JSON (${path.basename(artifactPath)})`);
    },
  };
}
