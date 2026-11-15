import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const schemaUrl = new URL('../../schema/wishlist.schema.json', import.meta.url);
export const schema = JSON.parse(readFileSync(schemaUrl, 'utf8'));

const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, strictRequired: false });
addFormats(ajv, ['date', 'uri']);
const validate = ajv.compile(schema);

const HINTS = {
  checked_at: 'a price is set, so add the date it was checked as YYYY-MM-DD',
};

function formatPath(instancePath) {
  if (!instancePath) return 'top level';
  return instancePath
    .split('/')
    .slice(1)
    .map((part) => (/^\d+$/.test(part) ? `[${part}]` : `.${part}`))
    .join('')
    .replace(/^\./, '');
}

function describe(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'string') return JSON.stringify(value.length > 40 ? value.slice(0, 40) + '...' : value);
  return typeof value === 'object' ? 'an object' : String(value);
}

function valueAt(data, instancePath) {
  return instancePath
    .split('/')
    .slice(1)
    .reduce((node, key) => (node == null ? undefined : node[key]), data);
}

function message(err, data) {
  const where = formatPath(err.instancePath);
  const got = describe(valueAt(data, err.instancePath));
  switch (err.keyword) {
    case 'required': {
      const field = err.params.missingProperty;
      return `${where}: missing field "${field}"` + (HINTS[field] ? ` (${HINTS[field]})` : '');
    }
    case 'additionalProperties':
      return `${where}: unknown field "${err.params.additionalProperty}"`;
    case 'type':
      return `${where}: expected ${err.params.type}, got ${got}`;
    case 'anyOf':
      return `${where}: expected a number or null, got ${got}`;
    case 'format':
      return err.params.format === 'date'
        ? `${where}: expected a date like 2026-11-15, got ${got}`
        : `${where}: expected a full URL starting with https://, got ${got}`;
    case 'enum':
      return `${where}: expected one of ${err.params.allowedValues.map((v) => JSON.stringify(v)).join(', ')}, got ${got}`;
    case 'const':
      return `${where}: expected ${JSON.stringify(err.params.allowedValue)}, got ${got}`;
    case 'pattern':
      return where.endsWith('currency') || where.endsWith('currency_default')
        ? `${where}: expected a three-letter currency code like EUR, got ${got}`
        : `${where}: expected lowercase letters, digits and hyphens, got ${got}`;
    case 'minimum':
      return `${where}: must not be negative, got ${got}`;
    case 'minItems':
      return `${where}: the list is empty, add at least one item`;
    case 'minLength':
      return `${where}: must not be empty`;
    case 'maxLength':
      return `${where}: too long, at most ${err.params.limit} characters`;
    default:
      return `${where}: ${err.message}`;
  }
}

export function validateWishlist(data) {
  if (validate(data)) return { ok: true, errors: [] };
  // anyOf already says "number or null", so the per-branch type errors under it are noise.
  const anyOfPaths = new Set(validate.errors.filter((e) => e.keyword === 'anyOf').map((e) => e.instancePath));
  const errors = validate.errors
    .filter((e) => e.keyword !== 'if')
    .filter((e) => !(anyOfPaths.has(e.instancePath) && e.schemaPath.includes('/anyOf/')))
    .map((e) => message(e, data));
  return { ok: false, errors: [...new Set(errors)] };
}

export function parseWishlist(text) {
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch (err) {
    const pos = Number(/position (\d+)/.exec(err.message)?.[1]);
    if (Number.isNaN(pos)) return { ok: false, errors: [`not valid JSON: ${err.message}`] };
    const before = text.slice(0, pos).split('\n');
    const line = before.length;
    const column = before.at(-1).length + 1;
    const excerpt = text.split('\n')[line - 1].trim().slice(0, 80) || '(the text ends here)';
    return { ok: false, errors: [`not valid JSON at line ${line}, column ${column}: ${excerpt}`] };
  }
}
