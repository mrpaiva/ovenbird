import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { sha256 } from '../src/system/text.ts';
import { commit } from './tickets.ts';
import { until, World } from './world.ts';

/*
 * O `status <execução> --json` explica a parada, diz para onde cada resposta leva e quanto um `resume` libera.
 * As execuções são escritas à mão, como em conversations.test.ts. Os horários são fixos: nenhum teste lê o relógio.
 */

const ID = 'aaaaaa';
const TICKET = '# Outra\n';
const EXAMPLE_RUNTIME = path.join(import.meta.dirname, '..', 'examples', 'entrega', 'claude.json');

type Body = { type: string } & Record<string, unknown>;

const APPROVE = {
  kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' },
};
const IMPLEMENT = { kind: 'agent', role: 'implementer', next: { done: 'delivered', contradiction: 'ask', blocked: 'ask' } };
const ASK = { kind: 'person', question: 'Tento de novo?', next: { continue: 'implement', pensar: 'ask', cancel: 'cancelled' } };

/** O fluxo da execução. Cada passo que o teste muda entra no lugar do padrão. */
function flowOf(steps: Record<string, unknown> = {}): object {
  return { version: 1, flow: 'f', start: 'approve', steps: { approve: APPROVE, implement: IMPLEMENT, ask: ASK, ...steps } };
}

const ASKED_APPROVE: Body = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
const APPROVED: Body = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const STARTED: Body = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
const ASKED_ASK: Body = { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'pensar', 'cancel'] };
const PENSAR: Body = { type: 'answered', step: 'ask', verdict: 'pensar', text: '' };
const RUNNING: Body[] = [ASKED_APPROVE, APPROVED, STARTED];
const STOP = { stop: { reason: 'ticket_conflict', tried: ['um', 'dois\nlinhas'] } };
const HALTED: Body[] = [...RUNNING, finished('contradiction', STOP), ASKED_ASK];
const LIMIT_RUNTIME = JSON.stringify({ ...JSON.parse(fs.readFileSync(EXAMPLE_RUNTIME, 'utf8')), limits: { usd: 10, minutes: 45 } });

function finished(verdict: string, data: unknown = {}, failure?: string): Body {
  return { type: 'step_finished', step: 'implement', verdict, summary: 's', data, ...(failure === undefined ? {} : { failure }) };
}

function git(world: World, cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, env: world.env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

/** Um mundo com o repositório `loja`, a execução `aaaaaa` sem eventos e o fluxo dado. */
function setup(t: TestContext, flow: object = flowOf()): World {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  const repo = world.path('repo');
  git(world, repo, 'init', '-q', '-b', 'main');
  commit(world, { 'a.txt': 'x\n' });
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(flow, null, 2));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow.json' }, null, 2));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  return world;
}

/** Grava os eventos, com o `run_created` na frente. Pode ser chamada de novo no mesmo mundo. */
function writeEvents(world: World, body: Body[]): void {
  const dir = world.runPath(ID);
  const base = git(world, world.path('repo'), 'rev-parse', 'HEAD');
  const created: Body = {
    type: 'run_created', project: 'loja', flow: 'f', base, from: 'refs/heads/main',
    ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: path.join(dir, 'ticket.md') },
  };
  // Um segundo entre os eventos, num horário escrito.
  const lines = [created, ...body].map((event, index) => JSON.stringify({
    v: 1, seq: index + 1, at: `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`, ...event,
  }) + '\n');
  fs.writeFileSync(path.join(dir, 'events.jsonl'), lines.join(''));
}

function setRuntime(world: World, text: string | undefined): void {
  const file = world.runPath(ID, 'runtime.json');
  if (text === undefined) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, text);
}

/** O `status <execução>` como texto, que tem de sair com 0. */
function statusText(world: World): string {
  const result = world.cli('status', ID);
  assert.equal(result.code, 0, result.err);
  return result.out;
}

/** O `status <execução> --json`, que tem de sair com 0. */
function statusJson(world: World): Record<string, any> {
  const result = world.cli('status', ID, '--json');
  assert.equal(result.code, 0, result.err);
  return JSON.parse(result.out);
}

/** Os itens que o `pending --json` mostra, que tem de sair com 0. */
function pendingItems(world: World): Record<string, any>[] {
  const result = world.cli('pending', '--json');
  assert.equal(result.code, 0, result.err);
  return JSON.parse(result.out).items;
}

/** O texto de `status` a partir de `pergunta:`, inteiro. */
function questionText(world: World): string {
  const out = statusText(world);
  return out.slice(out.indexOf('pergunta: '));
}

