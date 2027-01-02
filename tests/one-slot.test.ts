import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { oneLine, shellWord } from '../src/system/errors.ts';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { acquireLock } from '../src/system/lock.ts';
import { duration, measureTimes, timeLines } from '../src/run/times.ts';
import { AgentWorld, RUNTIME } from './agents.ts';
import { DraftWorld, TICKET_RUNTIME } from './drafts.ts';
import { assertState, done as proofDone, proofSteps, ProofWorld, review, sees } from './proofs.ts';
import { CLI, flow, kill, script, until, World } from './world.ts';

const START = Date.UTC(2026, 0, 1, 10);
const at = (seconds: number): string => new Date(START + seconds * 1000).toISOString();
/** Eventos com a hora de cada um, em segundos desde o começo. */
const story = (...items: [number, EventBody][]): RunEvent[] => items.map(([seconds, body], i) => ({ v: 1, seq: i + 1, at: at(seconds), ...body }) as RunEvent);
const created: EventBody = { type: 'run_created', project: 'p', flow: 'f' };
const started = (step: string): EventBody => ({ type: 'step_started', step, visit: 1, interrupted: false });
const asked: EventBody = { type: 'asked', step: 'approve', question: 'q', options: [] };
const approved: EventBody = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const queued = (slot: 'agent' | 'proof'): EventBody => ({ type: 'queued', step: 'implement', slot });
const granted = (slot: 'agent' | 'proof'): EventBody => ({ type: 'slot_granted', step: 'implement', slot });
const done: EventBody = { type: 'step_finished', step: 'implement', verdict: 'done' };
const delivered: EventBody = { type: 'ended', state: 'delivered', changes: 'none' } as EventBody;
const PROOF = flow('approve', proofSteps()) as Flow;
const lines = (events: RunEvent[]): string[] => timeLines(measureTimes(PROOF, events), oneLine);

test('issue 40, critério 4: a fila antes do passo fica fora do total e aparece na linha', () => {
  const events = story([0, created], [0, asked], [2460, approved], [2460, queued('proof')], [2700, granted('proof')], [2700, started('implement')], [3654, done], [3654, delivered]);
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 240);
  assert.equal(times.waiting, 2460);
  assert.equal(times.total, 954);
  assert.equal(lines(events).at(-1), '  total: 15 min 54 s, fora 4 min na fila e 41 min esperando você');
});

test('issue 40, critério 4: a fila no meio do passo é tirada do passo, e não aparece duas vezes', () => {
  const events = story([0, created], [0, approved], [0, started('implement')], [60, queued('proof')], [90, granted('proof')], [100, done], [100, delivered]);
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 30);
  assert.equal(times.total, 70);
  assert.equal(lines(events).at(-1), '  total: 1 min 10 s, fora 30 s na fila');
});

test('issue 40, critério 4: duas filas no mesmo passo somam na fila', () => {
  const events = story([0, created], [0, approved], [0, started('implement')], [10, queued('proof')], [20, granted('proof')], [30, queued('proof')], [50, granted('proof')], [60, done], [60, delivered]);
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 30);
  assert.equal(times.total, 30);
});

test('issue 40, critério 4: fila cancelada conta como fila, e o resto segue a regra de hoje', () => {
  const events = story([0, created], [0, asked], [10, approved], [10, started('implement')], [70, queued('proof')], [100, { type: 'ended', state: 'cancelled' } as EventBody]);
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 30);
  assert.equal(times.waiting, 10);
  assert.equal(times.total, 60);
  assert.equal(lines(events).at(-1), '  total: 1 min, fora 30 s na fila e 10 s esperando você');
});

test('issue 40, critério 4: queda na fila conta a fila até a queda, e o resto é espera', () => {
  const events = story([0, created], [0, approved], [0, started('implement')], [60, queued('proof')], [600, { type: 'resumed', step: 'implement', reason: 'interrupted', died_at: at(90) } as EventBody], [600, started('implement')], [610, done]);
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 30);
  assert.equal(times.waiting, 510);
  assert.equal(times.total, 70);
});

test('issue 40, critério 4: sem fila, `queued` não aparece e a linha é a de hoje', () => {
  const events = story([0, created], [0, asked], [60, approved], [60, started('implement')], [100, done], [100, delivered]);
  const times = measureTimes(PROOF, events);
  assert.equal('queued' in times, false);
  assert.equal(lines(events).at(-1), '  total: 40 s, fora 1 min esperando você');
});

