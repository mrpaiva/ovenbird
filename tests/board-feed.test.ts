import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { type Board, sameBoard } from '../src/board/board.ts';
import type { Flow, Step } from '../src/run/flow.ts';
import { Journal, parseJournal, UnreadableJournal } from '../src/run/journal.ts';
import { evidenceName } from '../src/proof/prover.ts';
import { needsBaseline } from '../src/proof/proving.ts';
import { readProject, runDir, type RunDir, viewRun } from '../src/run/store.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { sha256 } from '../src/system/text.ts';
import { commit } from './tickets.ts';
import { kill, until, World } from './world.ts';

const FEED = path.join(import.meta.dirname, '..', 'src', 'board-feed.ts');
const EXEMPLO = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'examples', 'entrega', 'flow', 'flow.json'), 'utf8')) as Flow;
const AT = new Date(Date.now() - 60_000).toISOString();
const KEY = (name: string, repository: string): string => JSON.stringify([name, repository]);
/** A hora de `minutes` minutos antes de `AT`: os eventos de um caso ficam em horas conhecidas. */
const ago = (minutes: number): string => new Date(new Date(AT).valueOf() - minutes * 60_000).toISOString();
const DIA = 1440;

type Fixture = {
  flow?: Flow;
  events?: object[];
  created?: object;
  name?: string;
  live?: boolean;
  registro?: string;
  /** A hora de todos os eventos da execução. */
  at?: string;
  /** A pasta do projeto no `project.json`; a pasta `repo` do mundo, se não diz. */
  repository?: string;
};

const from = (start: string): Flow => ({ ...EXEMPLO, start });
const BASE = { type: 'baseline', checks: [], evidence: 'x' };
const started = (step: string): object => ({ type: 'step_started', step, visit: 1, interrupted: false });
const finished = (step: string, verdict: string): object => ({ type: 'step_finished', step, verdict });
const OK = { check: 'npm test', junit: false, exit: 0, passed: 1, known: [], last: 'ok' };
const FAIL = { check: 'npm test', junit: false, exit: 1, passed: 0, known: [], last: 'quebrou' };

const dirOf = (world: World, id: string): string => world.path('.local', 'state', 'ovenbird', 'runs', id);

/** Grava uma execução à mão, como o Ovenbird a grava, e prende a trava dela enquanto o teste dura. */
async function execution(world: World, id: string, { flow = EXEMPLO, events = [], created = {}, name = 'loja', live = true, registro, at = AT, repository = world.path('repo') }: Fixture = {}): Promise<void> {
  const dir = dirOf(world, id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ticket.md'), `# T ${id}\n`);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name, repository, flow: 'flow.json' }));
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(flow));
  const todos = [{ type: 'run_created', project: 'loja', flow: 'f', ...created }, ...events];
  const linhas = todos.map((evento, i) => `${JSON.stringify({ v: 1, seq: i + 1, at, ...evento })}\n`).join('');
  fs.writeFileSync(path.join(dir, 'events.jsonl'), registro ?? linhas);
  if (live) await hold(world, path.join(dir, 'lock'));
}

/** Prende a trava com um `flock` vivo, e espera que ela esteja presa. O ambiente do mundo faz a limpeza. */
async function hold(world: World, lock: string): Promise<void> {
  spawn('flock', ['-o', lock, 'sleep', '60'], { env: world.env, stdio: 'ignore' });
  await until(() => spawnSync('flock', ['-n', lock, 'true'], { env: world.env }).status !== 0);
}

/** Um repositório do git com um commit, na branch `main`: a base de uma execução que espera outra. */
function repository(world: World): string {
  commit(world, { 'arquivo.txt': 'x\n' });
  const git = (...args: string[]): string => {
    const result = spawnSync('git', ['-C', world.path('repo'), ...args], { env: world.env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  git('branch', '-M', 'main');
  return git('rev-parse', 'HEAD');
}

/** Roda o leitor com a entrada fechada e confere que ele escreveu uma linha JSON e saiu com 0. */
function feed(world: World): Board {
  world.program = FEED;
  const { code, out, err } = world.cli();
  assert.equal(code, 0, err);
  assert.equal(out.split('\n').length, 2, 'uma linha só, terminada em quebra');
  return JSON.parse(out) as Board;
}

/** Os cartões em ordem de `run`, como os casos. */
const byRun = (quadro: Board): Board['cards'] => quadro.cards.toSorted((a, b) => (a.run < b.run ? -1 : a.run > b.run ? 1 : 0));

test('quadro, critério 3: sem execução, o leitor escreve uma linha JSON com as listas vazias, e sai com 0', (t) => {
  const quadro = feed(new World(t));
  assert.deepEqual(Object.keys(quadro), ['v', 'type', 'at', 'cards', 'projects', 'slots', 'today']);
  assert.deepEqual([quadro.v, quadro.type, quadro.cards, quadro.projects], [1, 'board', [], []]);
  assert.match(quadro.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(quadro.at > AT, 'a hora é a de agora, e não a de um caso');
});

test('quadro, critério 3: toda execução aparece, e cada estado cai na coluna dele', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa2', { flow: from('approve'), events: [{ type: 'asked', step: 'approve', question: 'q', options: [] }] });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'y' }] });
  await execution(world, 'aaaaa4', { flow: from('plan'), events: [BASE, started('plan')], live: false });
  await execution(world, 'aaaaa5', { flow: from('plan'), events: [{ type: 'ended', state: 'delivered' }] });
  await execution(world, 'aaaaa6', { flow: from('plan'), events: [{ type: 'ended', state: 'cancelled' }] });
  await execution(world, 'aaaaa7', { flow: from('plan'), registro: 'lixo\nlixo\n' });
  const cards = byRun(feed(world)).map(({ run, title, column }) => [run, title, column]);
  assert.deepEqual(cards, [
    ['aaaaa1', 'T aaaaa1', 'code'],
    ['aaaaa2', 'T aaaaa2', 'you'],
    ['aaaaa3', 'T aaaaa3', 'you'],
    ['aaaaa4', 'T aaaaa4', 'you'],
    ['aaaaa5', 'T aaaaa5', 'delivered'],
    ['aaaaa7', 'T aaaaa7', 'you'],
  ]);
});

test('quadro, critério 3: os projetos vêm do project.json, e não do run_created', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan')], name: 'blog' });
  const quadro = feed(world);
  assert.deepEqual(quadro.projects.map(({ name }) => name).sort(), ['blog', 'loja']);
  const nameOf = new Map(quadro.projects.map(({ key, name }) => [key, name]));
  assert.deepEqual(byRun(quadro).map(({ project }) => nameOf.get(project)), ['loja', 'loja', 'blog']);
  assert.equal(quadro.projects.find(({ name }) => name === 'loja')!.key, KEY('loja', world.path('repo')));
});

test('quadro, critério 3: um projeto que só tem execução cancelada aparece na lista, sem cartão', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [{ type: 'ended', state: 'cancelled' }], name: 'arquivo' });
  const quadro = feed(world);
  assert.deepEqual(quadro.cards, []);
  assert.deepEqual(quadro.projects.map(({ name }) => name), ['arquivo']);
});

const STEP_CASES: [string, string][] = [
  ['write_proof', 'proof'],
  ['prove_old', 'proof'],
  ['plan', 'code'],
  ['implement', 'code'],
  ['prove', 'check'],
  ['review', 'check'],
  ['deliver', 'check'],
];
test('quadro, critério 3: o papel do passo escolhe a coluna, do write_proof ao deliver, com o implementador chamado revisar', async (t) => {
  const world = new World(t);
  for (const [i, [step]] of STEP_CASES.entries()) await execution(world, `aaaaa${i + 1}`, { flow: from(step), events: [BASE, started(step)] });
  const renamed: Flow = {
    ...EXEMPLO,
    start: 'revisar',
    steps: Object.fromEntries(Object.entries(EXEMPLO.steps).map(([name, step]) => [name === 'implement' ? 'revisar' : name, step])),
  };
  await execution(world, 'aaaaa8', { flow: renamed, events: [BASE, started('revisar')] });
  assert.deepEqual(byRun(feed(world)).map(({ column }) => column), [...STEP_CASES.map(([, column]) => column), 'code']);
});

test('quadro, critério 3: testes do projeto antes do primeiro agente vão a proof, e um passo já começado vai à coluna dele', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan') });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  assert.deepEqual(byRun(feed(world)).map(({ column }) => column), ['proof', 'code']);
});

test('quadro, critério 3: um script comum vai a proof antes do implementador, e a check depois dele', async (t) => {
  const world = new World(t);
  const lint: Flow = { version: 1, flow: 'x', start: 'lint', steps: { lint: { kind: 'script', command: ['true'], next: { done: 'delivered' } } } };
  const implement: Flow = {
    version: 1,
    flow: 'x',
    start: 'lint',
    steps: {
      lint: { kind: 'script', command: ['true'], next: { done: 'implement' } },
      implement: { kind: 'agent', role: 'implementer', next: { done: 'depois' } },
      depois: { kind: 'script', command: ['true'], next: { done: 'delivered' } },
    },
  };
  await execution(world, 'aaaaa1', { flow: lint, events: [started('lint')] });
  await execution(world, 'aaaaa2', { flow: implement, events: [started('lint')] });
  await execution(world, 'aaaaa3', {
    flow: implement,
    events: [started('lint'), finished('lint', 'done'), started('implement'), finished('implement', 'done'), started('depois')],
  });
  assert.deepEqual(byRun(feed(world)).map(({ column }) => column), ['check', 'proof', 'check']);
});

test('quadro, critério 3: fila de vaga, espera por outra execução, pergunta e fim do fluxo', async (t) => {
  const world = new World(t);
  const base = repository(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [started('plan'), finished('plan', 'product_question')] });
  await execution(world, 'aaaaa2', { flow: from('approve') });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, { type: 'queued', step: 'plan', slot: 'agent' }] });
  await execution(world, 'aaaaa4', {
    flow: from('write_proof'),
    created: { base, from: 'refs/heads/main' },
    events: [{ type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa3', on: [{ run: 'aaaaa3' }] }],
  });
  assert.deepEqual(byRun(feed(world)).map(({ column }) => column), ['code', 'queue', 'queue', 'queue']);
});

test('quadro, critério 3: os testes do projeto com a evidência apagada voltam a proof, e com um passo começado ficam na coluna do passo', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [{ type: 'baseline', checks: [OK], evidence: 'x' }] });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [{ type: 'baseline', checks: [OK], evidence: 'x' }, started('plan')] });
  assert.deepEqual(byRun(feed(world)).map(({ column }) => column), ['proof', 'code']);
});

/** Quem decide se os testes do projeto rodam é `needsBaseline`: a coluna `proof` precisa dizer o mesmo, em cada caso. */
function asNeedsBaseline(world: World, id: string): boolean {
  const run: RunDir = runDir(dirOf(world, id));
  const view = viewRun(run);
  const work = {
    run,
    flow: view.flow!,
    journal: new Journal(run.events),
    project: readProject(run),
    approved: readTicket(fs.readFileSync(run.ticket, 'utf8')).ticket,
  };
  return needsBaseline(work, view.state!);
}

test('quadro, critério 3: a coluna de testes do projeto diz o mesmo que needsBaseline, em execuções vivas no plan não começado', async (t) => {
  const world = new World(t);
  const withChecks = (checks: object[]): object[] => [{ type: 'baseline', checks, evidence: 'x' }];
  // Cada caso grava a evidência no seq do evento `baseline`, que é o 2 aqui.
  const evidence = (id: string, name: string): void => {
    fs.mkdirSync(runDir(dirOf(world, id)).evidence(2, evidenceName('check', 0, name)), { recursive: true });
  };
  await execution(world, 'aaaaa1', { flow: from('plan') });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: withChecks([OK]) });
  evidence('aaaaa2', 'npm test');
  await execution(world, 'aaaaa3', { flow: from('plan'), events: withChecks([OK]) });
  await execution(world, 'aaaaa4', { flow: from('plan'), events: withChecks([{ ...OK, junit: true }]) });
  evidence('aaaaa4', 'npm test');
  await execution(world, 'aaaaa5', { flow: from('plan'), events: withChecks([FAIL]) });
  evidence('aaaaa5', 'npm test');
  const quadro = feed(world);
  for (const id of ['aaaaa1', 'aaaaa2', 'aaaaa3', 'aaaaa4', 'aaaaa5']) {
    const column = quadro.cards.find(({ run }) => run === id)!.column;
    assert.ok(column === 'proof' || column === 'code', `${id}: ${column}`);
    assert.equal(column === 'proof', asNeedsBaseline(world, id), `${id}: a coluna diz ${column}`);
  }
  assert.equal(quadro.cards.find(({ run }) => run === 'aaaaa2')!.column, 'code', 'evidência inteira não pede outra rodada');
  assert.equal(quadro.cards.find(({ run }) => run === 'aaaaa5')!.column, 'proof', 'um item que falha inteiro sem aviso pede a rodada');
});

test('quadro, critério 3: um plan já começado com a evidência apagada vai a code', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [{ type: 'baseline', checks: [OK], evidence: 'x' }, started('plan')] });
  assert.equal(feed(world).cards[0]!.column, 'code');
});

test('quadro, critério 7: um events.jsonl ilegível fica em you, com o título e o projeto dela, e as outras aparecem', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaaa', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'bbbbbb', { flow: from('plan'), registro: 'isto não é json\n', name: 'blog' });
  const quadro = feed(world);
  assert.deepEqual(byRun(quadro).map(({ run, title, column }) => [run, title, column]), [['aaaaaa', 'T aaaaaa', 'code'], ['bbbbbb', 'T bbbbbb', 'you']]);
  const card = quadro.cards.find(({ run }) => run === 'bbbbbb')!;
  assert.equal(quadro.projects.find(({ key }) => key === card.project)!.name, 'blog');
});

test('quadro, critério 7: um project.json ilegível deixa o projeto como projeto desconhecido', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaaa', { flow: from('plan'), events: [BASE, started('plan')] });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaaa'), 'project.json'), '{ruim');
  const quadro = feed(world);
  assert.deepEqual(quadro.projects, [{ key: 'unknown', name: 'projeto desconhecido', cancelled: 0, old: 0 }]);
  assert.equal(quadro.cards[0]!.column, 'you');
});

test('quadro, critério 7: um ticket vazio, ou sem nenhuma cópia, mostra o identificador da execução', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaaa', { flow: from('plan'), events: [BASE, started('plan')] });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaaa'), 'ticket.md'), '');
  await execution(world, 'bbbbbb', { flow: from('plan'), events: [BASE, started('plan')], created: { ticket: { version: 2, sha256: 'x', found: {}, source: 'ticket.md' } } });
  fs.rmSync(path.join(dirOf(world, 'bbbbbb'), 'ticket.md'));
  const titles = byRun(feed(world)).map(({ run, title }) => [run, title]);
  assert.deepEqual(titles, [['aaaaaa', 'aaaaaa'], ['bbbbbb', 'bbbbbb']]);
});

test('quadro, critério 7: um baseline gravado sem checks não derruba o quadro: a execução fica em you, e as outras continuam', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaaa', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'bbbbbb', { flow: from('plan'), events: [{ type: 'baseline', evidence: 'x' }] });
  const quadro = feed(world);
  assert.deepEqual(byRun(quadro).map(({ run, column }) => [run, column]), [['aaaaaa', 'code'], ['bbbbbb', 'you']]);
});

test('quadro, critério 18: com execuções vivas, sem condutor e um arquivo em .config, nada em .local nem .config muda', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaaa', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'bbbbbb', { flow: from('plan'), events: [BASE, started('plan')], live: false });
  fs.mkdirSync(world.path('.config', 'ovenbird'), { recursive: true });
  fs.writeFileSync(world.path('.config', 'ovenbird', 'config.json'), '{}\n');
  const before = snapshot(world);
  const quadro = feed(world);
  assert.equal(quadro.cards.length, 2);
  assert.deepEqual(snapshot(world), before, 'caminho, conteúdo e data de mudança iguais, antes e depois');
});

test('quadro, critério 18: num mundo sem as pastas do Ovenbird, o leitor não as cria', (t) => {
  const world = new World(t);
  assert.deepEqual([fs.existsSync(world.path('.local')), fs.existsSync(world.path('.config'))], [false, false]);
  assert.deepEqual(feed(world).cards, []);
  assert.deepEqual([fs.existsSync(world.path('.local')), fs.existsSync(world.path('.config'))], [false, false]);
});

/** Caminho, conteúdo e data de mudança (em nanossegundos) de tudo o que há em `.local` e `.config`. */
function snapshot(world: World): [string, string, string][] {
  return ['.local', '.config'].flatMap((root) => {
    const base = world.path(root);
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base, { recursive: true, encoding: 'utf8' }).toSorted().map((rel): [string, string, string] => {
      const file = path.join(base, rel);
      const stat = fs.statSync(file, { bigint: true });
      return [path.join(root, rel), stat.isDirectory() ? '<pasta>' : fs.readFileSync(file, 'utf8'), String(stat.mtimeNs)];
    });
  });
}

test('quadro, critério 3: uma espera com a outra execução viva fica em queue, e a de quem a outra espera fica em code', async (t) => {
  const world = new World(t);
  const base = repository(world);
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa4', {
    flow: from('write_proof'),
    created: { base, from: 'refs/heads/main' },
    events: [{ type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa3', on: [{ run: 'aaaaa3' }] }],
  });
  assert.deepEqual(byRun(feed(world)).map(({ run, column }) => [run, column]), [['aaaaa3', 'code'], ['aaaaa4', 'queue']]);
});

// Entregas: o passo de entrega acaba, e a execução fica entregue. A avaliação, se houver, vem depois do `ended`.
const ACCEPTED = { type: 'reviewed', result: 'accepted', text: '' };
const REFUSED = { type: 'reviewed', result: 'refused', text: 'ruim' };
const ASKED = { type: 'asked', step: 'approve', question: 'q', options: [] };
const CANCELLED = { type: 'ended', state: 'cancelled' };
const entregue = (...after: object[]): object[] => [BASE, started('deliver'), finished('deliver', 'done'), { type: 'ended', state: 'delivered' }, ...after];

test('quadro, critério 5: uma aceita fica até 7 dias, uma de 30 dias sem avaliação fica, e um exemplo de 30 dias sem avaliação some', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('deliver'), live: false, at: ago(10_020), events: entregue(ACCEPTED) });
  await execution(world, 'aaaaa2', { flow: from('deliver'), live: false, at: ago(10_140), events: entregue(ACCEPTED) });
  await execution(world, 'aaaaa3', { flow: from('deliver'), live: false, at: ago(30 * DIA), events: entregue() });
  await execution(world, 'aaaaa4', { flow: from('deliver'), live: false, at: ago(30 * DIA), events: entregue(REFUSED) });
  await execution(world, 'aaaaa5', { flow: from('deliver'), live: false, at: ago(30 * DIA), events: entregue(), name: 'exemplo-a', created: { project: 'exemplo-a' } });
  assert.deepEqual(byRun(feed(world)).map(({ run, review }) => [run, review]), [
    ['aaaaa1', '✓ Aceita'],
    ['aaaaa3', 'Falta avaliar'],
    ['aaaaa4', 'Recusada'],
  ]);
});