/** Cada `stop` mexido: o status sai com 0, o --json não traz halt, e o texto não tem as duas linhas. */
function assertNoHalt(world: World, stops: unknown[]): void {
  for (const stop of stops) {
    writeEvents(world, [...RUNNING, finished('contradiction', { stop }), ASKED_ASK]);
    const name = JSON.stringify(stop);
    assert.equal(Object.hasOwn(statusJson(world), 'halt'), false, name);
    const text = statusText(world);
    assert.equal(text.includes('motivo:'), false, name);
    assert.equal(text.includes('já tentou:'), false, name);
  }
}

// Critério 1: o `--json` traz `halt` numa parada com dúvida, ou só com o que foi tentado, e não traz nada no resto.

test('issue 66, critério 1: a parada com dúvida traz halt com o motivo, o texto e o que foi tentado, inteiro', (t) => {
  const world = setup(t);
  writeEvents(world, HALTED);
  assert.deepEqual(statusJson(world).halt, { reason: 'ticket_conflict', text: 'o ticket se contradiz', tried: ['um', 'dois\nlinhas'] });
  const lines = statusText(world).split('\n');
  const from = lines.indexOf('passo anterior: implement (contradiction): s');
  const to = lines.indexOf('respostas possíveis: continue, pensar, cancel');
  assert.deepEqual(lines.slice(from, to + 1), [
    'passo anterior: implement (contradiction): s',
    'motivo: o ticket se contradiz',
    'já tentou: um; dois linhas',
    'respostas possíveis: continue, pensar, cancel',
  ]);
});

test('issue 66, critério 1: uma parada que só tem o que foi tentado traz só tried, e o texto só `já tentou:`', (t) => {
  const world = setup(t);
  writeEvents(world, [...RUNNING, finished('blocked', { stop: { tried: ['um'] } }), ASKED_ASK]);
  assert.deepEqual(statusJson(world).halt, { tried: ['um'] });
  const text = statusText(world);
  assert.ok(text.includes('já tentou: um\n'), text);
  assert.equal(text.includes('motivo:'), false);
});

test('issue 66, critério 1: sem as duas linhas no texto, o --json não traz halt', (t) => {
  const world = setup(t);
  const plain: [string, Body[]][] = [
    ['esperando a aprovação', [ASKED_APPROVE]],
    ['depois de pensar e de outra pergunta', [...RUNNING, finished('contradiction', STOP), ASKED_ASK, PENSAR, ASKED_ASK]],
    ['com a parada sem dados', [...RUNNING, finished('contradiction', {}), ASKED_ASK]],
    ['sem a pergunta do fim', [...RUNNING, finished('contradiction', STOP)]],
  ];
  for (const [name, body] of plain) {
    writeEvents(world, body);
    assert.equal(Object.hasOwn(statusJson(world), 'halt'), false, name);
    const text = statusText(world);
    assert.equal(text.includes('motivo:'), false, name);
    assert.equal(text.includes('já tentou:'), false, name);
  }
});

test('issue 66, critério 1: com o reason mexido, não há halt, e o status sai com 0, com texto sem as duas linhas', (t) => {
  const world = setup(t);
  assertNoHalt(world, [
    { reason: 'constructor', tried: ['um'] }, { reason: 'outro', tried: ['um'] }, { reason: null, tried: ['um'] }, { reason: 5, tried: ['um'] },
  ]);
});

test('issue 66, critério 1: com o stop nulo ou o tried mexido, não há halt, e o status sai com 0, com texto sem as duas linhas', (t) => {
  const world = setup(t);
  assertNoHalt(world, [null, { reason: 'ticket_conflict' }, { reason: 'ticket_conflict', tried: 'um' }, { reason: 'ticket_conflict', tried: ['um', 1] }]);
});

test('issue 66, critério 1: numa parada por limite do fluxo com registro mexido, o --json sai com 0 e sem halt', (t) => {
  const world = setup(t, flowOf({ implement: { ...IMPLEMENT, max_same_failure: 1, next: { ...IMPLEMENT.next, repeated: 'ask' } } }));
  writeEvents(world, [...RUNNING, finished('blocked', { stop: { reason: 'ticket_conflict' } }, 'x'), ASKED_ASK]);
  const row = statusJson(world);
  assert.equal(Object.hasOwn(row, 'halt'), false);
  assert.deepEqual(row.attempts, [{ step: 'implement', verdict: 'blocked', failure: 'x', summary: 's' }]);
});

