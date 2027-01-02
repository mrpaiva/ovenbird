import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { oneLine } from '../src/system/errors.ts';
import { duration, measureTimes, timeLines, type Until } from '../src/run/times.ts';
import { proofSteps, ProofWorld } from './proofs.ts';
import { flow, kill, person, script, until, World } from './world.ts';

const START = Date.parse('2026-01-01T10:00:00Z');
const at = (seconds: number): string => new Date(START + seconds * 1000).toISOString();
/** Eventos com a hora de cada um, em segundos desde o começo. */
const story = (...items: [number, EventBody][]): RunEvent[] => items.map(([seconds, body], i) => ({ v: 1, seq: i + 1, at: at(seconds), ...body }));
const created: EventBody = { type: 'run_created', project: 'p', flow: 'f' };
const started = (step: string, visit = 1, interrupted = false): EventBody => ({ type: 'step_started', step, visit, interrupted });
const finishedAs = (step: string, verdict: string): EventBody => ({ type: 'step_finished', step, verdict });
const asked: EventBody = { type: 'asked', step: 'approve', question: 'q', options: [] };
const answered: EventBody = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const PROOF = flow('approve', proofSteps()) as Flow;
const lines = (events: RunEvent[], end?: Until): string[] => timeLines(measureTimes(PROOF, events, end), oneLine);

const STORY = story(
  [0, created], [0, asked], [2460, answered],
  [2490, { type: 'baseline', checks: [], evidence: 'e' }],
  [2490, started('plan')], [2590, finishedAs('plan', 'planned')],
  [2590, started('implement')], [2740, finishedAs('implement', 'blocked')],
  [2740, started('plan', 2)], [2830, finishedAs('plan', 'planned')],
  [2830, { type: 'ended', state: 'delivered' }],
);

test('C1: uma linha por passo, na ordem em que começaram, com as visitas somadas, os testes do projeto e o total', () => {
  assert.deepEqual(lines(STORY), [
    'tempo por etapa:',
    '  testes do projeto, antes de começar: 30 s',
    '  plan (2 vezes): 3 min 10 s',
    '  implement: 2 min 30 s',
    '  total: 6 min 10 s, fora 41 min esperando você',
  ]);
});

test('C1: o passo em andamento diz até agora, e os testes do projeto também', () => {
  assert.deepEqual(lines(STORY.slice(0, 7), { at: START + 2600_000, state: 'running' }).slice(2, 5), [
    '  plan: 1 min 40 s', '  implement: 10 s até agora', '  total: 2 min 20 s, fora 41 min esperando você',
  ]);
  assert.deepEqual(lines(STORY.slice(0, 3), { at: START + 2465_000, state: 'running' }), [
    'tempo por etapa:', '  testes do projeto, antes de começar: 5 s até agora', '  total: 5 s, fora 41 min esperando você',
  ]);
});

test('C1: antes da primeira etapa não há o que mostrar, e uma avaliação depois do fim não conta', () => {
  assert.deepEqual(lines(STORY.slice(0, 2), { at: START + 99_000, state: 'waiting' }), []);
  const reviewed = { v: 1, seq: 12, at: at(90_000), type: 'reviewed', result: 'accepted', text: '' } as RunEvent;
  assert.deepEqual(measureTimes(PROOF, [...STORY, reviewed]), measureTimes(PROOF, STORY));
});

test('C2: uma pausa e uma falha são espera até a pessoa agir, também se ela ainda não agiu', () => {
  for (const stop of [{ type: 'paused', step: 'plan', reason: 'cost_limit', detail: '' }, { type: 'failed', step: 'plan', reason: 'timeout', detail: '' }] as EventBody[]) {
    const events = story([0, created], [0, started('plan')], [60, stop], [660, { type: 'resumed', step: 'plan', reason: 'x' }], [660, started('plan', 1, true)], [690, finishedAs('plan', 'planned')]);
    const { stages, waiting } = measureTimes(PROOF, events, { at: START + 690_000, state: 'waiting' });
    assert.deepEqual([stages, waiting], [[{ name: 'plan', kind: 'step', visits: 1, seconds: 90 }], 600]);
    assert.equal(measureTimes(PROOF, events.slice(0, 3), { at: START + 360_000, state: 'waiting' }).waiting, 300);
  }
});

test('C2: o que passou depois de uma queda é espera, e o passo diz ao menos', () => {
  const died = story(
    [0, created], [0, started('implement')], [36_000, { type: 'resumed', step: 'implement', reason: 'interrupted', died_at: at(120) }],
    [36_000, started('implement', 1, true)], [36_060, finishedAs('implement', 'done')], [36_060, { type: 'ended', state: 'delivered' }],
  );
  assert.deepEqual(lines(died), ['tempo por etapa:', '  implement: ao menos 3 min', '  total: ao menos 3 min, fora 9 h 58 min esperando você']);
  assert.deepEqual(lines(died.slice(0, 2), { at: START + 120_000, state: 'died' }), ['tempo por etapa:', '  implement: ao menos 2 min', '  total: ao menos 2 min']);
  const cancelled = story([0, created], [0, started('implement')], [36_000, { type: 'ended', state: 'cancelled', died_at: at(120) }]);
  assert.deepEqual(lines(cancelled).slice(1), ['  implement: ao menos 2 min', '  total: ao menos 2 min, fora 9 h 58 min esperando você']);
});

