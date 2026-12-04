import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, mount, rect, doc, tool, click, drag, point, model } from './browser.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});
function check(name, options, fn) {
  test(name, async () => {
    const { page, errors } = await mount(browser, options);
    try {
      await fn(page);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}

check(
  'document replacement, nested parent changes and undo isolation',
  { model: doc(rect('A')) },
  async (p) => {
    await tool(p, 'Rectangle');
    await drag(p, [
      [240, 200],
      [310, 260],
    ]);
    assert.equal((await model(p)).strokes.length, 2);
    await p.getByTitle('Undo', { exact: true }).click();
    await p.getByTitle('Redo', { exact: true }).click();
    await p.evaluate(
      (v) => {
        window.host.a.value = v;
      },
      doc(rect('B')),
    );
    assert.equal(await p.getByTitle('Undo', { exact: true }).isDisabled(), true);
    await p.keyboard.press('Control+z');
    assert.deepEqual(
      (await model(p)).strokes.map((s) => s.id),
      ['B'],
    );
    await p.evaluate(() => {
      window.host.a.value.strokes[0].x = 205;
    });
    assert.equal(await p.locator('[data-stroke-id="B"]').getAttribute('x'), '205');
    await p.evaluate(() => {
      window.host.b.value = { ...window.host.a.value, strokes: [] };
      window.host.flags.second = true;
    });
    await tool(p, 'Rectangle');
    await drag(p, [
      [240, 200],
      [310, 260],
    ]);
    assert.deepEqual(
      await p.evaluate(() => [
        window.host.a.value.strokes.length,
        window.host.b.value.strokes.length,
        window.host.updates[1],
      ]),
      [2, 0, 0],
    );
    await p.evaluate(() => {
      window.host.flags.second = false;
      window.host.flags.key++;
    });
    assert.equal(await p.getByTitle('Undo', { exact: true }).isDisabled(), true);
  },
);

check('focus, form controls, redo and clipboard', { model: doc(rect('A')) }, async (p) => {
  await p.locator('#host').evaluate((el) => {
    el.contentEditable = 'true';
  });
  await tool(p, 'Rectangle');
  await drag(p, [
    [240, 200],
    [310, 260],
  ]);
  assert.equal(await p.evaluate(() => window.host.submits), 0);
  await p.keyboard.press('Control+z');
  await click(p, 115, 118);
  await click(p, 115, 118);
  assert.equal(await p.getByTitle('Redo', { exact: true }).isEnabled(), true);
  await p.keyboard.press('Control+Shift+KeyZ');
  assert.equal((await model(p)).strokes.length, 2);
  await click(p, 115, 118);
  await p.locator('#outside').focus();
  await p.keyboard.press('Backspace');
  assert.equal((await model(p)).strokes.length, 2);
  await click(p, 115, 118);
  await p.keyboard.press('Control+c');
  await p.keyboard.press('Control+v');
  const pasted = (await model(p)).strokes.at(-1);
  assert.equal(pasted.x, 120);
  assert.notEqual(pasted.id, 'A');
  await p.keyboard.press('Control+x');
  await p.keyboard.press('Control+z');
  assert.equal((await model(p)).strokes.length, 3);
});

check('closed and continuous pencil, point input, outside release and right button', {}, async (p) => {
  await tool(p, 'Pencil');
  await drag(p, [
    [80, 80],
    [210, 80],
    [210, 180],
    [80, 180],
    [80, 80],
  ]);
  await click(p, 250, 90);
  const strokes = (await model(p)).strokes;
  assert.equal(strokes.length, 2);
  assert.deepEqual(strokes[0].points.at(-1), strokes[0].points[0]);
  assert.equal(strokes[1].points.length, 1);
  await tool(p, 'Rectangle');
  await drag(
    p,
    [
      [280, 80],
      [310, 140],
    ],
    'right',
  );
  assert.equal((await model(p)).strokes.length, 2);
  await p.mouse.move(...(await point(p, 120, 130)));
  await p.mouse.down();
  await p.mouse.move(1150, 775);
  await p.mouse.up();
  await p.mouse.move(...(await point(p, 85, 85)));
  assert.equal((await model(p)).strokes.length, 3);
  assert.equal(await p.locator('svg.canvas > rect[stroke-linecap]').count(), 0);
});

check(
  'signed line endpoint, pencil resize, Shift and zoom anchor',
  {
    model: doc(
      {
        ...rect('P'),
        type: 'pencil',
        width: 80,
        height: 40,
        points: [
          { x: 100, y: 100 },
          { x: 180, y: 140 },
        ],
      },
      { ...rect('L', 400, 150), type: 'line', width: -70, height: 80 },
    ),
  },
  async (p) => {
    await click(p, 140, 120);
    await drag(p, [
      [186, 146],
      [260, 220],
    ]);
    let s = (await model(p)).strokes[0];
    assert.deepEqual(s.points, [
      { x: 100, y: 100 },
      { x: 254, y: 214 },
    ]);
    await click(p, 365, 190);
    await drag(p, [
      [400, 150],
      [450, 160],
    ]);
    s = (await model(p)).strokes[1];
    assert.deepEqual([s.x, s.y, s.x + s.width, s.y + s.height], [450, 160, 330, 230]);
    await tool(p, 'Line');
    await p.keyboard.down('Shift');
    await drag(p, [
      [220, 85],
      [320, 100],
    ]);
    await p.keyboard.up('Shift');
    assert.equal((await model(p)).strokes.at(-1).height, 0);
    await tool(p, 'Zoom');
    const before = await point(p, 320, 260);
    await p.mouse.click(...before);
    const after = await point(p, 320, 260);
    assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 1);
  },
);

check('text blur, composition, explicit save, multiline, cancel and keyboard formatting', {}, async (p) => {
  const editor = p.locator('[contenteditable="plaintext-only"]');
  await tool(p, 'Text');
  await click(p, 80, 80);
  await editor.fill('草稿');
  const prevented = await editor.evaluate(
    (el) =>
      !el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }),
      ),
  );
  assert.equal(prevented, false);
  assert.equal(await editor.count(), 1);
  await p.locator('#outside').click();
  assert.equal((await model(p)).strokes[0].text, '草稿');
  await tool(p, 'Select');
  await p.mouse.dblclick(...(await point(p, 89, 90)));
  await editor.fill('abc');
  await editor.press('End');
  await editor.press('Shift+Enter');
  await p.keyboard.insertText('def');
  await p.evaluate(() => window.host.component.value.commitText());
  assert.match((await model(p)).strokes[0].text, /abc\ndef/);
  assert.match(await p.locator('foreignObject div').innerText(), /abc\ndef/);
  await p.mouse.dblclick(...(await point(p, 89, 90)));
  await editor.fill('drop');
  await editor.press('Escape');
  assert.match((await model(p)).strokes[0].text, /abc\ndef/);
  await click(p, 89, 90);
  await p.getByRole('button', { name: 'Increase font size' }).press('Enter');
  assert.equal((await model(p)).strokes[0].fontSize, 17);
});