test('issue 40, critério 1: a fila da vaga de agente não é da etapa de testes da base', () => {
  const events = story([0, created], [0, approved], [0, started('implement')], [30, queued('agent')], [90, granted('agent')], [100, done], [100, delivered]);
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 60);
  assert.equal(times.total, 40);
  assert.equal(times.stages.some(({ kind }) => kind === 'checks'), false);
});

test('issue 40, critério 4: duração da fila usa o mesmo formato', () => {
  assert.equal(duration(240), '4 min');
});

test('issue 40, critério 1: com o `flock` morto por sinal, a tentativa conta como sem sucesso', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-slot-'));
  const before = process.env.PATH;
  try {
    const fake = path.join(dir, 'flock');
    fs.writeFileSync(fake, '#!/bin/sh\nkill -INT $$\n', { mode: 0o755 });
    process.env.PATH = `${dir}${path.delimiter}${before}`;
    assert.equal(acquireLock(path.join(dir, 'lock')), undefined);
  } finally {
    process.env.PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('issue 40, critério 1: com o `flock` morto por um sinal, `ovenbird run` recusa e não deixa execução nem rascunho', (t) => {
  const world = new World(t).write({ flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: `reply({ verdict: 'done' });` } });
  fs.writeFileSync(world.path('bin/flock'), '#!/bin/sh\nkill -9 $$\n', { mode: 0o755 });
  const { code, err } = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(code, 1);
  assert.match(err, /não consegui usar o flock: ele foi morto por um sinal; tente de novo/);
  const runs = world.path('.local/state/ovenbird/runs');
  assert.deepEqual(fs.existsSync(runs) ? fs.readdirSync(runs) : [], []);
});

test('issue 40, critério 4: a fila de prova dos testes da base não entra no total, e os testes da base ficam com o tempo deles', () => {
  const events = story(
    [0, created], [0, approved], [0, queued('proof')], [30, granted('proof')],
    [50, { type: 'baseline', checks: [], evidence: 'e' } as EventBody], [50, started('write_proof')],
    [60, { type: 'step_finished', step: 'write_proof', verdict: 'proof_ready' } as EventBody],
  );
  const times = measureTimes(PROOF, events);
  assert.equal(times.queued, 30);
  assert.equal(times.total, 30);
  assert.equal(times.stages.find(({ kind }) => kind === 'checks')?.seconds, 20);
});

test('issue 40, critério 4: fila que sobra na queda do condutor não vira etapa em andamento, e não entra no total', () => {
  const events = story([0, created], [0, approved], [0, started('implement')], [60, queued('proof')]);
  for (const state of ['running', 'died'] as const) {
    const times = measureTimes(PROOF, events, { at: START + 90_000, state });
    assert.equal(times.total, 60);
    assert.equal(times.queued, 30);
    assert.equal(times.stages.some(({ running, at_least }) => running === true || at_least === true), false);
  }
});

// Testes com processos de verdade. Abrem outra caixa, por isso não rodam dentro da caixa da prova:
// ficam para rodar fora dela, antes do PR, com `node --test tests/one-slot.test.ts`.

type Slot = 'agent' | 'proof';
const slotDir = (world: World, slot: Slot): string => world.path('.local/state/ovenbird/slots', slot);
/** As entradas da vaga, como o Ovenbird as grava: `NNNNNNNNN-<id da execução>`. */
const entries = (world: World, slot: Slot): string[] =>
  fs.existsSync(slotDir(world, slot)) ? fs.readdirSync(slotDir(world, slot)).filter((name) => /^\d{9}-/.test(name)).sort() : [];
const writeMachine = (world: World, slots: Partial<Record<Slot, number>>): void => {
  fs.mkdirSync(world.path('.config/ovenbird'), { recursive: true });
  fs.writeFileSync(world.path('.config/ovenbird/machine.json'), JSON.stringify({ version: 1, slots }));
};
const siga = (world: AgentWorld, id: string): void => fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
const lastType = (world: World, id: string): string | undefined => world.events(id).at(-1)?.type;

/**
 * Segura uma vaga com um `flock` de outro grupo, sem o ambiente do mundo. A trava nasce com outro nome e só depois
 * ganha o nome da entrada: assim um condutor vivo nunca vê uma entrada sem dono. Devolve a função que a solta.
 */
async function hold(t: TestContext, world: World, slot: Slot, n = 1): Promise<() => void> {
  fs.mkdirSync(slotDir(world, slot), { recursive: true });
  const tmp = world.path(`vaga-${slot}-${n}`);
  fs.writeFileSync(tmp, '');
  const child = spawn('flock', ['-o', tmp, 'sleep', '300'], { stdio: 'ignore', detached: true });
  await until(() => spawnSync('flock', ['-n', tmp, 'true']).status === 1);
  const entry = path.join(slotDir(world, slot), `${String(n).padStart(9, '0')}-outra${n}`);
  fs.renameSync(tmp, entry);
  const free = (): void => {
    try {
      process.kill(-child.pid!, 'SIGKILL');
    } catch {
      // Já tinha saído.
    }
    fs.rmSync(entry, { force: true });
  };
  t.after(free);
  return free;
}

test('issue 40, critério 1: com 1 vaga de cada, duas execuções com revisor chegam ao fim, e nenhuma tem duas vagas', async (t) => {
  const world = new ProofWorld(t, {
    project: { review: true },
    script: {
      implementer: [proofDone(), proofDone('export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n')],
      reviewer: [review([[sees('m.frete(-1)', '../../src/total.mjs'), '0', { criterion: '1' }]]), review()],
    },
  });
  writeMachine(world, { agent: 1, proof: 1 });
  const ids = [world.run(), world.run()];
  for (const id of ids) await world.settledAlone(id);
  const freeAgent = await hold(t, world, 'agent');
  for (const id of ids) world.approve(id);
  await until(() => ids.every((id) => world.events(id).some((e) => e.type === 'queued')));
  freeAgent();
  const owner = (name: string): string | undefined => ids.find((id) => name.endsWith(`-${id}`));
  const shared: string[] = [];
  await until(() => {
    // A mesma entrada de agente nas duas leituras, e uma de prova no meio: uma execução com duas vagas.
    const before = entries(world, 'agent');
    const proof = entries(world, 'proof');
    const after = entries(world, 'agent');
    for (const id of ids) {
      const mine = before.find((name) => owner(name) === id);
      if (mine !== undefined && after.includes(mine) && proof.some((name) => owner(name) === id)) shared.push(id);
    }
    return ids.every((id) => ['ended', 'failed', 'paused', 'asked'].includes(lastType(world, id) ?? ''));
  }, 180);
  assert.deepEqual(shared, []);
  for (const id of ids) {
    assertState(await world.settledAlone(id), 'delivered');
    assert.ok(world.verdicts(id).includes('review defect'));
    assert.equal(world.verdicts(id).at(-1), 'review clean');
    assert.equal(world.calls(id, 'reviewer').length, 2);
  }
  for (const slot of ['agent', 'proof'] as const) {
    for (const name of entries(world, slot)) assert.deepEqual(ids.filter((id) => owner(name) === id), []);
  }
});

const DEFECT = [sees('m.frete(100)', '../../src/total.mjs'), '0', { criterion: '1' }];
/** Passa no código novo e no antigo: não é defeito. */
const NOT_DEFECT = [sees('m.frete(50)', '../../src/total.mjs'), '15', { criterion: '2' }];

/** Uma execução parada na revisão, com a vaga de prova segurada: o revisor responde, e o Ovenbird pede a prova. */
async function inReview(t: TestContext, findings: unknown[] = [DEFECT]) {
  const world = new ProofWorld(t, {
    project: { review: true },
    script: { reviewer: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); spend(0.2); ${review(findings)}`] },
  });
  writeMachine(world, { agent: 1, proof: 1 });
  const id = await world.approved();
  await world.called(id, 'reviewer');
  const free = await hold(t, world, 'proof', 900);
  siga(world, id);
  return { world, id, free };
}

/** Espera o `queued` de prova depois do último passo `review` começar, e confere que a vaga de agente já saiu. */
async function waitProofQueue(world: ProofWorld, id: string): Promise<void> {
  const after = (): RunEvent[] => {
    const events = world.events(id);
    const at = events.map((e) => e.type === 'step_started' && (e as { step?: string }).step === 'review').lastIndexOf(true);
    return events.slice(at);
  };
  await until(() => after().some((e) => e.type === 'queued' && (e as { slot?: string }).slot === 'proof'));
  assert.equal(entries(world, 'agent').some((name) => name.endsWith(`-${id}`)), false);
}

test('issue 40, critério 1: a revisão que espera a vaga de prova não segura a de agente, e chega ao fim quando ela sai', async (t) => {
  const { world, id, free } = await inReview(t);
  await waitProofQueue(world, id);
  free();
  assertState(await world.settledAlone(id), 'delivered');
  assert.equal(world.verdicts(id).at(-1), 'review clean');
});

test('issue 40, critério 1: cancelar na fila da prova, no meio da revisão, mantém o gasto do agente', async (t) => {
  const { world, id, free } = await inReview(t);
  await waitProofQueue(world, id);
  assert.equal(world.cli('cancel', id).code, 0);
  assertState(await world.settledAlone(id), 'cancelled');
  assert.equal((world.events(id).at(-1) as { usage?: { usd?: number } }).usage?.usd, 0.2);
  free();
});

test('issue 40, critério 1: uma queda na fila da prova retoma a revisão sem pedir a vaga de agente de novo', async (t) => {
  const { world, id, free } = await inReview(t, [NOT_DEFECT]);
  await waitProofQueue(world, id);
  kill(world.conductor());
  assertState(await world.settledAlone(id), 'failed', 'interrupted');
  free();
  const holdAgent = await hold(t, world, 'agent');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settledAlone(id), 'delivered');
  assert.equal(world.calls(id, 'reviewer').length, 1);
  holdAgent();
});

test('issue 40, critério 1: sem achado, a revisão não pede a vaga de prova', async (t) => {
  const { world, id, free } = await inReview(t, []);
  assertState(await world.settledAlone(id), 'delivered');
  const events = world.events(id);
  const at = events.map((e) => e.type === 'step_started' && (e as { step?: string }).step === 'review').lastIndexOf(true);
  assert.equal(events.slice(at).some((e) => e.type === 'queued' && (e as { slot?: string }).slot === 'proof'), false);
  free();
});

test('issue 40, critério 4: a fila não conta no limite de tempo dos agentes', async (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, limits: { usd: 5, minutes: 0.2 } } });
  writeMachine(world, { agent: 1 });
  const id = world.run();
  await world.settledAlone(id);
  const free = await hold(t, world, 'agent');
  world.approve(id);
  await until(() => world.events(id).some((e) => e.type === 'queued'));
  await sleep(13_000);
  free();
  assertState(await world.settledAlone(id), 'delivered');
  const status = world.status(id);
  assert.ok(status.times.queued > 12);
  assert.ok(status.usage.seconds < 12);
});

test('issue 40, critério 4: a fila da prova não conta no prazo da prova', async (t) => {
  const world = new ProofWorld(t, {
    steps: proofSteps({ prove: { ...proofSteps().prove, timeout_seconds: 3 } }),
    script: { implementer: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); ${proofDone()}`] },
  });
  writeMachine(world, { proof: 1 });
  const id = await world.approved();
  await world.called(id, 'implementer');
  const free = await hold(t, world, 'proof', 900);
  siga(world, id);
  await until(() => world.events(id).some((e) => e.type === 'queued' && (e as { slot?: string; step?: string }).slot === 'proof' && (e as { step?: string }).step === 'prove'));
  await sleep(5_000);
  free();
  assertState(await world.settledAlone(id), 'delivered');
  assert.ok(world.status(id).times.queued > 3);
  assert.equal(world.verdicts(id).filter((v) => v === 'prove passed').length, 1);
});

