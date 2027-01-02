import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { listProblems, type Outside, type Wave, type WaveIssue, waveLines } from '../src/wave/wave.ts';
import { caseText, commit } from './tickets.ts';
import { CLI, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const FLUXO_PATH = path.join(ROOT, 'examples', 'entrega', 'flow', 'flow.json');
const FLUXO = JSON.parse(fs.readFileSync(FLUXO_PATH, 'utf8')) as { steps: Record<string, Record<string, unknown>> };

const APPROVED = '**Approved**: 2026-12-30 - user: "pode"';
const SPEC = ['# Loja', '', APPROVED, '', '## Criteria', '', '1. um', '2. dois', ''].join('\n');
const SPEC_SEM_APROVACAO = SPEC.replace(APPROVED, 'Aprovada por alguém');
const PRONTA = 'válido; a máquina e o login só são conferidos ao começar';

/** Um caso que passa na conferência do fluxo da onda, com o que ele usa. */
const caso = (uses = 'none') => caseText('um', { criterion: '1', level: 'command', action: 'rodar x', expected: '`1`', uses });

type Parts = { after?: string; uses?: string; cases?: string };

/** O texto de um ticket que passa na conferência do fluxo da onda. O título é `T`, como o da execução da #45. */
function textOf({ after, uses = 'none', cases }: Parts = {}): string {
  const body = cases ?? caso(uses);
  return [
    '# T', '', '**Kind**: feature', '', '## Problem', '', 'x', '', '## Criteria', '', '1. The system SHALL x', '',
    '## Cases', '', body.replace(/\n$/, ''), '',
    '## Delivery', '', '- title: x', '- changes: x', '- check: x', '',
    '## Scope', '', '- files: a.txt', '- risk: none', ...(after === undefined ? [] : [`- after: ${after}`]), '',
  ].join('\n');
}

const issue = (id: string, criteria: number[], extra: Partial<WaveIssue> = {}): WaveIssue => ({ issue: id, criteria, ticket: `${id.slice(1)}.md`, ...extra });
const wave = (issues: WaveIssue[]): Wave => ({ version: 1, name: 'n', project: 'loja', spec: 'docs/spec.md', issues });

/** A onda de dois tickets, em que a #46 espera a #45, que está fora da lista. */
const ONDA_COM_45 = { version: 1, name: 'n', project: 'cfg/project.json', spec: 'docs/spec.md', issues: [issue('#46', [1], { after: ['#45'] }), issue('#47', [2], { after: ['#46'] })] };
const ondaCom = (issues: WaveIssue[], extra: Record<string, unknown> = {}) => ({ ...ONDA_COM_45, issues, ...extra });

function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

/** As linhas de um texto, sem a última vazia. */
const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** Os caminhos de uma pasta, para ver se algo foi criado ou apagado. */
const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true }).map(String).sort();

/** Roda o git no repositório do mundo, com identidade própria. */
function git(mundo: World, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: mundo.path('repo'), env: mundo.env, encoding: 'utf8' }).trim();
}

/** O projeto da pasta `cfg`, com o que o teste muda. Um campo `undefined` some. */
function writeProject(mundo: World, extra: Record<string, unknown>): void {
  write(mundo.path('cfg/project.json'), { version: 1, name: 'loja', repository: mundo.path('repo'), flow: 'flow.json', wave: { flow: 'onda/flow.json' }, ...extra });
}

/**
 * Um mundo com o repositório (a spec e `a.txt` no commit, na branch `main`), o projeto `loja` com o fluxo da onda, a onda
 * e os tickets na pasta pessoal. Os tickets passam na conferência, e a #46 não tem `after` no ticket.
 */
function mundo(t: TestContext, { onda = ONDA_COM_45, tickets = { '46.md': textOf(), '47.md': textOf({ after: '#46' }) }, spec = SPEC }: { onda?: unknown; tickets?: Record<string, string>; spec?: string } = {}): World {
  const world = new World(t);
  commit(world, { 'docs/spec.md': spec, 'a.txt': 'a\n' });
  git(world, 'branch', '-M', 'main');
  writeProject(world, {});
  write(world.path('cfg/onda/flow.json'), FLUXO);
  write(world.path('onda.json'), onda);
  for (const [name, text] of Object.entries(tickets)) write(world.path(name), text);
  return world;
}

