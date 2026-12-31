import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Sabotage } from './sabotage/list.ts';
import { part, type Result, sabotageAll } from './sabotage/run.ts';
import { until } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const SOURCE = `import { spawnSync } from 'node:child_process';
export const limit: number = 3;
export const isOver = (value: number): boolean => value > limit;
export const wait = (seconds: number): void => void spawnSync('sleep', [String(seconds)]);
export const failsAt: number = 0;
`;
const TESTS = `import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import { failsAt, isOver, wait } from '../src/limit.ts';
test('acima do limite (3)', () => assert.equal(isOver(4), true));
test('no limite', () => assert.equal(isOver(3), false));
test('termina logo', () => wait(0));
test('já falhava', () => assert.fail('de propósito'));
test('começa com a pasta temporária vazia', () => {
  assert.deepEqual(fs.readdirSync(os.tmpdir()), []);
  fs.writeFileSync(os.tmpdir() + '/resto', '');
});
test('tem limite de memória', () => assert.equal(execFileSync('bash', ['-c', 'ulimit -d'], { encoding: 'utf8' }), '1572864\\n'));
test('pulado', { skip: true }, () => assert.equal(isOver(3), false));
test('falha na segunda vez', () => {
  fs.appendFileSync('vezes', 'x');
  assert.notEqual(fs.readFileSync('vezes', 'utf8').length, failsAt);
});
`;

/** Uma pasta temporária só deste teste, para achar tudo o que a sabotagem criou. */
function ownTemp(t: TestContext): string {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-'));
  const before = process.env.TMPDIR;
  process.env.TMPDIR = temp;
  t.after(() => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    fs.rmSync(temp, { recursive: true, force: true });
  });
  return temp;
}

/** Um projeto pequeno, com a configuração do TypeScript deste. */
function project(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ['package.json', 'tsconfig.json']) fs.copyFileSync(path.join(ROOT, file), path.join(root, file));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'));
  for (const [file, text] of [['src/limit.ts', SOURCE], ['tests/limit.test.ts', TESTS]] as const) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

function change(find: string, put: string, name: string, extra: Partial<Sabotage> = {}): Sabotage {
  return { id: 'x', breaks: 'x', edits: [{ file: 'src/limit.ts', find, put }], test: { file: 'tests/limit.test.ts', name }, ...extra };
}

async function sabotage(root: string, list: Sabotage[], seconds?: number): Promise<{ ok: boolean; results: Result[] }> {
  const results: Result[] = [];
  const ok = await sabotageAll(root, list, (sabotage, result) => (results[list.indexOf(sabotage)] = result), seconds);
  return { ok, results };
}

test('sabotagem: as partes, juntas, têm cada uma da lista uma vez só, e uma parte que não existe é recusada', () => {
  const list = [1, 2, 3, 4, 5];
  assert.deepEqual([part(list, '1/2'), part(list, '2/2'), part(list, '1/1')], [[1, 3, 5], [2, 4], list]);
  for (const text of ['0/2', '3/2', '1/0', '1', '', 'a/2', '1/2/3']) assert.throws(() => part(list, text), /^Error: parte inválida: /, text);
  assert.throws(() => part(list, '6/6'), /^Error: parte vazia: 6\/6, numa lista de 5$/);
  const script = path.join(ROOT, 'tests', 'sabotage', 'run.ts');
  for (const args of [['--parte=3/2'], ['--parte=1/2', 'ticket-7'], ['--part=1/2']]) assert.equal(spawnSync(process.execPath, [script, ...args]).status, 2, args.join(' '));
});

test('sabotagem: só conta como pega a que faz falhar um teste que passava', async (t) => {
  const { ok, results } = await sabotage(project(t), [
    change('value > limit', 'value >= limit', 'no limite'),
    change('value > limit', 'value >= limit', 'acima do limite (3)'),
    change('value > limit', 'value >= limit', 'já falhava'),
    change('value > limit', 'value >= limit', 'não existe'),
    change('value > limit', 'value >= limit', 'pulado'),
  ]);
  assert.deepEqual(results.map(({ kind }) => kind), ['caught', 'survived', 'invalid_test', 'invalid_test', 'invalid_test']);
  assert.equal(ok, false);
  assert.match(results[0]!.detail, /true !== false/);
});

test('sabotagem: a que não compila, ou cujo trecho sumiu ou se repete, não conta', async (t) => {
  const { ok, results } = await sabotage(project(t), [
    change('value > limit;', 'value >;', 'no limite'),
    change('limit: number = 3', "limit: number = 'três'", 'no limite'),
    change('export const isOver', 'const isOver', 'no limite'),
    change('value < limit', 'value > limit', 'no limite'),
    change('export const', 'const', 'no limite'),
    change('', '', 'no limite', { edits: [{ file: 'src/sumiu.ts', find: 'a', put: 'b' }] }),
  ]);
  assert.deepEqual(results.map(({ kind }) => kind), ['not_compiled', 'not_compiled', 'not_compiled', 'outdated', 'outdated', 'outdated']);
  assert.equal(ok, false);
});

test('sabotagem: quando o teste só pega às vezes, vale o número de tentativas da lista', async (t) => {
  const tries = (times: number): Sabotage => change('failsAt: number = 0', 'failsAt: number = 2', 'falha na segunda vez', { times });
  const { results } = await sabotage(project(t), [tries(1), tries(2)]);
  assert.deepEqual(results.map(({ kind }) => kind), ['survived', 'caught']);
});