test('quadro, critério 5: uma recusa sem caso fica, e a recusa com caso sai com 30 dias', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('deliver'), live: false, at: ago(30 * DIA), events: entregue(REFUSED) });
  // A recusa é o registro 6: o `seq` depois de run_created, baseline, step_started, step_finished e ended.
  await execution(world, 'aaaaa2', { flow: from('deliver'), live: false, at: ago(30 * DIA), events: entregue(REFUSED, { type: 'case_recorded', item: 6, none: 'motivo' }) });
  assert.deepEqual(byRun(feed(world)).map(({ run }) => run), ['aaaaa1']);
});

test('quadro, critério 5: os textos da avaliação, e a de exemplo recente sem review', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('deliver'), live: false, at: ago(DIA), events: entregue({ type: 'reviewed', result: 'accepted', text: '', compared: { files: ['a.txt'] } }) });
  await execution(world, 'aaaaa2', { flow: from('deliver'), live: false, at: ago(DIA), events: entregue(ACCEPTED, { type: 'reviewed', result: 'defect', text: 'd' }) });
  await execution(world, 'aaaaa3', { flow: from('deliver'), live: false, at: ago(DIA), events: entregue(), name: 'exemplo-a', created: { project: 'exemplo-a' } });
  assert.deepEqual(byRun(feed(world)).map(({ review }) => review ?? null), ['Aceita com ajuste', 'Aceita, com defeito depois', null]);
});

test('quadro, critério 5: as oito execuções do caso ordem saem na ordem da tela', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('deliver'), live: false, at: ago(120), events: entregue() });
  await execution(world, 'aaaaa2', { flow: from('deliver'), live: false, at: ago(60), events: entregue() });
  await execution(world, 'aaaaa3', { flow: from('approve'), at: ago(5), events: [ASKED] });
  await execution(world, 'aaaaa4', { flow: from('approve'), at: ago(20), events: [ASKED] });
  await execution(world, 'aaaaa5', { flow: from('plan'), at: ago(3), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa6', { flow: from('plan'), at: ago(9), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa7', { flow: from('prove_old'), at: ago(1), events: [BASE, started('prove_old')] });
  await execution(world, 'aaaaa0', { flow: from('plan'), registro: 'lixo\nlixo\n' });
  assert.deepEqual(feed(world).cards.map(({ run }) => run), ['aaaaa7', 'aaaaa6', 'aaaaa5', 'aaaaa4', 'aaaaa3', 'aaaaa0', 'aaaaa2', 'aaaaa1']);
});

test('quadro, critério 6: as contas saem por projeto, e cartões mais contas são as pastas de execução, com uma ilegível', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa2', { flow: from('deliver'), live: false, at: ago(8 * DIA), events: entregue(ACCEPTED) });
  await execution(world, 'aaaaa3', { flow: from('plan'), live: false, events: [CANCELLED] });
  await execution(world, 'aaaaa4', { flow: from('plan'), live: false, name: 'blog', events: [CANCELLED] });
  await execution(world, 'aaaaa5', { flow: from('plan'), registro: 'isto não é json\n' });
  const quadro = feed(world);
  const contas = quadro.projects.toSorted((a, b) => a.name.localeCompare(b.name)).map(({ name, old, cancelled }) => [name, old, cancelled]);
  assert.deepEqual(contas, [['blog', 0, 1], ['loja', 1, 1]]);
  const pastas = fs.readdirSync(world.path('.local', 'state', 'ovenbird', 'runs')).length;
  assert.equal(pastas, 5);
  assert.equal(quadro.cards.length + quadro.projects.reduce((soma, { old, cancelled }) => soma + old + cancelled, 0), pastas);
});

/** A `aaaaa1`, em espera de outras execuções, como o ticket a grava: a base e a branch de partida vêm do repositório. */
async function waiting(world: World, base: string, reason: string, on: object[]): Promise<void> {
  await execution(world, 'aaaaa1', {
    flow: from('write_proof'),
    created: { base, from: 'refs/heads/main' },
    events: [{ type: 'waiting_on', step: 'write_proof', by: 'ticket', reason, on }],
  });
}

test('quadro, critério 4: uma fila de vaga vai a you só quando o machine.json não é válido', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, { type: 'queued', step: 'plan', slot: 'agent' }] });
  const machine = world.path('.config', 'ovenbird', 'machine.json');
  const column = (): string => feed(world).cards[0]!.column;
  assert.equal(column(), 'queue', 'sem machine.json, valem os padrões');
  fs.mkdirSync(path.dirname(machine), { recursive: true });
  fs.writeFileSync(machine, '{"version":1,"slots":{"agent":2}}\n');
  assert.equal(column(), 'queue', 'com um total válido, a fila segue');
  fs.writeFileSync(machine, '{"version":1,"slots":{"agent":0}}\n');
  assert.equal(column(), 'you', 'um total de 0 é inválido: a fila está presa');
  fs.writeFileSync(machine, 'isto não é json\n');
  const before = snapshot(world);
  assert.equal(column(), 'you', 'um arquivo que não é JSON também prende a fila');
  assert.deepEqual(snapshot(world), before, 'o leitor só lê o machine.json');
});

test('quadro, critério 4: esperar outra execução viva fica em queue, e esperar uma cancelada, sem condutor, vai a you', async (t) => {
  const viva = new World(t);
  const base = repository(viva);
  await execution(viva, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  await waiting(viva, base, 'after: aaaaa2', [{ run: 'aaaaa2' }]);
  assert.deepEqual(byRun(feed(viva)).map(({ run, column }) => [run, column]), [['aaaaa1', 'queue'], ['aaaaa2', 'code']]);

  const cancelada = new World(t);
  const other = repository(cancelada);
  await execution(cancelada, 'aaaaa2', { flow: from('plan'), live: false, events: [CANCELLED] });
  await waiting(cancelada, other, 'after: aaaaa2', [{ run: 'aaaaa2' }]);
  assert.deepEqual(byRun(feed(cancelada)).map(({ run, column }) => [run, column]), [['aaaaa1', 'you']]);
});

test('quadro, critério 4: esperar duas, uma viva e outra cancelada, vai a you', async (t) => {
  const world = new World(t);
  const base = repository(world);
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa3', { flow: from('plan'), live: false, events: [CANCELLED] });
  await waiting(world, base, 'after: aaaaa2, aaaaa3', [{ run: 'aaaaa2' }, { run: 'aaaaa3' }]);
  assert.deepEqual(byRun(feed(world)).map(({ run, column }) => [run, column]), [['aaaaa1', 'you'], ['aaaaa2', 'code']]);
});

test('quadro, critério 4: um erro ao conferir uma dependência deixa a execução em you, sem counted, e outra execução segue em code', async (t) => {
  const world = new World(t);
  const base = repository(world);
  // Um item `null` faz a conferência lançar um erro: a execução precisa ficar em `you`, e o quadro segue.
  await waiting(world, base, 'after: ?', [null as unknown as object]);
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  const quadro = feed(world);
  assert.deepEqual(byRun(quadro).map(({ run, column, counted }) => [run, column, counted ?? null]), [['aaaaa1', 'you', null], ['aaaaa2', 'code', null]]);
});

test('quadro, critério 7: uma ilegível viva fica em you com counted igual a false, uma sem condutor fica sem a chave, e as duas vão ao fim', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), registro: 'lixo\nlixo\n' });
  await execution(world, 'aaaaa2', { flow: from('plan'), registro: 'lixo\nlixo\n', live: false });
  await execution(world, 'aaaaa3', { flow: from('approve'), live: false, events: [ASKED] });
  const quadro = feed(world);
  assert.deepEqual(byRun(quadro).map(({ run, column, counted }) => [run, column, counted ?? null]), [
    ['aaaaa1', 'you', false],
    ['aaaaa2', 'you', null],
    ['aaaaa3', 'you', null],
  ]);
  assert.deepEqual(quadro.cards.map(({ run }) => run), ['aaaaa3', 'aaaaa1', 'aaaaa2'], 'a pergunta vem antes das ilegíveis');
});

test('quadro, critério 7: uma execução viva com baseline sem checks vai a you com counted igual a false, e as outras continuam', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaaa', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'bbbbbb', { flow: from('plan'), events: [{ type: 'baseline', evidence: 'x' }] });
  const quadro = feed(world);
  assert.deepEqual(byRun(quadro).map(({ run, column, counted }) => [run, column, counted ?? null]), [['aaaaaa', 'code', null], ['bbbbbb', 'you', false]]);
});

// Critério 23: a frase do cartão, lida do disco pelo leitor.
const QUEUED_AGENT = { type: 'queued', step: 'plan', slot: 'agent' };
/** Uma `machine.json` com uma vaga de agente, como o caso da fila. */
function machineWith(world: World, agents: number): void {
  fs.mkdirSync(path.dirname(world.path('.config', 'ovenbird', 'machine.json')), { recursive: true });
  fs.writeFileSync(world.path('.config', 'ovenbird', 'machine.json'), JSON.stringify({ version: 1, slots: { agent: agents } }));
}

test('quadro, critério 23: cada passo do fluxo de exemplo diz a sua frase no cartão', async (t) => {
  const world = new World(t);
  const steps = ['write_proof', 'prove_old', 'plan', 'implement', 'review', 'deliver'];
  for (const [i, step] of steps.entries()) await execution(world, `aaaaa${i + 1}`, { flow: from(step), events: [BASE, started(step)] });
  assert.deepEqual(byRun(feed(world)).map(({ line }) => line), [
    'Escrevendo a prova. Ainda não existe código novo.',
    'Rodando a prova no código de hoje.',
    'Planejando a mudança.',
    'Escrevendo a 1ª tentativa.',
    'O revisor relê a mudança.',
    'Criando a branch da entrega.',
  ]);
});

test('quadro, critério 23: a 1ª e a 2ª tentativa dizem a frase de cada passo, com a prova e o plano refeitos', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('prove'), events: [BASE, started('implement'), finished('implement', 'done'), started('prove')] });
  await execution(world, 'aaaaa2', {
    flow: from('plan'),
    events: [BASE, started('implement'), finished('implement', 'done'), started('prove'), finished('prove', 'failed'), started('plan')],
    live: true,
  });
  await execution(world, 'aaaaa3', {
    flow: from('implement'),
    events: [
      BASE, started('implement'), finished('implement', 'done'), started('prove'), finished('prove', 'failed'),
      started('plan'), finished('plan', 'planned'), started('implement'),
    ],
  });
  assert.deepEqual(byRun(feed(world)).map(({ line }) => line), [
    'Rodando a prova na 1ª tentativa.',
    'Refazendo o plano para a 2ª tentativa.',
    'Escrevendo a 2ª tentativa.',
  ]);
});

test('quadro, critério 23: o último trabalho dá a coluna e a frase dele, junto', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('implement'), finished('implement', 'contradiction')] });
  const card = byRun(feed(world))[0]!;
  assert.deepEqual([card.column, card.line], ['code', 'Escrevendo a 1ª tentativa.']);
});

test('quadro, critério 23: com só o run_created, os testes do projeto dizem que rodam antes de começar', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof') });
  assert.equal(byRun(feed(world))[0]!.line, 'Rodando os testes do projeto antes de começar.');
});

test('quadro, critério 23: numa vaga, a posição sai dos arquivos da vaga, e uma execução sem arquivo sai só com a espera', async (t) => {
  const world = new World(t);
  machineWith(world, 1);
  const slots = world.path('.local', 'state', 'ovenbird', 'slots', 'agent');
  fs.mkdirSync(slots, { recursive: true });
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, QUEUED_AGENT] });
  await execution(world, 'aaaaa2', { flow: from('prove_old'), events: [BASE, { type: 'queued', step: 'prove_old', slot: 'proof' }] });
  for (const name of ['000000001-bbbbb1', '000000002-bbbbb2', '000000003-aaaaa1']) await hold(world, path.join(slots, name));
  const cards = byRun(feed(world));
  assert.deepEqual(cards.map(({ column, line }) => [column, line]), [
    ['queue', 'Espera vaga de agente, 2ª na fila.'],
    ['queue', 'Espera vaga de prova.'],
  ]);
});

test('quadro, critério 23: se a vaga não pode ser lida, a espera diz só a vaga, e o cartão segue em queue', async (t) => {
  const world = new World(t);
  machineWith(world, 1);
  fs.mkdirSync(world.path('.local', 'state', 'ovenbird', 'slots'), { recursive: true });
  fs.writeFileSync(world.path('.local', 'state', 'ovenbird', 'slots', 'agent'), '');
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, QUEUED_AGENT] });
  const card = byRun(feed(world))[0]!;
  assert.deepEqual([card.column, card.line], ['queue', 'Espera vaga de agente.']);
});

test('quadro, critério 23: esperar uma execução com título diz o título; sem título, o identificador; e de duas, diz e mais 1', async (t) => {
  const world = new World(t);
  const base = repository(world);
  await waiting(world, base, 'after: aaaaa2', [{ run: 'aaaaa2' }]);
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa2'), 'ticket.md'), '# Cupom no checkout\n');
  assert.equal(byRun(feed(world))[0]!.line, 'Espera a execução Cupom no checkout.');
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa2'), 'ticket.md'), '');
  assert.equal(byRun(feed(world))[0]!.line, 'Espera a execução aaaaa2.');
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan')] });
  await waiting(world, base, 'after: aaaaa2, aaaaa3', [{ run: 'aaaaa2' }, { run: 'aaaaa3' }]);
  assert.equal(byRun(feed(world))[0]!.line, 'Espera a execução aaaaa2 e mais 1.');
});

test('quadro, critério 23: a chave line não existe em you nem em delivered, e a execução em plan tem a sua', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('approve'), events: [ASKED] });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [{ type: 'ended', state: 'delivered' }] });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan')] });
  const cards = byRun(feed(world));
  assert.deepEqual(cards.map(({ run, column }) => [run, column]), [['aaaaa1', 'you'], ['aaaaa2', 'delivered'], ['aaaaa3', 'code']]);
  assert.deepEqual(cards.map((card) => 'line' in card), [false, false, true]);
});

// Critério 24: as linhas de casos que o leitor escreve no cartão.
const withData = (step: string, verdict: string, data: object): object => ({ type: 'step_finished', step, verdict, data });
/** Um `step_started` de `prove` com a árvore da prova, como o de uma prova escrita. */
const proveStarted = (tree: string, visit = 1): object => ({ type: 'step_started', step: 'prove', visit, interrupted: false, tree });
/** O fim de `prove` do código novo, com os casos dados. */
const provedWith = (cases: unknown, verdict = 'failed'): object => withData('prove', verdict, { side: 'new', proof: 1, cases, checks: [] });
const failedCase = (id: string): object => ({ case: id, outcome: 'failed', why: 'different', expected: '4,5', observed: '4,1' });
const passedCase = (id: string): object => ({ case: id, outcome: 'passed' });
/** O começo do caso `hoje`: a prova escrita, a do código de hoje, e o planejador começado. */
const HOJE: object[] = [
  BASE,
  started('write_proof'),
  withData('write_proof', 'proof_ready', { proof: { number: 1, cases: [] } }),
  started('prove_old'),
  withData('prove_old', 'ready', {
    side: 'old',
    proof: 1,
    cases: [
      { case: 'C1', outcome: 'failed' },
      { case: 'C2', outcome: 'passed' },
      { case: 'C3', outcome: 'inconclusive' },
    ],
  }),
  started('plan'),
];
/** Uma tentativa, do plano terminado até a prova dela. Quem a começa é o `plan` da visita `n`, que vem antes. */
const tentativa = (n: number, cases: unknown, verdict: string, more: object = {}): object[] => [
  finished('plan', 'planned'),
  { type: 'step_started', step: 'implement', visit: n, interrupted: false },
  finished('implement', 'done'),
  proveStarted(`t${n}`, n),
  withData('prove', verdict, { side: 'new', proof: 1, cases, checks: [], ...more }),
];
const planStarted = (visit: number): object => ({ type: 'step_started', step: 'plan', visit, interrupted: false });
/** Os casos de cada linha do cartão, com a marca: a forma que o teste compara. */
const marks = (rows: Board['cards'][number]['rows']): unknown => rows?.map(({ label, cases }) => [label, cases.map(({ mark }) => mark)]);

test('quadro, critério 24: o Hoje sai no cartão com os três sinais: passou, falhou e não testado', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: HOJE });
  assert.deepEqual(byRun(feed(world))[0]!.rows, [
    {
      label: 'Hoje',
      cases: [
        { id: 'C1', mark: 'failed' },
        { id: 'C2', mark: 'passed' },
        { id: 'C3', mark: 'unknown' },
      ],
    },
  ]);
});

test('quadro, critério 24: duas tentativas provadas saem como 1ª e 2ª, com a marca de cada caso', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', {
    flow: from('write_proof'),
    events: [...HOJE, ...tentativa(1, [failedCase('C1'), passedCase('C2')], 'failed'), planStarted(2), ...tentativa(2, [passedCase('C1'), passedCase('C2')], 'passed')],
  });
  assert.deepEqual(marks(byRun(feed(world))[0]!.rows), [
    ['1ª', ['failed', 'passed']],
    ['2ª', ['passed', 'passed']],
  ]);
});

test('quadro, critério 24: a tentativa que cai antes da prova não tem linha, e a seguinte é 2ª', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', {
    flow: from('write_proof'),
    events: [...HOJE, finished('plan', 'planned'), { type: 'step_started', step: 'implement', visit: 1, interrupted: false }, finished('implement', 'blocked'), planStarted(2), ...tentativa(2, [failedCase('C1')], 'failed')],
  });
  const card = byRun(feed(world))[0]!;
  assert.deepEqual(card.rows?.map(({ label }) => label), ['2ª']);
});

test('quadro, critério 24: uma prova que não rodou nenhum caso mantém Hoje no cartão', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [...HOJE, ...tentativa(1, [], 'failed', { why: 'unchanged' }), planStarted(2)] });
  assert.deepEqual(byRun(feed(world))[0]!.rows?.map(({ label }) => label), ['Hoje']);
});

