import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { checkWorker } from '../src/agent/programs.ts';
import { checkRuntime } from '../src/run/runtime.ts';
import { flag } from './agents.ts';
import { DRAFT, DraftWorld, LAST_CASE, TICKET_RUNTIME, WRONG } from './drafts.ts';

const J = JSON.stringify;

const withLimits = (limits?: unknown): object => {
  const { limits: _limits, ...ticket } = TICKET_RUNTIME.ticket!;
  return { ...TICKET_RUNTIME, ticket: limits === undefined ? ticket : { ...ticket, limits } };
};

const memo = (world: DraftWorld, name = '25.preparo.json'): string => fs.readFileSync(world.ticket(name), 'utf8');

/** O roteiro que faz duas chamadas de quem escreve e uma de quem lê, com o conserto que o leitor pede. */
const TWO_WRITES = {
  writer: ['spend(20); draft();', `draft({ cases: ${J([...DRAFT.cases, LAST_CASE])} }, { changed: ['novo caso'] });`],
  reader: [`doubt(${J(WRONG)});`],
};

test('issue 114, parte 4, critério 1: ticket aceita sem limits, só usd, só minutes ou os dois', () => {
  for (const limits of [undefined, { usd: 5 }, { minutes: 45 }, { usd: 5, minutes: 45 }]) {
    assert.deepEqual(checkRuntime(withLimits(limits), [], checkWorker), [], JSON.stringify(limits));
  }
  // O plan de hoje, com os dois limites, continua valendo sem mudar nada.
  assert.deepEqual(checkRuntime(TICKET_RUNTIME, [], checkWorker), []);
});

test('issue 114, parte 4, critério 2: ticket.limits que não serve diz o motivo, depois de ticket:', () => {
  const cases: [unknown, string][] = [
    [{}, 'ticket: limits: diga usd, minutes ou os dois; para não ter limite, apague o campo'],
    [{ usd: 0 }, 'ticket: limits: usd precisa ser um número maior que 0'],
    [{ usd: -1 }, 'ticket: limits: usd precisa ser um número maior que 0'],
    [{ usd: '5' }, 'ticket: limits: usd precisa ser um número maior que 0'],
    [{ usd: null }, 'ticket: limits: usd precisa ser um número maior que 0'],
    [{ minutes: 0 }, 'ticket: limits: minutes precisa ser um número maior que 0'],
    [{ minutes: '5' }, 'ticket: limits: minutes precisa ser um número maior que 0'],
    [{ minutes: null }, 'ticket: limits: minutes precisa ser um número maior que 0'],
    [{ usd: 5, horas: 1 }, 'ticket: limits: campo desconhecido: horas'],
    [null, 'ticket: limits precisa ser um objeto'],
    [3, 'ticket: limits precisa ser um objeto'],
  ];
  for (const [limits, expected] of cases) {
    assert.deepEqual(checkRuntime(withLimits(limits), [], checkWorker), [expected], JSON.stringify(limits));
  }
});

test('issue 114, parte 4, critério 2: ovenbird ticket recusa com 1 antes de gastar', (t) => {
  const world = new DraftWorld(t);
  const cases: [unknown, string][] = [
    [{}, 'ticket: limits: diga usd, minutes ou os dois; para não ter limite, apague o campo'],
    [{ usd: 0 }, 'ticket: limits: usd precisa ser um número maior que 0'],
    [{ minutes: '5' }, 'ticket: limits: minutes precisa ser um número maior que 0'],
    [null, 'ticket: limits precisa ser um objeto'],
  ];
  for (const [limits, message] of cases) {
    fs.writeFileSync(world.path('claude.json'), J(withLimits(limits)));
    const result = world.cli('ticket', 'loja', '25');
    assert.deepEqual([result.code, result.out, result.err], [1, '', `RuntimePlan: ${message}\n`], JSON.stringify(limits));
  }
  const { ticket: _ticket, ...withoutTicket } = TICKET_RUNTIME;
  fs.writeFileSync(world.path('claude.json'), J(withoutTicket));
  const result = world.cli('ticket', 'loja', '25');
  assert.deepEqual([result.code, result.out, result.err], [1, '', `falta o campo ticket em ${world.path('claude.json')}: quem escreve (writer) e quem lê (reader)\n`]);
  assert.deepEqual(world.asked('writer'), []);
  assert.deepEqual(world.tickets(), []);
});

