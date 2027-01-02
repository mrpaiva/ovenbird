import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { findOnPath } from '../src/system/sandbox.ts';
import { World, until } from './world.ts';

/** O código do Ovenbird que o processo de teste importa. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const REAL_GIT = findOnPath('git')!;
const UNFINISHED = 'não terminou';

/**
 * O processo de uma ação: `criar`, `limpar`, `encerrar` ou `preparar`. Diz `ok`, ou a mensagem do erro. Com `mark`, acrescenta
 * essa linha a `ordem` no fim, depois de a ação terminar.
 */
const WORKER = String.raw`import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const job = JSON.parse(process.argv[2]);
const load = (name) => import(pathToFileURL(path.join(job.src, name)).href);
const { createCopy } = await load('repository/worktree.ts');
const { dropLeftovers, endRun, prepareCopy } = await load('repository/ending.ts');
const { runDir, readFlow, readProject } = await load('run/store.ts');
const { Journal } = await load('run/journal.ts');
const { computeState } = await load('run/state.ts');
const actions = {
  criar: () => createCopy(runDir(job.dir), job.version ?? 1, job.base, job.project),
  limpar: () => dropLeftovers(),
  encerrar: () => {
    const run = runDir(job.dir);
    endRun(run, readFlow(run), new Journal(run.events), 'cancelled');
  },
  preparar: () => {
    const run = runDir(job.dir);
    prepareCopy(run, computeState(readFlow(run), new Journal(run.events).events), readProject(run));
  },
};
let said = 'ok';
try {
  actions[job.action]();
} catch (error) {
  said = error.message;
}
if (job.mark !== undefined) fs.appendFileSync(job.order, job.mark + '\n');
process.stdout.write(said);
`;

/** O git que espera: no `worktree add` avisa com `criando`, espera `pode` e só então cria, e diz `criou` depois. */
const SLOW_GIT = `#!/bin/sh
if [ "$3" = worktree ] && [ "$4" = add ]; then
  : > "$HOME/criando"
  while [ ! -e "$HOME/pode" ]; do sleep 0.02; done
  '${REAL_GIT}' "$@" || exit $?
  echo criou >> "$HOME/ordem"
  exit 0
fi
exec '${REAL_GIT}' "$@"
`;

type Body = Record<string, unknown>;
type Where = { repo: string; base: string; tree: string; carried: string; project: Body };
/** O que a execução já fez, como eventos, para um lugar do repositório. */
type Scene = (where: Where) => Body[];
type Job = { action: 'criar' | 'limpar' | 'encerrar' | 'preparar'; dir?: string; base?: string; project?: Body; version?: number; mark?: string };

/** Um mundo com o processo de cada ação, e os repositórios `B` e `C`. */
function mundo(t: TestContext, timed = false): World {
  const world = new World(t);
  if (timed) world.uncached();
  fs.writeFileSync(world.path('worker.mjs'), WORKER);
  return world;
}

/** Um repositório de um commit, com `a.txt`, e a árvore em que ele tem só a linha `levada`. */
function repository(world: World, name: string): Where {
  const repo = world.path(name);
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'antes\n');
  const git = (args: string[], input?: string): string =>
    execFileSync(REAL_GIT, ['-C', repo, '-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', ...args], { env: world.env, encoding: 'utf8', input }).trim();
  git(['init', '--quiet', '--initial-branch=main']);
  git(['add', '.']);
  git(['commit', '--quiet', '-m', 'primeiro']);
  const blob = git(['hash-object', '-w', '--stdin'], 'levada\n');
  return {
    repo,
    base: git(['rev-parse', 'HEAD']),
    tree: git(['rev-parse', 'HEAD^{tree}']),
    carried: git(['mktree'], `100644 blob ${blob}\ta.txt\n`),
    project: { version: 1, name: name, repository: repo, flow: 'flow.json', checks: [] },
  };
}

/** Uma pasta de `PATH` com o git que espera. Só vale para o processo que a recebe. */
function lento(world: World): NodeJS.ProcessEnv {
  const dir = world.path('lento');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'git'), SLOW_GIT, { mode: 0o755 });
  return { ...world.env, PATH: `${dir}:${world.env.PATH}` };
}

