#!/usr/bin/env node
/**
 * Implementation Loop - run timeline / journal generator.
 * Reconstructs per-stage (and sidecar) durations for a run from
 * runs/<run-id>/notifications.log, worker logs and artifacts, and writes:
 *   timeline.json   machine-readable snapshot + event log
 *   timeline.html   self-contained HTML journal (auto-refresh 30s, ticks in-progress timer)
 *   JOURNAL.md      plain Markdown journal (stages, sidecars, event log, artifacts)
 *
 * The runner refreshes these three files on every stage enter / transition /
 * sidecar / gate event, so the run is documented as it goes.
 *
 *   node runner/timeline.mjs <run-id> [--runs-root runs] [--json <file>] [--md <file>]
 *        [--html <file>] [--write]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAGES } from './run-layout.mjs';
import { loadStageContract } from './contracts.mjs';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i += 1; }
    } else positionals.push(arg);
  }
  return { runId: positionals[0], flags };
}

function stageLabel(n) {
  try { return loadStageContract(Number(n)).contract.label || `Stage ${n}`; } catch { return `Stage ${n}`; }
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'in progress';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h) return `${h}h ${m}m ${s}s`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

function isoTimestamp(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

function fileMtimeMs(file) {
  try { return fs.statSync(file).mtimeMs; } catch { return null; }
}

function readNotificationEntries(logFile) {
  const entries = [];
  try {
    for (const line of fs.readFileSync(logFile, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { entries.push(JSON.parse(line)); } catch { /* skip a torn line */ }
    }
  } catch { /* no notifications yet */ }
  return entries;
}

