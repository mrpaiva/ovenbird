import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { board, type Seen } from '../src/board/board.ts';
import type { Flow, PersonStep } from '../src/run/flow.ts';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { panel, type PanelCell, type PanelDisk, type PanelResume, type PanelStep, type PanelStop, type PanelTerminal, proofTable, type RunPanel, samePanel, warningsOf } from '../src/window/panel.ts';
import type { Suggestion } from '../src/ticket/short-path.ts';
import { type Attempt, computeState, type ProofState } from '../src/run/state.ts';
import { measureTimes, type Times } from '../src/run/times.ts';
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

/** O cabeçalho de uma execução que pode ser lida, com a caixa de uma espera de resposta. Uma mensagem no lugar dele é um erro do teste. */
type Header = Omit<RunPanel, 'stop'> & { stop?: PanelStop };

function cabecalho(one: Seen, at: string, ticket?: string, events?: RunEvent[], disk?: PanelDisk): Header {
  const line = panel(one, at, ticket, events, disk);
  if (line.type !== 'run') throw new Error(`o painel devolveu uma mensagem: ${line.text}`);
  return line as Header;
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
    steps: [],
    heading: 'Aprovar',
    intro: 'Você confere o que tem que dar. Depois do sim, isso não muda sem você.',
    ticket: { version: 1, path: '/x/ticket.md', whole: TICKET, cases: [], source: 'Do arquivo /x/ticket.md.', warnings: [] },
    stop: {
      since: '2026-01-01T00:02:00.000Z',
      ago: 'há 11 h',
      question: 'Aprova este ticket?',
      act: 'approve',
      options: [
        { verdict: 'approved', title: 'Aprovar e começar' },
        { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/ticket.md e clique aqui.' },
      ],
      cancel: {
        title: 'Cancelar esta execução?',
        line: '“Frete grátis” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.',
        points: ['O ticket, o registro e a mudança feita até aqui ficam guardados.', 'Nenhuma branch é criada.', 'O gasto até aqui, US$ 0,22, continua contado.'],
        button: 'Cancelar a execução',
      },
    },
  });
  assert.deepEqual(Object.keys(line), ['v', 'type', 'at', 'run', 'seen', 'project', 'title', 'summary', 'chips', 'steps', 'heading', 'intro', 'ticket', 'stop']);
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

// Os passos: a história de cada caso sai como corpos de evento, e `story` a numera. O fluxo é o do exemplo, salvo onde o caso diz.

/** O corpo de um evento que começa um passo, na visita dada. */
const started = (step: string, visit = 1): EventBody => ({ type: 'step_started', step, visit, interrupted: false });
/** O corpo de um evento que termina um passo com um veredito. */
const finished = (step: string, verdict: string, extra: Partial<EventBody> = {}): EventBody => ({ type: 'step_finished', step, verdict, ...extra }) as EventBody;
const WRITE = started('write_proof');
const PROVE = started('prove');
const PLAN = started('plan');
const IMPLEMENT = started('implement');
/** A prova da mudança que falhou: o caso C2 não bateu, e o passo mandou para `plan`. */
const PROVE_FAILED = finished('prove', 'failed', {
  summary: 'Um caso falhou.',
  data: { side: 'new', proof: 1, cases: [{ case: 'C2', outcome: 'failed', why: 'different', expected: '4,5', observed: '4,1' }], checks: [] },
} as Partial<EventBody>);
/** Uma revisão que achou um defeito confirmado: a volta é para `plan`. */
const REVIEW_DEFECT = finished('review', 'defect', {
  summary: 'Um defeito.',
  data: { review: { findings: [{ confirmed: true, expected: '4,5', observed: '4,1', why: 'different', detail: '' }] } },
} as Partial<EventBody>);

/** Os corpos de uma execução que aprovou o ticket, implementou, e cuja prova da mudança falhou; `extra` vem depois. */
function failedProof(...extra: EventBody[]): EventBody[] {
  return [CREATED, ASKED, APPROVED, IMPLEMENT, finished('implement', 'done'), PROVE, PROVE_FAILED, ...extra];
}

/** Os passos de uma história, com o tempo que `measureTimes` dá a ela, como o leitor calcula. */
function stepsOf(events: RunEvent[], extra: Partial<Seen> = {}): PanelStep[] {
  const flow = extra.flow ?? FLOW;
  return cabecalho(seen(events, { times: measureTimes(flow, events), ...extra }), AT, TICKET, events).steps;
}

/** O fluxo de quatro passos do caso de voltas, com `max_visits` de `a` dado. */
function fourSteps(maxVisits: number): Flow {
  return {
    version: 1,
    flow: 'f',
    start: 'a',
    steps: {
      a: { kind: 'script', command: ['true'], max_visits: maxVisits, next: { done: 'b', exhausted: 'q' } },
      b: { kind: 'script', command: ['true'], next: { again: 'a', done: 'q' } },
      d: { kind: 'script', command: ['true'], next: { done: 'delivered' } },
      q: { kind: 'person', question: 'Segue?', next: { yes: 'd', cancel: 'cancelled' } },
    },
  } as Flow;
}
const ASKED_Q: EventBody = { type: 'asked', step: 'q', question: 'Segue?', options: ['yes'] };

test('janela, critério 5: a espera de aprovação lista os oito passos do exemplo, com Aprovar em sua vez e o resto por fazer', () => {
  assert.deepEqual(stepsOf(WAITING()), [
    { name: 'Aprovar', kind: 'person', state: 'you' },
    { name: 'Escrever a prova', kind: 'agent', state: 'todo' },
    { name: 'Provar o código de hoje', kind: 'script', state: 'todo' },
    { name: 'Planejar', kind: 'agent', state: 'todo' },
    { name: 'Implementar', kind: 'agent', state: 'todo' },
    { name: 'Provar a mudança', kind: 'script', state: 'todo' },
    { name: 'Revisar', kind: 'agent', state: 'todo' },
    { name: 'Entregar', kind: 'script', state: 'todo' },
  ]);
});

test('janela, critério 5: com o ticket aprovado, Aprovar é done sem tempo, e o passo que começou é now', () => {
  const steps = stepsOf(story(1, CREATED, ASKED, APPROVED, WRITE));
  assert.deepEqual(steps.slice(0, 3), [
    { name: 'Aprovar', kind: 'person', state: 'done' },
    { name: 'Escrever a prova', kind: 'agent', state: 'now' },
    { name: 'Provar o código de hoje', kind: 'script', state: 'todo' },
  ]);
  assert.equal(steps.some((step) => 'time' in step), false);
});

test('janela, critério 5: o tempo de um passo done soma as visitas, e o passo atual não mostra tempo', () => {
  // `plan` terminou e não é o atual: o tempo é o da etapa `step`, e a de `checks` não entra.
  const events = story(1, CREATED, ASKED, APPROVED, PLAN, finished('plan', 'planned'), IMPLEMENT);
  const times: Times = {
    stages: [
      { name: 'plan', kind: 'checks', visits: 1, seconds: 10 },
      { name: 'plan', kind: 'step', visits: 2, seconds: 72 },
    ],
    total: 82,
    waiting: 0,
  };
  const steps = cabecalho(seen(events, { times }), AT, TICKET, events).steps;
  assert.deepEqual(steps.find((step) => step.name === 'Planejar'), { name: 'Planejar', kind: 'agent', state: 'done', time: '1 min 12 s' });
  assert.deepEqual(steps.find((step) => step.name === 'Implementar'), { name: 'Implementar', kind: 'agent', state: 'now' });
});

test('janela, critério 5: o passo atual que já terminou uma vez é now, e não mostra tempo', () => {
  const steps = stepsOf(story(1, CREATED, ASKED, APPROVED, WRITE, finished('write_proof', 'product_question'), ASKED_TESTER, ANSWERED_CONTINUE, WRITE));
  assert.deepEqual(steps[1], { name: 'Escrever a prova', kind: 'agent', state: 'now' });
});

test('janela, critério 5: um evento gravado depois da leitura do estado não entra nos passos', () => {
  // O disco é lido duas vezes: o passo que terminou no meio só vale na próxima linha.
  const before = story(1, CREATED, ASKED, APPROVED, PLAN);
  const after = story(1, CREATED, ASKED, APPROVED, PLAN, finished('plan', 'planned'), IMPLEMENT, finished('implement', 'done'));
  const implementing = (state: RunEvent[], events: RunEvent[]) => cabecalho(seen(state), AT, TICKET, events).steps.find((step) => step.name === 'Implementar')!.state;
  assert.equal(implementing(after, after), 'done');
  assert.equal(implementing(before, after), 'todo');
});

test('janela, critério 5: depois de a execução terminar cancelada, nenhum passo fica em you nem em now', () => {
  const steps = stepsOf(story(1, CREATED, ASKED, APPROVED, WRITE, { type: 'ended', state: 'cancelled' }));
  assert.equal(steps.some((step) => step.state === 'you' || step.state === 'now'), false);
  assert.equal(steps[0]!.state, 'done');
});

test('janela, critério 5: a prova da mudança que falhou manda Planejar com o motivo do cartão, antes e depois de plan começar', () => {
  for (const events of [story(1, ...failedProof()), story(1, ...failedProof(PLAN))]) {
    const steps = stepsOf(events);
    assert.equal(steps[3]!.name, 'Planejar');
    assert.equal(steps[3]!.back, 'C2: esperado 4,5, veio 4,1');
    assert.equal(steps[5]!.name, 'Provar a mudança');
    assert.equal(steps[5]!.to, 3);
    assert.equal(board([seen(events)], AT).cards[0]!.back, 'Voltou: C2: esperado 4,5, veio 4,1');
  }
});

test('janela, critério 5: depois de a prova passar, uma revisão com defeito leva a plan, e só ela tem volta', () => {
  const events = story(1, ...failedProof(PLAN, finished('plan', 'planned'), IMPLEMENT, finished('implement', 'done'), PROVE, finished('prove', 'passed'), started('review'), REVIEW_DEFECT, PLAN));
  const steps = stepsOf(events);
  assert.equal(steps[3]!.back, 'esperado 4,5, veio 4,1');
  assert.equal(steps[6]!.name, 'Revisar');
  assert.equal(steps[6]!.to, 3);
  assert.equal(steps[5]!.to, undefined);
  assert.equal('back' in steps[5]!, false);
});

test('janela, critério 5: um resultado que aponta para um passo que não começou depois dele não dá volta', () => {
  const events = story(1, { type: 'run_created', project: 'loja', flow: 'f' }, started('a'), finished('a', 'done'), started('b'), finished('b', 'again', { summary: 'faltou um' }), ASKED_Q);
  const steps = stepsOf(events, { flow: fourSteps(1) });
  assert.deepEqual(steps.map(({ name, kind, state }) => [name, kind, state]), [
    ['a', 'script', 'done'],
    ['b', 'script', 'done'],
    ['Decidir o que apareceu', 'person', 'you'],
    ['d', 'script', 'todo'],
  ]);
  assert.equal(steps.some((step) => 'back' in step || 'to' in step), false);
});

test('janela, critério 5: uma volta sem motivo tem back vazio, e o passo que mandou voltar tem to', () => {
  const events = story(1, { type: 'run_created', project: 'loja', flow: 'f' }, started('a'), finished('a', 'done'), started('b'), finished('b', 'again'), started('a', 2));
  const steps = stepsOf(events, { flow: fourSteps(2) });
  assert.equal(steps[0]!.back, '');
  assert.equal(steps[1]!.to, 0);
});

