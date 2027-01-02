import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { RunEvent } from '../src/run/journal.ts';
import { toConversations } from '../src/terminal/report.ts';
import { sha256 } from '../src/system/text.ts';
import { commit } from './tickets.ts';
import { World } from './world.ts';

/*
 * As palavras de uma conversa no `status`: no texto, depois da avaliação e antes da pergunta, e no `--json`, em `conversations`.
 * A execução é escrita à mão, como em said.test.ts.
 */

const ID = 'aaaaaa';
const TICKET = '# Outra\n';
const FLOW = {
  version: 1,
  flow: 'f',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
    implement: { kind: 'script', command: ['true'], next: { done: 'delivered', failed: 'ask' } },
    ask: { kind: 'person', question: 'Tento de novo?', next: { continue: 'implement', cancel: 'cancelled' } },
  },
};
const HEADER = 'vieram por uma conversa, com as palavras como o agente as registrou:';

type Kind = 'failed' | 'delivered' | 'second';
type Body = { type: string } & Record<string, unknown>;

/** Os eventos de cada estado, do começo: `created` é o `run_created`, e o resto segue a ordem da spec. */
function bodies(kind: Kind, created: Body): Body[] {
  const asked = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
  const approved = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
  const started = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
  const walking = [created, asked, approved, started];
  switch (kind) {
    case 'failed':
      return [...walking, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }];
    case 'delivered':
      return [...walking, { type: 'step_finished', step: 'implement', verdict: 'done', data: {} }, { type: 'ended', state: 'delivered', changes: 'saved' }];
    case 'second':
      return [
        ...walking,
        { type: 'step_finished', step: 'implement', verdict: 'failed', data: {} },
        { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'cancel'] },
        { type: 'answered', step: 'ask', verdict: 'continue', text: '' },
        { type: 'step_started', step: 'implement', visit: 2, interrupted: false },
        { type: 'step_finished', step: 'implement', verdict: 'failed', data: {} },
        { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'cancel'] },
      ];
  }
}

function git(world: World, cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, env: world.env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

/** Uma execução escrita à mão. `extra` vem depois dos eventos do estado; `conversations` põe `conversation` no evento de cada número. */
function build(t: TestContext, kind: Kind, { extra = [], conversations = {} }: { extra?: Body[]; conversations?: Record<number, unknown> } = {}): World {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  const repo = world.path('repo');
  git(world, repo, 'init', '-q', '-b', 'main');
  commit(world, { 'a.txt': 'x\n' });
  const base = git(world, repo, 'rev-parse', 'HEAD');
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(FLOW, null, 2));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow.json' }, null, 2));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  const created: Body = {
    type: 'run_created', project: 'loja', flow: 'f', base, from: 'refs/heads/main',
    ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: path.join(dir, 'ticket.md') },
  };
  const all = [...bodies(kind, created), ...extra];
  // Um segundo entre os eventos, num horário escrito: o teste de prazo não deixa ler o relógio aqui.
  fs.writeFileSync(path.join(dir, 'events.jsonl'), all.map((body, index) => {
    const seq = index + 1;
    const conversation = Object.hasOwn(conversations, seq) ? { conversation: conversations[seq] } : {};
    return JSON.stringify({ v: 1, seq, at: `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`, ...body, ...conversation }) + '\n';
  }).join(''));
  return world;
}

/** O que o comando devolveu, com o erro sem a quebra do fim. */
function outcome(world: World, ...args: string[]): { code: number | null; out: string; err: string } {
  const result = world.cli(...args);
  return { code: result.code, out: result.out, err: result.err.trimEnd() };
}

/** O texto de `status`, que tem de sair com 0. */
function statusText(world: World): string {
  const result = outcome(world, 'status', ID);
  assert.equal(result.code, 0, result.err);
  return result.out;
}

const big = (char: string, count: number): string => char.repeat(count);

const at = (seq: number): string => `2026-01-01T00:00:${String(seq - 1).padStart(2, '0')}.000Z`;

// Critério 1: o status mostra as palavras, em texto, na ordem do registro.

