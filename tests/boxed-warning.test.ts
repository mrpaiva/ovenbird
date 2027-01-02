import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { isLocked } from '../src/system/lock.ts';
import { isBoxed } from '../src/system/process.ts';
import { sha256 } from '../src/system/text.ts';
import { BOX_WARNING, inBox } from './saved.ts';
import { commit, ticket } from './tickets.ts';
import { CLI, until, World } from './world.ts';

/*
 * Aviso de quem roda numa caixa que encerra tudo ao fechar (issue 67, parte 2, critérios 1 e 2 da spec de conversa).
 * Os casos são escritos à mão, como em seen.test.ts. Cada caso que muda a execução roda em dois mundos: um sem a variável
 * `SANDBOX_RUNTIME` e outro com ela. Fora de uma caixa, o sem-variável não traz o aviso; dentro, traz, e o teste lê isso.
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

type Kind = 'waiting' | 'dependent' | 'failed' | 'delivered';
type Body = { type: string } & Record<string, unknown>;
type Out = { code: number | null; out: string; err: string };

/** Os eventos de cada estado, do começo. `on` é de quem a execução espera. */
function bodies(kind: Kind, created: Body, on: unknown[]): Body[] {
  const asked = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
  const approved = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
  const started = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
  const walking = [created, asked, approved, started];
  switch (kind) {
    case 'waiting':
      return [created, asked];
    case 'dependent':
      return [created, asked, approved, { type: 'waiting_on', step: 'implement', by: 'ticket', reason: 'x', on }];
    case 'failed':
      return [...walking, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }];
    case 'delivered':
      return [...walking, { type: 'step_finished', step: 'implement', verdict: 'done', data: {} }, { type: 'ended', state: 'delivered', changes: 'saved' }];
  }
}

function git(world: World, cwd: string, ...args: string[]): string {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, env: world.env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

/** Uma execução escrita à mão, num mundo sem a variável. O ticket da execução vem de `fonte.md`, uma cópia à parte. */
function build(t: TestContext, kind: Kind, { on = [], extra = [] }: { on?: unknown[]; extra?: Body[] } = {}): World {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  delete world.env.SANDBOX_RUNTIME;
  const repo = world.path('repo');
  git(world, repo, 'init', '-q', '-b', 'main');
  commit(world, { 'a.txt': 'x\n' });
  const base = git(world, repo, 'rev-parse', 'HEAD');
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(FLOW));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow/flow.json' }));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(world.path('fonte.md'), TICKET);
  const created: Body = {
    type: 'run_created', project: 'loja', flow: 'f', base, from: 'refs/heads/main',
    ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: world.path('fonte.md') },
  };
  const all = [...bodies(kind, created, on), ...extra];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), all.map((body, index) => JSON.stringify({ v: 1, seq: index + 1, at: stamp(index + 1), ...body }) + '\n').join(''));
  return world;
}

/** Um segundo por evento, num horário escrito. */
const stamp = (seq: number): string => `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`;

/** Roda o comando com ou sem a variável, e devolve o que a pessoa vê. */
function run(world: World, boxed: boolean, ...args: string[]): Out {
  if (boxed) world.env.SANDBOX_RUNTIME = '1';
  const result = world.cli(...args);
  delete world.env.SANDBOX_RUNTIME;
  return { code: result.code, out: result.out, err: result.err };
}

/** A saída de erro que um comando aceito dá: o aviso numa caixa, com ou sem a variável, e vazia fora dela. */
const warned = (world: World, boxed: boolean): string => (boxed || inBox(world.env) ? `${BOX_WARNING}\n` : '');

/** Os eventos da execução, sem tipagem. */
const eventsOf = (world: World): Record<string, any>[] => world.events(ID) as Record<string, any>[];

/** O primeiro evento novo, sem a hora: a hora e o `died_at` mudam de uma execução para outra. */
function firstNew(world: World, before: number): Record<string, unknown> {
  const { at, died_at, ...rest } = eventsOf(world)[before] as Record<string, unknown>;
  return rest;
}

