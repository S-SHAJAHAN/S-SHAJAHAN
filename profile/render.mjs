// Draws every card (light and dark) into profile/cards/ and writes README.md.
// Everything personal lives in config.json; everything numeric comes from data/github.json.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const dir = new URL('./', import.meta.url);
const file = path => new URL(path, dir);
const config = JSON.parse(await readFile(file('config.json'), 'utf8'));
const fonts = {
  400: await readFile(file('fonts/JetBrainsMono-Regular.ttf')),
  700: await readFile(file('fonts/JetBrainsMono-Bold.ttf')),
};
const real = existsSync(file('data/github.json'));
const data = real ? JSON.parse(await readFile(file('data/github.json'), 'utf8')) : sampleData();

// ---------------------------------------------------------------- helpers

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = n => +n.toFixed(2);
const fmt = n => n.toLocaleString('en-US');
const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
const textWidth = (s, size) => [...s].length * size * 0.6; // JetBrains Mono is 0.6em wide

function random(seed) { // same seed, same picture: cards only change when their content does
  let a = createHash('sha1').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function wrap(text, columns, maxLines = Infinity) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (!last) lines[lines.length - 1] = word;
    else if (last.length + 1 + word.length <= columns) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, columns - 1)}…`;
  }
  return lines;
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
const parseDay = d => new Date(`${d}T00:00:00Z`);
const day = d => parseDay(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// ---------------------------------------------------------------- the card

const LOOP = 14;  // seconds for build, hold, clear
const HOLD = 84;  // per cent of the loop at which the card starts to clear

class Card {
  constructor(width, height, theme, title) {
    Object.assign(this, { width, height, theme, title, color: config.colors[theme], body: [], css: new Map(), chars: { 400: new Set(), 700: new Set() } });
  }

  // Class names that animate one element. `phase` starts a later act of the same card;
  // it still clears together with the first act. Without animation, the element is simply there.
  anim(kind, delay, phase = 0) {
    const hold = HOLD - (phase / LOOP) * 100;
    const name = `${kind}${Math.round(phase * 100)}`;
    const p = n => `${num(n)}%`;
    if (!this.css.has(name)) {
      const frames = {
        pop: `0%{opacity:0;transform:scale(0)}2%{opacity:1;transform:scale(1.18)}3.5%,${p(hold)}{opacity:1;transform:none}${p(hold + 2.5)},to{opacity:0;transform:scale(0)}`,
        flip: `0%{opacity:0;transform:scaleX(0)}1%{opacity:1}4%,${p(hold)}{opacity:1;transform:none}${p(hold + 3)},to{opacity:0;transform:scaleX(0)}`,
        drop: `0%{opacity:0;transform:translateY(-70px)}3%{opacity:1;transform:translateY(3px)}4%,${p(hold)}{opacity:1;transform:none}${p(hold + 2.5)},to{opacity:0;transform:translateY(0)}`,
        fade: `0%{opacity:0}4%,${p(hold)}{opacity:1}${p(hold + 3)},to{opacity:0}`,
      }[kind];
      this.css.set(name, `@keyframes ${name}{${frames}}.${name}{animation:${name} ${LOOP}s linear infinite both}`);
    }
    return `${name} ${this.delay(delay + phase)}`;
  }

  delay(seconds) {
    const d = `d${Math.round(seconds * 25)}`; // steps of 0.04 s keep the CSS small
    this.css.set(`~${d}`, `.${d}{animation-delay:${num(Math.round(seconds * 25) / 25)}s}`);
    return d;
  }

  add(svg) { this.body.push(svg); }

  square(x, y, size, fill, cls = '', extra = '') {
    this.add(`<rect x="${num(x)}" y="${num(y)}" width="${num(size)}" height="${num(size)}" rx="${num(size * 0.2)}" fill="${fill}"${cls && ` class="${cls}"`}${extra}/>`);
  }

  text(x, y, value, { size = 20, weight = 400, fill = this.color.text, anchor = '', cls = '' } = {}) {
    for (const c of String(value)) this.chars[weight].add(c);
    this.add(`<text x="${num(x)}" y="${num(y)}" font-size="${size}"${weight === 700 ? ' font-weight="700"' : ''} fill="${fill}"${anchor && ` text-anchor="${anchor}"`}${cls && ` class="${cls}"`}>${esc(value)}</text>`);
  }

  heading(value, note = '') {
    this.square(36, 34, 18, this.color.squares[3]);
    this.text(66, 51, value, { size: 24, weight: 700 });
    if (note) this.text(66 + textWidth(value, 24) + 16, 51, note, { size: 18, fill: this.color.muted });
  }

  sampleLabel(x = this.width - 36, y = 51) {
    if (!real) this.text(x, y, 'Sample data', { size: 18, fill: this.color.muted, anchor: 'end' });
  }

  icon(x, y, size, name, fill, cls = '') {
    this.add(`<g${cls && ` class="${cls}"`}><g transform="translate(${num(x)} ${num(y)}) scale(${num(size / 24)})">${iconShape(name, fill)}</g></g>`);
  }

  async svg() {
    const faces = [];
    for (const weight of [400, 700]) {
      const chars = [...this.chars[weight]].sort().join('');
      if (!chars) continue;
      const font = await subsetFont(fonts[weight], chars, { targetFormat: 'woff' });
      faces.push(`@font-face{font-family:"JetBrains Mono";font-weight:${weight};src:url(data:font/woff;base64,${font.toString('base64')}) format("woff")}`);
    }
    const { width: w, height: h, color } = this;
    // Animation only exists where motion is welcome, so the resting state is always the finished card.
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(this.title)}"><title>${esc(this.title)}</title><style>${faces.join('')}text{font-family:"JetBrains Mono",ui-monospace,monospace;white-space:pre}@media (prefers-reduced-motion:no-preference){[class]{transform-box:fill-box;transform-origin:center}${[...this.css].sort(([a], [b]) => (a[0] === '~') - (b[0] === '~')).map(([, rule]) => rule).join('')}}</style><rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${color.card}" stroke="${color.border}" stroke-width="2"/>${this.body.join('')}</svg>\n`;
  }
}