/** Um `ovenbird ticket` num grupo próprio, como um terminal faz: o sinal chega ao grupo, e não só ao Ovenbird. */
function start(world: DraftWorld, ...args: string[]): { pid: number; out: () => string; err: () => string; closed: Promise<number | null> } {
  let out = '';
  let err = '';
  const child: ChildProcess = spawn(process.execPath, [CLI, ...args], { cwd: world.home, env: world.env, detached: true });
  child.stdout!.setEncoding('utf8').on('data', (chunk) => (out += chunk));
  child.stderr!.setEncoding('utf8').on('data', (chunk) => (err += chunk));
  const closed = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  return { pid: child.pid!, out: () => out, err: () => err, closed };
}
const waits = (out: string): string[] => out.split('\n').filter((line) => line.startsWith('esperando:'));
/** Solta quem escreve, que espera `siga` na pasta da conversa do preparo. */
function go(world: DraftWorld): void {
  const root = world.path('.local/state/ovenbird/tickets');
  const [dir] = fs.readdirSync(root);
  fs.writeFileSync(path.join(root, dir!, 'sessions', 'siga'), '');
}
const WRITER_WAITS = `while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); draft();`;

test('issue 40, critério 2: machine.json inválido recusa `ovenbird ticket` com 1, antes de gravar ou gastar', (t) => {
  const world = new DraftWorld(t);
  writeMachine(world, { agent: 0 });
  const { code, out, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 1);
  assert.equal(out, '');
  assert.equal(err.replaceAll(world.home, '~'), '~/.config/ovenbird/machine.json: slots.agent precisa ser um inteiro de 1 a 10, e é 0\n');
  assert.deepEqual(world.tickets(), []);
  assert.deepEqual(world.asked('writer'), []);
});

