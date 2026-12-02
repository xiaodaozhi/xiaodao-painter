import { chromium, firefox, webkit } from 'playwright-core';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
export const rect = (id, x = 100, y = 100) => ({
  id,
  type: 'rect',
  x,
  y,
  width: 60,
  height: 50,
  points: [],
  strokeColor: '#111111',
  fillColor: '#ff0000',
  strokeWidth: 3,
});
export const doc = (...strokes) => ({ canvasWidth: 800, canvasHeight: 600, strokes });
export const ink = (n) =>
  Array.from({ length: n }, (_, i) => ({
    ...rect('p' + i, 20, 20),
    type: 'pencil',
    width: 79,
    height: 18,
    points: Array.from({ length: 80 }, (_, j) => ({ x: 20 + j, y: 20 + 2 * (j % 10) })),
  }));

export function launch() {
  const name = process.env.PAINTER_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chromium');
  if (name === 'firefox' || name === 'webkit') return { firefox, webkit }[name].launch();
  return chromium.launch({ channel: name === 'chromium' ? undefined : name, chromiumSandbox: true });
}

export async function mount(browser, options = {}) {
  const page = await browser.newPage({ viewport: options.viewport ?? { width: 1200, height: 840 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<style>body{margin:0}</style><main id="host"></main>');
  await page.addScriptTag({ path: require.resolve('vue/dist/vue.global.prod.js') });
  await page.addScriptTag({ path: resolve('dist/xiaodao-painter.umd.js') });
  await page.addStyleTag({ path: resolve('dist/xiaodao-painter.css') });
  await page.evaluate(
    ({ model, width, height, theme }) => {
      const { createApp, ref, reactive, h, nextTick } = window.Vue;
      const a = ref(model),
        b = ref({ ...model, strokes: [] });
      const flags = reactive({
        second: false,
        secondEditable: false,
        editable: true,
        theme: theme ?? 'light',
        locale: 'en-US',
        key: 1,
      });
      const api = (window.host = {
        a,
        b,
        flags,
        updates: [0, 0],
        submits: 0,
        component: ref(),
        tick: nextTick,
      });
      const painter = (state, i) =>
        h(window.XiaodaoPainter.Painter, {
          key: i,
          ref: i === 0 ? api.component : undefined,
          documentKey: flags.key,
          modelValue: state.value,
          'onUpdate:modelValue': (v) => {
            state.value = v;
            api.updates[i]++;
          },
          editable: i === 0 ? flags.editable : flags.secondEditable,
          theme: flags.theme,
          locale: flags.locale,
          width: width ?? 1000,
          height: height ?? 690,
        });
      createApp({
        render: () =>
          h(
            'form',
            {
              onSubmit: (e) => {
                e.preventDefault();
                api.submits++;
              },
            },
            [
              h('input', { id: 'outside', value: 'host text' }),
              painter(a, 0),
              flags.second ? painter(b, 1) : null,
            ],
          ),
      }).mount('#host');
    },
    { model: doc(), ...options },
  );
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return { page, errors };
}

export const tool = (p, title) =>
  p
    .locator('.tool-btn')
    .and(p.getByTitle(title, { exact: true }))
    .first()
    .click();
export async function point(p, x, y) {
  return p
    .locator('.canvas-wrapper')
    .first()
    .evaluate(
      (el, [x, y]) => {
        const bounds = el.getBoundingClientRect(),
          scale = bounds.width / el.offsetWidth;
        return [bounds.left + x * scale, bounds.top + y * scale];
      },
      [x, y],
    );
}
export async function click(p, x, y) {
  await p.mouse.click(...(await point(p, x, y)));
}
export async function drag(p, points, button = 'left') {
  await p.mouse.move(...(await point(p, ...points[0])));
  await p.mouse.down({ button });
  for (const pt of points.slice(1)) await p.mouse.move(...(await point(p, ...pt)));
  await p.mouse.up({ button });
}
export const model = (p) => p.evaluate(() => window.host.a.value);