check(
  'transparent geometry, stable layer order, settings undo and dialog focus',
  {
    model: doc(rect('under', 150, 150), {
      ...rect('top', 80, 75),
      width: 200,
      height: 200,
      type: 'triangle',
      fillColor: 'transparent',
    }),
  },
  async (p) => {
    await click(p, 175, 178);
    await p.keyboard.press('Delete');
    assert.deepEqual(
      (await model(p)).strokes.map((s) => s.id),
      ['top'],
    );
    await p.evaluate(
      (v) => {
        window.host.a.value = v;
      },
      doc(rect('A', 70, 100), rect('B', 250, 100), rect('C', 350, 100)),
    );
    await drag(p, [
      [235, 85],
      [430, 180],
    ]);
    await p.getByTitle('Bring to Front').click();
    assert.deepEqual(
      (await model(p)).strokes.map((s) => s.id),
      ['A', 'B', 'C'],
    );
    await tool(p, 'Canvas Settings');
    const width = p.getByRole('spinbutton', { name: 'Width' });
    await width.fill('400');
    await width.press('Enter');
    assert.equal((await model(p)).canvasWidth, 400);
    await p.getByTitle('Undo', { exact: true }).click();
    assert.equal((await model(p)).canvasWidth, 800);
  },
);

check(
  'live locale, dark and narrow palette, keyboard return focus',
  { theme: 'dark', viewport: { width: 360, height: 680 }, width: '100%', height: 600 },
  async (p) => {
    await p.evaluate(() => {
      window.host.flags.locale = 'zh-CN';
    });
    assert.equal(await p.getByTitle('矩形', { exact: true }).count(), 1);
    const trigger = p.getByTitle('前景色（描边）');
    await trigger.press('Enter');
    const panel = p.getByRole('dialog');
    await panel.waitFor();
    const bounds = await panel.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 360);
    assert.equal(await panel.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(37, 37, 64)');
    await p.keyboard.press('Escape');
    assert.equal(await panel.count(), 0);
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
  },
);

