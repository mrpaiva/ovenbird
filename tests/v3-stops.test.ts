import assert from 'node:assert/strict';
import test from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody } from '../src/run/journal.ts';
import type { Facts } from '../src/evaluation/stats.ts';
import { agentSteps, AgentWorld, spentOut, stopped } from './agents.ts';
import { delivery, measure, run, single } from './reviews.ts';
import { flow, person, script, World } from './world.ts';

const asks = flow('build', { build: script('build', { done: 'delivered', doubt: 'ask' }), ask: person({ go: 'build', stop: 'cancelled' }) }) as Flow;
const agents = flow('approve', agentSteps()) as Flow;

const started = (step: string): EventBody => ({ type: 'step_started', step, visit: 1, interrupted: false });
const finished = (step: string, verdict: string, extra: object = {}): EventBody => ({ type: 'step_finished', step, verdict, ...extra });
const asked = (step: string): EventBody => ({ type: 'asked', step, question: '?', options: [] });
const answered = (step: string, verdict: string): EventBody => ({ type: 'answered', step, verdict, text: '' });
const ended: EventBody = { type: 'ended', state: 'delivered' };

/** Parou uma vez para perguntar, no passo `build`, e continua esperando. */
const waiting = (id: string, start: number): Facts => run(id, asks, start, [started('build'), finished('build', 'doubt'), asked('ask')]);

test('V14: cinco entregues sem parar e cinco esperando dão 5 das últimas 10', () => {
  const facts = Array.from({ length: 5 }, (_, i) => [delivery(`d${i}`, 10 + i), waiting(`w${i}`, 10 + i)]).flat();
  assert.deepEqual(measure(...facts).stops, { last: { runs: 10, stopped: 5, reasons: { 'build: doubt': 5 } }, before: { runs: 0, stopped: 0 } });
});

test('V14: as últimas 10 e as 10 anteriores vão pela data de criação, e o resto fica de fora', () => {
  const facts = Array.from({ length: 23 }, (_, i) => (i < 3 || i === 5 || i >= 20 ? waiting(`r${i}`, 10 * i + 1) : delivery(`r${i}`, 10 * i + 4)));
  const { last, before } = measure(...facts.toReversed()).stops;
  assert.deepEqual([last.runs, last.stopped, before], [10, 3, { runs: 10, stopped: 1 }]);
});

test('V14: a que anda ou falhou sem ter parado não entra, e nem a cancelada na aprovação', () => {
  const running = run('a', asks, 1, [started('build')]);
  const failed = run('b', asks, 1, [started('build'), { type: 'failed', step: 'build', reason: 'step_broken', detail: '' }]);
  const refusedTicket = run('c', agents, 1, [{ type: 'ended', state: 'cancelled' }]);
  assert.deepEqual(measure(running, failed, refusedTicket).stops.last, { runs: 0, stopped: 0, reasons: {} });
  // A que já parou uma vez entra, mesmo que agora esteja andando ou tenha falhado.
  const again = run('d', asks, 1, [started('build'), finished('build', 'doubt'), asked('ask'), answered('ask', 'go'), started('build')]);
  assert.deepEqual(measure(running, again).stops.last, { runs: 1, stopped: 1, reasons: { 'build: doubt': 1 } });
});

test('V14: quem parou duas vezes conta uma no número e duas nos motivos, do mais comum para o menos', () => {
  const twice = run('a', asks, 1, [started('build'), finished('build', 'doubt'), asked('ask'), answered('ask', 'go'), started('build'), finished('build', 'doubt'), asked('ask')]);
  const paused = run('b', single, 1, [started('build'), { type: 'paused', step: 'build', reason: 'cost_limit', detail: '' }]);
  const { last } = measure(twice, paused).stops;
  assert.deepEqual([last.runs, last.stopped, Object.entries(last.reasons)], [2, 2, [['build: doubt', 2], ['cost_limit', 1]]]);
});

