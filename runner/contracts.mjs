/**
 * Implementation Loop runner — JSON contract loader.
 * The JSON files in ../contracts are the single source of truth for stage
 * metadata (skill, artifact, verdicts, role), required artifact sections,
 * machine checks, the watchtower observer and the machine contract.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONTRACTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'contracts');

const cache = new Map();

export function contractFileNames() {
  return fs.readdirSync(CONTRACTS_DIR).filter((name) => name.endsWith('.json')).sort();
}

export function loadContractFile(name) {
  if (!cache.has(name)) {
    const file = path.join(CONTRACTS_DIR, name);
    cache.set(name, JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
  }
  return cache.get(name);
}

export function stageNumbers() {
  return contractFileNames()
    .map((name) => /^(\d\d)-/.exec(name))
    .filter((match) => match && match[1] !== '00')
    .map((match) => Number(match[1]))
    .sort((a, b) => a - b);
}

export function stageContractFile(stage) {
  const prefix = `${String(Number(stage)).padStart(2, '0')}-`;
  const name = contractFileNames().find((file) => file.startsWith(prefix));
  if (!name) throw new Error(`no stage contract for stage ${stage} in ${CONTRACTS_DIR}`);
  return name;
}

export function loadStageContract(stage) {
  const file = stageContractFile(stage);
  return { file, contract: loadContractFile(file) };
}

export function loadWatchtowerContract() {
  return { file: 'watchtower.json', contract: loadContractFile('watchtower.json') };
}

export function loadMachineContract() {
  return { file: 'machine.json', contract: loadContractFile('machine.json') };
}

export function loadBlindReviewContract() {
  return { file: 'blind-review.json', contract: loadContractFile('blind-review.json') };
}

/** JSON contract files embedded in the stage prompt (or the watchtower prompt). */
export function promptContractFiles(stage, { watch = false } = {}) {
  if (watch) return ['watchtower.json', 'machine.json'];
  const names = [];
  if (Number(stage) === 1) names.push('00-run-input.json');
  names.push(stageContractFile(stage), 'machine.json');
  return names;
}