type Entrega = {
  /** `ff` junta com `merge --ff-only`; `squash` junta por um commit com a linha `Ovenbird-Run`; `nao` não junta. */
  juntada?: 'ff' | 'squash' | 'nao';
  /** A branch que recebe a entrega: a de partida do projeto. */
  onde?: string;
  /** O fluxo da execução, se ele não for o da onda. */
  flow?: object;
  /** Um texto que vai no lugar dos eventos, para a execução não poder ser lida. */
  raw?: string;
};

/**
 * A execução `aaaaaa`, da #45, escrita à mão: entregue em `fix/aaaaaa`, com um commit que muda `a.txt`, e juntada como
 * `juntada` manda. Devolve o commit de partida.
 */
function entregar(world: World, { juntada = 'ff', onde = 'main', flow = FLUXO, raw }: Entrega = {}): string {
  git(world, 'checkout', '-q', onde);
  const base = git(world, 'rev-parse', 'HEAD');
  git(world, 'checkout', '-q', '-b', 'fix/aaaaaa');
  fs.writeFileSync(world.path('repo/a.txt'), 'b\n');
  git(world, 'commit', '-q', '-a', '-m', 'dois');
  const tip = git(world, 'rev-parse', 'HEAD');
  git(world, 'checkout', '-q', onde);
  if (juntada === 'ff') git(world, 'merge', '-q', '--ff-only', 'fix/aaaaaa');
  if (juntada === 'squash') {
    fs.writeFileSync(world.path('repo/a.txt'), 'c\n');
    git(world, 'commit', '-q', '-a', '-m', 'squash da #45\n\nOvenbird-Run: aaaaaa');
  }

  const run = world.runPath('aaaaaa');
  const text = textOf();
  write(path.join(run, 'ticket.md'), text);
  write(path.join(run, 'lock'), '');
  fs.mkdirSync(path.join(run, 'logs'), { recursive: true });
  write(path.join(run, 'project.json'), { version: 1, name: 'loja', repository: world.path('repo'), flow: '/x/flow.json' });
  write(path.join(run, 'flow', 'flow.json'), flow);
  if (raw !== undefined) {
    write(path.join(run, 'events.jsonl'), raw);
    return base;
  }
  const from = `refs/heads/${onde}`;
  const sha256 = createHash('sha256').update(text).digest('hex');
  const eventos = [
    { type: 'run_created', project: 'loja', flow: 'onda', base, from, ticket: { version: 1, sha256, found: {}, source: '/x/45.md' } },
    { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved'] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
    { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: 'fix/aaaaaa', commit: tip, base, from, attention: [] } } },
    { type: 'ended', state: 'delivered', changes: 'saved' },
  ].map((evento, i) => JSON.stringify({ v: 1, seq: i + 1, at: new Date(Date.UTC(2026, 11, 1, 12) + i * 1000).toISOString(), ...evento }));
  write(path.join(run, 'events.jsonl'), `${eventos.join('\n')}\n`);
  return base;
}

/** `ovenbird wave check`, a partir de uma pasta, com as linhas de saída e de erro. */
function check(world: World, cwd = world.home, file = 'onda.json'): { code: number | null; out: string[]; err: string[] } {
  const result = spawnSync(process.execPath, [CLI, 'wave', 'check', file], { cwd, env: world.env, encoding: 'utf8' });
  return { code: result.status, out: lines(result.stdout), err: lines(result.stderr) };
}

/** As linhas com a pasta temporária trocada por `D`, como os testes de `wave-tickets` mostram. */
const comD = (world: World, linhas: string[]): string[] => linhas.map((linha) => linha.split(world.home).join('D'));

// Critério 1: o que já está na partida conta como pronto, e o que não está continua sendo erro.

test('issue 115, parte 5, critério 1: uma issue de fora já entregue e juntada na main é aceita, e sai com (já na main)', (t) => {
  const world = mundo(t);
  entregar(world);
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out[1], '1. #46, depois de #45 (já na main): critério 1');
  assert.deepEqual(result.err, []);
});

test('issue 115, parte 5, critério 1: um nome que não existe no ticket da #46 continua sendo erro, e não aviso', (t) => {
  const world = mundo(t, { tickets: { '46.md': textOf({ uses: 'novoNome' }), '47.md': textOf({ after: '#46' }) } });
  entregar(world);
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err.length, 1, result.err.join('\n'));
  assert.ok(result.err[0]!.startsWith('#46: ticket: caso um: novoNome não existe no commit '), result.err[0]);
});

