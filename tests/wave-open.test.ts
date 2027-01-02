import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, type TestContext } from 'node:test';
import { acquireLock } from '../src/system/lock.ts';
import { findOnPath } from '../src/system/sandbox.ts';
import { sha256 } from '../src/system/text.ts';
import { ALONE, commit, ticket } from './tickets.ts';
import { until, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const WAVE = pathToFileURL(path.join(ROOT, 'src', 'wave', 'index.ts')).href;
const WAVE_FLOW = path.join(ROOT, 'examples', 'entrega', 'flow', 'flow.json');
const REAL_GIT = findOnPath('git')!;

const APPROVED = '**Approved**: 2026-12-30 - user: "pode"';
const SPEC = ['# Loja', '', APPROVED, '', '## Criteria', '', '1. um', '2. dois', ''].join('\n');
const TICKET = `${ticket({ delivery: '- title: x\n- changes: x\n- check: x' })}\n## Scope\n\n- files: docs/spec.md\n- risk: none\n`;

/** O programa que a prova roda: abre a onda, e com a trava ainda presa diz o `status` dela. */
const PROGRAM = `import { openWave, waveStatus } from ${JSON.stringify(WAVE)};
try {
  const { lock, ...opened } = await openWave(process.argv[2]);
  process.stdout.write(JSON.stringify({ ok: opened, status: waveStatus(opened.id) }));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: error.message }));
}
`;

/** O mesmo programa, com `fsync` da pasta `waves/` trocado por uma falha: acontece depois de a branch ser criada. */
const FAIL_PROGRAM = `import fs from 'node:fs';
const fsync = fs.fsyncSync;
fs.fsyncSync = (fd) => {
  if (fs.readlinkSync(\`/proc/self/fd/\${fd}\`).endsWith('/waves')) throw new Error('disco cheio');
  return fsync(fd);
};
${PROGRAM}`;

type Opened = { id: string; name: string; branch: string; issues: number; warnings: string[]; dir: string };
type Run = { ok?: Opened; status?: string[]; error?: string };

function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
}

/** Um mundo com o repositório (a spec no commit, na `main`), o projeto `cfg/project.json` e a onda `onda.json` com duas issues. */
function world(t: TestContext, spec = SPEC): World {
  const mundo = new World(t);
  commit(mundo, { 'docs/spec.md': spec, 'a.txt': 'a\n' });
  execFileSync('git', ['branch', '-M', 'main'], { cwd: mundo.path('repo'), env: mundo.env });
  write(mundo.path('cfg/project.json'), { version: 1, name: 'loja', repository: mundo.path('repo'), flow: 'flow.json', wave: { flow: WAVE_FLOW } });
  write(mundo.path('onda.json'), {
    version: 1,
    name: 'n',
    project: 'cfg/project.json',
    spec: 'docs/spec.md',
    issues: [
      { issue: '#46', criteria: [1], ticket: '46.md' },
      { issue: '#47', criteria: [2], after: ['#46'], ticket: '47.md' },
    ],
  });
  write(mundo.path('46.md'), TICKET);
  write(mundo.path('47.md'), TICKET);
  write(mundo.path('abrir.mjs'), PROGRAM);
  return mundo;
}

