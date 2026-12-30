import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { RARE, repeat } from './repeat/run.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');

test('repetição: cada teste da lista existe com este nome', () => {
  assert.equal(RARE.length, 5);
  for (const { file, name } of RARE) assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(`\ntest('${name}'`), `${file}: ${name}`);
});

test('repetição: roda todas as vezes, conta a falha que só aparece às vezes e o nome que não existe, e não deixa nada', async (t) => {
  const root = new World(t).path();
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'a.test.mjs'), `import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
test('passa', () => {});
test('falha uma vez', () => {
  // Criar a pasta só dá certo para um, mesmo com vários ao mesmo tempo.
  try { fs.mkdirSync(${JSON.stringify(path.join(root, 'primeira'))}); } catch { return; }
  assert.fail('de propósito');
});
`);
  const before = fs.readdirSync(root).sort();
  const seen: Record<string, string[]> = {};
  const list = ['passa', 'falha uma vez', 'não existe'].map((name) => ({ file: 'a.test.mjs', name }));
  await repeat(root, list, 3, ({ name }, { kind }) => (seen[name] ??= []).push(kind));
  assert.deepEqual(seen['passa'], ['passed', 'passed', 'passed']);
  assert.deepEqual(seen['falha uma vez']!.sort(), ['failed', 'passed', 'passed']);
  assert.deepEqual(seen['não existe'], ['not_run', 'not_run', 'not_run']);
  assert.deepEqual(fs.readdirSync(root).sort(), [...before, 'primeira'].sort());
});

test('repetição: número que não serve é recusado, sem rodar nada', () => {
  for (const args of [['0'], ['-1'], ['1.5'], ['dez'], [''], ['2', '3']]) {
    const { status, stderr } = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'repeat', 'run.ts'), ...args], { encoding: 'utf8' });
    assert.deepEqual([status, stderr], [2, 'diga só quantas vezes rodar cada teste, de 1 a 9999: npm run repeat -- 30\n']);
  }
});