test('C1, C2: os testes do projeto que não terminam continuam na linha deles', () => {
  const checking = [[0, created], [0, asked], [60, answered]] as [number, EventBody][];
  const CHECKS_8 = '  testes do projeto, antes de começar: 8 min';
  const broken = story(...checking, [540, { type: 'failed', step: 'write_proof', reason: 'checks_broken', detail: '' }]);
  assert.deepEqual(lines(broken).slice(1, 3), [CHECKS_8, '  total: 8 min, fora 1 min esperando você']);
  assert.deepEqual(lines(story(...checking, [540, { type: 'ended', state: 'cancelled' }])).slice(1, 3), [CHECKS_8, '  total: 8 min, fora 1 min esperando você']);
  const back: [number, EventBody][] = [...checking, [4140, { type: 'resumed', step: 'write_proof', reason: 'interrupted', died_at: at(540) }]];
  assert.deepEqual(lines(story(...back), { at: START + 4150_000, state: 'running' }).slice(1, 2), ['  testes do projeto, antes de começar: ao menos 8 min 10 s até agora']);
  const whole = story(...back, [4170, { type: 'baseline', checks: [], evidence: 'e' }], [4170, started('write_proof')], [4200, finishedAs('write_proof', 'proof_ready')]);
  assert.deepEqual(lines(whole).slice(1, 3), ['  testes do projeto, antes de começar: ao menos 8 min 30 s', '  write_proof: 30 s']);
});

test('C2: um relógio atrasado no meio não cria tempo negativo', () => {
  const events = story([100, created], [100, started('plan')], [40, finishedAs('plan', 'planned')], [50, { type: 'ended', state: 'delivered' }]);
  assert.deepEqual(measureTimes(PROOF, events), { stages: [{ name: 'plan', kind: 'step', visits: 1, seconds: 10 }], total: 10, waiting: 0 });
});

test('C1: como cada duração é escrita', () => {
  assert.deepEqual([0, 30, 59.6, 60, 190, 954, 3600, 3725].map(duration), ['0 s', '30 s', '1 min', '1 min', '3 min 10 s', '15 min 54 s', '1 h', '1 h 2 min']);
});

test('C3: --json traz o mesmo em times, em segundos, e o status diz o mesmo em linhas', async (t) => {
  const world = new World(t).write({
    flow: flow('work', { work: script('work', { ok: 'ask' }), ask: person({ again: 'work', ok: 'delivered' }) }),
    scripts: { work: `await sleep(1200); reply({ verdict: 'ok' });` },
  });
  const id = world.run();
  await world.settled(id);
  world.cli('answer', id, 'again');
  await world.settled(id);
  world.cli('answer', id, 'ok');
  const { times } = await world.settled(id);
  assert.deepEqual(times.stages.map(({ name, kind, visits }: Record<string, unknown>) => [name, kind, visits]), [['work', 'step', 2]]);
  assert.ok(times.stages[0].seconds >= 2 && times.stages[0].seconds < 30, JSON.stringify(times));
  assert.equal(times.total, times.stages[0].seconds);
  assert.match(world.cli('status', id).out, new RegExp(`^tempo por etapa:\\n  work \\(2 vezes\\): ${times.total} s\\n  total: ${times.total} s`, 'm'));
});

test('C2: um condutor morto deixa o tempo parado, e resume e cancel guardam quando ele parou', async (t) => {
  for (const command of ['resume', 'cancel']) {
    const world = new World(t).write({ flow: flow('work', { work: script('work', { ok: 'delivered' }) }), scripts: { work: `if (!input.interrupted) await sleep(60000); reply({ verdict: 'ok' });` } });
    const id = world.run();
    await until(() => world.seen('work').length === 1);
    // Primeiro quem conduz: vivo, ele gravaria a morte do script como falha do passo.
    for (const pid of [...world.processes('watch.sh'), world.conductor()]) kill(pid);
    for (const pid of world.processes()) kill(pid);
    await until(() => world.processes().length === 0);
    // A queda foi há uma hora.
    const old = new Date(START);
    const events = world.runPath(id, 'events.jsonl');
    fs.writeFileSync(events, fs.readFileSync(events, 'utf8').replace(/"at":"[^"]+"/g, `"at":"${at(-30)}"`));
    fs.utimesSync(events, old, old);
    for (const name of fs.readdirSync(world.runPath(id, 'logs'))) fs.utimesSync(world.runPath(id, 'logs', name), old, old);
    const { reason, times } = world.status(id);
    assert.deepEqual([reason, times.stages[0].seconds, times.stages[0].at_least], ['interrupted', 30, true]);
    assert.equal(world.cli(command, id).code, 0);
    const done = await world.settled(id);
    assert.equal((world.events(id).find((event) => 'died_at' in event) as { died_at: string }).died_at, at(0));
    assert.ok(done.times.stages[0].seconds < 60, JSON.stringify(done.times));
  }
});

test('C1: numa execução que prova, os testes do projeto têm linha própria', async (t) => {
  const { status } = await new ProofWorld(t).through();
  assert.equal(status.state, 'delivered', status.detail);
  assert.deepEqual(status.times.stages.map(({ name }: { name: string }) => name), ['(checks)', 'write_proof', 'prove_old', 'plan', 'implement', 'prove', 'review']);
});