const approved: EventBody[] = [asked('approve'), answered('approve', 'approved'), started('plan')];
const reasons = (...bodies: EventBody[]): Record<string, number> => {
  const ticket = { version: 1, sha256: '', found: {}, source: '' };
  const { state, ...rest } = run('a', agents, 1, bodies.map((body) => (body.type === 'answered' && body.verdict === 'change_ticket' ? { ...body, ticket } : body)), 'loja', '/srv/loja', ticket);
  return measure({ ...rest, state }).stops.last.reasons;
};
/** O planejador planeja, o implementador faz, e a prova falha com um nome. */
const failing = (failure: string): EventBody[] => [
  finished('plan', 'planned', { data: { plan: {} } }), started('implement'), finished('implement', 'done'), started('prove'), finished('prove', 'failed', { failure }),
];

test('V15: tentativas esgotadas levam o nome do passo que tem o limite, e não o do último que rodou', () => {
  const three = ['um', 'dois', 'três'].flatMap((name) => [...failing(name), started('plan')]);
  assert.deepEqual(reasons(...approved, ...three, finished('plan', 'planned', { data: { plan: {} } }), asked('ask')), { 'implement: exhausted': 1 });
});

test('V15: a mesma falha repetida leva o nome da prova', () => {
  assert.deepEqual(reasons(...approved, ...failing('igual'), started('plan'), ...failing('igual'), asked('ask')), { 'prove: repeated': 1 });
});

test('V15: depois de um limite, uma dúvida do agente conta como dúvida', () => {
  const doubt = finished('plan', 'product_question', { data: { stop: { reason: 'missing', tried: ['x'] } } });
  const limit = [...approved, ...failing('igual'), started('plan'), ...failing('igual'), asked('ask')];
  assert.deepEqual(reasons(...limit, answered('ask', 'continue'), started('plan'), doubt, asked('ask')), { missing: 1, 'prove: repeated': 1 });
});

test('V15: a aprovação não conta, nem a de uma versão nova; a pergunta que levou a ela conta', () => {
  const doubt = finished('plan', 'product_question', { data: { stop: { reason: 'ticket_conflict', tried: ['x'] } } });
  assert.deepEqual(reasons(...approved, doubt, asked('ask'), answered('ask', 'change_ticket'), asked('approve'), answered('approve', 'approved'), ended), { ticket_conflict: 1 });
  assert.deepEqual(reasons(...approved, ended), {});
});

test('V15: script que manda um stop em data não passa por motivo de agente', () => {
  const facts = run('a', asks, 1, [started('build'), finished('build', 'doubt', { data: { stop: { reason: 'missing', tried: [] } } }), asked('ask')]);
  assert.deepEqual(measure(facts).stops.last.reasons, { 'build: doubt': 1 });
});

test('V15: pergunta que abre o fluxo aparece como começo do fluxo', async (t) => {
  const world = new World(t).write({
    flow: flow('ask', { ask: person({ go: 'build', stop: 'cancelled' }), build: script('build', { done: 'delivered' }) }), scripts: { build: `reply({ verdict: 'done' });` },
  });
  const id = world.run();
  await world.settled(id);
  const line = () => world.cli('stats').out.split('\n').filter((text) => /^(paradas|  )/.test(text));
  assert.deepEqual(line(), ['paradas para perguntar: nenhuma execução ainda']);
  world.cli('answer', id, 'go');
  await world.settled(id);
  assert.deepEqual(line(), ['paradas para perguntar: 1 da última execução', '  ask: começo do fluxo: 1']);
});

test('V15: o stats diz por extenso a dúvida de um agente, a pausa e o limite', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [stopped({ reason: 'missing', tried: ['li o ticket'] })] } });
  await world.settled(await world.approved());
  world.claude({ planner: ['plan();'], implementer: [spentOut] });
  await world.settled(await world.approved());
  world.claude({ planner: ['plan();'], implementer: [`answer('blocked', { summary: 'travei', stop: { tried: ['x'] } });`] });
  await world.settled(await world.approved());
  assert.deepEqual(world.cli('stats').out.trimEnd().split('\n').slice(1), [
    'sequência: 0 de 10', 'entregas: nenhuma', 'paradas para perguntar: 3 das últimas 3 execuções',
    '  limite de gasto: 1', '  implement: tentativas esgotadas: 1', '  falta um fato, acesso ou dependência que só outra pessoa tem: 1',
  ]);
});