test('issue 115, parte 5, critério 1: a #47 com #45 já juntada e #46 pendente avisa só sobre a #46', (t) => {
  const world = mundo(t, {
    onda: ondaCom([issue('#46', [1], { after: ['#45'] }), issue('#47', [2], { after: ['#45', '#46'] })]),
    tickets: { '46.md': textOf(), '47.md': textOf({ after: '#45, #46', uses: 'novoNome' }) },
  });
  entregar(world);
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out[2], '2. #47, depois de #45 (já na main) e #46: critério 2');
  assert.deepEqual(result.err, ['#47: novoNome ainda não existe na main; será conferido quando #46 ficar pronta']);
});

test('issue 115, parte 5, critério 1: o ticket da #46 pode dizer after: #45, que a onda já garante', (t) => {
  const world = mundo(t, { tickets: { '46.md': textOf({ after: '#45' }), '47.md': textOf({ after: '#46' }) } });
  entregar(world);
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out[1], '1. #46, depois de #45 (já na main): critério 1');
});

test('issue 115, parte 5, critério 1: uma entrega juntada por squash, com a linha Ovenbird-Run, conta como juntada', (t) => {
  const world = mundo(t);
  entregar(world, { juntada: 'squash' });
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out[1], '1. #46, depois de #45 (já na main): critério 1');
});

test('issue 115, parte 5, critério 1: com a base trunk, a linha diz (já na trunk), e não main', (t) => {
  const world = mundo(t);
  git(world, 'branch', 'trunk', 'main');
  writeProject(world, { base: 'trunk' });
  entregar(world, { onde: 'trunk' });
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out[1], '1. #46, depois de #45 (já na trunk): critério 1');
});

test('issue 115, parte 5, critério 1: uma issue da lista já entregue continua na lista, sem (já na main), e ainda é esperada', (t) => {
  const world = mundo(t, {
    onda: ondaCom([issue('#45', [1]), issue('#47', [2], { after: ['#45'] })]),
    tickets: { '45.md': textOf(), '47.md': textOf({ uses: 'novoNome' }) },
  });
  entregar(world);
  const result = check(world);
  assert.equal(result.code, 0);
  assert.equal(result.out[2], '2. #47, depois de #45: critério 2');
  assert.equal(result.err.length, 1);
  assert.match(result.err[0]!, /novoNome ainda não existe na main; será conferido quando #45 ficar pronta/);
});

test('issue 115, parte 5, critério 1: o nome do arquivo do ticket não diz de que issue ele é', (t) => {
  const world = mundo(t, {
    onda: ondaCom([issue('#46', [1], { after: ['#45'], ticket: '45.md' })]),
    tickets: { '45.md': textOf({ after: '#45' }) },
  });
  entregar(world);
  const result = check(world);
  assert.deepEqual([result.code, result.out[1], result.err], [0, '1. #46, depois de #45 (já na main): critério 1', []]);
});

test('issue 115, parte 5, critério 1: a lista sabe da issue já juntada sem ler o git, e a ordem a conta como pronta', () => {
  const joined: Outside = { start: 'main', items: [{ on: '#45', text: 'já está na main', joined: true, known: true }] };
  assert.deepEqual(listProblems([issue('#47', [1], { after: ['#45'] })], joined), []);
  // A #45 que não está nem na lista nem juntada continua sendo uma linha, e ela não ganha o "já na main".
  assert.deepEqual(listProblems([issue('#47', [1], { after: ['#45'] })]), ['#47: #45 não está nesta onda']);
  const order = waveLines(wave([issue('#47', [2], { after: ['#45'] }), issue('#46', [1])]), joined);
  assert.deepEqual(order, [
    'onda n: 2 issues, da spec docs/spec.md',
    '1. #47, depois de #45 (já na main): critério 2',
    '2. #46: critério 1',
    PRONTA,
  ]);
});

// Critério 2: o que não está nem na lista nem na partida sai com o que se viu, e sem ser um aviso.

test('issue 115, parte 5, critério 2: sem nenhuma execução, a linha diz que a #45 não está nem na main', (t) => {
  const world = mundo(t);
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
});

test('issue 115, parte 5, critério 2: cada issue de fora é conferida, em cada after da lista', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1], { after: ['#45', '#44', '#43'] }), issue('#47', [2], { after: ['#46', '#42'] })]) });
  entregar(world);
  const nada = (quem: string, qual: string): string => `${quem}: ${qual} não está nesta onda nem na main: nenhuma execução foi iniciada`;
  assert.deepEqual(check(world), { code: 1, out: [], err: [nada('#46', '#44'), nada('#46', '#43'), nada('#47', '#42')] });
});