// ---------------------------------------------------------------- icons

// Simple line icons for logos that simple-icons doesn't have.
const LINE_ICONS = {
  amazonwebservices: 'M7 17.5a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 9.6a4 4 0 0 1-.6 7.9ZM8.5 21h7',
  linkedin: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7.5 10.5v6.5M7.5 7v.2M11.5 17v-6.5M11.5 13.5a2.6 2.6 0 0 1 5.2 0V17',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  mail: 'M3 5.5h18v13H3ZM3 6.5l9 7l9-7',
  instagram: 'M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5ZM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8ZM17 7v.1',
  trivy: 'M12 3l8 3v6c0 4.500-3.300 7.600-8 9c-4.700-1.400-8-4.500-8-9V6ZM8.500 12l2.500 2.500l4.500-5',
  sonarqubeserver: 'M4 5c9 0 16 7 16 15M4 10.500c6 0 10.500 4.500 10.500 9.500M4 16c2.800 0 5 1.800 5 4',
  fallback: 'M4 4h16v16H4ZM8 9l3 3l-3 3M13 15h4',
};

function iconShape(name, fill) {
  const logo = simpleIcons[`si${name[0].toUpperCase()}${name.slice(1)}`];
  if (logo) return `<path fill="${fill}" d="${logo.path}"/>`;
  return `<path fill="none" stroke="${fill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="${LINE_ICONS[name] ?? LINE_ICONS.fallback}"/>`;
}

// ---------------------------------------------------------------- 5x7 pixel font: seven rows of five bits

const PIXELS = Object.fromEntries(`A0E11111F111111 B1E11111E11111E C0E11101010110E D1E11111111111E E1F10101E10101F F1F10101E101010 G0E11101711110F
H1111111F111111 I0E04040404040E J0702020202120C K11121418141211 L1010101010101F M111B1515111111 N11191915131311 O0E11111111110E P1E11111E101010
Q0E11111115120D R1E11111E141211 S0F10100E01011E T1F040404040404 U1111111111110E V11111111110A04 W1111111515150A X11110A040A1111 Y11110A04040404
Z1F01020408101F 00E11131519110E 1040C040404040E 20E11010204081F 31F02040201110E 402060A121F0202 51F101E0101110E 60608101E11110E 71F010204080808
80E11110E11110E 90E11110F01020C -0000001F000000 .000000000C0C00`.split(/\s+/).map(s => [s[0], s.slice(1).match(/../g).map(h => parseInt(h, 16))]));

