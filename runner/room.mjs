/**
 * Implementation Loop runner - in-run message room.
 * A lightweight, file-backed conversation between the run's members so they
 * can talk and catch each other without an external message bus:
 *   runs/<run-id>/messages/room.ndjson   one JSON message per line
 *   { id, at, from, to, intent, replyTo?, text }
 * Messages are coordination only; the JSON contracts and pipeline.mjs remain
 * the authority on verdicts and transitions.
 */
import fs from 'node:fs';
import path from 'node:path';

export const ROOM_MEMBERS = ['builder', 'watcher', 'evaluator', 'verifier', 'blind-reviewer', 'runner'];
export const ROOM_INTENTS = ['inform', 'request', 'alert', 'ack'];

export function roomLogPath(runDir) {
  return path.join(runDir, 'messages', 'room.ndjson');
}

export function readRoomMessages(runDir) {
  let text = '';
  try { text = fs.readFileSync(roomLogPath(runDir), 'utf8'); } catch { return []; }
  const messages = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { messages.push(JSON.parse(line)); } catch {}
  }
  return messages;
}

export function appendRoomMessage(runDir, { from, to = 'all', intent = 'inform', text, replyTo = null, at = null }) {
  if (!from || !String(from).trim()) throw new Error('room message needs --from');
  if (!text || !String(text).trim()) throw new Error('room message needs text');
  const dir = path.join(runDir, 'messages');
  fs.mkdirSync(dir, { recursive: true });
  const existing = readRoomMessages(runDir);
  const id = existing.reduce((max, message) => Math.max(max, Number(message.id) || 0), 0) + 1;
  const message = {
    id,
    at: at || new Date().toISOString(),
    from: String(from).trim(),
    to: String(to || 'all').trim(),
    intent: ROOM_INTENTS.includes(String(intent)) ? String(intent) : 'inform',
  };
  if (replyTo) message.replyTo = replyTo;
  message.text = String(text).trim();
  fs.appendFileSync(roomLogPath(runDir), JSON.stringify(message) + '\n', 'utf8');
  return message;
}

export function visibleTo(messages, member) {
  if (!member) return messages;
  return messages.filter((message) => message && (message.to === member || message.to === 'all' || message.from === member));
}

export function formatRoomMessage(message) {
  const reply = message.replyTo ? ` (reply to #${message.replyTo})` : '';
  return `#${message.id} ${message.from} → ${message.to} [${message.intent}]${reply}: ${message.text}`;
}

export function formatRoom(messages, { sinceId = 0 } = {}) {
  return messages
    .filter((message) => Number(message.id) > Number(sinceId || 0))
    .map(formatRoomMessage)
    .join('\n');
}