test('issue 40, critério 3: `ovenbird ticket` diz a posição uma vez por espera, e não chama modelo enquanto espera', async (t) => {
  const world = new DraftWorld(t, { writer: [WRITER_WAITS] });
  writeMachine(world, { agent: 1 });
  const free = await hold(t, world, 'agent');
  const child = start(world, 'ticket', 'loja', '25');
  await until(() => waits(child.out()).length === 1);
  await sleep(500);
  assert.equal(world.asked('writer').length, 0);
  free();
  await until(() => world.asked('writer').length === 1);
  const held = await hold(t, world, 'agent', 900);
  go(world);
  await until(() => waits(child.out()).length === 2);
  assert.deepEqual(world.asked('reader'), []);
  held();
  assert.equal(await child.closed, 0);
  assert.equal(waits(child.out()).length, 2);
});

test('issue 40, critério 3: machine.json estragado no meio da espera diz o defeito, e segue quando é consertado', async (t) => {
  const world = new DraftWorld(t, { writer: [WRITER_WAITS] });
  writeMachine(world, { agent: 1 });
  const child = start(world, 'ticket', 'loja', '25');
  await until(() => world.asked('writer').length === 1);
  writeMachine(world, { agent: 0 });
  go(world);
  await until(() => child.out().replaceAll(world.home, '~').includes('esperando: ~/.config/ovenbird/machine.json: slots.agent precisa ser um inteiro de 1 a 10, e é 0'));
  writeMachine(world, { agent: 1 });
  assert.equal(await child.closed, 0);
});

