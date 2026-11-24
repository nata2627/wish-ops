// The poster for chats as a fill-in page. A chat cannot run the renderer, so the layout it
// would compute (CSS, slot positions for each number of items, stars) is written out here
// from the same theme; the chat only fills in text and links, and every chat gets one layout.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatPrice, pickGrid, slotsFor } from './render.mjs';
import { loadStrings, themeDir } from './load-theme.mjs';

const MAX_ITEMS = 16;
// Fonts come from Google Fonts by link: a chat answer cannot carry the font files.
const FONTS = 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@1,700&family=Unbounded:wght@400;500;800&display=swap';
// A chat cannot measure letters, so the title size comes from its length: about one em
// per letter in Unbounded capitals, with room to spare for wide ones (checked in tests).
const TITLE_RULE = '.word{font-size:calc(min(13, 80 / var(--n, 8)) * 1cqw);}';
// Chat-only parts: a price seen in search results, not on the item page, is outlined
// instead of filled; a plate takes the user's own photo; the buttons save the page and make the PDF.
const CHAT_RULES = '.frame .plate{cursor:pointer;}'
  + '.price.search{background:none;box-shadow:inset 0 0 0 .14em var(--pink);color:var(--cream);}'
  + '.tools{position:fixed;right:16px;bottom:16px;z-index:1;display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;max-width:min(380px,calc(100% - 32px));}'
  + '.tools button{font:500 15px var(--display);background:var(--pink-hot);color:var(--cream);border:0;border-radius:999px;padding:.8em 1.3em;cursor:pointer;box-shadow:0 8px 20px -8px rgba(47,58,36,.6);}'
  + '.hint{flex:1 1 100%;margin:0;font:14px/1.45 var(--display);background:var(--cream);color:var(--ink);border-radius:14px;padding:.8em 1em;box-shadow:0 8px 20px -8px rgba(47,58,36,.6);}'
  + '@media print{.tools{display:none;}}';

// Chats miscount letters (18 for a 24-letter title, 18.11) and give photo links that never
// answer (no error, so no plate). Where scripts run, the page fixes both by itself;
// LETTERS stays as the fallback for viewers without scripts.
// Two of three chats never see photo links (20.11), so a tap on a plate puts the user's own
// photo there, scaled down so the saved page stays small. The page cannot write itself, so
// the save button downloads a copy with the photos inside.
// The script sits in the head so its error listener sees every photo that fails: chat previews
// block most store photos, and a plate saved from there lost a photo that opens in a browser
// (24.11), so the saved copy puts the original <img> back. One chat preview adds its own
// scripts, styles and attributes to the page; the copy keeps only the poster's own parts, and
// the script keeps its names in one block, away from the preview's scripts.
// Printing works only in a browser tab: inside a chat preview the PDF button saves the page
// and says to open it in a browser, where the store photos load too.
const PAGE_SCRIPT = "{const me=document.currentScript;"
  + "addEventListener('error',(e)=>{const f=e.target.parentNode;if(f&&f.classList&&f.classList.contains('frame'))f.dataset.img=e.target.outerHTML;},true);"
  + "const run=()=>{const $=(s)=>document.querySelector(s),save=$('.save')||{},hint=$('.hint')||{};"
  + "document.querySelectorAll('.word').forEach((w)=>w.style.setProperty('--n',[...w.textContent.trim()].length));"
  + "setTimeout(()=>document.querySelectorAll('.frame img').forEach((i)=>{if(!i.complete||!i.naturalWidth)i.dispatchEvent(new Event('error'));}),8000);"
  + "document.addEventListener('click',(e)=>{const p=e.target.closest('.plate');if(!p)return;e.preventDefault();"
  + "const f=document.createElement('input');f.type='file';f.accept='image/*';"
  + "f.onchange=()=>{const m=new Image();m.onload=()=>{const k=Math.min(1,800/Math.max(m.width,m.height)),c=document.createElement('canvas');"
  + "c.width=m.width*k;c.height=m.height*k;c.getContext('2d').drawImage(m,0,0,c.width,c.height);"
  + "const i=new Image();i.alt='';i.src=c.toDataURL('image/jpeg',.85);p.replaceWith(i);save.hidden=false;};m.src=URL.createObjectURL(f.files[0]);};f.click();});"
  + "const own=(e)=>e===me||e.matches('meta[charset],meta[name=viewport],title,link[href*=\"fonts.googleapis\"]')||(e.localName==='style'&&e.textContent.startsWith(':root{--page'));"
  + "const page=()=>{const body=[...document.querySelectorAll('.sheet,.tools')].map((n)=>{const c=n.cloneNode(true);"
  + "c.querySelectorAll('.frame[data-img]').forEach((f)=>{if(f.querySelector('.plate'))f.innerHTML=f.dataset.img;f.removeAttribute('data-img');});"
  + "c.querySelectorAll('.save,.hint').forEach((b)=>{b.hidden=true;});return c.outerHTML;});"
  + "return '<!doctype html>\\n<html lang=\"'+(/[\\u0400-\\u04ff]/.test(document.title)?'ru':'en')+'\">\\n<head>\\n'+[...document.head.children].filter(own).map((e)=>e.outerHTML).join('\\n')+'\\n</head>\\n<body>\\n'+body.join('\\n')+'\\n</body>\\n</html>\\n';};"
  + "const download=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([page()],{type:'text/html'}));a.download='wishlist.html';a.click();};"
  + "save.onclick=download;"
  + "($('.pdf')||{}).onclick=()=>{if(self===top){print();return;}download();hint.hidden=false;};};"
  + "document.readyState==='loading'?addEventListener('DOMContentLoaded',run):run();}";