check('read-only pan, zoom and cancellation', { model: doc(rect('A')) }, async (p) => {
  await tool(p, 'Rectangle');
  await p.mouse.move(...(await point(p, 130, 140)));
  await p.mouse.down();
  await p.mouse.move(...(await point(p, 260, 290)));
  await p.evaluate(() => {
    window.host.flags.editable = false;
  });
  await p.mouse.up();
  await drag(p, [
    [120, 120],
    [160, 160],
  ]);
  await p.getByTitle('Zoom In').click();
  await p.keyboard.press('Delete');
  assert.equal(await p.locator('.zoom-percent').innerText(), '125%');
  assert.equal(await p.evaluate(() => window.host.updates[0]), 0);
});

check('zoom percentage matches the controls and the fit icon is centered', {}, async (p) => {
  await tool(p, 'Zoom');
  const zoomIn = p.getByTitle('Zoom In');
  const percent = p.locator('.zoom-percent');
  const fit = p.getByRole('button', { name: 'Fit to view' });
  const appearance = (button) => button.evaluate((el) => {
    const { color, backgroundColor, borderTopWidth, height } = getComputedStyle(el);
    return { color, backgroundColor, borderTopWidth, height };
  });
  assert.deepEqual(await appearance(percent), await appearance(zoomIn));

  const icon = await fit.locator('svg').boundingBox();
  const plus = await zoomIn.locator('svg').boundingBox();
  const button = await fit.boundingBox();
  assert.deepEqual([icon.width, icon.height], [plus.width, plus.height]);
  assert.equal(icon.x + icon.width / 2, button.x + button.width / 2);
  assert.equal(icon.y + icon.height / 2, button.y + button.height / 2);

  await fit.press('Enter');
  assert.notEqual(await percent.innerText(), '100%');
  await percent.press('Enter');
  assert.equal(await percent.innerText(), '100%');
});

check(
  'nested point edits, detached snapshots and draft disposal on document change',
  {
    model: doc({
      ...rect('P'),
      type: 'pencil',
      points: [
        { x: 100, y: 100 },
        { x: 160, y: 150 },
      ],
    }),
  },
  async (p) => {
    await tool(p, 'Rectangle');
    await drag(p, [
      [240, 200],
      [310, 260],
    ]);
    await p.evaluate(() => {
      window.host.previous = window.host.a.value;
    });
    await tool(p, 'Rectangle');
    await drag(p, [
      [350, 200],
      [380, 260],
    ]);
    await p.evaluate(() => {
      window.host.previous.strokes[0].points[0].x = 12;
    });
    assert.equal((await model(p)).strokes[0].points[0].x, 100);
    await p.evaluate(() => {
      window.host.a.value.strokes[0].points[0].x = 115;
    });
    assert.match(await p.locator('[data-stroke-id="P"]').getAttribute('d'), /^M 115 /);
    assert.equal(await p.getByTitle('Undo', { exact: true }).isDisabled(), true);
    await tool(p, 'Text');
    await click(p, 77, 77);
    await p.locator('[contenteditable="plaintext-only"]').fill('old draft');
    await p.evaluate(
      (v) => {
        window.host.a.value = v;
      },
      doc(rect('new')),
    );
    assert.equal(await p.locator('[contenteditable="plaintext-only"]').count(), 0);
    assert.deepEqual(
      (await model(p)).strokes.map((s) => s.id),
      ['new'],
    );
  },
);