/** Um módulo em NODE_OPTIONS que grava `line` no registro na primeira vez em que o Ovenbird confere a escrita dele: entre a leitura e a trava. */
function hookEvents(world: World, line: object): void {
  fs.writeFileSync(world.path('late.mjs'), [
    "import fs from 'node:fs';",
    `const line = ${JSON.stringify(JSON.stringify(line) + '\n')};`,
    'const real = fs.accessSync;',
    'let done = false;',
    'fs.accessSync = (file, mode) => {',
    "  if (!done && String(file).endsWith('/events.jsonl')) {",
    '    done = true;',
    '    fs.appendFileSync(file, line);',
    '  }',
    '  return real(file, mode);',
    '};',
  ].join('\n'));
  world.env.NODE_OPTIONS = `--import ${world.path('late.mjs')}`;
}

// Critério 1: o processo 1 e a variável são os dois sinais, e nenhum outro conta.

test('issue 67, parte 2, critério 1: isBoxed é true com o processo 1 bwrap ou SANDBOX_RUNTIME=1, e false no resto', (t) => {
  const world = new World(t);
  fs.writeFileSync(world.path('bwrap-comm'), 'bwrap\n');
  fs.writeFileSync(world.path('systemd-comm'), 'systemd\n');
  fs.writeFileSync(world.path('bwrap-x-comm'), 'bwrap-x\n');
  const bwrap = world.path('bwrap-comm');
  const systemd = world.path('systemd-comm');
  const missing = world.path('nao-existe');
  const cases: [string, string, NodeJS.ProcessEnv, boolean][] = [
    ['processo 1 bwrap', bwrap, {}, true],
    ['variável 1, com outro processo 1', systemd, { SANDBOX_RUNTIME: '1' }, true],
    ['variável 1, sem como ler o processo 1', missing, { SANDBOX_RUNTIME: '1' }, true],
    ['processo 1 comum', systemd, {}, false],
    ['nome que só começa por bwrap', world.path('bwrap-x-comm'), {}, false],
    ['sem como ler o processo 1', missing, {}, false],
    ['variável 0', systemd, { SANDBOX_RUNTIME: '0' }, false],
    ['variável vazia', systemd, { SANDBOX_RUNTIME: '' }, false],
    ['variável true', systemd, { SANDBOX_RUNTIME: 'true' }, false],
  ];
  for (const [label, comm, env, expected] of cases) assert.equal(isBoxed(comm, env), expected, label);
});

test('issue 67, parte 2, critério 1: numa caixa de verdade do bwrap, pending --json diz boxed e avisa; fora dela, não. Não roda na caixa da prova: lá o bwrap não abre outro, e o teste falha por isso', (t) => {
  const world = build(t, 'waiting');
  // Com `--unshare-pid` o processo 1 do isolamento é o `bwrap`, como em boxed-reading.test.ts.
  const inside = spawnSync('bwrap', ['--bind', '/', '/', '--dev', '/dev', '--unshare-pid', '--proc', '/proc', '--die-with-parent', process.execPath, CLI, 'pending', '--json'], {
    cwd: world.home, env: world.env, encoding: 'utf8',
  });
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal(JSON.parse(inside.stdout).boxed, true);
  assert.equal(inside.stderr, `${BOX_WARNING}\n`);
  const outside = world.cli('pending', '--json');
  assert.equal(JSON.parse(outside.out).boxed, inBox(world.env));
  assert.equal(outside.err, warned(world, false));
});