/** Abre a onda com o programa, a partir da pasta pessoal do mundo. */
function open(mundo: World, file = 'onda.json', program = 'abrir.mjs'): Run {
  const result = spawnSync(process.execPath, [mundo.path(program), file], { cwd: mundo.path(''), env: mundo.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Run;
}

/** Roda o git no repositório do mundo, e devolve a saída sem o fim de linha. */
function git(mundo: World, ...args: string[]): string {
  return execFileSync('git', args, { cwd: mundo.path('repo'), env: mundo.env, encoding: 'utf8' }).trim();
}

/** Grava todo o repositório num commit novo na branch atual, mesmo sem mudança. */
function save(mundo: World, message: string): void {
  const run = (...args: string[]): void => {
    execFileSync('git', [...ALONE, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: mundo.path('repo'), env: mundo.env });
  };
  run('add', '-A');
  run('commit', '-q', '--allow-empty', '-m', message);
}

/** As refs do repositório, uma por linha, como `git for-each-ref` as mostra. */
function refs(mundo: World): string {
  return git(mundo, 'for-each-ref', '--format=%(refname) %(objectname)');
}

/** Regrava um JSON do mundo com os campos de `extra` trocados. */
function change(mundo: World, file: string, extra: object): void {
  write(mundo.path(file), { ...JSON.parse(fs.readFileSync(mundo.path(file), 'utf8')), ...extra });
}

/** Os nomes de `waves/`, rascunhos que começam com ponto inclusive, em ordem. */
function waves(mundo: World): string[] {
  const root = mundo.path('.local/state/ovenbird/waves');
  return fs.existsSync(root) ? fs.readdirSync(root).sort() : [];
}

/** O primeiro evento de `events.jsonl`, como foi gravado. */
function firstEvent(dir: string): Record<string, unknown> {
  const [first] = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n');
  return JSON.parse(first!) as Record<string, unknown>;
}

/** Abre a onda num processo que começa agora, sem esperar: a saída dele é lida quando termina. */
function openLater(mundo: World, file: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [mundo.path('abrir.mjs'), file], { cwd: mundo.path(''), env: mundo.env });
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(out) as Run) : reject(new Error(`saiu com ${String(code)}`))));
  });
}

/** Prende a trava das ondas deste repositório, como `oneWaveAtATime` a prende: as aberturas que vierem ficam à espera. */
function holdWaveLock(mundo: World): number {
  const locks = mundo.path('.local/state/ovenbird/locks');
  fs.mkdirSync(locks, { recursive: true });
  const fd = acquireLock(path.join(locks, `waves-${sha256(fs.realpathSync(mundo.path('repo/.git'))).slice(0, 16)}`));
  assert.notEqual(fd, undefined);
  return fd!;
}

/**
 * Espera as aberturas chegarem à trava. Se uma delas termina antes, ela não esperou a trava, e o teste falha: é isso que
 * prova que a mudança feita depois acontece com a abertura já conferida e parada na fila.
 */
async function atLock(mundo: World, runs: Promise<Run>[]): Promise<void> {
  let done = false;
  for (const run of runs) run.then(() => (done = true), () => (done = true));
  await until(() => done || mundo.processes('flock 3').length >= runs.length);
  assert.equal(done, false, 'uma abertura terminou sem esperar a trava');
}

