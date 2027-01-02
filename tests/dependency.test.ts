import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pendingNames, standing, type Who, waitsOn } from '../src/parallel/after.ts';
import { namesOf } from '../src/parallel/dependency.ts';
import { briefOthers, type OtherRun, otherRuns, stateText } from '../src/parallel/others.ts';
import { type Briefing, writePrompt } from '../src/agent/prompt.ts';
import { readInstructions } from '../src/agent/roles.ts';
import { agentArgs, type AgentOutcome, emptyStream, readLine, readOutcome, type Worker } from '../src/agent/claude.ts';
import { acquireLock } from '../src/system/lock.ts';
import { checkTicket } from '../src/ticket/check.ts';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, PointingRole, RunEvent, WaitsOn } from '../src/run/journal.ts';
import { reasonToNotify } from '../src/conductor/notice.ts';
import { balance, type RuntimePlan } from '../src/run/runtime.ts';
import { computeState, isAwaiting, nextAction, owesWait, type RunState, startsOver, visitsLeft } from '../src/run/state.ts';
import { currentState, readProject, runDir } from '../src/run/store.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { measureTimes, timeLines } from '../src/run/times.ts';
import { saveWork } from '../src/repository/ending.ts';
import { AgentWorld, EDIT, finished, split } from './agents.ts';
import { BRANCH, DeliveryWorld, promised } from './deliveries.ts';
import { proof, proofSteps, sees } from './proofs.ts';
import { approval, caseText, commit, ticket } from './tickets.ts';
import { flow, kill, script, until, World } from './world.ts';

/** Um fluxo com aprovação e um passo de script, como o ticket da issue 46 pede. */
const FLOW = {
  version: 1,
  flow: 'simples',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
    implement: { kind: 'script', command: ['true'], next: { done: 'delivered' } },
  },
} as unknown as Flow;

const T0 = Date.UTC(2026, 11, 30, 12, 0, 0);
const at = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();

/** Os eventos, cada um com o número de segundos desde T0. */
function events(list: [number, EventBody][]): RunEvent[] {
  return list.map(([seconds, body], i) => ({ v: 1, seq: i + 1, at: at(seconds), ...body }) as RunEvent);
}

const CREATED: EventBody = {
  type: 'run_created', project: 'loja', flow: 'simples', base: 'aaa', from: 'refs/heads/main',
  ticket: { version: 1, sha256: 'x', found: {}, source: '/tickets/30.md' },
};
const ASKED: EventBody = { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] };
const APPROVED: EventBody = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const WAITING: EventBody = { type: 'waiting_on', step: 'implement', by: 'ticket', reason: 'after: #25', on: [{ issue: '#25' }] };
const READY: EventBody = { type: 'wait_over', step: 'implement', how: 'ready', on: [{ issue: '#25' }], base: 'bbb', found: {} };
const STARTED: EventBody = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };

/** Um `waiting_on` com `on` e `reason` dados, para a espera escrita à mão. */
const waitingOn = (on: WaitsOn[], reason: string): EventBody => ({ type: 'waiting_on', step: 'implement', by: 'ticket', reason, on });

test('issue 46, critério 1: waiting_on deixa a execução esperando, sem vaga; wait_over a faz seguir da base nova', () => {
  const waiting = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING]]));
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.reason, 'dependency');
  assert.equal(isAwaiting(waiting), true);
  assert.deepEqual(waiting.awaits?.on, [{ issue: '#25' }]);
  assert.equal(owesWait(waiting), true);

  const over = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING], [4, READY]]));
  assert.equal(over.status, 'running');
  assert.equal(over.awaits, undefined);
  assert.equal(over.base, 'bbb');
  assert.equal(owesWait(over), false);
});

test('issue 46, critério 2: wait_over com erros volta à aprovação, e o ticket não passa mais', () => {
  const errors: EventBody = { ...READY, found: {}, errors: ['linha 3: ## Scope: arquivo sumiu'] } as EventBody;
  const state = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING], [4, errors]]));
  assert.equal(state.current, 'approve');
  assert.equal(state.ticket?.approved, false);
  assert.deepEqual(state.ticket?.errors, ['linha 3: ## Scope: arquivo sumiu']);
});

test('issue 46, critério 2: a execução não herda o motivo da espera depois de terminar', () => {
  const ended = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING], [4, { type: 'ended', state: 'cancelled' }]]));
  assert.equal(ended.status, 'cancelled');
  assert.equal(ended.reason, undefined);
});

test('issue 46, critério 4: quem a pessoa mandou seguir fica registrado, e nada o tira', () => {
  const released: EventBody = { ...READY, how: 'released' };
  const state = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING], [4, released]]));
  assert.deepEqual(state.released, [{ issue: '#25' }]);
});

test('issue 46, critério 5: um condutor que caiu na espera aparece como interrompido, e a espera continua no estado', () => {
  const state = currentState(() => false, () => computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING]])));
  assert.equal(state.status, 'failed');
  assert.equal(state.reason, 'interrupted');
  assert.deepEqual(state.awaits?.on, [{ issue: '#25' }]);
});

test('issue 46, critério 3: o tempo da espera fica fora do total, e não é de etapa nenhuma', () => {
  const times = measureTimes(FLOW, events([[0, CREATED], [10, ASKED], [12, APPROVED], [14, WAITING], [74, READY], [75, STARTED]]));
  // De `answered` até `waiting_on` (2 s), e de `waiting_on` até `wait_over` (60 s).
  assert.equal(times.waiting_dependency, 62);
  assert.equal(times.total, times.stages.reduce((sum, { seconds }) => sum + seconds, 0));
});

test('issue 46, critério 3: juntada antes da aprovação, a conferência não cria uma etapa que nunca começou', () => {
  const back: EventBody = { ...READY, errors: ['caso mostra: somar não existe'] } as EventBody;
  const times = measureTimes(FLOW, events([[0, CREATED], [10, ASKED], [12, APPROVED], [15, back], [15, ASKED]]));
  assert.ok(!times.stages.some(({ name }) => name === 'implement'), JSON.stringify(times.stages));
  assert.equal(times.waiting_dependency, 3);
});

test('issue 46, critério 3: a linha de tempo diz o que ficou fora, com o que mais estava fora', () => {
  const lines = timeLines({
    stages: [{ name: 'implement', kind: 'step', visits: 1, seconds: 5 }], total: 5, waiting: 59, queued: 5, waiting_dependency: 7200,
  }, (text) => text);
  assert.equal(lines.at(-1), '  total: 5 s, fora 5 s na fila, 59 s esperando você e 2 h esperando outra execução');
});

test('issue 46, critério 3: quem espera outra execução vem como tal, e não como esperando a pessoa', () => {
  const state = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING]]));
  assert.equal(standing('bbbbbb', 'Depende', state, 'main'), 'execução bbbbbb (Depende), espera outra execução');
});

test('issue 46, critério 3: a dependência é guardada como issue sem o dono, ou como nome de execução', () => {
  assert.deepEqual(waitsOn('dono/loja#25'), { issue: '#25' });
  assert.deepEqual(waitsOn('cccccc'), { run: 'cccccc' });
  assert.equal(namesOf([{ issue: '#25' }, { run: 'cccccc' }]), '#25, cccccc');
});

test('issue 46, critério 3: quem espera outra execução não recebe o aviso de espera da pessoa', () => {
  const state = computeState(FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING]]));
  assert.equal(reasonToNotify(FLOW, state), undefined);
});

test('issue 46, critério 3: uma queda no meio da espera conta até a queda como espera por outra, e o resto como espera da pessoa', () => {
  // Quem caiu: `died_at` fica em 44 s, e a retomada é em 74 s.
  const times = measureTimes(FLOW, events([
    [0, CREATED], [10, ASKED], [12, APPROVED], [14, WAITING], [74, { type: 'resumed', step: 'implement', reason: 'interrupted', died_at: at(44) }], [75, STARTED],
  ]));
  assert.equal(times.waiting_dependency, 32);
  assert.equal(times.waiting, 32);
});

/** Um ticket válido, com `## Scope` como as execuções escritas à mão o pedem. */
function ticketText(title: string, { files, after, uses = 'none', delivers = false }: { files: string; after?: string; uses?: string; delivers?: boolean }): string {
  return [
    `# ${title}`, '', '**Kind**: feature', '', '## Problem', '', 'O texto está velho.', '',
    '## Criteria', '', '1. The system SHALL mostrar o texto novo', '',
    '## Cases', '', '### mostra', '', '- criterion: 1', '- level: command', '- action: ler o texto', '- expected: `novo`', `- uses: ${uses}`, '',
    ...(delivers ? ['## Delivery', '', `- title: ${title}`, '- changes: O texto muda.', '- check: abra o texto e leia.', ''] : []),
    '## Scope', '', `- files: ${files}`, '- risk: none', ...(after === undefined ? [] : [`- after: ${after}`]), '',
  ].join('\n');
}

const FROM = 'refs/heads/main';
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

type Place = {
  title?: string; source?: string; files?: string; after?: string; uses?: string; delivers?: boolean;
  /** Quantos segundos atrás está o último evento escrito à mão. */
  age?: number;
  /** Quantos segundos antes de `age` ficam o `run_created` e o `asked`. */
  asked?: number;
  /** O comando do passo implement. */
  command?: string[];
  more?: EventBody[];
};

/**
 * Um projeto com repositório de verdade, e execuções escritas à mão quando o teste pede: a pasta, a trava e os eventos.
 * As que o teste começa pelo Ovenbird, ele as roda com `write` ou com `place` mais `approve`.
 */
class WaitWorld extends World {
  constructor(t: TestContext) {
    super(t);
    this.env.GIT_CONFIG_GLOBAL = '/dev/null';
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'user.name', 'Ana');
    this.git('config', 'user.email', 'ana@example.com');
    commit(this, { 'a.txt': 'a\n', 'b.txt': 'b\n', 'e.txt': 'e\n' });
  }

  /** Um `git` no repositório do projeto. Erro se ele sai diferente de 0. */
  git(...args: string[]): string {
    const result = spawnSync('git', ['-c', 'maintenance.auto=false', ...args], { cwd: this.path('repo'), env: this.env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  }

  /** O commit em que a `main` está agora. */
  main(): string {
    return this.git('rev-parse', FROM);
  }

  /** Junta a entrega da execução na `main`. */
  merge(id: string): void {
    this.git('merge', '-q', '--no-ff', '-m', `junta ${id}`, `fix/${id}`);
  }

  /** Quantas entradas há nas pastas das vagas. */
  slots(): number {
    return ['agent', 'proof'].reduce((sum, slot) => {
      const dir = this.path('.local', 'state', 'ovenbird', 'slots', slot);
      return sum + (fs.existsSync(dir) ? fs.readdirSync(dir).length : 0);
    }, 0);
  }

  /** Uma execução escrita à mão, à espera da aprovação. `more` são os eventos depois de `asked`. */
  place(id: string, { title = 'Depende', source = `${id}.md`, files = 'a.txt', after, uses, delivers = false, age = 60, asked = 0, command = ['true'], more = [] }: Place = {}): void {
    const text = ticketText(title, { files, after, uses, delivers });
    const original = this.path('tickets', source);
    const dir = this.runPath(id);
    fs.mkdirSync(path.dirname(original), { recursive: true });
    fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
    fs.writeFileSync(original, text);
    fs.writeFileSync(path.join(dir, 'ticket.md'), text);
    fs.writeFileSync(path.join(dir, 'lock'), '');
    const flowFile = this.path('fluxo', 'flow.json');
    fs.mkdirSync(path.dirname(flowFile), { recursive: true });
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: this.path('repo'), flow: flowFile }));
    const steps = {
      approve: { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
      implement: { kind: 'script', command, next: { done: delivers ? 'deliver' : 'delivered' } },
      ...(delivers ? { deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } } : {}),
    };
    const flowText = JSON.stringify({ version: 1, flow: 'simples', start: 'approve', steps });
    fs.writeFileSync(flowFile, flowText);
    fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), flowText);
    const base = this.main();
    const first: EventBody[] = [
      { type: 'run_created', project: 'loja', flow: 'simples', base, from: FROM, ticket: { version: 1, sha256: sha256(text), found: {}, source: original } },
      { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] },
    ];
    const now = Date.now();
    const lines = [...first, ...more].map((event, i) => {
      const when = new Date(now - (age + (i < first.length ? asked : 0)) * 1000).toISOString();
      return `${JSON.stringify({ v: 1, seq: i + 1, at: when, ...event })}\n`;
    });
    fs.writeFileSync(path.join(dir, 'events.jsonl'), lines.join(''));
  }

  /** A `bbbbbb`, que depende da issue #25, à espera da aprovação. */
  dependent(options: Place = {}): void {
    this.place('bbbbbb', { title: 'Depende', source: '30.md', files: 'z.txt', after: '#25', ...options });
  }

  /** Uma execução que falhou em `implement`. Por padrão, é a issue #25, de título `Outra`. */
  failed(id: string, options: Place = {}): void {
    this.place(id, {
      delivers: true, title: 'Outra', source: '25.md',
      more: [APPROVED, STARTED, { type: 'failed', step: 'implement', reason: 'exit', detail: 'saiu com 1' }],
      ...options,
    });
  }

  /** Uma execução entregue: a branch `fix/<id>`, com um commit que cria `file`, e os eventos até o fim. Não é juntada. */
  delivered(id: string, file: string, { text = `${file}\n`, tail = [], ...options }: Place & { text?: string; tail?: EventBody[] } = {}): void {
    const branch = `fix/${id}`;
    const base = this.main();
    this.git('switch', '-q', '-c', branch);
    commit(this, { [file]: text });
    const commitSha = this.git('rev-parse', 'HEAD');
    this.git('switch', '-q', 'main');
    this.place(id, {
      delivers: true, title: 'Outra', source: '25.md',
      more: [
        APPROVED,
        STARTED,
        { type: 'step_finished', step: 'implement', verdict: 'done' },
        { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
        { type: 'branching', step: 'deliver', branch, commit: commitSha, base },
        { type: 'step_finished', step: 'deliver', verdict: 'done', summary: branch, data: { delivery: { branch, commit: commitSha, base, from: FROM, attention: [] } } },
        { type: 'ended', state: 'delivered' },
        ...tail,
      ],
      ...options,
    });
  }

  /** Prende a trava da execução com um `flock` vivo, e espera que ela esteja presa. O ambiente do mundo faz a limpeza. */
  async hold(id: string): Promise<void> {
    const lock = this.runPath(id, 'lock');
    spawn('flock', ['-o', lock, 'sleep', '60'], { env: this.env, stdio: 'ignore' });
    await until(() => spawnSync('flock', ['-n', lock, 'true'], { env: this.env }).status !== 0);
  }

  /** O `type` de cada evento depois do último `answered` ou `resumed`, com o `step`. */
  history(id: string): string[] {
    const events = this.events(id);
    const start = events.findLastIndex(({ type }) => type === 'answered' || type === 'resumed');
    return events.slice(start + 1).map((event) => {
      const { type, step } = event as { type: string; step?: string };
      return step === undefined ? type : `${type}:${step}`;
    });
  }

  /** Aprova a execução pela linha de comando. Erro se ela não aceita. */
  approve(id: string): void {
    const { code, err } = this.cli('answer', id, 'approved');
    if (code !== 0) throw new Error(`a aprovação saiu com ${code}: ${err}`);
  }

  /** Mata o condutor com SIGKILL, como uma queda faria, e espera que não sobre processo do mundo. */
  async crash(): Promise<void> {
    kill(this.conductor());
    await until(() => this.processes().length === 0);
  }
}

/** Espera uma dependência que falta, e depois a execução fica presa com a trava: a espera escrita à mão de 2 h. */
async function awaitingTwoHours(world: WaitWorld): Promise<void> {
  world.dependent({ age: 7200, asked: 59, more: [APPROVED, WAITING] });
  await world.hold('bbbbbb');
}

/** Aprova a `bbbbbb` com `somar` no ticket, e deixa a dependência juntada sem o nome: a versão não passa mais. */
async function refusedTicket(world: WaitWorld): Promise<void> {
  commit(world, { 'src/f.ts': 'export function somar() {}\n' });
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent({ uses: 'somar' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  commit(world, { 'src/f.ts': 'export function juntar() {}\n' });
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('asked:approve'));
}

/**
 * A `bbbbbb` espera a #25 numa execução nova, `cccccc`, que falhou. Depois de uma queda, ela é cancelada, e vale de novo a
 * `aaaaaa`, que já está na base. O comando da `bbbbbb` falha, para a história parar depois do primeiro passo.
 */
async function joinedInBase(world: WaitWorld): Promise<void> {
  world.delivered('aaaaaa', 'novo.txt', { age: 900 });
  world.merge('aaaaaa');
  world.failed('cccccc', { title: 'Outra de novo' });
  world.dependent({ command: ['false'] });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await world.crash();
  assert.equal(world.cli('cancel', 'cccccc').code, 0);
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
}

const find = (world: World, id: string, type: string): Record<string, any> | undefined =>
  world.events(id).findLast((event) => event.type === type) as Record<string, any> | undefined;

const SCRIPT_TICKET = `${ticket({ names: '' })}\n## Scope\n\n- files: a.txt\n- risk: none\n- after: #25\n`;
const SCRIPT_FLOW = flow('a', { a: script('a', { done: 'delivered' }) });

test('issue 46, critério 1: uma dependência que falta espera antes da vaga, e grava o que falta', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await sleep(1000);
  const waiting = find(world, 'bbbbbb', 'waiting_on')!;
  assert.equal(waiting.step, 'implement');
  assert.equal(waiting.by, 'ticket');
  assert.equal(waiting.reason, 'after: #25');
  assert.deepEqual(waiting.on, [{ issue: '#25' }]);
  assert.deepEqual(world.history('bbbbbb'), ['waiting_on:implement']);
  assert.equal(world.slots(), 0, 'uma execução que espera não ocupa vaga');
});

test('issue 46, critério 1: uma dependência já juntada antes da aprovação segue como hoje, sem evento novo', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.equal(world.history('bbbbbb')[0], 'step_started:implement');
  assert.ok(!world.events('bbbbbb').some(({ type }) => type === 'waiting_on' || type === 'wait_over'));
});

test('issue 46, critério 1: juntada entre o run e a aprovação grava só wait_over, e parte da base de hoje', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent();
  world.merge('aaaaaa');
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  const history = world.history('bbbbbb');
  assert.deepEqual(history.slice(0, 2), ['wait_over:implement', 'step_started:implement']);
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'ready');
  assert.equal(over.base, world.main());
});

test('issue 46, critério 1: com duas dependências, a espera guarda só a que não está na base, e o nome da execução', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.delivered('cccccc', 'mais.txt', { title: 'Terceira', source: '31.md' });
  world.dependent({ after: '#25, cccccc' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  const waiting = find(world, 'bbbbbb', 'waiting_on')!;
  assert.deepEqual(waiting.on, [{ run: 'cccccc' }]);
  assert.equal(waiting.reason, 'after: cccccc');
});

test('issue 46, critério 1: sem aprovação, a dependência espera antes do primeiro passo, e `--now` segue com `released`', async (t) => {
  const world = new WaitWorld(t).write({ flow: SCRIPT_FLOW, scripts: { a: `reply({ verdict: 'done' });` }, ticket: SCRIPT_TICKET });
  const id = world.run();
  await until(() => world.history(id).includes('waiting_on:a'));
  const { code } = world.cli('resume', id, '--now');
  assert.equal(code, 0);
  await until(() => world.history(id).includes('step_started:a'));
  // Depois do primeiro passo, o script pode falhar na caixa: o que importa é a ordem até `step_started`.
  const history = world.history(id);
  const from = history.indexOf('waiting_on:a');
  assert.deepEqual(history.slice(from, from + 3), ['waiting_on:a', 'wait_over:a', 'step_started:a']);
  assert.equal(find(world, id, 'wait_over')!.how, 'released');
});

test('issue 46, critério 1: sem aprovação e com a dependência já juntada, o primeiro passo começa sem espera', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.write({ flow: SCRIPT_FLOW, scripts: { a: `reply({ verdict: 'done' });` }, ticket: SCRIPT_TICKET });
  const id = world.run();
  await until(() => world.history(id).includes('step_started:a'));
  assert.ok(!world.events(id).some(({ type }) => type === 'waiting_on' || type === 'wait_over'));
});