test('sabotagem: projeto que já não compila, ou sem as dependências, é recusado antes de começar', async (t) => {
  const list = [change('value > limit', 'value >= limit', 'no limite')];
  const broken = project(t);
  fs.appendFileSync(path.join(broken, 'src/limit.ts'), 'const x: string = 1;\n');
  await assert.rejects(sabotage(broken, list), /o projeto já não compila sem sabotagem/);
  const bare = project(t);
  fs.unlinkSync(path.join(bare, 'node_modules'));
  await assert.rejects(sabotage(bare, list), /falta a pasta node_modules .*: rode npm ci/);
});

test('sabotagem: editar o projeto no meio não muda o que está sendo conferido', async (t) => {
  const root = project(t);
  const list = Array.from({ length: os.availableParallelism() + 1 }, () => change('value > limit', 'value >= limit', 'acima do limite (3)'));
  const kinds: string[] = [];
  await sabotageAll(root, list, (_, { kind }) => {
    kinds.push(kind);
    fs.writeFileSync(path.join(root, 'src/limit.ts'), SOURCE.replace('value > limit', 'false && value > limit'));
  });
  assert.deepEqual(kinds, list.map(() => 'survived'));
});

test('sabotagem: erro ao carregar o arquivo de teste não conta como falha', async (t) => {
  const broken = change('export const limit: number = 3;', "export const limit: number = JSON.parse('{');", 'no limite');
  const { results } = await sabotage(project(t), [broken]);
  assert.equal(results[0]!.kind, 'invalid_test');
  assert.match(results[0]!.detail, /o arquivo de teste falhou/);
});

test('sabotagem: um teste preso só conta quando a lista diz que é isso que se espera, e nada dele sobra vivo', async (t) => {
  const stuck = (hangs: boolean): Sabotage => change('String(seconds)', "'9873'", 'termina logo', { hangs });
  const root = project(t);
  const temp = ownTemp(t);
  const { results } = await sabotage(root, [stuck(true), stuck(false)], 5);
  const detail = 'o teste não terminou em 5 s';
  assert.deepEqual(results, [{ kind: 'caught', detail }, { kind: 'invalid_test', detail }]);
  assert.deepEqual(inside(temp), []);
});

test('sabotagem: o projeto fica como estava, e as cópias somem', async (t) => {
  const root = project(t);
  const temp = ownTemp(t);
  await sabotage(root, [change('value > limit', 'value >= limit', 'no limite')]);
  assert.equal(fs.readFileSync(path.join(root, 'src/limit.ts'), 'utf8'), SOURCE);
  assert.deepEqual(fs.readdirSync(temp), []);
  assert.deepEqual(fs.readdirSync(root).sort(), ['node_modules', 'package.json', 'src', 'tests', 'tsconfig.json']);
});

test('sabotagem: cada teste roda com uma pasta temporária só dele', async (t) => {
  const list = [1, 2].map(() => change('value > limit', 'value >= limit', 'começa com a pasta temporária vazia'));
  const { results } = await sabotage(project(t), list);
  assert.deepEqual(results.map(({ kind }) => kind), ['survived', 'survived']);
});

test('sabotagem: cada teste roda com limite de memória', async (t) => {
  // Um computador de 6 GB: o limite é 1,5, menor que o de quem roda este teste já limitado.
  t.mock.method(os, 'totalmem', () => 6 * 1024 ** 3);
  const { results } = await sabotage(project(t), [change('value > limit', 'value >= limit', 'tem limite de memória')]);
  assert.equal(results[0]!.kind, 'survived', results[0]!.detail);
});

test('sabotagem: se uma quebra, as que faltam não rodam, e nada fica para trás', async (t) => {
  const list = Array.from({ length: os.availableParallelism() * 3 }, () => change('value > limit', 'value >= limit', 'no limite'));
  const root = project(t);
  const temp = ownTemp(t);
  let reports = 0;
  const report = (): void => {
    reports++;
    if (reports === 1) throw new Error('quebrou');
  };
  await assert.rejects(sabotageAll(root, list, report), /quebrou/);
  assert.ok(reports <= os.availableParallelism(), `${reports}`);
  assert.deepEqual([fs.readdirSync(temp), inside(temp)], [[], []]);
});

for (const signal of ['SIGINT', 'SIGHUP'] as const) {
  test(`sabotagem: interrompida com ${signal}, mesmo duas vezes, não deixa pasta nem processo`, async (t) => {
    const temp = ownTemp(t);
    const script = path.join(ROOT, 'tests', 'sabotage', 'run.ts');
    const child = spawn(process.execPath, [script, 'ticket-11a'], { env: process.env, stdio: 'ignore' });
    const exited = new Promise((resolve) => child.on('exit', resolve));
    // Espera o `status` ficar preso dentro da cópia sabotada: ele não sairia sozinho.
    let stuck = { pid: '', since: 0 };
    await until(() => {
      const pid = inside(temp).find(({ command }) => command.includes('/0/src/cli.ts\0status'))?.pid ?? '';
      if (pid !== stuck.pid) stuck = { pid, since: Date.now() };
      return pid !== '' && Date.now() - stuck.since > 1500;
    }, 40);
    child.kill(signal);
    setTimeout(() => child.kill(signal), 20);
    assert.equal(await exited, 1);
    await until(() => inside(temp).length === 0, 5);
    assert.deepEqual(fs.readdirSync(temp), []);
  });
}

/** Os processos vivos que receberam uma pasta temporária dentro de `temp`. */
function inside(temp: string): { pid: string; command: string }[] {
  return fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
    try {
      if (!fs.readFileSync(`/proc/${pid}/environ`, 'utf8').includes(`TMPDIR=${temp}/`)) return [];
      return [{ pid, command: fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8') }];
    } catch {
      return [];
    }
  });
}