test('issue 66, critério 1: numa parada por limite do fluxo com o tried mexido, o --json sai com 0, sem o que foi tentado', (t) => {
  const world = setup(t, flowOf({ implement: { ...IMPLEMENT, max_same_failure: 1, next: { ...IMPLEMENT.next, repeated: 'ask' } } }));
  for (const tried of ['um', [1]]) {
    writeEvents(world, [...RUNNING, finished('blocked', { stop: { reason: 'ticket_conflict', tried } }, 'x'), ASKED_ASK]);
    assert.deepEqual(statusJson(world).attempts, [{ step: 'implement', verdict: 'blocked', failure: 'x', summary: 's' }], JSON.stringify(tried));
  }
});

test('issue 66, critério 1: um motivo de espera de outra execução não é uma parada, e não ganha halt', async (t) => {
  const world = setup(t);
  writeEvents(world, [...RUNNING, { type: 'waiting_on', step: 'implement', by: 'implementer', reason: 'falta a função', on: [{ run: 'bbbbbb' }], usage: { usd: 0, seconds: 0, models: [] } }]);
  // Uma trava presa faz a execução parecer viva, como numa espera de verdade.
  const lock = world.runPath(ID, 'lock');
  spawn('flock', ['-o', lock, 'sleep', '60'], { env: world.env, stdio: 'ignore' });
  await until(() => spawnSync('flock', ['-n', lock, 'true'], { env: world.env }).status !== 0);
  const row = statusJson(world);
  assert.ok(Array.isArray(row.waits_for), JSON.stringify(row));
  for (const key of ['halt', 'leads_to', 'releases']) assert.equal(Object.hasOwn(row, key), false, key);
  assert.ok(statusText(world).includes('motivo: quem implementa diz: falta a função\n'));
});

// Critério 2: `leads_to` diz, para cada resposta de `options`, o passo ou o fim a que ela leva.

test('issue 66, critério 2: leads_to tem cada resposta de options, na mesma ordem, com o destino do passo', (t) => {
  const world = setup(t);
  writeEvents(world, HALTED);
  const row = statusJson(world);
  assert.deepEqual(row.leads_to, { continue: 'implement', pensar: 'ask', cancel: 'cancelled' });
  assert.deepEqual(Object.keys(row.leads_to), row.options);
});

test('issue 66, critério 2: com o caminho curto travado, approved_short não está em options nem em leads_to', (t) => {
  const short = flowOf({ approve: { ...APPROVE, next: { ...APPROVE.next, approved_short: 'implement' } } });
  const world = setup(t, short);
  writeEvents(world, [ASKED_APPROVE]);
  const row = statusJson(world);
  assert.deepEqual(row.options, ['approved', 'change_ticket', 'cancel']);
  assert.deepEqual(row.leads_to, { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' });
  assert.deepEqual(Object.keys(row.leads_to), row.options);
});

test('issue 66, critério 2: com o ticket recusado, approved não está em options nem em leads_to', (t) => {
  const world = setup(t);
  writeEvents(world, [
    ASKED_APPROVE, APPROVED,
    { type: 'waiting_on', step: 'approve', by: 'ticket', reason: 'after: bbbbbb', on: [{ run: 'bbbbbb' }] },
    { type: 'wait_over', step: 'approve', how: 'ready', on: [{ run: 'bbbbbb' }], found: {}, errors: ['o ticket não passa mais'] },
    ASKED_APPROVE,
  ]);
  const row = statusJson(world);
  assert.deepEqual(row.options, ['change_ticket', 'cancel']);
  assert.deepEqual(row.leads_to, { change_ticket: 'approve', cancel: 'cancelled' });
});

test('issue 66, critério 2: o destino é o next do passo, mesmo com as visitas do passo esgotadas', (t) => {
  const world = setup(t, flowOf({ implement: { ...IMPLEMENT, max_visits: 1, next: { ...IMPLEMENT.next, exhausted: 'ask' } } }));
  writeEvents(world, [...RUNNING, finished('contradiction', STOP), ASKED_ASK]);
  assert.equal(statusJson(world).leads_to.continue, 'implement');
});

test('issue 66, critério 2: uma resposta chamada constructor leva ao passo dela, e não a outra coisa', (t) => {
  const world = setup(t, flowOf({ ask: { ...ASK, next: { ...ASK.next, constructor: 'implement' } } }));
  writeEvents(world, HALTED);
  const row = statusJson(world);
  assert.equal(Object.hasOwn(row.leads_to, 'constructor'), true);
  assert.equal(row.leads_to.constructor, 'implement');
});

test('issue 66, critério 2: uma resposta chamada __proto__ não some de leads_to', (t) => {
  const next = JSON.parse('{"continue":"implement","__proto__":"cancelled","cancel":"cancelled"}');
  const world = setup(t, flowOf({ ask: { ...ASK, next } }));
  writeEvents(world, HALTED);
  const row = statusJson(world);
  assert.deepEqual(Object.entries(row.leads_to), [['continue', 'implement'], ['__proto__', 'cancelled'], ['cancel', 'cancelled']]);
  assert.deepEqual(Object.keys(row.leads_to), row.options);
});

test('issue 66, critério 2: sem options, numa execução falhada ou no limite, não há leads_to', (t) => {
  const world = setup(t);
  writeEvents(world, [...RUNNING, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }]);
  assert.equal(Object.hasOwn(statusJson(world), 'leads_to'), false, 'falhada');
  writeEvents(world, [...RUNNING, { type: 'paused', step: 'implement', reason: 'usage_limit', detail: 'x' }]);
  assert.equal(Object.hasOwn(statusJson(world), 'leads_to'), false, 'no limite');
});

// Critério 3: `releases` é o limite do `runtime.json`, sem somar o que já foi liberado, e só numa espera por limite.

test('issue 66, critério 3: releases é o limite de cada motivo, igual ao do pending, e não soma o que já foi liberado', (t) => {
  const world = setup(t);
  setRuntime(world, LIMIT_RUNTIME);
  const cases: [string, Body[], unknown][] = [
    ['custo', [...RUNNING, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }], { usd: 10 }],
    ['tempo', [...RUNNING, { type: 'paused', step: 'implement', reason: 'time_limit', detail: 'x' }], { minutes: 45 }],
    ['custo liberado uma vez', [
      ...RUNNING, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' },
      { type: 'resumed', step: 'implement', reason: 'cost_limit' }, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' },
    ], { usd: 10 }],
  ];
  for (const [name, body, expected] of cases) {
    writeEvents(world, body);
    assert.deepEqual(statusJson(world).releases, expected, name);
    const items = pendingItems(world);
    assert.equal(items.length, 1, name);
    assert.deepEqual(items[0]!.releases, expected, name);
  }
});

