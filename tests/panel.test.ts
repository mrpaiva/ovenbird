import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Seen } from '../src/board.ts';
import type { Flow } from '../src/flow.ts';
import type { EventBody, RunEvent } from '../src/journal.ts';
import { panel, type RunPanel } from '../src/panel.ts';
import { computeState } from '../src/state.ts';
import type { Times } from '../src/times.ts';
import { single, story } from './reviews.ts';

// Horas e textos fixos: a função do painel recebe a hora por parâmetro, e este arquivo não lê relógio.
const AT = '2026-01-01T12:00:00.000Z';
const FLOW = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'examples', 'entrega', 'flow', 'flow.json'), 'utf8')) as Flow;
const TICKET = '# Frete grátis\n\n## Problem\n\nQuem compra R$ 100\npaga o frete.\n\nOutro parágrafo.\n';
const SIX_MINUTES: Times = { stages: [{ name: 'write_proof', kind: 'step', visits: 1, seconds: 360 }], total: 360, waiting: 0 };

const CREATED: EventBody = { type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: 'a', found: {}, source: '/x/ticket.md' } };
const ASKED: EventBody = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved'] };
const APPROVED: EventBody = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const CHANGED: EventBody = { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'b', found: {} } };
const STARTED: EventBody = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
const FINISHED: EventBody = { type: 'step_finished', step: 'implement', verdict: 'done' };

/** Uma execução lida dos eventos, com o fluxo do exemplo, como `look` a entrega. */
function seen(events: RunEvent[], extra: Partial<Seen> = {}): Seen {
  const flow = extra.flow ?? FLOW;
  return { run: 'aaaaaa', title: 'Frete grátis', project: { name: 'loja', repository: '/srv/loja' }, flow, state: computeState(flow, events), hasEvidence: false, ...extra };
}

/** Uma execução que não pôde ser lida: sem fluxo nem estado, com o erro que `viewRun` dá. */
function unreadable(problem?: string): Seen {
  return { run: 'aaaaaa', title: '', hasEvidence: false, ...(problem === undefined ? {} : { problem }) };
}

/** O cabeçalho de uma execução que pode ser lida. Uma mensagem no lugar dele é um erro do teste. */
function cabecalho(one: Seen, at: string, ticket?: string): RunPanel {
  const line = panel(one, at, ticket);
  if (line.type !== 'run') throw new Error(`o painel devolveu uma mensagem: ${line.text}`);
  return line;
}

/** Uma execução de um ticket ainda sem aprovação, com o que o painel precisa para a espera. */
const WAITING = () => story(1, CREATED, ASKED);

test('janela, critério 5: a linha do cabeçalho de uma espera de aprovação sai com os campos nesta ordem', () => {
  const line = cabecalho(seen(WAITING(), { times: SIX_MINUTES, spent: { usd: '0,22', incomplete: false } }), AT, TICKET);
  assert.deepEqual(line, {
    v: 1,
    type: 'run',
    at: AT,
    run: 'aaaaaa',
    seen: 2,
    project: 'loja',
    title: 'Frete grátis',
    summary: 'Quem compra R$ 100 paga o frete.',
    chips: ['Ticket novo', '6 min', 'US$ 0,22'],
  });
  assert.deepEqual(Object.keys(line), ['v', 'type', 'at', 'run', 'seen', 'project', 'title', 'summary', 'chips']);
});

test('janela, critério 5: sem título, o título é o identificador; sem projeto, o nome é projeto desconhecido', () => {
  assert.equal(cabecalho(seen(WAITING(), { title: '' }), AT, TICKET).title, 'aaaaaa');
  assert.equal(cabecalho(seen(WAITING(), { project: undefined }), AT, TICKET).project, 'projeto desconhecido');
  // Com origem que o quadro entende, o nome vem dela, e não do `project.json`.
  const origin = { name: 'loja', repository: '/srv/loja', origin: 'https://github.com/dono/outro.git' };
  assert.equal(cabecalho(seen(WAITING(), { project: origin }), AT, TICKET).project, 'outro');
});

