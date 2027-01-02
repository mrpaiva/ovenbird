import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import type { EventBody } from '../src/run/journal.ts';
import { isConducted, isLocked } from '../src/system/lock.ts';
import { runDir, viewRun } from '../src/run/store.ts';
import { commit } from './tickets.ts';
import { CLI, flow, kill, person, script, until, World } from './world.ts';

/*
 * Leitura de dentro de uma caixa (issue 67, critério 24 da spec de conversa). Uma caixa que esconde os processos não
 * mostra quem segura a trava em `/proc/locks`: o estado certo sai do teste da trava, feito com `flock -s -n`.
 */

const TICKET = '# Outra\n';
const STAMP = (seq: number): string => `2026-01-01T10:00:${String(seq).padStart(2, '0')}.000Z`;

/** Um fluxo de duas etapas: a pessoa aprova o ticket, e a etapa `implement` é um comando que nunca faz nada aqui. */
const FLOW = {
  version: 1, flow: 'teste', start: 'approve',
  steps: {
    approve: { ...person({ approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' }, 'Aprova?'), approves: 'ticket' },
    implement: { kind: 'script', command: ['true'], next: { done: 'delivered' } },
  },
};

const CREATED: EventBody = {
  type: 'run_created', project: 'loja', flow: 'teste',
  ticket: { version: 1, sha256: createHash('sha256').update(TICKET).digest('hex'), found: {}, source: 'ticket.md' },
};
const ASKED: EventBody = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
const APPROVED: EventBody = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const WORKING: EventBody = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
const AWAITING_OTHER: EventBody = { type: 'waiting_on', step: 'implement', by: 'ticket', reason: 'x', on: [] };
const DONE: EventBody[] = [{ type: 'step_finished', step: 'implement', verdict: 'done' }, { type: 'ended', state: 'delivered', changes: 'saved' }];

/** Monta uma execução à mão, na pasta de `world`, com os eventos dados e datas fixas. */
function writeRun(world: World, id: string, events: EventBody[]): void {
  const dir = world.runPath(id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'logs'));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: 'flow/flow.json' }));
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(FLOW));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((body, i) => JSON.stringify({ v: 1, seq: i + 1, at: STAMP(i + 1), ...body }) + '\n').join(''));
}

/** Põe um `flock` falso no começo do PATH: anota cada chamada em `$HOME/chamadas` e depois roda `body`. */
function fakeFlock(world: World, body: string): void {
  fs.writeFileSync(world.path('bin', 'flock'), `#!/bin/sh\necho "$*" >> "$HOME/chamadas"\n${body}\n`, { mode: 0o755 });
}

/** O `flock` de verdade, para os testes que põem um falso no PATH e ainda precisam segurar a trava. */
const REAL_FLOCK = spawnSync('sh', ['-c', 'command -v flock'], { encoding: 'utf8' }).stdout.trim();

/** Estado e motivo como o `status --json` os mostra: `<state> <reason>`, sem a segunda parte se não há `reason`. */
function where(world: World, id: string): string {
  const { state, reason } = world.status(id);
  return reason === undefined || reason === null ? state : `${state} ${reason}`;
}

function calls(world: World): number {
  return fs.existsSync(world.path('chamadas')) ? fs.readFileSync(world.path('chamadas'), 'utf8').split('\n').length - 1 : 0;
}

/** Um mundo com o repositório de um commit, que as execuções escritas à mão apontam. */
function liveWorld(t: TestContext): World {
  const w = new World(t);
  commit(w, { 'a.txt': 'a\n' });
  return w;
}

test('issue 67, critério 1: uma execução andando, sem dono à vista, aparece como running, e a que espera outra também', (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  writeRun(w, 'bbbbbb', [CREATED, ASKED, APPROVED, AWAITING_OTHER]);
  fakeFlock(w, 'exit 1');
  assert.equal(where(w, 'aaaaaa'), 'running');
  assert.equal(where(w, 'bbbbbb'), 'waiting dependency');
  assert.equal(w.status('aaaaaa').state, 'running');
  assert.equal(JSON.parse(w.cli('pending', '--json').out).items.length, 0);
  assert.equal(w.cli('stats', '--json').code, 0);
});

