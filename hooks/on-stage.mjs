/**
 * Implementation Loop — stage hook (hooks/on-stage.mjs).
 * Called by scripts/pipeline.mjs after every stage transition. Receives
 * { action, run, fromStage, toStage, verdict, note }; returns { ok: true }.
 * Keep side effects small: this is where notifications or external syncs go.
 */
export function onStage(event) {
  const run = event.run || {};
  const target = event.toStage === 'done' ? 'done' : `stage ${event.toStage}`;
  console.log(`[hook:on-stage] ${run.id || 'run'} · ${event.action} · stage ${event.fromStage} -> ${target}${event.verdict ? ' (' + event.verdict + ')' : ''}`);
  return { ok: true };
}