test('quadro, critério 24: sem linhas, o cartão não tem a chave rows, e a execução com linhas tem as suas, na mesma leitura', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  const attempted = [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), provedWith([failedCase('C1')]), planStarted(1)];
  await execution(world, 'aaaaa2', { flow: from('implement'), live: false, events: [...attempted, finished('plan', 'product_question'), { type: 'asked', step: 'ask_work', question: 'q', options: [] }] });
  await execution(world, 'aaaaa3', { flow: from('implement'), events: attempted });
  const cards = byRun(feed(world));
  assert.deepEqual(
    cards.map((card) => [card.run, card.column, card.rows ?? null]),
    [
      ['aaaaa1', 'code', null],
      ['aaaaa2', 'you', null],
      ['aaaaa3', 'code', [{ label: '1ª', cases: [{ id: 'C1', mark: 'failed' }] }]],
    ],
  );
  assert.equal('rows' in cards[0]!, false);
  assert.equal('rows' in cards[1]!, false);
});

test('quadro, critério 24: um data com cases que não são lista sai sem rows, e outra execução no mesmo mundo mantém as dela', async (t) => {
  const world = new World(t);
  const attempted = (cases: unknown): object[] => [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), provedWith(cases), planStarted(1)];
  await execution(world, 'aaaaa4', { flow: from('implement'), events: attempted('x') });
  await execution(world, 'aaaaa5', { flow: from('implement'), events: attempted([failedCase('C1')]) });
  const [bad, good] = byRun(feed(world));
  assert.equal('rows' in bad!, false);
  assert.deepEqual(good!.rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'failed' }] }]);
});

// Critério 25: o leitor escreve o motivo da volta em cada cartão, e o campo falta onde o quadro não o mostra.
const ACHADO_LIDO = { id: 'R1', text: 't', at: 'a.ts:1', command: ['x'], expected: '10', observed: '9', confirmed: true };
const reviewStarted = (visit = 1): object => ({ type: 'step_started', step: 'review', visit, interrupted: false });
const revisadoLido = (findings: object[], verdict = 'defect'): object => ({ type: 'step_finished', step: 'review', verdict, summary: 'um resumo', data: { review: { findings, notes: [], guards: [] } } });
/** O começo de uma tentativa provada com um caso que passou, e o revisor começado. */
const PROVADA_E_REVISTA: object[] = [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), provedWith([passedCase('C1')], 'passed'), reviewStarted(1)];
/** A coluna e o motivo da volta de cada execução, em ordem de `run`. */
const colunaEVolta = (quadro: Board): (string | null)[][] => byRun(quadro).map(({ column, back }) => [column, back ?? null]);
/** O começo de uma tentativa que volta pela prova: a prova com C1 que passou e C2 que falhou, e o planejador começado. */
const PROVA_QUE_VOLTA: object[] = [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), provedWith([passedCase('C1'), failedCase('C2')]), planStarted(1)];

test('quadro, critério 25: a prova que voltou escreve no cartão o primeiro caso que falhou, com o esperado e o visto', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: PROVA_QUE_VOLTA });
  assert.deepEqual(byRun(feed(world))[0]!.back, 'Voltou: C2: esperado 4,5, veio 4,1');
});

test('quadro, critério 25: duas execuções que voltaram pela revisão, uma com achado e outra sem, escrevem o motivo de cada uma', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [...PROVADA_E_REVISTA, revisadoLido([ACHADO_LIDO]), planStarted(1)] });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: [...PROVADA_E_REVISTA, revisadoLido([]), planStarted(1)] });
  assert.deepEqual(byRun(feed(world)).map(({ back }) => back), ['Voltou: esperado 10, veio 9', 'Voltou: um resumo']);
});

test('quadro, critério 25: a prova que passa tira o motivo da prova, e a revisão segue com o seu até dar outro resultado', async (t) => {
  const world = new World(t);
  const nova = (n: number, cases: object[], verdict: string): object[] => [
    { type: 'step_started', step: 'plan', visit: n, interrupted: false },
    finished('plan', 'planned'),
    { type: 'step_started', step: 'implement', visit: n, interrupted: false },
    finished('implement', 'done'),
    proveStarted(`t${n}`, n),
    provedWith(cases, verdict),
  ];
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [...PROVADA_E_REVISTA, revisadoLido([ACHADO_LIDO]), ...nova(2, [failedCase('C2')], 'failed'), planStarted(2)] });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: [...PROVADA_E_REVISTA, revisadoLido([ACHADO_LIDO]), ...nova(2, [passedCase('C1')], 'passed'), reviewStarted(2)] });
  await execution(world, 'aaaaa3', { flow: from('write_proof'), events: [...PROVADA_E_REVISTA, revisadoLido([ACHADO_LIDO]), ...nova(2, [passedCase('C1')], 'passed'), reviewStarted(2), revisadoLido([], 'clean')] });
  assert.deepEqual(colunaEVolta(feed(world)), [
    ['code', 'Voltou: C2: esperado 4,5, veio 4,1'],
    ['check', 'Voltou: esperado 10, veio 9'],
    ['check', null],
  ]);
});

test('quadro, critério 25: a parada em pergunta do plano some o motivo, e a execução que para antes da pergunta o mantém', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: PROVA_QUE_VOLTA });
  const asked = [finished('plan', 'product_question'), { type: 'asked', step: 'ask_work', question: 'q', options: [] }];
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: [...PROVA_QUE_VOLTA, ...asked] });
  assert.deepEqual(colunaEVolta(feed(world)), [
    ['code', 'Voltou: C2: esperado 4,5, veio 4,1'],
    ['you', null],
  ]);
});

test('quadro, critério 25: a prova sem caso que falhou diz o motivo da primeira linha de checks; sem motivo gravado é só Voltou', async (t) => {
  const world = new World(t);
  const check = { check: 'npm test', outcome: 'failed', exit: 1, worse: ['a', 'b'], missing: [], unclear: [] };
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), withData('prove', 'failed', { side: 'new', proof: 1, cases: [], checks: [check] }), planStarted(1)] });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), withData('prove', 'failed', { side: 'new', proof: 1, cases: [], checks: [] }), planStarted(1)] });
  assert.deepEqual(byRun(feed(world)).map(({ back }) => back), ['Voltou: npm test: pioraram 2: a, b', 'Voltou']);
});

test('quadro, critério 25: prova que não mudou nada diz que nada mudou em relação ao código antigo', async (t) => {
  const world = new World(t);
  const semMudanca = withData('prove', 'failed', { side: 'new', proof: 1, cases: [], checks: [], why: 'unchanged' });
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), semMudanca, planStarted(1)] });
  assert.deepEqual(byRun(feed(world)).map(({ back }) => back), ['Voltou: nada mudou em relação ao código antigo']);
});

test('quadro, critério 25: uma execução com data fora da forma não derruba o leitor, e a ao lado mantém o seu motivo', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [BASE, started('implement'), finished('implement', 'done'), proveStarted('t1'), withData('prove', 'failed', { cases: 'x' }), planStarted(1)] });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: PROVA_QUE_VOLTA });
  const quadro = feed(world);
  assert.deepEqual(byRun(quadro).map(({ run, back }) => [run, back]), [
    ['aaaaa1', 'Voltou'],
    ['aaaaa2', 'Voltou: C2: esperado 4,5, veio 4,1'],
  ]);
});

test('quadro, critério 25: ate-aprovar: a prova que volta, a revisão que volta, e a revisão limpa que tira o motivo', async (t) => {
  const world = new World(t);
  const base = [...PROVADA_E_REVISTA, revisadoLido([ACHADO_LIDO])];
  const segunda = (cases: object[], verdict: string, n = 2): object[] => [
    { type: 'step_started', step: 'plan', visit: n, interrupted: false },
    finished('plan', 'planned'),
    { type: 'step_started', step: 'implement', visit: n, interrupted: false },
    finished('implement', 'done'),
    proveStarted(`t${n}`, n),
    provedWith(cases, verdict),
  ];
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [...base, ...segunda([failedCase('C2')], 'failed'), planStarted(2)] });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: [...base, ...segunda([passedCase('C1')], 'passed'), reviewStarted(2)] });
  await execution(world, 'aaaaa3', { flow: from('write_proof'), events: [...base, ...segunda([passedCase('C1')], 'passed'), reviewStarted(2), revisadoLido([], 'clean')] });
  assert.deepEqual(colunaEVolta(feed(world)), [
    ['code', 'Voltou: C2: esperado 4,5, veio 4,1'],
    ['check', 'Voltou: esperado 10, veio 9'],
    ['check', null],
  ]);
});

// Critério 26: o pé do cartão. Cada evento leva a hora que o caso diz, em segundos a partir de 12h de 1 de janeiro de 2026.
const at26 = (seconds: number): string => new Date(Date.UTC(2026, 0, 1, 12, 0, seconds)).toISOString();
const when = (seconds: number, body: object): object => ({ ...body, at: at26(seconds) });
const GASTO = { usd: 0.22, seconds: 60, models: ['m'], cycles: 1 };
const PLANO: Flow = { version: 1, flow: 'x', start: 'plan', steps: { plan: { kind: 'agent', role: 'planner', next: { planned: 'delivered' } } } };

/** Uma execução de `plan` que termina na hora `seconds`, com o gasto dado, e acaba entregue. */
const planned = (seconds: number, usage?: object): object[] => [
  when(0, BASE),
  when(0, { ...started('plan'), session: 's' }),
  when(seconds, { ...finished('plan', 'planned'), usage }),
  when(seconds, { type: 'ended', state: 'delivered' }),
];

test('quadro, critério 26: tempo e custo de quatro execuções terminadas, com o texto exato de cada cartão', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), created: { at: at26(0) }, events: planned(59, GASTO) });
  await execution(world, 'aaaaa2', { flow: from('plan'), created: { at: at26(0) }, events: planned(119, GASTO) });
  await execution(world, 'aaaaa3', { flow: from('plan'), created: { at: at26(0) }, events: planned(3720, { ...GASTO, usd: 1.5 }) });
  await execution(world, 'aaaaa4', { flow: from('plan'), created: { at: at26(0) }, events: planned(360, { ...GASTO, incomplete: true }) });
  assert.deepEqual(byRun(feed(world)).map(({ foot }) => foot), [
    'menos de 1 min · US$ 0,22',
    '1 min · US$ 0,22',
    '1 h 2 min · US$ 1,50',
    '6 min · ao menos US$ 0,22',
  ]);
});

test('quadro, critério 26: sem agente, o tempo sai sozinho, e sem gasto gravado o pé não traz custo', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', {
    flow: from('prove_old'),
    created: { at: at26(0) },
    events: [when(0, BASE), when(0, started('prove_old')), when(120, finished('prove_old', 'ready')), when(120, { type: 'ended', state: 'delivered' })],
  });
  assert.equal(byRun(feed(world))[0]!.foot, '2 min');
});

test('quadro, critério 26: quem espera outra execução não tem pé, e a prova e a pergunta seguem o caso sem-pe', async (t) => {
  const world = new World(t);
  const base = repository(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan'), { type: 'asked', step: 'ask_work', question: 'q', options: [] }], live: false });
  await execution(world, 'aaaaa2', {
    flow: from('write_proof'),
    created: { base, from: 'refs/heads/main' },
    events: [{ type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa3', on: [{ run: 'aaaaa3' }] }],
  });
  await execution(world, 'aaaaa3', { flow: from('prove_old'), events: [BASE, started('prove_old')] });
  const cards = byRun(feed(world)).map(({ run, column, foot }) => [run, column, foot !== undefined]);
  assert.deepEqual(cards, [
    ['aaaaa1', 'you', false],
    ['aaaaa2', 'queue', false],
    ['aaaaa3', 'proof', true],
  ]);
});

test('quadro, critério 26: uma queda deixa o tempo ao menos, e o gasto segue o registro', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', {
    flow: from('plan'),
    created: { at: at26(0) },
    events: [
      when(0, BASE),
      when(0, started('plan')),
      when(36000, { type: 'resumed', step: 'plan', reason: 'interrupted', died_at: at26(120) }),
      when(36000, { ...started('plan'), interrupted: true }),
      when(36240, { ...finished('plan', 'planned'), usage: GASTO }),
      when(36240, { type: 'ended', state: 'delivered' }),
    ],
  });
  assert.equal(byRun(feed(world))[0]!.foot, 'ao menos 6 min · US$ 0,22');
});

test('quadro, critério 26: a mesma queda, com a sessão nos dois passos, dá o gasto como ao menos; sem gasto gravado, só o tempo', async (t) => {
  const world = new World(t);
  const queda = (usage?: object): object[] => [
    when(0, BASE),
    when(0, { ...started('plan'), session: 's' }),
    when(36000, { type: 'resumed', step: 'plan', reason: 'interrupted', died_at: at26(120) }),
    when(36000, { ...started('plan'), session: 's', interrupted: true }),
    when(36240, { ...finished('plan', 'planned'), usage }),
    when(36240, { type: 'ended', state: 'delivered' }),
  ];
  await execution(world, 'aaaaa1', { flow: from('plan'), created: { at: at26(0) }, events: queda(GASTO) });
  await execution(world, 'aaaaa2', { flow: from('plan'), created: { at: at26(0) }, events: queda() });
  assert.deepEqual(byRun(feed(world)).map(({ foot }) => foot), ['ao menos 6 min · ao menos US$ 0,22', 'ao menos 6 min']);
});

test('quadro, critério 26: o primeiro agente vivo, com sessão e sem gasto gravado, mostra só o tempo', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, { ...started('plan'), session: 's' }] });
  assert.match(byRun(feed(world))[0]!.foot!, /^\d+ min$/);
});

test('quadro, critério 26: um gasto aberto numa fila mostra ao menos no custo', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', {
    flow: from('plan'),
    created: { at: at26(0) },
    events: [
      when(0, BASE),
      when(0, { ...started('plan'), session: 's' }),
      when(60, { ...finished('plan', 'planned'), usage: GASTO }),
      when(60, { ...started('implement'), session: 's' }),
      when(120, { type: 'resumed', step: 'implement', reason: 'interrupted', died_at: at26(120) }),
      when(120, { type: 'queued', step: 'implement', slot: 'agent' }),
    ],
  });
  const [card] = byRun(feed(world));
  assert.equal(card!.column, 'queue');
  assert.match(card!.foot!, / · ao menos US\$ 0,22$/);
});

test('quadro, critério 26: uma execução com dado fora da forma não tem pé, e a boa mantém o seu', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), created: { prepared: null }, events: [BASE, started('plan')] });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, { ...started('plan'), at: 'x' }] });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan'), finished('plan', 'planned'), { type: 'ended', state: 'delivered' }].map((e, i) => (i === 2 ? { ...e, usage: { seconds: 60, models: ['m'], cycles: 1 } } : e)) });
  await execution(world, 'aaaaa4', { flow: from('plan'), events: [BASE, started('plan')] });
  const cards = byRun(feed(world));
  assert.deepEqual(cards.map(({ run, column }) => [run, column]).slice(0, 2), [['aaaaa1', 'code'], ['aaaaa2', 'code']]);
  assert.equal('foot' in cards[0]!, false);
  assert.equal('foot' in cards[1]!, false);
  assert.equal('foot' in cards[2]!, false, 'um gasto sem usd não tem pé');
  assert.match(cards[3]!.foot!, /^\d+ min$/);
});

test('quadro, critério 26: o pé confere com o `status`: 1 h 2 min e US$ 1,50, nos dois', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: PLANO, created: { at: at26(0) }, events: planned(3720, { ...GASTO, usd: 1.5 }) });
  const cli = world.program;
  const card = byRun(feed(world))[0]!;
  assert.equal(card.foot, '1 h 2 min · US$ 1,50');
  world.program = cli;
  const status = world.cli('status', 'aaaaa1');
  assert.equal(status.code, 0, status.err);
  assert.match(status.out, /^ {2}total: 1 h 2 min$/m);
  assert.match(status.out, /gasto dos agentes: US\$ 1,50,/);
});

// Critério 29: a pergunta e o motivo de `Sua vez`, lidos do disco.
const PAUSA = (step: string, reason: string, extra: object = {}): object => ({ type: 'paused', step, reason, detail: 'd', ...extra });
const PERGUNTA = (step: string, question = 'q'): object => ({ type: 'asked', step, question, options: [] });
const RETOMADA = (step: string, reason: string): object => ({ type: 'resumed', step, reason });
const LIMITES = { version: 1, roles: {}, limits: { usd: 5, minutes: 45 } };
const ENTREGA = path.join(import.meta.dirname, '..', 'examples', 'entrega', 'ticket.md');
/** As esperas em ordem de `run`: a pergunta e o motivo de cada cartão, com `null` no que falta. */
const esperas = (quadro: Board): (string | null)[][] => byRun(quadro).map(({ wait }) => [wait?.question ?? null, wait?.why ?? null]);
/** A espera sem `since` e `ago`: os dois campos têm os seus testes, do critério 30; as outras chaves seguem conferidas. */
const semHora = (wait: Board['cards'][number]['wait']): Board['cards'][number]['wait'] => {
  if (wait === undefined) return undefined;
  const { since, ago: tempo, ...rest } = wait;
  return rest;
};
/** O fluxo de exemplo, com `revisar` no lugar do passo `implement`, em todo o fluxo. */
function revisado(): Flow {
  const troca = (nome: string): string => (nome === 'implement' ? 'revisar' : nome);
  const steps = Object.fromEntries(Object.entries(EXEMPLO.steps).map(([nome, step]) => [troca(nome), { ...step, next: Object.fromEntries(Object.entries(step.next).map(([k, v]) => [k, troca(v)])) } as Step]));
  return { ...EXEMPLO, start: 'revisar', steps };
}

test('quadro, critério 29: as três perguntas dizem a pergunta, e o motivo só quando há resumo do último trabalho', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('approve'), events: [PERGUNTA('approve')], live: false });
  const trabalho = [BASE, started('implement'), { type: 'step_finished', step: 'implement', verdict: 'contradiction', summary: 'um resumo' }, PERGUNTA('ask_work')];
  await execution(world, 'aaaaa2', { flow: from('implement'), events: trabalho, live: false });
  await execution(world, 'aaaaa3', { flow: from('implement'), events: [BASE, started('implement'), { type: 'step_finished', step: 'implement', verdict: 'contradiction' }, PERGUNTA('ask_work')], live: false });
  assert.deepEqual(esperas(feed(world)), [['O ticket está pronto. Aprova?', null], ['Como seguir?', 'um resumo'], ['Como seguir?', null]]);
});

test('quadro, critério 29: a aprovação conta os casos do ticket aprovado, e sem cópia confiável não conta', async (t) => {
  const world = new World(t);
  const texto = fs.readFileSync(ENTREGA, 'utf8');
  await execution(world, 'aaaaa1', { flow: from('approve'), created: { ticket: { version: 1, sha256: sha256(texto), found: {}, source: 'x' } }, events: [PERGUNTA('approve')], live: false });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa1'), 'ticket.md'), texto);
  await execution(world, 'aaaaa2', { flow: from('approve'), created: { ticket: { version: 1, sha256: sha256(texto), found: {}, source: 'x' } }, events: [PERGUNTA('approve')], live: false });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa2'), 'ticket.md'), `${texto}\nalterado\n`);
  await execution(world, 'aaaaa3', { flow: from('approve'), created: { ticket: { version: 1, sha256: sha256(texto), found: {}, source: 'x' } }, events: [PERGUNTA('approve')], live: false });
  fs.rmSync(path.join(dirOf(world, 'aaaaa3'), 'ticket.md'));
  assert.deepEqual(esperas(feed(world)), [['O ticket está pronto, com 2 casos. Aprova?', null], ['O ticket está pronto. Aprova?', null], ['O ticket está pronto. Aprova?', null]]);
});