// ---------------------------------------------------------------- 1. header

const GRID = 40;

// 40x40 cells, each null (background) or a brightness from 0 to 1.
async function portrait() {
  const path = [config.photo.file && file(config.photo.file), file('data/avatar')].find(p => p && existsSync(p));
  if (!path) return { placeholder: true, cells: placeholderPortrait() };
  const source = sharp(await sharp(await readFile(path)).rotate().flatten({ background: '#ffffff' }).toBuffer());
  const { width, height } = await source.metadata();
  const { x, y, size } = config.photo.crop;
  const side = Math.round(Math.min(width, height) * Math.min(1, size));
  const clamp = (v, max) => Math.round(Math.max(0, Math.min(max, v)));
  const raw = await source
    .extract({ left: clamp(width * x - side / 2, width - side), top: clamp(height * y - side / 2, height - side), width: side, height: side })
    .resize(GRID, GRID, { kernel: 'lanczos3' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const pixel = i => [raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Plain background: flood in from the top and the upper sides while the colour stays close to the corners'.
  const background = new Set();
  for (const corner of [0, GRID - 1]) {
    const reference = pixel(corner);
    const queue = [];
    for (let i = 0; i < GRID; i++) queue.push(i);
    for (let r = 0; r < GRID * 0.7; r++) queue.push(r * GRID, r * GRID + GRID - 1);
    const seen = new Set(queue);
    while (queue.length) {
      const i = queue.pop();
      if (distance(pixel(i), reference) > config.photo.backgroundTolerance) continue;
      background.add(i);
      const c = i % GRID;
      for (const n of [c > 0 && i - 1, c < GRID - 1 && i + 1, i - GRID, i + GRID]) {
        if (n !== false && n >= 0 && n < GRID * GRID && !seen.has(n)) { seen.add(n); queue.push(n); }
      }
    }
  }
  if (background.size > GRID * GRID * 0.75) background.clear(); // the flood leaked into the face

  const light = Array.from({ length: GRID * GRID }, (_, i) => { const [r, g, b] = pixel(i); return 0.299 * r + 0.587 * g + 0.114 * b; });
  const sorted = light.filter((_, i) => !background.has(i)).sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.03)];
  const high = sorted[Math.floor(sorted.length * 0.97)];
  return { placeholder: false, cells: light.map((v, i) => background.has(i) ? null : Math.max(0, Math.min(1, (v - low) / (high - low || 1)))) };
}

function placeholderPortrait() {
  return Array.from({ length: GRID * GRID }, (_, i) => {
    const x = (i % GRID) + 0.5, y = Math.floor(i / GRID) + 0.5;
    const head = ((x - 20) / 8.5) ** 2 + ((y - 14.5) / 10.5) ** 2;
    const body = ((x - 20) / 17) ** 2 + ((y - 42) / 14) ** 2;
    if (head < 1) return 0.95 - 0.45 * head - 0.02 * (x - 12);
    if (body < 1) return 0.5 - 0.35 * body;
    return null;
  });
}

const face = await portrait();

function header(theme) {
  const card = new Card(1280, 420, theme, `${config.name}: ${config.role}. ${config.summary} ${config.location}.`);
  const { squares, muted, card: paper } = card.color;

  // Portrait: seven shades running dark to bright in both themes, so it is never a negative.
  // The order of the colour scale is what flips: "full" is the darkest square in light mode and the brightest in dark.
  const ends = theme === 'light' ? [mix(squares[4], '#000000', 0.25), mix(squares[1], paper, 0.15)] : [mix(squares[1], paper, 0.35), mix(squares[4], '#ffffff', 0.5)];
  const middle = theme === 'light' ? [squares[4], squares[3], mix(squares[3], squares[2], 0.55), squares[2], mix(squares[2], squares[1], 0.5)] : [squares[1], squares[2], squares[3], mix(squares[3], squares[4], 0.6), squares[4]];
  const shades = [ends[0], ...middle, ends[1]];
  const pitch = 8.5;
  face.cells.forEach((value, i) => {
    const c = i % GRID, r = Math.floor(i / GRID);
    const x = 40 + c * pitch, y = 40 + r * pitch;
    if (value === null) card.square(x, y, 7.2, squares[0]);
    else card.square(x, y, 7.2, shades[Math.min(6, Math.floor(value * 7))], card.anim('pop', (c + r) / (2 * GRID) * 1.9));
  });

  // Name: the grid starts as a random contribution graph, then settles into the letters.
  const letters = [...config.name.toUpperCase()].map(c => PIXELS[c] ?? [0, 0, 0, 0, 0, 0, 0]);
  const columns = letters.length * 6 + 3, rows = 11;
  const left = 430, step = Math.min(810 / columns, 18), size = step * 0.84;
  const rand = random(config.name);
  const finals = theme === 'light' ? [squares[3], squares[4]] : [squares[4], squares[3]];
  const flash = theme === 'light' ? squares[2] : mix(squares[4], '#ffffff', 0.65);
  for (let noise = 0; noise < 5; noise++) {
    [squares[0], ...finals].forEach((final, f) => {
      const from = squares[noise], name = `n${noise}${f}`;
      if (!f && !noise) return;
      const build = f
        ? `0%,5%{fill:${from};transform:none}7%{fill:${flash};transform:scale(1.12)}10%,38%{fill:${final};transform:none}41%{fill:${flash}}45%,62%{fill:${final}}65%{fill:${flash}}69%,${HOLD}%{fill:${final}}`
        : `0%,5%{fill:${from}}9%,${HOLD}%{fill:${final}}`;
      card.css.set(name, `@keyframes ${name}{${build}${HOLD + 4}%,to{fill:${from}}}.${name}{animation:${name} ${LOOP}s linear infinite both}`);
    });
  }
  for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) {
    const letter = letters[Math.floor((c - 2) / 6)], bit = (c - 2) % 6;
    const on = c >= 2 && r >= 2 && r < 9 && bit < 5 && letter && (letter[r - 2] >> (4 - bit)) & 1;
    const noise = Math.max(0, Math.floor(rand() * 7) - 2);
    const f = on ? (rand() < 0.75 ? 1 : 2) : 0;
    const fill = on ? finals[f - 1] : squares[0];
    const cls = on || noise ? `n${noise}${f} ${card.delay((c / columns) * 1.8 + r * 0.02)}` : '';
    card.square(left + c * step, 40 + r * step, size, fill, cls);
  }

  let y = 40 + rows * step + 46;
  card.text(left, y, config.role, { size: Math.min(27, Math.floor(810 / (config.role.length * 0.6))), weight: 700 });
  y += 38;
  for (const line of wrap(config.summary, 67, 2)) { card.text(left, y, line, { size: 20, fill: muted }); y += 28; }
  card.square(left, y - 4, 14, squares[3]);
  card.text(left + 26, y + 10, config.location, { size: 20 });
  if (face.placeholder) card.text(1240, y + 10, 'Placeholder photo', { size: 18, fill: muted, anchor: 'end' });
  return card;
}