test('issue 40, critério 3: Ctrl+C na fila sai com 1, sem chamar modelo e sem gravar o ticket', async (t) => {
  const world = new DraftWorld(t);
  writeMachine(world, { agent: 1 });
  const free = await hold(t, world, 'agent');
  const child = start(world, 'ticket', 'loja', '25');
  await until(() => waits(child.out()).length === 1);
  process.kill(-child.pid, 'SIGINT');
  assert.equal(await child.closed, 1);
  assert.match(child.err(), /nenhum ticket foi gravado: você interrompeu/);
  assert.deepEqual(world.asked('writer'), []);
  assert.equal(entries(world, 'agent').length, 1);
  free();
});

test('issue 40, critério 4: a fila não conta no teto do `ovenbird ticket`', async (t) => {
  const world = new DraftWorld(t, {}, { runtime: { ...TICKET_RUNTIME, ticket: { ...TICKET_RUNTIME.ticket, limits: { usd: 1.5, minutes: 0.2 } } } });
  writeMachine(world, { agent: 1 });
  const free = await hold(t, world, 'agent');
  const child = start(world, 'ticket', 'loja', '25');
  await until(() => waits(child.out()).length === 1);
  await sleep(13_000);
  free();
  await until(() => world.asked('writer').length === 1);
  go(world);
  assert.equal(await child.closed, 0);
  const { prepared } = JSON.parse(fs.readFileSync(world.ticket('25.preparo.json'), 'utf8'));
  assert.ok(prepared.seconds < 12);
});

test('issue 40, critério 3: num terminal, a espera aparece entre as etapas e o ticket segue quando a vaga chega', async (t) => {
  const world = new DraftWorld(t, { writer: [WRITER_WAITS] });
  writeMachine(world, { agent: 1 });
  const free = await hold(t, world, 'agent');
  const command = [process.execPath, CLI, 'ticket', 'loja', '25'];
  let text = '';
  const child = spawn('script', ['-qec', `exec ${command.map(shellWord).join(' ')}`, '/dev/null'], { cwd: world.home, env: { ...world.env, SHELL: '/bin/sh' } });
  child.stdout!.setEncoding('utf8').on('data', (chunk) => (text += chunk));
  const closed = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  await until(() => text.includes('esperando: '));
  free();
  await until(() => world.asked('writer').length === 1);
  go(world);
  assert.equal(await closed, 0);
  // Cada linha que a tela reescreveu conta só pelo último trecho, que é o que ficou.
  const steps = text.split(/\r?\n/).map((line) => line.split('\x1b[K').at(-1)!)
    .filter((line) => /^(lendo a issue|limite|escrevendo o ticket|esperando|conferindo o ticket|segunda leitura): /.test(line)).map((line) => line.split(': ')[0]);
  assert.deepEqual(steps, ['lendo a issue', 'limite', 'escrevendo o ticket', 'esperando', 'escrevendo o ticket', 'conferindo o ticket', 'segunda leitura']);
});