test('janela, critério 5: uma versão nova do ticket esquece a volta e os passos da anterior', () => {
  const before = stepsOf(story(1, ...failedProof(PLAN)));
  assert.equal(before[3]!.back, 'C2: esperado 4,5, veio 4,1', 'antes da versão nova, a volta existe');
  const changed = { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'b', found: {} } } as EventBody;
  const asked = ASKED;
  const waiting = stepsOf(story(1, ...failedProof(PLAN), changed, asked));
  assert.deepEqual(waiting.map((step) => step.state), ['you', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
  assert.equal(waiting.some((step) => 'time' in step || 'back' in step || 'to' in step), false);
  const approved = stepsOf(story(1, ...failedProof(PLAN), changed, asked, APPROVED, WRITE));
  assert.deepEqual(approved.slice(0, 2).map((step) => step.state), ['done', 'now']);
  assert.deepEqual(approved.slice(2).map((step) => step.state), ['todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
  assert.equal(approved.some((step) => 'back' in step || 'to' in step), false);
});

/** Uma entrega inteira no fluxo do exemplo, no formato que `computeState` exige para reabrir: a base é `a`, e a mudança é `c`. */
const DELIVERED: EventBody[] = [
  { ...CREATED, base: 'a' } as EventBody,
  ASKED,
  APPROVED,
  started('write_proof'),
  finished('write_proof', 'proof_ready', { data: { proof: { number: 1, cases: [], files: {} } } } as Partial<EventBody>),
  started('prove_old'),
  finished('prove_old', 'ready', { data: { side: 'old', proof: 1, cases: [] } } as Partial<EventBody>),
  started('plan'),
  finished('plan', 'planned', { data: { plan: { files: [], steps: [] } } } as Partial<EventBody>),
  started('implement'),
  finished('implement', 'done', { data: { changed: true } } as Partial<EventBody>),
  { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 'c' } as EventBody,
  finished('prove', 'passed', { data: { side: 'new', proof: 1, cases: [], checks: [] } } as Partial<EventBody>),
  started('review'),
  finished('review', 'skipped'),
  started('deliver'),
  finished('deliver', 'done', { data: { delivery: { branch: 'fix/x', commit: 'b', base: 'a', attention: [] } } } as Partial<EventBody>),
  { type: 'ended', state: 'delivered' },
];
const REOPENED: EventBody = { type: 'reopened', step: 'deliver', base: 'b', tree: 'c' };
const ABANDONED: EventBody = { type: 'ended', state: 'cancelled' };

test('janela, critério 5: uma nova prova abandonada depois de trocar o ticket volta a mostrar os passos da entrega', () => {
  const delivered = stepsOf(story(1, ...DELIVERED));
  assert.deepEqual(delivered.map((step) => step.state), ['done', 'done', 'done', 'done', 'done', 'done', 'done', 'done']);
  const changed = { type: 'answered', step: 'ask_proof', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'b', found: {} } } as EventBody;
  const asked = { type: 'asked', step: 'ask_proof', question: 'Como seguir?', options: ['redo_proof', 'recheck', 'change_ticket', 'cancel'] } as EventBody;
  const retried = [...DELIVERED, REOPENED, started('prove_old'), finished('prove_old', 'not_reproduced', { data: { side: 'old', proof: 1, cases: [] } } as Partial<EventBody>), asked, changed, ASKED];
  const waiting = stepsOf(story(1, ...retried));
  assert.deepEqual(waiting.map((step) => step.state), ['you', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
  const abandoned = stepsOf(story(1, ...retried, ABANDONED));
  assert.deepEqual(
    abandoned.map((step) => [step.name, step.state]),
    [
      ['Aprovar', 'done'],
      ['Escrever a prova', 'done'],
      ['Provar o código de hoje', 'done'],
      ['Planejar', 'done'],
      ['Implementar', 'done'],
      ['Provar a mudança', 'done'],
      ['Revisar', 'done'],
      ['Entregar', 'done'],
    ],
  );
  for (const step of abandoned.slice(1)) assert.ok('time' in step, step.name);
});

test('janela, critério 5: a volta de uma nova prova abandonada some com ela', () => {
  const broken = [...DELIVERED, REOPENED, started('prove_old'), finished('prove_old', 'broken_proof', { summary: 'a prova quebrou', data: { side: 'old', proof: 1, cases: [] } } as Partial<EventBody>), started('write_proof', 2)];
  const before = stepsOf(story(1, ...broken));
  assert.equal(before[1]!.back, 'a prova quebrou');
  assert.equal(before[2]!.to, 1);
  const gone = stepsOf(story(1, ...broken, ABANDONED));
  assert.deepEqual(gone.map((step) => step.state), ['done', 'done', 'done', 'done', 'done', 'done', 'done', 'done']);
  assert.equal(gone.some((step) => 'back' in step || 'to' in step), false);
  const again = stepsOf(story(1, ...broken, ABANDONED, REOPENED, started('prove_old')));
  assert.deepEqual(again.map((step) => step.state), ['done', 'done', 'now', 'done', 'done', 'done', 'done', 'done']);
  assert.equal(again.some((step) => 'back' in step || 'to' in step), false);
});

test('janela, critério 5: a pergunta atual entra logo depois do último trabalho, e to conta a posição com ela dentro', () => {
  const events = story(
    1,
    CREATED,
    ASKED,
    APPROVED,
    IMPLEMENT,
    finished('implement', 'done'),
    PROVE,
    PROVE_FAILED,
    PLAN,
    finished('plan', 'planned'),
    IMPLEMENT,
    finished('implement', 'contradiction'),
    ASKED_WORK,
    { type: 'answered', step: 'ask_work', verdict: 'redo_proof', text: '' },
    WRITE,
    finished('write_proof', 'product_question'),
    { type: 'asked', step: 'ask_tester', question: 'Responde?', options: ['continue'] },
  );
  const steps = stepsOf(events);
  assert.deepEqual(steps[2], { name: 'Decidir o que apareceu', kind: 'person', state: 'you' });
  const prove = steps.find((step) => step.name === 'Provar a mudança');
  assert.equal(prove?.to, 4);
  assert.equal(steps[4]!.name, 'Planejar');
  assert.equal(steps[4]!.back, 'C2: esperado 4,5, veio 4,1');
});

test('janela, critério 5: sem eventos, ou com um fluxo ou um evento fora da forma, o cabeçalho segue sem passos', () => {
  const events = story(1, CREATED, ASKED, APPROVED, WRITE);
  const one = seen(events);
  const withNull = { ...one, flow: { ...FLOW, steps: { ...FLOW.steps, extra: null } } } as unknown as Seen;
  const withKind = { ...one, flow: { ...FLOW, steps: { ...FLOW.steps, odd: { kind: 'mystery', next: {} } } } } as unknown as Seen;
  const withoutCurrent = { ...one, flow: { ...FLOW, steps: Object.fromEntries(Object.entries(FLOW.steps).filter(([name]) => name !== 'write_proof')) } } as Seen;
  const badEvents = [...events.slice(0, 3), null] as unknown as RunEvent[];
  assert.equal(cabecalho(one, AT, TICKET, events).steps.length, 8, 'com o fluxo e os eventos bons, a lista tem os oito passos');
  const cases: [string, Seen, RunEvent[] | undefined][] = [
    ['sem eventos', one, undefined],
    ['passo null', withNull, events],
    ['tipo que não existe', withKind, events],
    ['passo atual fora do fluxo', withoutCurrent, events],
    ['evento null', one, badEvents],
  ];
  for (const [name, bad, given] of cases) {
    const line = cabecalho(bad, AT, TICKET, given);
    assert.equal(line.title, 'Frete grátis', name);
    assert.deepEqual(line.steps, [], name);
  }
});

const ASKED_TESTER: EventBody = { type: 'asked', step: 'ask_tester', question: 'Responde?', options: ['continue'] };
const ANSWERED_CONTINUE: EventBody = { type: 'answered', step: 'ask_tester', verdict: 'continue', text: '' };
const ASKED_WORK: EventBody = { type: 'asked', step: 'ask_work', question: 'Como seguir?', options: ['redo_proof'] };

// O que o ticket diz: os casos, o que fica de fora, os limites, a origem, o texto e os avisos. O texto dos casos e o de fora são fixos.

const CASES_TICKET = ['# Frete grátis', '', '## Problem', '', 'Paga frete.', '', '## Cases', '', '### zeta', '', '- criterion: 1', '- level: command', '- action: pedir', '- expected: ok', '- uses: none', '', '### alfa', '', '- criterion: 1', '- level: command', '- action: pagar', '- expected: linha um', '  linha dois', '- uses: none', ''].join('\n');
const OUTSIDE_TICKET = ['# Frete grátis', '', '## Problem', '', 'Paga frete.', '', '## OUT OF SCOPE', '', '  recuado', '### sub', 'Fim.', '', '## Fora do escopo', '', 'O cupom.', '', '## Notas', '', 'Nada.', ''].join('\n');
const NOTES_TICKET = '# Frete grátis\n\n## Problem\n\nPaga frete.\n\n## Notas\n\nNada.\n';
const CHANGED_SOURCE: PanelDisk = { source: 'changed' };

test('janela, critério 6: os casos saem na ordem do ticket, só com id, action e expected, e o expected de várias linhas sai como está', () => {
  const cases = cabecalho(seen(WAITING()), AT, CASES_TICKET).ticket?.cases;
  assert.deepEqual(cases, [
    { id: 'zeta', action: 'pedir', expected: 'ok' },
    { id: 'alfa', action: 'pagar', expected: 'linha um\nlinha dois' },
  ]);
  assert.deepEqual(Object.keys(cases![0]!), ['id', 'action', 'expected']);
});

test('janela, critério 6: um ticket sem casos dá a lista vazia, e sem o texto não há casos', () => {
  assert.deepEqual(cabecalho(seen(WAITING()), AT, TICKET).ticket?.cases, []);
  assert.equal('cases' in cabecalho(seen(WAITING()), AT, undefined, undefined, CHANGED_SOURCE).ticket!, false);
});

test('janela, critério 7: whole é o texto da cópia como está, com BOM e CRLF', () => {
  for (const text of [TICKET, '\uFEFF# Frete grátis\r\n\r\n## Problem\r\n\r\nPaga frete.\r\n']) {
    assert.equal(cabecalho(seen(WAITING()), AT, text).ticket?.whole, text);
  }
});

test('janela, critério 7: outside junta as duas seções de fora com uma linha vazia, mantém o recuo e um ### dentro', () => {
  assert.equal(cabecalho(seen(WAITING()), AT, OUTSIDE_TICKET).ticket?.outside, '  recuado\n### sub\nFim.\n\nO cupom.');
  const only = cabecalho(seen(WAITING()), AT, '# Frete grátis\n\n## Fora do escopo\n\nO cupom.\n').ticket;
  assert.equal(only?.outside, 'O cupom.');
});

test('janela, critério 7: um título de nível 1 com o nome de Fora do escopo não entra em outside, e sai no aviso', () => {
  const ticket = cabecalho(seen(WAITING()), AT, '# Frete grátis\n\n# Fora do escopo\n\nOutro texto.\n\n## Fora do escopo\n\nO cupom.\n').ticket;
  assert.equal(ticket?.outside, 'O cupom.');
  assert.deepEqual(ticket?.warnings, ['O ticket também diz: Fora do escopo. Os agentes leem tudo.']);
});

test('janela, critério 7: outside falta sem a seção, e falta quando ela está vazia', () => {
  assert.equal('outside' in cabecalho(seen(WAITING()), AT, TICKET).ticket!, false);
  assert.equal('outside' in cabecalho(seen(WAITING()), AT, '# Frete grátis\n\n## Fora do escopo\n\n\n## Notas\n\nNada.\n').ticket!, false);
});

test('janela, critério 7: os avisos saem em ordem, com os nomes separados por vírgula e sem as seções de fora', () => {
  const text = '# Frete grátis\n\n## Notas\n\nA.\n\n## Anexo\n\nB.\n\n## Fora do escopo\n\nC.\n\n## Out of scope\n\n## Riscos\n\nD.\n';
  assert.deepEqual(cabecalho(seen(WAITING()), AT, text).ticket?.warnings, ['O ticket também diz: Notas, Anexo, Riscos. Os agentes leem tudo.']);
});

test('janela, critério 7: uma seção de fora vazia não entra no aviso, e um # Fora do escopo de nível 1 entra', () => {
  assert.deepEqual(warningsOf(['## Fora do escopo', '## Out of scope'], undefined, undefined), []);
  assert.deepEqual(warningsOf(['# Fora do escopo'], undefined, undefined), ['O ticket também diz: Fora do escopo. Os agentes leem tudo.']);
});

test('janela, critério 7: um título sem nome não entra no aviso, e sem nenhum nome o aviso não vem', () => {
  assert.deepEqual(warningsOf(['##', '## Notas'], undefined, undefined), ['O ticket também diz: Notas. Os agentes leem tudo.']);
  assert.deepEqual(warningsOf(['##'], undefined, undefined), []);
  assert.deepEqual(cabecalho(seen(WAITING()), AT, '# Frete grátis\n\n## \n\nNada.\n').ticket?.warnings, []);
});

test('janela, critério 7: o aviso de arquivo mudado vem depois do de seção, com a versão guardada; cada outro estado não traz nada', () => {
  assert.deepEqual(warningsOf(['## Notas'], 2, 'changed'), ['O ticket também diz: Notas. Os agentes leem tudo.', 'O arquivo do ticket mudou. Aqui está a versão 2.']);
  assert.deepEqual(warningsOf([], 2, 'changed'), ['O arquivo do ticket mudou. Aqui está a versão 2.']);
  assert.deepEqual(warningsOf(['## Notas'], 2, 'same'), ['O ticket também diz: Notas. Os agentes leem tudo.']);
  assert.deepEqual(warningsOf(['## Notas'], 2, 'missing'), ['O ticket também diz: Notas. Os agentes leem tudo.']);
  assert.deepEqual(cabecalho(seen(WAITING()), AT, NOTES_TICKET, undefined, CHANGED_SOURCE).ticket?.warnings, ['O ticket também diz: Notas. Os agentes leem tudo.', 'O arquivo do ticket mudou. Aqui está a versão 1.']);
});

test('janela, critério 7: os limites dizem os dois, só o gasto, só o tempo, nenhum, 7,5 min, e somem sem limits', () => {
  const limit = (disk?: PanelDisk): unknown => cabecalho(seen(WAITING()), AT, TICKET, undefined, disk).ticket?.limits;
  assert.equal(limit({ limits: { usd: 5, minutes: 30 } }), 'US$ 5,00 e 30 min de trabalho. Se passar, eu paro e pergunto.');
  assert.equal(limit({ limits: { usd: 5 } }), 'US$ 5,00 de trabalho. Se passar, eu paro e pergunto.');
  assert.equal(limit({ limits: { minutes: 30 } }), '30 min de trabalho. Se passar, eu paro e pergunto.');
  assert.equal(limit({ limits: {} }), 'Sem limite de gasto nem de tempo.');
  assert.equal(limit({ limits: { minutes: 7.5 } }), '7,5 min de trabalho. Se passar, eu paro e pergunto.');
  assert.equal(limit({ limits: { minutes: 0.1 + 0.1 + 0.1 } }), '0,3 min de trabalho. Se passar, eu paro e pergunto.');
  assert.equal('limits' in cabecalho(seen(WAITING()), AT, TICKET).ticket!, false);
});

test('janela, critério 7: o caminho com quebra de linha sai cru em path e numa linha só em source', () => {
  const created: EventBody = { type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: 'a', found: {}, source: '/x/a\nb.md' } };
  const ticket = cabecalho(seen(story(1, created, ASKED)), AT, TICKET).ticket!;
  assert.equal(ticket.path, '/x/a\nb.md');
  assert.equal(ticket.source?.includes('\n'), false);
  assert.equal(ticket.source?.startsWith('Do arquivo /x/a'), true);
});

test('janela, critério 7: sem a origem no estado caem só version, path e source, e a linha continua', () => {
  const created: EventBody = { type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: 'a', found: {} } } as EventBody;
  const line = cabecalho(seen(story(1, created, ASKED)), AT, TICKET, undefined, { limits: { usd: 5 } });
  assert.deepEqual(Object.keys(line.ticket!).sort(), ['cases', 'limits', 'warnings', 'whole']);
  assert.equal(line.summary, 'Quem compra R$ 100 paga o frete.');
});

test('janela, critério 7: sem texto, só version, path, source e limits, mesmo com a cópia alterada', () => {
  const ticket = cabecalho(seen(WAITING()), AT, undefined, undefined, { source: 'changed', limits: { usd: 5 } }).ticket;
  assert.deepEqual(ticket, { version: 1, path: '/x/ticket.md', source: 'Do arquivo /x/ticket.md.', limits: 'US$ 5,00 de trabalho. Se passar, eu paro e pergunto.' });
});

test('janela, critério 7: num fluxo sem aprovação não há versão, caminho, origem nem aviso de arquivo; sem texto e sem limite, não há ticket', () => {
  const events = story(1, { type: 'run_created', project: 'loja', flow: 'teste' }, { type: 'step_started', step: 'build', visit: 1, interrupted: false });
  const withText = cabecalho(seen(events, { flow: single }), AT, NOTES_TICKET, undefined, { source: 'changed', limits: { usd: 5 } }).ticket;
  assert.deepEqual(withText, {
    whole: NOTES_TICKET,
    cases: [],
    warnings: ['O ticket também diz: Notas. Os agentes leem tudo.'],
    limits: 'US$ 5,00 de trabalho. Se passar, eu paro e pergunto.',
  });
  assert.equal('ticket' in cabecalho(seen(events, { flow: single }), AT), false);
});

// A tabela das provas: o que cada caso viu no código de hoje e em cada tentativa provada (critério 6).

/** Um estado de prova, com o código de hoje se houver, e os casos da prova (`a` e `b` por padrão). */
function proofState(old?: unknown, programs: unknown[] = [{ case: 'a', command: ['x'], expected: '0' }, { case: 'b', command: ['x'], expected: '15' }]): ProofState {
  return { proof: { number: 1, cases: programs, files: {} } as unknown as ProofState['proof'], late: false, flaky: [], ...(old === undefined ? {} : { old: old as ProofState['old'] }) };
}

/** Uma tentativa provada: o `check` da prova da mudança, com os casos que ela viu e o que mais o resultado trouxer. */
function tried(cases: unknown[], more: Record<string, unknown> = {}): Attempt {
  return { step: 'implement', check: { step: 'prove', verdict: 'failed', summary: '', data: { side: 'new', proof: 1, cases, checks: [], ...more } } };
}

/** O começo do implementador, com a árvore da cópia: sem ela, a prova da mudança não tem com o que se comparar. */
const IMPLEMENT_TREE: EventBody = { type: 'step_started', step: 'implement', visit: 1, interrupted: false, tree: 'c' } as EventBody;
/** O começo da prova da mudança com a mesma árvore: um começo sem `tree` apaga a árvore da cópia. */
const PROVE_TREE: EventBody = { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 'c' } as EventBody;

/** Uma tentativa em que `a` e `b` passaram e viram `n`. */
const passedAs = (n: number): Attempt => tried([{ case: 'a', outcome: 'passed', expected: '0', observed: String(n) }, { case: 'b', outcome: 'passed', expected: '15', observed: String(n) }]);

const HOJE = { side: 'old', proof: 1, cases: [{ case: 'a', outcome: 'failed', why: 'different', expected: '0', observed: '15' }, { case: 'b', outcome: 'passed', expected: '15', observed: '15' }] };
/** Os casos do ticket: `b` com um `expected` que a prova contradiz, `a`, e `t`, que a prova não traz. */
const WANTED = [{ id: 'b', expected: '99' }, { id: 'a', expected: '0' }, { id: 't', expected: 'do ticket' }];

/** A célula de um caso na coluna `Hoje`, com o resultado dado para o caso `a`. */
function celulaDe(result: Record<string, unknown>): PanelCell | undefined {
  return proofTable(true, proofState({ side: 'old', proof: 1, cases: [result] }), [], [{ id: 'a', expected: '0' }])?.rows[0]?.cells[0];
}

test('janela, critério 6: a tabela tem Hoje e as 3 últimas tentativas provadas, com o número de cada uma na lista', () => {
  const table = proofTable(true, proofState(HOJE), [passedAs(1), passedAs(2), { step: 'implement' }, passedAs(4), passedAs(5)], WANTED);
  assert.deepEqual(table?.labels, ['Hoje', '2ª', '4ª', '5ª']);
  assert.deepEqual(
    table?.rows.map(({ id, expected }) => [id, expected]),
    [
      ['b', '15'],
      ['a', '0'],
      ['t', 'do ticket'],
    ],
  );
  assert.deepEqual(table?.rows.find(({ id }) => id === 'a')?.cells.map(({ text }) => text), ['15', '2', '4', '5']);
});

test('janela, critério 6: exatamente 3 tentativas provadas saem todas, e a quarta tira a primeira', () => {
  assert.deepEqual(proofTable(true, proofState(HOJE), [passedAs(1), passedAs(2), passedAs(3)], WANTED)?.labels, ['Hoje', '1ª', '2ª', '3ª']);
  assert.deepEqual(proofTable(true, proofState(HOJE), [passedAs(1), passedAs(2), passedAs(3), passedAs(4)], WANTED)?.labels, ['Hoje', '2ª', '3ª', '4ª']);
});

test('janela, critério 6: sem prova, sem coluna, ou num fluxo que não prova, não há tabela; sem Hoje, só falta a coluna dele', () => {
  assert.equal(proofTable(false, proofState(HOJE), [passedAs(1)], WANTED), undefined);
  assert.equal(proofTable(true, proofState(undefined), [], WANTED), undefined);
  assert.equal(proofTable(true, proofState({ side: 'old', proof: 1, cases: [] }), [], WANTED), undefined);
  assert.deepEqual(proofTable(true, proofState({ side: 'old', proof: 1, cases: [] }), [passedAs(1)], WANTED)?.labels, ['1ª']);
});

test('janela, critério 6: sem os casos do ticket, as linhas são os da prova, e um caso sem expected sai sem o campo', () => {
  const programs = [{ case: 'c', command: ['x'], cannot: 'sem tela' }, { case: 'a', command: ['x'], expected: '0' }];
  const table = proofTable(true, proofState(HOJE, programs), [passedAs(1)], undefined);
  assert.deepEqual(table?.rows.map(({ id }) => id), ['c', 'a']);
  assert.equal('expected' in table!.rows[0]!, false);
  assert.equal(table!.rows[1]!.expected, '0');
});

test('janela, critério 6: passou mostra ✓ e o que se viu; falhou mostra ✕, com o que se viu ou a frase de quem não respondeu', () => {
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'passed', expected: '0', observed: '0\n' }), { mark: '✓', text: '0' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'failed', why: 'different', expected: '0', observed: '15' }), { mark: '✕', text: '15' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'failed', why: 'missing_code', expected: '0', observed: 'x' }), { mark: '✕', text: 'x' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'failed', why: 'timeout', expected: '0', detail: '120', last: 'espera' }), { mark: '✕', text: 'passou de 120 segundos: espera' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'failed', why: 'timeout', expected: '0', detail: '120' }), { mark: '✕', text: 'passou de 120 segundos' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'failed', why: 'silent', expected: '0', detail: 'caiu' }), { mark: '✕', text: 'não respondeu: caiu' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'failed', why: 'memory', expected: '0', detail: 'sem memória\nhá mais' }), { mark: '✕', text: 'sem memória há mais' });
});

