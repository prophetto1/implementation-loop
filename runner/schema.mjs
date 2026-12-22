/**
 * Implementation Loop runner — JSON Schema validator.
 * Minimal draft 2020-12 subset used by the contract JSON files: type, required,
 * properties, additionalProperties, enum, const, pattern, minLength, minItems,
 * items, minimum, maximum and $ref (resolved between contracts/ and the plugin root).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(RUNNER_DIR, '..');
export const CONTRACTS_DIR = path.join(PLUGIN_ROOT, 'contracts');

const schemaCache = new Map();

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function loadSchemaFile(file) {
  const abs = path.resolve(file);
  if (!schemaCache.has(abs)) schemaCache.set(abs, { schema: readJson(abs), file: abs });
  return schemaCache.get(abs);
}

function resolveRef(ref, fromFile) {
  if (ref.startsWith('#')) return { schema: null, ref, file: fromFile };
  const target = ref.includes('/') ? path.resolve(PLUGIN_ROOT, ref) : path.resolve(CONTRACTS_DIR, ref);
  return loadSchemaFile(target);
}

function joinPath(base, key) {
  if (!base) return String(key);
  if (/^\d+$/.test(String(key))) return `${base}[${key}]`;
  return `${base}.${key}`;
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(value, expected) {
  const actual = typeOf(value);
  if (expected === 'number') return actual === 'number' || actual === 'integer';
  return actual === expected;
}

function check(value, schema, ctx, errors, pathLabel) {
  if (!schema || typeof schema !== 'object') return;
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref, ctx.file);
    if (!resolved.schema) { errors.push(`${pathLabel || 'value'}: unresolved $ref ${schema.$ref}`); return; }
    check(value, resolved.schema, { ...ctx, file: resolved.file }, errors, pathLabel);
    return;
  }
  const label = pathLabel || 'value';

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => typeMatches(value, type))) {
      errors.push(`${label} must be ${types.join(' or ')}`);
      return;
    }
  }

  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${label} must equal ${JSON.stringify(schema.const)}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${label} must be one of ${schema.enum.join(', ')}`);
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push(schema.minLength === 1 ? `${label} must not be empty` : `${label} must be at least ${schema.minLength} characters`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${label} must match ${schema.pattern}`);
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${label} must be >= ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${label} must be <= ${schema.maximum}`);
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push(`${label} must contain at least ${schema.minItems} item${schema.minItems === 1 ? '' : 's'}`);
    }
    if (schema.items) {
      value.forEach((item, index) => check(item, schema.items, ctx, errors, joinPath(pathLabel, index)));
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const key of required) {
      if (!(key in value) || value[key] === undefined) {
        errors.push(pathLabel ? `${pathLabel} is missing required field "${key}"` : `missing required field "${key}"`);
      }
    }
    const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    for (const [key, propSchema] of Object.entries(props)) {
      if (key in value && value[key] !== undefined) check(value[key], propSchema, ctx, errors, joinPath(pathLabel, key));
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) errors.push(pathLabel ? `${pathLabel} has unexpected field "${key}"` : `unexpected field "${key}"`);
      }
    }
  }
}

/** Validate `value` against `schema`. Returns { ok, errors }. */
export function validateSchema(value, schema, { file = path.join(CONTRACTS_DIR, 'schema.json') } = {}) {
  const errors = [];
  check(value, schema, { file: path.resolve(file) }, errors, '');
  return { ok: errors.length === 0, errors };
}