test('issue 46, critério 2: a execução segue sozinha da base nova, em até 10 s, com o nome achado nela', async (t) => {
  const world = new WaitWorld(t).uncached();
  commit(world, { 'src/f.ts': 'export function somar() {}\n' });
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent({ uses: 'somar' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  commit(world, { 'src/g.ts': 'export function somar() {}\n', 'src/f.ts': '\n' });
  const ms = await world.elapsed(async () => {
    world.merge('aaaaaa');
    await until(() => world.events('bbbbbb').some(({ type }) => type === 'wait_over'));
  });
  assert.ok(ms < 10_000, `a execução levou ${ms} ms para seguir`);
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'ready');
  assert.deepEqual(over.on, [{ issue: '#25' }]);
  assert.equal(over.base, world.main());
  assert.equal(over.found.somar, 'src/g.ts:1');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  const history = world.history('bbbbbb');
  assert.ok(history.indexOf('wait_over:implement') < history.indexOf('step_started:implement'));
});

test('issue 46, critério 2: com duas dependências, a junção de uma só não basta; a segunda tem de estar na base', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.delivered('cccccc', 'mais.txt', { title: 'Terceira', source: '31.md' });
  world.dependent({ after: '#25, cccccc' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  world.merge('aaaaaa');
  // A conferência é a cada 5 s: 6 s cobrem uma inteira.
  await sleep(6000);
  assert.deepEqual(world.history('bbbbbb'), ['waiting_on:implement']);
  world.merge('cccccc');
  await until(() => world.history('bbbbbb').includes('wait_over:implement'));
});

test('issue 46, critério 2: uma espera aberta só acaba com wait_over, mesmo que a base da execução já tenha a dependência', async (t) => {
  const world = new WaitWorld(t);
  await joinedInBase(world);
  const history = world.history('bbbbbb');
  assert.deepEqual(history.slice(0, 2), ['wait_over:implement', 'step_started:implement']);
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'ready');
  assert.deepEqual(over.on, [{ issue: '#25' }]);
  assert.equal(over.base, world.main());
});

test('issue 46, critério 2: um ticket que não passa mais na base nova volta à aprovação, e é recusado com o erro', async (t) => {
  const world = new WaitWorld(t);
  await refusedTicket(world);
  assert.deepEqual(world.history('bbbbbb'), ['waiting_on:implement', 'wait_over:implement', 'asked:approve']);
  const json = world.status('bbbbbb');
  assert.equal(json.state, 'waiting');
  assert.equal(json.reason, undefined);
  assert.ok((json.ticket.errors as string[]).some((line) => line.includes('somar não existe')));
  assert.ok(!json.options.includes('approved'));
  assert.ok(json.options.includes('change_ticket') && json.options.includes('cancel'));
  const text = world.cli('status', 'bbbbbb').out;
  assert.ok(text.includes('não passa mais na conferência:') && text.includes('somar não existe'));
  const before = world.events('bbbbbb').length;
  const { code, err } = world.cli('answer', 'bbbbbb', 'approved');
  assert.equal(code, 1);
  assert.ok(err.includes('somar não existe'));
  assert.equal(world.events('bbbbbb').length, before, 'a aprovação recusada não grava evento');
});

test('issue 46, critério 2: change_ticket com o ticket certo leva de volta a seguir, sem outra espera pela mesma', async (t) => {
  const world = new WaitWorld(t);
  await refusedTicket(world);
  fs.writeFileSync(world.path('tickets', '30.md'), ticketText('Depende', { files: 'z.txt', after: '#25' }));
  assert.equal(world.cli('answer', 'bbbbbb', 'change_ticket').code, 0);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.equal(world.history('bbbbbb')[0], 'step_started:implement');
  assert.ok(!world.history('bbbbbb').includes('waiting_on:implement'), 'a versão nova não espera a mesma');
});

test('issue 46, critério 2: cancel numa versão recusada encerra a execução, e não deixa aprovar', async (t) => {
  const world = new WaitWorld(t);
  await refusedTicket(world);
  assert.equal(world.cli('answer', 'bbbbbb', 'cancel').code, 0);
  await until(() => world.history('bbbbbb').includes('ended'));
  const last = world.events('bbbbbb').at(-1)!;
  assert.equal(last.type, 'ended');
  assert.equal((last as Record<string, unknown>).state, 'cancelled');
});

test('issue 46, critério 3: a execução que espera mostra `waiting (dependency)`, com a linha de quem falta', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  await awaitingTwoHours(world);
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  const shown = lines.filter((line) => ['estado', 'aguardando', 'motivo', 'para seguir', 'para continuar'].some((start) => line.startsWith(start)));
  assert.deepEqual(shown, [
    'estado: waiting (dependency)',
    'aguardando: execução aaaaaa (Outra), falhou em implement; continua sozinha quando ela for juntada na main',
    'motivo: o ticket pede (after: #25)',
    'para seguir sem esperar: ovenbird resume bbbbbb --now',
  ]);
  const total = lines.find((line) => line.startsWith('total:'))!;
  assert.equal(total.slice(total.lastIndexOf(',') + 1).trim(), 'fora 59 s esperando você e 2 h esperando outra execução');
  const json = world.status('bbbbbb');
  assert.deepEqual(json.waits_for, [{ issue: '#25', run: 'aaaaaa', state: 'failed', by: 'ticket', reason: 'after: #25', stuck: 'a execução aaaaaa falhou em implement' }]);
  assert.equal(json.question, undefined);
  assert.ok(json.times.waiting_dependency >= 7200 && json.times.waiting_dependency < 7260, `${json.times.waiting_dependency}`);
});

test('issue 46, critério 3: sem nenhuma execução, a linha diz que ela ainda não foi iniciada', async (t) => {
  const world = new WaitWorld(t);
  await awaitingTwoHours(world);
  const json = world.status('bbbbbb');
  assert.deepEqual(json.waits_for, [{ issue: '#25', run: null, state: null, by: 'ticket', reason: 'after: #25', stuck: 'nenhuma execução da #25 foi iniciada' }]);
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  assert.ok(lines.includes('aguardando: #25: nenhuma execução foi iniciada; continua sozinha quando ela for juntada na main'));
});

test('issue 46, critério 3: uma dependência citada pelo nome da execução aparece como o nome, sem issue', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  world.dependent({ after: 'aaaaaa', age: 7200, asked: 59, more: [APPROVED, waitingOn([{ run: 'aaaaaa' }], 'after: aaaaaa')] });
  await world.hold('bbbbbb');
  const json = world.status('bbbbbb');
  assert.deepEqual(json.waits_for, [{ issue: null, run: 'aaaaaa', state: 'failed', by: 'ticket', reason: 'after: aaaaaa', stuck: 'a execução aaaaaa falhou em implement' }]);
});

test('issue 46, critério 3: uma execução que não existe não acaba com a espera, e diz por quê', async (t) => {
  const world = new WaitWorld(t);
  world.dependent({ after: 'cccccc', age: 7200, asked: 59, more: [APPROVED, waitingOn([{ run: 'cccccc' }], 'after: cccccc')] });
  await world.hold('bbbbbb');
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  assert.ok(lines.includes('aguardando: cccccc: não deu para conferir: a execução cccccc não existe mais'));
  assert.ok(!lines.some((line) => line.includes('continua sozinha')));
});

test('issue 46, critério 3: na lista, quem espera outra vem depois de quem espera a pessoa, e `pending` não a mostra', async (t) => {
  const world = new WaitWorld(t);
  world.place('aaaaaa', { title: 'Outra', source: '25.md', delivers: true, age: 9000, more: [APPROVED, STARTED] });
  await world.hold('aaaaaa');
  world.dependent({ age: 5, more: [APPROVED, WAITING] });
  await world.hold('bbbbbb');
  world.place('cccccc', { title: 'Terceira', source: '31.md', age: 900 });
  world.failed('dddddd', { title: 'Quarta', source: '32.md', age: 0 });
  const rows = JSON.parse(world.cli('status', '--json').out) as { id: string; state: string; reason?: string }[];
  assert.deepEqual(rows.map((row) => row.id), ['cccccc', 'bbbbbb', 'dddddd', 'aaaaaa']);
  const waiting = rows.find((row) => row.id === 'bbbbbb')!;
  assert.equal(waiting.state, 'waiting');
  assert.equal(waiting.reason, 'dependency');
  const pending = JSON.parse(world.cli('pending', '--json').out) as { items: { run: string }[] };
  assert.deepEqual(pending.items.map((item) => item.run).sort(), ['cccccc', 'dddddd']);
});

test('issue 46, critério 4: resume --now com o condutor vivo segue em até 5 s, da base de hoje', async (t) => {
  const world = new WaitWorld(t).uncached();
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  commit(world, { 'x.txt': 'x\n' });
  let res: ReturnType<World['cli']> = { code: -1, out: '', err: '' };
  const ms = await world.elapsed(async () => {
    res = world.cli('resume', 'bbbbbb', '--now');
    await until(() => world.events('bbbbbb').some(({ type }) => type === 'wait_over'));
  });
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out.trim(), 'a execução bbbbbb vai seguir sem esperar #25');
  assert.ok(ms < 5000, `a execução levou ${ms} ms para seguir`);
  assert.equal(find(world, 'bbbbbb', 'wait_over')!.how, 'released');
  assert.equal(find(world, 'bbbbbb', 'wait_over')!.base, world.main());
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.deepEqual(world.history('bbbbbb').slice(0, 3), ['waiting_on:implement', 'wait_over:implement', 'step_started:implement']);
});

test('issue 46, critério 4: resume e answer numa execução que não espera, ou que espera a pessoa, são recusados', async (t) => {
  const world = new WaitWorld(t);
  world.place('cccccc', { title: 'Terceira', source: '31.md', age: 900 });
  await awaitingTwoHours(world);
  const before = world.events('bbbbbb').length;
  const beforeC = world.events('cccccc').length;
  const a = world.cli('resume', 'cccccc', '--now');
  assert.equal(a.code, 1);
  assert.ok(a.err.includes('a execução cccccc não espera outra execução'), a.err);
  const b = world.cli('resume', 'bbbbbb');
  assert.equal(b.code, 1);
  assert.ok(b.err.includes('a execução bbbbbb continua sozinha; para seguir sem esperar: ovenbird resume bbbbbb --now'), b.err);
  const c = world.cli('answer', 'bbbbbb', 'approved');
  assert.equal(c.code, 1);
  assert.ok(c.err.includes('espera outra execução'), c.err);
  assert.equal(world.events('bbbbbb').length, before, 'nenhuma recusa grava evento na que espera');
  assert.equal(world.events('cccccc').length, beforeC);
});

test('issue 46, critério 4: resume --now sem condutor que atenda recusa com 1, e deixa o pedido na pasta', async (t) => {
  const world = new WaitWorld(t);
  await awaitingTwoHours(world);
  const before = world.events('bbbbbb').length;
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('o condutor não atendeu em 5 segundos; o pedido continua valendo para ele'), r.err);
  assert.ok(fs.existsSync(world.runPath('bbbbbb', 'now')));
  assert.equal(world.events('bbbbbb').length, before);
});

test('issue 46, critério 4: seguir sem esperar não espera de novo pelas mesmas, mas uma dependência nova é esperada', async (t) => {
  const world = new WaitWorld(t);
  commit(world, { 'src/f.ts': 'export function somar() {}\n' });
  world.delivered('cccccc', 'mais.txt', { title: 'Terceira', source: '31.md' });
  world.dependent({ uses: 'somar' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  commit(world, { 'src/f.ts': 'export function juntar() {}\n' });
  assert.equal(world.cli('resume', 'bbbbbb', '--now').code, 0);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'released');
  assert.ok((over.errors as string[]).some((line) => line.includes('somar não existe')));
  fs.writeFileSync(world.path('tickets', '30.md'), ticketText('Depende', { files: 'z.txt', after: '#25, cccccc' }));
  assert.equal(world.cli('answer', 'bbbbbb', 'change_ticket').code, 0);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  const waiting = find(world, 'bbbbbb', 'waiting_on')!;
  assert.deepEqual(waiting.on, [{ run: 'cccccc' }]);
  assert.equal(waiting.reason, 'after: cccccc');
});

test('issue 46, critério 4: resume --now numa execução que já passou da espera e falhou no passo é recusado', async (t) => {
  const world = new WaitWorld(t);
  await joinedInBase(world);
  await until(() => world.events('bbbbbb').at(-1)?.type === 'failed');
  const before = world.events('bbbbbb').length;
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 1);
  assert.equal(r.out, '');
  assert.equal(r.err.trim(), 'a execução bbbbbb não espera outra execução');
  assert.equal(world.events('bbbbbb').length, before);
});

/**
 * A `bbbbbb` espera `#25, cccccc`, com a #25 já na `main`. Durante a espera nasce a `dddddd`, outra execução da #25, e
 * depois a `cccccc` é juntada: agora só falta a #25, que o `waiting_on` não cita.
 */
async function missingLater(world: WaitWorld): Promise<void> {
  world.delivered('aaaaaa', 'novo.txt', { age: 900 });
  world.delivered('cccccc', 'mais.txt', { title: 'Terceira', source: '31.md' });
  world.dependent({ after: '#25, cccccc' });
  world.merge('aaaaaa');
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  assert.deepEqual(find(world, 'bbbbbb', 'waiting_on')!.on, [{ run: 'cccccc' }]);
  world.failed('dddddd', { title: 'Segunda parte', source: '25-2.md', age: 0 });
  world.merge('cccccc');
}

test('issue 46, critério 3: uma dependência que passa a faltar durante a espera aparece no status', async (t) => {
  const world = new WaitWorld(t);
  await missingLater(world);
  // Escrita à mão e com a trava presa, para o `status` ler a espera também dentro da caixa.
  await world.crash();
  await world.hold('bbbbbb');
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  assert.deepEqual(lines.filter((line) => ['estado', 'aguardando', 'motivo', 'para seguir'].some((start) => line.startsWith(start))), [
    'estado: waiting (dependency)',
    'aguardando: execução dddddd (Segunda parte), falhou em implement; continua sozinha quando ela for juntada na main',
    'motivo: o ticket pede (after: #25)',
    'para seguir sem esperar: ovenbird resume bbbbbb --now',
  ]);
  assert.deepEqual(world.status('bbbbbb').waits_for, [{ issue: '#25', run: 'dddddd', state: 'failed', by: 'ticket', reason: 'after: #25', stuck: 'a execução dddddd falhou em implement' }]);
});

test('issue 46, critério 3: uma execução que não cria uma branch mostra o estado dela, e por que não dá para conferir', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa', { delivers: false });
  await awaitingTwoHours(world);
  assert.deepEqual(world.status('bbbbbb').waits_for, [{ issue: '#25', run: 'aaaaaa', state: 'failed', by: 'ticket', reason: 'after: #25', stuck: 'não deu para conferir #25: a execução aaaaaa não cria uma branch' }]);
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  assert.ok(lines.includes('aguardando: #25: não deu para conferir: a execução aaaaaa não cria uma branch'));
});

test('issue 46, critério 4: resume --now solta a dependência que passou a faltar durante a espera', async (t) => {
  const world = new WaitWorld(t);
  await missingLater(world);
  // Mais de uma conferência inteira: a #25 a mantém esperando.
  await sleep(6000);
  assert.deepEqual(world.history('bbbbbb'), ['waiting_on:implement']);
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim(), 'a execução bbbbbb vai seguir sem esperar #25');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'released');
  assert.deepEqual(over.on, [{ issue: '#25' }]);
});

test('issue 46, critério 5: depois da queda, resume --now também solta a que passou a faltar', async (t) => {
  const world = new WaitWorld(t);
  await missingLater(world);
  await world.crash();
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim(), 'a execução bbbbbb vai seguir sem esperar #25');
  await until(() => world.history('bbbbbb').includes('wait_over:implement'));
  assert.deepEqual(find(world, 'bbbbbb', 'wait_over')!.on, [{ issue: '#25' }]);
});

test('issue 46, critério 2: consertado o repositório que impedia o ticket, change_ticket aceita o mesmo texto', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent({ delivers: true });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  // Uma branch chamada `ovenbird` impede qualquer `ovenbird/...`: é o repositório, e não o ticket.
  world.git('branch', 'ovenbird');
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  assert.ok(find(world, 'bbbbbb', 'wait_over')!.errors[0].includes('já existe uma branch chamada ovenbird'));
  const still = world.cli('answer', 'bbbbbb', 'change_ticket');
  assert.equal(still.code, 1);
  assert.ok(still.err.includes('já existe uma branch chamada ovenbird'), still.err);
  world.git('branch', '-m', 'ovenbird', 'outra');
  const fixed = world.cli('answer', 'bbbbbb', 'change_ticket');
  assert.equal(fixed.code, 0, fixed.err);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
});

test('issue 46, critério 2: um commit que conserta o repositório depois da espera destrava o mesmo texto, na base de hoje', async (t) => {
  const world = new WaitWorld(t);
  await refusedTicket(world);
  const waited = find(world, 'bbbbbb', 'wait_over')!.base;
  commit(world, { 'src/f.ts': 'export function somar() {}\n' });
  assert.notEqual(world.main(), waited);
  const fixed = world.cli('answer', 'bbbbbb', 'change_ticket');
  assert.equal(fixed.code, 0, fixed.err);
  const answered = find(world, 'bbbbbb', 'answered')!;
  assert.equal(answered.base, world.main());
  assert.equal(answered.ticket.found.somar, 'src/f.ts:1');
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.equal(world.history('bbbbbb')[0], 'step_started:implement');
});

test('issue 46, critério 3: depois de uma queda, o tempo esperado antes dela continua sendo da espera por outra', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await sleep(4000);
  await world.crash();
  const dead = world.status('bbbbbb').times;
  assert.ok(dead?.waiting_dependency >= 3, JSON.stringify(dead));
  assert.equal(world.cli('cancel', 'bbbbbb').code, 0);
  const ended = world.status('bbbbbb').times;
  assert.ok(ended.waiting_dependency >= 3, JSON.stringify(ended));
});

test('issue 46, critério 5: queda na espera mostra `failed (interrupted)`, e resume volta à espera', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await world.crash();
  const json = world.status('bbbbbb');
  assert.equal(json.state, 'failed');
  assert.equal(json.reason, 'interrupted');
  await until(() => (world.notices().at(-1)?.at(-1) ?? '').endsWith('parou no passo implement (interrupted): o condutor morreu; veja com ovenbird pending'));
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  assert.ok(!world.history('bbbbbb').includes('wait_over:implement'));
  await world.crash();
  world.merge('aaaaaa');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.deepEqual(world.history('bbbbbb').slice(0, 2), ['wait_over:implement', 'step_started:implement']);
});

test('issue 46, critério 5: resume --now depois da queda segue com `released`, e grava que o condutor caiu', async (t) => {
  const world = new WaitWorld(t);
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await world.crash();
  commit(world, { 'x.txt': 'x\n' });
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim(), 'a execução bbbbbb vai seguir sem esperar #25');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  const resumed = find(world, 'bbbbbb', 'resumed')!;
  assert.equal(resumed.reason, 'interrupted');
  assert.ok(typeof resumed.died_at === 'string');
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'released');
  assert.equal(over.base, world.main());
});

test('issue 46, critério 5: resume --now depois da queda solta só as dependências que a espera citava', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.delivered('cccccc', 'mais.txt', { title: 'Terceira', source: '31.md' });
  world.dependent({ after: '#25, cccccc' });
  world.merge('aaaaaa');
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  assert.deepEqual(find(world, 'bbbbbb', 'waiting_on')!.on, [{ run: 'cccccc' }]);
  await world.crash();
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim(), 'a execução bbbbbb vai seguir sem esperar cccccc');
  await until(() => world.history('bbbbbb').includes('wait_over:implement'));
  const over = find(world, 'bbbbbb', 'wait_over')!;
  assert.equal(over.how, 'released');
  assert.deepEqual(over.on, [{ run: 'cccccc' }]);
});

test('issue 46, critério 5: resume sem --now apaga um pedido antigo, e a espera volta', async (t) => {
  const world = new WaitWorld(t);
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await world.crash();
  fs.writeFileSync(world.runPath('bbbbbb', 'now'), '');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  assert.ok(!world.history('bbbbbb').includes('wait_over:implement'));
  assert.ok(!fs.existsSync(world.runPath('bbbbbb', 'now')));
});

test('issue 46, critério 5: cancel durante a espera encerra em até 5 s, e não muda a outra', async (t) => {
  const world = new WaitWorld(t).uncached();
  world.failed('aaaaaa');
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  const before = world.events('aaaaaa').length;
  let code: number | null = -1;
  const ms = await world.elapsed(async () => {
    code = world.cli('cancel', 'bbbbbb').code;
  });
  assert.equal(code, 0);
  assert.ok(ms < 5000, `o cancelamento levou ${ms} ms`);
  assert.deepEqual(world.history('bbbbbb'), ['waiting_on:implement', 'ended']);
  assert.equal(world.events('aaaaaa').length, before);
});

test('issue 46, critério 5: cancel depois da queda encerra a execução como cancelada', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  world.dependent();
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await world.crash();
  assert.equal(world.cli('cancel', 'bbbbbb').code, 0);
  const last = world.events('bbbbbb').at(-1)! as Record<string, unknown>;
  assert.equal(last.type, 'ended');
  assert.equal(last.state, 'cancelled');
});