// ---------------------------------------------------------------- 2. about

function about(theme) {
  const entries = config.about.map(e => ({ ...e, hash: createHash('sha1').update(e.message).digest('hex').slice(0, 7), lines: wrap(e.message, 74) }));
  const top = 92;
  const height = top + entries.reduce((n, e, i) => n + (e.lines.length + (i ? 0 : 1)) * 28 + 26, 0) + 4;
  const card = new Card(1280, height, theme, `About ${config.name}. ${config.about.map(e => e.message).join(' ')}`);
  const { squares, muted } = card.color;
  card.square(36, 34, 18, squares[3]);
  card.text(66, 51, '$ git log --graph', { size: 24, weight: 700 });
  let y = top, delay = 0;
  entries.forEach((entry, i) => {
    const lines = entry.lines.length + (i ? 0 : 1);
    const next = y + lines * 28 + 26;
    card.square(37, y + 1, 18, squares[i ? 3 : 4], card.anim('pop', delay));
    if (i < entries.length - 1) {
      const count = Math.floor((next - y - 22) / 11);
      const gap = (next - y - 18) / (count + 1);
      for (let k = 1; k <= count; k++) card.square(42, y + 19 + k * gap - 4, 8, squares[2], card.anim('pop', delay + k * 0.06));
    }
    const cls = card.anim('fade', delay + 0.08);
    card.text(80, y + 17, entry.hash, { fill: theme === 'light' ? squares[3] : squares[4], cls });
    let line = y + 17;
    if (!i) { card.text(190, line, '(HEAD -> main)', { weight: 700, fill: theme === 'light' ? squares[4] : squares[4], cls }); line += 28; }
    for (const text of entry.lines) { card.text(190, line, text, { cls }); line += 28; }
    if (entry.date) card.text(1244, y + 17, entry.date, { fill: muted, anchor: 'end', cls });
    y = next;
    delay += 0.45;
  });
  return card;
}

