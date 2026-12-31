import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { until, World } from './world.ts';

const RUN = path.join(import.meta.dirname, 'limitado', 'run.ts');

/** O programa que roda o comando num computador de `gb` GB. */
function program(t: TestContext, gb: number): string[] {
  const file = new World(t).path('computador.mjs');
  fs.writeFileSync(file, `import os from 'node:os';\nos.totalmem = () => ${gb} * 1024 ** 3;\n`);
  return [process.execPath, '--import', file, RUN];
}

/** Roda o comando como se o computador tivesse 6 GB: o limite de cada processo é 1,5. */
function run(t: TestContext, ...command: string[]): { code: number | null; out: string; err: string } {
  const [node, ...args] = program(t, 6);
  const { status, stdout, stderr } = spawnSync(node!, [...args, ...command], { encoding: 'utf8' });
  return { code: status, out: stdout, err: stderr };
}

/** Pede a memória sem escrever nela: o limite conta o pedido, e o teste não ocupa nada. */
const ask = (gb: number): string => `try { new ArrayBuffer(${gb} * 1024 ** 3); console.log('coube'); } catch (error) { console.log(error.message); }`;

test('limitado: um processo que pede mais que um quarto da memória não a recebe, e o que pede menos, sim', (t) => {
  const over = run(t, process.execPath, '-e', ask(2));
  assert.deepEqual([over.code, over.out], [0, 'Array buffer allocation failed\n']);
  assert.match(over.err, /^limite: 1536 MB de memória por processo$/m);
  assert.equal(run(t, process.execPath, '-e', ask(0.5)).out, 'coube\n');
});

test('limitado: o processo que o comando abre tem o mesmo limite', (t) => {
  const inner = `require('node:child_process').spawnSync(process.execPath, ['-e', ${JSON.stringify(ask(2))}], { stdio: 'inherit' })`;
  assert.equal(run(t, process.execPath, '-e', inner).out, 'Array buffer allocation failed\n');
});

test('limitado: sai com o código do comando, e com 128 mais o sinal se ele foi morto', (t) => {
  assert.equal(run(t, 'bash', '-c', 'exit 7').code, 7);
  assert.equal(run(t, 'bash', '-c', 'kill -9 $$').code, 137);
  const none = run(t);
  assert.equal(none.code, 2);
  assert.match(none.err, /^diga o comando: npm run limitado -- /);
});

test('limitado: dentro de um limite menor, vale o menor', (t) => {
  const inner = run(t, ...program(t, 80), 'bash', '-c', 'ulimit -d');
  assert.deepEqual([inner.code, inner.out], [0, `${1536 * 1024}\n`], inner.err);
});

test('limitado: encerrar só ele encerra o comando', async (t) => {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    const [node, ...args] = program(t, 6);
    const child = spawn(node!, [...args, process.execPath, '-e', 'console.log(process.pid); setTimeout(() => {}, 60000)'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const pid = await new Promise<number>((resolve) => child.stdout.once('data', (text) => resolve(Number(text))));
    t.after(() => {
      if (fs.existsSync(`/proc/${pid}`)) process.kill(pid, 'SIGKILL');
    });
    child.kill(signal);
    await until(() => !fs.existsSync(`/proc/${pid}`));
  }
});