test('issue 68, parte 2, critério 1: o status mostra as palavras de cada resposta antes da pergunta, sem ESC nem quebra de linha', (t) => {
  const world = build(t, 'second', { conversations: { 3: { said: 'um' }, 7: { said: 'tenta de novo,\n\x1bcom o azul' } } });
  const out = statusText(world);
  const lines = out.split('\n');
  const start = lines.indexOf(HEADER);
  assert.notEqual(start, -1, out);
  assert.deepEqual(lines.slice(start, start + 5), [
    HEADER,
    '  #3 answer approved: "um"',
    '  #7 answer continue: "tenta de novo, com o azul"',
    '',
    'pergunta: Tento de novo?',
  ]);
  assert.equal(out.includes('\x1b'), false);
});

test('issue 68, parte 2, critério 1: numa entrega, o cabeçalho vem depois da avaliação, e a avaliação com palavras sai na lista', (t) => {
  const world = build(t, 'delivered', {
    extra: [{ type: 'reviewed', result: 'accepted', text: '' }],
    conversations: { 3: { said: 'um' }, 7: { said: 'dois' } },
  });
  const lines = statusText(world).trimEnd().split('\n');
  assert.deepEqual(lines.slice(-3), [HEADER, '  #3 answer approved: "um"', '  #7 review aceitaria: "dois"']);
  assert.ok(lines.findIndex((line) => line.startsWith('avaliação: ')) < lines.indexOf(HEADER), lines.join('\n'));
});

test('issue 68, parte 2, critério 1: palavras de 2000 letras saem inteiras no texto', (t) => {
  const said = big('a', 2000);
  const world = build(t, 'delivered', { conversations: { 3: { said } } });
  assert.ok(statusText(world).split('\n').includes(`  #3 answer approved: "${said}"`));
});

test('issue 68, parte 2, critério 1: sem palavras, o texto é o de hoje: tirar `conversation` do registro tira só o bloco', (t) => {
  const world = build(t, 'delivered', { conversations: { 3: { said: 'um' } } });
  const before = statusText(world);
  assert.ok(before.includes(HEADER));
  // O registro é reescrito sem `conversation`, e o status tem de sair igual ao de antes, sem o bloco.
  const file = world.runPath(ID, 'events.jsonl');
  const plain = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
    const event = JSON.parse(line);
    delete event.conversation;
    return JSON.stringify(event) + '\n';
  }).join('');
  fs.writeFileSync(file, plain);
  const after = statusText(world);
  const keep = (text: string): string[] => text.split('\n').filter((line) => !line.startsWith('último evento:') && line !== '  #3 answer approved: "um"' && line !== HEADER);
  assert.deepEqual(keep(after), keep(before));
  assert.equal(after.includes(HEADER), false);
});

test('issue 68, parte 2, critério 1: o comando de verdade grava a avaliação com palavras, e o status a mostra', (t) => {
  const world = build(t, 'delivered');
  assert.deepEqual(outcome(world, 'review', ID, 'recusaria', 'motivo', '--seen', '6', '--said', 'não gostei').code, 0);
  assert.ok(statusText(world).split('\n').includes('  #7 review recusaria: "não gostei"'));
});

// Critério 2: o `--json` traz `conversations`, na ordem do registro, e os comandos e a lista não mudam.

test('issue 68, parte 2, critério 2: a função pura lista cada comando, na ordem, com seq, at, command e said', () => {
  const event = (seq: number, body: Record<string, unknown>): RunEvent => ({ v: 1, seq, at: at(seq), ...body }) as RunEvent;
  const events = [
    event(1, { type: 'answered', step: 'ask', verdict: 'cancel', text: '', conversation: { said: 'a' } }),
    event(2, { type: 'resumed', step: 'implement', reason: 'exit', conversation: { said: 'b' } }),
    event(3, { type: 'reviewed', result: 'accepted', text: '', conversation: { said: 'c' } }),
    event(4, { type: 'reviewed', result: 'refused', text: 'x', conversation: { said: 'd' } }),
    event(5, { type: 'reviewed', result: 'defect', text: 'x', conversation: { said: 'e' } }),
    event(6, { type: 'case_recorded', item: 1, file: 'f', commit: 'c', conversation: { said: 'f' } }),
    event(7, { type: 'case_recorded', item: 2, none: 'x', conversation: { said: 'g' } }),
    event(8, { type: 'review_withdrawn', review: 3, text: 'x', conversation: { said: 'h' } }),
    event(9, { type: 'answered', step: 'ask', verdict: 'approved', text: '' }),
  ];
  assert.deepEqual(toConversations(events), [
    { seq: 1, at: at(1), command: 'answer cancel', said: 'a' },
    { seq: 2, at: at(2), command: 'resume', said: 'b' },
    { seq: 3, at: at(3), command: 'review aceitaria', said: 'c' },
    { seq: 4, at: at(4), command: 'review recusaria', said: 'd' },
    { seq: 5, at: at(5), command: 'review defeito', said: 'e' },
    { seq: 6, at: at(6), command: 'review caso', said: 'f' },
    { seq: 7, at: at(7), command: 'review sem-caso', said: 'g' },
    { seq: 8, at: at(8), command: 'review engano', said: 'h' },
  ]);
});