/** Um git de mentira em `bin/`, que roda antes de cada chamada do git: o corpo decide o que faz. */
function fakeGit(mundo: World, body: string): void {
  fs.writeFileSync(mundo.path('bin', 'git'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

function branchExists(mundo: World, branch: string): boolean {
  return spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: mundo.path('repo'), env: mundo.env }).status === 0;
}

test('issue 115, parte 10, critério 1: abrir copia o conferido, cria a branch no commit de partida e grava o começo', (t) => {
  const mundo = world(t);
  const main = git(mundo, 'rev-parse', 'main');
  const run = open(mundo);
  assert.equal(run.error, undefined);
  const { id, name, branch, issues, warnings, dir } = run.ok!;
  assert.deepEqual([name, branch, issues, warnings], ['n', 'onda/n', 2, []]);
  assert.equal(dir, mundo.path(`.local/state/ovenbird/waves/${id}`));
  assert.deepEqual(waves(mundo), [id]);
  assert.equal(git(mundo, 'rev-parse', 'onda/n'), main);
  // A pasta aberta no repositório, o índice e o HEAD continuam como estavam.
  assert.equal(git(mundo, 'status', '--porcelain', '--', 'docs', 'a.txt'), '');
  const files = fs.readdirSync(dir, { recursive: true }).map(String).sort();
  assert.deepEqual(files, ['events.jsonl', 'lock', 'spec.md', 'tickets', 'tickets/46.md', 'tickets/47.md', 'wave.json']);
  // A cópia é a do texto conferido, mesmo que o arquivo mude depois da abertura.
  const spec = fs.readFileSync(path.join(dir, 'spec.md'));
  assert.ok(spec.equals(execFileSync('git', ['show', 'main:docs/spec.md'], { cwd: mundo.path('repo'), env: mundo.env })));
  write(mundo.path('46.md'), 'outro');
  write(mundo.path('repo/docs/spec.md'), 'outro');
  assert.ok(fs.readFileSync(path.join(dir, 'tickets/46.md')).equals(Buffer.from(TICKET)));
  assert.ok(fs.readFileSync(path.join(dir, 'spec.md')).equals(spec));
  // `wave.json` leva o caminho inteiro do projeto e o ticket de cada issue na pasta da onda.
  const waveJson = JSON.parse(fs.readFileSync(path.join(dir, 'wave.json'), 'utf8'));
  assert.equal(waveJson.project, mundo.path('cfg/project.json'));
  assert.deepEqual(waveJson.issues.map((item: { ticket: string }) => item.ticket), ['tickets/46.md', 'tickets/47.md']);
  // O primeiro evento é o começo da onda, com a partida e o que foi copiado.
  const [first, ...rest] = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter((line) => line !== '');
  assert.equal(rest.length, 0);
  const event = JSON.parse(first!);
  delete event.at;
  assert.deepEqual(event, {
    v: 1,
    seq: 1,
    type: 'wave_started',
    name: 'n',
    project: 'loja',
    repository: mundo.path('repo'),
    spec: 'docs/spec.md',
    base: main,
    from: 'refs/heads/main',
    branch: 'onda/n',
    issues: [{ issue: '#46', criteria: [1] }, { issue: '#47', criteria: [2], after: ['#46'] }],
  });
  // A onda aberta aparece no `status`, com a trava ainda presa pelo processo que a abriu.
  assert.equal(run.status?.[0], `onda n (${id}): running`);
});

test('issue 115, parte 10, critério 1: um ticket com quebra \\r\\n e uma spec com BOM vão para a cópia byte a byte', (t) => {
  const spec = `\uFEFF${SPEC}`;
  const mundo = world(t, spec);
  write(mundo.path('46.md'), Buffer.from(TICKET.replace(/\n/g, '\r\n')));
  const run = open(mundo);
  assert.equal(run.error, undefined);
  const dir = run.ok!.dir;
  assert.ok(fs.readFileSync(path.join(dir, 'spec.md')).equals(Buffer.from(spec)));
  assert.ok(fs.readFileSync(path.join(dir, 'tickets/46.md')).equals(Buffer.from(TICKET.replace(/\n/g, '\r\n'))));
});

test('issue 115, parte 10, critério 1: uma spec com o byte 0xE9 vai para a cópia igual, sem trocar nada', (t) => {
  const mundo = world(t);
  const spec = Buffer.concat([Buffer.from(SPEC), Buffer.from([0xe9, 0x0a])]);
  write(mundo.path('repo/docs/spec.md'), spec);
  save(mundo, 'spec com byte inválido');
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.ok(fs.readFileSync(path.join(run.ok!.dir, 'spec.md')).equals(spec));
});

test('issue 115, parte 10, critério 1: a spec mudada na pasta, sem commit, não entra: a cópia é a do commit, e o git fica como estava', (t) => {
  const mundo = world(t);
  const gitDir = mundo.path('repo/.git');
  const indexBefore = fs.readFileSync(path.join(gitDir, 'index'));
  const headBefore = git(mundo, 'symbolic-ref', 'HEAD');
  const refsBefore = refs(mundo);
  const main = git(mundo, 'rev-parse', 'main');
  write(mundo.path('repo/docs/spec.md'), 'outro');
  const run = open(mundo);
  assert.equal(run.error, undefined);
  // Lê o índice antes de qualquer `git status`, que poderia reescrevê-lo.
  assert.ok(fs.readFileSync(path.join(gitDir, 'index')).equals(indexBefore));
  assert.equal(git(mundo, 'symbolic-ref', 'HEAD'), headBefore);
  assert.equal(refs(mundo).split('\n').filter((line) => !line.startsWith('refs/heads/onda/n ')).join('\n'), refsBefore);
  assert.equal(refs(mundo).split('\n').filter((line) => line.startsWith('refs/heads/onda/n ')).join('\n'), `refs/heads/onda/n ${main}`);
  assert.equal(fs.readFileSync(mundo.path('repo/docs/spec.md'), 'utf8'), 'outro');
  assert.ok(fs.readFileSync(path.join(run.ok!.dir, 'spec.md')).equals(execFileSync('git', ['show', 'main:docs/spec.md'], { cwd: mundo.path('repo'), env: mundo.env })));
});

test('issue 115, parte 10, critério 1: uma issue com allows leva o allows ao começo e ao wave.json', (t) => {
  const mundo = world(t);
  change(mundo, 'onda.json', {
    issues: [
      { issue: '#46', criteria: [1], allows: ['dados'], ticket: '46.md' },
      { issue: '#47', criteria: [2], after: ['#46'], ticket: '47.md' },
    ],
  });
  const run = open(mundo);
  assert.equal(run.error, undefined);
  const dir = run.ok!.dir;
  assert.deepEqual((firstEvent(dir) as { issues: unknown[] }).issues[0], { issue: '#46', criteria: [1], allows: ['dados'] });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'wave.json'), 'utf8')).issues[0].allows, ['dados']);
});