test('janela, critério 6: não deu para testar ou a máquina não rodou mostra –, com o motivo e sem o identificador do caso', () => {
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'inconclusive', why: 'screen' }), { mark: '–', text: 'caso de tela' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'inconclusive', why: 'cannot', detail: 'sem ambiente' }), { mark: '–', text: 'sem ambiente' });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'environment', why: 'not_started', detail: 'sem docker' }), { mark: '–', text: 'a máquina não conseguiu rodar: sem docker' });
});

test('janela, critério 6: um caso que a prova não traz sai só com –; uma tentativa unchanged tem coluna com – em todas as linhas', () => {
  const table = proofTable(true, proofState(undefined), [tried([{ case: 'b', outcome: 'passed', expected: '15', observed: '15' }]), tried([], { why: 'unchanged' })], WANTED);
  assert.deepEqual(table?.labels, ['1ª', '2ª']);
  assert.deepEqual(table?.rows.find(({ id }) => id === 'a')?.cells, [{ mark: '–' }, { mark: '–' }]);
  assert.deepEqual(table?.rows.find(({ id }) => id === 'b')?.cells, [{ mark: '✓', text: '15' }, { mark: '–' }]);
});

test('janela, critério 6: um texto de 2.000 letras sai inteiro, com 2.001 sai cortado com " [cortado]", e quebras de linha viram espaço', () => {
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'passed', expected: '0', observed: 'x'.repeat(2000) }), { mark: '✓', text: 'x'.repeat(2000) });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'passed', expected: '0', observed: 'x'.repeat(2001) }), { mark: '✓', text: `${'x'.repeat(2000)} [cortado]` });
  assert.deepEqual(celulaDe({ case: 'a', outcome: 'passed', expected: '0', observed: 'linha um\nlinha dois' }), { mark: '✓', text: 'linha um linha dois' });
  const long = proofTable(true, proofState(HOJE), [], [{ id: 'z', expected: 'y'.repeat(2001) }]);
  assert.equal(long?.rows[0]?.expected, `${'y'.repeat(2000)} [cortado]`);
  const exact = proofTable(true, proofState(HOJE), [], [{ id: 'z', expected: 'y'.repeat(2000) }]);
  assert.equal(exact?.rows[0]?.expected, 'y'.repeat(2000));
  const broken = proofTable(true, proofState(HOJE), [], [{ id: 'z', expected: 'um\noutro' }]);
  assert.equal(broken?.rows[0]?.expected, 'um outro');
});

test('janela, critério 6: um resultado com outra forma tira só a coluna dele; as outras ficam com o número que tinham', () => {
  const table = proofTable(true, proofState(HOJE), [passedAs(1), tried([{ case: 'a', outcome: 'passed', expected: '0' }]), passedAs(3)], WANTED);
  assert.deepEqual(table?.labels, ['Hoje', '1ª', '3ª']);
  const oldBadDetail = { side: 'old', proof: 1, cases: [{ case: 'a', outcome: 'failed', why: 'timeout', expected: '0', detail: 120 }] };
  assert.deepEqual(proofTable(true, proofState(oldBadDetail), [passedAs(2)], WANTED)?.labels, ['1ª']);
});

test('janela, critério 6: uma tentativa provada por uma prova anterior mostra o que se viu na época, e o expected é o da prova atual', () => {
  const PROOF_ONE = { number: 1, cases: [{ case: 'zeta', command: ['x'], expected: '0' }, { case: 'alfa', command: ['x'], expected: '15' }], files: {} };
  const PROOF_TWO = { number: 2, cases: [{ case: 'zeta', command: ['x'], expected: '1' }, { case: 'alfa', command: ['x'], expected: '15' }], files: {} };
  const written = (visit: number, proof: unknown): EventBody[] => [started('write_proof', visit), finished('write_proof', 'proof_ready', { data: { proof } } as Partial<EventBody>)];
  const head = [
    CREATED,
    ASKED,
    APPROVED,
    ...written(1, PROOF_ONE),
    started('prove_old'),
    finished('prove_old', 'ready', { data: { side: 'old', proof: 1, cases: [{ case: 'zeta', outcome: 'failed', why: 'different', expected: '0', observed: '7' }, { case: 'alfa', outcome: 'passed', expected: '15', observed: '15' }] } } as Partial<EventBody>),
    started('plan'),
    finished('plan', 'planned'),
    IMPLEMENT_TREE,
    finished('implement', 'done'),
    PROVE_TREE,
    finished('prove', 'failed', { summary: 'Um caso falhou.', data: { side: 'new', proof: 1, cases: [{ case: 'zeta', outcome: 'passed', expected: '0', observed: '0' }, { case: 'alfa', outcome: 'failed', why: 'different', expected: '15', observed: '2' }], checks: [] } } as Partial<EventBody>),
    started('plan', 2),
    finished('plan', 'planned'),
    { ...IMPLEMENT_TREE, visit: 2 },
    finished('implement', 'contradiction'),
    ASKED_WORK,
    { type: 'answered', step: 'ask_work', verdict: 'redo_proof', text: '' } as EventBody,
    ...written(2, PROOF_TWO),
  ];
  const before = story(1, ...head);
  assert.deepEqual(cabecalho(seen(before), AT, CASES_TICKET, before).proof?.labels, ['1ª']);
  const tail: EventBody[] = [started('prove_old', 2), finished('prove_old', 'ready_changed', { data: { side: 'old', proof: 2, cases: [{ case: 'zeta', outcome: 'failed', why: 'different', expected: '1', observed: '9' }, { case: 'alfa', outcome: 'passed', expected: '15', observed: '15' }] } } as Partial<EventBody>)];
  const after = story(1, ...head, ...tail);
  assert.deepEqual(cabecalho(seen(after), AT, CASES_TICKET, after).proof, {
    labels: ['Hoje', '1ª'],
    rows: [
      { id: 'zeta', expected: '1', cells: [{ mark: '✕', text: '9' }, { mark: '✓', text: '0' }] },
      { id: 'alfa', expected: '15', cells: [{ mark: '✓', text: '15' }, { mark: '✕', text: '2' }] },
    ],
  });
});

test('janela, critério 6: uma versão nova do ticket, à espera de aprovação, não traz proof; a versão aprovada traz, e num fluxo sem prova não há', () => {
  const head = [CREATED, ASKED, APPROVED, started('write_proof'), finished('write_proof', 'proof_ready', { data: { proof: { number: 1, cases: [{ case: 'a', command: ['x'], expected: '0' }], files: {} } } } as Partial<EventBody>), started('prove_old'), finished('prove_old', 'ready', { data: { side: 'old', proof: 1, cases: [{ case: 'a', outcome: 'passed', expected: '0', observed: '0' }] } } as Partial<EventBody>)];
  const events = story(1, ...head);
  assert.equal('proof' in cabecalho(seen(events), AT, CASES_TICKET, events), true);
  const changed = story(1, ...head, CHANGED, ASKED);
  assert.equal('proof' in cabecalho(seen(changed), AT, CASES_TICKET, changed), false);
  const plain = story(1, { type: 'run_created', project: 'loja', flow: 'teste' }, { type: 'step_started', step: 'build', visit: 1, interrupted: false });
  assert.equal('proof' in cabecalho(seen(plain, { flow: single }), AT, NOTES_TICKET, plain), false);
});

test('janela, critério 6: um resultado de prova com outra forma não derruba a linha, e o título e os passos seguem', () => {
  const events = story(
    1,
    CREATED,
    ASKED,
    APPROVED,
    started('write_proof'),
    finished('write_proof', 'proof_ready', { data: { proof: { number: 1, cases: [{ case: 'zeta', command: ['x'], expected: '0' }], files: {} } } } as Partial<EventBody>),
    started('prove_old'),
    finished('prove_old', 'ready', { data: { side: 'old', proof: 1, cases: [{ case: 'zeta', outcome: 'failed', why: 'different', expected: '0', observed: '5' }] } } as Partial<EventBody>),
    IMPLEMENT_TREE,
    finished('implement', 'done'),
    PROVE_TREE,
    finished('prove', 'failed', { summary: 'x', data: { side: 'new', proof: 1, cases: [{ case: 'zeta', outcome: 'passed', expected: '0' }], checks: [] } } as Partial<EventBody>),
  );
  const line = cabecalho(seen(events), AT, CASES_TICKET, events);
  assert.equal(line.title, 'Frete grátis');
  assert.equal(line.steps.length, 8);
  assert.deepEqual(line.proof?.labels, ['Hoje']);
});

test('janela, critério 8: samePanel ignora só a hora at', () => {
  const line = cabecalho(seen(WAITING()), AT, TICKET);
  assert.equal(samePanel(line, { ...line, at: '2026-01-01T12:05:00.000Z' }), true);
  // Uma aprovação a mais muda `seen` e o estado: a linha é outra.
  const approved = cabecalho(seen(story(1, CREATED, ASKED, APPROVED)), AT, TICKET);
  assert.equal(samePanel(line, approved), false);
  // Um tempo que muda a etiqueta do cabeçalho também muda a linha.
  const SEVEN_MINUTES: Times = { ...SIX_MINUTES, total: 420 };
  const slower = cabecalho(seen(WAITING(), { times: SEVEN_MINUTES }), AT, TICKET);
  assert.equal(samePanel(cabecalho(seen(WAITING(), { times: SIX_MINUTES }), AT, TICKET), slower), false);
});

