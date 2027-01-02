import assert from 'node:assert/strict';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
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
 * O processo de uma execução: faz uma ação e diz `ok`, ou o `code` do erro, ou a mensagem dele. A janela troca `fs.rmdirSync`
 * da pasta `worktrees`: ao primeiro uso, avisa com `janela` e espera até a pasta ter algo (ou para sempre, com `forever`).
 */
const WORKER = String.raw`import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
const job = JSON.parse(process.argv[2]);
const home = process.env.HOME;
const load = (name) => import(pathToFileURL(path.join(job.src, name)).href);
const { createCopy, dropCopy } = await load('repository/worktree.ts');
const { dropLeftovers } = await load('repository/ending.ts');
const { runDir } = await load('run/store.ts');
if (job.window !== undefined) {
  const original = fs.rmdirSync;
  let opened = false;
  fs.rmdirSync = (target, ...rest) => {
    if (!opened && path.basename(String(target)) === 'worktrees') {
      opened = true;
      fs.writeFileSync(home + '/janela', '');
      const limit = job.window === 'forever' ? Infinity : 750;
      const wait = new Int32Array(new SharedArrayBuffer(4));
      for (let i = 0; i < limit && fs.readdirSync(target).length === 0; i++) Atomics.wait(wait, 0, 0, 2);
    }
    return original(target, ...rest);
  };
  syncBuiltinESMExports();
}
const actions = {
  create: () => createCopy(runDir(job.run), 1, job.base, job.project),
  drop: () => dropCopy(runDir(job.run).copy(1), job.commonDir),
  leftovers: () => dropLeftovers(),
};
let said = 'ok';
try {
  actions[job.action]();
  if (job.action !== 'create') fs.appendFileSync(home + '/ordem', 'apagou\n');
} catch (error) {
  said = (error.code ?? error.constructor.name) + ': ' + error.message;
}
process.stdout.write(said);
`;

/** O git que espera: quando é `worktree add`, avisa com `criando`, espera `pode` e só então cria, e diz `criou` depois. */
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

type Job = {
  action: 'create' | 'drop' | 'leftovers';
  run?: string;
  base?: string;
  project?: object;
  commonDir?: string;
  window?: true | 'forever';
};

/** Um mundo com o processo de cada ação, pronto para as execuções. */
function mundo(t: TestContext, uncached = false): World {
  const world = new World(t);
  if (uncached) world.uncached();
  fs.writeFileSync(world.path('worker.mjs'), WORKER);
  // Numa execução de verdade, a pasta existe antes da cópia: o git da pessoa aponta para ela.
  for (const id of ['aaaaaa', 'bbbbbb']) fs.mkdirSync(world.runPath(id), { recursive: true });
  return world;
}

/** Um repositório com um commit, e o projeto que aponta para ele. */
function repository(world: World, name: string): { repo: string; base: string; project: object } {
  const repo = world.path(name);
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'arquivo.txt'), `${name}\n`);
  const git = (...args: string[]): string =>
    execFileSync(REAL_GIT, ['-C', repo, '-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', ...args], { env: world.env, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--initial-branch=main');
  git('add', '.');
  git('commit', '--quiet', '-m', 'primeiro');
  return { repo, base: git('rev-parse', 'HEAD'), project: { version: 1, name, repository: repo, flow: 'flow.json' } };
}

/** Uma pasta de `PATH` com o git que espera. Só vale para o processo que a recebe. */
function lento(world: World): NodeJS.ProcessEnv {
  const dir = world.path('lento');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'git'), SLOW_GIT, { mode: 0o755 });
  return { ...world.env, PATH: `${dir}:${world.env.PATH}` };
}