test('issue 115, parte 10, critério 1: com base em outra branch, a onda parte do commit dela, e a spec é a dessa branch', (t) => {
  const mundo = world(t);
  git(mundo, 'checkout', '-q', '-b', 'trunk');
  write(mundo.path('repo/docs/spec.md'), `${SPEC}3. tres\n`);
  save(mundo, 'trunk');
  const trunk = git(mundo, 'rev-parse', 'trunk');
  git(mundo, 'checkout', '-q', 'main');
  const main = git(mundo, 'rev-parse', 'main');
  assert.notEqual(trunk, main);
  change(mundo, 'cfg/project.json', { base: 'trunk' });
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.equal(git(mundo, 'rev-parse', 'onda/n'), trunk);
  const event = firstEvent(run.ok!.dir);
  assert.equal(event.base, trunk);
  assert.equal(event.from, 'refs/heads/trunk');
  assert.ok(fs.readFileSync(path.join(run.ok!.dir, 'spec.md')).equals(execFileSync('git', ['show', 'trunk:docs/spec.md'], { cwd: mundo.path('repo'), env: mundo.env })));
});

test('issue 115, parte 10, critério 2: sem branch de partida (HEAD solto), recusa sem deixar pasta nem branch', (t) => {
  const mundo = world(t);
  git(mundo, 'checkout', '-q', '--detach');
  const run = open(mundo);
  assert.equal(run.error, 'a onda precisa partir de uma branch, e HEAD não é uma');
  assert.deepEqual(waves(mundo), []);
  assert.equal(branchExists(mundo, 'onda/n'), false);
});

test('issue 115, parte 10, critério 2: uma base que é tag, e não branch, recusa como o HEAD solto', (t) => {
  const mundo = world(t);
  git(mundo, 'tag', 'v1');
  change(mundo, 'cfg/project.json', { base: 'v1' });
  const run = open(mundo);
  assert.equal(run.error, 'a onda precisa partir de uma branch, e v1 não é uma');
  assert.deepEqual(waves(mundo), []);
  assert.equal(branchExists(mundo, 'onda/n'), false);
});

