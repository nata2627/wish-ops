import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'cutout.py');
export const INSTALL_HINT = process.platform === 'win32'
  ? 'python -m venv .venv && .venv\\Scripts\\pip install "rembg[cpu]"'
  : 'python3 -m venv .venv && .venv/bin/pip install "rembg[cpu]"';

export class CutoutUnavailable extends Error {}

export function findPython(env = process.env, { win32 = process.platform === 'win32', root = ROOT } = {}) {
  if (env.WISH_OPS_PYTHON) return env.WISH_OPS_PYTHON;
  const venv = win32 ? join(root, '.venv', 'Scripts', 'python.exe') : join(root, '.venv', 'bin', 'python');
  if (existsSync(venv)) return venv;
  return win32 ? 'python' : 'python3';
}

function assertRembg(python) {
  const probe = spawnSync(python, ['-c', 'import rembg'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    throw new CutoutUnavailable(
      `--cutout needs rembg, which is not installed for ${python}.\n`
      + `Install it once from the wish-ops folder:\n  ${INSTALL_HINT}\n`
      + 'or point WISH_OPS_PYTHON at a Python that has rembg. The first run downloads the model: 176 MB for u2net, 4.6 MB for --model u2netp.',
    );
  }
}

function resolveModelHome(model, env = process.env) {
  if (env.U2NET_HOME) return env.U2NET_HOME;
  const home = homedir();
  const standard = join(home, '.u2net', `${model}.onnx`);
  if (existsSync(standard)) return join(home, '.u2net');
  const altDir = join(home, '.rembg', 'models', model);
  if (existsSync(join(altDir, `${model}.onnx`))) return altDir;
  return null;
}

// images: {id: data URI}. Returns the same ids with PNG cutouts. Results are cached by input hash and options.
export function cutoutImages(images, { model = 'u2net', stroke = 0, strokeColor = '#fffaf4', maxSize = 800, cacheDir = join('output', '.cutout'), python = findPython(), log = () => {} } = {}) {
  const entries = Object.entries(images).filter(([, uri]) => uri);
  if (!entries.length) return {};
  assertRembg(python);
  mkdirSync(cacheDir, { recursive: true });

  const strokePx = Number(stroke) || 0;
  const sig = `${model}|mat1|s${strokePx}|${strokeColor}|m${maxSize}`;
  const jobs = entries.map(([id, uri]) => {
    const bytes = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');
    const key = createHash('sha256').update(sig).update(bytes).digest('hex').slice(0, 20);
    return { id, bytes, src: join(cacheDir, `${key}.src`), out: join(cacheDir, `${key}.${model}.png`) };
  });
  const todo = jobs.filter((j) => !existsSync(j.out));
  for (const j of todo) writeFileSync(j.src, j.bytes);
  if (todo.length) {
    const args = [SCRIPT, '--model', model, '--max-size', String(maxSize)];
    if (strokePx > 0) args.push('--stroke', String(strokePx), '--stroke-color', strokeColor);
    args.push(...todo.flatMap((j) => [j.src, j.out]));
    const modelHome = resolveModelHome(model);
    const env = modelHome ? { ...process.env, U2NET_HOME: modelHome } : process.env;
    const run = spawnSync(python, args, { encoding: 'utf8', maxBuffer: 1 << 24, env });
    if (run.status !== 0) throw new Error(`background removal failed:\n${run.stderr.trim().split('\n').slice(-5).join('\n')}`);
    log(`cutout: ${todo.length} image(s) with ${model}${strokePx > 0 ? ` + ${strokePx}px stroke` : ''}, ${jobs.length - todo.length} from cache`);
  }
  return Object.fromEntries(jobs.map((j) => [j.id, `data:image/png;base64,${readFileSync(j.out).toString('base64')}`]));
}