test('quadro, critério 29: as cinco paradas por limite dizem o que acabou, em que etapa, e o que libera', async (t) => {
  const world = new World(t);
  world.env.TZ = 'UTC';
  const parada = (id: string, reason: string, extra: object = {}): Promise<void> => execution(world, id, { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', reason, extra)], live: false });
  await parada('aaaaa1', 'time_limit');
  await parada('aaaaa2', 'cost_limit');
  await parada('aaaaa3', 'usage_limit', { resets_at: '2030-01-02T03:04:00.000Z' });
  await parada('aaaaa4', 'usage_limit');
  await parada('aaaaa5', 'paid_credits');
  for (const id of ['aaaaa1', 'aaaaa2', 'aaaaa3', 'aaaaa4', 'aaaaa5']) fs.writeFileSync(path.join(dirOf(world, id), 'runtime.json'), JSON.stringify(LIMITES));
  assert.deepEqual(esperas(feed(world)), [
    ['O tempo acabou no meio de Planejar. Continuo?', 'Continuar libera mais 45 min.'],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', 'Continuar libera mais US$ 5,00.'],
    ['O limite do seu plano acabou no meio de Planejar. Continuo?', 'O limite volta em 02/01, às 03:04.'],
    ['O limite do seu plano acabou no meio de Planejar. Continuo?', null],
    ['O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?', null],
  ]);
});

test('issue 114, parte 3, critério 6: só o limite que existe no runtime.json explica o que continuar libera', async (t) => {
  const world = new World(t);
  const parada = (id: string, reason: string): Promise<void> => execution(world, id, { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', reason)], live: false });
  await parada('aaaaa1', 'time_limit');
  await parada('aaaaa2', 'cost_limit');
  await parada('aaaaa3', 'cost_limit');
  await parada('aaaaa4', 'time_limit');
  await parada('aaaaa5', 'cost_limit');
  const grava = (id: string, limits?: object): void => {
    fs.writeFileSync(path.join(dirOf(world, id), 'runtime.json'), JSON.stringify({ version: 1, roles: {}, ...(limits === undefined ? {} : { limits }) }));
  };
  grava('aaaaa1', { minutes: 45 });
  grava('aaaaa2', { usd: 5 });
  grava('aaaaa3', { minutes: 45 });
  grava('aaaaa4', { usd: 5 });
  grava('aaaaa5');
  assert.deepEqual(esperas(feed(world)), [
    ['O tempo acabou no meio de Planejar. Continuo?', 'Continuar libera mais 45 min.'],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', 'Continuar libera mais US$ 5,00.'],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', null],
    ['O tempo acabou no meio de Planejar. Continuo?', null],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', null],
  ]);
});

test('quadro, critério 29: antes de começar diz antes, e depois de retomada o limite inteiro segue no motivo', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, PAUSA('plan', 'cost_limit')], live: false });
  await execution(world, 'aaaaa2', { flow: from('implement'), events: [BASE, started('implement'), PAUSA('implement', 'cost_limit')], live: false });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', 'cost_limit'), RETOMADA('plan', 'cost_limit'), PAUSA('plan', 'cost_limit')], live: false });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa1'), 'runtime.json'), JSON.stringify(LIMITES));
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa3'), 'runtime.json'), JSON.stringify(LIMITES));
  assert.deepEqual(esperas(feed(world)), [
    ['O limite de gasto acabou antes de Planejar. Continuo?', 'Continuar libera mais US$ 5,00.'],
    ['O limite de gasto acabou no meio de Implementar. Continuo?', null],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', 'Continuar libera mais US$ 5,00.'],
  ]);
});

test('quadro, critério 29: cada etapa aparece pelo tipo e pelo papel, e o implementador num passo chamado revisar segue o papel', async (t) => {
  const world = new World(t);
  const passos = ['write_proof', 'prove_old', 'implement', 'prove', 'review', 'deliver'];
  for (const [i, passo] of passos.entries()) {
    await execution(world, `aaaaa${i + 1}`, { flow: from(passo), events: [BASE, started(passo), PAUSA(passo, 'cost_limit')], live: false });
  }
  await execution(world, 'aaaaa7', { flow: revisado(), events: [BASE, started('revisar'), PAUSA('revisar', 'cost_limit')], live: false });
  assert.deepEqual(esperas(feed(world)).map(([pergunta]) => pergunta), [
    'O limite de gasto acabou no meio de Escrever a prova. Continuo?',
    'O limite de gasto acabou no meio de Provar o código de hoje. Continuo?',
    'O limite de gasto acabou no meio de Implementar. Continuo?',
    'O limite de gasto acabou no meio de Provar a mudança. Continuo?',
    'O limite de gasto acabou no meio de Revisar. Continuo?',
    'O limite de gasto acabou no meio de Entregar. Continuo?',
    'O limite de gasto acabou no meio de Implementar. Continuo?',
  ]);
});

test('quadro, critério 29: um runtime.json que não é JSON, ou com limite zero, deixa a pergunta sem motivo, e a vizinha mantém o seu', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', 'cost_limit')], live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', 'cost_limit')], live: false });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', 'cost_limit')], live: false });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa1'), 'runtime.json'), 'não é json');
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa2'), 'runtime.json'), JSON.stringify({ ...LIMITES, limits: { usd: 0, minutes: 45 } }));
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa3'), 'runtime.json'), JSON.stringify(LIMITES));
  const quadro = feed(world);
  assert.deepEqual(esperas(quadro), [
    ['O limite de gasto acabou no meio de Planejar. Continuo?', null],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', null],
    ['O limite de gasto acabou no meio de Planejar. Continuo?', 'Continuar libera mais US$ 5,00.'],
  ]);
  assert.deepEqual(byRun(quadro).map(({ column }) => column), ['you', 'you', 'you']);
});

test('quadro, critério 29: `wait` só sai no cartão de você, e não nos de código ou entregues', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan'), { type: 'ended', state: 'delivered' }], live: false });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', 'cost_limit')], live: false });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa3'), 'runtime.json'), JSON.stringify(LIMITES));
  const cards = byRun(feed(world));
  assert.deepEqual(cards.map(({ column }) => column), ['code', 'delivered', 'you']);
  assert.equal('wait' in cards[0]!, false);
  assert.equal('wait' in cards[1]!, false);
  assert.deepEqual(semHora(cards[2]!.wait), { question: 'O limite de gasto acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais US$ 5,00.' });
});

// Critério 29: a queda e a falha no leitor. As execuções ficam sem condutor (`live: false`), como uma queda de verdade.
const QUEDA = 'A execução parou sem terminar. Retomo?';

test('quadro, critério 29: as seis quedas do caso caiu dizem a pergunta, e em que etapa cada uma caiu', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], live: false });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), live: false });
  await execution(world, 'aaaaa3', { flow: from('write_proof'), events: [{ type: 'queued', step: 'write_proof', slot: 'agent' }], live: false });
  await execution(world, 'aaaaa4', { flow: from('deliver'), events: [BASE], live: false });
  await execution(world, 'aaaaa5', { flow: from('deliver'), events: [BASE, started('deliver'), finished('deliver', 'done')], live: false });
  await execution(world, 'aaaaa6', { flow: from('write_proof'), events: [{ type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa9', on: [{ run: 'aaaaa9' }] }], live: false });
  assert.deepEqual(esperas(feed(world)), [
    [QUEDA, 'O Ovenbird caiu no meio de Planejar.'],
    [QUEDA, 'O Ovenbird caiu no meio dos testes do projeto.'],
    [QUEDA, 'O Ovenbird caiu antes de Escrever a prova.'],
    [QUEDA, 'O Ovenbird caiu antes de Entregar.'],
    [QUEDA, 'O Ovenbird caiu ao terminar.'],
    [QUEDA, 'O Ovenbird caiu antes de Escrever a prova.'],
  ]);
});

test('quadro, critério 29: a pergunta da queda, numa execução em plan que não está viva, diz no meio de Planejar', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], live: false });
  assert.deepEqual(esperas(feed(world)), [[QUEDA, 'O Ovenbird caiu no meio de Planejar.']]);
});

test('quadro, critério 29: as quatro falhas dizem em que etapa caíram, e o detalhe gravado, ou nada quando o detalhe está vazio', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd' }], live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, { type: 'failed', step: 'plan', reason: 'x', detail: 'd' }], live: false });
  await execution(world, 'aaaaa3', { flow: from('deliver'), events: [BASE, started('deliver'), finished('deliver', 'done'), { type: 'failed', step: 'delivered', reason: 'copy_broken', detail: 'd' }], live: false });
  await execution(world, 'aaaaa4', { flow: from('deliver'), events: [BASE, started('deliver'), { type: 'failed', step: 'deliver', reason: 'changed_after_proof', detail: '' }], live: false });
  assert.deepEqual(esperas(feed(world)), [
    ['A execução falhou em Planejar.', 'd'],
    ['A execução falhou antes de Planejar.', 'd'],
    ['A execução falhou ao terminar.', 'd'],
    ['A execução falhou em Entregar.', null],
  ]);
});

test('quadro, critério 29: os testes do projeto que já falham e os que não rodam dizem a sua frase, sem citar a escrita da prova', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('write_proof'), events: [{ type: 'failed', step: 'write_proof', reason: 'checks_failing', detail: 'd' }], live: false });
  await execution(world, 'aaaaa2', { flow: from('write_proof'), events: [{ type: 'failed', step: 'write_proof', reason: 'checks_broken', detail: 'd' }], live: false });
  assert.deepEqual(esperas(feed(world)), [
    ['Os testes do projeto já falham antes da mudança.', 'd'],
    ['Não consegui rodar os testes do projeto.', 'd'],
  ]);
});

test('quadro, critério 29: uma queda em plan não começado diz antes de Planejar quando a evidência dos testes está inteira, e no meio dos testes quando falta', async (t) => {
  const world = new World(t);
  const checks = [{ ...OK }];
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [{ type: 'baseline', checks, evidence: 'x' }], live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [{ type: 'baseline', checks, evidence: 'x' }], live: false });
  // A evidência fica no seq do evento `baseline`, que é o 2 aqui.
  fs.mkdirSync(runDir(dirOf(world, 'aaaaa1')).evidence(2, evidenceName('check', 0, 'npm test')), { recursive: true });
  assert.deepEqual(esperas(feed(world)), [
    [QUEDA, 'O Ovenbird caiu antes de Planejar.'],
    [QUEDA, 'O Ovenbird caiu no meio dos testes do projeto.'],
  ]);
});

test('quadro, critério 29: uma evidência que não pode ser lida na queda conta como faltando, e a vizinha mantém a sua espera', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [{ type: 'baseline', checks: [{ ...OK, junit: true }], evidence: 'x' }], live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')], live: false });
  // Um `junit.xml` que é pasta não pode ser lido: a leitura da evidência dá erro.
  fs.mkdirSync(path.join(runDir(dirOf(world, 'aaaaa1')).evidence(2, evidenceName('check', 0, 'npm test')), 'junit.xml'), { recursive: true });
  assert.deepEqual(esperas(feed(world)), [
    [QUEDA, 'O Ovenbird caiu no meio dos testes do projeto.'],
    [QUEDA, 'O Ovenbird caiu no meio de Planejar.'],
  ]);
});

test('quadro, critério 29: a falha que vale é a última gravada, mesmo depois de retomar e de terminar a etapa anterior', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', {
    flow: from('plan'),
    events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'primeira' }, RETOMADA('plan', 'x'), finished('plan', 'planned'), started('implement'), { type: 'failed', step: 'implement', reason: 'x', detail: 'segunda' }],
    live: false,
  });
  assert.deepEqual(esperas(feed(world)), [['A execução falhou em Implementar.', 'segunda']]);
});

test('quadro, critério 29: uma falha sem passo gravado cai no motivo desconhecido, com o motivo gravado, e a vizinha mantém a dela', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', reason: 'x', detail: 'd' }], live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd' }], live: false });
  const cards = byRun(feed(world));
  assert.equal(cards[0]!.column, 'you');
  assert.deepEqual(semHora(cards[0]!.wait), { question: 'A execução parou por um motivo que esta janela não conhece.', why: 'x' }, 'sem passo, o motivo desconhecido');
  assert.deepEqual(semHora(cards[1]!.wait), { question: 'A execução falhou em Planejar.', why: 'd' });
});

// Critério 29, as paradas novas no leitor: a fila presa, a espera presa, a execução que não se lê e a parada sem regra própria.
const FILA = 'A fila parou: machine.json tem um erro.';
const ESPERA = 'A espera por outra execução precisa de você.';
const LEITURA = 'Não consigo ler esta execução.';
const ANDA = 'Esta execução anda, mas a janela não consegue lê-la. Atualize o Ovenbird e abra de novo.';
const DESCONHECIDO = 'A execução parou por um motivo que esta janela não conhece.';

test('quadro, critério 29, linha 1: fila presa por machine.json inválido diz a pergunta e o erro do arquivo, e a queda dela segue a sua frase', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, { type: 'queued', step: 'plan', slot: 'agent' }] });
  const machine = world.path('.config', 'ovenbird', 'machine.json');
  fs.mkdirSync(path.dirname(machine), { recursive: true });
  fs.writeFileSync(machine, 'lixo\n');
  const [espera] = esperas(feed(world));
  assert.equal(espera![0], FILA);
  assert.ok(String(espera![1]).startsWith(`${machine}: `), String(espera![1]));
  assert.ok(String(espera![1]).includes('não é um JSON válido'), String(espera![1]));
  fs.writeFileSync(machine, '{"version":1,"slots":{"agent":0}}\n');
  assert.deepEqual(esperas(feed(world)), [[FILA, `${machine}: slots.agent precisa ser um inteiro de 1 a 10, e é 0`]]);
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, { type: 'queued', step: 'plan', slot: 'agent' }], live: false });
  assert.deepEqual(esperas(feed(world)), [[FILA, `${machine}: slots.agent precisa ser um inteiro de 1 a 10, e é 0`], [QUEDA, 'O Ovenbird caiu antes de Planejar.']], 'a queda de uma fila presa segue a sua frase');
});

test('quadro, critério 29, linha 2: espera presa por execução cancelada diz a pergunta e o motivo, e uma dependência que não se confere diz o erro', async (t) => {
  const world = new World(t);
  const base = repository(world);
  await execution(world, 'aaaaa2', { flow: from('plan'), live: false, events: [CANCELLED] });
  await waiting(world, base, 'after: aaaaa2', [{ run: 'aaaaa2' }]);
  assert.deepEqual(esperas(feed(world)), [[ESPERA, 'a execução aaaaa2 foi cancelada']]);
  const checado = new World(t);
  const outro = repository(checado);
  await waiting(checado, outro, 'after: aaaaa2', [null] as unknown as object[]);
  const [dependencia] = esperas(feed(checado));
  assert.equal(dependencia![0], ESPERA);
  assert.ok(String(dependencia![1]).startsWith('não deu para conferir: '), String(dependencia![1]));
});

test('quadro, critério 29, linha 3: execução ilegível diz a pergunta e o erro da leitura, e a que tem condutor vivo troca a pergunta', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), registro: 'lixo\nlixo\n', live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), registro: 'lixo\nlixo\n' });
  assert.deepEqual(esperas(feed(world)), [
    [LEITURA, 'linha 1 de events.jsonl é ilegível'],
    [ANDA, 'linha 1 de events.jsonl é ilegível'],
  ]);
});

test('quadro, critério 29, linha 3: evidência que não pode ser lida diz a pergunta de quem anda, com o erro dela; a vizinha em plan começado segue em código, sem espera', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [{ type: 'baseline', checks: [{ ...OK, junit: true }], evidence: 'x' }] });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')] });
  // Um `junit.xml` que é pasta não pode ser lido: a leitura da evidência dá erro, e a execução viva segue com ele no cartão.
  fs.mkdirSync(path.join(runDir(dirOf(world, 'aaaaa1')).evidence(2, evidenceName('check', 0, 'npm test')), 'junit.xml'), { recursive: true });
  const [anda, vizinha] = esperas(feed(world));
  assert.equal(anda![0], ANDA);
  assert.match(String(anda![1]), /^EISDIR/);
  assert.deepEqual(vizinha, [null, null], 'a vizinha segue em código, sem espera');
});

test('quadro, critério 29, linha 4: as paradas de um mundo só dizem a sua pergunta; todo cartão de você tem espera, e o de código não tem', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan'), PAUSA('plan', 'lua_cheia')], live: false });
  const comJuiz: Flow = { ...EXEMPLO, start: 'juiz', steps: { ...EXEMPLO.steps, juiz: { kind: 'agent', role: 'juiz', next: { done: 'delivered' } } as unknown as Step } };
  await execution(world, 'aaaaa2', { flow: comJuiz, events: [BASE, started('juiz')] });
  await execution(world, 'aaaaa3', { flow: from('plan'), live: false, events: entregue({ type: 'reviewed', result: 'accepted', text: '', compared: { files: [1] } }) });
  await execution(world, 'aaaaa4', { flow: from('plan'), events: [BASE, started('plan')] });
  const quadro = feed(world);
  assert.deepEqual(esperas(quadro), [
    [DESCONHECIDO, 'lua_cheia'],
    [DESCONHECIDO, null],
    [DESCONHECIDO, null],
    [null, null],
  ]);
  for (const card of quadro.cards) assert.equal('wait' in card, card.column === 'you', card.run);
});

// Critério 30 no leitor: desde quando e há quanto tempo cada cartão de você espera. As horas saem de `AT` e de `ago`, sem nova leitura do relógio.
/** A data de `minutos` minutos antes de `AT`, sem fração de segundo: o `mtime` do arquivo guarda só os segundos. */
const ha = (minutos: number): Date => new Date(ago(minutos).slice(0, 19) + '.000Z');

test('quadro, critério 30: uma falha em plan diz since igual à hora do evento, e o tempo de agora, de minutos, de horas e de dias', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd', at: ago(200) }], live: false });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd', at: ago(17) }], live: false });
  await execution(world, 'aaaaa3', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd', at: ago(2820) }], live: false });
  await execution(world, 'aaaaa4', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd', at: ago(-60) }], live: false });
  const cartoes = byRun(feed(world));
  assert.deepEqual(cartoes.map(({ wait }) => wait?.since), [ago(200), ago(17), ago(2820), ago(-60)]);
  assert.deepEqual(cartoes.map(({ wait }) => wait?.ago), ['há 3 h', cartoes[1]!.wait!.ago, 'há 1 dia', 'agora']);
  assert.match(cartoes[1]!.wait!.ago!, /^há \d+ min$/);
});

