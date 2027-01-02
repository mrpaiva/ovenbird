import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { acquireLock } from '../src/system/lock.ts';
import { ABOVE, FINDS, past, processesOf, ROUND, RoundWorld } from './measures.ts';
import { roundWith } from './revisor/lista.ts';
import { fits, pendingOf, pilotProblem, slotsOf, spentOf } from './revisor/registro.ts';
import { append, readLines } from './revisor/rodada.ts';
import { theMeasure } from './revisor/run.ts';
import { Attempt } from './revisor/tentativa.ts';
import { CLI, until } from './world.ts';

const RUN = path.join(import.meta.dirname, 'revisor', 'run.ts');
const starts = (world: RoundWorld): string[] => world.tries.filter(({ type }) => type === 'start').map(({ item, time }) => `${item} ${time}`);

test('M9: sem teto, com teto acima de 30 ou com um texto no lugar dele, sai com 2 e diz o que falta', () => {
  for (const args of [[], ['--teto'], ['--teto', '31'], ['--teto', '30.01'], ['--teto', 'tudo'], ['--teto', '-1']]) {
    const { status, stderr } = spawnSync(process.execPath, [RUN, 'rodar', ...args], { encoding: 'utf8' });
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, /rodar --teto <valor>, até 30/);
  }
});

test('M9: sem a conferência inteira desta lista e deste código, nada roda', async (t) => {
  const world = new RoundWorld(t, ['acima', 'certa', 'certa-curta']);
  world.reviewer(FINDS(0.5));
  assert.deepEqual(await world.round(), { ended: false, said: ['falta conferir com esta lista e este código: acima-curta; rode npm run revisor'] });
  assert.match((await world.round(30, 'outra')).said[0]!, /acima, certa, acima-curta, certa-curta/);
  assert.deepEqual(world.tries, []);
});

test('M9: sem as duas respostas do dono do projeto, a rodada não começa; com elas, usa o que foi escolhido', () => {
  assert.throws(() => theMeasure(undefined, true), /respostas\.ts: qual é a segunda entrega da curta \(Q3 da spec\), em SECOND_SHORT$/);
  assert.throws(() => theMeasure('pctt0b', undefined), /respostas\.ts: se uma mudança certa sem revisão conta contra a nota boa \(critério 21\), em UNREVIEWED_COUNTS$/);
  assert.throws(() => theMeasure(undefined, undefined), /SECOND_SHORT; .*UNREVIEWED_COUNTS$/);
  for (const second of ['pctt0b', '0ujmon'] as const) assert.equal(theMeasure(second, true).round.correct.at(-1)!.id, `certa-${second}-curta`);
  for (const counts of [true, false]) assert.equal(theMeasure('pctt0b', counts).round.unreviewedCounts, counts);
});

test('M10, M11, M14, M15: diz o que falta antes de gastar, começa pelo piloto e só chama o revisor de verdade', async (t) => {
  const world = new RoundWorld(t);
  world.reviewer(FINDS(0.5));
  const { ended, said } = await world.round();
  assert.equal(ended, true, said.join('\n'));
  assert.equal(said[0], 'faltam 6 revisões; gasto até aqui: US$ 0,00; teto: US$ 30; limite de cada uma: US$ 2');
  assert.deepEqual(starts(world), ['acima 1', 'certa 1', 'acima-curta 1', 'certa-curta 1', 'acima 2', 'acima-curta 2']);
  const ends = world.tries.filter(({ type }) => type === 'end');
  // O modelo é o de examples/entrega/claude.json, e o de verdade só respondeu como revisor.
  assert.deepEqual(ends.map(({ usd, models }) => [usd, models]), Array(6).fill([0.5, ['claude-opus-5-6']]));
  assert.deepEqual(ends.map(({ outcome }) => outcome.findings.map((one: any) => [one.confirmed, one.right])), [[[true, 3]], [], [[true, 3]], [], [[true, 3]], [[true, 3]]]);
  // M17: nada fica para trás.
  for (const { home } of world.tries.filter(({ type }) => type === 'start')) assert.deepEqual([fs.existsSync(home), processesOf(home)], [false, '']);
  // M16: a rodada terminou, e outra chamada não gasta.
  assert.deepEqual(await world.round(), { ended: true, said: [] });
  assert.equal(starts(world).length, 6);
});

test('M11: a lista de verdade faz 34 revisões, com o piloto na frente e a segunda vez no fim', () => {
  const slots = slotsOf(roundWith('pctt0b'));
  assert.equal(slots.length, 34);
  assert.deepEqual(slots.slice(0, 2).map(({ item, pilot }) => [item.path, 'edits' in item, pilot]), [['full', true, true], ['full', false, true]]);
  assert.deepEqual(slots.map(({ time }) => time), [...Array(20).fill(1), ...Array(14).fill(2)]);
  assert.equal(slots.filter(({ pilot }) => pilot).length, 2);
});

