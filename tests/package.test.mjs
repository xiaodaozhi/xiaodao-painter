import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
test('packed package works for ESM, CommonJS and strict TypeScript consumers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'painter-consumer-'));
  try {
    const npm = process.env.npm_execpath || join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    const cli = (script, args, cwd = dir) =>
      execFileSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
    cli(npm, ['pack', '--ignore-scripts', '--pack-destination', dir], process.cwd());
    const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
    const target = join(dir, 'node_modules', name);
    mkdirSync(target, { recursive: true });
    execFileSync('tar', [
      '-xzf',
      join(dir, name + '-' + version + '.tgz'),
      '-C',
      target,
      '--strip-components=1',
    ]);
    symlinkSync(
      dirname(realpathSync(require.resolve('vue/package.json'))),
      join(dir, 'node_modules', 'vue'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    writeFileSync(join(dir, 'package.json'), '{"type":"module","private":true}');
    const exportsCheck =
      'if (!Painter || Painter !== api.default || api.HIT_THRESHOLD !== 8) throw Error("invalid exports")';
    writeFileSync(
      join(dir, 'consumer.mjs'),
      "import * as api from 'xiaodao-painter'; const {Painter}=api; " + exportsCheck,
    );
    writeFileSync(
      join(dir, 'consumer.cjs'),
      "const api=require('xiaodao-painter'); const {Painter}=api; " + exportsCheck,
    );
    cli(join(dir, 'consumer.mjs'), []);
    cli(join(dir, 'consumer.cjs'), []);
    const consumer =
      "import {Painter,type PainterData} from 'xiaodao-painter'; import 'xiaodao-painter/style.css'; const data:PainterData={strokes:[],canvasWidth:800,canvasHeight:600}; declare const instance:InstanceType<typeof Painter>; instance.commitText(); void data;";
    for (const ext of ['mts', 'cts']) writeFileSync(join(dir, 'consumer.' + ext), consumer);
    for (const config of [
      ['preserve', 'bundler', 'consumer.mts'],
      ['NodeNext', 'NodeNext', 'consumer.mts', 'consumer.cts'],
    ]) {
      const [module, resolution, ...files] = config;
      assert.doesNotThrow(() =>
        cli(require.resolve('typescript/bin/tsc'), [
          '--ignoreConfig',
          '--noEmit',
          '--strict',
          '--target',
          'es2022',
          '--module',
          module,
          '--moduleResolution',
          resolution,
          ...files,
        ]),
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