// ---------------------------------------------------------------- 3. stack

function stack(theme) {
  const tools = config.stack.slice(0, 16);
  const tile = 140, pitch = (1280 - 72 - tile) / 7;
  const card = new Card(1280, 84 + Math.ceil(tools.length / 8) * (tile + 12) + 24, theme, `Stack: ${tools.map(t => t.name).join(', ')}`);
  card.heading('Stack');
  tools.forEach((tool, i) => {
    const x = 36 + (i % 8) * pitch, y = 84 + Math.floor(i / 8) * (tile + 12);
    card.add(`<g class="${card.anim('flip', i * 0.11)}">`);
    card.add(`<rect x="${num(x)}" y="${y}" width="${tile}" height="${tile}" rx="14" fill="${card.color.squares[0]}"/>`);
    const lines = wrap(tool.name, 12, 2);
    card.icon(x + tile / 2 - 24, y + (lines.length > 1 ? 18 : 26), 48, tool.icon, theme === 'light' ? card.color.squares[3] : card.color.squares[4]);
    lines.forEach((line, k) => card.text(x + tile / 2, y + (lines.length > 1 ? 94 : 110) + k * 23, line, { size: 18, anchor: 'middle' }));
    card.add('</g>');
  });
  return card;
}

// ---------------------------------------------------------------- 4. stats

function statEntries() {
  return [['Commits', data.commits], ['PRs', data.pullRequests], ['Issues', data.issues], ['Stars', data.stars], ['Repos', data.repos]];
}

function stats(theme) {
  const entries = statEntries();
  const card = new Card(630, 420, theme, `${real ? 'GitHub stats' : 'Sample GitHub stats'}: ${entries.map(([k, v]) => `${k} ${fmt(v)}`).join(', ')}`);
  card.heading('Stats');
  card.sampleLabel();
  const max = Math.log10(Math.max(10, ...entries.map(([, v]) => v)) + 1);
  const size = 20, pitch = 23, base = 350, most = 10;
  entries.forEach(([label, value], i) => {
    const middle = 36 + 558 / 5 * (i + 0.5);
    const rows = value ? Math.max(1, Math.round(Math.log10(value + 1) / max * most)) : 0;
    if (!rows) for (let c = 0; c < 3; c++) card.square(middle - 33 + c * pitch, base - size, size, card.color.squares[0]);
    for (let r = 0; r < rows; r++) for (let c = 0; c < 3; c++) {
      const shade = card.color.squares[1 + Math.min(3, Math.floor(r / most * 4))];
      card.square(middle - 33 + c * pitch, base - size - r * pitch, size, shade, card.anim('drop', i * 0.16 + r * 0.1 + c * 0.04));
    }
    card.text(middle, base - Math.max(1, rows) * pitch - 10, fmt(value), { size: 24, weight: 700, anchor: 'middle', cls: card.anim('fade', i * 0.16 + rows * 0.1 + 0.1) });
    card.text(middle, base + 32, label, { size: 19, fill: card.color.muted, anchor: 'middle' });
  });
  return card;
}

// ---------------------------------------------------------------- 5. languages