test('M12: a próxima só começa se cabe com folga', () => {
  assert.equal(fits(27.5, 30), true);
  assert.equal(fits(27.51, 30), false);
  assert.equal(fits(0.1 + 0.2 + 27.2, 30), true, 'a soma de centavos não pode errar no limite');
});

test('M12: para no teto e diz quantas ficaram, contando o gasto de outra lista', async (t) => {
  const world = new RoundWorld(t);
  world.reviewer(FINDS(0.5));
  world.record(...past(1, 'acima', 26.6, {}, 1, 'antiga'));
  const { ended, said } = await world.round();
  // 26,60 + 0,50 + 0,50 = 27,60, e com mais 2,50 passa de 30.
  assert.equal(ended, false);
  assert.equal(said.at(-1), 'parou no teto: US$ 27,60 de US$ 30, 4 revisões não feitas');
  assert.deepEqual(starts(world), ['acima 1', 'acima 1', 'certa 1'], 'a tentativa de outra lista não vale para esta');
});

test('M13, M16: quem não disse quanto gastou, ou não terminou, conta US$ 2,50', () => {
  assert.equal(spentOf([...past(1, 'a', 0.4), ...past(2, 'b', undefined), past(3, 'c', 1)[0]!] as never), 5.4);
});

test('M14: o piloto sem veredito, sem gasto ou com outro modelo para a rodada', () => {
  const problem = (...lines: object[]): string | undefined => pilotProblem(ROUND, lines as never, 'x', 'claude-opus-5-6');
  assert.equal(problem(...past(1, 'acima', 0.5), ...past(2, 'certa', 0.5)), undefined);
  assert.equal(problem(...past(1, 'acima', undefined)), 'acima: a revisão não disse quanto gastou');
  assert.equal(problem(...past(1, 'acima', 0.5, { models: ['outro'] })), 'acima: o modelo pedido foi claude-opus-5-6, e veio outro');
  const stopped = { outcome: { kind: 'stopped', reason: 'time_limit' } };
  assert.equal(problem(...past(1, 'acima', 0.5, stopped)), undefined, 'ainda pode ser refeita');
  assert.equal(problem(...past(1, 'acima', 0.5, stopped), ...past(2, 'acima', 0.5, stopped)), 'acima: time_limit');
  assert.equal(problem(...past(1, 'acima', 0.5), ...past(2, 'certa', 0.5), ...past(3, 'acima-curta', undefined)), undefined, 'só vale para o piloto');
});

test('M14: um piloto que para não deixa a rodada seguir', async (t) => {
  const world = new RoundWorld(t);
  world.reviewer(`spend(0.3); answer('talvez');`);
  const { ended, said } = await world.round();
  assert.equal(ended, false);
  assert.match(said.at(-1)!, /^o piloto não fechou: acima: /);
  assert.equal(starts(world).length, 1);
});

test('M16: o limite do plano e os créditos pagos param na hora, e a tentativa é refeita só quando chamam de novo', async (t) => {
  for (const [info, reason] of [
    [{ status: 'rejected', resetsAt: 4_000_000_000, rateLimitType: 'five_hour' }, /^a rodada parou: usage_limit; o limite volta em 2096-/],
    [{ status: 'rejected', isUsingOverage: true }, /^a rodada parou: paid_credits/],
  ] as const) {
    const world = new RoundWorld(t);
    world.record(...past(1, 'acima', 0.5), ...past(2, 'certa', 0.5));
    world.reviewer(`spend(0.2); limit(${JSON.stringify(info)}); await sleep(60000);`);
    const { ended, said } = await world.round();
    assert.equal(ended, false);
    assert.match(said.at(-1)!, reason);
    assert.deepEqual(starts(world).slice(2), ['acima-curta 1']);
    assert.equal(pendingOf(ROUND, readLines(world.records), 'x').length, 4, 'ela ainda falta');
  }
});

test('M16, M21: uma tentativa sem fim, ou que parou, é refeita uma vez só', () => {
  const open = (n: number): object => past(n, 'acima-curta', 1)[0]!;
  const pilot = [...past(1, 'acima', 0.5), ...past(2, 'certa', 0.5)];
  const pending = (...lines: object[]): string[] => pendingOf(ROUND, [...pilot, ...lines] as never, 'x').map(({ item, time }) => `${item.id} ${time}`);
  assert.equal(pending(open(3))[0], 'acima-curta 1');
  assert.equal(pending(open(3), open(4))[0], 'certa-curta 1');
  assert.equal(pending(open(3), ...past(4, 'acima-curta', 0.5, { outcome: { kind: 'stopped', reason: 'cost_limit' } }))[0], 'certa-curta 1');
  const limited = past(3, 'acima-curta', 0.5, { outcome: { kind: 'plan_limit', reason: 'usage_limit' } });
  assert.equal(pending(...limited, ...limited, open(5))[0], 'acima-curta 1', 'o limite do plano não conta como vez');
});

