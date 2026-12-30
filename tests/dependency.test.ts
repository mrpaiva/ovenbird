import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { standing, waitsOn } from '../src/after.ts';
import { namesOf } from '../src/dependency.ts';
import type { Flow } from '../src/flow.ts';
import type { EventBody, RunEvent, WaitsOn } from '../src/journal.ts';
import { reasonToNotify } from '../src/notify.ts';
import { computeState, isAwaiting, owesWait } from '../src/state.ts';
import { currentState } from '../src/store.ts';
import { measureTimes, timeLines } from '../src/times.ts';
import { AgentWorld, EDIT, finished } from './agents.ts';
import { BRANCH, DeliveryWorld, promised } from './deliveries.ts';
import { proof, sees } from './proofs.ts';
import { caseText, commit, ticket } from './tickets.ts';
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
  delivered(id: string, file: string, options: Place = {}): void {
    const branch = `fix/${id}`;
    const base = this.main();
    this.git('switch', '-q', '-c', branch);
    commit(this, { [file]: `${file}\n` });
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
  assert.deepEqual(json.waits_for, [{ issue: '#25', run: 'aaaaaa', state: 'failed', by: 'ticket', reason: 'after: #25' }]);
  assert.equal(json.question, undefined);
  assert.ok(json.times.waiting_dependency >= 7200 && json.times.waiting_dependency < 7260, `${json.times.waiting_dependency}`);
});

test('issue 46, critério 3: sem nenhuma execução, a linha diz que ela ainda não foi iniciada', async (t) => {
  const world = new WaitWorld(t);
  await awaitingTwoHours(world);
  const json = world.status('bbbbbb');
  assert.deepEqual(json.waits_for, [{ issue: '#25', run: null, state: null, by: 'ticket', reason: 'after: #25' }]);
  const lines = world.cli('status', 'bbbbbb').out.split('\n').map((line) => line.trim());
  assert.ok(lines.includes('aguardando: #25: nenhuma execução foi iniciada; continua sozinha quando ela for juntada na main'));
});

test('issue 46, critério 3: uma dependência citada pelo nome da execução aparece como o nome, sem issue', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa');
  world.dependent({ after: 'aaaaaa', age: 7200, asked: 59, more: [APPROVED, waitingOn([{ run: 'aaaaaa' }], 'after: aaaaaa')] });
  await world.hold('bbbbbb');
  const json = world.status('bbbbbb');
  assert.deepEqual(json.waits_for, [{ issue: null, run: 'aaaaaa', state: 'failed', by: 'ticket', reason: 'after: aaaaaa' }]);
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
  assert.deepEqual(world.status('bbbbbb').waits_for, [{ issue: '#25', run: 'dddddd', state: 'failed', by: 'ticket', reason: 'after: #25' }]);
});

test('issue 46, critério 3: uma execução que não cria uma branch mostra o estado dela, e por que não dá para conferir', async (t) => {
  const world = new WaitWorld(t);
  world.failed('aaaaaa', { delivers: false });
  await awaitingTwoHours(world);
  assert.deepEqual(world.status('bbbbbb').waits_for, [{ issue: '#25', run: 'aaaaaa', state: 'failed', by: 'ticket', reason: 'after: #25' }]);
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
  await until(() => (world.notices().at(-1)?.at(-1) ?? '').endsWith('parou no passo implement (interrupted): o condutor morreu'));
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