test('issue 115, parte 10, critério 2: um machine.json errado vem antes de tudo, e nada é criado', (t) => {
  const mundo = world(t);
  change(mundo, 'onda.json', { name: 'N' });
  write(mundo.path('.config/ovenbird/machine.json'), '{');
  const expected = mundo.cli('run', 'cfg/project.json', '46.md');
  assert.notEqual(expected.code, 0);
  const run = open(mundo);
  assert.equal(run.error, expected.err.replace(/\n$/, ''));
  assert.deepEqual(waves(mundo), []);
  assert.equal(branchExists(mundo, 'onda/n'), false);
});

/** Cada recusa de `wave check`, com a mudança que a causa. A abertura tem de recusar com o mesmo texto, sem deixar nada. */
const REFUSALS: { name: string; file?: string; edit: (mundo: World) => void }[] = [
  { name: 'arquivo que não existe', file: 'nao-existe.json', edit: () => {} },
  { name: 'formato errado', edit: (m) => change(m, 'onda.json', { name: 'N' }) },
  {
    name: '#46 e #47 esperando uma pela outra',
    edit: (m) => change(m, 'onda.json', {
      issues: [
        { issue: '#46', criteria: [1], after: ['#47'], ticket: '46.md' },
        { issue: '#47', criteria: [2], after: ['#46'], ticket: '47.md' },
      ],
    }),
  },
  { name: 'projeto sem configuração', edit: (m) => change(m, 'onda.json', { project: 'outro' }) },
  {
    name: 'critério 99, que a spec não tem',
    edit: (m) => change(m, 'onda.json', {
      issues: [
        { issue: '#46', criteria: [99], ticket: '46.md' },
        { issue: '#47', criteria: [2], after: ['#46'], ticket: '47.md' },
      ],
    }),
  },
  {
    name: 'spec sem aprovação no commit',
    edit: (m) => {
      write(m.path('repo/docs/spec.md'), SPEC.replace(`${APPROVED}\n\n`, ''));
      save(m, 'sem aprovação');
    },
  },
  {
    name: 'projeto sem wave',
    edit: (m) => {
      const project = JSON.parse(fs.readFileSync(m.path('cfg/project.json'), 'utf8')) as Record<string, unknown>;
      delete project.wave;
      write(m.path('cfg/project.json'), project);
    },
  },
  { name: 'ticket vazio', edit: (m) => write(m.path('46.md'), '') },
  { name: 'branch onda', edit: (m) => git(m, 'update-ref', 'refs/heads/onda', git(m, 'rev-parse', 'main')) },
  { name: 'branch onda/n', edit: (m) => git(m, 'update-ref', 'refs/heads/onda/n', git(m, 'rev-parse', 'main')) },
];

for (const { name, file = 'onda.json', edit } of REFUSALS) {
  test(`issue 115, parte 10, critério 2: recusa como wave check: ${name}`, (t) => {
    const mundo = world(t);
    edit(mundo);
    const check = mundo.cli('wave', 'check', file);
    assert.equal(check.code, 1, check.out);
    const before = refs(mundo);
    const run = open(mundo, file);
    assert.equal(run.error, check.err.replace(/\n$/, ''));
    assert.equal(fs.existsSync(mundo.path('.local/state/ovenbird/waves')), false);
    assert.equal(refs(mundo), before);
  });
}

test('issue 115, parte 10, critério 2: com outra onda aberta no mesmo repositório, recusa sem deixar pasta nem branch', (t) => {
  const mundo = world(t);
  const first = open(mundo).ok!;
  // A primeira não tem quem a conduza: a trava dela já foi solta, e o `status` mostra que ela ficou parada.
  const status = mundo.cli('wave', 'status', first.id);
  assert.equal(status.code, 0, status.err);
  assert.equal(status.out.split('\n')[0], `onda n (${first.id}): failed (interrupted)`);
  change(mundo, 'onda.json', { name: 'm' });
  const run = open(mundo);
  assert.equal(run.error, `a onda n (${first.id}) ainda está aberta em ${mundo.path('repo')}; só pode haver uma por vez`);
  assert.deepEqual(waves(mundo), [first.id]);
  assert.equal(branchExists(mundo, 'onda/m'), false);
});