check('touch cancellation, pinch and viewport resize preserve the view', {}, async (p) => {
  const send = async (name, id, x, y) =>
    p.locator('.whiteboard').evaluate(
      (el, args) => {
        const [type, pointerId, clientX, clientY] = args;
        el.dispatchEvent(
          new PointerEvent(type, { pointerType: 'touch', pointerId, clientX, clientY, bubbles: true }),
        );
      },
      [name, id, x, y],
    );
  await tool(p, 'Rectangle');
  await send('pointerdown', 1, 250, 250);
  await send('pointermove', 1, 350, 350);
  await send('pointercancel', 1, 350, 350);
  assert.equal((await model(p)).strokes.length, 0);
  await p.evaluate(() => {
    window.host.flags.editable = false;
  });
  await send('pointerdown', 2, 250, 250);
  await send('pointerdown', 3, 350, 250);
  await send('pointermove', 3, 450, 250);
  await send('pointerup', 3, 450, 250);
  await send('pointerup', 2, 250, 250);
  assert.equal(await p.locator('.zoom-percent').innerText(), '200%');
  await p.getByTitle('Reset to 100% and center').click();
  await drag(p, [
    [250, 250],
    [160, 190],
  ]);
  const before = await point(p, 400, 300);
  await p.evaluate(() => {
    document.querySelector('.wb-root').style.width = '900px';
  });
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await point(p, 400, 300);
  assert.ok(Math.abs(after[0] - before[0] + 50) < 1);
  assert.equal(await p.evaluate(() => window.host.updates[0]), 0);
});

check(
  'palette applies the selected color once and settings restore focus',
  { model: doc(rect('A')) },
  async (p) => {
    await click(p, 120, 120);
    const fill = p.getByTitle('Fill Color', { exact: true }).first();
    await fill.press('Space');
    const swatch = p.getByTitle('#2563eb', { exact: true });
    await swatch.press('Enter');
    assert.equal((await model(p)).strokes[0].fillColor, '#2563eb');
    await fill.press('Space');
    await swatch.press('Enter');
    assert.equal(await p.evaluate(() => window.host.updates[0]), 1);
    await tool(p, 'Canvas Settings');
    await p.getByRole('spinbutton', { name: 'Width' }).press('Escape');
    assert.equal(await p.getByRole('dialog').count(), 0);
    assert.equal(await p.evaluate(() => document.activeElement.title), 'Canvas Settings');
  },
);