export const pageScript = () => PAGE_SCRIPT;

function minify(css) {
  return css
    .split('\n').filter((line) => !line.startsWith('@font-face')).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*\n\s*/g, '')
    .replace(/\s*([{};,>])\s*/g, '$1')
    .replace(/:\s+/g, ':');
}

// A tenth of a cqw is under a millimetre on the sheet; shorter numbers keep the prompt small.
const tenth = (n) => Math.round(n * 10) / 10;
export const slotStyle = (s) => `--x:${tenth(s.x)};--y:${tenth(s.y)};--w:${tenth(s.w)};--h:${tenth(s.h)};--r:${s.r}deg;--k:${s.k}`;

export function posterCss(theme = 'sage-collage') {
  return minify(readFileSync(join(themeDir(theme), 'theme.css'), 'utf8')) + TITLE_RULE + CHAT_RULES;
}

export function slotTable(config) {
  return Array.from({ length: MAX_ITEMS }, (_, i) => {
    const count = i + 1;
    const grid = pickGrid(count, config);
    return { count, grid, slots: slotsFor(grid, config, count).slice(0, count).map(slotStyle) };
  });
}

export const starsHtml = (config, grid) => (config.stars[grid] ?? [])
  .map(([x, y, s, r]) => `<span class="star" style="--x:${x};--y:${y};--s:${s};--r:${r}deg">✦</span>`)
  .join('');

export function buildPosterTemplate(theme = 'sage-collage') {
  const config = JSON.parse(readFileSync(join(themeDir(theme), 'theme.json'), 'utf8'));
  const strings = loadStrings('en');
  const examples = (locale) => [[1450, 'RUB'], [70, 'USD'], [84, 'GBP'], [89.9, 'EUR']].map(([a, c]) => `"${formatPrice(a, c, locale)}"`).join(', ');
  const grids = [...new Set(slotTable(config).map((row) => row.grid))];
  return `# Poster template

The poster is this page, filled in. Copy it exactly and replace only the CAPITALIZED placeholders. The CSS, slot positions and stars are fixed so the poster looks the same in every chat: do not change or add CSS and do not invent another layout. Up to ${MAX_ITEMS} items on one poster; with more, make a second poster for the rest.

## Page

\`\`\`html
<!doctype html>
<html lang="LANG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TITLE</title>
<script>${PAGE_SCRIPT}</script>
<link rel="stylesheet" href="${FONTS}">
<style>${posterCss(theme)}</style>
</head>
<body>
<div class="sheet"><main class="card">
<h1 class="word" style="--n:LETTERS">TITLE</h1>
STARS
ITEMS
<p class="foot">FOOTER</p>
</main></div>
<div class="tools"><p class="hint" hidden>PRINT_HINT</p><button class="save" hidden>SAVE</button><button class="pdf">PDF</button></div>
</body>
</html>
\`\`\`

- LANG: \`ru\` or \`en\`, by the user's language.
- TITLE: the title the user gave, otherwise the word "Wishlist" in the user's language.
- LETTERS: the number of characters in TITLE, spaces included ("My wishlist" is 11).
- STARS: the star line for the grid of this poster (section "Stars").
- ITEMS: one item block per item, in the user's order, each with its SLOT from section "Slots".
- SAVE: "Save with photos" in the user's language. The button shows only after the user puts a photo on a plate.
- PRINT_HINT: "PDF is made in a browser: open the downloaded poster and tap PDF there. If no file came, download the poster from the chat." in the user's language (in Russian the sentence from section "Fixed phrases"). It shows when PDF is tapped inside a chat window.
- PDF stays as it is in every language.
- FOOTER: "${strings.foot} · ${strings.foot_prices.replace('{dates}', 'Nov 17, 2026')}" in the user's language, with the date the prices were checked.

## Item

\`\`\`html
<div class="piece" style="SLOT"><a class="piece-link" href="URL" target="_blank" rel="noopener"><span class="frame"><img src="PHOTO" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=plate>NO_PHOTO</span>'"></span><span class="label"><span class="name">NAME</span><span class="price">PRICE</span><span class="store">STORE</span></span></a></div>
\`\`\`

- URL: the item page. PHOTO: the photo link from that page. NAME: short item name, at most 30 characters, so it fits two lines on the poster (the model, not the full shop title). STORE: the shop name.
- NO_PHOTO: "${strings.no_image}" in the user's language. Without a photo link, put \`<span class="plate">NO_PHOTO</span>\` in place of the whole \`<img>\`.
- PRICE as the poster writes it: ru ${examples('ru')}; en ${examples('en')}. A range is "${strings.price_from.replace('{price}', formatPrice(50, 'USD', 'en'))}", translated. A price from search results, not from the item page: \`<span class="price search">PRICE</span>\`. Unknown price: leave out the whole price span.
- In text, write & < > " as \`&amp;\` \`&lt;\` \`&gt;\` \`&quot;\`.

## Slots

SLOT values for each item, in order, by the number of items on the poster.

\`\`\`
${slotTable(config).map((row) => `${row.count} item${row.count > 1 ? 's' : ''} (grid ${row.grid}): ${row.slots.join(' | ')}`).join('\n')}
\`\`\`

## Stars

\`\`\`
${grids.map((grid) => `grid ${grid}: ${starsHtml(config, grid)}`).join('\n')}
\`\`\`
`;
}
