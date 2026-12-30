import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { type FileRun, problems } from './shards/check.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const CHECK = path.join(import.meta.dirname, 'shards', 'check.ts');
const FILES = fs.readdirSync(import.meta.dirname).filter((name) => name.endsWith('.test.ts'));
const ran = (file: string, tests = 1): FileRun => ({ file, tests, skipped: 0, seconds: 7 });

test('partes do CI: nada a dizer quando cada arquivo rodou uma vez, em qualquer ordem', () => {
  assert.deepEqual(problems(['a', 'b'], [ran('b'), ran('a')]), []);
});

test('partes do CI: diz o arquivo que faltou, o que se repetiu, o que não existe e o que não tinha teste', () => {
  assert.deepEqual(problems(['a', 'b', 'c'], [ran('b'), ran('b'), ran('c', 0), ran('d')]), [
    'não rodou em nenhuma parte: a',
    'rodou em 2 partes: b',
    'rodou, mas não está em tests/: d',
    'rodou sem nenhum teste: c',
  ]);
});

function check(result: string, parts: Record<string, string>, sabotages = 'success', app = 'success'): { code: number | null; out: string; err: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CHECK], {
    env: { ...process.env, RESULTADO: result, SABOTAGENS: sabotages, JANELA: app, PARTES: JSON.stringify(parts) }, encoding: 'utf8',
  });
  return { code: status, out: stdout, err: stderr };
}

test('partes do CI: o job final roda mesmo se uma parte ou uma sabotagem falha, e recebe o resultado e as saídas de todas', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const [parts, last] = workflow.split(/^  test:$/m);
  for (const line of ['needs: [partes, sabotagens, janela]', 'if: always()', 'run: node tests/shards/check.ts', 'RESULTADO: ${{ needs.partes.result }}', 'SABOTAGENS: ${{ needs.sabotagens.result }}', 'JANELA: ${{ needs.janela.result }}', 'PARTES: ${{ toJSON(needs.partes.outputs) }}']) {
    assert.ok(last!.includes(line), `falta no job test: ${line}`);
  }
  // As partes da matriz são de 1 a N, e o N de cada comando é o tamanho dela: uma parte a menos não passa em silêncio.
  const [tests, sabotages] = parts!.split(/^  sabotagens:$/m);
  const numbers = (job: string): string[] => /parte: \[(.+)\]/.exec(job)![1]!.split(', ');
  for (const [job, option] of [[tests!, '--test-shard='], [sabotages!, '--parte=']] as const) {
    assert.deepEqual(numbers(job), numbers(job).map((_, index) => `${index + 1}`));
    assert.ok(job.includes(`${option}\${{ matrix.parte }}/\${{ strategy.job-total }}`), `falta ${option}`);
  }
  for (const n of numbers(tests!)) assert.ok(tests!.includes(`parte-${n}: \${{ steps.testes.outputs.parte-${n} }}`), `falta a saída da parte ${n}`);
});

test('partes do CI: o job final passa só com todas as partes boas e todos os arquivos de tests/', () => {
  const [first, ...rest] = FILES;
  const parts = { 'parte-1': JSON.stringify([ran(first!, 2)]), 'parte-2': JSON.stringify(rest.map((file) => ran(file))) };
  const good = check('success', parts);
  assert.equal(good.code, 0, good.err);
  assert.match(good.out, /^parte-1: 1 arquivos, 2 testes, 7 s somados$/m);
  assert.match(good.out, new RegExp(`total: ${FILES.length} de ${FILES.length} arquivos, ${FILES.length + 1} testes, 0 pulados`));

  for (const result of ['failure', 'cancelled', 'skipped']) {
    const bad = check(result, parts);
    assert.deepEqual([bad.code, bad.err], [1, `alguma parte não passou: ${result}\n`]);
  }
  for (const result of ['failure', 'cancelled', 'skipped']) {
    const bad = check('success', parts, result);
    assert.deepEqual([bad.code, bad.err], [1, `as sabotagens não passaram: ${result}\n`]);
  }
  for (const result of ['failure', 'cancelled', 'skipped']) {
    const bad = check('success', parts, 'success', result);
    assert.deepEqual([bad.code, bad.err], [1, `a janela não passou: ${result}\n`]);
  }
  // Uma parte que não deixou saída nenhuma, mesmo com o resultado bom.
  for (const missing of [{ ...parts, 'parte-1': '' }, { 'parte-2': parts['parte-2'] }]) {
    const bad = check('success', missing);
    assert.deepEqual([bad.code, bad.err], [1, `não rodou em nenhuma parte: ${first}\n`]);
  }
});

/** Roda uma parte de um projeto pequeno com o reporter do CI e devolve a linha que ele deixou. */
function shard(t: TestContext, part: string): { code: number | null; line: string } {
  const world = new World(t);
  const one = "import { test } from 'node:test';\ntest('passa', () => {});\n";
  const files = { a: one, b: `${one}test('pulado', { skip: true }, () => {});\n`, c: `${one}test('falha', () => { throw new Error('de propósito'); });\n` };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(world.path(`${name}.test.mjs`), text);
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const { status } = spawnSync(process.execPath, [
    '--test', `--test-shard=${part}/3`, `--test-reporter=${path.join(ROOT, 'tests/shards/reporter.ts')}`, '--test-reporter-destination=saida', '*.test.mjs',
  ], { cwd: world.path(), env: { ...env, PARTE: part } });
  // Os segundos variam com a máquina: aqui só importa que sejam um número.
  return { code: status, line: fs.readFileSync(world.path('saida'), 'utf8').replace(/"seconds":\d+/g, '"seconds":N') };
}

test('partes do CI: cada parte diz os arquivos que rodou, com quantos testes, mesmo quando um falha', (t) => {
  const expected = [
    { code: 0, line: 'parte-1=[{"file":"a.test.mjs","tests":1,"skipped":0,"seconds":N}]\n' },
    { code: 0, line: 'parte-2=[{"file":"b.test.mjs","tests":2,"skipped":1,"seconds":N}]\n' },
    { code: 1, line: 'parte-3=[{"file":"c.test.mjs","tests":2,"skipped":0,"seconds":N}]\n' },
  ];
  assert.deepEqual(['1', '2', '3'].map((part) => shard(t, part)), expected);
});
