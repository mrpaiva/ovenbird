import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { World } from './world.ts';

const RUN = path.join(import.meta.dirname, 'limitado', 'run.ts');

/** Roda o comando como se o computador tivesse 8 GB: o limite de cada processo é 2. */
function run(t: TestContext, ...command: string[]): { code: number | null; out: string; err: string } {
  const world = new World(t);
  const file = world.path('computador.mjs');
  fs.writeFileSync(file, `import os from 'node:os';\nos.totalmem = () => 8 * 1024 ** 3;\n`);
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', file, RUN, ...command], { encoding: 'utf8' });
  return { code: status, out: stdout, err: stderr };
}

/** Pede a memória sem escrever nela: o limite conta o pedido, e o teste não ocupa nada. */
const ask = (gb: number): string => `try { new ArrayBuffer(${gb} * 1024 ** 3); console.log('coube'); } catch (error) { console.log(error.message); }`;

test('limitado: um processo que pede mais que um quarto da memória não a recebe, e o que pede menos, sim', (t) => {
  const over = run(t, process.execPath, '-e', ask(3));
  assert.deepEqual([over.code, over.out], [0, 'Array buffer allocation failed\n']);
  assert.match(over.err, /^limite: 2048 MB de memória por processo$/m);
  assert.equal(run(t, process.execPath, '-e', ask(1)).out, 'coube\n');
});

test('limitado: o processo que o comando abre tem o mesmo limite', (t) => {
  const inner = `require('node:child_process').spawnSync(process.execPath, ['-e', ${JSON.stringify(ask(3))}], { stdio: 'inherit' })`;
  assert.equal(run(t, process.execPath, '-e', inner).out, 'Array buffer allocation failed\n');
});

test('limitado: sai com o código do comando, e com 128 mais o sinal se ele foi morto', (t) => {
  assert.equal(run(t, 'bash', '-c', 'exit 7').code, 7);
  assert.equal(run(t, 'bash', '-c', 'kill -9 $$').code, 137);
  const none = run(t);
  assert.equal(none.code, 2);
  assert.match(none.err, /^diga o comando: npm run limitado -- /);
});