test('issue 114, parte 4, critério 3: sem limite, `ovenbird ticket` diz nenhum e não passa orçamento ao Claude', (t) => {
  const world = new DraftWorld(t, TWO_WRITES, { runtime: withLimits() });
  const { code, out, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 0, err);
  assert.ok(out.startsWith('limite: nenhum\n'), out);
  const writers = world.asked('writer');
  const readers = world.asked('reader');
  assert.deepEqual([writers.length, readers.length], [2, 1]);
  for (const call of [...writers, ...readers]) assert.equal(flag(call, '--max-budget-usd'), undefined);
  const text = memo(world);
  const prepared = JSON.parse(text).prepared;
  assert.equal(prepared.usd, 20);
  assert.equal(typeof prepared.seconds, 'number');
  assert.equal(text.includes('Infinity'), false);
});

test('issue 114, parte 4, critério 3: só usd mostra o limite de gasto e passa o que resta', (t) => {
  const world = new DraftWorld(t, {}, { runtime: withLimits({ usd: 1.5 }) });
  const { code, out, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 0, err);
  assert.ok(out.startsWith('limite: US$ 1,50\n'), out);
  assert.deepEqual(
    [...world.asked('writer'), ...world.asked('reader')].map((call) => flag(call, '--max-budget-usd')),
    ['1.5', '1.2'],
  );
});

test('issue 114, parte 4, critério 3: só minutes mostra o limite de tempo e não passa orçamento ao Claude', (t) => {
  const world = new DraftWorld(t, TWO_WRITES, { runtime: withLimits({ minutes: 10 }) });
  const { code, out, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 0, err);
  assert.ok(out.startsWith('limite: 10 min\n'), out);
  const writers = world.asked('writer');
  const readers = world.asked('reader');
  assert.deepEqual([writers.length, readers.length], [2, 1]);
  for (const call of [...writers, ...readers]) assert.equal(flag(call, '--max-budget-usd'), undefined);
  const text = memo(world);
  const prepared = JSON.parse(text).prepared;
  assert.equal(prepared.usd, 20);
  assert.equal(typeof prepared.seconds, 'number');
  assert.equal(text.includes('Infinity'), false);
});

test('issue 114, parte 4, critério 3: o limite de gasto para a segunda leitura quando acabou', (t) => {
  const caseOf = (spent: number): DraftWorld => new DraftWorld(t, { writer: [`spend(${spent}); draft();`] }, { runtime: withLimits({ usd: 1.5 }) });
  const withLeft = caseOf(1.4);
  const first = withLeft.cli('ticket', 'loja', '25');
  assert.equal(first.code, 0, first.err);
  assert.equal(flag(withLeft.asked('reader')[0]!, '--max-budget-usd'), '0.1');

  const spent = caseOf(1.5);
  const second = spent.cli('ticket', 'loja', '25');
  assert.equal(second.code, 0, second.err);
  assert.equal(spent.asked('reader').length, 0);
  assert.ok(second.out.split('\n').includes('aviso: a segunda leitura não terminou: o gasto chegou ao teto'), second.out);
});

test('issue 114, parte 4, critério 3: o limite de tempo para quem está escrevendo', (t) => {
  const world = new DraftWorld(t, { writer: ['await sleep(60000);'] }, { runtime: withLimits({ minutes: 0.02 }) });
  const { code, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 1);
  assert.match(err, /o tempo dos agentes chegou ao limite/);
  assert.deepEqual(world.tickets(), ['25.preparo.json']);
  assert.equal(flag(world.asked('writer')[0]!, '--max-budget-usd'), undefined);
});

test('issue 114, parte 4, critério 3: com o tempo já acabado, nenhum modelo é chamado', (t) => {
  const world = new DraftWorld(t, {}, { runtime: withLimits({ minutes: 1e-7 }) });
  const { code, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 1);
  assert.match(err, /o tempo chegou ao teto/);
  assert.deepEqual(world.asked('writer'), []);
});