/** Um processo de ação. `said` é o que ele disse, ou `não terminou` se morreu por sinal ou passou do prazo. */
function start(world: World, job: Job, { env = world.env, limit = 30_000 } = {}): { child: ChildProcess; said: Promise<string> } {
  const child = spawn(process.execPath, [world.path('worker.mjs'), JSON.stringify({ src: SRC, ...job })], {
    env, timeout: limit, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout!.on('data', (chunk) => (out += chunk));
  child.stderr!.on('data', (chunk) => (err += chunk));
  // Um git que sobrevive à queda segura o stdout, e o `close` demoraria: o sinal já responde.
  const said = new Promise<string>((resolve) => {
    child.on('exit', (_code, signal) => {
      if (signal !== null) resolve(UNFINISHED);
    });
    child.on('close', () => resolve(out || err));
  });
  return { child, said };
}

/** As linhas de `ordem`: o que o git lento e as ações escreveram, na ordem. */
function order(world: World): string[] {
  return fs.existsSync(world.path('ordem')) ? fs.readFileSync(world.path('ordem'), 'utf8').split('\n').filter((line) => line !== '') : [];
}

/** Uma execução que acabou cancelada e sem mudança: o que a limpeza olha, e nada mais. */
function endedRun(run: string, project: object, base: string): void {
  fs.mkdirSync(path.join(run, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(run, 'flow', 'flow.json'), JSON.stringify({
    version: 1, flow: 'so-pessoa', start: 'pergunta', steps: { pergunta: { kind: 'person', question: 'Pode seguir?', next: { sim: 'delivered', nao: 'cancelled' } } },
  }));
  fs.writeFileSync(path.join(run, 'project.json'), JSON.stringify({ ...project, flow: 'flow.json' }));
  fs.writeFileSync(path.join(run, 'ticket.md'), '# Um ticket\n');
  const at = '2026-01-01T00:00:00.000Z';
  const events = [
    { v: 1, seq: 1, at, type: 'run_created', project: 'repo', flow: 'so-pessoa', base },
    { v: 1, seq: 2, at, type: 'ended', state: 'cancelled', changes: 'none' },
  ];
  fs.writeFileSync(path.join(run, 'events.jsonl'), events.map((event) => JSON.stringify(event) + '\n').join(''));
}

/**
 * Cria a cópia de B, começa a de A com o git parado e apaga a de B enquanto A ainda cria. A pasta do git de B vem pelo caminho
 * direto ou por um link: a trava é a mesma, porque o nome sai do caminho real.
 */
async function criarEApagar(world: World, viaLink: boolean): Promise<void> {
  const { repo, base, project } = repository(world, 'projeto');
  const commonDir = viaLink ? path.join(linkTo(world, repo), '.git') : path.join(repo, '.git');
  const a = world.runPath('aaaaaa');
  const b = world.runPath('bbbbbb');
  assert.equal(await start(world, { action: 'create', run: b, base, project }).said, 'ok');
  const creating = start(world, { action: 'create', run: a, base, project }, { env: lento(world) });
  await until(() => fs.existsSync(world.path('criando')));
  const dropping = start(world, { action: 'drop', run: b, commonDir });
  // O apagar fica preso na trava, com um `flock` à espera. Sem trava ele termina, e quem falha é a ordem, não o prazo.
  await until(() => world.processes('flock 3').length > 0 || order(world).includes('apagou'));
  fs.writeFileSync(world.path('pode'), '');
  assert.equal(`${await creating.said} ${await dropping.said}`, 'ok ok');
  assert.deepEqual(order(world), ['criou', 'apagou']);
}

test('issue 38, critério 1: criar e apagar no mesmo repositório esperam uma pela outra, e as duas terminam sem erro', async (t) => {
  await criarEApagar(mundo(t), false);
});

test('issue 38, critério 1: o mesmo, com a pasta do git dada por um link simbólico para o repositório', async (t) => {
  await criarEApagar(mundo(t), true);
});

test('issue 38, critério 1: apagar com uma pausa na janela deixa a criação esperar, e a cópia nova sai inteira', async (t) => {
  const world = mundo(t);
  const { repo, base, project } = repository(world, 'projeto');
  const a = world.runPath('aaaaaa');
  const b = world.runPath('bbbbbb');
  assert.equal(await start(world, { action: 'create', run: a, base, project }).said, 'ok');
  const dropping = start(world, { action: 'drop', run: a, commonDir: path.join(repo, '.git'), window: true });
  await until(() => fs.existsSync(world.path('janela')));
  const creating = start(world, { action: 'create', run: b, base, project });
  assert.equal(`${await dropping.said} ${await creating.said}`, 'ok ok');
  assert.equal(fs.readFileSync(path.join(b, 'worktree-1', 'arquivo.txt'), 'utf8'), 'projeto\n');
});

test('issue 38, critério 2: a limpeza de execuções antigas apaga a cópia por inteiro, mesmo com uma criação no mesmo instante', async (t) => {
  const world = mundo(t);
  const { base, project } = repository(world, 'projeto');
  const old = world.runPath('aaaaaa');
  assert.equal(await start(world, { action: 'create', run: old, base, project }).said, 'ok');
  endedRun(old, project, base);
  const cleaning = start(world, { action: 'leftovers', window: true });
  await until(() => fs.existsSync(world.path('janela')));
  const creating = start(world, { action: 'create', run: world.runPath('bbbbbb'), base, project });
  assert.equal(`${await cleaning.said} ${await creating.said}`, 'ok ok');
  assert.deepEqual(fs.readdirSync(old).filter((name) => name.startsWith('worktree-')), []);
});

test('issue 38, critério 3: repositórios diferentes criam e apagam cópias sem esperar um pelo outro', async (t) => {
  const world = mundo(t);
  const one = repository(world, 'um');
  const two = repository(world, 'dois');
  assert.equal(await start(world, { action: 'create', run: world.runPath('bbbbbb'), base: two.base, project: two.project }).said, 'ok');
  const creating = start(world, { action: 'create', run: world.runPath('aaaaaa'), base: one.base, project: one.project }, { env: lento(world) });
  await until(() => fs.existsSync(world.path('criando')));
  // Se apagar esperasse o outro repositório, este processo passaria dos 30 s e diria `não terminou`.
  assert.equal(await start(world, { action: 'drop', run: world.runPath('bbbbbb'), commonDir: path.join(two.repo, '.git') }).said, 'ok');
  assert.ok(!order(world).includes('criou'), 'o repositório de A ainda estava criando, e B não devia esperar por ele');
  fs.writeFileSync(world.path('pode'), '');
  assert.equal(await creating.said, 'ok');
});

test('issue 38, critério 4: uma execução morta com kill -9 deixa a seguinte apagar em menos de 5 s', async (t) => {
  const world = mundo(t, true);
  const { repo, base, project } = repository(world, 'projeto');
  const commonDir = path.join(repo, '.git');
  assert.equal(await start(world, { action: 'create', run: world.runPath('bbbbbb'), base, project }).said, 'ok');
  const creating = start(world, { action: 'create', run: world.runPath('aaaaaa'), base, project }, { env: lento(world) });
  await until(() => fs.existsSync(world.path('criando')));
  creating.child.kill('SIGKILL');
  assert.ok(world.processes('lento/git').length > 0, 'o git da execução morta continua vivo, e não pode segurar a trava');
  let said = '';
  const ms = await world.elapsed(async () => {
    said = await start(world, { action: 'drop', run: world.runPath('bbbbbb'), commonDir }, { limit: 5000 }).said;
  });
  assert.equal(said, 'ok');
  assert.ok(ms < 5000, `a seguinte levou ${ms} ms, e o prazo é 5000 ms`);
});

test('issue 38, critério 4: uma execução morta com kill -9 na janela deixa a seguinte criar em menos de 5 s', async (t) => {
  const world = mundo(t, true);
  const { repo, base, project } = repository(world, 'projeto');
  assert.equal(await start(world, { action: 'create', run: world.runPath('aaaaaa'), base, project }).said, 'ok');
  const dropping = start(world, { action: 'drop', run: world.runPath('aaaaaa'), commonDir: path.join(repo, '.git'), window: 'forever' });
  await until(() => fs.existsSync(world.path('janela')));
  dropping.child.kill('SIGKILL');
  let said = '';
  const ms = await world.elapsed(async () => {
    said = await start(world, { action: 'create', run: world.runPath('bbbbbb'), base, project }, { limit: 5000 }).said;
  });
  assert.equal(said, 'ok');
  assert.ok(ms < 5000, `a seguinte levou ${ms} ms, e o prazo é 5000 ms`);
});

test('issue 38, critério 5: criar de novo no lugar de uma cópia que uma queda deixou não espera por si mesmo', async (t) => {
  const world = mundo(t);
  const { base, project } = repository(world, 'projeto');
  const run = world.runPath('aaaaaa');
  const first = await start(world, { action: 'create', run, base, project }).said;
  fs.writeFileSync(path.join(run, 'worktree-1', 'sobra.txt'), 'da queda\n');
  const second = await start(world, { action: 'create', run, base, project }, { limit: 10_000 }).said;
  assert.equal(`${first} ${second}`, 'ok ok');
  assert.equal(fs.existsSync(path.join(run, 'worktree-1', 'sobra.txt')), false);
  assert.equal(fs.readFileSync(path.join(run, 'worktree-1', 'arquivo.txt'), 'utf8'), 'projeto\n');
});

test('issue 38, critério 6: criar e apagar uma cópia não deixa nada novo no repositório, nem em .git', async (t) => {
  const world = mundo(t);
  const { repo, base, project } = repository(world, 'projeto');
  const names = (): string[] => fs.readdirSync(repo, { recursive: true, encoding: 'utf8' }).sort();
  const before = names();
  const run = world.runPath('aaaaaa');
  assert.equal(await start(world, { action: 'create', run, base, project }).said, 'ok');
  assert.notDeepEqual(names(), before, 'a cópia tinha de aparecer no repositório, ou o teste não prova nada');
  assert.equal(await start(world, { action: 'drop', run, commonDir: path.join(repo, '.git') }).said, 'ok');
  assert.deepEqual(names(), before);
});

test('issue 38, critério 1: sem flock no PATH, criar a cópia para e diz o que falta, sem registrar nada no repositório', async (t) => {
  const world = mundo(t);
  const { repo, base, project } = repository(world, 'projeto');
  const run = world.runPath('aaaaaa');
  world.onlyPrograms('git');
  const said = await start(world, { action: 'create', run, base, project }).said;
  assert.match(said, /^BrokenCopy: não consegui usar a trava das cópias: /);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'worktrees')), false);
});

test('issue 38, critério 1: um flock que quebra para a criação e diz o motivo, sem registrar nada no repositório', async (t) => {
  const world = mundo(t);
  const { repo, base, project } = repository(world, 'projeto');
  const run = world.runPath('aaaaaa');
  fs.writeFileSync(world.path('bin', 'flock'), '#!/bin/sh\necho quebrado >&2\nexit 1\n', { mode: 0o755 });
  const said = await start(world, { action: 'create', run, base, project }).said;
  assert.match(said, /^BrokenCopy: não consegui usar a trava das cópias: quebrado$/);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'worktrees')), false);
});

/** Um link simbólico para o repositório: o mesmo repositório, por outro caminho. */
function linkTo(world: World, repo: string): string {
  const link = world.path('link');
  if (!fs.existsSync(link)) fs.symlinkSync(repo, link);
  return link;
}
