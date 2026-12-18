// Renders every icon exported from apps/chat-web/src/components/Icons.tsx to
// an SVG file under apps/native/crates/relayflow-app/ui/assets/icons, so the
// native app draws exactly the same glyphs as the web (tinted with Slint's
// `colorize`). Re-run after changing Icons.tsx:  node tools/native/gen-icons.mjs
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = path.join(root, 'apps/chat-web/src/components/Icons.tsx');
const outDir = path.join(root, 'apps/native/crates/relayflow-app/ui/assets/icons');
const require = createRequire(path.join(root, 'apps/chat-web/package.json'));

const bundle = await build({
  entryPoints: [source],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime'],
});

const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  mod,
  mod.exports,
  require,
);

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const kebab = (name) =>
  name
    .replace(/^Icon/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();

fs.mkdirSync(outDir, { recursive: true });
let count = 0;
for (const [name, Component] of Object.entries(mod.exports)) {
  if (!name.startsWith('Icon') || typeof Component !== 'function') {
    continue;
  }
  let svg = renderToStaticMarkup(React.createElement(Component));
  svg = svg
    .replace(/ class="[^"]*"/g, '')
    .replace(/ (width|height|style)="[^"]*"/g, '')
    .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"')
    .replace(/currentColor/g, '#000000');
  fs.writeFileSync(path.join(outDir, `${kebab(name)}.svg`), `${svg}\n`);
  count += 1;
}
console.log(`Wrote ${count} icons to ${path.relative(root, outDir)}`);