test('janela, critério 9: samePanel compara as mensagens de problema', () => {
  assert.equal(samePanel(panel(undefined, AT), panel(undefined, AT)), true);
  assert.equal(samePanel(panel(unreadable('x'), AT), panel(unreadable('x'), AT)), true);
  assert.equal(samePanel(panel(unreadable('x'), AT), panel(unreadable('y'), AT)), false);
  // A de que não existe e a de que não consigo ler são mensagens diferentes, e uma mensagem não é uma linha de execução.
  assert.equal(samePanel(panel(undefined, AT), panel(unreadable('x'), AT)), false);
  assert.equal(samePanel(panel(undefined, AT), cabecalho(seen(WAITING()), AT, TICKET)), false);
});

// A caixa `Sua vez` de uma aprovação (critérios 13, 14 e 25). Os horários vêm dos eventos ou de `at`; nenhum lê o relógio.

/** Um caso do ticket, como o `## Cases` o lê. */
const CASE = (name: string) => `### ${name}\n\n- criterion: 1\n- level: command\n- action: pedir\n- expected: ok\n- uses: none\n`;
/** Um ticket com os casos dados e o escopo que o motor lê. */
const WITH_CASES = (...names: string[]) => `# Lista em ordem\n\n## Problem\n\nA lista sai fora de ordem.\n\n## Cases\n\n${names.map(CASE).join('\n')}\n## Scope\n\n- files: src/a.js\n- risk: none\n`;
/** O caminho que o motor sugere, curto e sem risco. */
const SHORT: Suggestion = { path: 'short', locked: false, reasons: ['1 arquivo previsto', '1 caso', 'nenhum risco'] };
/** O caminho trancado por um risco que o ticket declara. */
const RISKY: Suggestion = { path: 'full', locked: true, reasons: ['o ticket declara risco de dinheiro'] };
/** O texto de `source` do arquivo de origem que o motor gravou. */
const SOURCE_CHANGED = 'O arquivo do ticket mudou depois desta versão, e eu só aprovo a que está nele.';
const WHY_SAME = 'Os passos são os mesmos nos dois. Se a mudança sair maior que o previsto, eu passo para o completo e aviso.';
const WHY_LOCKED = 'Não ofereço quando há risco: login, permissão, dinheiro, dados ou dependência.';
const ENDED: EventBody = { type: 'ended', state: 'cancelled' };
const PAUSED: EventBody = { type: 'paused', step: 'approve', reason: 'usage_limit', detail: 'limite' };
const WAIT_TICKET: EventBody = { type: 'waiting_on', step: 'approve', by: 'ticket', reason: 'dependency', on: [] };
const ASK_OTHER: EventBody = { type: 'asked', step: 'ask_proof', question: 'Como seguir?', options: ['redo_proof'] };
const CREATED_BASE: EventBody = { type: 'run_created', project: 'loja', flow: 'f', base: 'abc123', ticket: { version: 1, sha256: 'a', found: {}, source: '/x/ticket.md' } };
/** Uma espera de aprovação que o motor recusou: a conferência gravou dois erros, e a execução voltou a perguntar. */
const REFUSED = story(
  1,
  CREATED_BASE,
  ASKED,
  APPROVED,
  WAIT_TICKET,
  { type: 'wait_over', step: 'approve', how: 'ready', on: [], found: {}, errors: ['o ticket ficou sem caso', 'o caminho mudou'] },
  ASKED,
);

/** A caixa de uma espera de aprovação, com o texto do ticket e o que o disco traz. Sem caixa, o teste falha aqui. */
function caixa(one: Seen, at: string, ticket?: string, disk?: PanelDisk): PanelStop {
  const stop = cabecalho(one, at, ticket, undefined, disk).stop;
  if (stop === undefined) throw new Error('a linha não traz a caixa da aprovação');
  return stop;
}

/** O fluxo do exemplo sem a resposta de caminho curto no passo de aprovar. */
function semCurto(): Flow {
  const flow = structuredClone(FLOW);
  delete (flow.steps.approve as { next: Record<string, string> }).next.approved_short;
  return flow;
}

/** O fluxo do exemplo com outro nome para a resposta que lê o ticket de novo. */
function outroNome(): Flow {
  const flow = structuredClone(FLOW);
  const next = (flow.steps.approve as { next: Record<string, string> }).next;
  next.reabrir = next.change_ticket!;
  delete next.change_ticket;
  return flow;
}

test('janela, critério 13: a pergunta é Aprova este caso? com 1 caso, Aprova estes 2 casos? com 2, e Aprova este ticket? sem casos ou sem texto', () => {
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um')).question, 'Aprova este caso?');
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um', 'dois')).question, 'Aprova estes 2 casos?');
  assert.equal(caixa(seen(WAITING()), AT, TICKET).question, 'Aprova este ticket?');
  assert.equal(caixa(seen(WAITING()), AT).question, 'Aprova este ticket?');
});

test('janela, critério 13: since e ago são a espera do cartão até o at de fora, e ago muda com o at', () => {
  const stop = caixa(seen(WAITING()), '2026-01-01T00:05:00.000Z', TICKET);
  assert.equal(stop.since, '2026-01-01T00:02:00.000Z');
  assert.equal(stop.ago, 'há 3 min');
  assert.equal(caixa(seen(WAITING()), AT, TICKET).ago, 'há 11 h');
});

test('janela, critério 13: sem espera de aprovação, nenhum dos três campos vem: ticket aprovado, terminada e espera de outra execução', () => {
  const outros: [string, RunEvent[]][] = [
    ['aprovado', story(1, CREATED, ASKED, APPROVED)],
    ['terminada', story(1, CREATED, ASKED, ENDED)],
    ['espera de outra execução', story(1, CREATED, WAIT_TICKET)],
  ];
  for (const [nome, events] of outros) {
    const line = cabecalho(seen(events), AT, TICKET);
    assert.equal(line.stop, undefined, nome);
    assert.equal(line.heading, undefined, nome);
    assert.equal(line.intro, undefined, nome);
  }
});

test('janela, critério 13: uma pergunta que o quadro não conhece não é a caixa de uma aprovação: o título não é Aprovar, o act é terminal, e o intro falta', () => {
  const line = inteira(seen(story(1, CREATED, ASKED, APPROVED, ASK_OTHER)), AT, TICKET);
  assert.notEqual(line.heading, 'Aprovar');
  assert.notEqual(line.stop?.act, 'approve');
  assert.equal(line.stop?.act, 'terminal');
  assert.equal(line.intro, undefined);
});

test('janela, critério 13: uma parada por limite não é a caixa de uma aprovação: o act é resume, e o título não é Aprovar', () => {
  const line = cabecalho(seen(story(1, CREATED, ASKED, PAUSED)), AT, TICKET);
  assert.notEqual(line.heading, 'Aprovar');
  assert.equal(line.stop?.act, 'resume');
  assert.notEqual(line.stop?.act, 'approve');
});

test('janela, critério 13: num fluxo sem approved_short, a única resposta de aprovar é Aprovar e começar, mesmo com uma sugestão', () => {
  const stop = caixa(seen(WAITING(), { flow: semCurto() }), AT, WITH_CASES('um'), { suggestion: SHORT });
  assert.deepEqual(stop.options, [
    { verdict: 'approved', title: 'Aprovar e começar' },
    { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/ticket.md e clique aqui.' },
  ]);
  assert.equal(stop.paths, undefined);
});

test('janela, critério 14: com o curto sugerido, as respostas são Curto, Completo e Ler o ticket de novo, com os textos inteiros', () => {
  const stop = caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: SHORT });
  assert.deepEqual(stop.options, [
    { verdict: 'approved_short', title: 'Curto', help: 'Modelos mais rápidos. A revisão olha só o que a mudança tocou e quem chama.' },
    { verdict: 'approved', title: 'Completo', help: 'Os modelos de sempre. A revisão olha o projeto.' },
    { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/ticket.md e clique aqui.' },
  ]);
});

test('janela, critério 14: com o completo trancado, o curto não vem; a resposta de aprovar é Completo, e cancelar nunca entra', () => {
  const stop = caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: RISKY });
  assert.deepEqual(stop.options, [
    { verdict: 'approved', title: 'Completo', help: 'Os modelos de sempre. A revisão olha o projeto.' },
    { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/ticket.md e clique aqui.' },
  ]);
});

test('janela, critério 14: sem sugestão legível num fluxo que oferece o curto, só vem Aprovar e começar, sem help', () => {
  const stop = caixa(seen(WAITING()), AT, WITH_CASES('um'));
  assert.deepEqual(stop.options[0], { verdict: 'approved', title: 'Aprovar e começar' });
  assert.equal(stop.paths, undefined);
});

test('janela, critério 14: a linha diz Sugiro o curto, Sugiro o completo ou Só o completo, com os motivos', () => {
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: SHORT }).paths!.line, 'Sugiro o curto: 1 arquivo previsto, 1 caso e nenhum risco.');
  const completo: Suggestion = { path: 'full', locked: false, reasons: ['são 4 arquivos previstos'] };
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: completo }).paths!.line, 'Sugiro o completo: são 4 arquivos previstos.');
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: RISKY }).paths!.line, 'Só o completo: o ticket declara risco de dinheiro.');
});

test('janela, critério 14: os motivos de 1 e 2 saem com e entre eles; com 5 vai e antes do último; com 6 vão 5 e e mais 1', () => {
  const linha = (reasons: string[]) => caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: { path: 'full', locked: false, reasons } }).paths!.line;
  assert.equal(linha(['a']), 'Sugiro o completo: a.');
  assert.equal(linha(['a', 'b']), 'Sugiro o completo: a e b.');
  assert.equal(linha(['a', 'b', 'c', 'd', 'e']), 'Sugiro o completo: a, b, c, d e e.');
  assert.equal(linha(['a', 'b', 'c', 'd', 'e', 'f']), 'Sugiro o completo: a, b, c, d, e e mais 1.');
});

test('janela, critério 14: um motivo com quebra de linha sai numa linha só', () => {
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: { path: 'full', locked: false, reasons: ['linha um\nlinha dois'] } }).paths!.line, 'Sugiro o completo: linha um linha dois.');
});

test('janela, critério 14: why é o dos passos iguais, o de risco com ## Scope, e falta trancado sem ## Scope', () => {
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: SHORT }).paths!.why, WHY_SAME);
  assert.equal(caixa(seen(WAITING()), AT, WITH_CASES('um'), { suggestion: RISKY }).paths!.why, WHY_LOCKED);
  const semEscopo: Suggestion = { path: 'full', locked: true, reasons: ['o ticket não tem a seção ## Scope, com os arquivos previstos'] };
  const paths = caixa(seen(WAITING()), AT, TICKET, { suggestion: semEscopo }).paths!;
  assert.equal(paths.line, 'Só o completo: o ticket não tem a seção ## Scope, com os arquivos previstos.');
  assert.equal('why' in paths, false);
});