test('issue 67, critério 1: numa caixa que só lê, a execução andando continua running', (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  fakeFlock(w, 'exit 1');
  // A trava, os outros arquivos e as pastas da execução ficam só para leitura: um disco assim não aceita escrita.
  const dir = w.runPath('aaaaaa');
  const modes = new Map<string, number>();
  for (const file of [path.join(dir, 'lock'), path.join(dir, 'events.jsonl'), path.join(dir, 'project.json'), dir, path.join(dir, 'logs')]) {
    modes.set(file, fs.statSync(file).mode & 0o777);
    fs.chmodSync(file, 0o555);
  }
  try {
    assert.equal(where(w, 'aaaaaa'), 'running');
  } finally {
    for (const [file, mode] of modes) fs.chmodSync(file, mode);
  }
});

test('issue 67, critério 1: uma execução que espera outra, com a trava presa por outro, continua waiting', async (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, AWAITING_OTHER]);
  fakeFlock(w, 'exit 1');
  const holder = spawn(REAL_FLOCK, ['-o', w.runPath('aaaaaa', 'lock'), 'sleep', '60'], { env: w.env });
  try {
    await until(() => isLocked(w.runPath('aaaaaa', 'lock')));
    assert.equal(where(w, 'aaaaaa'), 'waiting dependency');
  } finally {
    kill(holder.pid!);
  }
});

test('issue 67, critério 1: se o condutor gravou o fim e soltou a trava, a execução sai como entregue, e não interrompida', (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  // Na primeira chamada, o condutor "de verdade" acaba de gravar o fim: a segunda leitura tem de vê-lo.
  fakeFlock(w, `if [ ! -e "$HOME/feito" ]; then
  touch "$HOME/feito"
  RUN="$HOME/.local/state/ovenbird/runs/aaaaaa"
  n=$(wc -l < "$RUN/events.jsonl")
  printf '%s\\n' "{\\"v\\":1,\\"seq\\":$((n+1)),\\"at\\":\\"2026-01-01T10:01:00.000Z\\",\\"type\\":\\"step_finished\\",\\"step\\":\\"implement\\",\\"verdict\\":\\"done\\"}" "{\\"v\\":1,\\"seq\\":$((n+2)),\\"at\\":\\"2026-01-01T10:01:01.000Z\\",\\"type\\":\\"ended\\",\\"state\\":\\"delivered\\",\\"changes\\":\\"saved\\"}" >> "$RUN/events.jsonl"
fi
exit 0`);
  assert.equal(where(w, 'aaaaaa'), 'delivered');
});

test('issue 67, critério 2: uma execução morta, lida por 16 `status` ao mesmo tempo, dá failed interrupted em todos', async (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  const results = await Promise.all(Array.from({ length: 16 }, () => w.cliAsync('status', 'aaaaaa', '--json')));
  for (const { code, out } of results) {
    assert.equal(code, 0);
    const { state, reason } = JSON.parse(out);
    assert.deepEqual([state, reason], ['failed', 'interrupted']);
  }
});

test('issue 67, critério 2: um leitor com a trava partilhada não conta como condutor', async (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  const lock = w.runPath('aaaaaa', 'lock');
  const reader = spawn('flock', ['-s', '-o', lock, 'sleep', '60'], { env: w.env });
  try {
    await until(() => spawnSync('flock', ['-n', lock, 'true']).status !== 0);
    assert.equal(where(w, 'aaaaaa'), 'failed interrupted');
  } finally {
    kill(reader.pid!);
  }
});

test('issue 67, critério 2: só um bwrap largado na trava, fora da caixa, dá failed interrupted sem testar a trava', async (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  const lock = w.runPath('aaaaaa', 'lock');
  // Um processo chamado `bwrap`, que segura a trava exclusiva e não tem condutor atrás dele.
  const link = w.path('largado', 'bwrap');
  fs.mkdirSync(w.path('largado'));
  fs.symlinkSync(spawnSync('sh', ['-c', 'command -v flock'], { env: w.env, encoding: 'utf8' }).stdout.trim(), link);
  const holder = spawn(link, ['-o', '-n', lock, 'sleep', '60'], { env: w.env });
  try {
    await until(() => isLocked(lock));
    assert.equal(isConducted(lock), false);
    fakeFlock(w, 'exit 1');
    assert.equal(where(w, 'aaaaaa'), 'failed interrupted');
    assert.equal(calls(w), 0);
  } finally {
    kill(holder.pid!);
  }
});

