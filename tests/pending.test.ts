import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import { type Candidate, type PendingItem, pendingItems } from '../src/evaluation/pending.ts';
import type { Facts } from '../src/evaluation/stats.ts';
import { accepted, defect, delivery, mistake, noCase, refused, run, single } from './reviews.ts';
import { small, scope } from './shorts.ts';
import { commit } from './tickets.ts';
import { flow, person, script, World } from './world.ts';
import { inBox } from './saved.ts';

/** Um instante depois de todos os eventos dos casos puros: é o minuto 600, 10 h depois de 00:00. */
const LATER = Date.UTC(2026, 0, 1, 10, 0);

const askFlow = (question: string): Flow => flow('build', {
  build: script('build', { done: 'delivered', stop: 'ask' }),
  ask: person({ continue: 'build', cancel: 'cancelled' }, question),
}) as Flow;

const ASK = askFlow('Tento de novo?');

const APPROVE = flow('approve', {
  approve: { ...person({ approved: 'build', approved_short: 'build', change_ticket: 'approve', cancel: 'cancelled' }, 'Aprova o ticket?'), approves: 'ticket' },
  build: script('build', { done: 'delivered' }),
}) as Flow;

const STARTED = { type: 'step_started' as const, step: 'build', visit: 1, interrupted: false };
const STOPPED = { type: 'step_finished' as const, step: 'build', verdict: 'stop' };

function candidate(facts: Facts, conducted: Flow = ASK, extra: Partial<Candidate> = {}): Candidate {
  return { ...facts, title: `ticket ${facts.id}`, flow: conducted, step: facts.state.current, ...extra };
}

const kinds = (items: PendingItem[]) => items.map(({ run, kind }) => `${run} ${kind}`);

test('conversa, critério 1: cada linha de Quem entra vira um item, e só ela', () => {
  const question = run('aaaaaa', ASK, 1, [STARTED, STOPPED, { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'cancel'] }]);
  const approval = run('bbbbbb', APPROVE, 1, [
    { type: 'step_started', step: 'approve', visit: 1, interrupted: false },
    { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved'] },
  ]);
  const pause = run('cccccc', ASK, 1, [STARTED, { type: 'paused', step: 'build', reason: 'usage_limit', detail: 'o plano chegou ao limite' }]);
  const failure = run('dddddd', ASK, 1, [STARTED, { type: 'failed', step: 'build', reason: 'checks_failing', detail: 'um teste caiu' }]);
  const running = run('eeeeee', ASK, 1, [STARTED]);
  const cancelled = run('hhhhhh', ASK, 1, [{ type: 'ended', state: 'cancelled' }]);
  const accepting = delivery('gggggg', 5, accepted(6));
  const unreviewed = delivery('ffffff', 7);
  const items = pendingItems([
    candidate(question), candidate(approval, APPROVE), candidate(pause), candidate(failure), candidate(running), candidate(cancelled),
    candidate(accepting), candidate(unreviewed),
  ], LATER).items;
  assert.deepEqual(kinds(items), ['aaaaaa question', 'bbbbbb approval', 'cccccc pause', 'dddddd failure', 'ffffff review']);
});

test('conversa, critério 1: uma recusa com dois itens sem caso dá dois casos e nenhuma avaliação', () => {
  // Os registros são o 5 (recusa) e o 6 (defeito), e o mais novo vem primeiro.
  const facts = delivery('iiiiii', 5, refused(6, 'a cor voltou'), defect(7, 'soma errada'));
  const items = pendingItems([candidate(facts)], LATER).items;
  assert.deepEqual(kinds(items), ['iiiiii case', 'iiiiii case']);
  assert.deepEqual(items.map(({ text }) => text), ['#6 (defeito): soma errada', '#5 (recusa): a cor voltou']);
});

test('conversa, critério 1: uma avaliação retirada com engano volta como avaliação', () => {
  // O aceite é o registro 5; o engano aponta para ele.
  const facts = delivery('kkkkkk', 5, accepted(6), mistake(5, 7));
  assert.deepEqual(kinds(pendingItems([candidate(facts)], LATER).items), ['kkkkkk review']);
});