test('janela, critério 25: a resposta que lê o ticket de novo é a primeira de ticketChanges, com outro nome; sem ela no fluxo, não vem', () => {
  const renomeada = caixa(seen(WAITING(), { flow: outroNome() }), AT, TICKET);
  assert.deepEqual(renomeada.options, [{ verdict: 'approved', title: 'Aprovar e começar' }, { verdict: 'reabrir', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/ticket.md e clique aqui.' }]);
  const sem = structuredClone(FLOW);
  delete (sem.steps.approve as { next: Record<string, string> }).next.change_ticket;
  const semResposta = caixa(seen(WAITING(), { flow: sem }), AT, TICKET);
  assert.equal(semResposta.options.some(({ title }) => title === 'Ler o ticket de novo'), false);
});

test('janela, critério 25: o caminho do arquivo de origem com quebra de linha sai numa linha só no help', () => {
  const quebrado = story(1, { ...CREATED_BASE, ticket: { version: 1, sha256: 'a', found: {}, source: '/x/ticket\nnovo.md' } }, ASKED);
  const stop = caixa(seen(quebrado), AT, TICKET);
  assert.equal(stop.options[1]!.help, 'Para mudar o ticket, edite /x/ticket novo.md e clique aqui.');
});

test('janela, critério 25: os erros gravados pelo motor saem um por item, sem paths e sem resposta de aprovar', () => {
  const stop = caixa(seen(REFUSED), AT, TICKET, { suggestion: SHORT });
  assert.deepEqual(stop.errors, ['o ticket ficou sem caso', 'o caminho mudou']);
  assert.equal(stop.paths, undefined);
  assert.deepEqual(stop.options.map(({ verdict }) => verdict), ['change_ticket']);
});

test('janela, critério 25: a cópia que sumiu ou mudou dá um item com a frase do motor; sem ela, não há erro', () => {
  const frase = 'a cópia da versão 1 do ticket sumiu: /x/v1.md';
  const stop = caixa(seen(WAITING()), AT, undefined, { problem: frase, suggestion: SHORT });
  assert.deepEqual(stop.errors, [frase]);
  assert.equal(stop.paths, undefined);
  assert.equal(caixa(seen(WAITING()), AT, TICKET).errors, undefined);
});

test('janela, critério 25: o arquivo de origem mudado dá a frase exata; apagado e igual não dão erro', () => {
  assert.deepEqual(caixa(seen(WAITING()), AT, TICKET, { source: 'changed' }).errors, [SOURCE_CHANGED]);
  assert.equal(caixa(seen(WAITING()), AT, TICKET, { source: 'missing' }).errors, undefined);
  assert.equal(caixa(seen(WAITING()), AT, TICKET, { source: 'same' }).errors, undefined);
});

test('janela, critério 25: com os três motivos, vale o primeiro: o do motor, depois a cópia, depois a origem mudada', () => {
  assert.deepEqual(caixa(seen(REFUSED), AT, TICKET, { problem: 'P', source: 'changed' }).errors, ['o ticket ficou sem caso', 'o caminho mudou']);
  assert.deepEqual(caixa(seen(WAITING()), AT, TICKET, { problem: 'P', source: 'changed' }).errors, ['P']);
  assert.deepEqual(caixa(seen(WAITING()), AT, TICKET, { source: 'changed' }).errors, [SOURCE_CHANGED]);
});

// A caixa de uma pergunta de passo de pessoa (critérios 26, 27 e 29 da janela): o que foi perguntado, o motivo e o que foi tentado,
// as respostas que o motor aceita com o título e o apoio de cada uma, e a resposta que leva um texto livre.

/** O exemplo, com o ticket aprovado, `write_proof` parado com `product_question` e `data` (ou nada) de fora, e a pergunta `asks`. */
function tester(data?: unknown, summary: string | undefined = 'Não sei a cidade.', asks: EventBody = ASKED_TESTER): EventBody[] {
  return [CREATED, ASKED, APPROVED, WRITE, { type: 'step_finished', step: 'write_proof', verdict: 'product_question', ...(summary === undefined ? {} : { summary }), ...(data === undefined ? {} : { data }) } as EventBody, asks];
}

const MISSING = { reason: 'missing', tried: ['li o README', ' ', 'procurei no código'] };
const MISSING_REASON = 'Falta um fato, acesso ou dependência que só outra pessoa tem.';
const TESTER_QUESTION = 'Quem escreve a prova tem uma dúvida. Como seguir?';
/** A espera de `ask_tester` começa no sexto evento da história, que `story` põe no minuto 6. */
const SIX = '2026-01-01T00:06:00.000Z';
const ASKED_UNPROVEN: EventBody = { type: 'asked', step: 'ask_unproven', question: 'Isto ficou sem prova. Aceita assim?', options: ['accept'] };
const HAND_ASKED: EventBody = { type: 'asked', step: 'ask', question: 'Sigo?', options: [] };
const FILE_CREATED = (source: string): EventBody => ({ type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: 'a', found: {}, source } }) as EventBody;

/** O fluxo à mão do ticket: `ask` é a pergunta, com as respostas `next` e `accepts` dados; os outros passos são os do exemplo, e `old` e `new` são as provas. */
function hand(next: Record<string, string>, accepts?: 'unproven' | 'old_base'): Flow {
  const ask = { kind: 'person', question: 'Sigo?', next, ...(accepts === undefined ? {} : { accepts }) };
  return {
    version: 1,
    flow: 'f',
    start: 'ask',
    steps: {
      approve: { kind: 'person', approves: 'ticket', question: 'Aprova?', next: { approved: 'write' } },
      write: { kind: 'agent', role: 'tester', next: { ok: 'send' } },
      plan: { kind: 'agent', role: 'planner', next: { ok: 'send' } },
      code: { kind: 'agent', role: 'implementer', next: { ok: 'send' } },
      look: { kind: 'agent', role: 'reviewer', next: { ok: 'send' } },
      old: { kind: 'script', prove: 'old', next: { ok: 'send' } },
      new: { kind: 'script', prove: 'new', next: { ok: 'send' } },
      send: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
      ask,
    },
  } as unknown as Flow;
}

/** A caixa de `ask` no fluxo à mão, com o ticket de `created` (o da origem por padrão). */
function handStop(flow: Flow, created: EventBody = CREATED): PanelStop {
  return caixa(seen(story(1, created, HAND_ASKED), { flow }), AT, TICKET);
}

/** Uma visita do implementador e uma prova da mudança que termina com `verdict` e os casos dados: é uma tentativa provada. */
function proofRun(verdict: string, cases: unknown[]): EventBody[] {
  return [IMPLEMENT, finished('implement', 'done'), PROVE, finished('prove', verdict, { summary: 'Prova.', data: { side: 'new', proof: 1, checks: [], cases } } as Partial<EventBody>)];
}

const PASSED_A = { case: 'a', outcome: 'passed', expected: '0', observed: '0' };
const FAILED_B = { case: 'b', outcome: 'failed', why: 'different', expected: '15', observed: '2' };

test('janela, critério 26: a caixa de uma pergunta traz Decidir o que apareceu, a pergunta, a espera, o resumo, o motivo, o que foi tentado e as respostas', () => {
  const line = cabecalho(seen(story(1, ...tester({ stop: MISSING }))), AT, TICKET);
  assert.equal(line.heading, 'Decidir o que apareceu');
  assert.equal('intro' in line, false, 'sem tentativa provada, não há intro');
  assert.deepEqual(line.stop, {
    since: SIX,
    ago: 'há 11 h',
    question: TESTER_QUESTION,
    why: 'Não sei a cidade.',
    reason: MISSING_REASON,
    tried: ['li o README', 'procurei no código'],
    act: 'answer',
    options: [
      { verdict: 'continue', title: 'Continuar', help: 'o próximo passo é Escrever a prova' },
      { verdict: 'change_ticket', title: 'Mudar o ticket', help: 'edite /x/ticket.md antes de clicar; você aprova de novo' },
    ],
    textGoesTo: 'continue',
    cancel: {
      title: 'Cancelar esta execução?',
      line: '“Frete grátis” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.',
      points: ['O ticket, o registro e a mudança feita até aqui ficam guardados.', 'Nenhuma branch é criada.'],
      button: 'Cancelar a execução',
    },
  });
});

test('janela, critério 26: o why da caixa é o mesmo do cartão do quadro', () => {
  const one = seen(story(1, ...tester({ stop: MISSING })));
  const card = board([one], AT).cards[0]!;
  assert.equal(card.column, 'you');
  assert.equal(caixa(one, AT, TICKET).why, card.wait?.why);
  assert.equal(caixa(one, AT, TICKET).why, 'Não sei a cidade.');
});

test('janela, critério 26: sem resumo do último trabalho, a caixa não traz why', () => {
  const stop = caixa(seen(story(1, ...tester({ stop: MISSING }, ''))), AT, TICKET);
  assert.equal('why' in stop, false);
  assert.equal(stop.reason, MISSING_REASON);
});

test('janela, critério 26: uma parada sem motivo traz só o que foi tentado', () => {
  const stop = caixa(seen(story(1, ...tester({ stop: { tried: ['li o README'] } }))), AT, TICKET);
  assert.equal('reason' in stop, false);
  assert.deepEqual(stop.tried, ['li o README']);
});

test('janela, critério 26: um tried sem nenhum item com texto não traz tried, e só o motivo fica', () => {
  const stop = caixa(seen(story(1, ...tester({ stop: { reason: 'missing', tried: ['', ' '] } }))), AT, TICKET);
  assert.equal('tried' in stop, false);
  assert.equal(stop.reason, MISSING_REASON);
});

test('janela, critério 26: um motivo que o motor não conhece, ou um tried fora da forma, não traz nem motivo nem tentativas', () => {
  const unknownReason = caixa(seen(story(1, ...tester({ stop: { reason: 'sem_nome', tried: ['x'] } }))), AT, TICKET);
  assert.equal('reason' in unknownReason, false);
  assert.equal('tried' in unknownReason, false);
  const badTried = caixa(seen(story(1, ...tester({ stop: { reason: 'missing', tried: [1] } }))), AT, TICKET);
  assert.equal('reason' in badTried, false);
  assert.equal('tried' in badTried, false);
});

test('janela, critério 26: uma pergunta que vem de outra resposta não traz reason nem tried, e segue com why', () => {
  const flow = structuredClone(FLOW);
  (flow.steps.ask_tester as { next: Record<string, string> }).next.ask_work = 'ask_work';
  const events = story(1, ...tester({ stop: MISSING }), { type: 'answered', step: 'ask_tester', verdict: 'ask_work', text: '' }, { type: 'asked', step: 'ask_work', question: 'Como seguir?', options: [] });
  const stop = caixa(seen(events, { flow }), AT, TICKET);
  assert.equal(stop.question, 'Como seguir?');
  assert.equal(stop.why, 'Não sei a cidade.');
  assert.equal('reason' in stop, false);
  assert.equal('tried' in stop, false);
});

test('janela, critério 26: uma execução à espera de outra não traz a caixa; uma parada por limite num passo de pergunta traz a de limite, não a de pergunta', () => {
  const waiting = story(1, ...tester({ stop: MISSING }), { type: 'waiting_on', step: 'ask_tester', by: 'ticket', reason: 'dependency', on: [] } as EventBody);
  const line = cabecalho(seen(waiting), AT, TICKET);
  assert.equal('heading' in line, false);
  assert.equal('intro' in line, false);
  assert.equal('stop' in line, false);
  const paused = story(1, ...tester({ stop: MISSING }), { type: 'paused', step: 'ask_tester', reason: 'usage_limit', detail: 'limite' } as EventBody);
  const limited = cabecalho(seen(paused), AT, TICKET).stop as PanelStop | PanelResume | undefined;
  assert.equal(limited?.act, 'resume');
  assert.notEqual(limited?.act, 'answer');
  assert.notEqual(limited?.act, 'approve');
});

test('janela, critério 26: a pergunta, o resumo e o que foi tentado saem numa linha só', () => {
  const flow = structuredClone(FLOW);
  (flow.steps.ask_tester as { question: string }).question = 'Quem escreve\na prova?';
  const events = story(1, ...tester({ stop: { reason: 'missing', tried: ['li\no README'] } }, 'Primeira\nsegunda.'), { type: 'asked', step: 'ask_tester', question: 'Responde?', options: [] } as EventBody);
  const stop = caixa(seen(events, { flow }), AT, TICKET);
  assert.equal(stop.question, 'Quem escreve a prova?');
  assert.equal(stop.why, 'Primeira segunda.');
  assert.deepEqual(stop.tried, ['li o README']);
});

test('janela, critério 26: com um caso só, a contagem da tentativa sai no singular', () => {
  const one = [PASSED_A];
  const passed = cabecalho(seen(story(1, CREATED, ASKED, APPROVED, ...proofRun('inconclusive', one), ASKED_UNPROVEN)), AT, TICKET);
  assert.equal(passed.intro, '1 de 1 caso passou na 1ª tentativa.');
  const failed = cabecalho(seen(story(1, CREATED, ASKED, APPROVED, ...proofRun('inconclusive', [{ ...PASSED_A, outcome: 'failed', why: 'different', observed: '2' }]), ASKED_UNPROVEN)), AT, TICKET);
  assert.equal(failed.intro, '0 de 1 caso passou na 1ª tentativa.');
});

test('janela, critério 26: a intro conta 1 de 2 casos na 1ª tentativa, com o que a prova gravou', () => {
  const line = cabecalho(seen(story(1, CREATED, ASKED, APPROVED, ...proofRun('inconclusive', [PASSED_A, FAILED_B]), ASKED_UNPROVEN)), AT, TICKET);
  assert.equal(line.heading, 'Decidir o que apareceu');
  assert.equal(line.intro, '1 de 2 casos passaram na 1ª tentativa.');
  assert.equal(line.stop?.act, 'answer');
  assert.deepEqual(line.stop?.options.map(({ verdict }) => verdict), ['accept', 'recheck', 'fix', 'change_ticket']);
});

test('janela, critério 26: a contagem vem do que a prova gravou, e não do número de casos do ticket', () => {
  const three = [PASSED_A, { ...PASSED_A, case: 'c' }, FAILED_B];
  const line = cabecalho(seen(story(1, CREATED, ASKED, APPROVED, ...proofRun('inconclusive', three), ASKED_UNPROVEN)), AT, WITH_CASES('um'));
  assert.equal(line.intro, '2 de 3 casos passaram na 1ª tentativa.');
});

test('janela, critério 26: com a prova só no código de hoje, não há intro', () => {
  const today = [{ case: 'a', outcome: 'failed', why: 'different', expected: '0', observed: '15' }];
  const events = story(1, CREATED, ASKED, APPROVED, started('prove_old'), finished('prove_old', 'not_reproduced', { data: { side: 'old', proof: 1, cases: today } } as Partial<EventBody>), { type: 'asked', step: 'ask_proof', question: 'Como seguir?', options: [] } as EventBody);
  const line = cabecalho(seen(events), AT, TICKET);
  assert.equal(line.heading, 'Decidir o que apareceu');
  assert.equal('intro' in line, false);
});

test('janela, critério 26: com duas tentativas em que só a primeira tem casos, a intro usa a 1ª', () => {
  const events = story(1, CREATED, ASKED, APPROVED, ...proofRun('failed', [PASSED_A, FAILED_B]), PLAN, finished('plan', 'planned'), ...proofRun('inconclusive', []), ASKED_UNPROVEN);
  assert.equal(cabecalho(seen(events), AT, TICKET).intro, '1 de 2 casos passaram na 1ª tentativa.');
});

test('janela, critério 26: com duas tentativas em que as duas têm casos, a intro usa a 2ª', () => {
  const events = story(1, CREATED, ASKED, APPROVED, ...proofRun('failed', [PASSED_A, FAILED_B]), PLAN, finished('plan', 'planned'), ...proofRun('inconclusive', [PASSED_A, { ...PASSED_A, case: 'b' }]), ASKED_UNPROVEN);
  assert.equal(cabecalho(seen(events), AT, TICKET).intro, '2 de 2 casos passaram na 2ª tentativa.');
});

test('janela, critério 26: uma prova fora da forma tira a intro, e a caixa segue com o motivo', () => {
  const events = story(1, CREATED, ASKED, APPROVED, ...proofRun('inconclusive', [{ case: 'a' }]), ASKED_UNPROVEN);
  const line = cabecalho(seen(events), AT, TICKET);
  assert.equal('intro' in line, false);
  assert.equal(line.stop?.act, 'answer');
});

test('janela, critério 26: num fluxo sem passo de prova, um script que grava cases depois do implementador não dá intro', () => {
  const flow = hand({ ok: 'send' });
  flow.steps.check = { kind: 'script', next: { ok: 'ask' } } as unknown as Flow['steps'][string];
  const cases = [PASSED_A, FAILED_B];
  const events = story(1, CREATED, started('code'), finished('code', 'ok'), started('check'), finished('check', 'ok', { data: { cases } } as Partial<EventBody>), HAND_ASKED);
  const line = cabecalho(seen(events, { flow }), AT, TICKET);
  assert.equal('intro' in line, false);
  assert.equal(line.heading, 'Decidir o que apareceu');
});

test('janela, critério 27: Aceitar sem prova, no passo que pergunta pelo que ficou sem prova, com o apoio da tabela', () => {
  assert.deepEqual(handStop(hand({ accept: 'send' }, 'unproven')).options, [{ verdict: 'accept', title: 'Aceitar sem prova', help: 'a entrega registra o que não foi provado' }]);
});

test('janela, critério 27: Entregar na base de antes, no passo que pergunta pela base que mudou, com o apoio da tabela', () => {
  assert.deepEqual(handStop(hand({ as_is: 'send' }, 'old_base')).options, [{ verdict: 'as_is', title: 'Entregar na base de antes', help: 'a prova vale para ela' }]);
});

test('janela, critério 27: accept e as_is sem o accepts do passo seguem a linha do destino', () => {
  assert.deepEqual(handStop(hand({ accept: 'code' })).options, [{ verdict: 'accept', title: 'Seguir para Implementar', help: 'accept' }]);
  assert.deepEqual(handStop(hand({ as_is: 'code' })).options, [{ verdict: 'as_is', title: 'Seguir para Implementar', help: 'as_is' }]);
});

test('janela, critério 27: uma resposta que leva à aprovação é Mudar o ticket, com o caminho do ticket no apoio', () => {
  assert.deepEqual(handStop(hand({ f: 'approve' })).options, [{ verdict: 'f', title: 'Mudar o ticket', help: 'edite /x/ticket.md antes de clicar; você aprova de novo' }]);
});

test('janela, critério 27: sem o caminho do ticket, Mudar o ticket sai sem apoio', () => {
  assert.deepEqual(handStop(hand({ f: 'approve' }), { type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: 'a', found: {} } } as EventBody).options, [{ verdict: 'f', title: 'Mudar o ticket' }]);
});

test('janela, critério 27: uma resposta que leva ao passo que entrega é Entregar assim, com o apoio da tabela', () => {
  assert.deepEqual(handStop(hand({ a: 'send' })).options, [{ verdict: 'a', title: 'Entregar assim', help: 'sem corrigir o que foi apontado' }]);
});

test('janela, critério 27: uma resposta que leva direto a delivered é Entregar assim', () => {
  assert.deepEqual(handStop(hand({ d: 'delivered' })).options, [{ verdict: 'd', title: 'Entregar assim', help: 'sem corrigir o que foi apontado' }]);
});

test('janela, critério 27: uma resposta que leva a um passo que roda a prova é Provar de novo, no código de hoje ou no da mudança', () => {
  assert.deepEqual(handStop(hand({ b: 'old' })).options, [{ verdict: 'b', title: 'Provar de novo', help: 'roda a prova outra vez, sem mudar nada' }]);
  assert.deepEqual(handStop(hand({ n: 'new' })).options, [{ verdict: 'n', title: 'Provar de novo', help: 'roda a prova outra vez, sem mudar nada' }]);
});

test('janela, critério 27: continue leva a Continuar com o próximo passo, e continue para a entrega vale a linha da entrega', () => {
  assert.deepEqual(handStop(hand({ continue: 'write' })).options, [{ verdict: 'continue', title: 'Continuar', help: 'o próximo passo é Escrever a prova' }]);
  assert.deepEqual(handStop(hand({ continue: 'send' })).options, [{ verdict: 'continue', title: 'Entregar assim', help: 'sem corrigir o que foi apontado' }]);
});

test('janela, critério 27: uma resposta que leva a quem escreve a prova é Escrever a prova de novo', () => {
  assert.deepEqual(handStop(hand({ c: 'write' })).options, [{ verdict: 'c', title: 'Escrever a prova de novo', help: 'quem a escreve lê o seu texto' }]);
});

test('janela, critério 27: uma resposta que leva a quem planeja é Continuar com o próximo passo, e não Seguir para', () => {
  assert.deepEqual(handStop(hand({ c: 'plan' })).options, [{ verdict: 'c', title: 'Continuar', help: 'o próximo passo é Planejar' }]);
});

test('janela, critério 27: qualquer outra resposta é Seguir para a etapa, com o próprio nome no apoio', () => {
  assert.deepEqual(handStop(hand({ d: 'code', e: 'look' })).options, [
    { verdict: 'd', title: 'Seguir para Implementar', help: 'd' },
    { verdict: 'e', title: 'Seguir para Revisar', help: 'e' },
  ]);
});

test('janela, critério 27: as respostas saem na ordem do fluxo, e cancelled nunca entra', () => {
  assert.deepEqual(handStop(hand({ z: 'code', g: 'cancelled', a: 'send' })).options.map(({ verdict }) => verdict), ['z', 'a']);
});

test('janela, critério 27: dois títulos iguais ganham o nome da resposta no apoio, e três também', () => {
  assert.deepEqual(handStop(hand({ continue: 'plan', fix: 'plan' })).options, [
    { verdict: 'continue', title: 'Continuar', help: 'o próximo passo é Planejar (continue)' },
    { verdict: 'fix', title: 'Continuar', help: 'o próximo passo é Planejar (fix)' },
  ]);
  assert.deepEqual(handStop(hand({ continue: 'plan', fix: 'plan', ok2: 'plan' })).options.map(({ help }) => help), [
    'o próximo passo é Planejar (continue)',
    'o próximo passo é Planejar (fix)',
    'o próximo passo é Planejar (ok2)',
  ]);
});

test('janela, critério 27: dois Seguir para Implementar seguem sem o nome repetido no apoio', () => {
  assert.deepEqual(handStop(hand({ x: 'code', y: 'code' })).options, [
    { verdict: 'x', title: 'Seguir para Implementar', help: 'x' },
    { verdict: 'y', title: 'Seguir para Implementar', help: 'y' },
  ]);
});

test('janela, critério 27: os títulos iguais do passo que aceita sem prova seguem a tabela', () => {
  const options = handStop(hand({ continue: 'plan', fix: 'plan', x: 'code', y: 'code', accept: 'send' }, 'unproven')).options;
  assert.deepEqual(options.map(({ title }) => title), ['Continuar', 'Continuar', 'Seguir para Implementar', 'Seguir para Implementar', 'Aceitar sem prova']);
});

test('janela, critério 27: um caminho do ticket com quebra de linha sai numa linha só no apoio de Mudar o ticket', () => {
  assert.deepEqual(handStop(hand({ f: 'approve' }), FILE_CREATED('/x/ti\ncket.md')).options, [{ verdict: 'f', title: 'Mudar o ticket', help: 'edite /x/ti cket.md antes de clicar; você aprova de novo' }]);
});

test('janela, critério 27: uma resposta com quebra de linha sai crua no verdict e limpa no apoio', () => {
  assert.deepEqual(handStop(hand({ 'a\nb': 'code' })).options, [{ verdict: 'a\nb', title: 'Seguir para Implementar', help: 'a b' }]);
});

test('janela, critério 29: a resposta de texto livre é a primeira, na ordem do fluxo, que leva a quem planeja ou a quem escreve a prova', () => {
  assert.equal(handStop(hand({ x: 'code', y: 'write', z: 'plan' })).textGoesTo, 'y');
  assert.equal(handStop(hand({ z: 'plan', y: 'write' })).textGoesTo, 'z');
});

test('janela, critério 29: um accept que leva a quem planeja, com accepts unproven, é pulado', () => {
  assert.equal(handStop(hand({ accept: 'plan', fix: 'plan' }, 'unproven')).textGoesTo, 'fix');
});

test('janela, critério 29: um as_is que leva a quem planeja, com accepts old_base, também é pulado', () => {
  assert.equal(handStop(hand({ as_is: 'plan', d: 'write' }, 'old_base')).textGoesTo, 'd');
});

test('janela, critério 29: um accept sem accepts no passo conta', () => {
  assert.equal(handStop(hand({ accept: 'plan' })).textGoesTo, 'accept');
});

test('janela, critério 29: sem resposta que leve a quem planeja ou escreve a prova, o campo não existe', () => {
  assert.equal('textGoesTo' in handStop(hand({ x: 'code', a: 'send' })), false);
});

test('janela, critério 29: o nome da resposta sai cru', () => {
  assert.equal(handStop(hand({ 'a\nb': 'plan' })).textGoesTo, 'a\nb');
});

// Parada por limite: a caixa de `PAUSES`, com o que retomar libera, o gasto e a pergunta (critérios 31 e 32).
const LIMIT_DISK: PanelDisk = { limits: { usd: 2, minutes: 30 }, given: { usd: 2, minutes: 30 }, program: 'claude-code' };
const USED_OF = (usd: number, seconds: number) => ({ usage: { usd, seconds, models: ['sonnet'] } });
const PAUSE_AT = (reason: string, step = 'write_proof', extra: object = {}): EventBody => ({ type: 'paused', step, reason, detail: 'acabou', ...extra }) as EventBody;
const SESSION_OF = (step: string, session?: string, visit = 1, interrupted = false): EventBody => ({ type: 'step_started', step, visit, interrupted, ...(session === undefined ? {} : { session }) }) as EventBody;
const BEGIN_LIMIT: EventBody[] = [CREATED, ASKED, APPROVED];
const ASKED_CONTINUE: EventBody = { type: 'asked', step: 'ask_work', question: 'Como seguir?', options: ['continue'] };
const ANSWER_CONTINUE: EventBody = { type: 'answered', step: 'ask_work', verdict: 'continue', text: '' };
const RETRY_LINE = { label: 'Retomar', line: 'Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez.' };

/** O fluxo do exemplo em que a aprovação leva ao passo pedido: a aprovação normal só chega a Escrever a prova. */
function startingAt(step: string): Flow {
  const flow = structuredClone(FLOW);
  (flow.steps.approve as PersonStep).next.approved = step;
  return flow;
}

/** A linha de uma parada por limite, com a caixa dela. Uma linha sem a caixa de um limite é um erro do teste. */
function parada(events: RunEvent[], disk?: PanelDisk, flow?: Flow): { line: RunPanel; stop: PanelResume } {
  const line = panel(seen(events, flow === undefined ? {} : { flow }), AT, undefined, events, disk);
  if (line.type !== 'run') throw new Error(`o painel devolveu uma mensagem: ${line.text}`);
  const stop = line.stop;
  if (stop === undefined || stop.act !== 'resume') throw new Error('a linha não traz a caixa de uma parada por limite');
  return { line, stop: stop as PanelResume };
}

test('janela, critério 31: uma parada de tempo traz o título, a frase, a espera, a pergunta e a caixa de retomar, sem why nem options', () => {
  const events = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof', USED_OF(1.12, 1859)));
  const { line, stop } = parada(events, LIMIT_DISK);
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, 'Parei no limite de tempo. O que já foi feito está guardado.');
  assert.equal(stop.question, 'O tempo acabou no meio de Escrever a prova. Continuo?');
  assert.equal(stop.question, board([seen(events)], AT).cards[0]?.wait?.question);
  assert.equal(stop.since, events.at(-1)?.at);
  assert.equal(stop.ago, 'há 11 h');
  assert.deepEqual(stop.resume, { label: 'Retomar com mais 30 min', line: 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.' });
  assert.equal('why' in stop, false);
  assert.equal('options' in stop, false);
});

test('janela, critério 31: uma parada de gasto traz a frase de gasto, e o why não vem mesmo com o cartão dizendo um', () => {
  const events = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('cost_limit', 'write_proof', USED_OF(2.5, 60)));
  const { line, stop } = parada(events, LIMIT_DISK);
  assert.equal(line.intro, 'Parei no limite de gasto. O que já foi feito está guardado.');
  assert.equal(stop.question, 'O limite de gasto acabou no meio de Escrever a prova. Continuo?');
  assert.equal('why' in stop, false);
  assert.equal(stop.resume.label, 'Retomar com mais US$ 2,00');
});

test('janela, critério 31: o que retomar libera sai com o limite de runtime.json, em minutos com vírgula ou em dólar, e sem ele Retomar', () => {
  const tempo = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof', USED_OF(0.5, 60)));
  const gasto = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('cost_limit', 'write_proof', USED_OF(0.5, 60)));
  const label = (events: RunEvent[], disk?: PanelDisk) => parada(events, disk).stop.resume.label;
  assert.equal(label(tempo, { given: { minutes: 7.5 } }), 'Retomar com mais 7,5 min');
  assert.equal(label(tempo, { given: { minutes: 30 }, limits: { minutes: 60 } }), 'Retomar com mais 30 min');
  assert.equal(label(gasto, { given: { usd: 2 } }), 'Retomar com mais US$ 2,00');
  assert.equal(label(gasto, { given: { usd: 2.5 }, limits: { usd: 5 } }), 'Retomar com mais US$ 2,50');
  assert.equal(label(tempo, { given: { usd: 2 } }), 'Retomar', 'sem o limite que acabou');
  assert.equal(label(tempo, {}), 'Retomar', 'sem given');
  assert.equal(label(tempo), 'Retomar', 'sem disco');
});