test('issue 115, parte 5, critério 2: com a #45 por juntar, o nome que falta no ticket espera, e só sai a linha dela', (t) => {
  const world = mundo(t, { tickets: { '46.md': textOf({ uses: 'novoNome' }), '47.md': textOf({ after: '#46' }) } });
  entregar(world, { juntada: 'nao' });
  const result = check(world);
  assert.deepEqual([result.code, result.err.length], [1, 1]);
  assert.match(result.err[0]!, /^#46: #45 não está nesta onda nem na main: /);
});

test('issue 115, parte 5, critério 2: uma entrega que não está na main sai com o nome da branch', (t) => {
  const world = mundo(t);
  entregar(world, { juntada: 'nao' });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: execução aaaaaa (T), entregue em fix/aaaaaa, e ainda não está na main');
});

test('issue 115, parte 5, critério 2: um projeto que não existe sai como antes, sem o que se viu', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1], { after: ['#45'] }), issue('#47', [2], { after: ['#46'] })], { project: 'outro' }) });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda');
});

test('issue 115, parte 5, critério 2: sem execução e sem wave no projeto, a linha ainda diz nem na main', (t) => {
  const world = mundo(t);
  writeProject(world, { wave: undefined });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
  assert.ok(result.err.includes(`falta o fluxo da onda em ${world.path('cfg/project.json')}`), result.err.join('\n'));
});

test('issue 115, parte 5, critério 2: um events.jsonl que não pode ser lido sai como nenhuma execução foi iniciada', (t) => {
  const world = mundo(t);
  entregar(world, { raw: 'não é json\n' });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
});

test('issue 115, parte 5, critério 2: uma execução cujo fluxo não cria branch não dá para conferir, e diz o motivo', (t) => {
  const world = mundo(t);
  const semEntrega = { ...FLUXO, steps: { ...FLUXO.steps, deliver: { kind: 'script', command: ['true'], next: { done: 'delivered' } } } };
  entregar(world, { flow: semEntrega });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda, e não deu para conferir se já foi entregue: a execução aaaaaa não cria uma branch');
});

test('issue 115, parte 5, critério 2: com HEAD solto como partida, o motivo é esta execução não parte de uma branch', (t) => {
  const world = mundo(t);
  writeProject(world, { base: git(world, 'rev-parse', 'HEAD') });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda, e não deu para conferir se já foi entregue: esta execução não parte de uma branch');
});

test('issue 115, parte 5, critério 2: a linha da #45 vem primeiro, mesmo com o fluxo da onda e a spec com erro', (t) => {
  const world = mundo(t, { spec: SPEC_SEM_APROVACAO });
  write(world.path('cfg/onda/flow.json'), { version: 2, flow: 'onda', start: 'x', steps: {} });
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
  const flow = result.err.findIndex((linha) => linha.startsWith('fluxo da onda: '));
  const spec = result.err.indexOf('a spec docs/spec.md não está aprovada');
  assert.ok(flow > 0 && spec > flow, result.err.join('\n'));
});

test('issue 115, parte 5, critério 2: a linha diz o nome da partida, e o motivo sai sem o prefixo de não deu para conferir', () => {
  const sem: Outside = { start: 'trunk', items: [{ on: '#45', text: 'nenhuma execução foi iniciada', joined: false, known: true }] };
  assert.deepEqual(listProblems([issue('#47', [1], { after: ['#45'] })], sem), ['#47: #45 não está nesta onda nem na trunk: nenhuma execução foi iniciada']);
  const nao: Outside = { items: [{ on: '#45', text: 'não deu para conferir: a execução aaaaaa não cria uma branch', joined: false, known: false }] };
  assert.deepEqual(listProblems([issue('#47', [1], { after: ['#45'] })], nao), [
    '#47: #45 não está nesta onda, e não deu para conferir se já foi entregue: a execução aaaaaa não cria uma branch',
  ]);
});

// Critério 3: o nome da onda está livre. As branches do repositório contam, e o remoto não.

test('issue 115, parte 5, critério 3: uma branch onda impede a onda, e o texto diz que o git não aceita outra onda/', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]), tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }) } });
  git(world, 'branch', 'onda');
  const result = check(world);
  assert.equal(result.code, 1);
  assert.deepEqual(comD(world, result.err), ['já existe uma branch chamada onda em D/repo, e o git não aceita outra que comece por onda/; troque o nome dela']);
});

