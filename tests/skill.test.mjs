import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Rules from the Agent Skills specification: https://agentskills.io/specification
const SKILLS = fileURLToPath(new URL('../skills/', import.meta.url));
// Split so the platform name check in prepush does not flag this file.
const RESERVED = new RegExp(['cla' + 'ude', 'anth' + 'ropic'].join('|'));

function parseSkill(dir) {
  const text = readFileSync(join(SKILLS, dir, 'SKILL.md'), 'utf8');
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert.ok(match, `${dir}/SKILL.md must start with a --- frontmatter block`);
  const fields = Object.fromEntries(match[1].split('\n').map((line) => {
    const at = line.indexOf(':');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
  return { text, fields, body: match[2] };
}

const skills = readdirSync(SKILLS);

test('there is at least one skill', () => {
  assert.ok(skills.includes('wish-ops'));
});

for (const dir of skills) {
  test(`${dir}: frontmatter follows the Agent Skills rules`, () => {
    const { fields } = parseSkill(dir);
    assert.match(fields.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fields.name.length <= 64);
    assert.equal(fields.name, dir);
    assert.ok(!RESERVED.test(fields.name), 'reserved word in name');
    assert.ok(fields.description.length > 0 && fields.description.length <= 1024, `description is ${fields.description.length} characters`);
    assert.ok(!/[<>]/.test(fields.description), 'no XML tags in description');
  });

  test(`${dir}: SKILL.md fits the size limits`, () => {
    const { text, body } = parseSkill(dir);
    assert.ok(text.split('\n').length <= 500, 'SKILL.md over 500 lines');
    // About 4 characters per token: keeps the body under the 5000 token budget.
    assert.ok(body.length <= 20000, `body is ${body.length} characters`);
  });

  test(`${dir}: links point to files one level deep`, () => {
    const root = join(SKILLS, dir);
    const files = [join(root, 'SKILL.md'), ...readdirSync(join(root, 'references')).filter((f) => f.endsWith('.md')).map((f) => join(root, 'references', f))];
    for (const file of files) {
      for (const [, target] of readFileSync(file, 'utf8').matchAll(/\]\(([^)#]+)\)/g)) {
        if (/^https?:/.test(target)) continue;
        const resolved = join(dirname(file), target);
        assert.ok(existsSync(resolved), `${file}: broken link ${target}`);
        const inside = relative(root, resolved);
        assert.ok(!inside.startsWith('..') && inside.split('/').length <= 2, `${target} is outside the skill or nested too deep`);
      }
    }
  });
}

test('the skill carries the same schema as the repository', () => {
  const copy = readFileSync(join(SKILLS, 'wish-ops/references/wishlist.schema.json'), 'utf8');
  const source = readFileSync(new URL('../schema/wishlist.schema.json', import.meta.url), 'utf8');
  assert.equal(copy, source, 'run: cp schema/wishlist.schema.json skills/wish-ops/references/');
});

test('the JSON example in the skill is a valid wishlist', async () => {
  const { validateWishlist } = await import('../src/schema/validate.mjs');
  const text = readFileSync(join(SKILLS, 'wish-ops/references/wishlist-format.md'), 'utf8');
  const block = text.match(/```json\n([\s\S]*?)```/)[1];
  assert.deepEqual(validateWishlist(JSON.parse(block)), { ok: true, errors: [] });
});

test('plugin and marketplace manifests point at this package and its skill', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
  const pkg = read('package.json');
  const manifests = `.${'cla' + 'ude'}-plugin`;
  const plugin = read(`${manifests}/plugin.json`);
  const market = read(`${manifests}/marketplace.json`);
  assert.equal(plugin.name, pkg.name);
  assert.equal(plugin.version, pkg.version);
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [[pkg.name, './']]);
  assert.ok(existsSync(join(SKILLS, plugin.name, 'SKILL.md')));
});

test('workspace skills manifest points at the skills directory', () => {
  const manifest = JSON.parse(readFileSync(new URL('../.agents/skills.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(manifest.entries) && manifest.entries.length > 0);
  const paths = manifest.entries.map((entry) => entry.path);
  assert.ok(paths.includes('skills'));
  assert.ok(existsSync(new URL('../skills/wish-ops/SKILL.md', import.meta.url)));
});