test('janela, critério 31: a linha continua a conversa só com um agente que começou, com conversa e claude-code', () => {
  const parou = PAUSE_AT('time_limit', 'write_proof', USED_OF(0.5, 60));
  const continua = 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.';
  assert.equal(parada(story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), parou), LIMIT_DISK).stop.resume.line, continua);
});

test('janela, critério 31: a linha segue da etapa num passo que não começou, sem conversa, com o opencode, sem programa, e num passo de script', () => {
  const segue = 'Retomar segue de Escrever a prova, com um limite igual ao primeiro.';
  const parou = PAUSE_AT('time_limit', 'write_proof', USED_OF(0.5, 60));
  const casos: [string, RunEvent[], PanelDisk][] = [
    ['passo que não começou', story(1, ...BEGIN_LIMIT, parou), LIMIT_DISK],
    ['sem conversa', story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof'), parou), LIMIT_DISK],
    ['opencode', story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), parou), { ...LIMIT_DISK, program: 'opencode' }],
    ['sem programa', story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), parou), { ...LIMIT_DISK, program: undefined }],
  ];
  for (const [nome, events, disk] of casos) assert.equal(parada(events, disk).stop.resume.line, segue, nome);
  const script = story(1, ...BEGIN_LIMIT, PAUSE_AT('time_limit', 'prove_old', USED_OF(0.5, 60)));
  assert.equal(parada(script, LIMIT_DISK, startingAt('prove_old')).stop.resume.line, 'Retomar segue de Provar o código de hoje, com um limite igual ao primeiro.');
});

test('janela, critério 31: quem planeja continua antes da primeira resposta dela, segue de Planejar na mesma conversa depois, e continua numa conversa nova', () => {
  const flow = startingAt('plan');
  const continua = 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.';
  const segue = 'Retomar segue de Planejar, com um limite igual ao primeiro.';
  const parou = PAUSE_AT('time_limit', 'plan', USED_OF(0.5, 60));
  const respondeu = (session: string) => [SESSION_OF('plan', 's1'), finished('plan', 'product_question'), ASKED_CONTINUE, ANSWER_CONTINUE, SESSION_OF('plan', session, 2)];
  assert.equal(parada(story(1, ...BEGIN_LIMIT, SESSION_OF('plan', 's1'), parou), LIMIT_DISK, flow).stop.resume.line, continua, 'antes da resposta');
  assert.equal(parada(story(1, ...BEGIN_LIMIT, ...respondeu('s1'), parou), LIMIT_DISK, flow).stop.resume.line, segue, 'depois, na mesma conversa');
  assert.equal(parada(story(1, ...BEGIN_LIMIT, ...respondeu('s2'), parou), LIMIT_DISK, flow).stop.resume.line, continua, 'depois, numa conversa nova');
});