test('issue 115, parte 5, critério 3: uma branch onda/n impede a onda, com o nome dela', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]), tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }) } });
  git(world, 'branch', 'onda/n');
  const result = check(world);
  assert.equal(result.code, 1);
  assert.deepEqual(comD(world, result.err), ['já existe a branch onda/n em D/repo; troque o nome da onda']);
});

test('issue 115, parte 5, critério 3: uma branch dentro de onda/n/ também impede a onda, e sai o nome que existe', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]), tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }) } });
  git(world, 'branch', 'onda/n/x');
  const result = check(world);
  assert.equal(result.code, 1);
  assert.deepEqual(comD(world, result.err), ['já existe a branch onda/n/x em D/repo; troque o nome da onda']);
});

test('issue 115, parte 5, critério 3: onda/nada não ocupa o nome n, e uma branch só no remoto também não conta', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]), tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }) } });
  git(world, 'branch', 'onda/nada');
  git(world, 'update-ref', 'refs/remotes/origin/onda/n', 'main');
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out.at(-1), PRONTA);
});

test('issue 115, parte 5, critério 3: uma tag onda não conta, e duas branches dentro de onda/n/ dão uma linha só', (t) => {
  const onda = ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]);
  const world = mundo(t, { onda });
  git(world, 'tag', 'onda');
  assert.equal(check(world).code, 0);
  git(world, 'branch', 'onda/n/b');
  git(world, 'branch', 'onda/n/y');
  assert.deepEqual(check(world).err, [`já existe a branch onda/n/b em ${world.path('repo')}; troque o nome da onda`]);
});

test('issue 115, parte 5, critério 3: um caminho com quebra de linha sai numa linha só', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]) });
  const repository = world.path('re\npo');
  git(world, 'branch', 'onda');
  fs.renameSync(world.path('repo'), repository);
  writeProject(world, { repository });
  assert.deepEqual(comD(world, check(world).err), ['já existe uma branch chamada onda em D/re po, e o git não aceita outra que comece por onda/; troque o nome dela']);
  execFileSync('git', ['branch', '-m', 'onda', 'onda/n'], { cwd: repository, env: world.env });
  assert.deepEqual(comD(world, check(world).err), ['já existe a branch onda/n em D/re po; troque o nome da onda']);
});

test('issue 115, parte 5, critério 3: sem wave no projeto, a branch sai antes de falta o fluxo da onda', (t) => {
  const world = mundo(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] })]), tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }) } });
  writeProject(world, { wave: undefined });
  git(world, 'branch', 'onda/n');
  const result = check(world);
  assert.equal(result.code, 1);
  assert.deepEqual(comD(world, result.err), ['já existe a branch onda/n em D/repo; troque o nome da onda', 'falta o fluxo da onda em D/cfg/project.json']);
});

test('issue 115, parte 5, critério 3: com a lista, a branch e o fluxo errados, a ordem é lista, branch e depois fluxo', (t) => {
  const world = mundo(t);
  write(world.path('cfg/onda/flow.json'), { version: 2, flow: 'onda', start: 'x', steps: {} });
  git(world, 'branch', 'onda/n');
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
  assert.equal(result.err[1], 'já existe a branch onda/n em ' + world.path('repo') + '; troque o nome da onda');
  assert.ok(result.err[2]!.startsWith('fluxo da onda: '), result.err.join('\n'));
});

// Critério 4: tudo certo, a última linha diz o que falta, e nada é gravado.

test('issue 115, parte 5, critério 4: com tudo certo e a #45 juntada, a última linha é a nova, a saída de erro é vazia e nada muda', (t) => {
  const world = mundo(t);
  entregar(world);
  const antes = listing(world.home);
  const result = check(world);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.out, [
    'onda n: 2 issues, da spec docs/spec.md',
    '1. #46, depois de #45 (já na main): critério 1',
    '2. #47, depois de #46: critério 2',
    PRONTA,
  ]);
  assert.deepEqual(result.err, []);
  assert.deepEqual(listing(world.home), antes, 'nada foi criado nem apagado');
});

test('issue 115, parte 5, critério 4: sem a #45 juntada, a saída de sucesso não aparece, e a linha da lista é o erro', (t) => {
  const world = mundo(t);
  const result = check(world);
  assert.equal(result.code, 1);
  assert.equal(result.out.length, 0);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
});