// Whole percentages that always add up to 100 (largest remainder).
function languageShares() {
  const sorted = Object.entries(data.languages).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((n, [, v]) => n + v, 0);
  if (!total) return [];
  const top = sorted.length > 6 ? [...sorted.slice(0, 5), ['Other', sorted.slice(5).reduce((n, [, v]) => n + v, 0)]] : sorted;
  const shares = top.map(([name, v]) => ({ name, exact: v / total * 100, squares: Math.floor(v / total * 100) }));
  const left = 100 - shares.reduce((n, s) => n + s.squares, 0);
  [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1)).slice(0, left).forEach(s => s.squares++);
  return shares;
}

function languages(theme) {
  const shares = languageShares();
  const card = new Card(630, 420, theme, shares.length
    ? `${real ? 'Languages' : 'Sample languages'}: ${shares.map(s => `${s.name} ${s.squares}%`).join(', ')}`
    : 'Languages: none in public repositories yet');
  const { squares, muted, text } = card.color;
  card.heading('Languages');
  card.sampleLabel();
  const fills = [squares[4], squares[3], squares[2], squares[1], muted, mix(muted, card.color.card, 0.6)];
  const order = shares.flatMap((s, i) => Array(s.squares).fill(i));
  for (let i = 0; i < 100; i++) {
    const x = 36 + (i % 10) * 30.5, y = 84 + Math.floor(i / 10) * 30.5;
    if (order[i] === undefined) card.square(x, y, 26, squares[0]);
    else card.square(x, y, 26, fills[order[i]], card.anim('pop', i * 0.018));
  }
  if (!shares.length) wrap('No languages in public repositories yet', 18).forEach((l, i) => card.text(368, 110 + i * 28, l, { size: 19, fill: muted }));
  shares.forEach((s, i) => {
    const y = 88 + i * 50;
    card.square(368, y, 18, fills[i]);
    card.text(398, y + 16, s.name.length > 12 ? `${s.name.slice(0, 11)}…` : s.name, { size: 19, fill: text });
    card.text(594, y + 16, `${s.squares || '<1'}%`, { size: 19, weight: 700, anchor: 'end' });
  });
  return card;
}

// ---------------------------------------------------------------- 6. streak

function streaks() {
  const { days } = data.calendar;
  let longest = { length: 0 }, run = 0;
  days.forEach((d, i) => {
    run = d.count ? run + 1 : 0;
    if (run > longest.length) longest = { length: run, from: i - run + 1, to: i };
  });
  let end = days.length - 1;
  if (end >= 0 && !days[end].count) end--; // today isn't over yet
  let start = end;
  while (start >= 0 && days[start].count) start--;
  return { longest, current: { length: end - start, from: start + 1, to: end } };
}

function streak(theme) {
  const { days, total } = data.calendar;
  const { longest, current } = streaks();
  const range = s => s.length ? (s.length === 1 ? [day(days[s.from].date)] : [day(days[s.from].date), `to ${day(days[s.to].date)}`]) : ['No streak right now'];
  const card = new Card(1280, 300, theme, `${real ? 'Contributions' : 'Sample contributions'} in the last year: ${fmt(total)}. Current streak ${plural(current.length, 'day')}, longest streak ${plural(longest.length, 'day')}.`);
  const { squares, muted, text } = card.color;
  card.heading('Streak', 'last 12 months');
  card.sampleLabel(930);
  const offset = parseDay(days[0].date).getUTCDay();
  const pitch = 16.9, size = 14, left = 36, top = 118;
  const at = i => [left + Math.floor((i + offset) / 7) * pitch, top + ((i + offset) % 7) * pitch];
  let month = -1, lastLabel = -100;
  days.forEach((d, i) => {
    const [x, y] = at(i);
    const date = parseDay(d.date);
    if (date.getUTCMonth() !== month && date.getUTCDate() <= 7) {
      month = date.getUTCMonth();
      if (x - lastLabel > 45 && x < 900) { card.text(x, 104, date.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).slice(0, 3), { size: 17, fill: muted }); lastLabel = x; }
    }
    card.square(x, y, size, squares[d.level], card.anim('pop', (x - left) / 900 * 1.4 + (i % 7) * 0.02));
  });
  // The longest streak, one day at a time.
  const ring = theme === 'light' ? text : '#FFFFFF';
  for (let k = 0; k < longest.length; k++) {
    const [x, y] = at(longest.from + k);
    card.square(x, y, size, theme === 'light' ? squares[4] : squares[4], card.anim('pop', k * Math.min(0.12, 1.9 / longest.length), 2.2), ` stroke="${ring}" stroke-width="2"`);
  }
  card.square(left, 254, size, squares[4], '', ` stroke="${ring}" stroke-width="2"`);
  card.text(left + 24, 267, 'Longest streak', { size: 17, fill: muted });
  card.text(812, 267, 'Less', { size: 17, fill: muted, anchor: 'end' });
  squares.forEach((c, i) => card.square(822 + i * 12.4, 256, 10.5, c));
  card.text(890, 267, 'More', { size: 17, fill: muted });

  [[fmt(total), 'contributions', [`${day(days[0].date)}`, `to ${day(days.at(-1).date)}`]], [fmt(current.length), 'current streak', range(current)], [fmt(longest.length), 'longest streak', range(longest)]].forEach(([value, label, dates], i) => {
    const y = 34 + i * 84;
    card.add(`<rect x="972" y="${y}" width="4" height="64" rx="2" fill="${squares[[2, 3, 4][i]]}"/>`);
    card.text(992, y + 24, value, { size: 28, weight: 700 });
    card.text(992 + textWidth(value, 28) + 10, y + 24, label, { size: 18 });
    card.text(992, y + 54, dates.join(' ').replace(/ (\d{4}) to (.*) \1$/, ' to $2 $1'), { size: 16, fill: muted });
  });
  return card;
}