test('issue 46, critério 5: o resumed de uma execução que falhou por outro motivo guarda esse motivo, e não é queda', async (t) => {
  const world = new WaitWorld(t);
  world.dependent({
    age: 7200, asked: 59,
    more: [APPROVED, WAITING, { type: 'failed', step: 'implement', reason: 'copy_broken', detail: 'a cópia quebrou' }],
  });
  const r = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(r.code, 0, r.err);
  await until(() => world.history('bbbbbb').includes('wait_over:implement'));
  const resumed = find(world, 'bbbbbb', 'resumed')!;
  assert.equal(resumed.reason, 'copy_broken');
  assert.ok(!('died_at' in resumed));
  assert.equal(find(world, 'bbbbbb', 'wait_over')!.how, 'released');
});

// Os testes abaixo abrem outra caixa (processos de agente e o git de entrega): o `bwrap` da caixa desta execução não os deixa rodar.
test('issue 46, critério 2: a execução que espera entrega na base nova, depois que a dependência é juntada', async (t) => {
  const world = new DeliveryWorld(t);
  const first = await world.through();
  assert.equal(first.status.state, 'delivered');
  world.claude({
    tester: [proof({ 'case-1': [sees('m.frete(50)'), '5'], 'case-2': [sees('m.frete(100)'), '0'] })],
    planner: ['plan();'],
    implementer: [`fs.writeFileSync('src/total.mjs', fs.readFileSync('src/total.mjs', 'utf8').replace(': 15', ': 5')); answer('done', { summary: 'troquei o frete' });`],
  });
  const text = `${promised({
    criteria: '1. WHEN o total é 50 THEN the system SHALL cobrar frete `5`\n2. WHEN o total é 100 THEN the system SHALL cobrar frete `0`',
    cases: [
      caseText('case-1', { old_code: 'fails', level: 'api', action: 'chamar `frete(50)`', expected: 'devolve `5`' }),
      caseText('case-2', { criterion: '2', level: 'api', action: 'chamar `frete(100)`', expected: 'devolve `0`' }),
    ].join('\n'),
  })}\n## Scope\n\n- files: src/total.mjs\n- risk: none\n- after: ${first.id}\n`;
  fs.writeFileSync(world.path('ticket.md'), text);
  const id = world.run();
  await world.settled(id);
  world.approve(id);
  await until(() => world.events(id).some(({ type }) => type === 'waiting_on'));
  world.git('merge', '-q', '--no-ff', '-m', `junta ${first.id}`, BRANCH(first.id));
  await until(() => world.events(id).some(({ type }) => type === 'wait_over'));
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered');
  const main = world.git('rev-parse', 'main').trim();
  const over = world.events(id).findLast((event) => event.type === 'wait_over') as { base?: string } | undefined;
  assert.equal(over?.base, main);
  assert.equal(finished(world, id, 'deliver')[0].data.delivery.base, main);
  assert.equal(finished(world, id, 'prove_old')[0].verdict, 'ready');
});

test('issue 46, critério 4: change_ticket com código já feito guarda a base antiga, e a base nova chega à cópia', async (t) => {
  const world = new AgentWorld(t, {
    script: { implementer: [`${EDIT} answer('contradiction');`, `fs.writeFileSync('novo.txt', fs.readFileSync('src/color.ts', 'utf8')); answer('done');`] },
  });
  const id = await world.approved();
  await world.settled(id);
  assert.ok(world.events(id).some((event) => event.type === 'asked' && (event as Record<string, unknown>).step === 'ask'));
  fs.writeFileSync(world.path('ticket.md'), `${ticket({ title: 'Outro texto' })}\n## Scope\n\n- files: src/color.ts\n- risk: none\n- after: #25\n`);
  assert.equal(world.cli('answer', id, 'change_ticket').code, 0);
  await world.settled(id);
  world.approve(id);
  await until(() => world.events(id).some((event) => event.type === 'waiting_on'));
  commit(world, { 'src/color.ts': '// base nova\nexport const formatColor = () => "#036";\n' });
  assert.equal(world.cli('resume', id, '--now').code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.delivered(id, 'src/color.ts', 'changes-1.patch'), 'export const formatColor = () => "#0af";\n');
  assert.ok(world.delivered(id, 'novo.txt').includes('// base nova'));
  const over = world.events(id).findLast((event) => event.type === 'wait_over') as { base?: string } | undefined;
  assert.equal(over?.base, world.git('rev-parse', 'HEAD').trim());
});

// Issue 46, segunda parte: o nome que ainda não existe, e o que a pessoa precisa fazer quando a espera só acaba com ela.

/** Um projeto e um ticket na pasta do mundo, para `check` e `run` com os caminhos dele. O fluxo é o da aprovação. */
function projectWith(world: WaitWorld, text: string): void {
  // Outra pasta que a do `place`: ele escreve o fluxo dele em `fluxo/`.
  const flowFile = world.path('projeto', 'flow.json');
  fs.mkdirSync(path.dirname(flowFile), { recursive: true });
  fs.writeFileSync(flowFile, JSON.stringify(FLOW));
  fs.writeFileSync(world.path('project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: flowFile }));
  fs.writeFileSync(world.path('ticket.md'), text);
}

const PRECISA = 'precisa de você: ';
/** As linhas `precisa de você: ` do status, sem o começo. */
const needs = (world: WaitWorld, id: string): string[] =>
  world.cli('status', id).out.split('\n').map((line) => line.trim()).filter((line) => line.startsWith(PRECISA)).map((line) => line.slice(PRECISA.length));
/** O corpo dos avisos `precisa de você: ` que a espera mandou, na ordem. */
const warnings = (world: WaitWorld): string[] => world.notices().map((args) => args.at(-1) ?? '').filter((body) => body.startsWith(PRECISA));
const NOBODY = 'nenhuma execução da #25 foi iniciada';
const ENTREGA = (id: string, branch: string, dependent: string): string =>
  `a entrega de ${id} está pronta em ${branch}; junte-a na main deste repositório, ou atualize-a, se já foi juntada no GitHub; se a main daqui já a tem: ovenbird resume ${dependent} --now`;

test('issue 46, segunda parte, critério 1: uma linha por nome que ainda não existe, com a dependência e a partida', () => {
  const { ticket } = readTicket(ticketText('Depende', { files: 'z.txt', after: '#25', uses: 'calcularFrete' }));
  const lines = (waits: string[]): string[] => pendingNames(ticket, {}, { waits, start: 'main' });
  assert.deepEqual(lines(['#25']), ['calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta']);
  assert.deepEqual(lines(['#25', '#26']), ['calcularFrete ainda não existe na main; será conferido quando #25 e #26 ficarem prontas']);
  assert.deepEqual(lines(['#25', '#26', '#27']), ['calcularFrete ainda não existe na main; será conferido quando #25, #26 e #27 ficarem prontas']);
  assert.deepEqual(lines([]), [], 'sem espera, não há linha');
  assert.deepEqual(pendingNames(ticket, { calcularFrete: 'src/frete.ts:1' }, { waits: ['#25'], start: 'main' }), [], 'um nome já achado não tem linha');
  // Dois nomes, um por linha, na ordem em que os casos os usam.
  const two = readTicket(ticketText('Depende', { files: 'z.txt', after: '#25', uses: 'calcularFrete, somarTudo' })).ticket;
  assert.deepEqual(pendingNames(two, {}, { waits: ['#25'], start: 'main' }), [
    'calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta',
    'somarTudo ainda não existe na main; será conferido quando #25 ficar pronta',
  ]);
  // Um nome que o ticket define em ## Names não é pendente, mesmo com a dependência por juntar.
  const defined = { cases: two.cases, names: [{ name: 'calcularFrete', text: 'função nova' }, { name: 'somarTudo', text: 'soma' }] };
  assert.deepEqual(pendingNames(defined, {}, { waits: ['#25'], start: 'main' }), [], 'nomes definidos em ## Names não esperam nada');
});

test('issue 46, segunda parte, critério 1: um nome que dois casos usam aparece uma vez na linha', () => {
  const text = ticketText('Depende', { files: 'z.txt', after: '#25', uses: 'calcularFrete' }).replace(
    '- uses: calcularFrete',
    '- uses: calcularFrete\n\n### outro caso\n\n- criterion: 1\n- level: command\n- action: ler o texto\n- expected: `novo`\n- uses: calcularFrete',
  );
  const { ticket } = readTicket(text);
  assert.equal(ticket.cases.length, 2);
  assert.deepEqual(pendingNames(ticket, {}, { waits: ['#25'], start: 'main' }), ['calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta']);
});

test('issue 46, segunda parte, critério 1: checkTicket deixa passar o nome que falta só com dependência por juntar, e recusa sem ela', async (t) => {
  const world = new WaitWorld(t);
  const text = ticketText('Depende', { files: 'z.txt', after: '#25', uses: 'calcularFrete' });
  const version = await checkTicket(text, 1, world.path('repo'), FLOW, undefined, undefined, false, [], true);
  assert.deepEqual(version.found, {});
  await assert.rejects(checkTicket(text, 1, world.path('repo'), FLOW), /calcularFrete não existe/);
});

test('issue 46, segunda parte, critério 1: com dependência por juntar, um caso com old_code: fails que usa um nome de ## Names continua recusado', async (t) => {
  const world = new WaitWorld(t);
  const PROOF = flow('approve', proofSteps()) as unknown as Flow;
  const text = (uses: string): string => `${ticket({
    names: '- somaTudo: função nova',
    cases: [caseText('case-1', { old_code: 'fails', uses }), caseText('case-2', { criterion: '2', uses: 'somaTudo' })].join('\n'),
  })}\n## Scope\n\n- files: a.txt\n- risk: none\n- after: #25\n`;
  // O nome que a dependência vai criar é aceito, até num caso com old_code: fails.
  const version = await checkTicket(text('calcularFrete'), 1, world.path('repo'), PROOF, undefined, undefined, false, [], true);
  assert.deepEqual(version.found, {});
  // Um nome de ## Names não existe no código antigo: o caso que o usa com old_code: fails é recusado, com uma linha só.
  await assert.rejects(checkTicket(text('calcularFrete, somaTudo'), 1, world.path('repo'), PROOF, undefined, undefined, false, [], true), (error: Error) =>
    error.message.split('\n').length === 1 && error.message.includes('case-1: precisa falhar no código antigo, mas depende de somaTudo, que ainda não existe nele'));
});

test('issue 46, segunda parte, critério 1: check aceita o nome com a dependência por juntar e mostra a linha; recusa sem espera', (t) => {
  const world = new WaitWorld(t);
  projectWith(world, ticketText('Depende', { files: 'z.txt', after: '#25', uses: 'calcularFrete' }));
  const waiting = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(waiting.code, 0, waiting.err);
  const err = waiting.err.split('\n').map((line) => line.trim());
  const at = err.indexOf('depende de #25: nenhuma execução foi iniciada');
  assert.ok(at >= 0, waiting.err);
  assert.equal(err[at + 1], 'calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta');
  // Com a dependência já na main, o nome não tem onde esperar: o ticket é recusado.
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  const joined = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(joined.code, 1);
  assert.ok(joined.err.includes('calcularFrete não existe'), joined.err);
  // Sem `after`, o mesmo nome também é recusado.
  projectWith(world, ticketText('Depende', { files: 'z.txt', uses: 'calcularFrete' }));
  const none = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(none.code, 1);
  assert.ok(none.err.includes('calcularFrete não existe'), none.err);
});

test('issue 46, segunda parte, critério 1: a aprovação mostra a linha do nome logo depois de depende de', (t) => {
  const world = new WaitWorld(t);
  world.dependent({ uses: 'calcularFrete' });
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  const at = lines.indexOf(`depende de #25: ${NOBODY.replace('da #25 ', '')}`);
  assert.ok(at >= 0, lines.join('\n'));
  assert.equal(lines[at + 1], 'calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta');
});

test('issue 46, segunda parte, critério 1: change_ticket aceita o nome com uma dependência ainda por juntar', (t) => {
  const world = new WaitWorld(t);
  world.dependent({ uses: 'calcularFrete' });
  fs.writeFileSync(world.path('tickets', '30.md'), ticketText('Depende', { files: 'y.txt', after: '#25', uses: 'calcularFrete' }));
  const { code, err } = world.cli('answer', 'bbbbbb', 'change_ticket');
  assert.equal(code, 0, err);
  assert.equal(find(world, 'bbbbbb', 'answered')?.ticket?.version, 2);
});

test('issue 46, segunda parte, critério 1: change_ticket recusa o nome sem dependência, ou com todas já na main', (t) => {
  const world = new WaitWorld(t);
  // A dependência já está na main quando a execução parte: não há espera, e o nome só existe se alguém o criou.
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.dependent({ uses: 'calcularFrete' });
  for (const after of ['#25', undefined]) {
    fs.writeFileSync(world.path('tickets', '30.md'), ticketText('Depende', { files: 'y.txt', after, uses: 'calcularFrete' }));
    const before = world.events('bbbbbb').length;
    const { code, err } = world.cli('answer', 'bbbbbb', 'change_ticket');
    assert.equal(code, 1, `after: ${after}`);
    assert.ok(err.includes('calcularFrete não existe'), err);
    assert.equal(world.events('bbbbbb').length, before, 'a recusa não grava evento');
  }
});

test('issue 46, segunda parte, critério 1: change_ticket recusa o nome se a única dependência foi solta com --now', async (t) => {
  const world = new WaitWorld(t);
  world.dependent({ uses: 'calcularFrete' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  assert.equal(world.cli('resume', 'bbbbbb', '--now').code, 0);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  fs.writeFileSync(world.path('tickets', '30.md'), ticketText('Depende', { files: 'y.txt', after: '#25', uses: 'calcularFrete' }));
  const { code, err } = world.cli('answer', 'bbbbbb', 'change_ticket');
  assert.equal(code, 1);
  assert.ok(err.includes('calcularFrete não existe'), err);
});

test('issue 46, segunda parte, critério 1: change_ticket depois da junção acha o nome na main de hoje, e a aprovação segue com wait_over', async (t) => {
  const world = new WaitWorld(t);
  // A dependência é juntada depois que a execução partiu, e o nome nasce na main depois da base dela: a base não o tem, a de hoje tem.
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent({ uses: 'juntar' });
  world.merge('aaaaaa');
  commit(world, { 'src/f.ts': 'export function juntar() {}\n' });
  fs.writeFileSync(world.path('tickets', '30.md'), ticketText('Depende', { files: 'y.txt', after: '#25', uses: 'juntar' }));
  const { code, err } = world.cli('answer', 'bbbbbb', 'change_ticket');
  assert.equal(code, 0, err);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.deepEqual(world.history('bbbbbb').slice(0, 2), ['wait_over:implement', 'step_started:implement']);
  assert.equal(find(world, 'bbbbbb', 'wait_over')?.found.juntar?.startsWith('src/f.ts'), true);
});

test('issue 46, segunda parte, critério 2: depois da junção, a espera acaba com o nome achado na base nova, e o passo segue', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'src/frete.ts', { text: 'export function calcularFrete() {}\n', title: 'Outra', source: '25.md' });
  world.dependent({ uses: 'calcularFrete' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.deepEqual(world.history('bbbbbb').slice(0, 3), ['waiting_on:implement', 'wait_over:implement', 'step_started:implement']);
  assert.ok(String(find(world, 'bbbbbb', 'wait_over')?.found.calcularFrete).startsWith('src/frete.ts'));
});

test('issue 46, segunda parte, critério 2: se o nome continua sem existir, a espera acaba na aprovação com o erro, também com resume --now', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.dependent({ uses: 'calcularFrete' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  assert.deepEqual(world.history('bbbbbb').slice(0, 3), ['waiting_on:implement', 'wait_over:implement', 'asked:approve']);
  assert.ok(world.cli('status', 'bbbbbb').out.includes('calcularFrete não existe'));
  // Outra dependência, solta com --now antes de o nome existir: volta à aprovação do mesmo jeito.
  world.place('cccccc', { title: 'Terceira', source: '31.md', after: '#27', uses: 'calcularFrete' });
  world.approve('cccccc');
  await until(() => world.history('cccccc').includes('waiting_on:implement'));
  assert.equal(world.cli('resume', 'cccccc', '--now').code, 0);
  await until(() => world.events('cccccc').at(-1)?.type === 'asked');
  const over = find(world, 'cccccc', 'wait_over');
  assert.equal(over?.how, 'released');
  assert.ok(String(over?.errors?.[0]).includes('calcularFrete não existe'), JSON.stringify(over));
});

test('issue 46, segunda parte, critério 2: num fluxo sem base, o nome que não veio com a junção feita antes da aprovação volta à aprovação', async (t) => {
  const world = new WaitWorld(t);
  projectWith(world, ticketText('Depende', { files: 'z.txt', after: '#25', uses: 'calcularFrete' }));
  const run = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(run.code, 0, run.err);
  // O `run` mostra a linha do nome logo depois da dependência que ainda não foi juntada.
  const lines = run.err.split('\n').map((line) => line.trim());
  const at = lines.indexOf('depende de #25: nenhuma execução foi iniciada');
  assert.ok(at >= 0, run.err);
  assert.equal(lines[at + 1], 'calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta');
  const id = run.out.trim();
  await until(() => world.history(id).includes('asked:approve'));
  await world.settled(id);
  assert.equal(find(world, id, 'run_created')?.base, undefined, 'sem base, a execução não grava uma');
  // A #25 é juntada antes da aprovação, mas sem o nome: a espera acaba na aprovação, com o erro.
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.approve(id);
  await until(() => world.history(id).includes('asked:approve'));
  assert.deepEqual(world.history(id), ['wait_over:implement', 'asked:approve']);
  const over = find(world, id, 'wait_over');
  assert.equal(over?.how, 'ready');
  assert.ok(String(over?.errors?.[0]).includes('calcularFrete não existe'), JSON.stringify(over));
});

test('issue 46, segunda parte, critério 3: uma execução parada num limite espera você, e a que não dá para conferir diz por quê', async (t) => {
  const world = new WaitWorld(t);
  // cccccc para num limite de gasto: é quem a pessoa precisa retomar.
  world.place('cccccc', { title: 'Vinte e duas', source: '22.md', delivers: true, more: [APPROVED, STARTED, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'o gasto chegou ao limite' }] });
  // aaaaaa é a #25 que falhou sem branch: não dá para conferir a dependência.
  world.failed('aaaaaa', { delivers: false });
  // dddddd é citada pelo nome, e o repositório dela sumiu.
  world.failed('dddddd', { title: 'Sumida', source: '26.md' });
  const projectFile = world.runPath('dddddd', 'project.json');
  const project = JSON.parse(fs.readFileSync(projectFile, 'utf8')) as { repository: string };
  project.repository = world.path('sumiu');
  fs.writeFileSync(projectFile, JSON.stringify(project));
  world.dependent({
    after: '#22, #25, dddddd', age: 7200, asked: 59,
    more: [APPROVED, waitingOn([{ issue: '#22' }, { issue: '#25' }, { run: 'dddddd' }], 'after: #22, #25, dddddd')],
  });
  await world.hold('bbbbbb');
  const expected = [
    'a execução cccccc espera você',
    'não deu para conferir #25: a execução aaaaaa não cria uma branch',
    'não deu para conferir dddddd: o repositório dela não existe mais',
  ];
  const stuck = world.status('bbbbbb').waits_for.map((item: { stuck: string | null }) => item.stuck);
  assert.deepEqual(stuck, expected);
  assert.deepEqual(needs(world, 'bbbbbb'), expected);
});

test('issue 46, segunda parte, critério 3: cada motivo sai no --json e no status com a mesma frase, e null para a que anda', async (t) => {
  const world = new WaitWorld(t);
  world.place('aaaaaa', { title: 'Vinte e uma', source: '21.md', delivers: true, more: [APPROVED, STARTED] });
  await world.hold('aaaaaa');
  world.place('cccccc', { title: 'Vinte e duas', source: '22.md', delivers: true });
  world.failed('dddddd', { title: 'Vinte e tres', source: '23.md' });
  world.delivered('eeeeee', 'e2.txt', { title: 'Vinte e quatro', source: '24.md' });
  world.delivered('ffffff', 'f.txt', { title: 'Vinte e cinco', source: '25.md', tail: [{ type: 'reviewed', result: 'refused', text: '' }] });
  world.place('gggggg', { title: 'Vinte e seis', source: '26.md', delivers: true, more: [APPROVED, { type: 'ended', state: 'cancelled' }] });
  world.dependent({
    after: '#21, #22, #23, #24, #25, gggggg, #27', age: 7200, asked: 59,
    more: [APPROVED, waitingOn([{ issue: '#21' }, { issue: '#22' }, { issue: '#23' }, { issue: '#24' }, { issue: '#25' }, { run: 'gggggg' }, { issue: '#27' }], 'after: #21, #22, #23, #24, #25, gggggg, #27')],
  });
  await world.hold('bbbbbb');
  const stuck = world.status('bbbbbb').waits_for.map((item: { stuck: string | null }) => item.stuck);
  assert.deepEqual(stuck, [
    null,
    'a execução cccccc espera você',
    'a execução dddddd falhou em implement',
    ENTREGA('eeeeee', 'fix/eeeeee', 'bbbbbb'),
    'você recusou a entrega de ffffff',
    'a execução gggggg foi cancelada',
    'nenhuma execução da #27 foi iniciada',
  ]);
  assert.deepEqual(needs(world, 'bbbbbb'), stuck.filter((text) => text !== null));
});

test('issue 46, segunda parte, critério 3: um círculo de duas execuções diz o mesmo a cada uma, e o de três também', async (t) => {
  const world = new WaitWorld(t);
  world.place('aaaaaa', { title: 'Outra', source: '25.md', after: '#30', delivers: true, more: [APPROVED, waitingOn([{ issue: '#30' }], 'after: #30')] });
  await world.hold('aaaaaa');
  world.place('bbbbbb', { title: 'Trinta', source: '30.md', after: '#25', delivers: true, more: [APPROVED, waitingOn([{ issue: '#25' }], 'after: #25')] });
  await world.hold('bbbbbb');
  assert.equal(world.status('aaaaaa').waits_for[0].stuck, 'aaaaaa e bbbbbb esperam uma pela outra');
  assert.equal(world.status('bbbbbb').waits_for[0].stuck, 'bbbbbb e aaaaaa esperam uma pela outra');
  assert.deepEqual(needs(world, 'aaaaaa'), ['aaaaaa e bbbbbb esperam uma pela outra']);
});

test('issue 46, segunda parte, critério 3: um círculo de três diz o mesmo a cada uma; quem espera o círculo sem estar nele tem null, e o comando termina', async (t) => {
  const world = new WaitWorld(t);
  world.place('aaaaaa', { title: 'Outra', source: '25.md', after: '#30', delivers: true, more: [APPROVED, waitingOn([{ issue: '#30' }], 'after: #30')] });
  await world.hold('aaaaaa');
  world.place('bbbbbb', { title: 'Trinta', source: '30.md', after: 'cccccc', delivers: true, more: [APPROVED, waitingOn([{ run: 'cccccc' }], 'after: cccccc')] });
  await world.hold('bbbbbb');
  world.place('cccccc', { title: 'Trinta e um', source: '31.md', after: '#25', delivers: true, more: [APPROVED, waitingOn([{ issue: '#25' }], 'after: #25')] });
  await world.hold('cccccc');
  world.place('dddddd', { title: 'Trinta e dois', source: '32.md', after: '#25', delivers: true, more: [APPROVED, waitingOn([{ issue: '#25' }], 'after: #25')] });
  await world.hold('dddddd');
  const stuck = ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd'].map((id) => world.status(id).waits_for[0].stuck);
  assert.deepEqual(stuck, [
    'aaaaaa, bbbbbb e cccccc esperam uma pela outra',
    'bbbbbb, cccccc e aaaaaa esperam uma pela outra',
    'cccccc, aaaaaa e bbbbbb esperam uma pela outra',
    null,
  ]);
});

test('issue 46, segunda parte, critério 3: o círculo que se forma depois do começo da espera, por uma issue que já estava juntada, aparece nas duas', async (t) => {
  const world = new WaitWorld(t);
  world.delivered('aaaaaa', 'novo.txt', { source: '25.md', age: 900 });
  world.merge('aaaaaa');
  // A #25 já estava na main quando bbbbbb começou a esperar: o waiting_on dela só cita a #26.
  world.dependent({ after: '#25, #26', age: 600, asked: 59, delivers: true, more: [APPROVED, waitingOn([{ issue: '#26' }], 'after: #26')] });
  await world.hold('bbbbbb');
  world.place('cccccc', { title: 'De novo', source: '25.md', after: '#30', age: 60, delivers: true, more: [APPROVED, waitingOn([{ issue: '#30' }], 'after: #30')] });
  await world.hold('cccccc');
  assert.deepEqual(needs(world, 'bbbbbb'), ['bbbbbb e cccccc esperam uma pela outra', 'nenhuma execução da #26 foi iniciada']);
  assert.deepEqual(needs(world, 'cccccc'), ['cccccc e bbbbbb esperam uma pela outra']);
});

test('issue 46, segunda parte, critério 3: quem a pessoa já soltou não fecha um círculo', async (t) => {
  const world = new WaitWorld(t);
  // bbbbbb já foi mandada seguir sem a #25, e agora espera só a #26.
  world.dependent({ after: '#25, #26', age: 600, asked: 59, delivers: true, more: [
    APPROVED, waitingOn([{ issue: '#25' }], 'after: #25'),
    { type: 'wait_over', step: 'implement', on: [{ issue: '#25' }], how: 'released', found: {} },
    waitingOn([{ issue: '#26' }], 'after: #26'),
  ] });
  await world.hold('bbbbbb');
  world.place('cccccc', { title: 'De novo', source: '25.md', after: '#30', age: 60, delivers: true, more: [APPROVED, waitingOn([{ issue: '#30' }], 'after: #30')] });
  await world.hold('cccccc');
  assert.equal(world.status('bbbbbb').state, 'waiting');
  assert.deepEqual(needs(world, 'bbbbbb'), ['nenhuma execução da #26 foi iniciada']);
  assert.deepEqual(needs(world, 'cccccc'), []);
});

test('issue 46, segunda parte, critério 3: na lista, a que precisa da pessoa vem junto das que esperam a pessoa, e `pending` não a mostra', async (t) => {
  const world = new WaitWorld(t);
  world.place('aaaaaa', { title: 'Outra', source: '25.md', age: 900, delivers: true, more: [APPROVED, STARTED] });
  await world.hold('aaaaaa');
  world.place('bbbbbb', { title: 'Depende', source: '30.md', after: '#25', age: 60, delivers: true, more: [APPROVED, waitingOn([{ issue: '#25' }], 'after: #25')] });
  await world.hold('bbbbbb');
  world.place('cccccc', { title: 'Terceira', source: '31.md', after: '#29', age: 60, delivers: true, more: [APPROVED, waitingOn([{ issue: '#29' }], 'after: #29')] });
  await world.hold('cccccc');
  world.place('dddddd', { title: 'Quarta', source: '32.md', age: 300 });
  const ids = (JSON.parse(world.cli('status', '--json').out) as { id: string }[]).map((row) => row.id);
  assert.deepEqual(ids, ['cccccc', 'dddddd', 'bbbbbb', 'aaaaaa']);
  const pending = JSON.parse(world.cli('pending', '--json').out) as { items: { run: string }[] };
  assert.ok(!pending.items.some((item) => item.run === 'cccccc'), 'pending não muda: quem espera outra não entra');
});

test('issue 46, segunda parte, critério 4: avisa uma vez por motivo, com o texto do status, e de novo só quando o motivo muda', async (t) => {
  const world = new WaitWorld(t);
  world.dependent({ after: '#25' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  await until(() => warnings(world).length >= 1);
  // A conferência é a cada 5 s: 6 s cobrem uma inteira, e o mesmo motivo não avisa de novo.
  await sleep(6000);
  assert.deepEqual(warnings(world), [`${PRECISA}${NOBODY}`]);
  assert.deepEqual(world.history('bbbbbb'), ['waiting_on:implement']);
  world.delivered('aaaaaa', 'novo.txt');
  await until(() => warnings(world).length >= 2);
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('wait_over:implement'));
  assert.deepEqual(warnings(world), [`${PRECISA}${NOBODY}`, `${PRECISA}${ENTREGA('aaaaaa', 'fix/aaaaaa', 'bbbbbb')}`]);
});

test('issue 46, segunda parte, critério 4: dois motivos ao mesmo tempo avisam uma vez cada um', async (t) => {
  const world = new WaitWorld(t);
  world.dependent({ after: '#25, #26' });
  world.approve('bbbbbb');
  await until(() => warnings(world).length >= 2);
  // Uma conferência inteira depois, nenhum dos dois se repete.
  await sleep(6000);
  assert.deepEqual(warnings(world), [`${PRECISA}${NOBODY}`, `${PRECISA}nenhuma execução da #26 foi iniciada`]);
});

test('issue 46, segunda parte, critério 4: depois de uma queda e de resume, o condutor novo avisa o mesmo motivo outra vez', async (t) => {
  const world = new WaitWorld(t);
  world.dependent({ after: '#25' });
  world.approve('bbbbbb');
  await until(() => warnings(world).length >= 1);
  await world.crash();
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => warnings(world).length >= 2);
  assert.deepEqual(warnings(world), [`${PRECISA}${NOBODY}`, `${PRECISA}${NOBODY}`]);
});

test('issue 46, segunda parte, critério 4: com um aviso travado, cancel ainda sai com 0 e a espera acaba', async (t) => {
  const world = new WaitWorld(t);
  // O programa de aviso trava: a espera não pode ficar presa nele.
  fs.writeFileSync(world.path('bin', 'notify-send'), '#!/bin/sh\nsleep 30\n', { mode: 0o755 });
  world.dependent({ after: '#25' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  assert.equal(world.cli('cancel', 'bbbbbb').code, 0);
  await until(() => world.status('bbbbbb').state === 'cancelled');
});

test('issue 46, segunda parte, critério 4: outra execução nova da mesma issue, já juntada, faz a espera seguir sem comando', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa', { age: 500 });
  world.dependent({ after: '#25' });
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('waiting_on:implement'));
  world.delivered('cccccc', 'novo.txt', { title: 'Outra de novo', source: '25.md', age: 5 });
  world.merge('cccccc');
  await until(() => world.history('bbbbbb').includes('step_started:implement'));
  assert.deepEqual(world.history('bbbbbb').slice(0, 2), ['waiting_on:implement', 'wait_over:implement']);
});

/** Um fluxo com agentes, como o da prova: o planejador, o testador e o implementador, com os passos do ticket. */
const AGENT_FLOW = {
  version: 1,
  flow: 'agentes',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'plan', change_ticket: 'approve', cancel: 'cancelled' } },
    plan: { kind: 'agent', role: 'planner', max_visits: 1, next: { planned: 'prove', product_question: 'ask', exhausted: 'ask' } },
    prove: { kind: 'agent', role: 'tester', max_visits: 1, next: { proof_ready: 'implement', product_question: 'ask', exhausted: 'ask' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: 2, next: { done: 'delivered', blocked: 'implement', contradiction: 'ask', no_change: 'ask', exhausted: 'ask' } },
    ask: { kind: 'person', question: 'O que fazer?', next: { continue: 'plan', change_ticket: 'approve', cancel: 'cancelled' } },
  },
} as unknown as Flow;

/** O `waiting_on` que um agente escreve ao apontar outra execução, com o gasto da visita: US$ 0,50 e 30 s. */
const pointed = (by: PointingRole, step: string, on: WaitsOn[], reason: string): EventBody => ({
  type: 'waiting_on', step, by, reason, on,
  usage: { usd: 0.5, seconds: 30, models: ['claude-teste'], session_usd: 0.5, cycles: 1 },
});

/** O começo de uma visita de agente, com a sessão que ele abriu. */
const agentStart = (step: string, session: string, interrupted = false): EventBody => ({ type: 'step_started', step, visit: 1, interrupted, session });

/** Cada papel que aponta, com o passo dele no `AGENT_FLOW` e o `max_visits` escrito no teste. */
const POINTERS: [PointingRole, string, number][] = [['planner', 'plan', 1], ['tester', 'prove', 1], ['implementer', 'implement', 2]];

const RUNTIME = { version: 1, roles: {}, limits: { usd: 5, minutes: 60 } } as RuntimePlan;

for (const [by, step, max] of POINTERS) {
  test(`issue 47, critério 1: ${by} aponta a espera no passo ${step}, e a visita não conta como tentativa`, () => {
    const state = computeState(AGENT_FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart(step, 's1')], [4, pointed(by, step, [{ run: 'aaaaaa' }], 'falta a função')]]));
    assert.equal(state.status, 'waiting');
    assert.equal(state.reason, 'dependency');
    assert.equal(isAwaiting(state), true);
    assert.deepEqual(state.awaits, { by, reason: 'falta a função', on: [{ run: 'aaaaaa' }] });
    assert.equal(state.visits.get(step), 0);
    assert.equal(state.started, false);
    assert.equal(visitsLeft(AGENT_FLOW, state, step), max);
  });
}

