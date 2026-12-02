/* eslint no-console: off -- This CLI prints benchmark results. */
import assert from 'node:assert/strict';
import { launch, mount, doc, rect, ink, click, drag, tool } from './browser.mjs';

function median(values) {
  return +values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(1);
}
const browser = await launch();
try {
  console.log('Browser', browser.version());
  for (const n of [25, 100, 400]) {
    const { page, errors } = await mount(browser, { model: doc(...ink(n)) });
    const { commit, hover, undo, redo, updates } = await page.evaluate(async () => {
      const wb = document.querySelector('.whiteboard'),
        canvas = document.querySelector('.canvas-wrapper');
      const send = (name, x, y) => {
        const b = canvas.getBoundingClientRect();
        wb.dispatchEvent(
          new PointerEvent(name, {
            pointerId: 1,
            pointerType: 'mouse',
            bubbles: true,
            clientX: b.left + x,
            clientY: b.top + y,
          }),
        );
      };
      const commit = [],
        hover = [];
      for (let i = 0; i < 7; i++) {
        document.querySelector('[title="Rectangle"]').click();
        await window.host.tick();
        const t = performance.now();
        send('pointerdown', 150, 160);
        send('pointermove', 188, 192);
        send('pointerup', 188, 192);
        await window.host.tick();
        wb.getBoundingClientRect();
        commit.push(performance.now() - t);
      }
      document.querySelector('[title="Text"]').click();
      await window.host.tick();
      for (let i = 0; i < 9; i++) {
        const t = performance.now();
        send('pointermove', 550, 550);
        await window.host.tick();
        hover.push(performance.now() - t);
      }
      const updates = window.host.updates[0],
        undo = [],
        redo = [];
      for (let i = 0; i < 7; i++) {
        for (const [title, values] of [
          ['Undo', undo],
          ['Redo', redo],
        ]) {
          const t = performance.now();
          document.querySelector('[title="' + title + '"]').click();
          await window.host.tick();
          wb.getBoundingClientRect();
          values.push(performance.now() - t);
        }
      }
      return { commit, hover, undo, redo, updates };
    });
    assert.equal(updates, 7);
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        pencils: n,
        points: n * 80,
        commitMs: median(commit),
        hoverMs: median(hover),
        undoMs: median(undo),
        redoMs: median(redo),
      }),
    );
    await page.close();
  }
  const { page } = await mount(browser, { model: doc(...ink(100)) });
  const cdp = await page.context().newCDPSession(page);
  const heaps = [];
  async function measureHeap() {
    await cdp.send('HeapProfiler.collectGarbage');
    heaps.push(+((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(1));
  }
  await measureHeap();
  for (let i = 1; i <= 20; i++) {
    await tool(page, 'Rectangle');
    await drag(page, [
      [220, 210],
      [275, 255],
    ]);
    if (i % 10 === 0) await measureHeap();
  }
  console.log(JSON.stringify({ edits: [0, 10, 20], heapMiB: heaps }));
  await page.close();
  for (const n of [100, 500]) {
    const texts = Array.from({ length: n }, (_, i) => ({
      ...rect('t' + i, 20 + (i % 12) * 55, 20 + Math.floor(i / 12) * 27),
      type: 'text',
      text: 'text ' + i,
      fontSize: 16,
      textAutoWidth: true,
    }));
    const { page: p, errors } = await mount(browser, { model: doc(...texts) });
    await click(p, 24, 27);
    await p.getByRole('button', { name: 'Increase font size' }).click();
    const times = await p.evaluate(async () => {
      const font =
        document.querySelector('.font-size-btn:last-of-type') ?? document.querySelectorAll('.font-size-btn')[1];
      const values = [];
      for (let i = 0; i < 7; i++) {
        const t = performance.now();
        font.click();
        await window.host.tick();
        document.querySelector('.whiteboard').getBoundingClientRect();
        values.push(performance.now() - t);
      }
      return values;
    });
    assert.equal(await p.evaluate(() => window.host.a.value.strokes[0].fontSize), 24);
    await tool(p, 'Pan Canvas');
    await drag(p, [
      [160, 160],
      [180, 180],
    ]);
    await tool(p, 'Text');
    await click(p, 26, 27);
    await p.locator('[contenteditable="plaintext-only"]').fill('edited');
    await p.locator('#outside').click();
    assert.equal(await p.evaluate(() => window.host.a.value.strokes[0].text), 'edited');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ texts: n, fontCommitMs: median(times), panAndEdit: true }));
    await p.close();
  }
} finally {
  await browser.close();
}
