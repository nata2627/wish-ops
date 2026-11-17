#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { build, readWishlist, WishlistError } from '../src/build.mjs';
import { CutoutUnavailable } from '../src/cutout.mjs';
import { encodeShare } from '../src/share.mjs';

// The page from `npm run serve`. A link to it works only on this computer.
const LOCAL_PAGE = 'http://127.0.0.1:8080/web/';

const USAGE = `Usage:
  wish-ops build <wishlist.json> [--out dir] [--layout 2|4|6|9|12|16] [--cutout [--model u2net|u2netp]] [--no-pdf]
  wish-ops validate <wishlist.json>
  wish-ops share <wishlist.json> [--base page-url]`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'output' },
    layout: { type: 'string' },
    'no-pdf': { type: 'boolean', default: false },
    cutout: { type: 'boolean', default: false },
    model: { type: 'string', default: 'u2net' },
    base: { type: 'string', default: LOCAL_PAGE },
    help: { type: 'boolean', short: 'h' },
  },
});

const [command, file] = positionals;
if (values.help || !command || !file) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 2);
}

try {
  if (command === 'validate') {
    await readWishlist(file);
    console.log(`${file}: valid`);
  } else if (command === 'build') {
    if (!['u2net', 'u2netp'].includes(values.model)) throw new Error(`--model must be u2net or u2netp, got "${values.model}"`);
    const layout = values.layout ? Number(values.layout) : undefined;
    const result = await build(file, { out: values.out, layout, pdf: !values['no-pdf'], cutout: values.cutout, model: values.model });
    console.log(Object.values(result).join('\n'));
  } else if (command === 'share') {
    const url = new URL(values.base);
    url.hash = await encodeShare(await readWishlist(file));
    console.log(url.href);
    if (values.base === LOCAL_PAGE) console.error('This link opens only on this computer while `npm run serve` is running. Pass --base with the public page address to share it.');
  } else {
    console.error(`unknown command "${command}"\n${USAGE}`);
    process.exit(2);
  }
} catch (err) {
  console.error(err instanceof WishlistError || err instanceof CutoutUnavailable ? err.message : `error: ${err.message}`);
  process.exit(1);
}