test('issue 115, parte 10, critério 2: com o mesmo nome, quem recusa é a branch que já existe', (t) => {
  const mundo = world(t);
  const first = open(mundo).ok!;
  const run = open(mundo);
  assert.equal(run.error, `já existe a branch onda/n em ${mundo.path('repo')}; troque o nome da onda`);
  assert.deepEqual(waves(mundo), [first.id]);
});

test('issue 115, parte 10, critério 2: uma onda já encerrada não conta como aberta', (t) => {
  const mundo = world(t);
  const first = open(mundo).ok!;
  const file = path.join(first.dir, 'events.jsonl');
  fs.appendFileSync(file, `${JSON.stringify({ v: 1, seq: 2, at: '2027-01-02T10:00:00.000Z', type: 'wave_ended', state: 'cancelled' })}\n`);
  change(mundo, 'onda.json', { name: 'm' });
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.equal(run.ok!.branch, 'onda/m');
  assert.equal(branchExists(mundo, 'onda/m'), true);
});

test('issue 115, parte 10, critério 2: uma falha depois de criar a branch não deixa pasta nem branch, e sai o erro da falha', (t) => {
  const mundo = world(t);
  write(mundo.path('falha.mjs'), FAIL_PROGRAM);
  const run = open(mundo, 'onda.json', 'falha.mjs');
  assert.equal(run.error, 'disco cheio');
  assert.deepEqual(waves(mundo), []);
  assert.equal(branchExists(mundo, 'onda/n'), false);
});

test('issue 115, parte 10, critério 2: a segunda abertura espera a vez, e é recusada pela branch onda/n que apareceu', async (t) => {
  const mundo = world(t);
  const before = refs(mundo);
  const main = git(mundo, 'rev-parse', 'main');
  const held = holdWaveLock(mundo);
  const second = openLater(mundo, 'onda.json');
  await atLock(mundo, [second]);
  git(mundo, 'update-ref', 'refs/heads/onda/n', main);
  fs.closeSync(held);
  const run = await second;
  assert.equal(run.error, `já existe a branch onda/n em ${mundo.path('repo')}; troque o nome da onda`);
  assert.deepEqual(waves(mundo), []);
  assert.deepEqual(refs(mundo).split('\n').sort(), [...before.split('\n'), `refs/heads/onda/n ${main}`].sort());
});

test('issue 115, parte 10, critério 2: a segunda abertura espera a vez, e é recusada pela branch onda que apareceu', async (t) => {
  const mundo = world(t);
  const before = refs(mundo);
  const main = git(mundo, 'rev-parse', 'main');
  const held = holdWaveLock(mundo);
  const second = openLater(mundo, 'onda.json');
  await atLock(mundo, [second]);
  git(mundo, 'update-ref', 'refs/heads/onda', main);
  fs.closeSync(held);
  const run = await second;
  assert.equal(run.error, `já existe uma branch chamada onda em ${mundo.path('repo')}, e o git não aceita outra que comece por onda/; troque o nome dela`);
  assert.deepEqual(waves(mundo), []);
  assert.deepEqual(refs(mundo).split('\n').sort(), [...before.split('\n'), `refs/heads/onda ${main}`].sort());
});

test('issue 115, parte 10, critério 2: duas aberturas com o mesmo nome, ao mesmo tempo, só uma abre', async (t) => {
  const mundo = world(t);
  const held = holdWaveLock(mundo);
  const first = openLater(mundo, 'onda.json');
  const second = openLater(mundo, 'onda.json');
  await atLock(mundo, [first, second]);
  fs.closeSync(held);
  const runs = await Promise.all([first, second]);
  const opened = runs.filter((run) => run.ok !== undefined);
  const refused = runs.filter((run) => run.error !== undefined);
  assert.equal(opened.length, 1);
  assert.equal(refused.length, 1);
  assert.equal(refused[0]!.error, `já existe a branch onda/n em ${mundo.path('repo')}; troque o nome da onda`);
  assert.deepEqual(waves(mundo), [opened[0]!.ok!.id]);
  assert.equal(branchExists(mundo, 'onda/n'), true);
});