// ---------------------------------------------------------------- 7. projects

function projectsHeading(theme) {
  const card = new Card(1280, 88, theme, 'Projects');
  card.heading('Projects');
  const { squares } = card.color;
  for (let c = 0; c < 48; c++) for (let r = 0; r < 2; r++) card.square(236 + c * 21.1, 25 + r * 21, 17, squares[Math.floor((c + r) / 49 * 5)], card.anim('pop', c * 0.035 + r * 0.05));
  return card;
}

function project(theme, item) {
  const card = new Card(630, 290, theme, `${item.name}: ${item.description} Main language ${item.language}. Tags: ${item.tags.join(', ')}.`);
  const { squares, muted, text } = card.color;
  // A little symmetric 5x5 identicon made from the project's name, like GitHub's default avatars.
  const bits = createHash('sha1').update(item.name).digest();
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    const on = bits[r * 3 + Math.min(c, 4 - c)] % 2 === 0;
    card.square(36 + c * 11.4, 32 + r * 11.4, 9.8, on ? squares[theme === 'light' ? 3 : 4] : squares[0], on ? card.anim('pop', (r + c) * 0.12) : '');
  }
  const size = Math.min(25, Math.floor(485 / (item.name.length * 0.6)));
  card.text(110, 56, item.name, { size, weight: 700 });
  card.square(110, 72, 14, config.languageColors[item.language] ?? squares[3]);
  card.text(132, 85, item.language, { size: 18, fill: muted });
  wrap(item.description, 50, 4).forEach((line, i) => card.text(36, 128 + i * 26, line, { size: 18 }));
  let x = 36;
  item.tags.forEach((tag, i) => {
    const w = textWidth(tag, 17) + 24;
    card.add(`<g class="${card.anim('flip', 0.6 + i * 0.25)}"><rect x="${num(x)}" y="228" width="${num(w)}" height="34" rx="7" fill="${squares[0]}"/>`);
    card.text(x + w / 2, 251, tag, { size: 17, anchor: 'middle', fill: text });
    card.add('</g>');
    x += w + 10;
  });
  return card;
}

// ---------------------------------------------------------------- 8. links

const links = config.links
  .map(l => l.icon === 'mail' ? { ...l, url: (l.url || data.email || '').replace(/^(?!mailto:)(?=.)/, 'mailto:') } : l)
  .filter(l => l.url).slice(0, 4);

