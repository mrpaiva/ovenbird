import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { World } from './world.ts';

/** Todo jeito de ler a hora. Data também aparece, porque dela sai uma duração em outra linha. */
const CLOCK = /performance\.|perf_hooks|hrtime|uptime|console\.time|Date\.now|Date\.parse|new Date\(\)|getTime\(/;
/** Os dois arquivos que podem ter um relógio: o que mede e este. */
const ALLOWED = ['world.ts', 'deadlines.test.ts'];

/** Linhas que usam um relógio e não medem quanto a pessoa espera pelo Ovenbird. */
const EXCEPTIONS = [
  // Os dois horários são do mesmo condutor, já aberto: o que se mede é o prazo que ele aplica.
  'a5-limits.test.ts: const seconds = (Date.parse(paused!.at) - Date.parse(started!.at)) / 1000;',
  's5-cancel.test.ts: const [started, failed] = world.events(id).slice(-2).map((e) => Date.parse(e.at));',
  's5-cancel.test.ts: const elapsed = Date.parse(failed!.at) - Date.parse(started!.at);',
  // Função pura, chamada no próprio teste, sem abrir o programa.
  'd9-review.test.ts: const started = Date.now();',
  'd9-review.test.ts: assert.ok(Date.now() - started < 2000, \'um texto grande não pode parar o condutor\');',
  'p10-review.test.ts: const start = performance.now();',
  'p10-review.test.ts: assert.ok(performance.now() - start < 5000);',
  'p10-review.test.ts: const start = performance.now();',
  'p10-review.test.ts: assert.ok(performance.now() - start < 5000);',
  // Datas, e não duração.
  'board-feed.test.ts: const AT = new Date(Date.now() - 60_000).toISOString();',
  'dependency.test.ts: const now = Date.now();',
  'pending.test.ts: const NOW = Date.now();',
  'a3-claude.test.ts: const RESET = Math.ceil(Date.now() / 1000) + 3600;',
  'a7-tickets.test.ts: bench.credentials({ accessToken: \'acesso-velho\', refreshToken: \'renovar-velho\', expiresAt: Date.now() - 60_000 });',
  'd3-text.test.ts: const today = new Date().toLocaleDateString(\'pt-BR\');',
  'real-claude.ts: this.credentials({ accessToken: \'token-de-mentira\', refreshToken: \'renovar-de-mentira\', expiresAt: Date.now() + 86_400_000 });',
  'c1-times.test.ts: const START = Date.parse(\'2026-01-01T10:00:00Z\');',
  's4-person.test.ts: const old = new Date(Date.now() - 30 * 86400 * 1000).toISOString();',
  's5-cancel.test.ts: const ended = { v: 1, seq: world.events(id).length + 1, at: new Date().toISOString(), type: \'ended\', state: \'delivered\' };',
  's5-resume.test.ts: const tail = torn ?? JSON.stringify({ v: 1, seq: 5, at: new Date().toISOString(), type: \'step_finished\', step: \'b\', verdict: \'done\' });',
  't1-approval.test.ts: const old = new Date(Date.now() - 30 * 86400_000).toISOString();',
  'a5-limits.test.ts: const old = fs.readFileSync(file, \'utf8\').replace(/"at":"([^"]+)"/g, (_, at) => `"at":"${new Date(Date.parse(at) - 30 * 86_400_000).toISOString()}"`);',
  'd1-branch.test.ts: assert.ok(Math.abs(Number(/^author .* (\\d+) /m.exec(raw)![1]) * 1000 - Date.now()) < 60_000);',
  'called-at.test.ts: const at = new Date(Date.now() + ahead).toISOString();',
  // Traz para perto de hoje as datas de execuções gravadas há tempo.
  'saved.ts: this.#later = Date.now() - 2 * DAY - Math.max(...runs.map(last));',
  'saved.ts: return Date.parse(at);',
  'saved.ts: return text.replace(/\\b20\\d\\d-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z/g, (at) => new Date(Date.parse(at) + by).toISOString());',
  // Um relógio entregue ao programa do teste, e não o relógio do teste.
  's5-cancel.test.ts: fs.writeFileSync(world.path(\'clock.mjs\'), `const real = performance.now.bind(performance); performance.now = () => real() * 1000;`);',
  'boxed-warning.test.ts: fs.writeFileSync(world.path(\'clock.mjs\'), \'const real = performance.now.bind(performance); performance.now = () => real() * 1000;\');',
  'p8-review.test.ts: const timed = [looks("m.frete(-1) + \' às \' + process.hrtime.bigint()"), \'0\', { criterion: \'1\', text: \'total negativo é cobrado\', at: \'src/total.mjs:1\' }];',
  // Código do Ovenbird que uma sabotagem troca, como texto.
  'sabotage/list.ts: edits: [{ file: \'src/control/control.ts\', find: \'  if (askedAt < stoppedAt && stoppedAt <= Date.now()) throw changed(run);\\n\', put: \'\' }],',
  // Espera um processo parar de mudar, no teste do script de sabotagem.
  'sabotage.test.ts: if (pid !== stuck.pid) stuck = { pid, since: Date.now() };',
  'sabotage.test.ts: return pid !== \'\' && Date.now() - stuck.since > 1500;',
  // A hora de cada linha do registro da medida do revisor.
  'revisor/rodada.ts: const now = (): string => new Date().toISOString();',
  // Programas de uma entrega guardada, que este repositório não roda como teste.
  'revisor/entregas/2kyc8q/proof/case-1.mjs: setLastEvent(Date.now());',
  'revisor/entregas/2kyc8q/proof/case-1a.mjs: setLastEvent(Date.now());',
  'revisor/entregas/2kyc8q/proof/case-2.mjs: setLastEvent(Date.now() + 50);',
  'revisor/entregas/2kyc8q/proof/case-3.mjs: lastEventOf(id)(Date.now() + 3_600_000);',
  'revisor/entregas/2kyc8q/proof/common.mjs: const end = performance.now() + STATE_MS;',
  'revisor/entregas/2kyc8q/proof/common.mjs: if (performance.now() > end) throw new Error(`a execução ficou em ${now}, e não chegou a ${state} em ${STATE_MS / 1000} s`);',
  'revisor/entregas/dh5og6/proof/publicar.mjs: const start = Date.now() - 3_600_000;',
];

test('prazo: nenhum teste mede tempo fora de world.elapsed()', () => {
  const files = fs.readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(ts|mjs)$/.test(name) && !ALLOWED.includes(name));
  assert.ok(files.includes('s1-run.test.ts') && files.includes(path.join('sabotage', 'run.ts')), 'a busca precisa achar os testes, ou não prova nada');
  const found = files.flatMap((name) => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8').split('\n')
    .filter((line) => CLOCK.test(line)).map((line) => `${name}: ${line.trim()}`));
  assert.deepEqual(found.sort(), EXCEPTIONS.toSorted(), 'use world.elapsed() num mundo com uncached(); se não for prazo do Ovenbird, ponha a linha em EXCEPTIONS, com o motivo');
});

test('prazo: elapsed() recusa um mundo sem uncached(), mesmo sem compilação guardada na máquina', async (t) => {
  const world = new World(t);
  delete world.env.NODE_COMPILE_CACHE;
  let ran = false;
  await assert.rejects(world.elapsed(() => (ran = true)), /chame uncached\(\)/);
  assert.equal(ran, false);
  world.uncached().env.NODE_COMPILE_CACHE = world.path('compilacao');
  await assert.rejects(world.elapsed(() => (ran = true)), /chame uncached\(\)/, 'a variável posta de volta também conta');
  assert.equal(ran, false);
});

test('prazo: uncached() recusa um mundo em que o Ovenbird já foi aberto', (t) => {
  const world = new World(t);
  world.cli('status', 'nenhum');
  assert.throws(() => world.uncached(), /antes de abrir o Ovenbird/);
});

test('prazo: elapsed() espera a ação terminar e devolve milissegundos', async (t) => {
  const time = await new World(t).uncached().elapsed(() => new Promise((resolve) => setTimeout(resolve, 200)));
  assert.ok(time >= 190 && time < 2000, `${time} ms`);
});
