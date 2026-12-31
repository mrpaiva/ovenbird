import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { runMutant } from './limitado/mutante.ts';
import { until, World } from './world.ts';

const RUN = path.join(import.meta.dirname, 'limitado', 'mutante.ts');
const alive = (pid: string): boolean => fs.existsSync(`/proc/${pid}`);
const node = (code: string): string[] => [process.execPath, '-e', code];

test('mutante: estouro de memória, falha e acerto saem separados', async () => {
  const memory = await runMutant(node('Buffer.alloc(2200 * 1024 ** 2, 1); console.log("coube")'));
  assert.deepEqual([memory.over, memory.out], ['memory', '']);
  assert.deepEqual(await runMutant(node('process.exit(1)')), { code: 1, out: '' });
  assert.deepEqual(await runMutant(node('console.error("erro: out of memory"); process.exit(3)')), { code: 3, out: '' }, 'só falar de memória não é estourar');
  assert.deepEqual(await runMutant(node('Buffer.alloc(300 * 1024 ** 2, 1); console.log("coube")')), { code: 0, out: 'coube\n' });
});

test('mutante: a memória que o próprio Node administra também conta', async () => {
  const { over } = await runMutant(node('const kept = []; for (;;) kept.push(new Array(100000).fill(1.5))'));
  assert.equal(over, 'memory');
});

test('mutante: quem passa do tempo sai como tempo, e não deixa processo', async () => {
  const [plain, deaf] = await Promise.all([
    runMutant(node('setTimeout(() => {}, 60000)'), { seconds: 1 }),
    runMutant(['bash', '-c', 'trap "" TERM; echo $$; setsid sleep 60 & echo $!; while :; do sleep 0.1; done'], { seconds: 1 }),
  ]);
  assert.equal(plain.over, 'time');
  assert.equal(deaf.over, 'time', 'quem ignora o pedido para parar também sai pelo tempo');
  assert.match(deaf.out, /^\d+\n\d+\n$/, 'os dois processos disseram quem são');
  await until(() => deaf.out.trim().split('\n').every((pid) => !alive(pid)));
});

test('mutante: quem segura a saída aberta não fura o prazo', async () => {
  const holding = runMutant(['bash', '-c', 'env -i setsid sleep 8 & exit 0'], { seconds: 1 }).then(({ over }) => over);
  assert.equal(await Promise.race([holding, sleep(5000, 'preso', { ref: false })]), 'time');
});

test('mutante: o comando diz qual limite o encerrou, e sai com 137 ou com o código do comando', () => {
  const run = (...command: string[]) => spawnSync(process.execPath, [RUN, ...command], { encoding: 'utf8' });
  const over = run(...node('Buffer.alloc(2200 * 1024 ** 2, 1)'));
  assert.equal(over.status, 137, over.stderr);
  assert.match(over.stderr, /^ESTOUROU A MEMÓRIA: passou de 2G\. Isto não é uma falha de teste\.$/m);
  const failed = run('bash', '-c', 'exit 7');
  assert.equal(failed.status, 7);
  assert.doesNotMatch(failed.stderr, /Isto não é uma falha de teste/);
  assert.match(failed.stderr, /^limite de cada mutante: 2G de memória, .*, e 60 s$/m);
  assert.equal(run().status, 2);
});

test('mutante: encerrar só o comando não deixa o mutante rodando', async () => {
  const child = spawn(process.execPath, [RUN, 'bash', '-c', 'trap "" TERM INT; echo $$; while :; do sleep 0.1; done'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const pid = await new Promise<string>((resolve) => child.stdout.once('data', (text) => resolve(String(text).trim())));
  assert.match(pid, /^\d+$/);
  assert.ok(alive(pid));
  child.kill('SIGINT');
  await until(() => !alive(pid));
});

/** Um `systemd-run` falso que trata as variáveis do comando como a versão pedida, e não limita nada. */
function systemdRun(t: TestContext, version: number): string {
  const file = new World(t).path('systemd-run');
  fs.writeFileSync(file, `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (args[0] === '--help') {
  console.log('--scope' + (${version} >= 254 ? '\\n--expand-environment=BOOL' : ''));
  process.exit(0);
}
let expand = ${version} >= 258;
while (args[0].startsWith('-')) {
  const option = args.shift();
  if (option === '-p') args.shift();
  if (option.startsWith('--expand-environment=')) {
    if (${version} < 254) process.exit(1);
    expand = !option.endsWith('=no');
  }
}
const [program, ...rest] = expand ? args.map((arg) => arg.replaceAll('\${HOME}', process.env.HOME).replaceAll('$$', () => '$')) : args;
process.exit(spawnSync(program, rest, { stdio: 'inherit' }).status);
`, { mode: 0o755 });
  return path.dirname(file);
}

for (const version of [253, 254, 257, 258]) {
  test(`mutante: com o systemd ${version}, o comando chega como foi escrito`, (t) => {
    const env = { ...process.env, PATH: `${systemdRun(t, version)}:${process.env.PATH}` };
    const { status, stdout, stderr } = spawnSync(process.execPath, [RUN, 'printf', '%s', 'a $$ b ${HOME}'], { encoding: 'utf8', env });
    assert.match(stderr, /pelo systemd-run/, 'o teste não vale se cair no prlimit');
    assert.deepEqual([status, stdout], [0, 'a $$ b ${HOME}']);
  });
}