test('issue 66, critério 3: sem releases quando a execução não está em espera de limite, ou falta o limite', (t) => {
  const world = setup(t);
  const cases: [string, string | undefined, Body[]][] = [
    ['custo sem runtime.json', undefined, [...RUNNING, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }]],
    ['custo com runtime.json que não se lê', 'x', [...RUNNING, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }]],
    ['limite de uso do plano', LIMIT_RUNTIME, [...RUNNING, { type: 'paused', step: 'implement', reason: 'usage_limit', detail: 'x' }]],
    ['falhada', LIMIT_RUNTIME, [...RUNNING, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }]],
    ['cancelada depois do limite', LIMIT_RUNTIME, [
      ...RUNNING, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }, { type: 'ended', state: 'cancelled', changes: 'none' },
    ]],
  ];
  for (const [name, runtime, body] of cases) {
    setRuntime(world, runtime);
    writeEvents(world, body);
    const result = world.cli('status', ID, '--json');
    assert.equal(result.code, 0, `${name}: ${result.err}`);
    assert.equal(Object.hasOwn(JSON.parse(result.out), 'releases'), false, name);
  }
});

// A lista de `status --json` e o texto não ganham nada com a parada: o que muda é só o `--json` da execução.

test('issue 66, critérios 1 a 3: a lista e o texto não ganham halt, leads_to nem releases numa parada com dúvida e no limite', (t) => {
  const world = setup(t);
  writeEvents(world, HALTED);
  assert.equal(questionText(world), [
    'pergunta: Tento de novo?',
    'passo anterior: implement (contradiction): s',
    'motivo: o ticket se contradiz',
    'já tentou: um; dois linhas',
    'respostas possíveis: continue, pensar, cancel',
    'para responder: ovenbird answer aaaaaa <resposta> [texto]',
    '',
  ].join('\n'));
  const halted = world.cli('status', '--json');
  assert.equal(halted.code, 0, halted.err);
  for (const key of ['"halt"', '"leads_to"', '"releases"']) assert.equal(halted.out.includes(key), false, key);

  setRuntime(world, LIMIT_RUNTIME);
  writeEvents(world, [...RUNNING, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }]);
  const labels = statusText(world).split('\n').filter(Boolean).map((line) => line.split(':')[0]);
  assert.deepEqual(labels, [
    'execução', 'ticket', 'estado', 'detalhe', 'passo', 'último evento', 'tempo por etapa', '  implement', '  total', 'para continuar',
    'versão do ticket', 'tentativas', '1. implement', 'antes de continuar', 'se estiver',
  ]);
  const limit = world.cli('status', '--json');
  assert.equal(limit.code, 0, limit.err);
  for (const key of ['"halt"', '"leads_to"', '"releases"']) assert.equal(limit.out.includes(key), false, key);
});