test('quadro, critério 30: uma execução viva que não pode ser lida não tem since nem ago, e segue em você', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { registro: 'lixo\nlixo\n' });
  const [card] = feed(world).cards;
  assert.equal(card!.column, 'you');
  assert.equal('since' in card!.wait!, false);
  assert.equal('ago' in card!.wait!, false);
});

test('quadro, critério 30, linha 1: numa execução que caiu, since é a data do events.jsonl, e não o último evento', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], live: false, at: ago(300) });
  fs.utimesSync(path.join(dirOf(world, 'aaaaa1'), 'events.jsonl'), ha(10), ha(10));
  const [card] = feed(world).cards;
  assert.equal(card!.wait!.since, ha(10).toISOString());
  assert.match(card!.wait!.ago!, /^há \d+ min$/, 'o quadro é lido um minuto depois de AT, então o número não é exato');
});

test('quadro, critério 30, linha 1: um arquivo em logs/ mais novo que o events.jsonl dá a hora da queda', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], live: false, at: ago(300) });
  const dir = dirOf(world, 'aaaaa1');
  fs.utimesSync(path.join(dir, 'events.jsonl'), ha(120), ha(120));
  fs.mkdirSync(path.join(dir, 'logs'));
  fs.writeFileSync(path.join(dir, 'logs', 'saida.txt'), 'x\n');
  fs.utimesSync(path.join(dir, 'logs', 'saida.txt'), ha(5), ha(5));
  const [card] = feed(world).cards;
  assert.equal(card!.wait!.since, ha(5).toISOString());
  assert.match(card!.wait!.ago!, /^há \d+ min$/);
});

test('quadro, critério 30, linha 1: com logs gravado como arquivo, a leitura da queda falha e vale o último evento; a vizinha mantém a sua', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], live: false, at: ago(300) });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa1'), 'logs'), 'não é pasta\n');
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')], live: false, at: ago(400) });
  fs.utimesSync(path.join(dirOf(world, 'aaaaa2'), 'events.jsonl'), ha(30), ha(30));
  const cartoes = byRun(feed(world));
  assert.equal(cartoes[0]!.column, 'you');
  assert.equal(cartoes[0]!.wait!.since, ago(300));
  assert.equal(cartoes[0]!.wait!.ago, 'há 5 h');
  assert.equal(cartoes[1]!.wait!.since, ha(30).toISOString(), 'a vizinha segue com o seu');
});

test('quadro, critério 30, linha 1: a ordem de você segue o since, e uma execução que caiu entra depois da falha mais antiga', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], live: false, at: ago(300) });
  fs.utimesSync(path.join(dirOf(world, 'aaaaa1'), 'events.jsonl'), ha(10), ha(10));
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd', at: ago(60) }], live: false });
  await execution(world, 'aaaaa3', { registro: 'lixo\nlixo\n' });
  const quadro = feed(world);
  const [primeira, segunda, terceira] = quadro.cards;
  assert.deepEqual([primeira!.run, segunda!.run, terceira!.run], ['aaaaa2', 'aaaaa1', 'aaaaa3']);
  assert.equal(primeira!.wait!.ago, 'há 1 h');
  assert.match(segunda!.wait!.ago!, /^há \d+ min$/);
  assert.equal(terceira!.wait!.ago, undefined);
});

