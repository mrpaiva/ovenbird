import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import type { Timed } from './tempos/reporter.ts';
import { merge, readLog, type Run } from './tempos/tempos.ts';
import { World } from './world.ts';

const TEMPOS = path.join(import.meta.dirname, 'tempos');
const OLD = '{ "guardado": "antes" }\n';
const took = (name: string, ms: number | null, file = 'a.test.ts'): Timed => ({ file, name, ms });

/** O registro de uma rodada, como o `gh run view --log` o mostra: job, passo e hora antes de cada linha. */
function log(tests: readonly Timed[], total: number | null = tests.length): string {
  const lines = tests.map((item, index) => `parte ${(index % 4) + 1}\tRodar os testes desta parte\t2026-12-30T14:59:51.1282166Z tempo ${JSON.stringify(item)}`);
  // Outro job também pode ter linhas parecidas.
  const others = ['tempo {"file":"x","name":"y","ms":1}', 'total: 93 de 93 arquivos, 999 testes, 8 pulados'].map((text) => `sabotagens 1\tUNKNOWN STEP\t2026-12-30T14:59:51.1282166Z ${text}`);
  return [...lines, ...others, ...(total === null ? [] : [`test\tConferir\t2026-12-30T15:00:00.8437684Z total: 93 de 93 arquivos, ${total} testes, 8 pulados`]), ''].join('\n');
}

type Fake = { id: number; at?: string; conclusion?: string; workflow?: string; log?: string };
type Options = { reasons?: string; program?: 'none' | 'broken'; stuck?: boolean };

