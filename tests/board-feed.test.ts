import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Board } from '../src/board.ts';
import type { Flow } from '../src/flow.ts';
import { Journal } from '../src/journal.ts';
import { evidenceName } from '../src/prover.ts';
import { needsBaseline } from '../src/proving.ts';
import { readProject, runDir, type RunDir, viewRun } from '../src/store.ts';
import { readTicket } from '../src/ticket.ts';
import { commit } from './tickets.ts';
import { until, World } from './world.ts';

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
};

const from = (start: string): Flow => ({ ...EXEMPLO, start });
const BASE = { type: 'baseline', checks: [], evidence: 'x' };
const started = (step: string): object => ({ type: 'step_started', step, visit: 1, interrupted: false });
const finished = (step: string, verdict: string): object => ({ type: 'step_finished', step, verdict });
const OK = { check: 'npm test', junit: false, exit: 0, passed: 1, known: [], last: 'ok' };
const FAIL = { check: 'npm test', junit: false, exit: 1, passed: 0, known: [], last: 'quebrou' };

const dirOf = (world: World, id: string): string => world.path('.local', 'state', 'ovenbird', 'runs', id);

/** Grava uma execução à mão, como o Ovenbird a grava, e prende a trava dela enquanto o teste dura. */
async function execution(world: World, id: string, { flow = EXEMPLO, events = [], created = {}, name = 'loja', live = true, registro, at = AT }: Fixture = {}): Promise<void> {
  const dir = dirOf(world, id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ticket.md'), `# T ${id}\n`);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name, repository: world.path('repo'), flow: 'flow.json' }));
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
  assert.deepEqual(Object.keys(quadro), ['v', 'type', 'at', 'cards', 'projects']);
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