test('issue 47, critério 1: a visita apontada, interrompida e retomada antes de apontar, desconta uma vez só', () => {
  const before = computeState(AGENT_FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')], [4, agentStart('plan', 's1', true)]]));
  assert.equal(before.visits.get('plan'), 1);
  const state = computeState(AGENT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')], [4, agentStart('plan', 's1', true)],
    [5, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta a função')], [6, { type: 'resumed', step: 'plan', reason: 'interrupted' }],
  ]));
  assert.equal(state.visits.get('plan'), 0);
  assert.deepEqual(nextAction(AGENT_FLOW, state), { do: 'run', step: 'plan', visit: 1, interrupted: false });
});

test('issue 47, critério 1: uma visita que deu blocked e outra que apontou deixam uma tentativa, e o plano gravado antes continua', () => {
  const state = computeState(AGENT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED],
    [3, agentStart('plan', 's1')], [4, { type: 'step_finished', step: 'plan', verdict: 'planned', data: { plan: { revision: 1 } } }],
    [5, agentStart('prove', 's2')], [6, { type: 'step_finished', step: 'prove', verdict: 'proof_ready', data: { proof: { number: 1 } } }],
    [7, agentStart('implement', 's3')], [8, { type: 'step_finished', step: 'implement', verdict: 'blocked', data: {} }],
    [9, agentStart('implement', 's4')], [10, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a função')],
  ]));
  assert.equal(state.visits.get('implement'), 1);
  assert.equal(state.attempts.length, 1);
  assert.equal(state.plan?.revision, 1);
});

test('issue 47, critério 1: a visita apontada entra no gasto do papel e do total, e o limite desconta só o que foi gasto', () => {
  const usage = { usd: 0.25, seconds: 10, models: ['claude-teste'] };
  const state = computeState(AGENT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED],
    [3, agentStart('plan', 's1')], [4, { type: 'step_finished', step: 'plan', verdict: 'planned', data: { plan: { revision: 1 } }, usage }],
    [5, agentStart('implement', 's2')], [6, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a função')],
  ]));
  assert.equal(state.usage?.usd, 0.75);
  assert.equal(state.usage?.seconds, 40);
  assert.equal(state.usage?.byRole.get('planner')?.usd, 0.25);
  assert.equal(state.usage?.byRole.get('implementer')?.usd, 0.5);
  assert.equal(state.usage?.incomplete, false);
  assert.equal(state.open, false);
  assert.deepEqual(balance(RUNTIME, state), { usd: 4.25, seconds: 3560 });
});

test('issue 47, critério 1: a espera do ticket continua como hoje: nenhuma visita muda, não há gasto, e ela ainda é do ticket', () => {
  const before = computeState(AGENT_FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED]]));
  const state = computeState(AGENT_FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING]]));
  assert.deepEqual([...state.visits], [...before.visits]);
  assert.equal(state.usage, undefined);
  assert.equal(state.awaits?.by, 'ticket');
  assert.equal(owesWait(state), true);
});

test('issue 47, critério 1: o tempo da visita apontada fica no passo dela, e a espera conta a partir do evento', () => {
  const times = measureTimes(FLOW, events([[0, CREATED], [10, ASKED], [12, APPROVED], [14, STARTED], [44, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a função')], [104, READY]]));
  assert.equal(times.stages.find(({ name }) => name === 'implement')?.seconds, 32);
  assert.equal(times.waiting_dependency, 60);
});

/** Uma execução que aponta outra com `by`, à espera da aprovação e já na etapa: a mesma escrita à mão para o `status`. */
const POINTED_BY: PointingRole[] = ['tester', 'planner', 'implementer'];
const WHO: Record<PointingRole, string> = { tester: 'quem escreve a prova', planner: 'quem planeja', implementer: 'quem implementa' };

for (const by of POINTED_BY) {
  test(`issue 47, critério 2: a espera apontada por ${by} mostra o papel e o motivo no status e no --json`, async (t) => {
    const world = new WaitWorld(t);
    world.failed('aaaaaa');
    world.place('bbbbbb', { more: [APPROVED, STARTED, pointed(by, 'implement', [{ run: 'aaaaaa' }], 'falta a função que ela cria')] });
    await world.hold('bbbbbb');
    const shown = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim()).filter((line) => ['estado', 'aguardando', 'precisa de você', 'motivo', 'para seguir'].some((start) => line.startsWith(start)));
    assert.deepEqual(shown, [
      'estado: waiting (dependency)',
      'aguardando: execução aaaaaa (Outra), falhou em implement; continua sozinha quando ela for juntada na main',
      'precisa de você: a execução aaaaaa falhou em implement',
      `motivo: ${WHO[by]} diz: falta a função que ela cria`,
      'para seguir sem esperar: ovenbird resume bbbbbb --now',
    ]);
    assert.deepEqual(world.status('bbbbbb').waits_for, [{
      issue: null, run: 'aaaaaa', state: 'failed', by, reason: 'falta a função que ela cria', stuck: 'a execução aaaaaa falhou em implement',
    }]);
  });
}

test('issue 47, critério 2: o on do evento vence o after do ticket: só a execução apontada aparece em waits_for', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  world.failed('cccccc', { source: '31.md' });
  world.place('bbbbbb', { after: '#25', more: [APPROVED, STARTED, pointed('planner', 'implement', [{ run: 'cccccc' }], 'falta a função')] });
  await world.hold('bbbbbb');
  assert.deepEqual(world.status('bbbbbb').waits_for.map((item: { run: string | null }) => item.run), ['cccccc']);
});

test('issue 47, critério 2: duas execuções que se apontam pelo agente formam o círculo, e cada uma diz o mesmo', async (t) => {
  const world = new WaitWorld(t);
  world.place('aaaaaa', { title: 'Outra', source: '25.md', delivers: true, more: [APPROVED, STARTED, pointed('implementer', 'implement', [{ run: 'bbbbbb' }], 'falta a outra')] });
  world.place('bbbbbb', { title: 'Trinta', source: '30.md', delivers: true, more: [APPROVED, STARTED, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a outra')] });
  await world.hold('aaaaaa');
  await world.hold('bbbbbb');
  assert.equal(world.status('aaaaaa').waits_for[0].stuck, 'aaaaaa e bbbbbb esperam uma pela outra');
  assert.equal(world.status('bbbbbb').waits_for[0].stuck, 'bbbbbb e aaaaaa esperam uma pela outra');
});

// Issue 47, o recomeço: a espera que um agente aponta acaba, e o trabalho recomeça sobre a base nova.

/** O fluxo que aponta: a aprovação, o preparo que copia a mudança, o planejador, o implementador e uma pergunta. */
const POINT_FLOW = {
  version: 1,
  flow: 'apontar',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'prepare', change_ticket: 'approve', cancel: 'cancelled' } },
    prepare: { kind: 'script', isolated: true, command: ['false'], next: { done: 'plan' } },
    plan: { kind: 'agent', role: 'planner', max_visits: 1, next: { planned: 'implement', product_question: 'ask', exhausted: 'ask' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'delivered', blocked: 'plan', contradiction: 'ask', no_change: 'ask', exhausted: 'ask' } },
    ask: { kind: 'person', question: 'O que fazer?', next: { continue: 'plan', change_ticket: 'approve', cancel: 'cancelled' } },
  },
} as unknown as Flow;

/** O mesmo, com o caminho curto: a aprovação oferece `approved_short`. */
const POINT_SHORT_FLOW = {
  ...POINT_FLOW,
  steps: {
    ...(POINT_FLOW.steps as object),
    approve: { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'prepare', approved_short: 'prepare', change_ticket: 'approve', cancel: 'cancelled' } },
  },
} as unknown as Flow;

/** Sem passo de aprovação: o recomeço volta ao começo do fluxo. */
const NO_APPROVAL_FLOW = {
  version: 1,
  flow: 'sem-aprovacao',
  start: 'plan',
  steps: {
    plan: { kind: 'agent', role: 'planner', max_visits: 1, next: { planned: 'implement', product_question: 'ask', exhausted: 'ask' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'delivered', blocked: 'plan', contradiction: 'ask', no_change: 'ask', exhausted: 'ask' } },
    ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'plan', cancel: 'cancelled' } },
  },
} as unknown as Flow;

/** Um plano mínimo, como o planejador grava na revisão 1. */
const PLAN_DATA = { plan: { revision: 1, reason: '', files: [], steps: [], avoid: [], reuse: { project: '', platform: '', dependencies: '' } } };
/** O gasto de uma visita de planejador, em US$ 0,25. */
const SPENT = { usd: 0.25, seconds: 10, models: ['claude-teste'] };
const APPROVED_SHORT: EventBody = { type: 'answered', step: 'approve', verdict: 'approved_short', text: '' };
const NO_TICKET: EventBody = { type: 'run_created', project: 'loja', flow: 'sem-aprovacao', base: 'aaa', from: 'refs/heads/main' };
/** A espera do planejador que aponta `aaaaaa` com o gasto zerado: a que uma queda escreve de novo. */
const SAME_WAIT: EventBody = { type: 'waiting_on', step: 'plan', by: 'planner', reason: 'falta a função', on: [{ run: 'aaaaaa' }], usage: { usd: 0, seconds: 0, models: [] } };