test('issue 115, parte 10, critério 2: duas aberturas com nomes diferentes, ao mesmo tempo, só uma abre', async (t) => {
  const mundo = world(t);
  write(mundo.path('onda-m.json'), { ...JSON.parse(fs.readFileSync(mundo.path('onda.json'), 'utf8')), name: 'm' });
  const held = holdWaveLock(mundo);
  const first = openLater(mundo, 'onda.json');
  const second = openLater(mundo, 'onda-m.json');
  await atLock(mundo, [first, second]);
  fs.closeSync(held);
  const runs = await Promise.all([first, second]);
  const opened = runs.filter((run) => run.ok !== undefined);
  const refused = runs.filter((run) => run.error !== undefined);
  assert.equal(opened.length, 1);
  assert.equal(refused.length, 1);
  const one = opened[0]!.ok!;
  assert.equal(refused[0]!.error, `a onda ${one.name} (${one.id}) ainda está aberta em ${mundo.path('repo')}; só pode haver uma por vez`);
  assert.deepEqual(waves(mundo), [one.id]);
  assert.equal(branchExists(mundo, `onda/${one.name}`), true);
});

test('issue 115, parte 10, critério 2: a branch de partida que muda enquanto a onda espera recusa com o texto dela', async (t) => {
  const mundo = world(t);
  const first = open(mundo).ok!;
  change(mundo, 'onda.json', { name: 'm' });
  const held = holdWaveLock(mundo);
  const second = openLater(mundo, 'onda.json');
  await atLock(mundo, [second]);
  save(mundo, 'depois');
  fs.closeSync(held);
  const run = await second;
  assert.equal(run.error, 'a branch main mudou enquanto a onda era aberta; tente de novo');
  assert.deepEqual(waves(mundo), [first.id]);
  assert.equal(branchExists(mundo, 'onda/m'), false);
});

test('issue 115, parte 10, critério 1: um ticket trocado entre a conferência e a cópia não entra', async (t) => {
  const mundo = world(t);
  const held = holdWaveLock(mundo);
  const later = openLater(mundo, 'onda.json');
  await atLock(mundo, [later]);
  write(mundo.path('46.md'), 'outro');
  fs.closeSync(held);
  const run = await later;
  assert.equal(run.error, undefined);
  assert.ok(fs.readFileSync(path.join(run.ok!.dir, 'tickets/46.md')).equals(Buffer.from(TICKET)));
});

test('issue 115, parte 10, critério 2: uma branch que aparece na hora de criar é a recusa que vale, e a dela fica', (t) => {
  const mundo = world(t);
  const main = git(mundo, 'rev-parse', 'main');
  // Antes de `update-ref -m`, cria a branch no commit de partida: a criação que o motor faz depois perde a corrida.
  fakeGit(mundo, `if [ "$3" = update-ref ] && [ "$4" = -m ]; then
  '${REAL_GIT}' -C "$2" update-ref "$6" "$7" || exit 1
fi
exec '${REAL_GIT}' "$@"`);
  const run = open(mundo);
  assert.equal(run.error, `já existe a branch onda/n em ${mundo.path('repo')}; troque o nome da onda`);
  assert.deepEqual(waves(mundo), []);
  assert.equal(git(mundo, 'rev-parse', 'onda/n'), main);
});