test('production demo loads from a subdirectory', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('http://painter.test/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (!path.startsWith('/demo/')) return route.fulfill({ status: 404, body: '' });
      const file = 'dist-demo/' + (path.slice(6) || 'index.html');
      const contentType = file.endsWith('.js')
        ? 'text/javascript'
        : file.endsWith('.css')
          ? 'text/css'
          : file.endsWith('.svg')
            ? 'image/svg+xml'
            : 'text/html';
      await route.fulfill({ contentType, body: await readFile(file) });
    });
    await page.goto('http://painter.test/demo/');
    await page.locator('.whiteboard').waitFor();
    assert.equal(await page.getByTitle('矩形', { exact: true }).count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

check('drawing tools, fixed-size handles, wheel and an unchanged resize', {}, async (p) => {
  for (const [i, name] of ['Rectangle', 'Circle', 'Triangle', 'Star', 'Line'].entries()) {
    await tool(p, name);
    await drag(p, [
      [100 + i * 90, 130],
      [150 + i * 90, 65],
    ]);
  }
  assert.deepEqual(
    (await model(p)).strokes.map((s) => s.type),
    ['rect', 'circle', 'triangle', 'star', 'line'],
  );
  await click(p, 100, 100);
  const handle = p.locator('svg rect[style*="nwse-resize"]:visible').first();
  const size = (await handle.boundingBox()).width;
  await handle.click();
  const updates = await p.evaluate(() => window.host.updates[0]);
  await p
    .locator('.whiteboard')
    .evaluate((el) =>
      el.dispatchEvent(
        new WheelEvent('wheel', { ctrlKey: true, deltaY: 120, clientX: 300, clientY: 200, cancelable: true }),
      ),
    );
  assert.ok(Math.abs((await handle.boundingBox()).width - size) < 1);
  assert.equal(await p.evaluate(() => window.host.updates[0]), updates);
});

check(
  'pencil resize preserves horizontal and vertical strokes and undo',
  {
    model: doc(
      {
        ...rect('horizontal'),
        type: 'pencil',
        width: 80,
        height: 0,
        points: [
          { x: 100, y: 100 },
          { x: 180, y: 100 },
        ],
      },
      {
        ...rect('vertical', 300, 100),
        type: 'pencil',
        width: 0,
        height: 80,
        points: [
          { x: 300, y: 100 },
          { x: 300, y: 180 },
        ],
      },
    ),
  },
  async (p) => {
    await click(p, 145, 100);
    await drag(p, [
      [186, 106],
      [235, 145],
    ]);
    const h = (await model(p)).strokes[0];
    assert.equal(h.height, 0);
    assert.equal(h.points[0].y, h.points[1].y);
    await click(p, 300, 140);
    await drag(p, [
      [306, 186],
      [335, 225],
    ]);
    const v = (await model(p)).strokes[1];
    assert.equal(v.width, 0);
    assert.equal(v.points[0].x, v.points[1].x);
    await p.getByTitle('Undo', { exact: true }).click();
    assert.deepEqual((await model(p)).strokes[1].points, [
      { x: 300, y: 100 },
      { x: 300, y: 180 },
    ]);
  },
);

check('two editable boards route commands to the focused instance', { model: doc(rect('A')) }, async (p) => {
  await p.evaluate(
    (v) => {
      window.host.b.value = v;
      window.host.flags.secondEditable = true;
      window.host.flags.second = true;
    },
    doc(rect('B')),
  );
  const board = p.locator('.whiteboard').nth(1);
  await board.scrollIntoViewIfNeeded();
  const bounds = await board.locator('.canvas-wrapper').boundingBox();
  await p.mouse.click(bounds.x + 120, bounds.y + 120);
  await p.keyboard.press('Delete');
  assert.deepEqual(
    await p.evaluate(() => [
      window.host.a.value.strokes.length,
      window.host.b.value.strokes.length,
      window.host.updates,
    ]),
    [1, 0, [0, 1]],
  );
  await p.keyboard.press('Control+z');
  assert.equal(await p.evaluate(() => window.host.b.value.strokes[0].id), 'B');
});

check('history limits and canceled text preserve redo', {}, async (p) => {
  await p.evaluate(async () => {
    const wb = document.querySelector('.whiteboard'),
      bounds = document.querySelector('.canvas-wrapper').getBoundingClientRect();
    document.querySelector('[title="Pencil"]').click();
    await window.host.tick();
    for (let i = 0; i < 103; i++) {
      for (const type of ['pointerdown', 'pointerup'])
        wb.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            clientX: bounds.left + 40 + i,
            clientY: bounds.top + 40,
            bubbles: true,
          }),
        );
      await window.host.tick();
    }
    for (let i = 0; i < 101; i++) {
      document.querySelector('[title="Undo"]').click();
      await window.host.tick();
    }
  });
  assert.equal((await model(p)).strokes.length, 3);
  assert.equal(await p.getByTitle('Undo', { exact: true }).isDisabled(), true);
  await tool(p, 'Text');
  await click(p, 210, 210);
  await p.locator('[contenteditable="plaintext-only"]').press('Escape');
  assert.equal(await p.getByTitle('Redo', { exact: true }).isEnabled(), true);
});