/** O fluxo completo, com a prova, o plano, a revisão e a pergunta: o que o recomeço precisa ter para apagar. */
const PROVEN_FLOW = flow('approve', proofSteps()) as unknown as Flow;

/**
 * Uma execução com prova, plano, tentativa, decisão, defeito confirmado e um planejador que aponta `aaaaaa` no fim. Ela existe
 * para o recomeço ter o que apagar: sem isso, os testes conferiam campos vazios que nunca foram preenchidos.
 */
function provenEvents(approved: EventBody = APPROVED): [number, EventBody][] {
  const plan = { type: 'step_finished', step: 'plan', verdict: 'planned', data: { ...PLAN_DATA, decisions: ['escolhi x'] }, usage: SPENT } as EventBody;
  return [
    [0, CREATED], [1, ASKED], [2, approved],
    [3, { type: 'baseline', checks: [], evidence: 'x' }],
    [4, agentStart('write_proof', 'p1')],
    [5, { type: 'step_finished', step: 'write_proof', verdict: 'proof_ready', data: { proof: { number: 1, cases: [], files: {} } }, usage: SPENT }],
    [6, { type: 'step_started', step: 'prove_old', visit: 1, interrupted: false }],
    [7, { type: 'step_finished', step: 'prove_old', verdict: 'ready', data: { side: 'old', proof: 1, cases: [] } }],
    [8, agentStart('plan', 'p2')],
    [9, { type: 'step_finished', step: 'plan', verdict: 'product_question', data: { stop: { reason: 'missing', tried: ['li o código'] } }, usage: SPENT }],
    [10, { type: 'asked', step: 'ask_work', question: 'Como seguir?', options: ['continue', 'cancel'] }],
    [11, { type: 'answered', step: 'ask_work', verdict: 'continue', text: 'faça assim' }],
    [12, agentStart('plan', 'p3')],
    [13, plan],
    [14, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'p4', tree: 't1' }],
    [15, { type: 'step_finished', step: 'implement', verdict: 'done', data: { changed: true }, usage: SPENT }],
    [16, { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 't2' }],
    [17, { type: 'step_finished', step: 'prove', verdict: 'passed', data: { side: 'new', proof: 1, cases: [], checks: [] } }],
    [18, { type: 'step_started', step: 'review', visit: 1, interrupted: false, session: 'p5', tree: 't2' }],
    [19, { type: 'step_finished', step: 'review', verdict: 'defect', data: { review: { number: 1, findings: [{ id: 'r1-1', text: 'o frete sai errado', at: 'a.txt:1', command: [], expected: '0', confirmed: true }], notes: [], guards: [] } }, usage: SPENT }],
    [20, agentStart('plan', 'p6')],
    [21, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta a função')],
  ];
}

test('issue 47, critério 1, recomeço: a espera de um agente vale no meio do trabalho, e a do ticket deixa de valer depois de um passo', () => {
  const pointing = computeState(POINT_FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')], [4, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta')]]));
  assert.equal(owesWait(pointing), true);
  const started = computeState(POINT_FLOW, events([[0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')]]));
  assert.equal(owesWait(started), false);
});

test('issue 47, critério 1, recomeço: a queda e o resumed não contam o gasto outra vez, e a espera segue com o mesmo motivo', () => {
  const before = events([
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')], [4, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta a função')],
    [5, { type: 'resumed', step: 'plan', reason: 'interrupted' }],
  ]);
  const resumed = computeState(POINT_FLOW, before);
  assert.equal(resumed.status, 'running');
  assert.equal(owesWait(resumed), true);
  const state = computeState(POINT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')], [4, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta a função')],
    [5, { type: 'resumed', step: 'plan', reason: 'interrupted' }], [6, SAME_WAIT],
  ]));
  assert.equal(state.status, 'waiting');
  assert.deepEqual(state.awaits, { by: 'planner', reason: 'falta a função', on: [{ run: 'aaaaaa' }] });
  assert.equal(state.usage?.usd, 0.5);
  assert.equal(state.visits.get('plan'), 0);
  assert.equal(owesWait(state), true);
});

test('issue 47, critério 2, recomeço: a base nova recomeça do primeiro passo depois da aprovação, sem a prova, o plano, as tentativas, as decisões nem os defeitos confirmados', () => {
  const before = computeState(PROVEN_FLOW, events(provenEvents()));
  // Antes do recomeço, há o que apagar: sem isso, os campos vazios depois não provariam nada.
  assert.equal(before.proof?.proof.number, 1);
  assert.equal(before.proof?.now?.verdict, 'passed');
  assert.equal(before.plan?.revision, 1);
  assert.equal(before.attempts.length, 1);
  assert.equal(before.attempts[0]?.result?.verdict, 'done');
  assert.equal(before.confirmed.length, 1);
  assert.equal(before.decisions.length, 1);
  assert.equal(before.visits.get('plan'), 2);
  assert.notEqual(before.baseline, undefined);
  assert.equal(before.copied, true);
  for (const how of ['ready', 'released'] as const) {
    const state = computeState(PROVEN_FLOW, events([...provenEvents(), [22, { type: 'wait_over', step: 'plan', how, on: [{ run: 'aaaaaa' }], base: 'bbb', found: {} }]]));
    assert.equal(state.status, 'running', how);
    assert.equal(state.awaits, undefined, how);
    assert.equal(state.base, 'bbb', how);
    assert.equal(state.current, 'write_proof', how);
    assert.equal(state.visits.size, 0, how);
    assert.equal(state.plan, undefined, how);
    assert.equal(state.proof, undefined, how);
    assert.equal(state.baseline, undefined, how);
    assert.equal(state.attempts.length, 0, how);
    assert.equal(state.decisions.length, 0, how);
    assert.equal(state.confirmed.length, 0, how);
    assert.equal(state.copied, false, how);
    assert.deepEqual([...state.results.keys()], ['approve'], how);
    assert.equal(state.previous?.step, 'approve', how);
    assert.equal(state.ticket?.approved, true, how);
    assert.deepEqual(state.answers.map(({ text }) => text), ['', 'faça assim'], how);
    assert.equal(state.usage?.usd, 1.75, how);
    assert.equal(state.proofs, 1, how);
    assert.equal(state.reviews, 1, how);
    assert.deepEqual(state.older, { version: 1, saved: true }, how);
    assert.equal(state.released.length, how === 'released' ? 1 : 0, how);
  }
});

test('issue 47, critério 3, recomeço: a cópia usada depois do recomeço volta a precisar ser salva quando o ticket muda', () => {
  const over: [number, EventBody][] = [...provenEvents(), [22, { type: 'wait_over', step: 'plan', how: 'ready', on: [{ run: 'aaaaaa' }], base: 'bbb', found: {} }]];
  assert.deepEqual(computeState(PROVEN_FLOW, events(over)).older, { version: 1, saved: true });
  // O trabalho novo escreve na cópia nova, e a pessoa troca o ticket: a marca de já salva, que era da cópia antiga, não pode valer para esta.
  const state = computeState(PROVEN_FLOW, events([
    ...over,
    [23, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'n1', tree: 't3' }],
    [24, { type: 'step_finished', step: 'implement', verdict: 'contradiction', data: { stop: { reason: 'contradiction', tried: ['li o código'] } } }],
    [25, { type: 'asked', step: 'ask_work', question: 'Como seguir?', options: ['continue', 'change_ticket', 'cancel'] }],
    [26, { type: 'answered', step: 'ask_work', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'y', found: {} } }],
    [27, ASKED], [28, APPROVED],
  ]));
  assert.equal(state.older?.version, 1);
  assert.equal(state.older?.saved, undefined);
});

test('issue 47, critério 2, recomeço: a execução que passou do curto ao completo volta ao caminho que a pessoa escolheu na aprovação', () => {
  const shortFlow = flow('approve', proofSteps({ approve: approval({ approved: 'write_proof', approved_short: 'write_proof' }) })) as unknown as Flow;
  const before = computeState(shortFlow, events(provenEvents(APPROVED_SHORT)));
  // O defeito confirmado tira a execução do curto: é isso que o recomeço precisa desfazer.
  assert.equal(before.path, 'full');
  assert.ok(before.widened);
  const state = computeState(shortFlow, events([...provenEvents(APPROVED_SHORT), [22, { type: 'wait_over', step: 'plan', how: 'ready', on: [{ run: 'aaaaaa' }], base: 'bbb', found: {} }]]));
  assert.equal(state.path, 'short');
  assert.equal(state.widened, undefined);
  assert.equal(state.current, 'write_proof');
});

test('issue 47, critério 2, recomeço: approved_short mantém o caminho curto depois de o trabalho recomeçar', () => {
  const state = computeState(POINT_SHORT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED_SHORT], [3, agentStart('plan', 's1')], [4, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta')],
    [5, { type: 'wait_over', step: 'plan', how: 'ready', on: [{ run: 'aaaaaa' }], base: 'bbb', found: {} }],
  ]));
  assert.equal(state.path, 'short');
  assert.equal(state.current, 'prepare');
});

test('issue 47, critério 2, recomeço: num fluxo sem aprovação, o recomeço volta ao começo, sem resposta anterior', () => {
  const state = computeState(NO_APPROVAL_FLOW, events([
    [0, NO_TICKET], [1, agentStart('plan', 's1')], [2, pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta')],
    [3, { type: 'wait_over', step: 'plan', how: 'ready', on: [{ run: 'aaaaaa' }], base: 'bbb', found: {} }],
  ]));
  assert.equal(state.current, 'plan');
  assert.equal(state.previous, null);
  assert.equal(state.started, false);
  assert.equal(state.base, 'bbb');
});

test('issue 47, critério 2, recomeço: uma espera do ticket com base nova não recomeça nada: plano e visitas ficam', () => {
  const state = computeState(POINT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')],
    [4, { type: 'step_finished', step: 'plan', verdict: 'planned', data: PLAN_DATA }],
    [5, WAITING], [6, READY],
  ]));
  assert.equal(state.current, 'implement');
  assert.equal(state.plan?.revision, 1);
  assert.equal(state.visits.get('plan'), 1);
  assert.equal(state.base, 'bbb');
});

test('issue 47, critério 2, recomeço: uma espera de agente com a mesma base e sem erros não recomeça; roda de novo só o passo que apontou', () => {
  const state = computeState(POINT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')],
    [4, { type: 'step_finished', step: 'plan', verdict: 'planned', data: PLAN_DATA }],
    [5, agentStart('implement', 's2')], [6, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta')],
    [7, { type: 'wait_over', step: 'implement', how: 'ready', on: [{ run: 'aaaaaa' }], base: 'aaa', found: {} }],
  ]));
  assert.equal(state.plan?.revision, 1);
  assert.equal(state.current, 'implement');
  assert.equal(state.visits.get('implement'), 0);
  assert.deepEqual(nextAction(POINT_FLOW, state), { do: 'run', step: 'implement', visit: 1, interrupted: false });
  assert.equal(state.awaits, undefined);
});

test('issue 47, critério 2, recomeço: a regra de recomeço vale com erros mesmo com a base igual, e nunca para a espera do ticket', () => {
  const agent = { awaits: { by: 'planner' as const, reason: 'x', on: [] }, base: 'aaa' };
  assert.equal(startsOver({ base: 'aaa' }, { base: 'bbb' }), false);
  assert.equal(startsOver({ ...agent, awaits: { ...agent.awaits, by: 'ticket' } }, { base: 'bbb', errors: ['x'] }), false);
  assert.equal(startsOver(agent, { base: 'bbb' }), true);
  assert.equal(startsOver(agent, { base: 'aaa' }), false);
  assert.equal(startsOver(agent, { base: 'aaa', errors: ['linha 3'] }), true);
  assert.equal(startsOver(agent, {}), false);
});

test('issue 47, critério 4, recomeço: a espera de um agente que acaba com a mesma base e com `released` roda o passo de novo, sem recomeçar', () => {
  const state = computeState(POINT_FLOW, events([
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, agentStart('plan', 's1')],
    [4, { type: 'step_finished', step: 'plan', verdict: 'planned', data: PLAN_DATA }],
    [5, agentStart('implement', 's2')], [6, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta')],
    [7, { type: 'wait_over', step: 'implement', how: 'released', on: [{ run: 'aaaaaa' }], base: 'aaa', found: {} }],
  ]));
  assert.equal(state.released.length, 1);
  assert.equal(state.plan?.revision, 1);
  assert.equal(state.base, 'aaa');
  assert.deepEqual(nextAction(POINT_FLOW, state), { do: 'run', step: 'implement', visit: 1, interrupted: false });
});

test('issue 47, critério 4, recomeço: com a mesma base, a prova, o plano, as tentativas e os defeitos ficam como estavam', () => {
  const before = computeState(PROVEN_FLOW, events(provenEvents()));
  assert.ok(before.proof);
  const state = computeState(PROVEN_FLOW, events([...provenEvents(), [22, { type: 'wait_over', step: 'plan', how: 'released', on: [{ run: 'aaaaaa' }], base: 'aaa', found: {} }]]));
  assert.deepEqual(state.proof, before.proof);
  assert.deepEqual(state.plan, before.plan);
  assert.deepEqual(state.attempts, before.attempts);
  assert.deepEqual(state.confirmed, before.confirmed);
  assert.deepEqual(state.decisions, before.decisions);
  assert.deepEqual(state.baseline, before.baseline);
  assert.equal(state.copied, true);
  assert.equal(state.base, 'aaa');
  assert.deepEqual(nextAction(PROVEN_FLOW, state), { do: 'run', step: 'plan', visit: 3, interrupted: false });
});

/** Uma execução que aponta, e as esperas: a `bbbbbb` com um preparo que falha de propósito, e os papéis e o login de mentira. */
const POINT_RUNTIME = {
  version: 1,
  roles: {
    planner: { program: 'claude-code', model: 'forte', effort: 'high' },
    tester: { program: 'claude-code', model: 'forte', effort: 'high' },
    implementer: { program: 'claude-code', model: 'barato', effort: 'medium' },
  },
  limits: { usd: 5, minutes: 60 },
  login: '.claude',
};

/** O condutor, como `resume` o abre: um processo que recebe a pasta da execução e a trava no descritor 3. */
const CONDUCTOR = path.join(import.meta.dirname, '..', 'src', 'conductor.ts');

/** O `POINT_FLOW` com o código entregue: o `implement` que acaba leva a `deliver`, que anuncia a branch. */
const POINT_DELIVER_FLOW = {
  ...POINT_FLOW,
  steps: {
    ...(POINT_FLOW.steps as object),
    implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'deliver', blocked: 'plan', contradiction: 'ask', no_change: 'ask', exhausted: 'ask' } },
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
  },
} as unknown as Flow;

/** O `POINT_FLOW` com o testador antes do preparo: a prova vem da pessoa que escreve a prova, e a cópia só nasce depois dela. */
const TESTER_FIRST_FLOW = {
  ...POINT_FLOW,
  steps: {
    ...(POINT_FLOW.steps as object),
    approve: { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'prove', change_ticket: 'approve', cancel: 'cancelled' } },
    prove: { kind: 'agent', role: 'tester', max_visits: 1, next: { proof_ready: 'prepare', product_question: 'ask', exhausted: 'ask' } },
  },
} as unknown as Flow;

class PointWorld extends WaitWorld {
  /** Uma execução de `POINT_FLOW` (ou de `flow`) à espera da aprovação. O `uses` do ticket é o que o caso pede. */
  prepared(id: string, { uses, flow: steps = POINT_FLOW, delivers = false }: { uses?: string; flow?: Flow; delivers?: boolean } = {}): void {
    this.place(id, { title: 'Aponta', source: `${id}.md`, files: 'a.txt', uses, delivers });
    fs.writeFileSync(this.runPath(id, 'flow', 'flow.json'), JSON.stringify(steps));
    fs.cpSync(path.join(import.meta.dirname, '..', 'roles'), this.runPath(id, 'roles'), { recursive: true });
    fs.writeFileSync(this.runPath(id, 'runtime.json'), JSON.stringify(POINT_RUNTIME));
  }

  /**
   * Aprova, espera o preparo cair, e escreve à mão o que o passo `step` deixa ao apontar `aaaaaa`: o preparo visto, o
   * `before` que vem antes, e a visita que aponta, com o gasto dela. `write` escreve `escrito antes` na cópia.
   */
  async point(id: string, { by = 'planner', step = 'plan', write = true, before = [] }: { by?: PointingRole; step?: string; write?: boolean; before?: EventBody[] } = {}): Promise<void> {
    this.approve(id);
    await this.dropped(id);
    const tree = (this.events(id).findLast((event) => event.type === 'step_started' && (event as { step?: string }).step === 'prepare') as { tree: string }).tree;
    if (write) fs.writeFileSync(this.runPath(id, 'worktree-1', 'a.txt'), 'escrito antes\n');
    this.append(id, { type: 'resumed', step: 'prepare', reason: 'interrupted' });
    this.append(id, { type: 'step_finished', step: 'prepare', verdict: 'done' });
    for (const body of before) this.append(id, body);
    this.append(id, { type: 'step_started', step, visit: 1, interrupted: false, session: 's9', tree });
    this.append(id, pointed(by, step, [{ run: 'aaaaaa' }], 'falta a função que ela cria'));
  }

  /**
   * Espera o preparo cair e o condutor sair. O `failed` é gravado antes de ele soltar a trava: escritos nesse meio, os
   * eventos de uma visita em andamento passam por uma execução viva, e o `resume` a recusa.
   */
  async dropped(id: string): Promise<void> {
    await until(() => this.events(id).at(-1)?.type === 'failed' && this.processes().length === 0);
  }

  /** Acrescenta um evento escrito à mão, com o `at` do último, como as esperas de teste fazem. */
  append(id: string, body: EventBody): void {
    const last = this.events(id).at(-1)!;
    fs.appendFileSync(this.runPath(id, 'events.jsonl'), `${JSON.stringify({ v: 1, seq: last.seq + 1, at: last.at, ...body })}\n`);
  }

  /** O conteúdo de `worktree-1/a.txt`, sem a quebra de linha do fim, se existir. */
  copyText(id: string, file = 'a.txt'): string | undefined {
    const full = this.runPath(id, 'worktree-1', file);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8').trimEnd() : undefined;
  }
}

/** O que vem depois do último `wait_over`, com o tipo e o passo de cada evento. */
const afterWaitOver = (world: PointWorld, id: string): string[] => {
  const events = world.events(id);
  const start = events.findLastIndex(({ type }) => type === 'wait_over');
  return events.slice(start).map((event) => `${event.type}:${(event as { step?: string }).step ?? ''}`);
};

test('issue 47, critério 1, recomeço: a espera apontada segue sozinha em até 10 s depois da junção, e não ocupa vaga', async (t) => {
  const world = new PointWorld(t).uncached();
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  assert.equal(world.slots(), 0);
  const ms = await world.elapsed(async () => {
    world.merge('aaaaaa');
    await until(() => world.history('bbbbbb').includes('wait_over:plan'));
  });
  assert.ok(ms < 10_000, `a espera levou ${ms} ms para seguir`);
});

test('issue 47, critério 1, recomeço: uma queda na espera apontada, com resume, volta a ela com o mesmo motivo e sem gasto a mais', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  await world.crash();
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').filter(({ type }) => type === 'waiting_on').length === 3);
  const waits = world.events('bbbbbb').filter(({ type }) => type === 'waiting_on') as { by: string; reason: string; on: unknown[]; usage: { usd: number } }[];
  assert.deepEqual(waits.map(({ by, reason, on }) => [by, reason, on]), [0, 1, 2].map(() => ['planner', 'falta a função que ela cria', [{ run: 'aaaaaa' }]]));
  assert.equal(waits.at(-1)!.usage.usd, 0);
  assert.equal(world.status('bbbbbb').usage.usd, 0.5);
});

test('issue 47, critério 2, recomeço: base nova com `released` recomeça o trabalho, e guarda o código de antes', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb', { step: 'implement', before: [agentStart('plan', 's0'), { type: 'step_finished', step: 'plan', verdict: 'planned', data: PLAN_DATA }] });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:implement');
  // A `main` anda: a base muda, e o `now` solta a espera com ela nova.
  commit(world, { 'x.txt': 'x\n' });
  assert.equal(world.cli('resume', 'bbbbbb', '--now').code, 0);
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  const over = world.events('bbbbbb').find(({ type }) => type === 'wait_over') as { how: string };
  assert.equal(over.how, 'released');
  assert.ok(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch')));
});

