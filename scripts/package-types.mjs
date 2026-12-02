import { readFile, writeFile } from 'node:fs/promises';

// vue-tsc emits Painter.vue.d.ts. NodeNext resolves that declaration from a .vue.js specifier.
const dir = new URL('../dist/types/', import.meta.url);
const entry = new URL('index.d.ts', dir);
const declaration = (await readFile(entry, 'utf8')).replace(
  "from './components/painter/Painter.vue'",
  "from './components/painter/Painter.vue.js'",
);
await writeFile(entry, declaration);
await writeFile(
  new URL('index.d.cts', dir),
  "export * from './index.js';\nexport { default } from './index.js';\n",
);
await writeFile(new URL('style.d.ts', dir), 'export {};\n');