/** Roda o comando numa cópia, com um `gh` falso que só sabe as rodadas dadas, da mais recente para a mais antiga. */
function update(t: TestContext, fakes: readonly Fake[], args: string[] = [], { reasons = '{}', program, stuck = false }: Options = {}): { code: number | null; out: string; err: string; file: string; calls: string[][]; left: string[] } {
  const world = new World(t);
  const dir = world.path('tests', 'tempos');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['atualizar.ts', 'reporter.ts', 'tempos.ts']) fs.copyFileSync(path.join(TEMPOS, name), path.join(dir, name));
  const saved = path.join(dir, 'tempos.json');
  // Uma pasta no lugar do arquivo não deixa trocá-lo.
  if (stuck) fs.mkdirSync(saved);
  else fs.writeFileSync(saved, OLD);
  fs.writeFileSync(path.join(dir, 'motivos.json'), reasons);
  const runs = fakes.map(({ id, at = `2026-12-${String(id).padStart(2, '0')}T10:00:00Z`, conclusion = 'success', workflow = 'CI', log: text = '' }) => ({ databaseId: id, createdAt: at, conclusion, workflowName: workflow, text }));
  fs.writeFileSync(world.path('runs.json'), JSON.stringify(runs));
  fs.writeFileSync(world.path('calls'), '');
  fs.writeFileSync(world.path('bin', 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.HOME + '/calls', JSON.stringify(args) + '\\n');
if (${program === 'broken'}) { console.error('HTTP 401: Bad credentials'); process.exit(1); }
const runs = JSON.parse(fs.readFileSync(process.env.HOME + '/runs.json', 'utf8'));
const fields = ({ text, ...run }) => run;
const run = runs.find(({ databaseId }) => String(databaseId) === args[2]);
if (args[1] === 'list') console.log(JSON.stringify(runs.slice(0, Number(args[args.indexOf('--limit') + 1])).map(fields)));
else if (run === undefined) { console.error('could not find any workflow run with ID ' + args[2]); process.exit(1); }
else fs.writeSync(1, args.includes('--log') ? run.text : JSON.stringify(fields(run)));
`, { mode: 0o755 });
  if (program === 'none') world.onlyPrograms('node');
  const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(dir, 'atualizar.ts'), ...args], { cwd: world.path(), env: world.env, encoding: 'utf8' });
  return {
    code: status, out: stdout, err: stderr, file: stuck ? '' : fs.readFileSync(saved, 'utf8'),
    calls: fs.readFileSync(world.path('calls'), 'utf8').split('\n').slice(0, -1).map((line) => JSON.parse(line)),
    left: fs.readdirSync(dir).sort(),
  };
}
/** Uma recusa: saída 1, o motivo, nada no stdout e o arquivo byte a byte como estava. */
function refused(result: ReturnType<typeof update>, reason: string): void {
  assert.deepEqual([result.code, result.out, result.err.trimEnd().split('\n').at(-1), result.file], [1, '', reason, OLD]);
  assert.deepEqual(result.left, ['atualizar.ts', 'motivos.json', 'reporter.ts', 'tempos.json', 'tempos.ts']);
}
const good = (id: number, ms = 100): Fake => ({ id, log: log([took('um', ms)]) });
const run = (id: number, tests: Timed[], at = `2026-12-${String(id).padStart(2, '0')}T10:00:00Z`): Run => ({ id, at, tests });

test('teste rápido, critério 9: sem números, lê as 5 últimas rodadas da main que terminaram com sucesso', (t) => {
  const { code, calls, file } = update(t, [7, 6, 5, 4, 3, 2].map((id) => good(id, id * 10)));
  assert.equal(code, 0);
  assert.deepEqual(calls[0]!.slice(0, 12), ['run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '--event', 'push', '--status', 'success', '--limit', '5']);
  assert.deepEqual(calls.slice(1), ['7', '6', '5', '4', '3'].map((id) => ['run', 'view', id, '--log']));
  assert.deepEqual(JSON.parse(file), { runs: [7, 6, 5, 4, 3], measured: '2026-12-07', tests: { 'a.test.ts': { um: 30 } } });
});

test('teste rápido, critério 9: com números, lê só essas rodadas', (t) => {
  const { code, calls, file } = update(t, [7, 6, 5, 4, 3, 2].map((id) => good(id, id * 10)), ['4', '7', '2']);
  assert.equal(code, 0);
  assert.deepEqual([...new Set(calls.map((args) => args[2]))].sort(), ['2', '4', '7']);
  assert.deepEqual(JSON.parse(file), { runs: [7, 4, 2], measured: '2026-12-07', tests: { 'a.test.ts': { um: 20 } } });
});

test('teste rápido, critério 9: o que não é número de rodada é recusado, sem chamar o gh', (t) => {
  for (const wrong of ['abc', '--limit', '0', '1.5']) {
    const result = update(t, [], ['1', '2', wrong]);
    refused(result, `não entendi "${wrong}": esperava o número de uma rodada do CI`);
    assert.deepEqual(result.calls, []);
  }
});

const UNFIT: [string, Fake, string][] = [
  ['que falhou', { id: 6, conclusion: 'failure' }, 'não terminou com sucesso: failure'],
  ['que ainda não terminou', { id: 6, conclusion: '' }, 'não terminou com sucesso: ainda não terminou'],
  ['de outro workflow', { id: 6, workflow: 'Noite' }, 'é do workflow Noite, e não do CI'],
  ['anterior às linhas tempo', { id: 6, log: log([], 1468) }, 'não tem nenhuma linha tempo'],
  ['com uma linha a menos', { id: 6, log: log([took('um', 1)], 2) }, 'tem 1 linhas tempo para 2 testes'],
  ['com uma linha a mais', { id: 6, log: log([took('um', 1), took('dois', 1)], 1) }, 'tem 2 linhas tempo para 1 testes'],
  ['sem a linha total', { id: 6, log: log([took('um', 1)], null) }, 'não tem a linha total: do job test'],
];
for (const [name, unfit, reason] of UNFIT) {
  test(`teste rápido, critério 10: uma rodada ${name} é pulada sem números, e recusada com números`, (t) => {
    const fakes = [good(7), unfit, good(5), good(4)];
    const skipped = update(t, fakes);
    assert.deepEqual([skipped.code, skipped.err], [0, `pulei a rodada 6: ${reason}\n`]);
    assert.deepEqual(JSON.parse(skipped.file).runs, [7, 5, 4]);
    refused(update(t, fakes, ['7', '6', '5', '4']), `a rodada 6 não serve: ${reason}`);
  });
}

test('teste rápido, critério 10: a linha de um teste dentro de outro entra na conta da rodada', () => {
  assert.equal((readLog(log([took('pai', 2), { ...took('filho', 1), inside: true }], 2)) as Timed[]).length, 2);
});

test('teste rápido, critério 10: uma linha tempo que não dá para entender derruba a rodada', () => {
  for (const wrong of ['{"file":"a"', '{"file":"a","name":"b"}', '{"file":"a","name":"b","ms":-1}', '{"file":"a","name":"b","ms":1.5}']) {
    assert.equal(readLog(`parte 1\tRodar\t2026-12-30T14:59:51Z tempo ${wrong}\ntest\tConferir\t2026-12-30T15:00:00Z total: 1 de 1 arquivos, 1 testes, 0 pulados`), `não entendi a linha: tempo ${wrong}`);
  }
});

test('teste rápido, critério 10: 3 rodadas bastam, 2 não, e a mesma duas vezes conta uma', (t) => {
  assert.equal(update(t, [good(7), good(6), good(5)]).code, 0);
  refused(update(t, [good(7), good(6)]), 'preciso de 3 rodadas com tempo, e só achei 2');
  refused(update(t, [good(7), good(6), good(5)], ['7', '6', '7']), 'preciso de 3 rodadas com tempo, e só achei 2');
  refused(update(t, []), 'preciso de 3 rodadas com tempo, e só achei 0');
});

test('teste rápido, critério 11: ficam os testes da rodada mais recente, cada um com o menor tempo entre todas', () => {
  const times = merge([
    run(1, [took('todas', 30), took('saiu', 5), took('pulado às vezes', 50), took('sempre pulado', null), took('agora pulado', 9)]),
    run(3, [took('todas', 20), took('novo', 80), took('pulado às vezes', 70), took('sempre pulado', null), took('agora pulado', null), { ...took('de dentro', 1), inside: true }, { ...took('novo', 2), inside: true }]),
    run(2, [took('todas', 10), took('saiu', 5), took('pulado às vezes', null), took('sempre pulado', null), took('todas', 1, 'b.test.ts')]),
  ]);
  assert.deepEqual(times, {
    runs: [3, 2, 1], measured: '2026-12-03',
    tests: { 'a.test.ts': { 'agora pulado': 9, novo: 80, 'pulado às vezes': 50, 'sempre pulado': null, todas: 10 } },
  });
});

test('teste rápido, critério 11: a mais recente é a da data, e não a de maior número nem a primeira', () => {
  assert.deepEqual(merge([run(9, [took('velho', 1)], '2026-12-01T10:00:00Z'), run(2, [took('novo', 1)], '2026-12-02T10:00:00Z')]).tests, { 'a.test.ts': { novo: 1 } });
});

test('teste rápido, critério 11: arquivos e nomes ficam em ordem alfabética', () => {
  const { tests } = merge([run(1, [took('b', 1, 'z.test.ts'), took('b', 1), took('a', 1, 'z.test.ts'), took('a', 1)])]);
  assert.equal(JSON.stringify(tests), '{"a.test.ts":{"a":1,"b":1},"z.test.ts":{"a":1,"b":1}}');
});

test('teste rápido, critério 12: grava o arquivo e diz quantos testes há em cada faixa', (t) => {
  const tests = [took('a', 300), took('b', 301), took('c', 5000), took('d', 5001), took('e', null)];
  const { code, out, err, file, left } = update(t, [7, 6, 5].map((id) => ({ id, log: log(tests) })));
  assert.deepEqual([code, out, err], [0, 'tempos de 5 testes, de 3 rodadas: 1 até 0,3 s, 1 acima de 5 s, 1 pulados\n', '']);
  assert.deepEqual(JSON.parse(file).tests, { 'a.test.ts': { a: 300, b: 301, c: 5000, d: 5001, e: null } });
  assert.deepEqual(left, ['atualizar.ts', 'motivos.json', 'reporter.ts', 'tempos.json', 'tempos.ts']);
});

test('teste rápido, critério 12: se não dá para trocar o arquivo, recusa e não deixa sobra', (t) => {
  const { code, out, err, left } = update(t, [good(7), good(6), good(5)], [], { stuck: true });
  assert.deepEqual([code, out], [1, '']);
  assert.match(err, /^não gravei tests\/tempos\/tempos\.json: /);
  assert.deepEqual(left, ['atualizar.ts', 'motivos.json', 'reporter.ts', 'tempos.json', 'tempos.ts']);
});

test('teste rápido, critério 12: sem o gh, ou com ele falhando, recusa e não mexe no arquivo', (t) => {
  refused(update(t, [good(7), good(6), good(5)], [], { program: 'none' }), 'falta o programa gh: instale-o e entre com gh auth login');
  refused(update(t, [good(7), good(6), good(5)], [], { program: 'broken' }), 'o gh falhou em "gh run list --workflow": HTTP 401: Bad credentials');
  refused(update(t, [good(7), good(6), good(5)], ['7', '6', '3']), 'o gh falhou em "gh run view 3": could not find any workflow run with ID 3');
});

test('teste rápido, critério 13: dois testes com o mesmo nome no arquivo são recusados; em arquivos diferentes, não', (t) => {
  const twice = log([took('um', 1), took('um', 2)]);
  refused(update(t, [{ id: 7, log: twice }, good(6), good(5)]), 'nome repetido em a.test.ts: um. Dê outro nome a um deles');
  const apart = log([took('um', 1), took('um', 2, 'b.test.ts')]);
  assert.equal(update(t, [{ id: 7, log: apart }, good(6), good(5)]).code, 0);
});

test('teste rápido, critério 14: motivo de teste que não existe e motivo vazio viram aviso, com os tempos gravados', (t) => {
  const reasons = '{ "a.test.ts": { "um": " ", "saiu": "esperava" }, "b.test.ts": { "constructor": "esperava" } }';
  const { code, err, file } = update(t, [good(7), good(6), good(5)], [], { reasons });
  assert.deepEqual([code, err.trimEnd().split('\n')], [0, ['motivo vazio: a.test.ts: um', 'motivo de teste que não existe: a.test.ts: saiu', 'motivo de teste que não existe: b.test.ts: constructor']]);
  assert.deepEqual(JSON.parse(file).tests, { 'a.test.ts': { um: 100 } });
});

test('teste rápido, critério 14: motivos que não dá para ler também viram aviso, com os tempos gravados', (t) => {
  const { code, err, file } = update(t, [good(7), good(6), good(5)], [], { reasons: '[]' });
  assert.deepEqual([code, err], [0, 'não li tests/tempos/motivos.json: esperava um objeto com os arquivos de teste\n']);
  assert.notEqual(file, OLD);
});