test('issue 47, critério 2, recomeço: o ticket que não passa na base nova volta à aprovação, com o erro, e a versão nova leva o código guardado', async (t) => {
  const world = new PointWorld(t);
  commit(world, { 'src/f.ts': 'export function somar() {}\n' });
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb', { uses: 'somar' });
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  commit(world, { 'src/f.ts': 'export function juntar() {}\n' });
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  assert.deepEqual(afterWaitOver(world, 'bbbbbb').slice(0, 2), ['wait_over:plan', 'asked:approve']);
  assert.match(world.cli('status', 'bbbbbb').out, /somar não existe/);
  const file = world.path('tickets', 'bbbbbb.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('somar', 'juntar'));
  assert.equal(world.cli('answer', 'bbbbbb', 'change_ticket').code, 0);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'asked');
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  assert.ok(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch')));
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1.patch')), false);
});

test('issue 47, critério 3, recomeço: o código guardado aplica na base antiga, e a cópia nova parte da base nova', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  const oldBase = world.events('bbbbbb')[0] as { base: string };
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  const dir = world.path('antiga');
  world.git('worktree', 'add', '-q', '--detach', dir, oldBase.base);
  try {
    const applied = spawnSync('git', ['-C', dir, 'apply', world.runPath('bbbbbb', 'changes-1-espera-1.patch')], { encoding: 'utf8' });
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8').trimEnd(), 'escrito antes');
  } finally {
    world.git('worktree', 'remove', '--force', dir);
  }
  // A cópia nova nasce da base nova: tem o arquivo que a junção trouxe, e o `a.txt` do repositório, sem o texto de antes.
  assert.equal(world.copyText('bbbbbb', 'novo.txt'), 'novo.txt');
  assert.equal(world.copyText('bbbbbb'), 'a');
});

test('issue 47, critério 3, recomeço: sem mudança a guardar não há arquivo, e a cópia nova parte da base nova', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb', { write: false });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch')), false);
});

test('issue 47, critério 3, recomeço: uma pasta no lugar do arquivo novo impede salvar: a execução falha com copy_broken, sem evento de fim da espera', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  const blocker = world.runPath('bbbbbb', 'changes-1-espera-1.patch.new');
  fs.mkdirSync(blocker);
  world.merge('aaaaaa');
  await until(() => world.events('bbbbbb').at(-1)!.type === 'failed');
  const last = world.events('bbbbbb').at(-1) as { reason: string };
  assert.equal(last.reason, 'copy_broken');
  assert.equal(world.events('bbbbbb').some(({ type }) => type === 'wait_over'), false);
  assert.equal(world.copyText('bbbbbb'), 'escrito antes');
  fs.rmSync(blocker, { recursive: true });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('wait_over:plan'));
  assert.ok(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch')));
});

test('issue 47, critério 4, recomeço: resume --now sem a base andar segue a espera sem recomeçar, e não guarda arquivo', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  // A `main` não anda: a base é a mesma, e só o `now` solta a espera, sem recomeçar nada.
  const now = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(now.code, 0, now.err);
  assert.match(now.out, /a execução bbbbbb vai seguir sem esperar aaaaaa/);
  await until(() => world.history('bbbbbb').includes('wait_over:plan'));
  const over = world.events('bbbbbb').find(({ type }) => type === 'wait_over') as { how: string; base: string };
  assert.equal(over.how, 'released');
  assert.equal(over.base, world.main());
  // Depois do fim da espera, o passo que apontou roda de novo: é o segundo evento, e termina em `plan`.
  await until(() => afterWaitOver(world, 'bbbbbb').length > 1);
  assert.ok(afterWaitOver(world, 'bbbbbb')[1]!.endsWith(':plan'));
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch')), false);
  assert.equal(world.copyText('bbbbbb'), 'escrito antes');
});

test('issue 47, critério 5, recomeço: cancelar durante a espera apontada guarda o código em changes.patch', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  assert.equal(world.cli('cancel', 'bbbbbb').code, 0);
  const last = world.events('bbbbbb').at(-1) as { type: string; changes: string };
  assert.equal(last.type, 'ended');
  assert.equal(last.changes, 'saved');
  assert.match(fs.readFileSync(world.runPath('bbbbbb', 'changes.patch'), 'utf8'), /\+escrito antes/);
});

test('issue 47, critério 1, recomeço: um condutor já vivo na espera apontada não grava um segundo waiting_on, e segue até o recomeço', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  // Um condutor que já está na espera: a trava vai com ele, e quem a prendeu fecha a sua cópia.
  const lock = acquireLock(world.runPath('bbbbbb', 'lock'));
  assert.notEqual(lock, undefined);
  spawn(process.execPath, [CONDUCTOR, world.runPath('bbbbbb')], { env: world.env, stdio: ['ignore', 'ignore', 'ignore', lock!] }).unref();
  fs.closeSync(lock!);
  await until(() => world.processes().length > 0);
  await sleep(1000);
  assert.equal(world.events('bbbbbb').filter(({ type }) => type === 'waiting_on').length, 1);
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  assert.deepEqual(afterWaitOver(world, 'bbbbbb').slice(0, 2), ['wait_over:plan', 'step_started:prepare']);
  assert.equal(world.events('bbbbbb').filter(({ type }) => type === 'waiting_on').length, 1);
});

test('issue 47, critério 3, recomeço: uma espera anterior que já acabou conta no número: o arquivo novo é o -espera-2, e o -espera-1 fica como estava', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  const base = (world.events('bbbbbb')[0] as { base: string }).base;
  // Uma espera do ticket, já acabada na mesma base, vem antes da que o agente aponta.
  await world.point('bbbbbb', {
    before: [
      { type: 'waiting_on', step: 'plan', by: 'ticket', reason: 'after: #25', on: [{ issue: '#25' }] },
      { type: 'wait_over', step: 'plan', how: 'ready', on: [{ issue: '#25' }], base, found: {} },
    ],
  });
  fs.writeFileSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch'), 'primeiro\n');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  assert.equal(fs.readFileSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch'), 'utf8').trimEnd(), 'primeiro');
  assert.match(fs.readFileSync(world.runPath('bbbbbb', 'changes-1-espera-2.patch'), 'utf8'), /\+escrito antes/);
});

test('issue 47, critério 3, recomeço: uma queda depois do fim da espera, com a cópia antiga na pasta, não deixa changes-1.patch; a versão seguinte apaga a cópia', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  await world.crash();
  // A queda: o fim da espera saiu com a base nova e com erros, e a cópia antiga ficou na pasta, sem ser apagada.
  world.merge('aaaaaa');
  world.append('bbbbbb', { type: 'resumed', step: 'plan', reason: 'interrupted' });
  world.append('bbbbbb', { type: 'wait_over', step: 'plan', how: 'ready', on: [{ run: 'aaaaaa' }], base: world.main(), found: {}, errors: ['linha 3: ## Scope: x'] });
  world.append('bbbbbb', { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] });
  assert.ok(fs.existsSync(world.runPath('bbbbbb', 'worktree-1')));
  const file = world.path('tickets', 'bbbbbb.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('O texto está velho.', 'O texto é novo.'));
  assert.equal(world.cli('answer', 'bbbbbb', 'change_ticket').code, 0);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'asked');
  world.approve('bbbbbb');
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1.patch')), false);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'worktree-1')), false);
});

test('issue 47, critério 2, recomeço: com --now, a base igual e o ticket recusado, o código também é guardado, e a cópia some', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  // Uma branch `ovenbird` no repositório faz o ticket, que anuncia a entrega, ser recusado; a base não anda.
  world.git('branch', 'ovenbird');
  const now = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(now.code, 0, now.err);
  await until(() => world.history('bbbbbb').includes('asked:approve'));
  assert.deepEqual(afterWaitOver(world, 'bbbbbb').slice(0, 2), ['wait_over:plan', 'asked:approve']);
  const over = world.events('bbbbbb').find(({ type }) => type === 'wait_over') as { how: string; base: string; errors?: string[] };
  assert.equal(over.how, 'released');
  assert.equal(over.base, (world.events('bbbbbb')[0] as { base: string }).base);
  assert.match(over.errors?.[0] ?? '', /já existe uma branch chamada ovenbird/);
  assert.match(fs.readFileSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch'), 'utf8'), /\+escrito antes/);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'worktree-1')), false);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1.patch')), false);
});

test('issue 47, critério 3, recomeço: a cópia de uma versão anterior do ticket é salva em changes-1.patch antes de a base mudar', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb', { flow: TESTER_FIRST_FLOW });
  const base = (world.events('bbbbbb')[0] as { base: string }).base;
  // Primeira metade: a versão 1 tem a cópia que o preparo cria, e o planejador pergunta; a pessoa troca o ticket.
  world.append('bbbbbb', APPROVED);
  world.append('bbbbbb', agentStart('prove', 's1'));
  world.append('bbbbbb', { type: 'step_finished', step: 'prove', verdict: 'proof_ready', data: { proof: { number: 1, cases: [], files: {} } } });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'failed');
  await until(() => world.processes().length === 0);
  const tree = (world.events('bbbbbb').findLast((event) => event.type === 'step_started' && (event as { step?: string }).step === 'prepare') as { tree: string }).tree;
  fs.writeFileSync(world.runPath('bbbbbb', 'worktree-1', 'a.txt'), 'escrito antes\n');
  world.append('bbbbbb', { type: 'resumed', step: 'prepare', reason: 'interrupted' });
  world.append('bbbbbb', { type: 'step_finished', step: 'prepare', verdict: 'done' });
  world.append('bbbbbb', { type: 'step_started', step: 'plan', visit: 1, interrupted: false, session: 's2', tree });
  world.append('bbbbbb', { type: 'step_finished', step: 'plan', verdict: 'product_question', data: { stop: { reason: 'missing', tried: ['li o código'] } } });
  world.append('bbbbbb', { type: 'asked', step: 'ask', question: 'O que fazer?', options: ['continue', 'change_ticket', 'cancel'] });
  const file = world.path('tickets', 'bbbbbb.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('O texto está velho.', 'O texto é novo.'));
  assert.equal(world.cli('answer', 'bbbbbb', 'change_ticket').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'asked:approve' && world.processes().length === 0);
  // Segunda metade: a versão 2 é aprovada à mão, e quem aponta é o testador, que não tem cópia nenhuma.
  world.append('bbbbbb', APPROVED);
  world.append('bbbbbb', agentStart('prove', 's3'));
  world.append('bbbbbb', pointed('tester', 'prove', [{ run: 'aaaaaa' }], 'falta a função que ela cria'));
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:prove');
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'worktree-1')), true);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1.patch')), false);
  world.merge('aaaaaa');
  await until(() => world.history('bbbbbb').includes('wait_over:prove'));
  const patch = fs.readFileSync(world.runPath('bbbbbb', 'changes-1.patch'), 'utf8');
  assert.match(patch, /\+escrito antes/);
  assert.doesNotMatch(patch, /novo\.txt/);
  const dir = world.path('antiga');
  world.git('worktree', 'add', '-q', '--detach', dir, base);
  try {
    const applied = spawnSync('git', ['-C', dir, 'apply', world.runPath('bbbbbb', 'changes-1.patch')], { encoding: 'utf8' });
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8').trimEnd(), 'escrito antes');
  } finally {
    world.git('worktree', 'remove', '--force', dir);
  }
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'worktree-1')), false);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch')), false);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-2-espera-1.patch')), false);
});

test('issue 47, critério 3, recomeço: a mudança que ainda não foi escrita na cópia também é guardada', (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  const run = runDir(world.runPath('bbbbbb'));
  const project = readProject(run);
  // A mudança levada para a base nova, que ainda não foi escrita na cópia: `copied` é falso e `carried` diz a árvore dela.
  const carried = world.git('rev-parse', 'fix/aaaaaa^{tree}');
  const state = { copied: false, base: world.main(), carried } as RunState;
  const target = run.waitChanges(1, 1);
  assert.equal(fs.existsSync(target), false);
  assert.equal(saveWork(run, state, project, target), true);
  assert.match(fs.readFileSync(target, 'utf8'), /\+novo\.txt/);
  const none = run.waitChanges(1, 2);
  assert.equal(saveWork(run, { ...state, carried: undefined }, project, none), false);
  assert.equal(fs.existsSync(none), false);
});

test('issue 47, critério 3, recomeço: uma queda entre salvar e gravar o evento repete o salvamento no mesmo arquivo', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'waiting_on:plan');
  await world.crash();
  // A queda deixou o arquivo salvo, sem o evento: a espera volta, e o salvamento se repete por cima dele.
  fs.writeFileSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch'), 'salvo antes da queda\n');
  world.merge('aaaaaa');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  const saved = fs.readFileSync(world.runPath('bbbbbb', 'changes-1-espera-1.patch'), 'utf8');
  assert.match(saved, /\+escrito antes/);
  assert.doesNotMatch(saved, /salvo antes da queda/);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1-espera-2.patch')), false);
});

/** Um programa na frente do verdadeiro, no `PATH` do mundo: faz `before`, em sh, e segue com o verdadeiro. */
function inFront(world: PointWorld, name: string, before: string): void {
  const real = process.env.PATH!.split(':').map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file))!;
  fs.writeFileSync(world.path('bin', name), `#!/bin/sh\n${before}\nexec '${real}' "$@"\n`, { mode: 0o755 });
}

test('issue 47, critério 5, recomeço: quem cancela enquanto o código é guardado também recebe o changes.patch, e a espera não acaba', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  world.merge('aaaaaa');
  // O pedido para cancelar chega no meio do salvamento: `--full-index` só aparece quando a mudança é gravada.
  inFront(world, 'git', `case " $* " in *" --full-index "*) : > '${world.runPath('bbbbbb', 'cancel')}';; esac`);
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'ended');
  assert.equal((world.events('bbbbbb').at(-1) as { changes: string }).changes, 'saved');
  assert.equal(world.history('bbbbbb').includes('wait_over:plan'), false);
  const patch = fs.readFileSync(world.runPath('bbbbbb', 'changes.patch'), 'utf8');
  assert.match(patch, /\+escrito antes/);
  assert.doesNotMatch(patch, /novo\.txt/);
});

test('issue 47, critério 3, recomeço: a cópia antiga só é apagada depois de o fim da espera estar gravado', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb');
  await world.point('bbbbbb');
  world.merge('aaaaaa');
  // Quem apaga uma cópia troca o nome dela e pede a vez ao `flock`: nessa hora, o último evento fica anotado.
  inFront(world, 'flock', `[ -e '${world.runPath('bbbbbb', 'worktree-1.apagando')}' ] && tail -n 1 '${world.runPath('bbbbbb', 'events.jsonl')}' >> '${world.path('visto')}'`);
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.history('bbbbbb').includes('step_started:prepare'));
  const seen = fs.readFileSync(world.path('visto'), 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as { type: string }).type);
  assert.equal(seen[0], 'wait_over');
});

test('issue 47, critério 3, recomeço: a cópia que uma queda deixou não é comparada com a base nova, nem depois de outra espera na mesma base', async (t) => {
  const world = new PointWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.failed('cccccc');
  world.prepared('bbbbbb', { flow: TESTER_FIRST_FLOW });
  world.append('bbbbbb', APPROVED);
  world.append('bbbbbb', agentStart('prove', 's1'));
  world.append('bbbbbb', { type: 'step_finished', step: 'prove', verdict: 'proof_ready', data: { proof: { number: 1, cases: [], files: {} } } });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'failed');
  await until(() => world.processes().length === 0);
  const tree = (world.events('bbbbbb').findLast((event) => event.type === 'step_started' && (event as { step?: string }).step === 'prepare') as { tree: string }).tree;
  fs.writeFileSync(world.runPath('bbbbbb', 'worktree-1', 'a.txt'), 'escrito antes\n');
  world.append('bbbbbb', { type: 'resumed', step: 'prepare', reason: 'interrupted' });
  world.append('bbbbbb', { type: 'step_finished', step: 'prepare', verdict: 'done' });
  world.append('bbbbbb', { type: 'step_started', step: 'plan', visit: 1, interrupted: false, session: 's2', tree });
  world.append('bbbbbb', pointed('planner', 'plan', [{ run: 'aaaaaa' }], 'falta a função que ela cria'));
  // A queda: o fim da espera foi gravado com a base nova, e a cópia antiga ficou na pasta.
  world.merge('aaaaaa');
  world.append('bbbbbb', { type: 'wait_over', step: 'plan', how: 'ready', on: [{ run: 'aaaaaa' }], base: world.main(), found: {} });
  world.append('bbbbbb', { type: 'resumed', step: 'prove', reason: 'interrupted' });
  // O testador não usa a cópia. Ele aponta outra, e a pessoa manda seguir na mesma base.
  world.append('bbbbbb', agentStart('prove', 's3'));
  world.append('bbbbbb', pointed('tester', 'prove', [{ run: 'cccccc' }], 'falta outra'));
  const now = world.cli('resume', 'bbbbbb', '--now');
  assert.equal(now.code, 0, now.err);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'failed' && world.processes().length === 0);
  assert.equal(world.events('bbbbbb').filter(({ type }) => type === 'wait_over').length, 2);
  assert.equal(world.copyText('bbbbbb'), 'escrito antes');
  // A versão nova do ticket apaga a cópia, sem a comparar.
  world.append('bbbbbb', { type: 'resumed', step: 'prove', reason: 'interrupted' });
  world.append('bbbbbb', agentStart('prove', 's4'));
  world.append('bbbbbb', { type: 'step_finished', step: 'prove', verdict: 'product_question', data: { stop: { reason: 'missing', tried: ['li o código'] } } });
  world.append('bbbbbb', { type: 'asked', step: 'ask', question: 'O que fazer?', options: ['continue', 'change_ticket', 'cancel'] });
  const file = world.path('tickets', 'bbbbbb.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('O texto está velho.', 'O texto é novo.'));
  assert.equal(world.cli('answer', 'bbbbbb', 'change_ticket').code, 0);
  await until(() => world.history('bbbbbb').at(-1) === 'asked:approve' && world.processes().length === 0);
  world.append('bbbbbb', APPROVED);
  world.append('bbbbbb', agentStart('prove', 's5'));
  world.append('bbbbbb', { type: 'step_finished', step: 'prove', verdict: 'proof_ready', data: { proof: { number: 2, cases: [], files: {} } } });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)!.type === 'failed' && world.processes().length === 0);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'worktree-1')), false);
  assert.equal(fs.existsSync(world.runPath('bbbbbb', 'changes-1.patch')), false);
});

// Issue 47, terceira parte: quem escreve a prova, quem planeja e quem implementa apontam a execução de que dependem.

/** As formas da resposta que o programa recebe para um papel, como o `--json-schema` as põe. */
function formsOf(worker: Worker): any[] {
  const args = agentArgs({ worker, model: 'modelo', effort: 'high', usd: 1, session: 's1', resume: false });
  return JSON.parse(args[args.indexOf('--json-schema') + 1]!).properties.answer.anyOf;
}

/** O começo da saída de um papel: as ferramentas e o servidor que o papel recebe, como o programa diz. */
function initOf(worker: Worker): Record<string, unknown> {
  const pointer = worker === 'planner';
  return {
    type: 'system', subtype: 'init', model: 'claude-opus-5-6', apiKeySource: 'none',
    tools: pointer ? ['Glob', 'Grep', 'Read', 'StructuredOutput'] : ['Edit', 'Glob', 'Grep', 'Read', 'StructuredOutput', 'Write', 'mcp__ovenbird__run'],
    mcp_servers: pointer ? [] : [{ name: 'ovenbird', status: 'connected' }],
  };
}

/** O veredito de uma resposta que o programa entregou, lido como o condutor lê. */
function answerOf(worker: Worker, answer: Record<string, unknown>): AgentOutcome {
  const stream = emptyStream();
  readLine(stream, JSON.stringify(initOf(worker)));
  readLine(stream, JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: { answer } }));
  return readOutcome({ stream, seconds: 0, problem: '' }, worker);
}

/** Uma pergunta com `stop`, e o `waits_for` que o teste põe nela, se põe. */
const asking = (verdict: string, waits_for?: unknown): Record<string, unknown> => ({
  verdict, summary: 'Falta algo.', stop: { reason: 'missing', tried: ['procurei no projeto'], ...(waits_for === undefined ? {} : { waits_for }) },
});
const WAITS_MESSAGE = 'stop.waits_for precisa do nome de uma execução, em run, e do motivo, em why';
const WAITING_FOR = { run: 'aaaaaa', why: 'falta a função que ela cria' };