/** Um clone numa pasta do mundo: `git init` e, se há, a origem, como `git remote add origin` a grava. */
function clone(world: World, name: string, address?: string): string {
  const dir = world.path(name);
  fs.mkdirSync(dir, { recursive: true });
  const git = (...args: string[]): void => {
    const result = spawnSync('git', ['-C', dir, ...args], { env: world.env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '-q');
  if (address !== undefined) git('remote', 'add', 'origin', address);
  return dir;
}

/** Uma execução parada na aprovação, sem trava: o caso do quadro de critério 35. */
const aprovacao = (extra: Fixture = {}): Fixture => ({ flow: from('approve'), events: [ASKED], live: false, ...extra });

test('quadro, critério 35, linha 1: quatro clones da mesma origem, em formas diferentes, dão dois projetos, e os três primeiros cartões têm o mesmo project', async (t) => {
  const world = new World(t);
  const origens = ['https://github.com/mrpaiva/ovenbird.git', 'git@github.com:mrpaiva/ovenbird', 'ssh://git@github.com:22/MrPaiva/Ovenbird.git/', 'https://github.com/mrpaiva/outro'];
  for (const [i, origem] of origens.entries()) {
    const id = `aaaaa${i + 1}`;
    await execution(world, id, aprovacao({ name: ['a', 'b', 'c', 'd'][i], repository: clone(world, `clone-${id}`, origem) }));
  }
  const quadro = feed(world);
  assert.deepEqual(quadro.projects.map(({ name }) => name).sort(), ['outro', 'ovenbird']);
  const cards = byRun(quadro);
  assert.equal(new Set(cards.slice(0, 3).map(({ project }) => project)).size, 1);
  assert.notEqual(cards[3]!.project, cards[0]!.project);
});

test('quadro, critério 35, linha 1: clones de uma pasta por caminho com barra no fim, por file:// e por caminho relativo dão um projeto só', async (t) => {
  const world = new World(t);
  const fonte = clone(world, 'fonte');
  const origens = [`${fonte}/`, `file://${fonte}`, '../fonte'];
  for (const [i, origem] of origens.entries()) {
    const id = `aaaaa${i + 1}`;
    await execution(world, id, aprovacao({ name: `p${i}`, repository: clone(world, `clone-${id}`, origem) }));
  }
  const quadro = feed(world);
  assert.deepEqual(quadro.projects.map(({ name }) => name), ['fonte']);
  assert.equal(new Set(quadro.cards.map(({ project }) => project)).size, 1);
});

test('quadro, critério 35, linha 1: cada pasta é lida uma vez, pela configuração local e sem rede', async (t) => {
  const world = new World(t);
  const comOrigem = clone(world, 'com-origem', 'https://github.com/ana/loja');
  const semOrigem = clone(world, 'sem-origem');
  // Depois da preparação: o programa falso só anota o que o leitor chama.
  const real = spawnSync('sh', ['-c', 'command -v git'], { env: world.env, encoding: 'utf8' }).stdout.trim();
  const log = world.path('git-calls');
  fs.writeFileSync(world.path('bin', 'git'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  for (const [i, repo] of [comOrigem, comOrigem, comOrigem, semOrigem, semOrigem].entries()) {
    await execution(world, `aaaaa${i + 1}`, aprovacao({ name: `p${i}`, repository: repo }));
  }
  feed(world);
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((line) => line !== '') : [];
  assert.equal(calls.filter((line) => line.includes('remote.origin.url')).length, 2, calls.join('\n'));
  assert.ok(calls.every((line) => line.includes(' config ')), calls.join('\n'));
  assert.equal(calls.some((line) => /ls-remote|fetch|clone|pull|push/.test(line)), false, calls.join('\n'));
});

test('quadro, critério 35, linha 2: pasta que não é do git, pasta apagada, git init sem origem, .git/config ilegível e pasta comum dentro de outro repositório ficam com o nome do project.json, e sem beside; um vizinho com origem mantém a dele', async (t) => {
  const world = new World(t);
  const naoGit = world.path('nao-git');
  fs.mkdirSync(naoGit);
  const ilegivel = clone(world, 'ilegivel');
  fs.writeFileSync(path.join(ilegivel, '.git', 'config'), '[core\n');
  const outro = clone(world, 'outro', 'https://github.com/ana/outro');
  const comum = path.join(outro, 'comum');
  fs.mkdirSync(comum);
  const casos: [string, string][] = [
    ['nao-git', naoGit],
    ['apagada', world.path('apagada')],
    ['sem-origem', clone(world, 'sem-origem')],
    ['ilegivel', ilegivel],
    ['comum', comum],
  ];
  for (const [i, [name, repo]] of casos.entries()) await execution(world, `aaaaa${i + 1}`, aprovacao({ name, repository: repo }));
  await execution(world, 'aaaaa9', aprovacao({ name: 'vizinho', repository: clone(world, 'vizinho', 'https://github.com/ana/vizinho') }));
  // Uma origem na configuração global da pessoa não vale para nenhuma pasta.
  fs.writeFileSync(path.join(world.env.HOME!, '.gitconfig'), '[remote "origin"]\n\turl = https://github.com/ana/global\n');
  const quadro = feed(world);
  assert.equal(quadro.cards.length, 6);
  for (const [name, repo] of casos) {
    const project = quadro.projects.find(({ key }) => key === KEY(name, repo));
    assert.ok(project, `${name} sem projeto com a chave de hoje`);
    assert.equal(project.name, name);
    assert.equal('beside' in project, false, name);
  }
  const vizinho = quadro.projects.find(({ key }) => key === JSON.stringify({ host: 'github.com', path: 'ana/vizinho' }));
  assert.deepEqual([vizinho?.name, 'beside' in (vizinho ?? {})], ['vizinho', false]);
});

test('quadro, critério 35, linha 3: o caso mesmo-nome dá o nome e o beside de cada projeto, com a pasta do caso no começo', async (t) => {
  const world = new World(t);
  const clones: [string, string][] = [
    ['aaaaa1', 'https://github.com/ana/loja'],
    ['aaaaa2', 'https://github.com/bia/loja.git'],
    ['aaaaa3', 'https://gitlab.com/ana/loja'],
    ['aaaaa4', 'ssh://git@gitlab.com:2222/ana/loja.git'],
  ];
  for (const [id, origem] of clones) await execution(world, id, aprovacao({ name: 'x', repository: clone(world, `clone-${id}`, origem) }));
  fs.mkdirSync(world.path('sozinha'));
  await execution(world, 'aaaaa5', aprovacao({ name: 'loja', repository: world.path('sozinha') }));
  const quadro = feed(world);
  const mostrado = (texto: string | undefined): string | undefined => texto?.replace(world.home, '<pasta>');
  const pares = quadro.projects.map(({ name, beside }) => [name, mostrado(beside)]).sort(([, a], [, b]) => (a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0);
  assert.deepEqual(pares, [
    ['loja', '<pasta>/sozinha'],
    ['loja', 'bia'],
    ['loja', 'github.com/ana'],
    ['loja', 'gitlab.com/ana'],
  ]);
});

test('quadro, critério 35, linha 3: uma pasta sem origem dá a pasta, e um clone dela dá clone de <pasta>', async (t) => {
  const world = new World(t);
  const pasta = world.path('loja');
  fs.mkdirSync(pasta);
  await execution(world, 'aaaaa1', aprovacao({ name: 'loja', repository: pasta }));
  await execution(world, 'aaaaa2', aprovacao({ name: 'loja', repository: clone(world, 'clone', pasta) }));
  const quadro = feed(world);
  assert.deepEqual(quadro.projects.map(({ name, beside }) => [name, beside?.replace(world.home, '<pasta>')]).sort(([, a], [, b]) => (a ?? '') < (b ?? '') ? -1 : 1), [
    ['loja', '<pasta>/loja'],
    ['loja', 'clone de <pasta>/loja'],
  ]);
});

// Quadro, critérios 39 a 46: o leitor aberto (`--follow`). Os eventos destes testes têm a hora `ago(-60)`, uma hora no futuro:
// o tempo do cartão fica em `agora` ou `menos de 1 min` durante o teste inteiro, e a virada de um minuto não cria um quadro extra.
const EVENTO_AGORA = ago(-60);
/** A linha inteira do `failed` de `plan` com seq 4, como o Ovenbird a grava. */
const FALHA_4 = `${JSON.stringify({ v: 1, seq: 4, at: EVENTO_AGORA, type: 'failed', step: 'plan', reason: 'x', detail: 'd' })}\n`;

/**
 * Um leitor aberto: as linhas inteiras que ele escreve, já lidas como JSON, o que foi para a saída de erro, e o fim dele. Quem o
 * encerra, também numa falha, é o `t.after` do `World`, que mata todo processo com o `HOME` dele.
 */
function follower(world: World, { program = FEED, node = process.execPath }: { program?: string; node?: string } = {}) {
  const child = spawn(node, [program, '--follow'], { cwd: world.home, env: world.env });
  const f = { child, lido: [] as Record<string, unknown>[], err: '', resto: '', codigo: null as number | null, saiu: false };
  child.stdout.setEncoding('utf8').on('data', (texto: string) => {
    const partes = (f.resto + texto).split('\n');
    f.resto = partes.pop()!;
    for (const linha of partes) f.lido.push(JSON.parse(linha) as Record<string, unknown>);
  });
  child.stderr.setEncoding('utf8').on('data', (texto: string) => (f.err += texto));
  child.on('close', (codigo: number | null) => {
    f.codigo = codigo;
    f.saiu = true;
  });
  return f;
}
type Follower = ReturnType<typeof follower>;

/** Os quadros que o leitor aberto já escreveu, em ordem. */
const quadrosDe = (f: Follower): Board[] => f.lido.filter((linha) => linha.type === 'board') as unknown as Board[];
/** As colunas de um quadro, em ordem de `run`. */
const colunas = (quadro: Board): [string, string][] => byRun(quadro).map(({ run, column }) => [run, column]);

/** Espera, no máximo 10 s, o último quadro ter estas colunas. */
async function atColumns(f: Follower, esperado: [string, string][]): Promise<void> {
  await until(() => {
    const ultimo = quadrosDe(f).at(-1);
    return ultimo !== undefined && JSON.stringify(colunas(ultimo)) === JSON.stringify(esperado);
  }, 10);
}

test('quadro, critério 39: o leitor aberto escreve o quadro logo e a cada mudança em até 2 s (quadro, critério 40 e quadro, critério 41)', async (t) => {
  const world = new World(t).uncached();
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  // A `aaaaa2` começa fora de `runs`: o leitor não a vê até ela chegar lá.
  const trava2 = path.join(dirOf(world, 'aaaaa2'), 'lock');
  const eventos2 = path.join(dirOf(world, 'aaaaa2'), 'events.jsonl');
  const fora = world.path('fora');
  fs.mkdirSync(fora);
  fs.renameSync(dirOf(world, 'aaaaa2'), path.join(fora, 'aaaaa2'));
  const f = follower(world);
  await until(() => f.lido.length >= 1, 10);
  assert.deepEqual(colunas(quadrosDe(f)[0]!), [['aaaaa1', 'code']]);

  // O sinal de vida (critério 41) e as quatro mudanças correm juntos: cada mudança tem o seu prazo, da ação até o quadro.
  const passo = (acao: () => void, esperado: [string, string][]): Promise<number> =>
    world.elapsed(async () => {
      acao();
      await atColumns(f, esperado);
    });
  let eventosAntesDaMorte = '';
  // As quatro mudanças vêm uma depois da outra; o sinal de vida corre ao lado delas.
  const mudancas = async (): Promise<number[]> => {
    const tempos: number[] = [];
    tempos.push(await passo(() => fs.renameSync(path.join(fora, 'aaaaa2'), dirOf(world, 'aaaaa2')), [['aaaaa1', 'code'], ['aaaaa2', 'code']]));
    tempos.push(await passo(() => fs.appendFileSync(path.join(dirOf(world, 'aaaaa1'), 'events.jsonl'), FALHA_4), [['aaaaa1', 'you'], ['aaaaa2', 'code']]));
    tempos.push(
      await passo(() => {
        const pids = world.processes(trava2);
        assert.ok(pids.length >= 1, 'achei o condutor de aaaaa2');
        eventosAntesDaMorte = fs.readFileSync(eventos2, 'utf8');
        pids.forEach(kill);
      }, [['aaaaa1', 'you'], ['aaaaa2', 'you']]),
    );
    tempos.push(
      await passo(() => {
        // Antes de apagar a pasta: a morte do condutor não tinha mexido no events.jsonl de aaaaa2.
        assert.equal(fs.readFileSync(eventos2, 'utf8'), eventosAntesDaMorte, 'a morte do condutor não mexe no events.jsonl de aaaaa2');
        fs.rmSync(dirOf(world, 'aaaaa2'), { recursive: true, force: true });
      }, [['aaaaa1', 'you']]),
    );
    return tempos;
  };
  const [vivo, tempos] = await Promise.all([world.elapsed(() => until(() => f.lido.some((linha) => linha.type === 'alive'), 10)), mudancas()]);
  assert.ok(vivo >= 4000 && vivo <= 6000, `o sinal de vida saiu em ${vivo} ms`);
  for (const tempo of tempos) assert.ok(tempo <= 2000, `uma mudança levou ${tempo} ms`);
  for (const quadro of quadrosDe(f)) assert.deepEqual(Object.keys(quadro), ['v', 'type', 'at', 'cards', 'projects', 'slots', 'today']);
});

test('quadro, critério 41 e quadro, critério 42: uma linha pela metade não mostra o evento novo, e o sinal de vida só tem v, type e at', async (t) => {
  const world = new World(t).uncached();
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  const f = follower(world);
  await until(() => f.lido.length >= 1, 10);
  const eventos = path.join(dirOf(world, 'aaaaa1'), 'events.jsonl');
  const meio = Math.floor(FALHA_4.length / 2);
  fs.appendFileSync(eventos, FALHA_4.slice(0, meio));
  const ate = await world.elapsed(() => until(() => f.lido.length >= 2, 10));
  assert.ok(ate >= 4000 && ate <= 6000, `a segunda linha saiu em ${ate} ms`);
  assert.deepEqual(f.lido.map((linha) => linha.type), ['board', 'alive']);
  const [quadro] = quadrosDe(f);
  const [, alive] = f.lido;
  assert.deepEqual(Object.keys(alive!).sort(), ['at', 'type', 'v']);
  assert.equal(alive!.v, 1);
  assert.match(String(alive!.at), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(String(alive!.at) > quadro!.at, 'o sinal de vida é depois do quadro');
  assert.deepEqual(colunas(quadro!), [['aaaaa1', 'code']], 'o evento pela metade não aparece');

  fs.appendFileSync(eventos, FALHA_4.slice(meio));
  const completo = await world.elapsed(() => atColumns(f, [['aaaaa1', 'you']]));
  assert.ok(completo <= 2000, `o evento completo levou ${completo} ms para aparecer`);
  assert.deepEqual(f.lido.map((linha) => linha.type), ['board', 'alive', 'board']);
});

test('quadro, critério 46: com a entrada fechada, o leitor aberto termina com 0 em até 2 s, sem escrever erro', async (t) => {
  const world = new World(t).uncached();
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  const f = follower(world);
  await until(() => f.lido.length >= 1, 10);
  const tempo = await world.elapsed(async () => {
    f.child.stdin.end();
    await until(() => f.saiu, 10);
  });
  assert.ok(tempo <= 2000, `saiu em ${tempo} ms`);
  assert.deepEqual([f.codigo, f.err], [0, '']);
});

test('quadro, critério 46: com a saída fechada, o leitor termina com 0 em até 6 s, sem escrever erro, e lê a origem do git uma vez só', async (t) => {
  const world = new World(t).uncached();
  const repo = clone(world, 'com-origem', 'https://github.com/ana/loja');
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA, repository: repo });
  // Depois da preparação: o programa falso só anota o que o leitor chama, como no teste do critério 35.
  const real = spawnSync('sh', ['-c', 'command -v git'], { env: world.env, encoding: 'utf8' }).stdout.trim();
  const log = world.path('git-calls');
  fs.writeFileSync(world.path('bin', 'git'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const antes = snapshot(world);
  const f = follower(world);
  await until(() => f.lido.length >= 1, 10);
  const tempo = await world.elapsed(async () => {
    f.child.stdout.destroy();
    await until(() => f.saiu, 10);
  });
  assert.ok(tempo <= 6000, `saiu em ${tempo} ms`);
  assert.deepEqual([f.codigo, f.err], [0, '']);
  assert.deepEqual(snapshot(world), antes, 'o leitor não grava nada');
  const chamadas = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((line) => line !== '') : [];
  assert.equal(chamadas.filter((line) => line.includes('remote.origin.url')).length, 1, chamadas.join('\n'));
});

test('quadro, critério 39: sem argumento, o leitor escreve uma linha e sai com 0 sem esperar a entrada; outro argumento sai com 1 e diz o primeiro que não é --follow', async (t) => {
  const world = new World(t);
  world.program = FEED;
  // A entrada fica aberta: sem `--follow`, o leitor não a espera.
  const sem = world.cliAsync();
  let fim = false;
  void sem.then(() => {
    fim = true;
  });
  await until(() => fim, 10);
  const resultado = await sem;
  assert.equal(resultado.code, 0, resultado.err);
  assert.equal(resultado.err, '');
  assert.equal(resultado.out.split('\n').length, 2, 'uma linha só, terminada em quebra');
  assert.equal(JSON.parse(resultado.out).type, 'board');

  const casos: [string[], string][] = [
    [['--siga'], '--siga'],
    [['--follow', '--siga'], '--siga'],
    [['--siga', '--outro'], '--siga'],
    [['--follow', '--follow'], '--follow'],
  ];
  for (const [args, primeiro] of casos) {
    const r = world.cli(...args);
    assert.deepEqual([r.code, r.out, r.err], [1, '', `argumento inesperado: ${primeiro}\n`], args.join(' '));
  }
});

test('quadro, critério 39: uma pasta que some depois da lista não vira cartão ilegível, e o projeto dela não aparece', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  // A lista vê o link, e a leitura não acha o que ele aponta.
  fs.symlinkSync(world.path('nada'), dirOf(world, 'aaaaa2'));
  const quadro = feed(world);
  assert.deepEqual(quadro.cards.map(({ run }) => run), ['aaaaa1']);
  assert.deepEqual(quadro.projects.map(({ name }) => name), ['loja']);
});

// Critério 41: o leitor aberto relê um events.jsonl só quando o inode, o tamanho ou a data mudam, e tenta de novo o que não abriu.
/** O inode, o tamanho e a data em nanossegundos de um arquivo, numa linha: é o que o leitor aberto compara. */
function marca(file: string): string {
  const { ino, size, mtimeNs } = fs.statSync(file, { bigint: true });
  return `${ino} ${size} ${mtimeNs}`;
}

/** Um texto do mesmo tamanho do arquivo: `x` em todos os bytes, menos a quebra de linha do fim. */
const xs = (file: string): string => `${'x'.repeat(Number(fs.statSync(file).size) - 1)}\n`;

/** Troca o conteúdo de um arquivo e devolve a ele a data que tinha, até o nanossegundo. */
function comDataDe(world: World, file: string, troca: () => void): void {
  const copia = world.path('data-copia');
  const cp = spawnSync('cp', ['-p', file, copia], { env: world.env, encoding: 'utf8' });
  assert.equal(cp.status, 0, cp.stderr);
  troca();
  const touch = spawnSync('touch', ['-r', copia, file], { env: world.env, encoding: 'utf8' });
  assert.equal(touch.status, 0, touch.stderr);
}

/** Troca o conteúdo sem mudar o inode, o tamanho nem a data: a troca não deixa rastro para o leitor aberto. */
function semRastro(world: World, file: string, texto: string): void {
  const antes = marca(file);
  comDataDe(world, file, () => fs.writeFileSync(file, texto));
  assert.equal(marca(file), antes, 'a troca deixou rastro');
}

/** Põe a data de um arquivo, em nanossegundos, com `touch`. */
function mudaDataPara(file: string, ns: bigint): void {
  const touch = spawnSync('touch', ['-d', `@${ns / 1_000_000_000n}.${String(ns % 1_000_000_000n).padStart(9, '0')}`, file], { encoding: 'utf8' });
  assert.equal(touch.status, 0, touch.stderr);
}

/** Para o leitor aberto enquanto `troca` mexe nos arquivos, para ele não ler no meio da troca. Ele volta ao fim, mesmo se a troca falha. */
async function parado(f: Follower, troca: () => void): Promise<void> {
  const pid = f.child.pid!;
  f.child.kill('SIGSTOP');
  try {
    await until(() => /^State:\s+T/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8')));
    troca();
  } finally {
    f.child.kill('SIGCONT');
  }
}

/** O último quadro que o leitor aberto escreveu, e o cartão de uma execução nele. */
const ultimo = (f: Follower): Board => quadrosDe(f).at(-1)!;
const cartaoDe = (quadro: Board, id: string): Board['cards'][number] | undefined => quadro.cards.find(({ run }) => run === id);

/** Os processos que prendem a trava de uma execução: o `flock` e o `sleep` que ele abriu. */
function prendedores(world: World, lock: string): number[] {
  const pids = world.processes(lock);
  return [...pids, ...pids.flatMap((pid) => fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number))];
}

test('quadro, critério 41: o leitor aberto só relê a execução cujo inode, tamanho ou data mudou, e tenta de novo a que não abriu', async (t) => {
  const world = new World(t);
  const eventos = (id: string): string => path.join(dirOf(world, id), 'events.jsonl');
  await execution(world, 'aaaaa1', { flow: from('plan'), at: EVENTO_AGORA, events: [BASE, { ...started('plan'), session: 's' }, { ...finished('plan', 'planned'), usage: GASTO }, started('implement')] });
  await execution(world, 'aaaaa2', { flow: from('plan'), at: EVENTO_AGORA, events: [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'd' }] });
  for (const id of ['aaaaa3', 'aaaaa4', 'aaaaa5', 'aaaaa6', 'aaaaa7']) await execution(world, id, { flow: from('plan'), at: EVENTO_AGORA, events: [BASE, started('plan')] });
  // aaaaa3 começa com `x` em vez do registro: o texto bom fica guardado para trocar de volta depois.
  const valido = fs.readFileSync(eventos('aaaaa3'), 'utf8');
  // As quebras de linha ficam: uma linha estragada que não é a última torna o registro ilegível, e não só incompleto.
  fs.writeFileSync(eventos('aaaaa3'), valido.replace(/[^\n]/g, 'x'));
  // aaaaa5 não pode ser aberto enquanto a marca `barrado` existe: o módulo faz `readFileSync` dar EACCES para ele.
  fs.writeFileSync(world.path('barra.mjs'), [
    "import fs from 'node:fs';",
    'const lerArquivo = fs.readFileSync;',
    'fs.readFileSync = function (file, ...resto) {',
    "  if (String(file).endsWith('/aaaaa5/events.jsonl') && fs.existsSync(process.env.HOME + '/barrado')) {",
    "    throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });",
    '  }',
    '  return lerArquivo.call(fs, file, ...resto);',
    '};',
  ].join('\n'));
  fs.writeFileSync(world.path('barrado'), '');
  world.env.NODE_OPTIONS = `--import ${world.path('barra.mjs')}`;
  const f = follower(world);
  delete world.env.NODE_OPTIONS;
  await until(() => quadrosDe(f).length >= 1, 10);
  await atColumns(f, [['aaaaa1', 'code'], ['aaaaa2', 'you'], ['aaaaa3', 'you'], ['aaaaa4', 'code'], ['aaaaa5', 'you'], ['aaaaa6', 'code'], ['aaaaa7', 'code']]);
  const primeiro = ultimo(f);
  assert.equal(cartaoDe(primeiro, 'aaaaa1')?.foot, 'menos de 1 min · US$ 0,22');
  assert.equal(cartaoDe(primeiro, 'aaaaa2')?.wait?.question, 'A execução falhou em Planejar.');
  assert.equal(cartaoDe(primeiro, 'aaaaa3')?.wait?.question, ANDA);

  // A cópia de aaaaa6 é feita agora: mesmo tamanho e mesma data, com outro inode. Fica fora de `runs` até a troca.
  const dir6 = dirOf(world, 'aaaaa6');
  const fora6 = world.path('fora-aaaaa6');
  fs.cpSync(dir6, fora6, { recursive: true });
  const copia6 = path.join(fora6, 'events.jsonl');
  fs.writeFileSync(copia6, xs(copia6));
  const touch = spawnSync('touch', ['-r', eventos('aaaaa6'), copia6], { encoding: 'utf8' });
  assert.equal(touch.status, 0, touch.stderr);
  const original6 = fs.statSync(eventos('aaaaa6'), { bigint: true });
  const copia = fs.statSync(copia6, { bigint: true });
  assert.equal(copia.size, original6.size);
  assert.equal(copia.mtimeNs, original6.mtimeNs);
  assert.notEqual(copia.ino, original6.ino);

  await parado(f, () => {
    // Sem rastro: o leitor aberto segue com o que já leu.
    semRastro(world, eventos('aaaaa1'), xs(eventos('aaaaa1')));
    semRastro(world, eventos('aaaaa2'), xs(eventos('aaaaa2')));
    semRastro(world, eventos('aaaaa3'), valido);
    // Só o tamanho muda: a data volta à de antes.
    comDataDe(world, eventos('aaaaa4'), () => fs.appendFileSync(eventos('aaaaa4'), FALHA_4));
    // Só o inode muda: a pasta de aaaaa6 é trocada pela cópia.
    fs.rmSync(dir6, { recursive: true, force: true });
    fs.renameSync(fora6, dir6);
    // Só a data muda: o tamanho é o mesmo, e a data é a antiga mais 1 ns.
    const antes7 = fs.statSync(eventos('aaaaa7'), { bigint: true });
    fs.writeFileSync(eventos('aaaaa7'), xs(eventos('aaaaa7')));
    mudaDataPara(eventos('aaaaa7'), antes7.mtimeNs + 1n);
    const depois7 = fs.statSync(eventos('aaaaa7'), { bigint: true });
    assert.equal(depois7.ino, antes7.ino);
    assert.equal(depois7.size, antes7.size);
    assert.equal(depois7.mtimeNs, antes7.mtimeNs + 1n);
  });
  await atColumns(f, [['aaaaa1', 'code'], ['aaaaa2', 'you'], ['aaaaa3', 'you'], ['aaaaa4', 'you'], ['aaaaa5', 'you'], ['aaaaa6', 'you'], ['aaaaa7', 'you']]);
  const depois = ultimo(f);
  assert.equal(cartaoDe(depois, 'aaaaa4')?.wait?.question, 'A execução falhou em Planejar.');
  assert.equal(cartaoDe(depois, 'aaaaa6')?.wait?.question, LEITURA);
  assert.equal(cartaoDe(depois, 'aaaaa7')?.wait?.question, ANDA);
  for (const quadro of quadrosDe(f)) {
    for (const id of ['aaaaa1', 'aaaaa2', 'aaaaa3']) assert.deepEqual(cartaoDe(quadro, id), cartaoDe(primeiro, id), `o cartão de ${id} mudou sem a execução mudar`);
  }

  // aaaaa5 volta a ser lida: a falha de abrir não ficou guardada, e a marca do arquivo não mudou.
  const marca5 = marca(eventos('aaaaa5'));
  fs.rmSync(world.path('barrado'));
  await atColumns(f, [['aaaaa1', 'code'], ['aaaaa2', 'you'], ['aaaaa3', 'you'], ['aaaaa4', 'you'], ['aaaaa5', 'code'], ['aaaaa6', 'you'], ['aaaaa7', 'you']]);
  assert.equal(marca(eventos('aaaaa5')), marca5, 'a marca de aaaaa5 mudou');

  // Quem sai da lista é esquecido: aaaaa1 sai, e quando volta, com o mesmo `x`, é lida de novo.
  const fora1 = world.path('fora-aaaaa1');
  fs.renameSync(dirOf(world, 'aaaaa1'), fora1);
  await until(() => cartaoDe(ultimo(f), 'aaaaa1') === undefined, 10);
  fs.renameSync(fora1, dirOf(world, 'aaaaa1'));
  await until(() => cartaoDe(ultimo(f), 'aaaaa1')?.wait?.question === ANDA, 10);
  assert.equal(cartaoDe(ultimo(f), 'aaaaa1')?.column, 'you');
});

test('quadro, critério 41: sem reler os eventos, o leitor aberto mostra em até 2 s o condutor que morre, a fila, o machine.json, a dependência que entra na partida e o tempo que anda', async (t) => {
  const world = new World(t).uncached();
  const base = repository(world);
  const eventos = (id: string): string => path.join(dirOf(world, id), 'events.jsonl');
  const git = (...args: string[]): string => {
    const result = spawnSync('git', ['-C', world.path('repo'), ...args], { env: world.env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  // Um commit na `fix/aaaaa4` que ainda não está na `main`: a `main` só anda na quarta mudança.
  git('checkout', '-q', '-b', 'fix/aaaaa4');
  commit(world, { 'entrega.txt': 'y\n' });
  const sha = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'main');

  machineWith(world, 1);
  const slots = world.path('.local', 'state', 'ovenbird', 'slots', 'agent');
  fs.mkdirSync(slots, { recursive: true });
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, QUEUED_AGENT], at: EVENTO_AGORA });
  for (const name of ['000000001-bbbbb1', '000000002-bbbbb2', '000000003-aaaaa2']) await hold(world, path.join(slots, name));
  await execution(world, 'aaaaa3', {
    flow: from('write_proof'),
    created: { base, from: 'refs/heads/main' },
    events: [{ type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa4', on: [{ run: 'aaaaa4' }] }],
    at: EVENTO_AGORA,
  });
  await execution(world, 'aaaaa4', {
    flow: from('deliver'),
    live: false,
    at: EVENTO_AGORA,
    events: [BASE, started('deliver'), withData('deliver', 'done', { delivery: { branch: 'fix/aaaaa4', commit: sha, base, from: 'refs/heads/main', attention: [] } }), { type: 'ended', state: 'delivered' }],
  });

  const f = follower(world);
  await until(() => quadrosDe(f).length >= 1, 10);
  await atColumns(f, [['aaaaa1', 'code'], ['aaaaa2', 'queue'], ['aaaaa3', 'you'], ['aaaaa4', 'delivered']]);
  const primeiro = ultimo(f);
  assert.equal(cartaoDe(primeiro, 'aaaaa2')?.line, 'Espera vaga de agente, 2ª na fila.');
  const slotBbbbb1 = path.join(slots, '000000001-bbbbb1');
  const lockAaaaa1 = path.join(dirOf(world, 'aaaaa1'), 'lock');
  const cartao = (id: string): Board['cards'][number] | undefined => cartaoDe(ultimo(f), id);
  const pe5 = new Date(new Date(primeiro.at).valueOf() - 52_000).toISOString();

  // Cada mudança tem o seu prazo, da ação até o quadro. A virada do tempo do cartão de aaaaa5 corre ao lado delas.
  const passo = (acao: () => void, pronto: () => boolean): Promise<number> =>
    world.elapsed(async () => {
      acao();
      await until(pronto, 10);
    });
  const mudancas = async (): Promise<number[]> => {
    await execution(world, 'aaaaa5', { flow: from('plan'), events: [BASE, started('plan')], at: pe5 });
    await until(() => cartao('aaaaa5')?.foot === 'menos de 1 min', 10);
    await parado(f, () => {
      for (const id of ['aaaaa1', 'aaaaa2', 'aaaaa3', 'aaaaa4', 'aaaaa5']) semRastro(world, eventos(id), xs(eventos(id)));
      assert.equal(cartao('aaaaa5')?.foot, 'menos de 1 min', 'o tempo do cartão andou com o leitor parado');
    });
    const tempos: number[] = [];
    tempos.push(await passo(() => prendedores(world, lockAaaaa1).forEach(kill), () => cartao('aaaaa1')?.column === 'you' && cartao('aaaaa1')?.wait?.question === QUEDA));
    tempos.push(await passo(() => prendedores(world, slotBbbbb1).forEach(kill), () => cartao('aaaaa2')?.line === 'Espera vaga de agente, 1ª na fila.'));
    tempos.push(await passo(() => fs.writeFileSync(world.path('.config', 'ovenbird', 'machine.json'), '{"version":1,"slots":{"agent":0}}'), () => cartao('aaaaa2')?.column === 'you' && cartao('aaaaa2')?.wait?.question === FILA));
    tempos.push(await passo(() => git('merge', '-q', '--ff-only', 'fix/aaaaa4'), () => cartao('aaaaa3')?.column === 'queue'));
    return tempos;
  };
  const [virada, tempos] = await Promise.all([world.elapsed(() => until(() => cartao('aaaaa5')?.foot === '1 min', 20)), mudancas()]);
  // O minuto vira 8 s depois do primeiro quadro, e o critério dá 2 s para o texto novo aparecer.
  assert.ok(virada >= 7000 && virada <= 10_000, `a virada do tempo levou ${virada} ms`);
  for (const tempo of tempos) assert.ok(tempo <= 2000, `uma mudança levou ${tempo} ms`);
  for (const card of ultimo(f).cards) assert.ok(card.wait?.question !== LEITURA && card.wait?.question !== ANDA, `${card.run} diz ${card.wait?.question}`);
});

// Quadro, critério 7: o leitor aberto recomeça com o motor do disco diante de um evento de tipo que ele não conhece. O motor
// antigo é uma cópia de `src/` sem `slot_granted` na lista de tipos; o motor atualizado é o `journal.ts` original.

/** Uma cópia do motor sem o tipo `slot_granted`, como um motor mais antigo que o registro. Devolve o `board-feed.ts` dela. */
function motorAntigo(world: World): string {
  fs.cpSync(path.join(import.meta.dirname, '..', 'src'), world.path('motor', 'src'), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'package.json'), world.path('motor', 'package.json'));
  const journal = world.path('motor', 'src', 'run', 'journal.ts');
  const texto = fs.readFileSync(journal, 'utf8');
  const linha = texto.split('\n').find((line) => line.startsWith('const TYPES')) ?? '';
  assert.equal(linha.split("'slot_granted', ").length, 2, "o texto 'slot_granted', aparece uma vez na lista TYPES");
  fs.writeFileSync(journal, texto.replace(linha, linha.replace("'slot_granted', ", '')));
  return world.path('motor', 'src', 'board-feed.ts');
}

/** O motor do disco passa a conhecer `slot_granted`: a cópia recebe o `journal.ts` original, trocado por `rename`. */
function atualizaMotor(world: World): void {
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'src', 'run', 'journal.ts'), world.path('journal.novo'));
  fs.renameSync(world.path('journal.novo'), world.path('motor', 'src', 'run', 'journal.ts'));
}

/** Um evento `slot_granted` de `plan`, o tipo que o motor antigo não conhece, com a quebra no fim. */
const NOVO_4 = `${JSON.stringify({ v: 1, seq: 4, at: EVENTO_AGORA, type: 'slot_granted', step: 'plan', slot: 'agent' })}\n`;

/** Os eventos de uma execução, como o caminho do arquivo. */
const eventosDe = (world: World, id: string): string => path.join(dirOf(world, id), 'events.jsonl');

/**
 * Conta as vezes que um processo Node nasce neste mundo: um módulo em `NODE_OPTIONS` acrescenta um byte a `aberturas` antes de
 * qualquer programa. Enquanto o arquivo `segura` existe na pasta do mundo, o processo que nasce já foi contado, mas espera, antes
 * de carregar o programa. Devolve a leitura do tamanho, que é 0 enquanto o arquivo não existe.
 */
function contaAberturas(world: World): () => number {
  const modulo = world.path('conta.mjs');
  const arquivo = world.path('aberturas');
  const segura = world.path('segura');
  fs.writeFileSync(
    modulo,
    `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(arquivo)}, 'x');\nwhile (fs.existsSync(${JSON.stringify(segura)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);\n`,
  );
  world.env.NODE_OPTIONS = `--import=${modulo}`;
  return () => (fs.existsSync(arquivo) ? fs.statSync(arquivo).size : 0);
}

test('quadro, critério 7: só um evento inteiro de tipo desconhecido leva o dado no erro, e o texto não muda', () => {
  const linha = (seq: number, corpo: object): string => `${JSON.stringify({ v: 1, seq, at: AT, ...corpo })}\n`;
  const inicio = linha(1, { type: 'run_created', project: 'loja', flow: 'f' });
  const erro = (texto: string): unknown => {
    try {
      parseJournal(Buffer.from(texto));
      return undefined;
    } catch (error) {
      return error;
    }
  };

  const desconhecido = erro(inicio + linha(2, { type: 'novidade' }));
  assert.ok(desconhecido instanceof UnreadableJournal);
  assert.equal(desconhecido.isUnknownEvent, true);
  assert.equal(desconhecido.message, 'linha 2 de events.jsonl não é um evento conhecido');

  const outros: [string, string][] = [
    ['uma linha do meio que não é JSON', `${inicio}lixo\n${linha(3, { type: 'ended', state: 'cancelled' })}`],
    ['seq errado com tipo conhecido', inicio + linha(3, { type: 'ended', state: 'cancelled' })],
    ['seq errado com tipo desconhecido', inicio + linha(3, { type: 'novidade' })],
    ['v 2', inicio + linha(2, { v: 2, type: 'novidade' })],
    ['linha sem type', inicio + linha(2, { type: undefined })],
    ['type vazio', inicio + linha(2, { type: '' })],
    ['linha sem at', `${inicio}${JSON.stringify({ v: 1, seq: 2, type: 'novidade' })}\n`],
  ];
  for (const [nome, texto] of outros) {
    const e = erro(texto);
    assert.ok(e instanceof UnreadableJournal, nome);
    assert.equal(e.isUnknownEvent, false, nome);
  }

  // O evento novo chegando pela metade, com ou sem a quebra, não é erro: é a última linha, e sai em `torn`.
  const novo = linha(2, { type: 'slot_granted', step: 'plan', slot: 'agent' }).slice(0, -1);
  for (const texto of [novo, novo.slice(0, 20), `${novo.slice(0, 20)}\n`]) {
    const { events, torn } = parseJournal(Buffer.from(inicio + texto));
    assert.equal(events.length, 1, texto);
    assert.equal(torn, texto.replace(/\n$/, ''), texto);
  }
});

test('quadro, critério 7: diante de um evento desconhecido, o leitor aberto recomeça no mesmo processo com o motor do disco, e nenhuma linha se perde', async (t) => {
  const world = new World(t).uncached();
  const aberturas = contaAberturas(world);
  const motor = motorAntigo(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  // A `aaaaa2` tem um caminho de projeto de 500.000 letras: o quadro com ela passa do que a saída segura. Ela começa fora de `runs`.
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA, repository: `/${'x'.repeat(500_000)}` });
  const fora = world.path('fora');
  fs.mkdirSync(fora);
  fs.renameSync(dirOf(world, 'aaaaa2'), path.join(fora, 'aaaaa2'));
  const f = follower(world, { program: motor });
  await until(() => quadrosDe(f).length >= 1, 10);
  assert.equal(aberturas(), 1);

  // O leitor para de ler a saída: o quadro grande fica preso no meio. O motor muda e a `aaaaa1` ganha o evento novo.
  f.child.stdout.pause();
  fs.renameSync(path.join(fora, 'aaaaa2'), dirOf(world, 'aaaaa2'));
  await until(() => f.child.stdout.readableLength > 1000, 10);
  atualizaMotor(world);
  fs.appendFileSync(eventosDe(world, 'aaaaa1'), NOVO_4);
  await sleep(2500);
  assert.equal(aberturas(), 1, 'o leitor não recomeça antes de a saída esvaziar');

  f.child.stdout.resume();
  await until(() => aberturas() === 2 && quadrosDe(f).length >= 3, 10);
  const quadros = quadrosDe(f);
  assert.deepEqual(colunas(quadros[0]!), [['aaaaa1', 'code']]);
  assert.deepEqual(colunas(quadros[1]!), [['aaaaa1', 'code'], ['aaaaa2', 'code']]);
  assert.deepEqual(colunas(quadros[2]!), [['aaaaa1', 'code'], ['aaaaa2', 'code']]);
  assert.ok(sameBoard(quadros[1]!, quadros[2]!), 'o quadro igual ao anterior sai de novo, depois de recomeçar');
  assert.equal(f.resto, '');
  assert.equal(f.err, '');
  assert.equal(f.saiu, false);
  assert.deepEqual(world.processes('board-feed.ts'), [f.child.pid]);
  f.child.stdin.end();
  await until(() => f.saiu, 5);
});

test('quadro, critério 7: o leitor recomeça uma vez só por execução, esquece a que sumiu, e a entrada que fecha enquanto ele recomeça o termina em até 2 s', async (t) => {
  const world = new World(t).uncached();
  const aberturas = contaAberturas(world);
  const motor = motorAntigo(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  // Uma linha que não é JSON não faz recomeçar; uma linha pela metade também não.
  await execution(world, 'aaaaa3', { flow: from('plan'), registro: 'lixo\nlixo\n', at: EVENTO_AGORA });
  await execution(world, 'aaaaa4', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  fs.appendFileSync(eventosDe(world, 'aaaaa4'), NOVO_4.slice(0, -1));
  const antes1 = fs.readFileSync(eventosDe(world, 'aaaaa1'));
  world.env.OVENBIRD_FEED_RESTARTED = 'lixo,../aaaaa1,AAAAA1,zzzzz9';
  const f = follower(world, { program: motor });
  await until(() => quadrosDe(f).length >= 1, 10);
  await atColumns(f, [['aaaaa1', 'code'], ['aaaaa2', 'code'], ['aaaaa3', 'you'], ['aaaaa4', 'code']]);
  assert.equal(aberturas(), 1);

  // Um evento desconhecido em `aaaaa1`: o leitor recomeça uma vez, e a `aaaaa1` segue ilegível com o motor antigo.
  fs.appendFileSync(eventosDe(world, 'aaaaa1'), NOVO_4);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'code'], ['aaaaa3', 'you'], ['aaaaa4', 'code']]);
  assert.equal(aberturas(), 2);
  assert.equal(quadrosDe(f).length, 2);
  assert.ok(fs.readFileSync(`/proc/${f.child.pid}/environ`, 'utf8').split('\0').includes('OVENBIRD_FEED_RESTARTED=aaaaa1'));
  await until(() => f.lido.some((linha) => linha.type === 'alive'), 10);
  assert.equal(aberturas(), 2);
  assert.equal(quadrosDe(f).length, 2);
  assert.equal(f.saiu, false);

  // A linha que faltava em `aaaaa4` a torna desconhecida: recomeça de novo, porque ela não foi recomeçada.
  fs.appendFileSync(eventosDe(world, 'aaaaa4'), '\n');
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'code'], ['aaaaa3', 'you'], ['aaaaa4', 'you']]);
  assert.equal(aberturas(), 3);

  // Uma execução que some e volta é esquecida: ao voltar, com o evento desconhecido, recomeça outra vez.
  const pasta1 = dirOf(world, 'aaaaa1');
  const fora1 = world.path('fora-aaaaa1');
  fs.renameSync(pasta1, fora1);
  await until(() => ultimo(f).cards.every(({ run }) => run !== 'aaaaa1'), 10);
  fs.renameSync(fora1, pasta1);
  await until(() => aberturas() === 4, 10);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'code'], ['aaaaa3', 'you'], ['aaaaa4', 'you']]);

  // Voltando a ser lida sem o evento desconhecido, e recebendo-o de novo, a execução já foi recomeçada: não recomeça de novo.
  fs.writeFileSync(eventosDe(world, 'aaaaa1'), antes1);
  await atColumns(f, [['aaaaa1', 'code'], ['aaaaa2', 'code'], ['aaaaa3', 'you'], ['aaaaa4', 'you']]);
  fs.appendFileSync(eventosDe(world, 'aaaaa1'), NOVO_4);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'code'], ['aaaaa3', 'you'], ['aaaaa4', 'you']]);
  assert.equal(aberturas(), 4);

  // Por fim, a `aaaaa2` recebe o evento novo, e o programa novo fica seguro antes de carregar o leitor, para a entrada fechar com o recomeço no meio.
  const segura = world.path('segura');
  fs.writeFileSync(segura, '');
  const quadrosAntes = quadrosDe(f).length;
  fs.appendFileSync(eventosDe(world, 'aaaaa2'), NOVO_4);
  await until(() => aberturas() === 5, 10);
  assert.equal(quadrosDe(f).length, quadrosAntes, 'a entrada fecha antes do primeiro quadro do programa novo');
  const saiu = await world.elapsed(async () => {
    await new Promise<void>((resolve) => f.child.stdin.end(() => resolve()));
    fs.rmSync(segura);
    await until(() => f.saiu, 5);
  });
  assert.ok(saiu <= 2000, `a entrada fechou, e o leitor saiu em ${saiu} ms`);
  assert.equal(f.codigo, 0);
  assert.equal(f.err, '');
});

