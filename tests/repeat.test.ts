import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { RARE, type Repeated, repeat, repeatAll } from './repeat/run.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');

test('repetição: cada teste da lista existe com este nome', () => {
  assert.equal(RARE.length, 6);
  for (const { file, name } of RARE) assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(`\ntest('${name}'`), `${file}: ${name}`);
});

/** Um projeto pequeno, e uma pasta temporária só deste teste, para achar o que a repetição deixar para trás. */
function project(t: TestContext, tests: string): { root: string; temp: string } {
  const root = new World(t).path();
  const temp = new World(t).path('temporaria');
  fs.mkdirSync(temp);
  const before = process.env.TMPDIR;
  process.env.TMPDIR = temp;
  t.after(() => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
  });
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'a.test.mjs'), `import assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport { test } from 'node:test';\n${tests}`);
  return { root, temp };
}

const named = (...names: string[]): Repeated[] => names.map((name) => ({ file: 'a.test.mjs', name }));

test('repetição: roda todas as vezes, conta a falha que só aparece às vezes e o nome que não existe, e não deixa nada', async (t) => {
  // Criar a pasta só dá certo para um, mesmo com vários ao mesmo tempo.
  const mark = new World(t).path('primeira');
  const { root, temp } = project(t, `test('passa', () => {});
test('falha uma vez', () => {
  try { fs.mkdirSync(${JSON.stringify(mark)}); } catch { return; }
  assert.fail('de propósito');
});`);
  const seen: Record<string, string[]> = {};
  await repeat(root, named('passa', 'falha uma vez', 'não existe'), 3, ({ name }, { kind }) => (seen[name] ??= []).push(kind));
  assert.deepEqual(seen['passa'], ['passed', 'passed', 'passed']);
  assert.deepEqual(seen['falha uma vez']!.sort(), ['failed', 'passed', 'passed']);
  assert.deepEqual(seen['não existe'], ['not_run', 'not_run', 'not_run']);
  assert.deepEqual(fs.readdirSync(temp), []);
});

test('repetição: um erro que estoura depois do fim do teste não conta como passar', async (t) => {
  const { root } = project(t, `test('erro solto', () => void setTimeout(() => { throw new Error('tarde'); }, 30));
test('saída ruim', () => void process.on('exit', () => { process.exitCode = 1; }));`);
  const seen: Record<string, string> = {};
  await repeat(root, named('erro solto', 'saída ruim'), 1, ({ name }, { kind }) => (seen[name] = kind));
  assert.deepEqual(seen, { 'erro solto': 'file_failed', 'saída ruim': 'file_failed' });
});

test('repetição: só vai bem se todos passaram todas as vezes, e diz quantas', async (t) => {
  const { root } = project(t, "test('passa', () => {});\ntest('falha', () => assert.fail('de propósito'));");
  const run = async (...names: string[]): Promise<{ ok: boolean; lines: string[] }> => {
    const lines: string[] = [];
    return { ok: await repeatAll(root, named(...names), 2, (line) => lines.push(line)), lines };
  };
  assert.deepEqual(await run('passa'), { ok: true, lines: ['2 de 2: passa'] });
  const bad = await run('passa', 'falha');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.lines.slice(-2), ['2 de 2: passa', '0 de 2: falha']);
  assert.equal(bad.lines.filter((line) => line === 'NÃO PASSOU: falha\n  motivo: de propósito').length, 2);
});

test('repetição: número que não serve é recusado, sem rodar nada', () => {
  for (const args of [['0'], ['-1'], ['1.5'], ['dez'], [''], ['101'], ['2', '3']]) {
    const { status, stderr } = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'repeat', 'run.ts'), ...args], { encoding: 'utf8' });
    assert.deepEqual([status, stderr], [2, 'diga só quantas vezes rodar cada teste, de 1 a 100: npm run repeat -- 30\n']);
  }
});