test('issue 47, critério 1, apontar: waits_for só existe na pergunta de quem escreve a prova, de quem planeja e de quem implementa, fora de required', () => {
  const listed = (['tester', 'planner', 'implementer', 'reviewer'] as Worker[]).map((worker) => formsOf(worker)
    .filter((form) => form.properties.stop?.properties.waits_for !== undefined)
    .map((form) => `${form.properties.verdict.enum[0]}:${form.properties.stop.required.includes('waits_for')}`));
  assert.deepEqual(listed, [['product_question:false'], ['product_question:false'], ['contradiction:false'], []]);
  const waits = formsOf('planner').find((form) => form.properties.verdict.enum[0] === 'product_question').properties.stop.properties.waits_for;
  assert.deepEqual(waits.required, ['run', 'why']);
  const blocked = formsOf('implementer').find((form) => form.properties.verdict.enum[0] === 'blocked');
  assert.equal(blocked.properties.stop.properties.waits_for, undefined);
});

test('issue 47, critério 1, apontar: a pergunta que aponta leva waits, e stop fica só com motivo e tentativas; sem waits_for, a resposta vale como antes', () => {
  for (const [worker, verdict] of [['tester', 'product_question'], ['planner', 'product_question'], ['implementer', 'contradiction']] as const) {
    const outcome = answerOf(worker, asking(verdict, WAITING_FOR));
    assert.equal(outcome.kind, 'verdict');
    assert.deepEqual((outcome as { waits?: unknown }).waits, WAITING_FOR);
    assert.deepEqual((outcome as { stop?: unknown }).stop, { reason: 'missing', tried: ['procurei no projeto'] });
    const plain = answerOf(worker, asking(verdict));
    assert.equal('waits' in plain, false);
    assert.deepEqual((plain as { stop?: unknown }).stop, { reason: 'missing', tried: ['procurei no projeto'] });
  }
});

test('issue 47, critério 1, apontar: waits_for sem run ou sem why, vazio, com só espaços ou quebras, nulo, texto ou lista é recusado com a frase do ticket', () => {
  const refused: unknown[] = [
    { run: 'aaaaaa' }, { why: 'falta a função' }, { run: '  ', why: 'falta a função' }, { run: 'aaaaaa', why: '  ' },
    { run: 'aaaaaa', why: '\n\n' }, null, 'aaaaaa', [WAITING_FOR],
  ];
  for (const waits_for of refused) {
    assert.deepEqual(answerOf('planner', asking('product_question', waits_for)), { kind: 'failed', reason: 'invalid_verdict', detail: WAITS_MESSAGE }, JSON.stringify(waits_for));
  }
});

test('issue 47, critério 1, apontar: quem entrega o nome e o motivo com quebra de linha recebe uma linha só', () => {
  const outcome = answerOf('planner', asking('product_question', { run: 'aaaaaa', why: 'falta a função\nque ela cria' }));
  assert.deepEqual((outcome as { waits?: unknown }).waits, WAITING_FOR);
});

/** Um papel que aponta, com a resposta escrita à mão no que o programa deixaria no disco, para `resume` ler. */
type Answer = {
  by?: PointingRole; step?: string; verdict?: string; summary?: string; waits?: unknown; before?: EventBody[];
  /** `null` para uma saída sem o gasto. */
  cost?: number | null; write?: { file: string; text: string }; decisions?: string[];
};