test('janela, critério 31: o minuto é para baixo, com 59,4 s dá 0 e com 59,6 s dá 1; o dinheiro tem duas casas', () => {
  const gasto = (usd: number, seconds: number, disk: PanelDisk = LIMIT_DISK) => parada(story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof', USED_OF(usd, seconds))), disk).line.usage;
  assert.equal(gasto(0.5, 59.4)?.minutes, 0);
  assert.equal(gasto(0.5, 59.6)?.minutes, 1);
  assert.equal(gasto(0.5, 1859)?.minutes, 30);
  assert.equal(gasto(1.2345, 60, { given: {}, limits: { usd: 2.499 } })?.usd, 1.23);
  assert.equal(gasto(1.2345, 60, { given: {}, limits: { usd: 2.499 } })?.of_usd, 2.5);
  assert.equal(typeof gasto(1.12, 60)?.usd, 'number');
});

test('janela, critério 31: of_minutes tem até quatro casas, e cada of_ falta sem o seu limite', () => {
  const events = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof', USED_OF(0.5, 60)));
  assert.equal(parada(events, { limits: { minutes: 0.1 + 0.1 + 0.1 }, given: {} }).line.usage?.of_minutes, 0.3);
  assert.equal(parada(events, { limits: { minutes: 0.123456 }, given: {} }).line.usage?.of_minutes, 0.1235);
  const so_usd = parada(events, { limits: { usd: 2 }, given: {} }).line.usage;
  assert.equal(so_usd?.of_usd, 2);
  assert.equal('of_minutes' in (so_usd ?? {}), false);
  const so_min = parada(events, { limits: { minutes: 30 }, given: {} }).line.usage;
  assert.equal(so_min?.of_minutes, 30);
  assert.equal('of_usd' in (so_min ?? {}), false);
});

test('janela, critério 31: uma parada em que nenhum evento trouxe usage não traz o campo, mesmo com o agente começado', () => {
  const events = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof'));
  assert.equal('usage' in parada(events, LIMIT_DISK).line, false);
});

test('janela, critério 31: um gasto perdido numa queda traz at_least true; sem a queda o campo não o traz', () => {
  const queda: EventBody = { type: 'step_started', step: 'write_proof', visit: 1, interrupted: true, session: 's1' } as EventBody;
  const perdido: RunEvent[] = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), queda, PAUSE_AT('time_limit', 'write_proof', USED_OF(0.5, 60)));
  assert.equal(parada(perdido, LIMIT_DISK).line.usage?.at_least, true);
  const inteiro = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof', USED_OF(0.5, 60)));
  assert.equal('at_least' in (parada(inteiro, LIMIT_DISK).line.usage ?? {}), false);
});

test('janela, critério 32: o limite do plano, a cota gratuita e o crédito pago têm só a pergunta, o botão que tenta de novo, e nada de intro nem usage', () => {
  const casos: [string, RunEvent[], string][] = [
    ['plano', story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('usage_limit', 'write_proof', { ...USED_OF(0.5, 100), resets_at: '2026-12-02T15:04:00.000Z' })), 'O limite do seu plano acabou no meio de Escrever a prova. Continuo?'],
    ['cota gratuita', story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('free_limit', 'write_proof', USED_OF(0.5, 100))), 'A cota gratuita do opencode acabou no meio de Escrever a prova. Continuo?'],
    ['crédito pago', story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('paid_credits', 'write_proof', USED_OF(0.5, 100))), 'O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?'],
  ];
  for (const [nome, events, question] of casos) {
    const { line, stop } = parada(events, LIMIT_DISK);
    assert.equal(stop.question, question, nome);
    assert.equal(stop.question, board([seen(events)], AT).cards[0]?.wait?.question, nome);
    assert.deepEqual(stop.resume, RETRY_LINE, nome);
    assert.equal('intro' in line, false, nome);
    assert.equal('usage' in line, false, nome);
  }
});

test('janela, critério 32: o why é a hora da volta do cartão, no limite do plano e na cota gratuita, e falta sem ela, com data inválida e no crédito pago', () => {
  const plano = (resets?: string) => story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('usage_limit', 'write_proof', resets === undefined ? {} : { resets_at: resets }));
  const volta = board([seen(plano('2026-12-02T15:04:00.000Z'))], AT).cards[0]?.wait?.why;
  assert.ok(volta);
  assert.equal(parada(plano('2026-12-02T15:04:00.000Z'), LIMIT_DISK).stop.why, volta);
  assert.equal('why' in parada(plano(), LIMIT_DISK).stop, false, 'sem resets_at');
  assert.equal('why' in parada(plano('nao é data'), LIMIT_DISK).stop, false, 'data inválida');
  const cota = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('free_limit', 'write_proof', { resets_at: '2026-12-02T15:04:00.000Z' }));
  assert.equal(parada(cota, LIMIT_DISK).stop.why, volta, 'cota gratuita');
  const credito = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('paid_credits', 'write_proof', { resets_at: '2026-12-02T15:04:00.000Z' }));
  assert.equal('why' in parada(credito, LIMIT_DISK).stop, false, 'crédito pago');
});

test('janela, critério 32: a espera por outra execução não traz título, intro, gasto nem caixa, e um motivo que não é um dos cinco não traz intro, gasto nem a caixa de aprovação', () => {
  const espera = story(1, CREATED, WAIT_TICKET);
  const parado = cabecalho(seen(espera), AT, TICKET, espera, LIMIT_DISK);
  assert.equal('heading' in parado, false);
  assert.equal('intro' in parado, false);
  assert.equal('usage' in parado, false);
  assert.equal('stop' in parado, false);
  // Um motivo que o quadro não conhece ganha a caixa que só o terminal resolve: título e caixa, sem intro nem gasto.
  const motivo = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('motivo_novo', 'write_proof', USED_OF(0.5, 100)));
  const novo = inteira(seen(motivo), AT, TICKET, motivo, LIMIT_DISK);
  assert.equal('intro' in novo, false);
  assert.equal('usage' in novo, false);
  assert.notEqual(novo.heading, 'Aprovar');
  assert.equal(novo.stop?.act, 'terminal');
});

// Janela, critérios 33 e 35: a caixa de uma queda, de uma falha, do que só o terminal resolve, e da nova prova abandonada pela metade.

/** A linha inteira de uma execução que pode ser lida, com a caixa como a união de `RunPanel`. Uma mensagem no lugar dela é um erro do teste. */
function inteira(one: Seen, at: string, ticket?: string, events?: RunEvent[], disk?: PanelDisk): RunPanel {
  const line = panel(one, at, ticket, events, disk);
  if (line.type !== 'run') throw new Error(`o painel devolveu uma mensagem: ${line.text}`);
  return line;
}

/** Uma hora local, montada pela data da máquina: a conta de `às HH:MM` e `em DD/MM` não depende do fuso de quem roda o teste. */
function local(year: number, month: number, day: number, hour: number, minute: number): string {
  return new Date(year, month, day, hour, minute).toISOString();
}

/** Uma execução que caiu: o condutor morreu, e o estado é a falha por interrupção, como `state.ts` a grava. */
function caiu(events: RunEvent[], extra: Partial<Seen> = {}): Seen {
  const one = seen(events, extra);
  return { ...one, state: { ...one.state!, status: 'failed', reason: 'interrupted', detail: 'o condutor morreu' } };
}

/** O botão que retoma uma queda ou uma falha: retomar não abre limite novo. */
const RESUME = { label: 'Retomar deste passo', line: 'Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam.' };
/** Uma falha gravada no passo de escrever a prova, com o motivo dado e o texto dado. */
const FAILED_WRITE = (detail: string, reason = 'agent_failed'): EventBody => ({ type: 'failed', step: 'write_proof', reason, detail }) as EventBody;
/** A espera de outra execução no passo de escrever a prova. */
const WAIT_WRITING: EventBody = { ...WAIT_TICKET, step: 'write_proof' } as EventBody;
/** A entrada numa fila de vaga de agente, no passo de escrever a prova. */
const QUEUED: EventBody = { type: 'queued', step: 'write_proof', slot: 'agent' } as EventBody;
/** O texto da pergunta de uma nova prova abandonada pela metade. */
const HALF_QUESTION = 'A nova prova estava sendo abandonada e parou no meio.';
/** A frase de uma parada que o quadro não conhece. */
const UNKNOWN = 'A execução parou por um motivo que esta janela não conhece.';

test('janela, critério 33: uma queda no mesmo dia põe a hora na frase, a pergunta e o lugar do cartão, e o botão que retoma', () => {
  const now = local(2026, 0, 1, 18, 0);
  const one = caiu(story(1, CREATED, ASKED, APPROVED, WRITE), { diedAt: local(2026, 0, 1, 14, 32) });
  const line = inteira(one, now);
  const card = board([one], now).cards[0]?.wait;
  const stop = line.stop as PanelResume;
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, 'O Ovenbird caiu às 14:32');
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'A execução parou sem terminar. Retomo?');
  assert.equal(stop.question, card?.question);
  assert.equal(stop.why, 'O Ovenbird caiu no meio de Escrever a prova.');
  assert.equal(stop.why, card?.why);
  assert.equal(stop.since, local(2026, 0, 1, 14, 32));
  assert.equal(stop.ago, 'há 3 h');
  assert.deepEqual(stop.resume, RESUME);
});

test('janela, critério 33: uma queda em outro dia põe o dia e a hora na frase', () => {
  const one = caiu(story(1, CREATED, ASKED, APPROVED, WRITE), { diedAt: local(2026, 0, 1, 14, 32) });
  assert.equal(inteira(one, local(2026, 0, 2, 9, 0)).intro, 'O Ovenbird caiu em 01/01, às 14:32');
});

test('janela, critério 33: uma queda numa aprovação tem o título Aprovar, a frase de queda e o botão que retoma', () => {
  const one = caiu(story(1, CREATED, ASKED), { diedAt: local(2026, 0, 1, 14, 32) });
  const line = inteira(one, local(2026, 0, 1, 18, 0));
  const stop = line.stop as PanelResume;
  assert.equal(line.heading, 'Aprovar');
  assert.equal(line.intro, 'O Ovenbird caiu às 14:32');
  assert.equal(stop.act, 'resume');
  assert.deepEqual(stop.resume, RESUME);
});

test('janela, critério 33: uma queda antes de uma pergunta de passo de pessoa tem o título Decidir o que apareceu, e retoma', () => {
  const events = story(1, CREATED, ASKED, APPROVED, WRITE, finished('write_proof', 'product_question'));
  const line = inteira(caiu(events, { diedAt: local(2026, 0, 1, 14, 32) }), local(2026, 0, 1, 18, 0));
  assert.equal(line.heading, 'Decidir o que apareceu');
  assert.equal(line.intro, 'O Ovenbird caiu às 14:32');
  assert.equal((line.stop as PanelResume).act, 'resume');
});

test('janela, critério 33: uma queda no fim da entrega não tem título, e traz a hora e a frase de terminar', () => {
  const events = story(1, ...DELIVERED.slice(0, -1));
  const line = inteira(caiu(events, { diedAt: local(2026, 0, 1, 14, 32) }), local(2026, 0, 1, 18, 0));
  assert.equal('heading' in line, false);
  assert.equal(line.intro, 'O Ovenbird caiu às 14:32');
  assert.equal((line.stop as PanelResume).why, 'O Ovenbird caiu ao terminar.');
});

test('janela, critério 33: uma queda sem hora não tem intro, since nem ago, e traz a pergunta e o botão', () => {
  const one = caiu(story(1, CREATED, ASKED, APPROVED, WRITE));
  const sem = { ...one, state: { ...one.state!, lastAt: '' } };
  const line = inteira(sem, AT);
  const stop = line.stop as PanelResume;
  assert.equal('intro' in line, false);
  assert.equal('since' in stop, false);
  assert.equal('ago' in stop, false);
  assert.equal(stop.question, 'A execução parou sem terminar. Retomo?');
  assert.deepEqual(stop.resume, RESUME);
});

test('janela, critério 33: uma falha que o quadro sabe dizer traz o título, a frase do passo, Retomo? com o detalhe e o botão', () => {
  const events = story(1, CREATED, ASKED, APPROVED, WRITE, FAILED_WRITE('o programa saiu com 1'));
  const line = inteira(seen(events, { failedStep: 'write_proof' }), AT);
  const stop = line.stop as PanelResume;
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, 'A execução falhou em Escrever a prova.');
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'Retomo?');
  assert.equal(stop.why, 'o programa saiu com 1');
  assert.equal(stop.since, events.at(-1)?.at);
  assert.equal(stop.ago, 'há 11 h');
  assert.deepEqual(stop.resume, RESUME);
});

test('janela, critério 33: uma falha sem detalhe não traz o motivo, e o resto segue', () => {
  const events = story(1, CREATED, ASKED, APPROVED, WRITE, FAILED_WRITE(''));
  const stop = inteira(seen(events, { failedStep: 'write_proof' }), AT).stop as PanelResume;
  assert.equal('why' in stop, false);
  assert.equal(stop.question, 'Retomo?');
});

test('janela, critério 33: uma falha de testes do projeto põe a frase do quadro em intro, e a pergunta Retomo?', () => {
  const one = seen(story(1, CREATED, ASKED, APPROVED, WRITE, FAILED_WRITE('', 'checks_failing')), { failedStep: 'write_proof' });
  const line = inteira(one, AT);
  assert.equal(line.intro, 'Os testes do projeto já falham antes da mudança.');
  assert.equal(line.intro, board([one], AT).cards[0]?.wait?.question);
  assert.equal((line.stop as PanelResume).question, 'Retomo?');
});

test('janela, critério 35: uma falha sem o passo gravado é terminal: a pergunta de motivo desconhecido, o motivo, e sem intro, botão nem comando', () => {
  const line = inteira(seen(story(1, CREATED, ASKED, APPROVED, WRITE, FAILED_WRITE('o programa saiu com 1'))), AT);
  const stop = line.stop as PanelTerminal;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, UNKNOWN);
  assert.equal(stop.why, 'agent_failed');
  assert.equal(line.intro, undefined);
  assert.equal('resume' in stop, false);
  assert.equal('hint' in stop, false);
});

test('janela, critério 35: um erro na conta do quadro é terminal, e a linha segue com a caixa que só o terminal resolve', () => {
  const good = seen(story(1, CREATED, ASKED, APPROVED, WRITE, FAILED_WRITE('o programa saiu com 1')), { failedStep: 'write_proof' });
  // O fluxo muda depois de o estado ser calculado: o passo gravado não pode mais ser lido pela regra do quadro.
  const flow = structuredClone(FLOW);
  (flow.steps as Record<string, unknown>).write_proof = null;
  const stop = inteira({ ...good, flow }, AT).stop as PanelTerminal;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, UNKNOWN);
  assert.equal('resume' in stop, false);
});

test('janela, critério 35: uma parada que o quadro não conhece é terminal, com o motivo gravado e sem intro, botão nem comando', () => {
  const events = story(1, CREATED, ASKED, APPROVED, SESSION_OF('write_proof', 's1'), PAUSE_AT('lua_cheia', 'write_proof'));
  const line = inteira(seen(events), AT);
  const stop = line.stop as PanelTerminal;
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, undefined);
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, UNKNOWN);
  assert.equal(stop.why, 'lua_cheia');
  assert.equal('resume' in stop, false);
  assert.equal('options' in stop, false);
  assert.equal('hint' in stop, false);
});

