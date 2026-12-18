// Generates apps/native/crates/relayflow-app/ui/theme.slint from the theme
// variables in apps/chat-web/src/styles/global.css, so the native app uses the
// exact same colours as the web for every schema in light and dark mode.
// Re-run after changing theme variables:  node tools/native/gen-theme.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cssPath = path.join(root, 'apps/chat-web/src/styles/global.css');
const outPath = path.join(root, 'apps/native/crates/relayflow-app/ui/theme.slint');
const css = fs.readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// ---- Collect top-level theme blocks (system-mode @media copies are skipped:
// the native app resolves "system" to dark or light itself).
const blocks = { base: { dark: {}, light: {} }, generic: {}, schemas: {} };
const ruleRe = /(^|\n)([^{}@\n][^{}]*?)\{([^{}]*)\}/g;
let depth0 = stripMedia(css);
for (const m of depth0.matchAll(ruleRe)) {
  const selectors = m[2].split(',').map((s) => s.trim());
  const vars = parseVars(m[3]);
  if (!Object.keys(vars).length) {
    continue;
  }
  for (const sel of selectors) {
    let r;
    if (sel === ':root' || sel === "[data-theme='dark']") {
      Object.assign(blocks.base.dark, vars);
    } else if (sel === "[data-theme='light']") {
      Object.assign(blocks.base.light, vars);
    } else if (sel === '[data-theme]') {
      Object.assign(blocks.generic, vars);
    } else if ((r = sel.match(/^\[data-theme='(dark|light)'\]\[data-theme-schema='([a-z_]+)'\]$/))) {
      blocks.schemas[r[2]] ??= { dark: {}, light: {} };
      Object.assign(blocks.schemas[r[2]][r[1]], vars);
    }
  }
}

function stripMedia(text) {
  // Drop @media / @supports / @utility / @theme bodies (balanced braces).
  let out = '';
  for (let i = 0; i < text.length; ) {
    if (text[i] === '@') {
      const open = text.indexOf('{', i);
      const semi = text.indexOf(';', i);
      if (semi !== -1 && (open === -1 || semi < open)) {
        i = semi + 1;
        continue;
      }
      let depth = 0;
      let j = open;
      for (; j < text.length; j++) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}' && --depth === 0) break;
      }
      i = j + 1;
      continue;
    }
    out += text[i++];
  }
  return out;
}

function parseVars(body) {
  const vars = {};
  for (const m of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]] = m[2].trim().replace(/\s+/g, ' ');
  }
  return vars;
}

// ---- Resolve the cascade: base mode < generic [data-theme] < schema block.
const schemaNames = Object.keys(blocks.schemas).sort();
function resolve(mode, schema) {
  const vars = { ...blocks.base[mode], ...blocks.generic, ...(blocks.schemas[schema]?.[mode] ?? {}) };
  const out = {};
  for (const name of Object.keys(vars)) {
    out[name] = evalValue(vars[name], vars, 0);
  }
  return out;
}

function evalValue(value, vars, depth) {
  if (depth > 8) return null;
  value = value.replace(/var\(--([a-z0-9-]+)\)/g, (_, n) => vars[n] ?? '');
  return value;
}

