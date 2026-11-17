// Turns a page into what an agent can read: title, visible text and links.
// Used for search and catalog pages, where there is no single item to extract.
import { cleanUrl, decodeEntities } from './extract.mjs';

const BLOCKS = /<\/?(p|div|li|ul|ol|tr|td|th|h[1-6]|section|article|header|footer|nav|br|a)\b[^>]*>/gi;

const squeeze = (text) => text.split('\n').map((line) => line.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean).join('\n');

export function readPage(html, url, { maxText = 20000, maxLinks = 150 } = {}) {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|noframes|svg|template)\b[\s\S]*?<\/\1>/gi, '');
  const title = squeeze(decodeEntities(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, '') ?? ''));
  const text = squeeze(decodeEntities(body.replace(/<head\b[\s\S]*?<\/head>/i, '').replace(BLOCKS, '\n').replace(/<[^>]+>/g, ' ')));
  // A product tile often has several links to one item (photo, badge, name, price): their labels are joined.
  const labels = new Map();
  for (const [, attrs, inner] of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    let absolute;
    try {
      absolute = cleanUrl(new URL(decodeEntities(href), url).href);
    } catch {
      continue;
    }
    // Card links are often empty overlays named only by aria-label or title.
    const named = attrs.match(/\b(?:aria-label|title)\s*=\s*"([^"]*)"/i)?.[1] ?? '';
    const label = squeeze(decodeEntities(inner.replace(/<[^>]+>/g, ' ') || named)).replace(/\n/g, ' ');
    if (!labels.has(absolute)) {
      if (labels.size >= maxLinks) continue;
      labels.set(absolute, []);
    }
    if (label && !labels.get(absolute).includes(label)) labels.get(absolute).push(label);
  }
  const links = [...labels].filter(([, texts]) => texts.length).map(([href, texts]) => ({ text: texts.join(' | ').slice(0, 300), href }));
  return { title, text: text.slice(0, maxText), truncated: text.length > maxText, links };
}