function link(theme, item) {
  const card = new Card(300, 84, theme, item.label);
  const accent = card.color.squares[theme === 'light' ? 3 : 4];
  const start = (300 - 30 - 14 - textWidth(item.label, 22)) / 2;
  card.icon(start, 27, 30, item.icon, accent, card.anim('flip', 0));
  card.text(start + 44, 50, item.label, { size: 22, weight: 700 });
  for (let i = 0; i < 17; i++) card.square(21 + i * 15.3, 68, 6, card.color.squares[1 + Math.floor(i / 17 * 4)], card.anim('pop', i * 0.08));
  return card;
}

// ---------------------------------------------------------------- 9. footer

function footer(theme) {
  const card = new Card(1280, 150, theme, 'git push origin main: Everything up-to-date');
  const { squares, muted } = card.color;
  card.text(36, 48, '$ git push origin main', { size: 22, weight: 700 });
  const count = 64, pitch = 1208 / count;
  for (let i = 0; i < count; i++) {
    card.square(36 + i * pitch, 68, 15.5, squares[0]);
    card.square(36 + i * pitch, 68, 15.5, squares[1 + Math.floor(i / count * 4)], card.anim('pop', i * 0.03));
  }
  card.text(36, 121, 'Everything up-to-date', { size: 20, fill: muted, cls: card.anim('fade', 0, 2.2) });
  return card;
}

// ---------------------------------------------------------------- sample data

function sampleData() {
  const rand = random('sample data'), days = [];
  const start = new Date(Date.UTC(2025, 0, 5)); // fixed, so that samples never cause a commit by themselves
  for (let i = 0; i < 365; i++) {
    const inStreak = i >= 222 && i < 245, recent = i >= 356;
    const level = inStreak || recent ? 1 + Math.floor(rand() * 4) : i === 221 || i === 245 || i === 355 || rand() < 0.5 ? 0 : 1 + Math.floor(rand() ** 1.6 * 4);
    days.push({ date: new Date(+start + i * 864e5).toISOString().slice(0, 10), count: level * 2, level });
  }
  return {
    email: '', commits: 640, pullRequests: 48, issues: 12, stars: 7, repos: 24, projects: {},
    languages: { HCL: 34, Shell: 22, Python: 17, Groovy: 12, Dockerfile: 9, Other: 6 },
    calendar: { days, total: days.reduce((n, d) => n + d.count, 0) },
  };
}

// ---------------------------------------------------------------- write everything

const cards = { header, about, stack, stats, languages, streak, projects: projectsHeading };
config.projects.forEach((p, i) => { cards[`project-${i + 1}`] = theme => project(theme, p); });
links.forEach(l => { cards[`link-${l.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`] = theme => link(theme, l); });
cards.footer = footer;

await rm(file('cards/'), { recursive: true, force: true });
await mkdir(file('cards/'), { recursive: true });
const titles = {};
for (const [name, draw] of Object.entries(cards)) for (const theme of ['light', 'dark']) {
  const card = draw(theme);
  titles[name] = card.title;
  await writeFile(file(`cards/${name}-${theme}.svg`), await card.svg());
}

const picture = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(titles[name])}"></picture>`;
const linked = (url, html) => url ? `<a href="${esc(url)}">${html}</a>` : html;
const row = items => `<p align="center">\n${items.map(i => `  ${i}`).join('\n')}\n</p>`;
const projectCards = config.projects.map((p, i) => {
  const url = data.projects?.[p.repo]?.public ? data.projects[p.repo].url : '';
  if (!url) console.warn(`${p.name}: no confirmed public repository, so its card is not a link yet.`);
  return linked(url, picture(`project-${i + 1}`, '49%'));
});
const rows = [row([picture('header', '100%')]), row([picture('about', '100%')]), row([picture('stack', '100%')]),
  row([picture('stats', '49%'), picture('languages', '49%')]), row([picture('streak', '100%')]), row([picture('projects', '100%')])];
for (let i = 0; i < projectCards.length; i += 2) rows.push(row(projectCards.slice(i, i + 2)));
if (links.length) rows.push(row(links.map(l => linked(l.url, picture(`link-${l.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, '23%')))));
rows.push(row([picture('footer', '100%')]));
await writeFile(file('../README.md'), `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->\n\n${rows.join('\n\n')}\n`);
console.log(`Drew ${Object.keys(cards).length * 2} cards${real ? '' : ' with sample data'} and wrote README.md.`);
