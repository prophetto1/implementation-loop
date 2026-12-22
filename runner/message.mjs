#!/usr/bin/env node
/**
 * Implementation Loop - room message CLI for run members.
 * Members (builder, watcher, evaluator, verifier) use this to talk to each
 * other inside one run. The run folder defaults to PIPELINE_RUN_DIR (set by
 * the runner harness) and can be overridden with --run-dir.
 *
 *   node runner/message.mjs list  [--run-dir <dir>] [--since <id>] [--json]
 *   node runner/message.mjs inbox --to <member> [--since <id>] [--json]
 *   node runner/message.mjs send  --from <member> --to <member|all> [--intent inform|request|alert|ack] [--reply-to <id>] --text "..." | --file <path>
 */
import fs from 'node:fs';
import path from 'node:path';
import { appendRoomMessage, formatRoom, formatRoomMessage, readRoomMessages, visibleTo, ROOM_INTENTS, ROOM_MEMBERS } from './room.mjs';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i += 1; }
    } else positional.push(arg);
  }
  return { command: positional[0] || 'help', flags };
}

function usage() {
  return `Implementation Loop room messages

  node runner/message.mjs list  [--run-dir <dir>] [--since <id>] [--json]
  node runner/message.mjs inbox --to <member> [--since <id>] [--json]
  node runner/message.mjs send  --from <member> --to <member|all> [--intent ${ROOM_INTENTS.join('|')}] [--reply-to <id>] --text "..." | --file <path>

Members: ${ROOM_MEMBERS.join(', ')}
The run folder defaults to the PIPELINE_RUN_DIR environment variable set by the runner.`;
}

const { command, flags } = parseArgs(process.argv.slice(2));
const runDir = flags['run-dir'] || process.env.PIPELINE_RUN_DIR;
try {
  if (command === 'help' || flags.help) {
    console.log(usage());
    process.exit(0);
  }
  if (!runDir) throw new Error('no run folder: pass --run-dir <dir> or run inside a stage worker (PIPELINE_RUN_DIR)');
  if (command === 'list' || command === 'inbox') {
    const all = readRoomMessages(runDir);
    const to = command === 'inbox' ? (flags.to || process.env.PIPELINE_ROLE) : flags.to;
    const visible = to ? visibleTo(all, to) : all;
    const sinceId = Number(flags.since || 0);
    const messages = visible.filter((message) => Number(message.id) > sinceId);
    if (flags.json) { console.log(JSON.stringify(messages, null, 2)); process.exit(0); }
    if (!messages.length) { console.log('(no messages)'); process.exit(0); }
    console.log(messages.map(formatRoomMessage).join('\n'));
    process.exit(0);
  }
  if (command === 'send') {
    const from = flags.from || process.env.PIPELINE_ROLE;
    let text = typeof flags.text === 'string' ? flags.text : '';
    if (typeof flags.file === 'string') text = fs.readFileSync(path.resolve(flags.file), 'utf8');
    if (!text && !process.stdin.isTTY) text = fs.readFileSync(0, 'utf8');
    const message = appendRoomMessage(runDir, {
      from,
      to: flags.to || 'all',
      intent: flags.intent || 'inform',
      text,
      replyTo: flags['reply-to'] || null,
    });
    if (flags.json) console.log(JSON.stringify(message));
    else console.log(`sent #${message.id}: ${message.from} → ${message.to} [${message.intent}]`);
    process.exit(0);
  }
  console.error(`unknown command "${command}"\n\n${usage()}`);
  process.exit(2);
} catch (error) {
  console.error(`message error: ${error.message}`);
  process.exit(1);
}