if (!['firefox', 'webkit'].includes(process.env.PAINTER_BROWSER)) {
  check('Chromium delivers touch and IME composition to the editor', {}, async (p) => {
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })),
      });
    await tool(p, 'Rectangle');
    await touch('touchStart', [await point(p, 100, 100)]);
    await touch('touchMove', [await point(p, 170, 145)]);
    await touch('touchEnd', []);
    await tool(p, 'Rectangle');
    await touch('touchStart', [await point(p, 210, 100)]);
    await touch('touchMove', [await point(p, 280, 145)]);
    await touch('touchCancel', []);
    assert.equal((await model(p)).strokes.length, 1);
    await tool(p, 'Text');
    await click(p, 300, 300);
    const editor = p.locator('[contenteditable="plaintext-only"]');
    await editor.focus();
    await cdp.send('Input.imeSetComposition', { text: 'pin', selectionStart: 3, selectionEnd: 3 });
    assert.equal(await editor.innerText(), 'pin');
    await cdp.send('Input.insertText', { text: '拼' });
    await p.locator('#outside').click();
    assert.equal((await model(p)).strokes.at(-1).text, '拼');
  });
}
check('resizing either endpoint keeps its opposite endpoint in all four quadrants', {}, async (p) => {
  for (const dx of [-60, 60])
    for (const dy of [-50, 50])
      for (const start of [true, false]) {
        const line = { ...rect('L', 300, 240), type: 'line', width: dx, height: dy };
        await p.evaluate((v) => {
          window.host.a.value = v;
        }, doc(line));
        await click(p, 300 + dx / 2, 240 + dy / 2);
        const moving = start ? [300, 240] : [300 + dx, 240 + dy];
        const fixed = start ? [300 + dx, 240 + dy] : [300, 240];
        await drag(p, [moving, [moving[0] + 17, moving[1] + 11]]);
        const s = (await model(p)).strokes[0];
        assert.deepEqual(start ? [s.x + s.width, s.y + s.height] : [s.x, s.y], fixed);
        assert.deepEqual(start ? [s.x, s.y] : [s.x + s.width, s.y + s.height], [
          moving[0] + 17,
          moving[1] + 11,
        ]);
      }
});

check(
  'browse mode commits ongoing moves and text and keeps a single undo step',
  { model: doc(rect('A')) },
  async (p) => {
    const setEditable = (editable) =>
      p.evaluate(async (value) => {
        window.host.flags.editable = value;
        await window.host.tick();
      }, editable);
    await click(p, 125, 125);
    await p.mouse.move(...(await point(p, 125, 125)));
    await p.mouse.down();
    await p.mouse.move(...(await point(p, 150, 155)));
    await setEditable(false);
    await p.mouse.up();
    assert.deepEqual([(await model(p)).strokes[0].x, (await model(p)).strokes[0].y], [125, 130]);
    await setEditable(true);
    await p.getByTitle('Undo', { exact: true }).click();
    assert.deepEqual([(await model(p)).strokes[0].x, (await model(p)).strokes[0].y], [100, 100]);
    await tool(p, 'Text');
    await click(p, 270, 170);
    await p.locator('[contenteditable="plaintext-only"]').fill('第一行\n第二行');
    await setEditable(false);
    const saved = await model(p);
    assert.equal(saved.strokes.at(-1).text, '第一行\n第二行');
    await p.evaluate((v) => {
      window.host.flags.key++;
      window.host.a.value = v;
    }, saved);
    assert.equal(await p.locator('foreignObject div').innerText(), '第一行\n第二行');
    await setEditable(true);
    await tool(p, 'Text');
    await click(p, 275, 175);
    await p.locator('[contenteditable="plaintext-only"]').fill('');
    await p.locator('#outside').click();
    assert.equal((await model(p)).strokes.length, 1);
    await p.getByTitle('Undo', { exact: true }).click();
    assert.equal((await model(p)).strokes.at(-1).text, '第一行\n第二行');
  },
);

check(
  'transparent ellipse and star hit their outline and preserve the topmost filled object',
  {},
  async (p) => {
    for (const type of ['circle', 'star']) {
      const overlay = { ...rect('outline', 80, 80), type, width: 160, height: 160, fillColor: 'none' };
      await p.evaluate(
        (v) => {
          window.host.a.value = v;
        },
        doc(rect('bottom', 135, 135), rect('top', 135, 135), overlay),
      );
      await click(p, 160, 160);
      await p.keyboard.press('Delete');
      assert.deepEqual(
        (await model(p)).strokes.map((s) => s.id),
        ['bottom', 'outline'],
      );
      await click(p, 160, 80);
      await p.keyboard.press('Delete');
      assert.deepEqual(
        (await model(p)).strokes.map((s) => s.id),
        ['bottom'],
      );
      await click(p, 160, 160);
      await p.keyboard.press('Delete');
      assert.deepEqual((await model(p)).strokes, []);
    }
  },
);