/** Diz `ok`, a mensagem do erro, ou `não terminou` se passou do prazo ou morreu por sinal. */
function start(world: World, job: Job, { env = world.env, limit = 30_000 } = {}): Promise<string> {
  const child = spawn(process.execPath, [world.path('worker.mjs'), JSON.stringify({ src: SRC, order: world.path('ordem'), ...job })], {
    env, timeout: limit, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout!.on('data', (chunk) => (out += chunk));
  child.stderr!.on('data', (chunk) => (err += chunk));
  return new Promise<string>((resolve) => {
    child.on('exit', (_code, signal) => {
      if (signal !== null) resolve(UNFINISHED);
    });
    child.on('close', () => resolve(out || err));
  });
}

/** As linhas de `ordem`: o que o git lento e as ações escreveram, na ordem. */
function order(world: World): string[] {
  return fs.existsSync(world.path('ordem')) ? fs.readFileSync(world.path('ordem'), 'utf8').split('\n').filter((line) => line !== '') : [];
}

/** As pastas `worktree-` das execuções dadas, inclusive as que estão para ser apagadas. */
function folders(world: World, ...ids: string[]): number {
  return ids.reduce((count, id) => count + fs.readdirSync(world.runPath(id)).filter((name) => name.startsWith('worktree-')).length, 0);
}

/** Os registros que o git guarda para as cópias deste repositório. */
function registered({ repo }: Where): number {
  const records = path.join(repo, '.git', 'worktrees');
  return fs.existsSync(records) ? fs.readdirSync(records).length : 0;
}

/** Apaga o registro da única cópia do repositório. */
function forget({ repo }: Where): void {
  const records = path.join(repo, '.git', 'worktrees');
  const names = fs.readdirSync(records);
  if (names.length !== 1) throw new Error(`esperava um registro, e há ${names.length}`);
  fs.rmSync(path.join(records, names[0]!), { recursive: true });
}

/** Tira a permissão de escrita do registro de uma cópia, para ele não poder ser apagado. Devolve o que a põe de volta. */
function lockRecord({ repo }: Where, copy: string): () => void {
  const records = path.join(repo, '.git', 'worktrees');
  const record = fs.readdirSync(records).map((name) => path.join(records, name)).find((dir) => fs.readFileSync(path.join(dir, 'gitdir'), 'utf8').trimEnd() === path.join(copy, '.git'));
  if (record === undefined) throw new Error(`não achei o registro de ${copy}`);
  fs.chmodSync(record, 0o555);
  return () => fs.chmodSync(record, 0o755);
}

/** O `changes` do último evento, ou o tipo dele, se não traz um. */
function lastChanges(world: World, id: string): string {
  const lines = fs.readFileSync(world.runPath(id, 'events.jsonl'), 'utf8').trimEnd().split('\n');
  const event = JSON.parse(lines.at(-1)!) as Body;
  return String(event.changes ?? event.type);
}

/** Se o patch da execução acrescenta a linha dada. */
function adds(world: World, id: string, patch: string, line: string): boolean {
  const file = world.runPath(id, patch);
  return fs.existsSync(file) && fs.readFileSync(file, 'utf8').split('\n').includes(`+${line}`);
}

/** O conteúdo de `a.txt` na cópia da execução, ou `sumiu`. */
function changedFile(world: World, id: string): string {
  const file = world.runPath(id, 'worktree-1', 'a.txt');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trimEnd() : 'sumiu';
}

const LOCKS = (world: World): string => world.path('.local', 'state', 'ovenbird', 'locks');

/** A trava das cópias vira um arquivo comum: quem a usa recebe um erro. */
function breakLocks(world: World): void {
  fs.rmSync(LOCKS(world), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(LOCKS(world)), { recursive: true });
  fs.writeFileSync(LOCKS(world), '');
}

const fixLocks = (world: World): void => fs.rmSync(LOCKS(world));

const release = (world: World): void => fs.writeFileSync(world.path('pode'), '');

const ticketOf = (version: number): Body => ({ version, sha256: String(version).repeat(64), found: {} });
const created = (where: Where): Body => ({ type: 'run_created', project: 'B', flow: 'entrega', base: where.base, ticket: { ...ticketOf(1), source: 'ticket.md' } });
const started = (step: string, tree?: string): Body => ({ type: 'step_started', step, visit: 1, interrupted: false, ...(tree === undefined ? {} : { tree }) });
const finished = (step: string, verdict: string, data: Body = {}): Body => ({ type: 'step_finished', step, verdict, summary: 'feito', data });
const APPROVAL: Body[] = [
  { type: 'asked', step: 'approve', question: 'Como seguir?', options: ['approved', 'change_ticket', 'cancel'] },
  { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
];

const ended =
  (changes: string): Scene =>
  (where) => [created(where), { type: 'ended', state: 'cancelled', changes }];
const approved: Scene = (where) => [created(where), ...APPROVAL];
const worked: Scene = (where) => [...approved(where), started('implement', where.tree), finished('implement', 'done')];
const secondVersion: Scene = (where) => [
  ...worked(where),
  { type: 'asked', step: 'ask_work', question: 'Como seguir?', options: ['continue', 'change_ticket', 'cancel'] },
  { type: 'answered', step: 'ask_work', verdict: 'change_ticket', text: '', ticket: ticketOf(2) },
  ...APPROVAL,
];
const baseChanged: Scene = (where) => [
  ...approved(where),
  started('write_proof'), finished('write_proof', 'proof_ready', { proof: { number: 1, cases: [], files: {} } }),
  started('implement', where.carried), finished('implement', 'done'),
  started('prove', where.carried), finished('prove', 'passed', { side: 'new', proof: 1, cases: [], checks: [] }),
  started('deliver', where.carried), finished('deliver', 'base_changed', { base: where.base, tree: where.carried }),
];

const FLOW = {
  version: 1, flow: 'entrega', start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Como seguir?', approves: 'ticket', next: { approved: 'write_proof', change_ticket: 'approve', cancel: 'cancelled' } },
    write_proof: { kind: 'agent', role: 'tester', max_visits: 3, next: { proof_ready: 'implement', product_question: 'ask_work', exhausted: 'ask_work' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: 3, next: { done: 'prove', contradiction: 'ask_work', exhausted: 'ask_work' } },
    prove: { kind: 'script', prove: 'new', next: { passed: 'deliver', failed: 'implement', inconclusive: 'ask_work', environment: 'ask_work' } },
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered', base_changed: 'prove', conflict: 'ask_work' } },
    ask_work: { kind: 'person', question: 'Como seguir?', next: { continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
  },
};

/** A pasta de uma execução, com o fluxo, o projeto e o ticket, e sem eventos. */
function draft(run: string, where: Where): void {
  fs.mkdirSync(path.join(run, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(run, 'flow', 'flow.json'), JSON.stringify(FLOW));
  fs.writeFileSync(path.join(run, 'project.json'), JSON.stringify(where.project));
  fs.writeFileSync(path.join(run, 'ticket.md'), '# Um ticket\n');
  fs.writeFileSync(path.join(run, 'ticket-2.md'), '# Um ticket, na versão 2\n');
}

function writeEvents(run: string, scene: Body[]): void {
  fs.writeFileSync(path.join(run, 'events.jsonl'), scene.map((body, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: '2026-01-01T00:00:00.000Z', ...body })}\n`).join(''));
}

/** Uma execução com cópia. A cópia nasce antes de os eventos serem escritos. `work` é o que o implementador deixou nela. */
async function make(world: World, id: string, where: Where, scene: Scene, { work = false, half = false } = {}): Promise<void> {
  const run = world.runPath(id);
  draft(run, where);
  assert.equal(await start(world, { action: 'criar', dir: run, base: where.base, project: where.project }), 'ok');
  const copy = path.join(run, 'worktree-1');
  if (work) fs.writeFileSync(path.join(copy, 'a.txt'), 'feito\n');
  if (half) fs.renameSync(copy, `${copy}.apagando`);
  writeEvents(run, scene(where));
}

/** Uma execução aprovada e ainda sem cópia. */
function bare(world: World, id: string, where: Where): void {
  draft(world.runPath(id), where);
  writeEvents(world.runPath(id), approved(where));
}

/** Ocupa a trava do repositório com uma criação que só anda depois de `release`. */
async function occupy(world: World, id: string, where: Where): Promise<{ said: Promise<string> }> {
  bare(world, id, where);
  const said = start(world, { action: 'criar', dir: world.runPath(id), base: where.base, project: where.project }, { env: lento(world), limit: 60_000 });
  await until(() => fs.existsSync(world.path('criando')));
  return { said };
}

test('issue 50, critério 1: com a trava de B ocupada, a limpeza deixa as sobras de B, limpa as de C e não espera', async (t) => {
  const world = mundo(t, true);
  const [b, c] = [repository(world, 'B'), repository(world, 'C')];
  const ids = [...'abcdefgh'].map((letter) => letter.repeat(6));
  for (const id of ids) await make(world, id, b, ended('none'), { half: id === 'hhhhhh' });
  await make(world, 'mmmmmm', c, ended('none'));
  const creating = await occupy(world, 'ocupou', b);
  let said = '';
  const ms = await world.elapsed(async () => {
    said = await start(world, { action: 'limpar' }, { limit: 5000 });
  });
  const seen = [said, folders(world, ...ids), registered(b), folders(world, 'mmmmmm'), registered(c)];
  assert.equal(seen.join(' '), 'ok 8 8 0 0');
  assert.ok(ms < 5000, `a limpeza levou ${ms} ms, e o prazo é 5000 ms`);
  assert.deepEqual(order(world), [], 'a criação ainda estava presa na trava, e não podia ter acabado');
  for (const id of ids) {
    const kept = fs.existsSync(world.runPath(id, 'worktree-1', 'a.txt')) || fs.existsSync(world.runPath(id, 'worktree-1.apagando', 'a.txt'));
    assert.ok(kept, `a sobra de ${id} devia continuar inteira para a próxima vez`);
  }
  release(world);
  assert.equal(await creating.said, 'ok');
});

test('issue 50, critério 2: com a trava liberada, a limpeza do início apaga as sobras que ficaram de antes', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, ended('none'));
  await make(world, 'bbbbbb', b, ended('none'), { half: true });
  const creating = await occupy(world, 'ocupou', b);
  await start(world, { action: 'limpar' }, { limit: 5000 });
  release(world);
  const made = await creating.said;
  const said = await start(world, { action: 'limpar' });
  const seen = [made, said, folders(world, 'aaaaaa', 'bbbbbb'), registered(b), folders(world, 'ocupou')];
  assert.equal(seen.join(' '), 'ok ok 0 1 1');
});

test('issue 50, critério 2: sem trava ocupada, a limpeza apaga as sobras salvas ou sem nada a salvar, e deixa as outras', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, ended('saved'));
  await make(world, 'bbbbbb', b, ended('none'), { half: true });
  await make(world, 'cccccc', b, ended('unsaved'));
  await make(world, 'dddddd', b, worked, { work: true });
  const said = await start(world, { action: 'limpar' });
  const seen = [said, folders(world, 'aaaaaa', 'bbbbbb'), folders(world, 'cccccc', 'dddddd'), registered(b)];
  assert.equal(seen.join(' '), 'ok 0 2 2');
});

test('issue 50, critério 2: com a trava quebrada, a limpeza não falha, e a sobra sai na seguinte', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, ended('none'));
  breakLocks(world);
  const first = await start(world, { action: 'limpar' });
  const left = [folders(world, 'aaaaaa'), registered(b)];
  fixLocks(world);
  const second = await start(world, { action: 'limpar' });
  assert.equal(first, 'ok');
  assert.deepEqual(left, [1, 1]);
  assert.equal(second, 'ok');
  assert.deepEqual([folders(world, 'aaaaaa'), registered(b)], [0, 0]);
});

test('issue 50, critério 3: encerrar sem nada a salvar, com a cópia meio apagada e a trava quebrada, grava none', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, approved, { half: true });
  breakLocks(world);
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  const before = folders(world, 'aaaaaa');
  fixLocks(world);
  await start(world, { action: 'limpar' });
  const seen = [said, lastChanges(world, 'aaaaaa'), before, folders(world, 'aaaaaa'), registered(b)];
  assert.equal(seen.join(' '), 'ok none 1 0 0');
});

test('issue 50, critério 3: encerrar com o repositório sumido grava none, e a sobra sai na limpeza seguinte', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, approved, { half: true });
  const away = world.path('B-longe');
  fs.renameSync(b.repo, away);
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  fs.renameSync(away, b.repo);
  await start(world, { action: 'limpar' });
  const seen = [said, lastChanges(world, 'aaaaaa'), folders(world, 'aaaaaa'), registered(b)];
  assert.equal(seen.join(' '), 'ok none 0 0');
});

test('issue 50, critério 3: encerrar uma execução com versão antiga, com a trava quebrada, salva a mudança antiga e grava none', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, secondVersion, { work: true });
  breakLocks(world);
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  fixLocks(world);
  await start(world, { action: 'limpar' });
  const seen = [said, lastChanges(world, 'aaaaaa'), adds(world, 'aaaaaa', 'changes-1.patch', 'feito'), folders(world, 'aaaaaa'), registered(b)];
  assert.equal(seen.join(' '), 'ok none true 0 0');
});

test('issue 50, critério 3: encerrar com o registro da cópia sem permissão de escrita também grava none', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, approved, { half: true });
  const allow = lockRecord(b, world.runPath('aaaaaa', 'worktree-1'));
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  const before = folders(world, 'aaaaaa');
  allow();
  await start(world, { action: 'limpar' });
  const seen = [said, lastChanges(world, 'aaaaaa'), before, folders(world, 'aaaaaa'), registered(b)];
  assert.equal(seen.join(' '), 'ok none 1 0 0');
});

test('issue 50, critério 3: ao encerrar, a cópia que não pode ser apagada não segura as outras', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  const run = world.runPath('aaaaaa');
  draft(run, b);
  for (const version of [1, 2]) {
    assert.equal(await start(world, { action: 'criar', dir: run, base: b.base, project: b.project, version }), 'ok');
  }
  for (const version of [1, 2]) fs.renameSync(path.join(run, `worktree-${version}`), path.join(run, `worktree-${version}.apagando`));
  writeEvents(run, approved(b));
  const allow = lockRecord(b, path.join(run, 'worktree-1'));
  const said = await start(world, { action: 'encerrar', dir: run });
  const left = fs.readdirSync(run).filter((name) => name.startsWith('worktree-'));
  allow();
  assert.deepEqual([said, lastChanges(world, 'aaaaaa'), left], ['ok', 'none', ['worktree-1.apagando']]);
});

test('issue 50, critério 3: ao preparar um passo, não conseguir apagar uma cópia já salva continua parando a execução', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  const run = world.runPath('aaaaaa');
  draft(run, b);
  assert.equal(await start(world, { action: 'criar', dir: run, base: b.base, project: b.project }), 'ok');
  fs.renameSync(path.join(run, 'worktree-1'), path.join(run, 'worktree-1.apagando'));
  assert.equal(await start(world, { action: 'criar', dir: run, base: b.base, project: b.project, version: 2 }), 'ok');
  writeEvents(run, [...secondVersion(b), started('implement', b.tree)]);
  breakLocks(world);
  const said = await start(world, { action: 'preparar', dir: run });
  fixLocks(world);
  assert.match(said, /^não consegui usar a trava das cópias: /);
});

test('issue 50, critério 4: encerrar com a mudança levada para uma base nova, sem trava e com a cópia meio apagada, salva a mudança', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, baseChanged, { half: true });
  breakLocks(world);
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  fixLocks(world);
  await start(world, { action: 'limpar' });
  const seen = [said, lastChanges(world, 'aaaaaa'), adds(world, 'aaaaaa', 'changes.patch', 'levada'), folders(world, 'aaaaaa')];
  assert.equal(seen.join(' '), 'ok saved true 0');
});

test('issue 50, critério 5: encerrar com a cópia atual sem registro grava unsaved e deixa a cópia como está', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, worked, { work: true });
  forget(b);
  breakLocks(world);
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  fixLocks(world);
  await start(world, { action: 'limpar' });
  assert.equal([said, lastChanges(world, 'aaaaaa'), changedFile(world, 'aaaaaa')].join(' '), 'ok unsaved feito');
});

test('issue 50, critério 5: encerrar com a cópia antiga sem registro grava unsaved e deixa a cópia como está', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, secondVersion, { work: true });
  forget(b);
  const said = await start(world, { action: 'encerrar', dir: world.runPath('aaaaaa') });
  await start(world, { action: 'limpar' });
  assert.equal([said, lastChanges(world, 'aaaaaa'), changedFile(world, 'aaaaaa')].join(' '), 'ok unsaved feito');
});

test('issue 50, critério 6: encerrar espera a trava ocupada de B, como hoje, e só termina depois de a criação terminar', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  await make(world, 'aaaaaa', b, worked, { work: true });
  const creating = await occupy(world, 'ocupou', b);
  const ending = start(world, { action: 'encerrar', dir: world.runPath('aaaaaa'), mark: 'encerrou' });
  await until(() => world.processes('flock 3').length > 0 || order(world).includes('encerrou'));
  release(world);
  const seen = [await creating.said, await ending, order(world).join(' '), lastChanges(world, 'aaaaaa'), folders(world, 'aaaaaa')];
  assert.equal(seen.join(' '), 'ok ok criou encerrou saved 0');
});

test('issue 50, critério 6: criar uma cópia espera a trava ocupada de B, como hoje, e as duas criações saem inteiras', async (t) => {
  const world = mundo(t);
  const b = repository(world, 'B');
  const creating = await occupy(world, 'ocupou', b);
  bare(world, 'aaaaaa', b);
  const second = start(world, { action: 'criar', dir: world.runPath('aaaaaa'), base: b.base, project: b.project, mark: 'criou-outra' });
  await until(() => world.processes('flock 3').length > 0 || order(world).includes('criou-outra'));
  release(world);
  const seen = [await creating.said, await second, order(world).join(' '), registered(b)];
  assert.equal(seen.join(' '), 'ok ok criou criou-outra 2');
});