class AnswerWorld extends PointWorld {
  /**
   * Aprova, espera o preparo cair e escreve à mão a resposta do papel `by` no passo `step`: a visita, com o `step_started`
   * e o log de saída. Quem aponta sai com `waits` como `waits_for`. `before` são os eventos entre o preparo e a visita.
   */
  async answered(id: string, { by = 'planner', step = 'plan', verdict = 'product_question', summary = 'Falta algo.', waits = WAITING_FOR, before = [], cost = 0.5, write, decisions }: Answer = {}): Promise<void> {
    this.approve(id);
    await this.dropped(id);
    const tree = (this.events(id).findLast((event) => event.type === 'step_started' && (event as { step?: string }).step === 'prepare') as { tree: string }).tree;
    if (write !== undefined) fs.writeFileSync(this.runPath(id, 'worktree-1', write.file), write.text);
    this.append(id, { type: 'resumed', step: 'prepare', reason: 'interrupted' });
    this.append(id, { type: 'step_finished', step: 'prepare', verdict: 'done' });
    for (const body of before) this.append(id, body);
    this.append(id, { type: 'step_started', step, visit: 1, interrupted: false, session: 's9', tree });
    const seq = this.events(id).at(-1)!.seq;
    const tools = by === 'planner' ? ['Glob', 'Grep', 'Read', 'StructuredOutput'] : ['Edit', 'Glob', 'Grep', 'Read', 'StructuredOutput', 'Write', 'mcp__ovenbird__run'];
    const stop = { reason: 'missing', tried: ['procurei no projeto'], ...(waits === undefined ? {} : { waits_for: waits }) };
    const lines = [
      { type: 'system', subtype: 'init', model: 'claude-opus-5-6', apiKeySource: 'none', tools, mcp_servers: by === 'planner' ? [] : [{ name: 'ovenbird', status: 'connected' }] },
      { type: 'result', subtype: 'success', is_error: false, ...(cost === null ? {} : { total_cost_usd: cost }), modelUsage: { 'claude-opus-5-6': {} }, structured_output: { answer: { verdict, summary, stop, ...(decisions === undefined ? {} : { decisions }) } } },
    ];
    fs.writeFileSync(this.runPath(id, 'logs', `${seq}-${step}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  }
}

/** O `type:step` de cada evento depois do último `resumed`. */
const sinceResume = (world: World, id: string): string[] => {
  const events = world.events(id);
  return events.slice(events.findLastIndex(({ type }) => type === 'resumed') + 1).map(({ type, ...rest }) => `${type}:${(rest as { step?: string }).step ?? ''}`);
};

/** O mesmo fluxo com o testador no lugar do planejador, no passo `plan`. */
const TESTER_POINT_FLOW = {
  ...POINT_DELIVER_FLOW,
  steps: { ...(POINT_DELIVER_FLOW.steps as object), plan: { kind: 'agent', role: 'tester', max_visits: 1, next: { proof_ready: 'implement', product_question: 'ask', exhausted: 'ask' } } },
} as unknown as Flow;

/** O planejador já terminou o plano, antes de o implementador começar. */
const PLANNED: EventBody[] = [agentStart('plan', 's0'), { type: 'step_finished', step: 'plan', verdict: 'planned', data: PLAN_DATA }];

const POINTERS_BY_STEP: [PointingRole, string][] = [['planner', 'plan'], ['tester', 'plan'], ['implementer', 'implement']];
for (const [by, step] of POINTERS_BY_STEP) {
  test(`issue 47, critério 2, apontar: ${by} com outra falhada vira waiting_on no passo ${step}, com o motivo e o gasto da visita`, async (t) => {
    const world = new AnswerWorld(t);
    world.failed('aaaaaa');
    world.prepared('bbbbbb', { flow: by === 'tester' ? TESTER_POINT_FLOW : POINT_DELIVER_FLOW, delivers: true });
    await world.answered('bbbbbb', { by, step, ...(by === 'implementer' ? { verdict: 'contradiction', before: PLANNED } : {}) });
    // O testador tem a pasta dele: a espera a solta, e ela some.
    if (by === 'tester') fs.mkdirSync(world.runPath('bbbbbb', 'desk'), { recursive: true });
    assert.equal(world.cli('resume', 'bbbbbb').code, 0);
    await until(() => world.events('bbbbbb').at(-1)?.type === 'waiting_on');
    const wait = world.events('bbbbbb').at(-1) as Record<string, any>;
    assert.deepEqual([wait.type, wait.step, wait.by, wait.reason, wait.on, wait.usage.usd], ['waiting_on', step, by, 'falta a função que ela cria', [{ run: 'aaaaaa' }], 0.5]);
    assert.equal(sinceResume(world, 'bbbbbb').some((item) => item.startsWith('step_finished') || item.startsWith('asked')), false);
    // A pasta some depois do evento, para uma queda no meio não perder a resposta.
    if (by === 'tester') await until(() => !fs.existsSync(world.runPath('bbbbbb', 'desk')));
  });
}

test('issue 47, critério 2, apontar: o motivo com quebra de linha sai numa linha só no waiting_on', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  await world.answered('bbbbbb', { waits: { run: 'aaaaaa', why: 'falta a função\nque ela cria' } });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)?.type === 'waiting_on');
  assert.equal((world.events('bbbbbb').at(-1) as { reason: string }).reason, 'falta a função que ela cria');
});

test('issue 47, critério 2, apontar: outra juntada depois de a execução começar acaba a espera na hora, e o trabalho recomeça sobre a base nova', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  await world.answered('bbbbbb');
  world.merge('aaaaaa');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => afterWaitOver(world, 'bbbbbb').includes('step_started:prepare'));
  assert.deepEqual(sinceResume(world, 'bbbbbb').slice(0, 3), ['waiting_on:plan', 'wait_over:plan', 'step_started:prepare']);
  const over = world.events('bbbbbb').findLast(({ type }) => type === 'wait_over') as { base?: string };
  assert.equal(over.base, world.main());
});

test('issue 47, critério 2, apontar: outra recusada e depois juntada também acaba a espera em wait_over', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  await world.answered('bbbbbb');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)?.type === 'waiting_on');
  world.append('aaaaaa', { type: 'reviewed', result: 'refused', text: 'não serve' });
  world.merge('aaaaaa');
  await until(() => world.events('bbbbbb').some(({ type }) => type === 'wait_over'));
});

test('issue 47, critério 2, apontar: uma saída sem o gasto põe usage incomplete no waiting_on, e status --json segue com 0', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  await world.answered('bbbbbb', { cost: null });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)?.type === 'waiting_on');
  const wait = world.events('bbbbbb').at(-1) as { usage: { usd: number; incomplete?: boolean } };
  assert.deepEqual([wait.usage.usd, wait.usage.incomplete], [0, true]);
  assert.equal(world.cli('status', 'bbbbbb', '--json').code, 0);
});

test('issue 47, critério 2, apontar: o implementador que aponta depois de mudar um protegido vira blocked, sem espera', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const file = world.runPath('bbbbbb', 'project.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), protected: ['b.txt'] }));
  await world.answered('bbbbbb', { by: 'implementer', step: 'implement', verdict: 'contradiction', before: PLANNED, write: { file: 'b.txt', text: 'escrito antes\n' } });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  const implemented = (event: RunEvent): boolean => event.type === 'step_finished' && (event as { step?: string }).step === 'implement';
  await until(() => world.events('bbbbbb').some(implemented));
  const done = world.events('bbbbbb').find(implemented) as { verdict: string; failure?: string };
  assert.deepEqual([done.verdict, done.failure], ['blocked', 'protected_files']);
  assert.equal(world.events('bbbbbb').some(({ type }) => type === 'waiting_on'), false);
});

test('issue 47, critério 2, apontar: o código que o implementador mudou e as decisões dele não somem com a espera', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  // Só um projeto com `checks`, que prova o que muda, anota que o código mudou: é o que diz que a revisão ficou para trás.
  const file = world.runPath('bbbbbb', 'project.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), checks: [] }));
  await world.answered('bbbbbb', { by: 'implementer', step: 'implement', verdict: 'contradiction', before: PLANNED, write: { file: 'a.txt', text: 'escrito antes\n' }, decisions: ['decidi X'] });
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => world.events('bbbbbb').at(-1)?.type === 'waiting_on');
  const wait = world.events('bbbbbb').at(-1) as { changed?: true; decisions?: string[] };
  assert.deepEqual([wait.changed, wait.decisions], [true, ['decidi X']]);
  assert.match(world.cli('status', 'bbbbbb').out, /implement: decidi X/);
});

test('issue 47, critério 2, apontar: a mudança e as decisões de quem apontou valem uma vez só, e somem quando o trabalho recomeça', () => {
  const waiting = { ...pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a função'), changed: true, decisions: ['decidi X'] } as EventBody;
  const work: [number, EventBody][] = [[0, CREATED], [1, ASKED], [2, APPROVED], [3, PLANNED[0]!], [4, PLANNED[1]!], [5, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's1', tree: 't1' }]];
  assert.equal(computeState(POINT_FLOW, events(work)).touched, false);
  // Uma espera de quem não mudou o código não diz que ele mudou.
  assert.equal(computeState(POINT_FLOW, events([...work, [6, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a função')]])).touched, false);
  const again: [number, EventBody][] = [...work, [6, waiting], [7, { type: 'resumed', step: 'implement', reason: 'interrupted' }], [8, pointed('implementer', 'implement', [{ run: 'aaaaaa' }], 'falta a função')]];
  const state = computeState(POINT_FLOW, events(again));
  assert.equal(state.touched, true);
  assert.deepEqual(state.decisions, [{ step: 'implement', text: 'decidi X' }]);
  const over = computeState(POINT_FLOW, events([...again, [9, { type: 'wait_over', step: 'implement', how: 'ready', on: [{ run: 'aaaaaa' }], base: 'bbb', found: {} }]]));
  assert.equal(over.touched, false);
  assert.deepEqual(over.decisions, []);
});

test('issue 47, critério 2, apontar: outra recusada e já juntada quando o agente aponta acaba a espera na hora', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  await world.answered('bbbbbb');
  world.append('aaaaaa', { type: 'reviewed', result: 'refused', text: 'não serve' });
  world.merge('aaaaaa');
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => sinceResume(world, 'bbbbbb').length >= 3);
  assert.deepEqual(sinceResume(world, 'bbbbbb').slice(0, 3), ['waiting_on:plan', 'wait_over:plan', 'step_started:prepare']);
});

/** Responde `bbbbbb`, a retoma e espera o próximo passo que para: a pergunta, a falha ou a espera. */
async function pointed3(world: AnswerWorld, options: Answer = {}): Promise<{ last: RunEvent; summary: string; stop: unknown }> {
  await world.answered('bbbbbb', options);
  assert.equal(world.cli('resume', 'bbbbbb').code, 0);
  await until(() => ['asked', 'failed', 'waiting_on'].includes(world.events('bbbbbb').at(-1)!.type));
  const events = world.events('bbbbbb');
  const done = events.findLast(({ type }) => type === 'step_finished') as { summary?: string; data?: { stop?: unknown } } | undefined;
  return { last: events.at(-1)!, summary: done?.summary ?? '', stop: done?.data?.stop };
}

/** A linha que o resumo ganha quando a espera não dá. */
const refusedLine = (run: string, why: string): string => `o agente quis esperar ${run}, e não dá: ${why}`;
const WHY = 'falta a função que ela cria';

/** Uma execução que está numa espera apontada por `plan`, e depois foi mandada seguir: o que o `before` escreve. */
const RELEASED = (on: WaitsOn[]): EventBody[] => [
  agentStart('plan', 's0'), pointed('planner', 'plan', [{ run: 'aaaaaa' }], WHY),
  { type: 'wait_over', step: 'plan', how: 'released', on, found: {} },
];

/** Outro repositório do git, numa pasta própria do teste. */
function otherRepo(world: AnswerWorld): string {
  const dir = world.path('outro');
  fs.mkdirSync(dir);
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, env: world.env });
  spawnSync('git', ['-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', 'commit', '-q', '--allow-empty', '-m', 'inicio'], { cwd: dir, env: world.env });
  return dir;
}

/** Muda o repositório que o `project.json` de uma execução diz. */
function repositoryOf(world: AnswerWorld, id: string, repository: string): void {
  const file = world.runPath(id, 'project.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), repository }));
}

test('issue 47, critério 3, apontar: zzzzzz, que não existe, vai à pessoa com o motivo, e o resumo traz a linha depois da frase', async (t) => {
  const world = new AnswerWorld(t);
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary, stop } = await pointed3(world, { waits: { run: 'zzzzzz', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary, `Falta algo.\n${refusedLine('zzzzzz', 'não existe neste repositório')}`);
  assert.deepEqual(Object.keys(stop as object).sort(), ['reason', 'tried']);
});

test('issue 47, critério 3, apontar: outra juntada antes de bbbbbb existir vai à pessoa: já está na main', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'já está na main'));
});

test('issue 47, critério 3, apontar: outra cancelada vai à pessoa: foi cancelada', async (t) => {
  const world = new AnswerWorld(t);
  world.place('aaaaaa', { delivers: true, title: 'Outra', source: '25.md', more: [APPROVED, STARTED, { type: 'ended', state: 'cancelled' }] });
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'foi cancelada'));
});

test('issue 47, critério 3, apontar: a própria execução vai à pessoa: é esta execução', async (t) => {
  const world = new AnswerWorld(t);
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'bbbbbb', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('bbbbbb', 'é esta execução'));
});

test('issue 47, critério 3, apontar: mandada seguir pelo nome da outra vai à pessoa: você mandou seguir sem ela', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { before: RELEASED([{ run: 'aaaaaa' }]) });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'você mandou seguir sem ela'));
});

test('issue 47, critério 3, apontar: mandada seguir pela issue 25, que é a outra (25.md), vai à pessoa: você mandou seguir sem ela', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { before: RELEASED([{ issue: '#25' }]) });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'você mandou seguir sem ela'));
});

test('issue 47, critério 3, apontar: a que já está na base diz isso, mesmo que a pessoa tenha mandado seguir sem ela', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { summary } = await pointed3(world, { before: RELEASED([{ run: 'aaaaaa' }]) });
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'já está na main'));
});

test('issue 47, critério 3, apontar: a linha traz o nome da branch de partida, e a conferência não deixa pasta temporária', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt');
  world.merge('aaaaaa');
  world.git('branch', 'desenvolvimento');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const file = world.runPath('bbbbbb', 'events.jsonl');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"from":"refs/heads/main"', '"from":"refs/heads/desenvolvimento"'));
  world.env.TMPDIR = world.path('temporaria');
  fs.mkdirSync(world.env.TMPDIR);
  const { summary } = await pointed3(world);
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'já está na desenvolvimento'));
  await until(() => world.processes().length === 0);
  assert.deepEqual(fs.readdirSync(world.env.TMPDIR).filter((name) => name.startsWith('ovenbird-overlap-')), []);
});

test('issue 47, critério 3, apontar: outra recusada vai à pessoa: você a recusou', async (t) => {
  const world = new AnswerWorld(t);
  world.delivered('aaaaaa', 'novo.txt', { tail: [{ type: 'reviewed', result: 'refused', text: 'não serve' }] });
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'você a recusou'));
});

test('issue 47, critério 3, apontar: outra sem branch (o fluxo dela não tem entrega) vai à pessoa: não cria uma branch', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa', { delivers: false });
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'não cria uma branch'));
});

test('issue 47, critério 3, apontar: outra com eventos ilegíveis vai à pessoa: não pode ser lida', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  fs.writeFileSync(world.runPath('aaaaaa', 'events.jsonl'), 'isto não é json\n');
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'não pode ser lida'));
});

test('issue 47, critério 3, apontar: outra cuja pasta de repositório sumiu vai à pessoa: não existe neste repositório', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  repositoryOf(world, 'aaaaaa', world.path('sumido'));
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'não existe neste repositório'));
});

test('issue 47, critério 3, apontar: outra de outro repositório do git vai à pessoa: não existe neste repositório', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  repositoryOf(world, 'aaaaaa', otherRepo(world));
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary.split('\n').at(-1), refusedLine('aaaaaa', 'não existe neste repositório'));
});

test('issue 47, critério 3, apontar: a linha é o resumo inteiro quando a pergunta não traz outro texto', async (t) => {
  const world = new AnswerWorld(t);
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { summary } = await pointed3(world, { summary: '', waits: { run: 'zzzzzz', why: WHY } });
  assert.equal(summary, refusedLine('zzzzzz', 'não existe neste repositório'));
});

test('issue 47, critério 3, apontar: sem fluxo que entrega, a pergunta segue sem a linha', async (t) => {
  const world = new AnswerWorld(t);
  world.prepared('bbbbbb', { flow: POINT_FLOW });
  const { last, summary } = await pointed3(world, { waits: { run: 'zzzzzz', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary, 'Falta algo.');
});

test('issue 47, critério 3, apontar: sem a base de partida gravada, a pergunta segue sem a linha', async (t) => {
  const world = new AnswerWorld(t);
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const file = world.runPath('bbbbbb', 'events.jsonl');
  const [first, ...rest] = fs.readFileSync(file, 'utf8').trim().split('\n');
  const created = JSON.parse(first!);
  delete created.from;
  fs.writeFileSync(file, [JSON.stringify(created), ...rest].join('\n') + '\n');
  const { last, summary } = await pointed3(world, { waits: { run: 'zzzzzz', why: WHY } });
  assert.equal(last.type, 'asked');
  assert.equal(summary, 'Falta algo.');
});

test('issue 47, critério 3, apontar: a resposta que aponta uma outra que dá para esperar não vira pergunta', async (t) => {
  const world = new AnswerWorld(t);
  world.failed('aaaaaa');
  world.prepared('bbbbbb', { flow: POINT_DELIVER_FLOW, delivers: true });
  const { last, summary } = await pointed3(world, { waits: { run: 'aaaaaa', why: WHY } });
  assert.equal(last.type, 'waiting_on');
  assert.equal(summary, '');
});

// Issue 47, critério 2 (ponta a ponta, com o Claude de mentira): fora da caixa desta execução, porque abre outra.

test('issue 47, critério 2, apontar: a execução que aponta espera a outra, que entrega, e chega à entrega na base nova', async (t) => {
  const world = new DeliveryWorld(t);
  const first = await world.through();
  assert.equal(first.status.state, 'delivered');
  world.claude({
    tester: [proof({ 'case-1': [sees('m.frete(50)'), '5'], 'case-2': [sees('m.frete(200)'), '0'] })],
    planner: [
      `answer('product_question', { summary: 'Falta algo.', stop: { reason: 'missing', tried: ['procurei'], waits_for: { run: '${first.id}', why: 'falta a função' } } });`,
      'plan();',
    ],
    implementer: [`fs.writeFileSync('src/total.mjs', fs.readFileSync('src/total.mjs', 'utf8').replace(': 15', ': 5')); answer('done', { summary: 'troquei o frete' });`],
  });
  const text = `${promised({
    criteria: '1. WHEN o total é 50 THEN the system SHALL cobrar frete `5`\n2. WHEN o total é 200 THEN the system SHALL cobrar frete `0`',
    cases: [
      caseText('case-1', { old_code: 'fails', level: 'api', action: 'chamar `frete(50)`', expected: 'devolve `5`' }),
      caseText('case-2', { criterion: '2', level: 'api', action: 'chamar `frete(200)`', expected: 'devolve `0`' }),
    ].join('\n'),
  })}\n## Scope\n\n- files: src/total.mjs\n- risk: none\n`;
  fs.writeFileSync(world.path('ticket.md'), text);
  const id = world.run();
  await world.settled(id);
  world.approve(id);
  await until(() => world.events(id).some(({ type }) => type === 'waiting_on'), 35);
  const wait = world.events(id).findLast(({ type }) => type === 'waiting_on') as { by: string; on: WaitsOn[] };
  assert.deepEqual([wait.by, wait.on], ['planner', [{ run: first.id }]]);
  world.git('merge', '-q', '--no-ff', '-m', `junta ${first.id}`, BRANCH(first.id));
  await until(() => world.events(id).some(({ type }) => type === 'wait_over'), 35);
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered');
  const main = world.git('rev-parse', 'main').trim();
  const over = world.events(id).findLast((event) => event.type === 'wait_over') as { base?: string } | undefined;
  assert.equal(over?.base, main);
  assert.equal(finished(world, id, 'deliver')[0].data.delivery.base, main);
  assert.equal(world.calls(id, 'planner').length, 2);
});

// Issue 47, quarta parte: a lista das outras execuções, que os agentes recebem ao começar uma conversa.

/** Roda `work` com o `HOME` do mundo, onde o Ovenbird acha as execuções, e devolve o `HOME` ao que era. */
function atHome<T>(world: World, work: () => T): T {
  const home = process.env.HOME;
  process.env.HOME = world.home;
  try {
    return work();
  } finally {
    process.env.HOME = home;
  }
}

/** Quem pergunta: a `bbbbbb`, na base de agora da `main`, com a branch de partida `refs/heads/main`. */
function whoAsks(world: AnswerWorld, more: Partial<Who> = {}): Who {
  return { project: { repository: world.path('repo') }, base: world.main(), from: FROM, source: '30.md', run: 'bbbbbb', ...more };
}

/** A lista que `otherRuns` devolve para quem pergunta, com o `HOME` do mundo. */
function listed(world: AnswerWorld, who: Who = whoAsks(world), released: WaitsOn[] = []): OtherRun[] {
  return atHome(world, () => otherRuns(who, released));
}

test('issue 47, critério 1, lista: a ordem é da mais nova para a mais antiga, com nome, título, estado e arquivos de cada uma', (t) => {
  const world = new AnswerWorld(t);
  world.place('aaaaaa', { title: 'Título aaaaaa', delivers: true, files: 'a.txt', age: 300 });
  // O `## Scope` desta entrega diz b.txt, mas ela mudou novo.txt: a lista traz o que a entrega mudou.
  world.delivered('cccccc', 'novo.txt', { title: 'Título cccccc', files: 'b.txt', age: 200 });
  world.failed('hhhhhh', { title: 'Título hhhhhh', files: 'a.txt', age: 100 });
  world.place('bbbbbb', { age: 10 });
  assert.deepEqual(listed(world), [
    { run: 'hhhhhh', title: 'Título hhhhhh', state: 'falhou em implement', files: ['a.txt'] },
    { run: 'cccccc', title: 'Título cccccc', state: 'entregue, e ainda não juntada', files: ['novo.txt'] },
    { run: 'aaaaaa', title: 'Título aaaaaa', state: 'espera a pessoa em approve', files: ['a.txt'] },
  ]);
});

test('issue 47, critério 1, lista: cancelada, recusada, sem branch, ilegível, de outro repositório e a própria saem, uma de cada vez', (t) => {
  const world = new AnswerWorld(t);
  world.place('aaaaaa', { delivers: true, age: 600 });
  world.place('eeeeee', { delivers: true, age: 500 });
  world.delivered('ffffff', 'f.txt', { age: 400 });
  world.place('gggggg', { delivers: true, age: 300 });
  world.place('kkkkkk', { delivers: true, age: 200 });
  world.place('llllll', { delivers: true, age: 150 });
  // A própria execução de quem pergunta: é a mais nova, e não pode aparecer na sua lista.
  world.place('bbbbbb', { delivers: true, age: 1 });
  const ids = (): string[] => listed(world).map(({ run }) => run);
  assert.deepEqual(ids(), ['llllll', 'kkkkkk', 'gggggg', 'ffffff', 'eeeeee', 'aaaaaa']);
  world.append('eeeeee', { type: 'ended', state: 'cancelled' });
  assert.deepEqual(ids(), ['llllll', 'kkkkkk', 'gggggg', 'ffffff', 'aaaaaa']);
  world.append('ffffff', { type: 'reviewed', result: 'refused', text: 'não serve' });
  assert.deepEqual(ids(), ['llllll', 'kkkkkk', 'gggggg', 'aaaaaa']);
  repositoryOf(world, 'gggggg', otherRepo(world));
  assert.deepEqual(ids(), ['llllll', 'kkkkkk', 'aaaaaa']);
  fs.writeFileSync(world.runPath('kkkkkk', 'flow', 'flow.json'), JSON.stringify(FLOW));
  assert.deepEqual(ids(), ['llllll', 'aaaaaa']);
  fs.writeFileSync(world.runPath('llllll', 'events.jsonl'), 'isto não é JSON\n');
  assert.deepEqual(ids(), ['aaaaaa']);
});

test('issue 47, critério 1, lista: entregue aparece; juntada depois que esta começou vem como tal; juntada na base de agora, some', (t) => {
  const world = new AnswerWorld(t);
  world.delivered('cccccc', 'novo.txt', { title: 'Outra', files: 'b.txt', age: 200 });
  const before = world.main();
  assert.deepEqual(listed(world), [{ run: 'cccccc', title: 'Outra', state: 'entregue, e ainda não juntada', files: ['novo.txt'] }]);
  world.merge('cccccc');
  assert.deepEqual(listed(world, whoAsks(world, { base: before })), [
    { run: 'cccccc', title: 'Outra', state: 'entregue, e já juntada depois que esta começou', files: ['novo.txt'] },
  ]);
  assert.deepEqual(listed(world), []);
});

test('issue 47, critério 1, lista: uma entregue juntada depois que esta começou e depois recusada sai da lista', (t) => {
  const world = new AnswerWorld(t);
  world.delivered('cccccc', 'novo.txt', { title: 'Outra', age: 200 });
  const before = world.main();
  world.merge('cccccc');
  const who = whoAsks(world, { base: before });
  assert.equal(listed(world, who).length, 1);
  world.append('cccccc', { type: 'reviewed', result: 'refused', text: 'não serve' });
  assert.deepEqual(listed(world, who), []);
});

test('issue 47, critério 1, lista: são no máximo 10, da mais nova para a mais antiga; com 11, a mais antiga fica de fora', (t) => {
  const world = new AnswerWorld(t);
  const ten = ['aaaa10', 'aaaa09', 'aaaa08', 'aaaa07', 'aaaa06', 'aaaa05', 'aaaa04', 'aaaa03', 'aaaa02', 'aaaa01'];
  for (let i = 1; i <= 10; i++) world.place(`aaaa${String(i).padStart(2, '0')}`, { title: `Título ${i}`, delivers: true, age: 100 - i });
  world.place('bbbbbb', { age: 1 });
  assert.deepEqual(listed(world).map(({ run }) => run), ten);
  world.place('aaaa00', { title: 'Título 0', delivers: true, age: 200 });
  assert.deepEqual(listed(world).map(({ run }) => run), ten);
});

test('issue 47, critério 1, lista: sem from, sem base, ou com uma branch que não existe no repositório, a lista é vazia', (t) => {
  const world = new AnswerWorld(t);
  world.place('aaaaaa', { delivers: true });
  assert.equal(listed(world).length, 1);
  assert.deepEqual(listed(world, whoAsks(world, { from: undefined })), []);
  assert.deepEqual(listed(world, whoAsks(world, { base: undefined })), []);
  assert.deepEqual(listed(world, whoAsks(world, { from: 'refs/heads/nao-existe' })), []);
});

test('issue 47, critério 1, lista: quem a pessoa mandou não esperar sai da lista, pelo nome da execução ou pela issue', (t) => {
  const world = new AnswerWorld(t);
  world.place('aaaaaa', { delivers: true, source: '25.md' });
  assert.equal(listed(world).length, 1);
  assert.equal(listed(world, whoAsks(world), [{ run: 'aaaaaa' }]).length, 0);
  assert.equal(listed(world, whoAsks(world), [{ issue: '#25' }]).length, 0);
  assert.equal(listed(world, whoAsks(world), [{ issue: '#26' }]).length, 1);
});

test('issue 47, critério 1, lista: briefOthers traz a lista e os nomes soltos; sem branch de partida ou num fluxo sem entrega, devolve nada', (t) => {
  const world = new AnswerWorld(t);
  world.place('aaaaaa', { title: 'Outra', delivers: true });
  world.place('bbbbbb', { delivers: true, age: 10 });
  world.append('bbbbbb', { type: 'wait_over', step: 'plan', how: 'released', on: [{ issue: '#25' }], found: {} });
  world.place('cccccc', { delivers: false, age: 20 });
  world.place('dddddd', { delivers: true, age: 30 });
  const file = world.runPath('dddddd', 'events.jsonl');
  const [created, ...rest] = fs.readFileSync(file, 'utf8').trim().split('\n');
  const { from: _from, ...withoutFrom } = JSON.parse(created!);
  fs.writeFileSync(file, [JSON.stringify(withoutFrom), ...rest].join('\n') + '\n');
  const brief = (id: string): ReturnType<typeof briefOthers> => atHome(world, () => {
    const run = runDir(world.runPath(id));
    const flow = JSON.parse(fs.readFileSync(world.runPath(id, 'flow', 'flow.json'), 'utf8')) as Flow;
    return briefOthers(run, flow, readProject(run), computeState(flow, world.events(id)));
  });
  // O `dddddd` não tem `from`, mas é uma execução que ainda vai trazer algo: a lista de quem pergunta a traz.
  assert.deepEqual(brief('bbbbbb'), {
    others: [
      { run: 'dddddd', title: 'Depende', state: 'espera a pessoa em approve', files: ['a.txt'] },
      { run: 'aaaaaa', title: 'Outra', state: 'espera a pessoa em approve', files: ['a.txt'] },
    ],
    released: ['#25'],
  });
  assert.deepEqual(brief('cccccc'), {});
  assert.deepEqual(brief('dddddd'), {});
});

test('issue 47, critério 1, lista: cada texto do estado sai do que a execução está fazendo', () => {
  const DELIVERED: [number, EventBody][] = [
    [0, CREATED], [1, ASKED], [2, APPROVED], [3, STARTED],
    [4, { type: 'step_finished', step: 'implement', verdict: 'done' }],
    [5, { type: 'step_started', step: 'deliver', visit: 1, interrupted: false }],
    [6, { type: 'step_finished', step: 'deliver', verdict: 'done', summary: 'fix/x', data: { delivery: { branch: 'fix/x', commit: 'c1', base: 'b1', from: FROM, attention: [] } } }],
    [7, { type: 'ended', state: 'delivered' }],
  ];
  // O `FLOW` pula a preparação da cópia, e por isso o passo que roda é o implement.
  const state = (flow: Flow, list: [number, EventBody][]): RunState => computeState(flow, events(list));
  assert.equal(stateText(state(FLOW, [[0, CREATED], [1, ASKED], [2, APPROVED], [3, STARTED]]), false), 'em implement');
  assert.equal(stateText(state(FLOW, [[0, CREATED], [1, ASKED]]), false), 'espera a pessoa em approve');
  assert.equal(stateText(state(FLOW, [[0, CREATED], [1, ASKED], [2, APPROVED], [3, WAITING]]), false), 'espera outra execução');
  assert.equal(stateText(state(FLOW, [[0, CREATED], [1, ASKED], [2, APPROVED], [3, STARTED], [4, { type: 'failed', step: 'implement', reason: 'exit', detail: 'saiu com 1' }]]), false), 'falhou em implement');
  assert.equal(stateText(state(POINT_DELIVER_FLOW, DELIVERED), false), 'entregue, e ainda não juntada');
  assert.equal(stateText(state(POINT_DELIVER_FLOW, DELIVERED), true), 'entregue, e já juntada depois que esta começou');
});

test('issue 47, critério 1, lista: a pasta temporária da conta some, mesmo com uma entrega ainda não juntada', (t) => {
  const world = new AnswerWorld(t);
  world.delivered('cccccc', 'novo.txt', { title: 'Outra', age: 200 });
  const tmp = world.path('tmp');
  fs.mkdirSync(tmp);
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = tmp;
  try {
    assert.equal(listed(world).length, 1);
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
  assert.deepEqual(fs.readdirSync(tmp).filter((name) => name.startsWith('ovenbird-overlap-')), []);
});

const ROLES_DIR = path.join(import.meta.dirname, '..', 'roles');
const OTHER: OtherRun = { run: 'aaaaaa', title: 'Outra', state: 'espera a pessoa em approve', files: ['a.txt'] };

/** O texto de um papel com a lista dada, e o resto do pedido como um ticket qualquer. */
function promptFor(worker: 'tester' | 'planner' | 'implementer' | 'reviewer', briefing: Partial<Briefing> = {}): string {
  return writePrompt(readInstructions(ROLES_DIR, worker), { worker, lost: false, ticket: '# Um ticket\n', answers: [], rules: [], checks: [], ...briefing });
}

/** Só a seção das execuções que a pessoa mandou não esperar, separada do resto: o ticket também vai num bloco `dado` com linhas `- `. */
function releasedIn(prompt: string): { inside: string; outside: string } {
  const part = prompt.split(/^# /m).find((text) => text.startsWith('Execuções que a pessoa mandou não esperar\n'));
  assert.ok(part !== undefined, 'a seção não aparece');
  return split(part);
}

test('issue 47, critério 1, lista: a lista e as que a pessoa mandou não esperar ficam em blocos dado, e a instrução fica de fora', () => {
  for (const worker of ['tester', 'planner', 'implementer'] as const) {
    const prompt = promptFor(worker, { ticket: promised(), others: [OTHER], released: ['#25'] });
    const { inside, outside } = split(prompt);
    assert.ok(inside.includes('- aaaaaa: Outra; espera a pessoa em approve; arquivos: a.txt'), worker);
    const alone = releasedIn(prompt);
    assert.equal(alone.inside, '- #25\n', worker);
    assert.ok(alone.outside.includes('Siga sem elas'), worker);
    for (const part of ['stop.waits_for', 'não está na sua pasta', 'não escreva isso no lugar dela', 'mexer nos mesmos arquivos não é motivo']) {
      assert.ok(outside.includes(part), `${worker}: ${part}`);
      assert.equal(inside.includes(part), false, `${worker}: ${part}`);
    }
  }
});

test('issue 47, critério 1, lista: título e arquivo com quebra de linha ou crase ficam numa linha só, dentro do bloco', () => {
  const odd: OtherRun = { run: 'aaaaaa', title: 'Tem\nquebra ```crase```', state: 'em implement', files: ['x\ny.txt', 'c```d'] };
  const { inside } = split(promptFor('planner', { others: [odd] }));
  assert.deepEqual(inside.split('\n').filter((line) => line.startsWith('- aaaaaa:')), ['- aaaaaa: Tem quebra ```crase```; em implement; arquivos: x y.txt, c```d']);
});

test('issue 47, critério 1, lista: sem nenhuma, nenhuma seção aparece; só com quem a pessoa mandou, aparece só a à parte; sem arquivos, a linha termina no estado', () => {
  for (const none of [promptFor('planner'), promptFor('planner', { others: [], released: [] })]) {
    assert.equal(none.includes('# Outras execuções do repositório'), false);
    assert.equal(none.includes('# Execuções que a pessoa mandou não esperar'), false);
  }
  const only = promptFor('planner', { released: ['#25'] });
  assert.equal(only.includes('# Outras execuções do repositório'), false);
  assert.equal(only.includes('# Execuções que a pessoa mandou não esperar'), true);
  assert.ok(split(promptFor('planner', { others: [{ ...OTHER, files: [] }] })).inside.split('\n').includes('- aaaaaa: Outra; espera a pessoa em approve'));
});

// Os dois testes abaixo abrem outra caixa (o Claude de mentira): o `bwrap` desta execução não os deixa rodar.

test('issue 47, critério 1, lista: Claude de mentira, quem escreve a prova, quem planeja e quem implementa recebem a lista; o revisor não', async (t) => {
  const world = new DeliveryWorld(t, { project: { review: true } });
  const first = await world.through();
  const second = await world.through();
  const line = `- ${first.id}: O frete de 100 reais é cobrado; entregue, e ainda não juntada; arquivos: src/total.mjs`;
  for (const role of ['tester', 'planner', 'implementer'] as const) {
    assert.ok(world.calls(second.id, role)[0]!.prompt.split('\n').includes(line), role);
  }
  assert.equal(world.calls(second.id, 'reviewer')[0]!.prompt.includes('Outras execuções do repositório'), false);
  fs.writeFileSync(world.path('flow', 'flow.json'), JSON.stringify(flow('approve', proofSteps())));
  const third = await world.through();
  assert.equal(world.calls(third.id, 'planner')[0]!.prompt.includes('Outras execuções do repositório'), false);
});

test('issue 47, critério 1, lista: Claude de mentira, quem planeja recebe a lista com a outra execução, e depois de `resume --now` a ordem de seguir sem ela', async (t) => {
  const world = new DeliveryWorld(t);
  const first = await world.through();
  world.claude({
    tester: [proof({ 'case-1': [sees('m.frete(50)'), '5'], 'case-2': [sees('m.frete(200)'), '0'] })],
    planner: [
      `answer('product_question', { summary: 'Falta algo.', stop: { reason: 'missing', tried: ['procurei'], waits_for: { run: '${first.id}', why: 'falta a função' } } });`,
      'plan();',
    ],
    implementer: [`fs.writeFileSync('src/total.mjs', fs.readFileSync('src/total.mjs', 'utf8').replace(': 15', ': 5')); answer('done', { summary: 'troquei o frete' });`],
  });
  const text = `${promised({
    criteria: '1. WHEN o total é 50 THEN the system SHALL cobrar frete `5`\n2. WHEN o total é 200 THEN the system SHALL cobrar frete `0`',
    cases: [
      caseText('case-1', { old_code: 'fails', level: 'api', action: 'chamar `frete(50)`', expected: 'devolve `5`' }),
      caseText('case-2', { criterion: '2', level: 'api', action: 'chamar `frete(200)`', expected: 'devolve `0`' }),
    ].join('\n'),
  })}\n## Scope\n\n- files: src/total.mjs\n- risk: none\n`;
  fs.writeFileSync(world.path('ticket.md'), text);
  const id = world.run();
  await world.settled(id);
  world.approve(id);
  await until(() => world.events(id).some(({ type }) => type === 'waiting_on'), 35);
  assert.equal(world.cli('resume', id, '--now').code, 0);
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered');
  const calls = world.calls(id, 'planner');
  assert.equal(calls.length, 2);
  assert.ok(calls[0]!.prompt.split('\n').includes(`- ${first.id}: ${'O frete de 100 reais é cobrado'}; entregue, e ainda não juntada; arquivos: src/total.mjs`));
  assert.equal(calls[1]!.prompt.includes('Outras execuções do repositório'), false);
  assert.equal(calls[1]!.prompt.includes('Execuções que a pessoa mandou não esperar'), true);
  const alone = releasedIn(calls[1]!.prompt);
  assert.equal(alone.inside, `- ${first.id}\n`);
  assert.ok(alone.outside.includes('Siga sem elas'));
});