test('issue 67, parte 2, critério 1: pending --json diz boxed true com SANDBOX_RUNTIME=1, e a saída é a mesma; a primeira linha e o aviso também', (t) => {
  const plain = build(t, 'waiting');
  const boxed = build(t, 'waiting');
  const a = run(plain, false, 'pending', '--json');
  const b = run(boxed, true, 'pending', '--json');
  assert.equal(b.code, 0);
  assert.equal(JSON.parse(b.out).boxed, true);
  assert.equal(JSON.parse(a.out).boxed, inBox(plain.env));
  // Cada mundo tem a sua pasta temporária: a pasta, e a espera que passa, não contam.
  const strip = (text: string, home: string): unknown => {
    const { boxed: _, ...rest } = JSON.parse(text.replaceAll(home, '<casa>'));
    for (const item of rest.items) delete item.waiting_seconds;
    return rest;
  };
  assert.deepEqual(strip(b.out, boxed.home), strip(a.out, plain.home));
  assert.equal(b.err, `${BOX_WARNING}\n`);
  assert.equal(a.err, warned(plain, false));
  const text = run(boxed, true, 'pending');
  assert.equal(text.out.split('\n')[0], '1 item espera você');
  assert.equal(text.err, `${BOX_WARNING}\n`);
  assert.equal(text.code, 0);
});

// Critério 2: o aviso sai só em `pending`, `answer` e `resume` aceitos.

test('issue 67, parte 2, critério 2: answer approved aceito com SANDBOX_RUNTIME=1 dá o aviso, e grava o mesmo evento', (t) => {
  const plain = build(t, 'waiting');
  const boxed = build(t, 'waiting');
  const a = run(plain, false, 'answer', ID, 'approved');
  const b = run(boxed, true, 'answer', ID, 'approved');
  assert.deepEqual([b.code, b.out], [0, `resposta gravada; a execução ${ID} continua\n`]);
  assert.deepEqual([a.code, a.out], [0, `resposta gravada; a execução ${ID} continua\n`]);
  assert.equal(b.err, `${BOX_WARNING}\n`);
  assert.equal(a.err, warned(plain, false));
  assert.deepEqual(firstNew(boxed, 2), firstNew(plain, 2));
});

test('issue 67, parte 2, critério 2: answer cancel aceito com SANDBOX_RUNTIME=1 dá o aviso, qualquer que seja a resposta', (t) => {
  const plain = build(t, 'waiting');
  const boxed = build(t, 'waiting');
  const a = run(plain, false, 'answer', ID, 'cancel');
  const b = run(boxed, true, 'answer', ID, 'cancel');
  assert.deepEqual([b.code, b.out], [0, `resposta gravada; a execução ${ID} continua\n`]);
  assert.equal(b.err, `${BOX_WARNING}\n`);
  assert.equal(a.err, warned(plain, false));
  assert.deepEqual(firstNew(boxed, 2), firstNew(plain, 2));
});

test('issue 67, parte 2, critério 2: answer change_ticket aceito com SANDBOX_RUNTIME=1 dá o aviso, com o ticket mudado', (t) => {
  const world = build(t, 'waiting');
  fs.writeFileSync(world.path('fonte.md'), ticket());
  const result = run(world, true, 'answer', ID, 'change_ticket');
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, `${BOX_WARNING}\n`);
});

test('issue 67, parte 2, critério 2: resume aceito numa falhada, com SANDBOX_RUNTIME=1, dá o aviso e grava o mesmo evento', (t) => {
  const plain = build(t, 'failed');
  const boxed = build(t, 'failed');
  const a = run(plain, false, 'resume', ID);
  const b = run(boxed, true, 'resume', ID);
  assert.deepEqual([b.code, b.out], [0, `a execução ${ID} foi retomada\n`]);
  assert.equal(b.err, `${BOX_WARNING}\n`);
  assert.equal(a.err, warned(plain, false));
  assert.deepEqual(firstNew(boxed, 5), firstNew(plain, 5));
  assert.equal(eventsOf(boxed)[5]!.type, 'resumed');
});

test('issue 67, parte 2, critério 2: resume --now numa execução que espera outra, com SANDBOX_RUNTIME=1, dá o aviso e grava o mesmo evento', (t) => {
  const plain = build(t, 'dependent', { on: [{ issue: '#25' }] });
  const boxed = build(t, 'dependent', { on: [{ issue: '#25' }] });
  const a = run(plain, false, 'resume', ID, '--now');
  const b = run(boxed, true, 'resume', ID, '--now');
  assert.deepEqual([b.code, b.out], [0, `a execução ${ID} vai seguir sem esperar #25\n`]);
  assert.equal(b.err, `${BOX_WARNING}\n`);
  assert.equal(a.err, warned(plain, false));
  assert.deepEqual(firstNew(boxed, 4), firstNew(plain, 4));
});