test('issue 67, critério 2: flock que sai com outro código, que morre por sinal, ou ausente, dá failed interrupted', (t) => {
  const cases: [string, (w: World) => void][] = [
    ['sai com 69', (w) => fakeFlock(w, 'exit 69')],
    ['morre por sinal', (w) => fakeFlock(w, 'kill -9 $$')],
    ['ausente', (w) => w.onlyPrograms('node', 'git', 'sh')],
  ];
  for (const [name, setup] of cases) {
    const w = liveWorld(t);
    writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
    writeRun(w, 'bbbbbb', [CREATED, ASKED, APPROVED, AWAITING_OTHER]);
    setup(w);
    assert.equal(where(w, 'aaaaaa'), 'failed interrupted', name);
    assert.equal(where(w, 'bbbbbb'), 'failed interrupted', name);
  }
});

test('issue 67, critério 3: status, pending e stats não chamam o flock numa execução que não está morta', (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED]);
  writeRun(w, 'bbbbbb', [CREATED, ASKED, APPROVED, { type: 'step_started', step: 'implement', visit: 1, interrupted: false }, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }]);
  writeRun(w, 'cccccc', [CREATED, ASKED, APPROVED, WORKING, ...DONE]);
  fakeFlock(w, 'exit 0');
  for (const args of [['status', 'aaaaaa'], ['status'], ['pending'], ['stats']]) {
    assert.equal(w.cli(...args).code, 0, args.join(' '));
  }
  assert.equal(calls(w), 0);
  // Um falso que anota de verdade: a mesma leitura de uma execução morta tem de chamá-lo ao menos uma vez.
  writeRun(w, 'dddddd', [CREATED, ASKED, APPROVED, WORKING]);
  assert.equal(where(w, 'dddddd'), 'failed interrupted');
  assert.ok(calls(w) >= 1);
});

test('issue 67, critério 3: viewRun solta a trava na hora, sem sair do processo', (t) => {
  const w = liveWorld(t);
  writeRun(w, 'aaaaaa', [CREATED, ASKED, APPROVED, WORKING]);
  const lock = w.runPath('aaaaaa', 'lock');
  const view = viewRun(runDir(w.runPath('aaaaaa')));
  assert.equal(view.state?.reason, 'interrupted');
  assert.equal(spawnSync('flock', ['-n', lock, 'true']).status, 0);
});

test('issue 67, critério 3: uma resposta com `answer` não é recusada por um `status` ao mesmo tempo', async (t) => {
  const w = new World(t);
  commit(w, { 'a.txt': 'a\n' });
  w.write({
    flow: flow('build', {
      build: script('build', { done: 'delivered', stop: 'ask' }),
      ask: person({ continue: 'build', cancel: 'cancelled' }, 'Tento de novo?'),
    }),
    scripts: { build: "reply({ verdict: 'stop' });" },
  });
  const id = w.run();
  await until(() => w.status(id).state === 'waiting' && w.processes().length === 0);
  const [answer, ...statuses] = await Promise.all([
    w.cliAsync('answer', id, 'cancel'),
    ...Array.from({ length: 8 }, () => w.cliAsync('status', id)),
  ]);
  assert.equal(answer!.code, 0, answer!.err);
  assert.ok(statuses.every(({ code }) => code === 0));
  assert.equal((await w.settled(id)).state, 'cancelled');
});

test('issue 67, critério 1 e 2: um condutor de verdade visto de dentro de uma caixa é running, e morto é failed interrupted', async (t) => {
  const w = new World(t);
  commit(w, { 'a.txt': 'a\n' });
  w.write({
    flow: flow('build', { build: script('build', { done: 'delivered' }) }),
    scripts: { build: 'await sleep(60000);\nreply({ verdict: "done" });' },
  });
  const id = w.run();
  await until(() => w.seen('build').length > 0);
  const boxed = (...binds: string[]) => JSON.parse(spawnSync('bwrap', [
    '--bind', '/', '/', ...binds, '--dev', '/dev', '--unshare-pid', '--proc', '/proc', '--die-with-parent',
    process.execPath, CLI, 'status', id, '--json',
  ], { env: w.env, encoding: 'utf8' }).stdout);
  const runDirPath = w.runPath(id);
  assert.equal(boxed().state, 'running');
  assert.equal(boxed('--ro-bind', runDirPath, runDirPath).state, 'running');
  kill(w.conductor());
  await until(() => w.processes().length === 0);
  assert.equal(spawnSync('flock', ['-n', w.runPath(id, 'lock'), 'true']).status, 0);
  assert.equal(where(w, id), 'failed interrupted');
  assert.deepEqual([boxed().state, boxed().reason], ['failed', 'interrupted']);
  assert.deepEqual([boxed('--ro-bind', runDirPath, runDirPath).state, boxed('--ro-bind', runDirPath, runDirPath).reason], ['failed', 'interrupted']);
});