test('issue 115, parte 10, critério 2: a branch que muda de commit logo depois de criada, com uma falha, não é apagada', (t) => {
  const mundo = world(t);
  const main = git(mundo, 'rev-parse', 'main');
  const other = execFileSync('git', [...ALONE, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit-tree', 'HEAD^{tree}', '-p', main, '-m', 'outro'], {
    cwd: mundo.path('repo'), env: mundo.env, encoding: 'utf8',
  }).trim();
  // Depois de criar a branch, ela vai para outro commit: a queda na pasta não pode apagá-la.
  fakeGit(mundo, `if [ "$3" = update-ref ] && [ "$4" = -m ]; then
  '${REAL_GIT}' "$@" || exit $?
  '${REAL_GIT}' -C "$2" update-ref "$6" '${other}'
  exit 0
fi
exec '${REAL_GIT}' "$@"`);
  write(mundo.path('falha.mjs'), FAIL_PROGRAM);
  const run = open(mundo, 'onda.json', 'falha.mjs');
  assert.equal(run.error, 'disco cheio');
  assert.deepEqual(waves(mundo), []);
  assert.equal(git(mundo, 'rev-parse', 'onda/n'), other);
});

test('issue 115, parte 10, critério 2: a mesma pasta do git por um link simbólico recusa, com o caminho que a primeira gravou', (t) => {
  const mundo = world(t);
  const first = open(mundo).ok!;
  fs.symlinkSync(mundo.path('repo'), mundo.path('link'));
  change(mundo, 'cfg/project.json', { repository: mundo.path('link') });
  change(mundo, 'onda.json', { name: 'm' });
  const run = open(mundo);
  assert.equal(run.error, `a onda n (${first.id}) ainda está aberta em ${mundo.path('repo')}; só pode haver uma por vez`);
  assert.deepEqual(waves(mundo), [first.id]);
  assert.equal(branchExists(mundo, 'onda/m'), false);
});

test('issue 115, parte 10, critério 2: o mesmo nome em outro repositório abre, sem aviso', (t) => {
  const mundo = world(t);
  fs.cpSync(mundo.path('repo'), mundo.path('outro'), { recursive: true });
  const first = open(mundo).ok!;
  change(mundo, 'cfg/project.json', { repository: mundo.path('outro') });
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.deepEqual(run.ok!.warnings, []);
  assert.deepEqual(waves(mundo), [first.id, run.ok!.id].sort());
});

test('issue 115, parte 10, critério 2: uma onda de outro repositório que já não existe não recusa', (t) => {
  const mundo = world(t);
  fs.cpSync(mundo.path('repo'), mundo.path('outro'), { recursive: true });
  change(mundo, 'cfg/project.json', { repository: mundo.path('outro') });
  open(mundo);
  fs.rmSync(mundo.path('outro'), { recursive: true, force: true });
  change(mundo, 'cfg/project.json', { repository: mundo.path('repo') });
  change(mundo, 'onda.json', { name: 'm' });
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.deepEqual(run.ok!.warnings, []);
  assert.equal(run.ok!.branch, 'onda/m');
});

test('issue 115, parte 10, critério 2: uma onda que não pode ser lida vira aviso, e não recusa', (t) => {
  const mundo = world(t);
  write(mundo.path('.local/state/ovenbird/waves/aaaaaa/events.jsonl'), 'x');
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.deepEqual(run.ok!.warnings, ['não consegui ler a onda aaaaaa, e não sei se ela ainda está aberta: events.jsonl não tem nenhum evento']);
});

test('issue 115, parte 10, critério 2: os avisos saem na ordem: os de wave check, depois as ondas ilegíveis por identificador', (t) => {
  const mundo = world(t);
  write(mundo.path('.local/state/ovenbird/waves/bbbbbb/events.jsonl'), 'x');
  write(mundo.path('.local/state/ovenbird/waves/aaaaaa/events.jsonl'), 'x');
  write(mundo.path('47.md'), fs.readFileSync(mundo.path('47.md'), 'utf8').replace('uses: none', 'uses: novoNome'));
  const run = open(mundo);
  assert.equal(run.error, undefined);
  assert.deepEqual(run.ok!.warnings, [
    '#47: novoNome ainda não existe na main; será conferido quando #46 ficar pronta',
    'não consegui ler a onda aaaaaa, e não sei se ela ainda está aberta: events.jsonl não tem nenhum evento',
    'não consegui ler a onda bbbbbb, e não sei se ela ainda está aberta: events.jsonl não tem nenhum evento',
  ]);
});