test('issue 67, parte 2, critério 2: resume --now atendido por outro condutor dá o aviso, mesmo que a execução já tenha seguido', (t) => {
  const world = build(t, 'dependent', { on: [{ issue: '#25' }] });
  const { base } = eventsOf(world)[0]!;
  hookEvents(world, { v: 1, seq: 5, at: stamp(5), type: 'wait_over', step: 'implement', how: 'ready', on: [{ issue: '#25' }], base, found: {} });
  const result = run(world, true, 'resume', ID, '--now', '--seen', '4');
  delete world.env.NODE_OPTIONS;
  assert.deepEqual([result.code, result.out], [0, `a execução ${ID} vai seguir sem esperar #25\n`]);
  assert.equal(result.err, `${BOX_WARNING}\n`, 'com a variável, o aviso sai mesmo quando outro condutor gravou o fim da espera');
});

test('issue 67, parte 2, critério 2: resume --now que ninguém atendeu sai com 1, sem o aviso, com e sem a variável', async (t) => {
  for (const boxed of [false, true]) {
    const world = build(t, 'dependent', { on: [{ issue: '#25' }] });
    // Um relógio só do programa: 5 s do Ovenbird passam em 5 ms de teste. O teste não lê a hora.
    fs.writeFileSync(world.path('clock.mjs'), 'const real = performance.now.bind(performance); performance.now = () => real() * 1000;');
    world.env.NODE_OPTIONS = `--import ${world.path('clock.mjs')}`;
    const lock = world.runPath(ID, 'lock');
    // O condutor que segura a trava: com `-F` o `flock` vira o próprio `sleep`, e encerrar um encerra o outro.
    const holder: ChildProcess = spawn('flock', ['-F', lock, 'sleep', '60'], { stdio: 'ignore' });
    try {
      await until(() => isLocked(lock));
      const result = run(world, boxed, 'resume', ID, '--now');
      assert.equal(result.code, 1, result.err);
      assert.match(result.err, /o condutor não atendeu em 5 segundos/);
      assert.doesNotMatch(result.err, /caixa/);
    } finally {
      holder.kill('SIGKILL');
      delete world.env.NODE_OPTIONS;
    }
  }
});

// Recusas: a mesma saída com e sem a variável, e nenhuma palavra sobre a caixa.

test('issue 67, parte 2, critério 2: as recusas de answer e resume com SANDBOX_RUNTIME=1 saem como sem ela', (t) => {
  const cases: [string, Kind, string[]][] = [
    ['answer talvez', 'waiting', ['answer', ID, 'talvez']],
    ['resume numa que espera a pessoa', 'waiting', ['resume', ID]],
    ['answer numa entregue', 'delivered', ['answer', ID, 'approved']],
    ['answer numa que não existe', 'waiting', ['answer', 'bbbbbb', 'approved']],
  ];
  for (const [label, kind, args] of cases) {
    const plain = build(t, kind);
    const boxed = build(t, kind);
    const a = run(plain, false, ...args);
    const b = run(boxed, true, ...args);
    assert.notEqual(b.code, 0, label);
    assert.deepEqual([b.code, b.out, b.err], [a.code, a.out, a.err], label);
    assert.doesNotMatch(b.err, /caixa/, label);
  }
});

test('issue 67, parte 2, critério 2: pending com argumento errado sai com 2, igual com SANDBOX_RUNTIME=1, sem o aviso', (t) => {
  const plain = build(t, 'waiting');
  const boxed = build(t, 'waiting');
  const a = run(plain, false, 'pending', 'x');
  const b = run(boxed, true, 'pending', 'x');
  assert.equal(b.code, 2);
  assert.deepEqual([b.code, b.out, b.err], [a.code, a.out, a.err]);
  assert.doesNotMatch(b.err, /caixa/);
});

