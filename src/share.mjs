// Share links carry the wishlist in the URL hash, so nothing is stored on a server.
// Works in Node and in the browser: CompressionStream, Blob and btoa are global in both.

const PREFIX = 'v1.';

const ROOT_FIELDS = ['version', 'title', 'owner_name', 'currency_default', 'locale', 'theme'];
const ITEM_FIELDS = ['id', 'name', 'note', 'badge', 'bundle', 'price', 'price_min', 'price_max', 'currency', 'store', 'store_type', 'url', 'image_url', 'checked_at'];

const pick = (source, fields) => Object.fromEntries(fields.filter((f) => source[f] !== undefined).map((f) => [f, source[f]]));

// Only what the poster shows goes into the link. Embedded photos would make it megabytes long.
export function compact(wishlist) {
  return {
    ...pick(wishlist, ROOT_FIELDS),
    items: wishlist.items.map((item) => {
      const kept = pick(item, ITEM_FIELDS);
      if (kept.image_url?.startsWith('data:')) delete kept.image_url;
      return kept;
    }),
  };
}

async function pipe(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export async function encodeShare(wishlist) {
  const json = new TextEncoder().encode(JSON.stringify(compact(wishlist)));
  return PREFIX + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

export class ShareError extends Error {}

export async function decodeShare(hash) {
  const payload = hash.replace(/^#/, '');
  if (!payload.startsWith(PREFIX)) throw new ShareError('unknown link format');
  try {
    const json = await pipe(fromBase64Url(payload.slice(PREFIX.length)), new DecompressionStream('deflate-raw'));
    return JSON.parse(new TextDecoder().decode(json));
  } catch (err) {
    throw new ShareError(`damaged link: ${err.message}`);
  }
}