test('M16: com uma rodada aberta, a segunda sai sem gastar', async (t) => {
  const world = new RoundWorld(t);
  world.reviewer(FINDS(0.5));
  const lock = acquireLock(world.path('registro/trava'))!;
  assert.deepEqual(await world.round(), { ended: false, said: ['já há uma rodada aberta'] });
  fs.closeSync(lock);
  assert.deepEqual(world.tries, []);
});

test('M16, M17: uma queda no meio da revisão conta a reserva, e a próxima chamada encerra o que ficou', async (t) => {
  const world = new RoundWorld(t);
  world.record(...past(1, 'acima', 0.5), ...past(2, 'certa', 0.5));
  world.reviewer('await sleep(60000);');
  // O processo da rodada morre com o revisor trabalhando.
  const program = `import { runRound } from ${JSON.stringify(path.join(import.meta.dirname, 'revisor/rodada.ts'))};\nawait runRound({ ...${JSON.stringify(world.given())}, say() {} });\n`;
  world.write('rodada.mjs', program);
  const child = spawn(process.execPath, [world.path('rodada.mjs')], { stdio: 'ignore' });
  await until(() => starts(world).length === 3, 60);
  const { home } = world.tries.at(-1)!;
  const seen = (): boolean => fs.readdirSync(home, { recursive: true, encoding: 'utf8' }).some((file) => file.endsWith('seen/reviewer-001.json'));
  await until(seen, 60);
  child.kill('SIGKILL');
  await new Promise((resolve) => child.on('close', resolve));
  assert.notEqual(processesOf(home), '', 'o revisor precisa ter ficado vivo, ou o teste não prova nada');
  world.reviewer(FINDS(0.5));
  // Só o bastante para ver o gasto e a limpeza: 1,00 + 2,50 + 2,50 passa de 5.
  const { said } = await world.round(5);
  assert.deepEqual(said, ['faltam 4 revisões; gasto até aqui: US$ 3,50; teto: US$ 5; limite de cada uma: US$ 2', 'parou no teto: US$ 3,50 de US$ 5, 4 revisões não feitas']);
  assert.deepEqual([fs.existsSync(home), processesOf(home)], [false, '']);
});

test('uma linha cortada no registro é ignorada, e a seguinte não se junta a ela', (t) => {
  const world = new RoundWorld(t);
  world.record(...past(1, 'acima', 0.5));
  fs.appendFileSync(world.path('registro/tentativas.jsonl'), '{"type":"sta');
  assert.equal(readLines(world.records).length, 2);
  append(world.records, past(2, 'certa', 0.5)[0] as never);
  assert.deepEqual(readLines(world.records).map(({ n }) => n), [1, 1, 2]);
});

test('M7: a pausa e a troca do programa não mudam uma letra do texto do revisor', async (t) => {
  const world = new RoundWorld(t);
  world.reviewer(FINDS(0.1));
  const attempt = new Attempt(world.place, ABOVE);
  t.after(() => attempt.close());
  await attempt.toReview(world.path('login'));
  await attempt.review(world.path('claude'));
  const prompt = (run: string): string => JSON.parse(fs.readFileSync(path.join(run, 'sessions/seen/reviewer-001.json'), 'utf8')).prompt;
  const measured = prompt(attempt.run.dir);

  // A mesma entrega de uma vez só: quem implementa gasta pouco, e o revisor já é o do mesmo programa.
  const first = attempt.run.dir;
  const program = attempt.path('bin/claude');
  fs.rmSync(program);
  const straight = attempt.fakeProgram().replace('spend(2); answer', 'spend(0.1); answer').replace('const SCRIPT = {', `const SCRIPT = {"reviewer":[${JSON.stringify(FINDS(0.1))}],`);
  fs.writeFileSync(program, straight, { mode: 0o755 });
  const cli = (...args: string[]): string => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], { cwd: attempt.home, env: { ...process.env, HOME: attempt.home, PATH: `${attempt.path('bin')}:${process.env.PATH}` }, encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  const id = cli('run', 'project.json', 'ticket.md');
  const state = (): string => JSON.parse(cli('status', id, '--json')).state;
  await until(() => state() !== 'running', 60);
  cli('answer', id, 'approved_short');
  await until(() => state() !== 'running', 60);
  const run = path.join(path.dirname(first), id);
  assert.doesNotMatch(fs.readFileSync(path.join(run, 'events.jsonl'), 'utf8'), /"type":"paused"/);
  assert.equal(prompt(run), measured);
  assert.match(measured, /=== 100/, 'o texto precisa trazer a mudança');
});