test('issue 67, parte 2, critério 2: answer approved com o ticket mudado sai com 1 depois da trava, sem o aviso e sem gravar nada', (t) => {
  for (const boxed of [false, true]) {
    const world = build(t, 'waiting');
    fs.writeFileSync(world.path('fonte.md'), '# Outra 2\n');
    const result = run(world, boxed, 'answer', ID, 'approved');
    assert.equal(result.code, 1);
    assert.match(result.err, /^o ticket mudou depois da versão 1/);
    assert.doesNotMatch(result.err, /caixa/);
    assert.equal(eventsOf(world).length, 2);
  }
});

// Os outros comandos nunca trazem o aviso, nem com a variável.

test('issue 67, parte 2, critério 2: status, stats e review saem sem aviso, com SANDBOX_RUNTIME=1', (t) => {
  const delivered = build(t, 'delivered');
  for (const args of [['status', ID], ['status', '--json'], ['stats'], ['review', ID, 'recusaria', 'motivo']]) {
    const result = run(delivered, true, ...args);
    assert.deepEqual([result.code, result.err], [0, ''], args.join(' '));
  }
});

test('issue 67, parte 2, critério 2: cancel com SANDBOX_RUNTIME=1 numa execução que espera não traz o aviso', (t) => {
  const world = build(t, 'waiting');
  const result = run(world, true, 'cancel', ID);
  assert.deepEqual([result.code, result.err], [0, '']);
});

// Critério 2, o `reprove`: aceito com a variável, não traz o aviso.

/** Uma entrega à mão, como a de `Bench.delivery` em reprove.test.ts: a branch `fix/x` mexe em `a.txt`, e a `main` andou em `b.txt`. */
function deliveredRepo(t: TestContext): World {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  delete world.env.SANDBOX_RUNTIME;
  const repo = world.path('repo');
  git(world, repo, 'init', '-q', '-b', 'main');
  commit(world, { 'a.txt': 'a\n', 'b.txt': 'b\n' });
  const base = git(world, repo, 'rev-parse', 'HEAD');
  git(world, repo, 'checkout', '-q', '-b', 'fix/x');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a2\n');
  git(world, repo, 'commit', '-q', '-am', 'muda a');
  const commitX = git(world, repo, 'rev-parse', 'HEAD');
  git(world, repo, 'checkout', '-q', 'main');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'b2\n');
  git(world, repo, 'commit', '-q', '-am', 'muda b');
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(DELIVER_FLOW));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow/flow.json' }));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(world.path('fonte.md'), TICKET);
  const events: Body[] = [
    { type: 'run_created', project: 'loja', flow: 'f', base, from: 'refs/heads/main', ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: world.path('fonte.md') } },
    { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
    { type: 'step_started', step: 'deliver', visit: 1, interrupted: false, tree: 'T1' },
    { type: 'branching', step: 'deliver', branch: 'fix/x', commit: commitX, base },
    { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: 'fix/x', commit: commitX, base, from: 'refs/heads/main', attention: [] } } },
    { type: 'ended', state: 'delivered', changes: 'saved' },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((body, index) => JSON.stringify({ v: 1, seq: index + 1, at: stamp(index + 1), ...body }) + '\n').join(''));
  return world;
}

const DELIVER_FLOW = {
  version: 1,
  flow: 'f',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'deliver', change_ticket: 'approve', cancel: 'cancelled' } },
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered', base_changed: 'approve', conflict: 'approve' } },
  },
};

test('issue 67, parte 2, critério 2: reprove aceito com SANDBOX_RUNTIME=1 dá código 0, sem saída de erro, e grava reopened', (t) => {
  const world = deliveredRepo(t);
  const result = run(world, true, 'reprove', ID);
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, '', 'o reprove não traz o aviso, nem numa caixa');
  assert.ok(eventsOf(world).some((event) => event.type === 'reopened'), 'o registro guarda a nova prova');
});