test('quadro, critério 7: sem execve, sem o Node ou sem o script no disco, o leitor segue com o motor que tem', async (t) => {
  const world = new World(t).uncached();
  const aberturas = contaAberturas(world);
  const motor = motorAntigo(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  await execution(world, 'aaaaa2', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  const node = world.path('node-do-caso');
  fs.copyFileSync(process.execPath, node, fs.constants.COPYFILE_FICLONE);
  const f = follower(world, { program: motor, node });
  await until(() => quadrosDe(f).length >= 1, 10);

  // Sem o Node no caminho que ele sabe: o leitor não recomeça, e mostra a execução em `you`.
  fs.renameSync(node, world.path('node-longe'));
  fs.appendFileSync(eventosDe(world, 'aaaaa1'), NOVO_4);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'code']]);
  assert.equal(aberturas(), 1);
  assert.equal(f.saiu, false);
  const antes2 = quadrosDe(f).length;
  fs.renameSync(world.path('node-longe'), node);
  // A contagem sobe antes de o programa novo carregar o leitor: só o quadro dele diz que o arquivo já foi lido.
  await until(() => aberturas() === 2 && quadrosDe(f).length > antes2, 10);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'code']]);

  // Sem o script: uma pasta no lugar dele, e o leitor segue sem recomeçar, mesmo com outra execução desconhecida.
  fs.renameSync(motor, world.path('script-longe.ts'));
  fs.mkdirSync(motor);
  fs.appendFileSync(eventosDe(world, 'aaaaa2'), NOVO_4);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'you']]);
  assert.equal(aberturas(), 2);
  const antes3 = quadrosDe(f).length;
  fs.rmSync(motor, { recursive: true });
  fs.renameSync(world.path('script-longe.ts'), motor);
  await until(() => aberturas() === 3 && quadrosDe(f).length > antes3, 10);
  await atColumns(f, [['aaaaa1', 'you'], ['aaaaa2', 'you']]);
  f.child.stdin.end();
  await until(() => f.saiu, 5);
  assert.equal(f.codigo, 0);
  assert.equal(f.err, '');

  // Sem `process.execve`, um segundo leitor abre com as duas execuções em `you`, e não recomeça.
  const semExecve = world.path('sem-execve.mjs');
  fs.writeFileSync(semExecve, 'process.execve = undefined;\n');
  world.env.NODE_OPTIONS = `${world.env.NODE_OPTIONS} --import=${semExecve}`;
  const antes = aberturas();
  const g = follower(world, { program: motor });
  await until(() => quadrosDe(g).length >= 1, 10);
  assert.deepEqual(colunas(quadrosDe(g)[0]!), [['aaaaa1', 'you'], ['aaaaa2', 'you']]);
  assert.equal(aberturas(), antes + 1);
  await sleep(1500);
  assert.equal(g.saiu, false);
  g.child.stdin.end();
  await until(() => g.saiu, 5);
});

test('quadro, critério 7: sem --follow, o leitor não recomeça diante de um evento desconhecido', async (t) => {
  const world = new World(t);
  const aberturas = contaAberturas(world);
  const motor = motorAntigo(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  fs.appendFileSync(eventosDe(world, 'aaaaa1'), NOVO_4);
  world.program = motor;
  const { code, out, err } = world.cli();
  assert.equal(code, 0, err);
  assert.equal(out.split('\n').length, 2, 'uma linha só, terminada em quebra');
  assert.deepEqual(colunas(JSON.parse(out) as Board), [['aaaaa1', 'you']]);
  assert.equal(aberturas(), 1);
});

test('quadro, critério 7: aberto diante de um evento desconhecido, o leitor recomeça antes do primeiro quadro', async (t) => {
  const world = new World(t);
  const aberturas = contaAberturas(world);
  const motor = motorAntigo(world);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')], at: EVENTO_AGORA });
  fs.appendFileSync(eventosDe(world, 'aaaaa1'), NOVO_4);
  const f = follower(world, { program: motor });
  await until(() => quadrosDe(f).length >= 1, 10);
  assert.equal(aberturas(), 2);
  assert.deepEqual(colunas(quadrosDe(f)[0]!), [['aaaaa1', 'you']]);
  assert.equal(quadrosDe(f).length, 1);
  f.child.stdin.end();
  await until(() => f.saiu, 5);
});

// Critérios 47 e 48: as vagas no quadro, lidas do disco pelo leitor. Uma entrada é o arquivo vazio na pasta do tipo; com dono, um
// `flock` vivo a prende até o caso acabar.

/** Cria uma entrada na pasta das vagas do tipo; com `dono`, a trava fica presa por um processo. Devolve o caminho do arquivo. */
async function entrada(world: World, tipo: 'agent' | 'proof', nome: string, dono: boolean): Promise<string> {
  const dir = world.path('.local', 'state', 'ovenbird', 'slots', tipo);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, nome);
  fs.writeFileSync(file, '');
  if (dono) await hold(world, file);
  return file;
}

/** A pasta das vagas, para pôr um arquivo no lugar de um tipo. */
const pastaDeVagas = (world: World): string => world.path('.local', 'state', 'ovenbird', 'slots');
/** O erro de um `machine.json` com `slots.agent` igual a 0, como o leitor o escreve. */
const problemaAgente = (world: World): string => `${world.path('.config', 'ovenbird', 'machine.json')}: slots.agent precisa ser um inteiro de 1 a 10, e é 0`;

test('quadro, critério 47: as vagas ocupadas contam as entradas com dono, até o total, e o leitor não mexe no disco', async (t) => {
  const world = new World(t);
  machineWith(world, 2);
  await entrada(world, 'agent', '000000001-aaaaa1', false);
  await entrada(world, 'agent', '000000002-aaaaa2', true);
  await entrada(world, 'agent', '000000003-aaaaa3', true);
  await entrada(world, 'agent', '000000004-aaaaa4', true);
  await entrada(world, 'proof', '000000001-aaaaa5', true);
  const antes = snapshot(world);
  const quadro = feed(world);
  assert.equal(JSON.stringify(quadro.slots), '{"agent":{"busy":2,"total":2},"proof":{"busy":1,"total":2}}');
  assert.deepEqual(snapshot(world), antes, 'a entrada sem dono fica no disco, e nada é escrito');
  assert.equal(fs.readdirSync(path.join(pastaDeVagas(world), 'agent')).length, 4);
});

test('quadro, critério 47: uma entrada sem dono não conta, mesmo com vaga livre sobrando', async (t) => {
  const world = new World(t);
  await entrada(world, 'agent', '000000001-aaaaa1', false);
  await entrada(world, 'agent', '000000002-aaaaa2', true);
  await entrada(world, 'agent', '000000003-aaaaa3', true);
  // Uma entrada que some entre a lista e a leitura é igual a um link para o que não existe: não tem dono, e não é erro.
  fs.symlinkSync(world.path('nada'), path.join(pastaDeVagas(world), 'agent', '000000004-aaaaa4'));
  assert.deepEqual(feed(world).slots, { agent: { busy: 2, total: 3 }, proof: { busy: 0, total: 2 } });
});

test('quadro, critério 47: sem a pasta das vagas e sem machine.json, o quadro tem 0 de 3 e 0 de 2, e .local não é criada', (t) => {
  const world = new World(t);
  assert.deepEqual(feed(world).slots, { agent: { busy: 0, total: 3 }, proof: { busy: 0, total: 2 } });
  assert.equal(fs.existsSync(world.path('.local')), false);
});

test('quadro, critério 47: uma entrada com dono que não é de execução conta como vaga, e não vira cartão', async (t) => {
  const world = new World(t);
  await entrada(world, 'agent', '000000001-ticket1', true);
  const quadro = feed(world);
  assert.deepEqual(quadro.cards, []);
  assert.deepEqual(quadro.slots, { agent: { busy: 1, total: 3 }, proof: { busy: 0, total: 2 } });
});