// ---- Colour parsing.
function parseColor(text) {
  text = text.trim();
  let m;
  if ((m = text.match(/^#([0-9a-f]{3,8})$/i))) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  if ((m = text.match(/^rgba?\(([^)]+)\)$/i))) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  if (text === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (text === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if ((m = text.match(/^color-mix\(in srgb,\s*(.+)\)$/i))) {
    const parts = splitTop(m[1]);
    const items = parts.map((p) => {
      const pm = p.trim().match(/^(.*?)(?:\s+([\d.]+)%)?$/);
      return { c: parseColor(pm[1]), p: pm[2] === undefined ? null : Number(pm[2]) };
    });
    if (items.length !== 2 || !items[0].c || !items[1].c) return null;
    let [p1, p2] = [items[0].p, items[1].p];
    if (p1 === null && p2 === null) [p1, p2] = [50, 50];
    else if (p1 === null) p1 = 100 - p2;
    else if (p2 === null) p2 = 100 - p1;
    const sum = p1 + p2;
    const w1 = p1 / sum;
    const w2 = p2 / sum;
    const a = items[0].c.a * w1 + items[1].c.a * w2;
    const ch = (k) => (a === 0 ? 0 : (items[0].c[k] * items[0].c.a * w1 + items[1].c[k] * items[1].c.a * w2) / a);
    return { r: ch('r'), g: ch('g'), b: ch('b'), a: a * Math.min(sum, 100) / 100 };
  }
  return null;
}

function splitTop(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const c of text) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

const hex2 = (v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
function toSlint(c) {
  const alpha = Math.round(c.a * 255);
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${alpha === 255 ? '' : hex2(alpha)}`;
}

// Box shadows: "0 4px 14px rgba(...)" -> offset-y, blur, colour.
function parseShadow(text) {
  const m = text.match(/^(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+([\d.]+)(?:px)?(?:\s+(-?[\d.]+)(?:px)?)?\s+(.+)$/);
  if (!m) return null;
  const color = parseColor(m[5]);
  return color && { x: Number(m[1]), y: Number(m[2]), blur: Number(m[3]), color };
}

// ---- Build per-token tables.
const tokens = new Map(); // name -> { kind, values: {mode: {schema: literal}} }
const modes = ['dark', 'light'];
const resolved = {};
for (const mode of modes) {
  resolved[mode] = {};
  for (const s of schemaNames) resolved[mode][s] = resolve(mode, s);
}
for (const mode of modes) {
  for (const s of schemaNames) {
    for (const [name, value] of Object.entries(resolved[mode][s])) {
      const color = parseColor(value);
      if (color) {
        add(name, 'color', mode, s, toSlint(color));
        continue;
      }
      const shadow = parseShadow(value);
      if (shadow) {
        add(`${name}-color`, 'color', mode, s, toSlint(shadow.color));
        add(`${name}-blur`, 'length', mode, s, `${shadow.blur}px`);
        add(`${name}-y`, 'length', mode, s, `${shadow.y}px`);
      }
    }
  }
}
function add(name, kind, mode, schema, literal) {
  if (!tokens.has(name)) tokens.set(name, { kind, values: { dark: {}, light: {} } });
  tokens.get(name).values[mode][schema] = literal;
}

function chain(map) {
  // Collapse to the most common value as the default branch.
  const counts = {};
  for (const v of Object.values(map)) counts[v] = (counts[v] ?? 0) + 1;
  const fallback = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const branches = Object.entries(map)
    .filter(([, v]) => v !== fallback)
    .map(([s, v]) => `schema == "${s}" ? ${v} : `);
  return branches.length ? `(${branches.join('')}${fallback})` : fallback;
}

let body = '';
for (const [name, { kind, values }] of [...tokens.entries()].sort()) {
  const d = chain(values.dark);
  const l = chain(values.light);
  const expr = d === l ? d : `dark ? ${d} : ${l}`;
  body += `    out property <${kind}> ${name}: ${expr};\n`;
}

const out = `// GENERATED by tools/native/gen-theme.mjs from
// apps/chat-web/src/styles/global.css. Do not edit by hand: change the CSS
// variables and re-run \`node tools/native/gen-theme.mjs\`.

export global Theme {
    // data-theme ("light" | "dark" | "system") and data-theme-schema.
    in-out property <string> mode: "system";
    in-out property <string> schema: "arctic_glass";
    // OS colour scheme, kept in sync by AppWindow for "system" mode.
    in-out property <bool> system-dark: true;
    out property <bool> dark: mode == "dark" || (mode == "system" && system-dark);

    // Presence colours (@chat-app/shared-constants).
    out property <color> presence-online: #22c55e;
    out property <color> presence-away: #eab308;
    out property <color> presence-dnd: #ef4444;
    out property <color> presence-offline: #8e9bae;

${body}}
`;
fs.writeFileSync(outPath, out);
console.log(`Wrote ${tokens.size} tokens for ${schemaNames.length} schemas to ${path.relative(root, outPath)}`);