test('janela, critério 5: o resumo é o primeiro parágrafo de Problem numa linha só, e falta sem a seção ou sem texto', () => {
  const two = '# Frete grátis\n\n## Problem\n\nPrimeira\nlinha com espaços.\n\nSegundo.\n';
  assert.equal(cabecalho(seen(WAITING()), AT, two).summary, 'Primeira linha com espaços.');
  // Um caractere de controle ou de direção do texto não passa para a linha: o resumo fica sem ele.
  const controls = '# Frete grátis\n\n## Problem\n\nAntes\u0007depois\tfim\u202e.\n';
  const summary = cabecalho(seen(WAITING()), AT, controls).summary ?? '';
  assert.ok(summary.startsWith('Antes'), summary);
  assert.equal(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e]/.test(summary), false, summary);
  const none = cabecalho(seen(WAITING()), AT, '# Frete grátis\n\n## Scope\n\nTexto.\n');
  assert.equal('summary' in none, false);
  const empty = cabecalho(seen(WAITING()), AT, '# Frete grátis\n\n## Problem\n\n');
  assert.equal('summary' in empty, false);
  const unread = cabecalho(seen(WAITING()), AT, undefined);
  assert.equal('summary' in unread, false);
});

test('janela, critério 5: a primeira etiqueta segue a tentativa, a versão do ticket e a aprovação', () => {
  assert.deepEqual(cabecalho(seen(WAITING()), AT, TICKET).chips, ['Ticket novo']);
  assert.deepEqual(cabecalho(seen(story(1, CREATED, ASKED, APPROVED)), AT, TICKET).chips, []);
  assert.deepEqual(cabecalho(seen(story(1, CREATED, ASKED, CHANGED, ASKED)), AT, TICKET).chips, ['Ticket, versão 2']);
  assert.deepEqual(cabecalho(seen(story(1, CREATED, ASKED, CHANGED, ASKED, APPROVED)), AT, TICKET).chips, ['Ticket, versão 2']);
  assert.deepEqual(cabecalho(seen(story(1, CREATED, ASKED, APPROVED, STARTED, FINISHED)), AT, TICKET).chips, ['1ª tentativa']);
  assert.deepEqual(cabecalho(seen(story(1, CREATED, ASKED, APPROVED, STARTED, FINISHED, STARTED, FINISHED)), AT, TICKET).chips, ['2ª tentativa']);
  // Com uma tentativa e uma versão nova à espera, a tentativa vem na frente.
  assert.deepEqual(cabecalho(seen(story(1, CREATED, ASKED, APPROVED, STARTED, FINISHED, ASKED, CHANGED, ASKED)), AT, TICKET).chips, ['1ª tentativa']);
  // Fluxo sem aprovação: não há ticket no estado, e sem tentativa nada vem.
  const noApproval = story(1, { type: 'run_created', project: 'loja', flow: 'teste' }, { type: 'step_started', step: 'build', visit: 1, interrupted: false });
  assert.deepEqual(cabecalho(seen(noApproval, { flow: single }), AT, TICKET).chips, []);
});

test('janela, critério 5: o tempo e o gasto viram etiquetas, e ao menos aparece nos dois quando falta conta', () => {
  assert.deepEqual(cabecalho(seen(WAITING(), { times: SIX_MINUTES }), AT, TICKET).chips, ['Ticket novo', '6 min']);
  const late: Times = { ...SIX_MINUTES, stages: [{ name: 'write_proof', kind: 'step', visits: 1, seconds: 360, at_least: true }] };
  assert.deepEqual(cabecalho(seen(WAITING(), { times: late, spent: { usd: '0,22', incomplete: true } }), AT, TICKET).chips, ['Ticket novo', 'ao menos 6 min', 'ao menos US$ 0,22']);
  // Sem nenhuma etapa não há tempo, mesmo que haja gasto: o pé do cartão também não mostra.
  const none: Times = { stages: [], total: 0, waiting: 0 };
  assert.deepEqual(cabecalho(seen(WAITING(), { times: none, spent: { usd: '0,22', incomplete: false } }), AT, TICKET).chips, ['Ticket novo']);
});

test('janela, critério 9: uma execução que não existe tem a mensagem exata, sem cabeçalho', () => {
  assert.deepEqual(panel(undefined, AT), { v: 1, type: 'problem', text: 'Esta execução não existe mais.' });
});

test('janela, critério 9: uma execução sem estado tem a mensagem de que não consegue ler, com o erro numa linha só', () => {
  const broken = unreadable('o arquivo\nevents.jsonl não é JSON');
  assert.deepEqual(panel(broken, AT), { v: 1, type: 'problem', text: 'Não consigo ler esta execução.', why: 'o arquivo events.jsonl não é JSON' });
  assert.deepEqual(panel(unreadable(), AT), { v: 1, type: 'problem', text: 'Não consigo ler esta execução.' });
  assert.deepEqual(panel(unreadable('  \n '), AT), { v: 1, type: 'problem', text: 'Não consigo ler esta execução.' });
});