test('issue 68, parte 2, critério 2: conversation que não é texto, ou em outro tipo de evento, não entra na lista', () => {
  const odd: unknown[] = [null, 5, 'x', [], {}, { said: 5 }, { said: null }];
  for (const conversation of odd) {
    const event = { v: 1, seq: 1, at: at(1), type: 'answered', step: 'ask', verdict: 'cancel', text: '', conversation } as unknown as RunEvent;
    assert.deepEqual(toConversations([event]), [], JSON.stringify(conversation));
  }
  const asked = { v: 1, seq: 2, at: at(2), type: 'asked', step: 'ask', question: 'q', options: ['continue'], conversation: { said: 'x' } } as unknown as RunEvent;
  assert.deepEqual(toConversations([asked]), []);
});

test('issue 68, parte 2, critério 2: status --json traz conversations, com as palavras inteiras, e só o que tem palavras', (t) => {
  const world = build(t, 'failed', {
    extra: [{ type: 'resumed', step: 'implement', reason: 'exit' }, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }],
    conversations: { 6: { said: 'pode,\nsegue' } },
  });
  const result = outcome(world, 'status', ID, '--json');
  assert.equal(result.code, 0, result.err);
  const row = JSON.parse(result.out);
  assert.deepEqual(row.conversations, [{ seq: 6, at: '2026-01-01T00:00:05.000Z', command: 'resume', said: 'pode,\nsegue' }]);
});

test('issue 68, parte 2, critério 2: sem palavras, ou com `said` que não é texto, não há conversations no --json, nem a frase no texto', (t) => {
  for (const conversations of [{}, { 7: { said: 5 } }]) {
    const world = build(t, 'second', { conversations });
    const result = outcome(world, 'status', ID, '--json');
    assert.equal(result.code, 0, result.err);
    assert.equal(Object.hasOwn(JSON.parse(result.out), 'conversations'), false);
    assert.equal(statusText(world).includes('conversa'), false);
  }
});

test('issue 68, parte 2, critério 2: a lista de status --json e o pending --json não ganham conversations, com palavras na execução', (t) => {
  const world = build(t, 'second', { conversations: { 7: { said: 'tenta de novo' } } });
  assert.deepEqual(JSON.parse(outcome(world, 'status', ID, '--json').out).conversations, [{ seq: 7, at: at(7), command: 'answer continue', said: 'tenta de novo' }]);
  const list = outcome(world, 'status', '--json');
  assert.equal(list.code, 0, list.err);
  assert.ok(list.out.includes(ID));
  assert.equal(list.out.includes('"conversations"'), false);
  const pending = outcome(world, 'pending', '--json');
  assert.equal(pending.code, 0, pending.err);
  assert.ok(pending.out.includes(ID));
  assert.equal(pending.out.includes('"conversations"'), false);
});

test('issue 68, parte 2, critério 2: uma execução ilegível sai sem conversations, com reason unreadable', (t) => {
  const world = build(t, 'second', { conversations: { 7: { said: 'tenta de novo' } } });
  const file = world.runPath(ID, 'events.jsonl');
  // Uma linha sem sentido no meio do registro, seguida de outra inteira: o registro não se lê.
  fs.appendFileSync(file, 'x\n' + JSON.stringify({ v: 1, seq: 12, at: at(12), type: 'ended', state: 'cancelled' }) + '\n');
  const result = outcome(world, 'status', ID, '--json');
  assert.equal(result.code, 0, result.err);
  const row = JSON.parse(result.out);
  assert.equal(row.reason, 'unreadable');
  assert.equal(Object.hasOwn(row, 'conversations'), false);
});