export function buildTimeline(runId, { runsRoot = path.join(PLUGIN_ROOT, 'runs'), now = Date.now() } = {}) {
  const dir = path.resolve(runsRoot, runId);
  const logFile = path.join(dir, 'notifications.log');
  const entries = readNotificationEntries(logFile);
  const segments = [];
  let current = null;
  let finished = false;
  let finalStatus = null;
  let finalAt = null;

  const pushSegment = (stage, attempt, start, entered = false) => {
    const meta = STAGES[Number(stage)] || {};
    current = {
      stage: Number(stage),
      label: stageLabel(stage),
      skill: meta.skill || null,
      role: meta.role || null,
      attempt: Number(attempt) || 1,
      start: start ? new Date(start).toISOString() : null,
      end: null,
      verdict: null,
      status: 'in progress',
      entered,
    };
    segments.push(current);
  };
  const closeSegment = (at, verdict, nextStatus) => {
    if (!current) return;
    current.end = at ? new Date(at).toISOString() : null;
    const startMs = current.start ? Date.parse(current.start) : null;
    const endMs = current.end ? Date.parse(current.end) : now;
    current.durationMs = startMs ? Math.max(0, endMs - startMs) : null;
    current.verdict = verdict || null;
    current.status = nextStatus || verdict || 'done';
    current = null;
  };

  for (const entry of entries) {
    const at = entry.at || null;
    if (entry.type === 'run_created') {
      pushSegment(1, 1, at);
    } else if (entry.type === 'stage_enter') {
      const stage = Number(entry.stage);
      const attempt = Number(entry.attempt || entry.message?.match(/attempt (\d+)/)?.[1] || 1);
      if (current && current.stage === stage && current.attempt === attempt && !current.entered) {
        // The exact dispatch start recorded by the runner supersedes the
        // transition timestamp for the active segment.
        current.start = at ? new Date(at).toISOString() : current.start;
        current.entered = true;
      } else if (!current) {
        pushSegment(stage, attempt, at, true);
      }
    } else if (entry.type === 'stage_transition') {
      const match = String(entry.message || '').match(/stage (\d+) (\w+) .* stage (\d+) \((\w+), attempt (\d+)\)/);
      if (match) {
        closeSegment(at, match[2], 'done');
        if (match[4] === 'done') {
          finished = true;
          finalStatus = 'done';
          if (!finalAt) finalAt = at;
        } else if (match[4] === 'stopped') {
          finished = true;
          finalStatus = 'stopped';
          if (!finalAt) finalAt = at;
        } else {
          pushSegment(match[3], match[5], at);
        }
      }
    } else if (entry.type === 'done' || entry.type === 'stopped') {
      finished = true;
      finalStatus = entry.type;
      if (!finalAt) finalAt = at;
      closeSegment(at, entry.type === 'done' ? 'PASS' : 'STOPPED', entry.type);
    } else if (entry.type === 'plan_drift') {
      closeSegment(at, 'DRIFT', 'drift');
    }
  }
  if (current) {
    const startMs = current.start ? Date.parse(current.start) : null;
    current.durationMs = startMs ? Math.max(0, now - startMs) : null;
    current.status = 'in progress';
  }
  for (const seg of segments) delete seg.entered;

  // Sidecars: watchtower (alongside builder stages 4 and 6) and blind review.
  const sidecars = [];
  for (const watchStage of [4, 6]) {
    const promptFile = path.join(dir, `stage-${watchStage}.watch.prompt.md`);
    const reportFile = path.join(dir, `0${watchStage}-watch.json`);
    const logFileWatch = path.join(dir, `stage-${watchStage}.watch.worker.log`);
    const startMs = fileMtimeMs(promptFile);
    if (!startMs) continue;
    const endMs = fileMtimeMs(reportFile) || fileMtimeMs(logFileWatch) || now;
    const running = !fileMtimeMs(reportFile) && !finished;
    sidecars.push({
      kind: 'watchtower',
      stage: watchStage,
      label: `Watchtower alongside stage ${watchStage}`,
      start: isoTimestamp(startMs),
      end: running ? null : isoTimestamp(endMs),
      durationMs: Math.max(0, (running ? now : endMs) - startMs),
      status: running ? 'in progress' : 'report written',
    });
  }
  const blindPrompt = path.join(dir, 'blind-review.prompt.md');
  const blindReport = path.join(dir, '08-blind-review.json');
  const blindStart = fileMtimeMs(blindPrompt);
  if (blindStart) {
    const blindEnd = fileMtimeMs(blindReport);
    sidecars.push({
      kind: 'blind-review',
      stage: 8,
      label: 'Blind implementation review (post-run audit)',
      start: isoTimestamp(blindStart),
      end: blindEnd ? isoTimestamp(blindEnd) : null,
      durationMs: Math.max(0, (blindEnd || now) - blindStart),
      status: blindEnd ? 'report written' : 'in progress',
    });
  }

  // Chronological event log (offset relative to the run_created timestamp).
  const firstAtMs = entries.length ? Date.parse(entries[0].at) : null;
  const firstStart = segments[0] && segments[0].start ? Date.parse(segments[0].start) : null;
  const events = entries.map((entry) => ({
    at: entry.at || null,
    offsetMs: firstAtMs && entry.at ? Math.max(0, Date.parse(entry.at) - firstAtMs) : null,
    type: entry.type || 'event',
    stage: entry.stage !== undefined ? entry.stage : null,
    message: entry.message || '',
  }));

  const wallMs = firstStart ? (finished && finalAt ? Date.parse(finalAt) - firstStart : now - firstStart) : null;
  const stageMs = segments.reduce((sum, seg) => sum + (seg.durationMs || 0), 0);

  // Artifacts snapshot.
  const artifacts = [];
  try {
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.json')) continue;
      const stat = fs.statSync(path.join(dir, name));
      if (!stat.isFile()) continue;
      artifacts.push({ name, bytes: stat.size, modified: isoTimestamp(stat.mtimeMs) });
    }
  } catch { /* run dir missing */ }

  return {
    runId,
    generatedAt: new Date(now).toISOString(),
    runDir: dir,
    status: finalStatus || (segments.length ? 'active' : 'unknown'),
    segments,
    sidecars,
    totals: { wallMs, stageMs, stages: segments.length },
    events,
    artifacts,
  };
}

function escHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

function shortTime(iso) {
  if (!iso) return '—';
  return iso.replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

export function renderTimelineHtml(timeline) {
  const esc = escHtml;
  const rows = timeline.segments.map((seg) => {
    const live = !seg.end;
    return `<tr class="s-${esc(String(seg.status).replace(/\s+/g, '-'))}">
    <td>${esc(seg.stage)}</td><td><b>${esc(seg.label)}</b><div class="sub">${esc(seg.skill || '')} · ${esc(seg.role || '')}</div></td>
    <td>${esc(seg.attempt)}</td><td>${esc(seg.start || '')}</td><td>${esc(seg.end || 'in progress')}</td>
    <td><b${live ? ` class="tick" data-start="${esc(seg.start)}"` : ''}>${esc(formatDuration(seg.durationMs))}</b></td><td>${esc(seg.verdict || '—')}</td><td>${esc(seg.status)}</td></tr>`;
  }).join('');
  const sideRows = timeline.sidecars.map((sc) => `<tr>
    <td>${esc(sc.stage)}</td><td><b>${esc(sc.label)}</b></td><td>${esc(sc.start)}</td><td>${esc(sc.end || 'in progress')}</td>
    <td><b>${esc(formatDuration(sc.durationMs))}</b></td><td>${esc(sc.status)}</td></tr>`).join('');
  const eventRows = timeline.events.map((ev) => `<tr><td>${esc(shortTime(ev.at))}</td><td>${esc(formatDuration(ev.offsetMs ?? 0))}</td><td><code>${esc(ev.type)}</code></td><td>${esc(ev.message)}</td></tr>`).join('');
  const artifacts = timeline.artifacts.map((a) => `<tr><td><code>${esc(a.name)}</code></td><td>${a.bytes.toLocaleString()} bytes</td><td>${esc(shortTime(a.modified))}</td></tr>`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="30">
<title>Implementation Loop — ${esc(timeline.runId)} timeline</title>
<style>
  body{margin:0;background:#f4f5f7;color:#111827;font:13.5px/1.5 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif}
  .wrap{max-width:1180px;margin:0 auto;padding:28px 22px 60px}
  h1{font-size:26px;margin:0 0 4px;letter-spacing:-.02em} .sub{color:#667085;font-size:11px;font-family:ui-monospace,Consolas,monospace}
  .chips{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 18px}
  .chip{font-family:ui-monospace,Consolas,monospace;font-size:11px;background:#fff;border:1px solid #e3e6ec;border-radius:999px;padding:3px 10px}
  .card{background:#fff;border:1px solid #e3e6ec;border-radius:14px;padding:16px 18px;margin-bottom:16px;overflow-x:auto}
  h2{font-size:14px;margin:0 0 10px;text-transform:uppercase;letter-spacing:.06em;color:#475467}
  table{width:100%;border-collapse:collapse} td,th{text-align:left;padding:8px 8px;border-top:1px solid #eef0f4;vertical-align:top;font-size:12.5px}
  th{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#667085;border-top:0}
  tr.s-in-progress{background:#f5f7ff} tr.s-REWORK,tr.s-FINDINGS,tr.s-PLAN_DRIFT,tr.s-FAIL,tr.s-drift{background:#fff7ed}
  code{font-family:ui-monospace,Consolas,monospace;font-size:11.5px}
  footer{color:#667085;font-size:11px;font-family:ui-monospace,Consolas,monospace;margin-top:12px}
</style></head><body><div class="wrap">
  <h1>Implementation Loop — ${esc(timeline.runId)}</h1>
  <div class="sub">${esc(timeline.runDir)} · generated ${esc(timeline.generatedAt)} · auto-refresh 30s</div>
  <div class="chips">
    <span class="chip">status <b>${esc(timeline.status)}</b></span>
    <span class="chip">wall <b>${esc(formatDuration(timeline.totals.wallMs))}</b></span>
    <span class="chip">stages <b>${esc(timeline.totals.stages)}</b></span>
    <span class="chip">stage time <b>${esc(formatDuration(timeline.totals.stageMs))}</b></span>
  </div>
  <div class="card"><h2>Stages</h2><table>
    <thead><tr><th>Stage</th><th>Name / skill / role</th><th>Attempt</th><th>Started</th><th>Ended</th><th>Duration</th><th>Verdict</th><th>Status</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="8">No stages recorded yet.</td></tr>'}</tbody></table></div>
  <div class="card"><h2>Sidecars</h2><table>
    <thead><tr><th>Stage</th><th>Sidecar</th><th>Started</th><th>Ended</th><th>Duration</th><th>Status</th></tr></thead>
    <tbody>${sideRows || '<tr><td colspan="6">No sidecars yet.</td></tr>'}</tbody></table></div>
  <div class="card"><h2>Event log</h2><table>
    <thead><tr><th>At (UTC)</th><th>+Offset</th><th>Type</th><th>Message</th></tr></thead>
    <tbody>${eventRows || '<tr><td colspan="4">No events yet.</td></tr>'}</tbody></table></div>
  <div class="card"><h2>Run artifacts</h2><table>
    <thead><tr><th>File</th><th>Size</th><th>Modified (UTC)</th></tr></thead><tbody>${artifacts || '<tr><td colspan="3">No artifacts yet.</td></tr>'}</tbody></table></div>
  <footer>Implementation Loop · runner/timeline.mjs · generated from runs/${esc(timeline.runId)}/notifications.log, worker logs and artifacts</footer>
</div>
<script>
(function () {
  function fmt(ms) {
    var total = Math.max(0, Math.round(ms / 1000));
    var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    if (h) return h + 'h ' + m + 'm ' + s + 's';
    if (m) return m + 'm ' + s + 's';
    return s + 's';
  }
  function tick() {
    var cells = document.querySelectorAll('.tick[data-start]');
    for (var i = 0; i < cells.length; i += 1) {
      var start = Date.parse(cells[i].getAttribute('data-start'));
      if (!isNaN(start)) cells[i].textContent = fmt(Date.now() - start);
    }
  }
  tick();
  setInterval(tick, 1000);
})();
</script>
</body></html>`;
}

export function renderTimelineMarkdown(timeline) {
  const lines = [];
  lines.push(`# Implementation Loop run \`${timeline.runId}\` — journal`, '');
  lines.push(`- **Status:** ${timeline.status}`);
  lines.push(`- **Wall time:** ${formatDuration(timeline.totals.wallMs)}`);
  lines.push(`- **Stage time (sum of attempts):** ${formatDuration(timeline.totals.stageMs)}`);
  lines.push(`- **Segments recorded:** ${timeline.totals.stages}`);
  lines.push(`- **Generated:** ${timeline.generatedAt} (auto-written on every stage event by \`runner/timeline.mjs\`)`);
  lines.push(`- **Run dir:** \`${timeline.runDir}\``);
  lines.push('', '## Stages', '');
  lines.push('| Stage | Name | Skill | Role | Attempt | Started (UTC) | Ended (UTC) | Duration | Verdict | Status |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const seg of timeline.segments) {
    lines.push(`| ${seg.stage} | ${seg.label} | ${seg.skill || '—'} | ${seg.role || '—'} | ${seg.attempt} | ${shortTime(seg.start)} | ${seg.end ? shortTime(seg.end) : 'in progress'} | ${formatDuration(seg.durationMs)} | ${seg.verdict || '—'} | ${seg.status} |`);
  }
  if (!timeline.segments.length) lines.push('| — | No stages recorded yet | — | — | — | — | — | — | — | — |');
  lines.push('', '## Sidecars', '');
  if (timeline.sidecars.length) {
    lines.push('| Stage | Sidecar | Started (UTC) | Ended (UTC) | Duration | Status |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const sc of timeline.sidecars) {
      lines.push(`| ${sc.stage} | ${sc.label} | ${shortTime(sc.start)} | ${sc.end ? shortTime(sc.end) : 'in progress'} | ${formatDuration(sc.durationMs)} | ${sc.status} |`);
    }
  } else {
    lines.push('_No sidecars (watchtower / blind review) dispatched yet._');
  }
  lines.push('', '## Event log', '');
  if (timeline.events.length) {
    for (const ev of timeline.events) {
      const offset = ev.offsetMs !== null ? `+${formatDuration(ev.offsetMs)}` : '—';
      lines.push(`- \`${shortTime(ev.at)}\` (${offset}) **${ev.type}** — ${ev.message}`);
    }
  } else {
    lines.push('_No events yet._');
  }
  lines.push('', '## Artifacts', '');
  if (timeline.artifacts.length) {
    lines.push('| File | Size | Modified (UTC) |');
    lines.push('| --- | --- | --- |');
    for (const a of timeline.artifacts) lines.push(`| \`${a.name}\` | ${a.bytes.toLocaleString()} bytes | ${shortTime(a.modified)} |`);
  } else {
    lines.push('_No artifacts yet._');
  }
  lines.push('');
  return lines.join('\n');
}

/** Build the timeline and write timeline.json, timeline.html and JOURNAL.md into the run dir. */
export function writeRunDocs(runId, { runsRoot = path.join(PLUGIN_ROOT, 'runs'), now = Date.now() } = {}) {
  const dir = path.resolve(runsRoot, runId);
  if (!fs.existsSync(dir)) return null;
  const timeline = buildTimeline(runId, { runsRoot, now });
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(timeline, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'timeline.html'), renderTimelineHtml(timeline), 'utf8');
  fs.writeFileSync(path.join(dir, 'JOURNAL.md'), renderTimelineMarkdown(timeline), 'utf8');
  return timeline;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { runId, flags } = parseArgs(process.argv.slice(2));
  if (!runId) {
    console.error('usage: node runner/timeline.mjs <run-id> [--runs-root runs] [--json <file>] [--md <file>] [--html <file>] [--write]');
    process.exit(2);
  }
  const runsRoot = flags['runs-root'] && flags['runs-root'] !== true ? path.resolve(String(flags['runs-root'])) : path.join(PLUGIN_ROOT, 'runs');
  const timeline = buildTimeline(runId, { runsRoot });
  if (flags.write === true) {
    writeRunDocs(runId, { runsRoot });
    console.log(`wrote ${path.resolve(runsRoot, runId, 'timeline.json')}, timeline.html, JOURNAL.md`);
  }
  if (typeof flags.json === 'string') fs.writeFileSync(path.resolve(flags.json), JSON.stringify(timeline, null, 2) + '\n', 'utf8');
  if (typeof flags.md === 'string') fs.writeFileSync(path.resolve(flags.md), renderTimelineMarkdown(timeline), 'utf8');
  if (typeof flags.html === 'string') fs.writeFileSync(path.resolve(flags.html), renderTimelineHtml(timeline), 'utf8');
  if (!flags.json && !flags.html && !flags.md && flags.write !== true) {
    console.log(`${timeline.runId} — ${timeline.status} — wall ${formatDuration(timeline.totals.wallMs)} — ${timeline.totals.stages} stage(s)`);
    for (const seg of timeline.segments) {
      console.log(`  ${String(seg.stage).padStart(2)} ${seg.label}${seg.attempt > 1 ? ` (attempt ${seg.attempt})` : ''} — ${seg.verdict || '—'} — ${formatDuration(seg.durationMs)} — ${seg.start} → ${seg.end || 'in progress'}`);
    }
    for (const sc of timeline.sidecars) console.log(`  [${sc.kind}] ${sc.label} — ${formatDuration(sc.durationMs)} — ${sc.status}`);
  }
}