test('quadro, critério 47: com slots/agent como arquivo, o leitor sai com 0, sem slots, e o cartão aparece', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  fs.mkdirSync(pastaDeVagas(world), { recursive: true });
  fs.writeFileSync(path.join(pastaDeVagas(world), 'agent'), '');
  const quadro = feed(world);
  assert.equal('slots' in quadro, false);
  assert.deepEqual(byRun(quadro).map(({ run, column }) => [run, column]), [['aaaaa1', 'code']]);
});

test('quadro, critério 47: com slots/proof como arquivo e uma entrada de agent com dono, não há slots, e o cartão aparece', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  await entrada(world, 'agent', '000000001-aaaaa9', true);
  fs.writeFileSync(path.join(pastaDeVagas(world), 'proof'), '');
  const quadro = feed(world);
  assert.equal('slots' in quadro, false);
  assert.deepEqual(byRun(quadro).map(({ run }) => run), ['aaaaa1']);
});

test('quadro, critério 47: uma entrada que é um link para ela mesma (ELOOP) tira o campo slots, e o cartão aparece', async (t) => {
  const world = new World(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  const dir = path.join(pastaDeVagas(world), 'agent');
  fs.mkdirSync(dir, { recursive: true });
  const link = path.join(dir, '000000001-aaaaa9');
  fs.symlinkSync(link, link);
  const quadro = feed(world);
  assert.equal('slots' in quadro, false);
  assert.deepEqual(byRun(quadro).map(({ run }) => run), ['aaaaa1']);
});

test('quadro, critério 48: com machine.json inválido, slots é o problema, e o cartão segue em code', async (t) => {
  const world = new World(t);
  machineWith(world, 0);
  await execution(world, 'aaaaa1', { flow: from('plan'), events: [BASE, started('plan')] });
  const quadro = feed(world);
  assert.deepEqual(quadro.slots, { problem: problemaAgente(world) });
  assert.deepEqual(byRun(quadro).map(({ run, column }) => [run, column]), [['aaaaa1', 'code']]);
});

test('quadro, critério 48: com machine.json inválido e slots/agent como arquivo, vale o problema', (t) => {
  const world = new World(t);
  machineWith(world, 0);
  fs.mkdirSync(pastaDeVagas(world), { recursive: true });
  fs.writeFileSync(path.join(pastaDeVagas(world), 'agent'), '');
  assert.deepEqual(feed(world).slots, { problem: problemaAgente(world) });
});

test('quadro, critério 47 e quadro, critério 48: o leitor aberto mostra cada mudança das vagas em até 2 s', async (t) => {
  const world = new World(t).uncached();
  machineWith(world, 3);
  const primeira = await entrada(world, 'agent', '000000001-aaaaa1', true);
  await entrada(world, 'agent', '000000002-aaaaa2', true);
  const f = follower(world);
  const vagas = (): string => JSON.stringify(quadrosDe(f).at(-1)?.slots);
  await until(() => vagas() === JSON.stringify({ agent: { busy: 2, total: 3 }, proof: { busy: 0, total: 2 } }), 10);
  // Cada mudança tem o seu prazo, da ação até o quadro com o novo número.
  const mede = (acao: () => void, esperado: unknown): Promise<number> =>
    world.elapsed(async () => {
      acao();
      await until(() => vagas() === JSON.stringify(esperado), 10);
    });
  const tempos = [
    await mede(() => prendedores(world, primeira).forEach((pid) => kill(pid)), { agent: { busy: 1, total: 3 }, proof: { busy: 0, total: 2 } }),
    await mede(() => machineWith(world, 1), { agent: { busy: 1, total: 1 }, proof: { busy: 0, total: 2 } }),
    await mede(() => machineWith(world, 0), { problem: problemaAgente(world) }),
  ];
  for (const tempo of tempos) assert.ok(tempo <= 2000, `uma mudança levou ${tempo} ms`);
  f.child.stdin.end();
  await until(() => f.saiu, 5);
});

// Quadro, critérios 49 e 50: o fuso põe `AT` ao meio-dia, e a meia-noite é a hora cheia de `AT` menos 12 horas (sem ler o relógio).
/** O início do passo de `plan`, com a sessão que o motor grava. */
const INICIO = { type: 'step_started', step: 'plan', visit: 1, interrupted: false, session: 's' };
const TZ_49 = `XXX${new Date(AT).getUTCHours() - 12}`;
const HOJE_49 = ago(60);
const ONTEM_49 = ago(20 * 60);
const MEIA_NOITE_49 = new Date(Math.floor(new Date(AT).valueOf() / 3_600_000) * 3_600_000 - 12 * 3_600_000).toISOString();

/** Um mundo no fuso dos casos de hoje. */
function mundoAoMeioDia(t: TestContext): World {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  world.env.TZ = TZ_49;
  return world;
}

/** Um passo de `plan` que gastou `usd` na hora `at`, como o motor grava o gasto de um agente. */
const gastou = (at: string, usd: number | string, usage: object = {}): object => ({ at, type: 'step_finished', step: 'plan', verdict: 'planned', data: {}, usage: { usd, seconds: 60, models: ['m'], cycles: 1, ...usage } });
/** O fim de uma execução, entregue ou cancelada, na hora `at`. */
const fim = (at: string, state = 'delivered'): object => ({ at, type: 'ended', state });

test('quadro, critério 49: a soma de hoje pega quatro execuções, uma cancelada, e deixa de fora o gasto de ontem', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 1.25), fim(HOJE_49)] });
  await execution(world, 'aaaaa2', { flow: from('plan'), live: false, at: HOJE_49, created: { prepared: { seconds: 60, usd: 0.25 } }, events: [BASE, INICIO, gastou(HOJE_49, 0.5), fim(HOJE_49, 'cancelled')] });
  await execution(world, 'aaaaa3', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO, gastou(ONTEM_49, 4), fim(ONTEM_49)] });
  await execution(world, 'aaaaa4', { flow: from('plan'), live: false, at: ONTEM_49, created: { prepared: { seconds: 60, usd: 0.25 } }, events: [BASE, INICIO, gastou(HOJE_49, 2), fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 4 });
});

test('quadro, critério 49: uma entrega aceita com mais de 7 dias fica fora do quadro, e o gasto de hoje dela conta', async (t) => {
  const world = mundoAoMeioDia(t);
  const velha = ago(8 * DIA);
  await execution(world, 'aaaaa1', { flow: from('deliver'), live: false, at: velha, created: { at: HOJE_49, prepared: { seconds: 60, usd: 2 } }, events: entregue({ type: 'reviewed', result: 'accepted', text: '', compared: { files: ['a.txt'] } }) });
  const quadro = feed(world);
  assert.deepEqual(quadro.cards, []);
  assert.equal(quadro.projects[0]!.old, 1, 'a entrega está em old');
  assert.deepEqual(quadro.today, { usd: 2 });
});

test('quadro, critério 49: o preparo do ticket conta no dia do run_created, e duas execuções com o mesmo preparo somam as duas', async (t) => {
  const world = mundoAoMeioDia(t);
  const preparo = { seconds: 60, usd: 0.5 };
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, created: { prepared: preparo }, events: [BASE, fim(HOJE_49)] });
  await execution(world, 'aaaaa2', { flow: from('plan'), live: false, at: HOJE_49, created: { prepared: preparo }, events: [BASE, fim(HOJE_49)] });
  await execution(world, 'aaaaa3', { flow: from('plan'), live: false, at: ONTEM_49, created: { prepared: { seconds: 60, usd: 3 } }, events: [BASE, fim(ONTEM_49)] });
  assert.deepEqual(feed(world).today, { usd: 1 });
});

test('quadro, critério 49: o gasto na meia-noite exata conta; um milissegundo antes, uma hora futura e uma hora que não é data não contam', async (t) => {
  const world = mundoAoMeioDia(t);
  const umMsAntes = new Date(new Date(MEIA_NOITE_49).valueOf() - 1).toISOString();
  const futuro = ago(-60);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: MEIA_NOITE_49, events: [BASE, INICIO, gastou(MEIA_NOITE_49, 1), fim(MEIA_NOITE_49)] });
  await execution(world, 'aaaaa2', { flow: from('plan'), live: false, events: [BASE, INICIO, gastou(umMsAntes, 4), fim(HOJE_49)] });
  await execution(world, 'aaaaa3', { flow: from('plan'), live: false, events: [BASE, INICIO, gastou(futuro, 8), fim(HOJE_49)] });
  await execution(world, 'aaaaa4', { flow: from('plan'), live: false, events: [BASE, INICIO, gastou('x', 16), fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 1 });
});

test('quadro, critério 49: uma execução de dois dias conta só o gasto de hoje', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', {
    flow: from('plan'),
    live: false,
    at: ONTEM_49,
    events: [
      BASE,
      INICIO,
      gastou(ONTEM_49, 3),
      { at: HOJE_49, type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's2' },
      { at: HOJE_49, type: 'step_finished', step: 'implement', verdict: 'done', data: {}, usage: { usd: 0.5, seconds: 60, models: ['m'], cycles: 1 } },
      fim(HOJE_49),
    ],
  });
  assert.deepEqual(feed(world).today, { usd: 0.5 });
});

test('quadro, critério 49: sem execução, o gasto de hoje é zero', (t) => {
  assert.deepEqual(feed(mundoAoMeioDia(t)).today, { usd: 0 });
});

test('quadro, critério 49: o session_usd, que é um total da conversa, não entra na soma', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 1, { session_usd: 50 }), fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 1 });
});

test('quadro, critério 49: a soma sai com quatro casas', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 0.00004), fim(HOJE_49)] });
  await execution(world, 'aaaaa2', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 0.00004), fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 0.0001 });
});

test('quadro, critério 49: a meia-noite é a do relógio local em dias de 23 e de 25 horas', async (t) => {
  // Em Nova York, 8 de março tem 23 horas e 1 de novembro tem 25: a meia-noite é 05:00 UTC e 04:00 UTC.
  const dias: [string, string][] = [
    ['2026-03-08T16:00:00.000Z', '2026-03-08T05:00:00.000Z'],
    ['2026-11-01T17:00:00.000Z', '2026-11-01T04:00:00.000Z'],
  ];
  for (const [agora, meia] of dias) {
    const world = new World(t);
    // Um módulo que põe a hora fixa no lugar do relógio do leitor: só a criação da data sem argumento muda.
    const relogio = world.path('relogio.mjs');
    fs.writeFileSync(relogio, `const Real = Date;\nglobalThis.Date = class extends Real {\n  constructor(...args) {\n    super(...(args.length === 0 ? [${JSON.stringify(agora)}] : args));\n  }\n};\n`);
    world.env.TZ = 'America/New_York';
    world.env.NODE_OPTIONS = `--import=${pathToFileURL(relogio).href}`;
    const umMsAntes = new Date(new Date(meia).valueOf() - 1).toISOString();
    await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: meia, events: [BASE, INICIO, gastou(meia, 1), fim(meia)] });
    await execution(world, 'aaaaa2', { flow: from('plan'), live: false, at: umMsAntes, events: [BASE, INICIO, gastou(umMsAntes, 4), fim(umMsAntes)] });
    assert.deepEqual(feed(world).today, { usd: 1 }, `o dia de ${meia}`);
  }
});

test('quadro, critério 50: um gasto incompleto de hoje dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 1, { incomplete: true }), fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 1, at_least: true });
});

test('quadro, critério 50: o mesmo gasto incompleto de ontem não dá at_least, e não entra na soma', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO, gastou(ONTEM_49, 1, { incomplete: true }), fim(ONTEM_49)] });
  assert.deepEqual(feed(world).today, { usd: 0 });
});

test('quadro, critério 50: uma execução viva, com o passo aberto e sem gasto, dá zero e não dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), at: HOJE_49, events: [BASE, INICIO] });
  assert.deepEqual(feed(world).today, { usd: 0 });
});

test('quadro, critério 50: um arquivo de eventos ilegível escrito agora dá at_least, e com a data de 20 horas atrás não', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), registro: 'lixo\nlixo\n' });
  assert.deepEqual(feed(world).today, { usd: 0, at_least: true });
  fs.utimesSync(eventosDe(world, 'aaaaa1'), ha(20 * 60), ha(20 * 60));
  assert.deepEqual(feed(world).today, { usd: 0 });
});

test('quadro, critério 50: uma queda sem condutor escrita agora dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO] });
  assert.deepEqual(feed(world).today, { usd: 0, at_least: true });
});

test('quadro, critério 50: uma queda sem condutor com a última escrita de 20 horas atrás não dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO] });
  fs.utimesSync(eventosDe(world, 'aaaaa1'), ha(20 * 60), ha(20 * 60));
  assert.deepEqual(feed(world).today, { usd: 0 });
});

test('quadro, critério 50: uma queda já retomada, com o died_at de hoje num `resumed`, dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  const retomada = { at: HOJE_49, type: 'resumed', step: 'plan', reason: 'interrupted', died_at: HOJE_49 };
  await execution(world, 'aaaaa1', { flow: from('plan'), at: ONTEM_49, events: [BASE, INICIO, retomada, { at: HOJE_49, type: 'step_started', step: 'plan', visit: 2, interrupted: true, session: 's' }] });
  assert.deepEqual(feed(world).today, { usd: 0, at_least: true });
});

test('quadro, critério 50: uma queda já retomada, com o died_at de ontem num `resumed`, não dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  const retomada = { at: ONTEM_49, type: 'resumed', step: 'plan', reason: 'interrupted', died_at: ONTEM_49 };
  await execution(world, 'aaaaa1', { flow: from('plan'), at: ONTEM_49, events: [BASE, INICIO, retomada, { at: ONTEM_49, type: 'step_started', step: 'plan', visit: 2, interrupted: true, session: 's' }] });
  assert.deepEqual(feed(world).today, { usd: 0 });
});

test('quadro, critério 50: uma queda cancelada, com o died_at de hoje num `ended`, dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO, { at: HOJE_49, type: 'ended', state: 'cancelled', died_at: HOJE_49 }] });
  assert.deepEqual(feed(world).today, { usd: 0, at_least: true });
});

test('quadro, critério 50: uma queda cancelada, com o died_at de ontem num `ended`, não dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO, { at: ONTEM_49, type: 'ended', state: 'cancelled', died_at: ONTEM_49 }] });
  assert.deepEqual(feed(world).today, { usd: 0 });
});

test('quadro, critério 50: um gasto zero, incompleto e de hoje, dá at_least com zero', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 0, { incomplete: true }), fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 0, at_least: true });
});

test('quadro, critério 50: um usd que é texto, ao lado de um gasto bom de hoje, dá só o bom na soma e at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  const implementou = { at: HOJE_49, type: 'step_finished', step: 'implement', verdict: 'done', data: {}, usage: { usd: 1, seconds: 60, models: ['m'], cycles: 1 } };
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 'x'), { at: HOJE_49, type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's2' }, implementou, fim(HOJE_49)] });
  assert.deepEqual(feed(world).today, { usd: 1, at_least: true });
});

test('quadro, critério 50: o mesmo usd que é texto, com os eventos e o arquivo de ontem, não dá at_least', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, events: [BASE, INICIO, gastou(ONTEM_49, 'x'), fim(ONTEM_49)] });
  fs.utimesSync(eventosDe(world, 'aaaaa1'), ha(20 * 60), ha(20 * 60));
  assert.deepEqual(feed(world).today, { usd: 0 });
});

// Os gastos que não são número, em `prepared` ou em `usage`, com a soma que sobra deles. Um `usd` ausente sai do JSON.
const NAO_NUMERO_49: [string, object, object, number][] = [
  ['preparo em texto', { prepared: { seconds: 60, usd: 'x' } }, {}, 1],
  ['preparo nulo', { prepared: { seconds: 60, usd: null } }, {}, 1],
  ['preparo sem usd', { prepared: { seconds: 60 } }, {}, 1],
  ['gasto nulo', {}, { usd: null }, 0],
  ['gasto sem usd', {}, { usd: undefined }, 0],
  ['gasto em texto', {}, { usd: 'x' }, 0],
];

test('quadro, critério 50: um preparo ou um gasto que não é número, numa execução escrita hoje, não entra na soma e dá at_least', async (t) => {
  for (const [nome, created, gasto, soma] of NAO_NUMERO_49) {
    const world = mundoAoMeioDia(t);
    await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, created, events: [BASE, INICIO, gastou(HOJE_49, 1, gasto), fim(HOJE_49)] });
    assert.deepEqual(feed(world).today, { usd: soma, at_least: true }, nome);
  }
});

test('quadro, critério 50: um preparo ou um gasto que não é número conta pela última escrita da execução, e não pela hora do evento', async (t) => {
  for (const [nome, created, gasto] of NAO_NUMERO_49) {
    const world = mundoAoMeioDia(t);
    await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: ONTEM_49, created, events: [BASE, INICIO, gastou(ONTEM_49, 1, gasto), fim(ONTEM_49)] });
    assert.deepEqual(feed(world).today, { usd: 0, at_least: true }, nome);
    fs.utimesSync(eventosDe(world, 'aaaaa1'), ha(20 * 60), ha(20 * 60));
    assert.deepEqual(feed(world).today, { usd: 0 }, nome);
  }
});

test('quadro, critério 50: uma execução que caiu com `logs` gravado como arquivo não derruba o quadro, e a vizinha entregue conta', async (t) => {
  const world = mundoAoMeioDia(t);
  await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO] });
  fs.writeFileSync(path.join(dirOf(world, 'aaaaa1'), 'logs'), 'x');
  await execution(world, 'aaaaa2', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 2), fim(HOJE_49)] });
  const quadro = feed(world);
  assert.equal(quadro.today?.at_least, true);
  assert.equal(quadro.today?.usd, 2);
});

test('quadro, critério 50: um gasto infinito ou negativo não entra na soma e dá at_least', async (t) => {
  for (const usd of ['1e999', '-3']) {
    const world = mundoAoMeioDia(t);
    await execution(world, 'aaaaa1', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 1234.5), fim(HOJE_49)] });
    await execution(world, 'aaaaa2', { flow: from('plan'), live: false, at: HOJE_49, events: [BASE, INICIO, gastou(HOJE_49, 2), fim(HOJE_49)] });
    // Escrito à mão no arquivo: `JSON.stringify` faria do infinito um nulo.
    const eventos = fs.readFileSync(eventosDe(world, 'aaaaa1'), 'utf8');
    assert.ok(eventos.includes('"usd":1234.5'));
    fs.writeFileSync(eventosDe(world, 'aaaaa1'), eventos.replace('"usd":1234.5', `"usd":${usd}`));
    assert.deepEqual(feed(world).today, { usd: 2, at_least: true }, usd);
  }
});