test('conversa, critério 1: uma entrega aceita com o caso já registrado fica fora', () => {
  // O defeito é o registro 6, e o caso dele é o próprio 6.
  const facts = delivery('llllll', 5, accepted(6), defect(7, 'soma errada'), noCase(6, 8));
  assert.deepEqual(kinds(pendingItems([candidate(facts)], LATER).items), []);
});

test('conversa, critério 2: parados antes, depois casos, depois avaliações; do mais recente para o mais antigo', () => {
  const failure = run('gggggg', ASK, 100, [STARTED, { type: 'failed', step: 'build', reason: 'checks_failing', detail: 'x', minute: 180 }]);
  const limit = run('ffffff', ASK, 100, [STARTED, { type: 'paused', step: 'build', reason: 'usage_limit', detail: 'x', minute: 120 }]);
  const question = run('zzzzzz', ASK, 100, [STARTED, { ...STOPPED, minute: 110 }, { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue'], minute: 120 }]);
  const refusedFirst = delivery('eeeeee', 60, refused(540, 'x'));
  const refusedOld = delivery('dddddd', 300, refused(360, 'y'));
  const unreviewed = delivery('aaaaaa', 599);
  const published = delivery('cccccc', 480, { type: 'published', repository: 'repo', into: 'main', url: 'u', minute: 599 });
  const old = delivery('bbbbbb', 420);
  const items = pendingItems([refusedFirst, unreviewed, published, old, refusedOld, failure, limit, question].map((f) => candidate(f)), LATER).items;
  assert.deepEqual(items.map(({ run }) => run), ['gggggg', 'ffffff', 'zzzzzz', 'eeeeee', 'dddddd', 'aaaaaa', 'cccccc', 'bbbbbb']);
});

test('conversa, critério 3: entrega de exemplo sem avaliação só conta; pergunta de exemplo entra; loja-exemplo não é de exemplo', () => {
  const demo = run('aaaaaa', single, 2, [STARTED, { type: 'step_finished', step: 'build', verdict: 'done' }, { type: 'ended', state: 'delivered' }], 'demo');
  const demoQuestion = run('cccccc', ASK, 1, [STARTED, STOPPED, { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue'] }], 'demo');
  const realExampleName = run('dddddd', single, 2, [STARTED, { type: 'step_finished', step: 'build', verdict: 'done' }, { type: 'ended', state: 'delivered' }], 'loja-exemplo');
  const { items, examples } = pendingItems([demo, demoQuestion, realExampleName].map((f) => candidate(f, f === demoQuestion ? ASK : single)), LATER);
  assert.equal(examples, 1);
  assert.deepEqual(kinds(items), ['cccccc question', 'dddddd review']);
});

test('conversa, critério 5: releases é o limite inteiro, e só em limite de gasto ou de tempo', () => {
  const limits = { usd: 10, minutes: 45 };
  const cost = run('aaaaaa', ASK, 1, [STARTED, { type: 'paused', step: 'build', reason: 'cost_limit', detail: 'x' }]);
  const time = run('bbbbbb', ASK, 1, [STARTED, { type: 'paused', step: 'build', reason: 'time_limit', detail: 'x' }]);
  const plan = run('cccccc', ASK, 1, [STARTED, { type: 'paused', step: 'build', reason: 'usage_limit', detail: 'x' }]);
  const { items } = pendingItems([candidate(cost, ASK, { limits }), candidate(time, ASK, { limits }), candidate(plan, ASK, { limits })], LATER);
  assert.deepEqual(items.map(({ releases }) => releases), [{ usd: 10 }, { minutes: 45 }, undefined]);
  const [withoutLimits] = pendingItems([candidate(cost)], LATER).items;
  assert.equal('releases' in withoutLimits!, false, 'sem runtime.json legível, a chave não existe');
});

test('conversa, critério 6: waiting_seconds, since e seen vêm do último evento e do relógio dado', () => {
  const facts = run('aaaaaa', ASK, 1, [STARTED, { ...STOPPED, minute: 2 }, { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue'], minute: 20 }]);
  const [item] = pendingItems([candidate(facts)], Date.UTC(2026, 0, 1, 0, 50)).items;
  assert.equal(item!.since, '2026-01-01T00:20:00.000Z');
  assert.equal(item!.waiting_seconds, 30 * 60);
  assert.equal(item!.seen, facts.state.lastSeq);
});

// Comandos: execuções escritas à mão, como o programa as deixaria.

/** Agora, uma vez só: as idades de cada execução saem dele. */
const NOW = Date.now();

const ago = (seconds: number): string => new Date(NOW - seconds * 1000).toISOString();

type Event = { body: Record<string, unknown>; ago: number };

/** Uma execução em `runs/<id>`, com os eventos dados e a trava solta. */
function writeRun(world: World, id: string, events: Event[], options: { title?: string; flow?: object; runtime?: object; project?: string; ticket?: string; repository?: string } = {}): void {
  const dir = world.runPath(id);
  fs.mkdirSync(`${dir}/flow`, { recursive: true });
  fs.writeFileSync(`${dir}/ticket.md`, options.ticket ?? `# ${options.title ?? 'Um ticket'}\n`);
  fs.writeFileSync(`${dir}/lock`, '');
  fs.writeFileSync(`${dir}/project.json`, JSON.stringify({ version: 1, name: options.project ?? 'loja', repository: options.repository ?? 'repo', flow: 'flow/flow.json' }));
  fs.writeFileSync(`${dir}/flow/flow.json`, JSON.stringify(options.flow ?? ASK));
  if (options.runtime !== undefined) fs.writeFileSync(`${dir}/runtime.json`, JSON.stringify(options.runtime));
  const lines = events.map(({ body, ago: seconds }, i) => JSON.stringify({ v: 1, seq: i + 1, at: ago(seconds), ...body }));
  fs.writeFileSync(`${dir}/events.jsonl`, lines.join('\n') + '\n');
}

const created = (project = 'loja', seconds = 3600): Event => ({ body: { type: 'run_created', project, flow: 'teste' }, ago: seconds });
const started = (seconds: number): Event => ({ body: STARTED, ago: seconds });

/** Uma execução parada numa pergunta, `seconds` atrás. */
function question(world: World, id: string, seconds: number, { title = 'Um ticket', project = 'loja', text = 'Tento de novo?' } = {}): void {
  writeRun(world, id, [
    created(project, seconds + 5),
    started(seconds + 4),
    { body: STOPPED, ago: seconds + 3 },
    { body: { type: 'asked', step: 'ask', question: text, options: ['continue', 'cancel'] }, ago: seconds },
  ], { title, project, flow: askFlow(text) });
}

function pendingLines(world: World, ...args: string[]): { code: number | null; out: string[] } {
  const result = world.cli('pending', ...args);
  return { code: result.code, out: result.out.split('\n') };
}

test('conversa, critério 5: a tela é a do ticket, com as três execuções do exemplo', async (t) => {
  const w = new World(t);
  question(w, 'k5gfns', 300, { title: 'Compra de exatamente R$ 100 paga frete', project: 'loja' });
  writeRun(w, 'p20xza', [created('loja', 7205), started(7204), { body: { type: 'paused', step: 'build', reason: 'cost_limit', detail: 'o gasto chegou ao limite' }, ago: 7200 }], {
    title: 'Trocar a cor do botão', runtime: { version: 1, roles: {}, limits: { usd: 10, minutes: 45 } },
  });
  writeRun(w, 'a1b2c3', [
    created('site', 3 * 86400 + 5),
    started(3 * 86400 + 4),
    { body: { type: 'step_finished', step: 'build', verdict: 'done' }, ago: 3 * 86400 + 3 },
    { body: { type: 'ended', state: 'delivered' }, ago: 3 * 86400 },
  ], { title: 'Corrigir o rodapé' });
  const result = pendingLines(w);
  assert.equal(result.code, 0);
  assert.equal(result.out.join('\n').trimEnd(), [
    '3 itens esperam você',
    '',
    'k5gfns  pergunta  há 5 min  loja: Compra de exatamente R$ 100 paga frete',
    '  Tento de novo?',
    '  respostas: continue, cancel',
    '  veja: ovenbird status k5gfns',
    '',
    'p20xza  limite  há 2 h  loja: Trocar a cor do botão',
    '  cost_limit: o gasto chegou ao limite',
    '  retomar libera mais US$ 10,00',
    '  veja: ovenbird status p20xza',
    '',
    'a1b2c3  avaliação  há 3 dias  site: Corrigir o rodapé',
    '  você aceitaria esta entrega?',
    '  veja: ovenbird status a1b2c3',
  ].join('\n'));
});

test('conversa, critério 5: com um item só, a primeira linha é "1 item espera você"', async (t) => {
  const w = new World(t);
  question(w, 'aaaaaa', 60);
  assert.equal(pendingLines(w).out[0], '1 item espera você');
});

test('conversa, critério 5: um texto de fora com ESC e quebra de linha sai sem ESC e numa linha só', async (t) => {
  const w = new World(t);
  question(w, 'aaaaaa', 60, { title: 'Trocar \x1b[31ma cor', text: 'Tento\nde novo \x1b[31magora?' });
  const { out } = pendingLines(w);
  assert.equal(out.some((line) => line.includes('\x1b')), false, 'nenhuma sequência ESC na tela');
  assert.equal(out[2], 'aaaaaa  pergunta  há 1 min  loja: Trocar  [31ma cor');
  assert.equal(out[3], '  Tento de novo  [31magora?');
  assert.equal(out[4], '  respostas: continue, cancel');
});

test('conversa, critério 4: uma execução ilegível sai no fim, com saída 0, e não conta na primeira linha', async (t) => {
  const w = new World(t);
  writeRun(w, 'aaaaaa', [created('demo')]);
  fs.writeFileSync(w.runPath('aaaaaa', 'events.jsonl'), 'x\ny\n');
  writeRun(w, 'bbbbbb', [created('demo'), { body: { type: 'ended', state: 'delivered' }, ago: 60 }]);
  const result = pendingLines(w);
  assert.equal(result.code, 0);
  assert.deepEqual(result.out.slice(0, 4), ['nada espera você', '', '1 entrega de exemplo sem avaliação', 'aviso: não consegui ler aaaaaa: linha 1 de events.jsonl é ilegível; ela pode estar esperando você']);
});

test('conversa, critério 5: um texto de 300 caracteres sai inteiro e um de 301 sai cortado, e --json não corta', async (t) => {
  const w = new World(t);
  const text300 = 'a'.repeat(300);
  const text301 = 'b'.repeat(301);
  question(w, 'aaaaaa', 10, { text: text300 });
  question(w, 'bbbbbb', 20, { text: text301 });
  const lines = pendingLines(w).out;
  assert.ok(lines.includes(`  ${text300}`));
  assert.ok(lines.includes(`  ${'b'.repeat(300)} [cortado]`));
  const json = JSON.parse(w.cli('pending', '--json').out).items;
  assert.equal(json.find(({ run }: { run: string }) => run === 'bbbbbb').text, text301);
});

test('conversa, critério 6: --json vazio é a forma fixada', async (t) => {
  const w = new World(t);
  assert.equal(w.cli('pending', '--json').out.trimEnd(), `{"items":[],"examples_unreviewed":0,"unreadable":[],"boxed":${inBox(w.env)}}`);
});

test('conversa, critério 5: argumento que não é --json sai com saída 2', async (t) => {
  const w = new World(t);
  assert.equal(pendingLines(w, 'x').code, 2);
  assert.equal(pendingLines(w, '--outra').code, 2);
});

test('conversa, critério 1: uma execução sem ninguém na trava aparece como falha; com a trava segurada, não aparece', async (t) => {
  const w = new World(t);
  writeRun(w, 'aaaaaa', [created('loja'), started(60)]);
  assert.match(pendingLines(w).out.join('\n'), /aaaaaa  falha/);
  const held = spawn('flock', [w.runPath('aaaaaa', 'lock'), '-c', 'sleep 30'], { detached: true });
  t.after(() => { try { process.kill(-held.pid!); } catch { /* já saiu */ } });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.doesNotMatch(pendingLines(w).out.join('\n'), /aaaaaa/);
});

test('conversa, critério 1: pending só lê; events.jsonl fica igual', async (t) => {
  const w = new World(t);
  question(w, 'aaaaaa', 60);
  const before = fs.readFileSync(w.runPath('aaaaaa', 'events.jsonl'), 'utf8');
  pendingLines(w);
  pendingLines(w, '--json');
  assert.equal(fs.readFileSync(w.runPath('aaaaaa', 'events.jsonl'), 'utf8'), before);
});

test('conversa, critério 3: uma entrega de exemplo sem avaliação diz 1, e duas dizem 2', async (t) => {
  const w = new World(t);
  writeRun(w, 'aaaaaa', [created('demo'), started(120), { body: { type: 'ended', state: 'delivered' }, ago: 60 }]);
  assert.equal(pendingLines(w).out.at(-2), '1 entrega de exemplo sem avaliação');
  writeRun(w, 'bbbbbb', [created('exemplo-frete'), started(120), { body: { type: 'ended', state: 'delivered' }, ago: 60 }]);
  assert.equal(pendingLines(w).out.at(-2), '2 entregas de exemplo sem avaliação');
});

test('conversa, critério 5: um limite de tempo diz quantos minutos a retomada libera', async (t) => {
  const w = new World(t);
  writeRun(w, 'aaaaaa', [created('loja'), started(120), { body: { type: 'paused', step: 'build', reason: 'time_limit', detail: 'o tempo acabou' }, ago: 60 }], {
    runtime: { version: 1, roles: {}, limits: { usd: 10, minutes: 45 } },
  });
  assert.ok(pendingLines(w).out.includes('  retomar libera mais 45 min'));
});

test('conversa, critério 5: um runtime.json ilegível não mostra a linha de retomada', async (t) => {
  const w = new World(t);
  writeRun(w, 'aaaaaa', [created('loja'), started(120), { body: { type: 'paused', step: 'build', reason: 'time_limit', detail: 'x' }, ago: 60 }]);
  fs.writeFileSync(w.runPath('aaaaaa', 'runtime.json'), '{ isto não é json');
  assert.doesNotMatch(pendingLines(w).out.join('\n'), /retomar/);
});

test('conversa, critério 6: --json tem as chaves fixadas, e a espera da pergunta cabe em 305 a 330 s', async (t) => {
  const w = new World(t);
  question(w, 'aaaaaa', 5 * 60 + 5);
  const parsed = JSON.parse(w.cli('pending', '--json').out);
  assert.deepEqual(Object.keys(parsed), ['items', 'examples_unreviewed', 'unreadable', 'boxed']);
  assert.equal(parsed.boxed, inBox(w.env));
  assert.equal(parsed.items[0].kind, 'question');
  assert.deepEqual(parsed.items[0].options, ['continue', 'cancel']);
  assert.ok(parsed.items[0].waiting_seconds >= 305 && parsed.items[0].waiting_seconds <= 330);
});

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Uma aprovação do ticket `text`, parada, com o commit `base` do repositório. */
function approvalRun(world: World, id: string, text: string, base: string, seconds: number): void {
  writeRun(world, id, [
    { body: { type: 'run_created', project: 'loja', flow: 'teste', base, ticket: { version: 1, sha256: sha(text), found: {}, source: 'ticket.md' } }, ago: seconds + 1 },
    { body: { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'approved_short', 'change_ticket', 'cancel'] }, ago: seconds },
  ], { flow: APPROVE, ticket: text, repository: world.path('repo') });
}

test('conversa, critério 5: approved_short só aparece quando o ticket tem ## Scope, como no status', async (t) => {
  const w = new World(t);
  commit(w, { 'src/total.mjs': 'export const total = (n) => n;\n' });
  const base = spawnSync('git', ['-C', w.path('repo'), 'rev-parse', 'HEAD'], { env: w.env, encoding: 'utf8' }).stdout.trim();
  approvalRun(w, 'bbbbbb', small(''), base, 60);
  approvalRun(w, 'cccccc', small(scope()), base, 120);
  const lines = pendingLines(w).out;
  const answers = (id: string) => lines.slice(lines.findIndex((line) => line.startsWith(`${id}  `)) + 1, lines.findIndex((line) => line.startsWith(`${id}  `)) + 4).find((line) => line.startsWith('  respostas: '))?.trim();
  assert.equal(answers('bbbbbb'), 'respostas: approved, change_ticket, cancel');
  assert.equal(answers('cccccc'), 'respostas: approved, approved_short, change_ticket, cancel');
});