test('janela, critério 35: a espera de outra execução em Escrever a prova tem a pergunta, o motivo do cartão e o comando; sem caminho presa, não tem caixa', () => {
  const events = story(1, CREATED, ASKED, APPROVED, WRITE, WAIT_WRITING);
  const presa = inteira(seen(events, { awaited: ['Rode a execução bbbbbb antes.'] }), AT);
  const stop = presa.stop as PanelTerminal;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, 'A espera por outra execução precisa de você.');
  assert.equal(stop.why, 'Rode a execução bbbbbb antes.');
  assert.equal(stop.hint, 'Para cancelar: ovenbird cancel aaaaaa');
  const anda = cabecalho(seen(events, { awaited: [null] }), AT);
  assert.equal('heading' in anda, false);
  assert.equal('intro' in anda, false);
  assert.equal('stop' in anda, false);
});

test('janela, critério 35: uma fila presa por machine.json é terminal, com o erro do cartão e o comando; sem o erro, a fila segue sem caixa', () => {
  const events = story(1, CREATED, ASKED, APPROVED, QUEUED);
  const presa = inteira(seen(events, { hasBadMachine: true, machineProblem: 'machine.json: não é JSON' }), AT);
  const stop = presa.stop as PanelTerminal;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, 'A fila parou: machine.json tem um erro.');
  assert.equal(stop.why, 'machine.json: não é JSON');
  assert.equal(stop.hint, 'Para cancelar: ovenbird cancel aaaaaa');
  assert.equal(cabecalho(seen(events), AT).stop, undefined);
});

test('janela, critério 35: uma nova prova abandonada pela metade é terminal antes da parada por limite, sem o comando de terminar', () => {
  const events = story(1, ...BEGIN_LIMIT, SESSION_OF('write_proof', 's1'), PAUSE_AT('time_limit', 'write_proof', USED_OF(1.12, 1859)));
  const line = inteira(seen(events), AT, undefined, events, { ...LIMIT_DISK, halfAbandoned: true });
  const stop = line.stop as PanelTerminal;
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, undefined);
  assert.equal(line.usage, undefined);
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, HALF_QUESTION);
  assert.equal(stop.since, events.at(-1)?.at);
  assert.equal(stop.ago, 'há 11 h');
  assert.equal('hint' in stop, false);
  assert.equal('why' in stop, false);
  assert.equal('resume' in stop, false);
  assert.equal('options' in stop, false);
  // Sem a conferência, a mesma parada segue com o botão que retoma.
  const parado = inteira(seen(events), AT, undefined, events, { ...LIMIT_DISK, halfAbandoned: false });
  assert.equal((parado.stop as PanelResume).act, 'resume');
});

test('janela, critério 35: a nova prova abandonada vale antes de uma queda e de uma aprovação, e uma execução que anda não tem caixa', () => {
  const queda = inteira(caiu(story(1, CREATED, ASKED, APPROVED, WRITE), { diedAt: local(2026, 0, 1, 14, 32) }), AT, undefined, undefined, { halfAbandoned: true });
  assert.equal((queda.stop as PanelTerminal).question, HALF_QUESTION);
  const aprova = inteira(seen(story(1, CREATED, ASKED)), AT, undefined, undefined, { halfAbandoned: true });
  assert.equal((aprova.stop as PanelTerminal).question, HALF_QUESTION);
  assert.equal((aprova.stop as PanelTerminal).act, 'terminal');
  const andando = story(1, CREATED, ASKED, APPROVED, WRITE);
  assert.equal(inteira(seen(andando), AT, undefined, andando, { halfAbandoned: true }).stop, undefined);
});

/** Os textos de cancelar que os casos dos critérios 36 e 38 repetem. */
const FICA = 'O ticket, o registro e a mudança feita até aqui ficam guardados.';
const SEM_BRANCH = 'Nenhuma branch é criada.';
const SAI = (title: string): string => `“${title}” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.`;
/** O `cancel` de uma execução que sai do quadro, com os itens que ela traz. */
const CANCEL = (title: string, ...points: string[]) => ({ title: 'Cancelar esta execução?', line: SAI(title), points, button: 'Cancelar a execução' });
/** O `cancel` de abandonar uma nova prova: sem `points`, e com a branch da entrega que volta a valer. */
const ABANDONAR = (title: string, branch: string) => ({
  title: 'Abandonar a nova prova?',
  line: `“${title}” volta a valer como foi entregue, na branch ${branch}. O que a nova prova fez não fica guardado.`,
  button: 'Abandonar a nova prova',
});
const SEM_ETAPA: Times = { stages: [], total: 0, waiting: 0 };
const GASTO = { usd: '0,47', incomplete: false };
const PROVE_D: EventBody = { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 'd' } as EventBody;
const REOPENED_D: EventBody = { ...REOPENED, tree: 'd' } as EventBody;
const PROVED_OLD: EventBody = finished('prove_old', 'ready_changed', { data: { side: 'old', proof: 1, cases: [] } } as Partial<EventBody>);
const PROVED_NEW: EventBody = finished('prove', 'passed', { data: { side: 'new', proof: 1, cases: [], checks: [] } } as Partial<EventBody>);
/** Uma nova prova que chegou a entregar: a entrega nova fica com a branch dada, e sem `ended`, como numa queda no fim dela. */
const NEW_DELIVERY = (branch: string): EventBody[] => [
  ...DELIVERED,
  REOPENED_D,
  started('prove_old'),
  PROVED_OLD,
  PROVE_D,
  PROVED_NEW,
  started('review'),
  finished('review', 'skipped'),
  started('deliver'),
  finished('deliver', 'done', { data: { delivery: { branch, commit: 'c', base: 'b', attention: [] } } } as Partial<EventBody>),
];

test('janela, critério 36: uma aprovação traz Cancelar esta execução?, a frase, os dois itens fixos e o botão', () => {
  const line = inteira(seen(WAITING()), AT);
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH));
});

test('janela, critério 36: uma pergunta de passo de pessoa traz o cancelar, com os dois itens fixos', () => {
  const line = inteira(seen(story(1, ...tester({ stop: MISSING }))), AT);
  assert.equal(line.stop?.act, 'answer');
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH));
});

test('janela, critério 36: uma parada por limite de créditos pagos traz o cancelar, com o gasto da etiqueta', () => {
  const line = inteira(seen(story(1, ...BEGIN_LIMIT, WRITE, PAUSE_AT('paid_credits')), { times: SIX_MINUTES, spent: GASTO }), AT);
  assert.equal(line.stop?.act, 'resume');
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH, 'O gasto até aqui, US$ 0,47, continua contado.'));
});

test('janela, critério 36: uma queda traz o cancelar, com os dois itens fixos', () => {
  const line = inteira(caiu(story(1, CREATED, ASKED, APPROVED, WRITE)), AT);
  assert.equal(line.stop?.act, 'resume');
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH));
});

test('janela, critério 36: uma falha conhecida traz o cancelar, com os dois itens fixos', () => {
  const one = seen(story(1, CREATED, ASKED, APPROVED, WRITE, FAILED_WRITE('o programa saiu com 1')), { failedStep: 'write_proof' });
  const line = inteira(one, AT);
  assert.equal(line.stop?.act, 'resume');
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH));
});

test('janela, critério 36: um gasto com ao menos sai com ao menos no item, como na última etiqueta do quadro', () => {
  const line = inteira(seen(WAITING(), { times: SIX_MINUTES, spent: { usd: '0,47', incomplete: true } }), AT);
  assert.equal(line.chips.at(-1), 'ao menos US$ 0,47');
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH, 'O gasto até aqui, ao menos US$ 0,47, continua contado.'));
});

test('janela, critério 36: sem etiqueta de gasto o item do gasto não vem, com tempo sem gasto ou com gasto sem etapa', () => {
  const semGasto = inteira(seen(WAITING(), { times: SIX_MINUTES }), AT);
  assert.deepEqual(semGasto.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH));
  const semEtapa = inteira(seen(WAITING(), { times: SEM_ETAPA, spent: GASTO }), AT);
  assert.deepEqual(semEtapa.stop?.cancel, CANCEL('Frete grátis', FICA, SEM_BRANCH));
});

test('janela, critério 36: uma queda depois de a branch ser gravada não traz o item de nenhuma branch', () => {
  const events = [...DELIVERED.slice(0, 16), { type: 'branching', step: 'deliver', branch: 'fix/x', commit: 'b', base: 'a' } as EventBody];
  const line = inteira(caiu(story(1, ...events)), AT);
  assert.deepEqual(line.stop?.cancel, CANCEL('Frete grátis', FICA));
});

test('janela, critério 36: sem título, a frase do cancelar usa o identificador da execução', () => {
  const line = inteira(seen(WAITING(), { title: '' }), AT);
  assert.deepEqual(line.stop?.cancel, CANCEL('aaaaaa', FICA, SEM_BRANCH));
});

test('janela, critério 36: uma parada que só o terminal resolve não traz cancelar, nos quatro casos', () => {
  const lua = story(1, CREATED, ASKED, APPROVED, SESSION_OF('write_proof', 's1'), PAUSE_AT('lua_cheia', 'write_proof'));
  const espera = story(1, CREATED, ASKED, APPROVED, WRITE, WAIT_WRITING);
  const fila = story(1, CREATED, ASKED, APPROVED, QUEUED);
  const nova = story(1, ...DELIVERED, REOPENED, started('prove_old'), PAUSE_AT('lua_cheia', 'prove_old'));
  const lines = [
    inteira(seen(lua), AT),
    inteira(seen(espera, { awaited: ['Rode a execução bbbbbb antes.'] }), AT),
    inteira(seen(fila, { hasBadMachine: true, machineProblem: 'machine.json: não é JSON' }), AT),
    inteira(seen(nova), AT),
  ];
  for (const line of lines) {
    assert.equal(line.stop?.act, 'terminal');
    assert.equal(line.stop?.cancel, undefined);
  }
});

test('janela, critério 38: uma nova prova parada em prove_old por créditos pagos traz Abandonar a nova prova, com a branch da entrega de antes', () => {
  const events = story(1, ...DELIVERED, REOPENED, started('prove_old'), PAUSE_AT('paid_credits', 'prove_old'));
  const line = inteira(seen(events, { times: SIX_MINUTES, spent: GASTO }), AT);
  assert.equal(line.stop?.act, 'resume');
  assert.deepEqual(line.stop?.cancel, ABANDONAR('Frete grátis', 'fix/x'));
});

test('janela, critério 38: uma nova prova com uma pergunta em ask_proof traz o mesmo botão, com a resposta', () => {
  const events = story(1, ...DELIVERED, REOPENED, started('prove_old'), finished('prove_old', 'not_reproduced', { data: { side: 'old', proof: 1, cases: [] } } as Partial<EventBody>), ASK_OTHER);
  const line = inteira(seen(events, { times: SIX_MINUTES, spent: GASTO }), AT);
  assert.equal(line.stop?.act, 'answer');
  assert.deepEqual(line.stop?.cancel, ABANDONAR('Frete grátis', 'fix/x'));
});

test('janela, critério 38: uma nova prova que troca o ticket e pede a aprovação traz o mesmo botão', () => {
  const changed = { type: 'answered', step: 'ask_proof', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'b', found: {} } } as EventBody;
  const asked = { type: 'asked', step: 'ask_proof', question: 'Como seguir?', options: ['redo_proof', 'recheck', 'change_ticket', 'cancel'] } as EventBody;
  const events = story(1, ...DELIVERED, REOPENED, started('prove_old'), finished('prove_old', 'not_reproduced', { data: { side: 'old', proof: 1, cases: [] } } as Partial<EventBody>), asked, changed, ASKED);
  const line = inteira(seen(events, { times: SIX_MINUTES, spent: GASTO }), AT);
  assert.equal(line.stop?.act, 'approve');
  assert.deepEqual(line.stop?.cancel, ABANDONAR('Frete grátis', 'fix/x'));
});

test('janela, critério 38: uma nova prova que já gravou outra branch e caiu na entrega diz a branch da entrega de antes', () => {
  const events = [...DELIVERED, REOPENED_D, started('prove_old'), PROVED_OLD, PROVE_D, PROVED_NEW, started('review'), finished('review', 'skipped'), started('deliver'), { type: 'branching', step: 'deliver', branch: 'fix/x-2', commit: 'c', base: 'b' } as EventBody];
  const line = inteira(caiu(story(1, ...events)), AT);
  assert.equal(line.stop?.act, 'resume');
  assert.deepEqual(line.stop?.cancel, ABANDONAR('Frete grátis', 'fix/x'));
});

test('janela, critério 38: uma entrega reaberta duas vezes diz a branch da segunda entrega, e não a da primeira', () => {
  const events = [
    ...NEW_DELIVERY('fix/x-2'),
    { type: 'ended', state: 'delivered' } as EventBody,
    { type: 'reopened', step: 'deliver', base: 'c', tree: 'e' } as EventBody,
    started('prove_old', 2),
    PAUSE_AT('paid_credits', 'prove_old'),
  ];
  const line = inteira(seen(story(1, ...events)), AT);
  assert.equal(line.stop?.act, 'resume');
  assert.deepEqual(line.stop?.cancel, ABANDONAR('Frete grátis', 'fix/x-2'));
});

test('janela, critério 38: uma branch de entrega com quebra de linha no nome sai numa linha só', () => {
  const events = [
    ...DELIVERED.slice(0, 16),
    finished('deliver', 'done', { data: { delivery: { branch: 'fix/x\nnova', commit: 'b', base: 'a', attention: [] } } } as Partial<EventBody>),
    { type: 'ended', state: 'delivered' } as EventBody,
    REOPENED,
    started('prove_old'),
    PAUSE_AT('paid_credits', 'prove_old'),
  ];
  const line = inteira(seen(story(1, ...events)), AT);
  assert.deepEqual(line.stop?.cancel, ABANDONAR('Frete grátis', 'fix/x nova'));
});

test('janela, critério 38: uma nova prova abandonada pela metade é terminal, sem hint nem resume, com o cancelar que diz fix/x', () => {
  const events = story(1, ...NEW_DELIVERY('fix/x-2'));
  const line = inteira(caiu(events), AT, undefined, undefined, { halfAbandoned: true });
  const stop = line.stop as PanelTerminal;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, HALF_QUESTION);
  assert.equal('hint' in stop, false);
  assert.equal('resume' in stop, false);
  assert.deepEqual(stop.cancel, ABANDONAR('Frete grátis', 'fix/x'));
});
