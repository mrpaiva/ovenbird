import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { reasonToNotify } from '../src/conductor/notice.ts';
import { measureTimes } from '../src/run/times.ts';
import { computeState, reviewState, type RunState } from '../src/run/state.ts';
import { sha256 } from '../src/system/text.ts';
import { agent } from './agents.ts';
import { BRANCH, DeliveryWorld, DIE, movingSteps } from './deliveries.ts';
import { assertState, done, proof, PROOF_RUNTIME, read, review, STRAIGHT } from './proofs.ts';
import { ALONE } from './tickets.ts';
import { flow, person, script, World } from './world.ts';

/**
 * Três partes: o estado, calculado dos eventos; os comandos, com entregas montadas à mão numa pasta de teste;
 * e a execução inteira, com o Claude de mentira. A prova de verdade, com a caixa, fica em outro lugar.
 */
const FLOW = flow('write_proof', {
  write_proof: { kind: 'agent', role: 'tester', next: { proof_ready: 'prove_old' } },
  prove_old: script('old', { ready: 'prove', failed: 'ask' }, { prove: 'old' }),
  prove: script('new', { passed: 'deliver', failed: 'ask' }, { prove: 'new' }),
  deliver: script('deliver', { done: 'delivered', base_changed: 'prove_old', conflict: 'ask' }, { deliver: 'branch' }),
  ask: person({ continue: 'deliver', cancel: 'cancelled' }),
}) as Flow;

const at = (seconds: number): string => new Date(Date.UTC(2026, 11, 30, 10, 0, seconds)).toISOString();

/** Uma execução entregue na base `b0`, com a branch `fix/x`, e o número de eventos que ela tem. */
function delivered(): RunEvent[] {
  const bodies: EventBody[] = [
    { type: 'run_created', project: 'p', flow: 'f', from: 'refs/heads/main', base: 'b0' },
    { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'write_proof', verdict: 'proof_ready', data: { proof: { number: 1 } } },
    { type: 'step_started', step: 'prove_old', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'prove_old', verdict: 'ready', data: {} },
    { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 'T1' },
    { type: 'step_finished', step: 'prove', verdict: 'passed', data: {} },
    { type: 'step_started', step: 'deliver', visit: 1, interrupted: false, tree: 'T1' },
    { type: 'branching', step: 'deliver', branch: 'fix/x', commit: 'c1', base: 'b0' },
    { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: 'fix/x', commit: 'c1', base: 'b0', from: 'refs/heads/main', attention: [] } } },
    { type: 'ended', state: 'delivered' },
  ];
  return bodies.map((body, i) => ({ v: 1, seq: i + 1, at: at(i), ...body }) as RunEvent);
}

const reopen = (events: RunEvent[]): RunEvent[] => [
  ...events,
  { v: 1, seq: events.length + 1, at: at(100), type: 'reopened', step: 'deliver', base: 'b1', tree: 'T2' },
];

const state = (events: RunEvent[]): RunState => computeState(FLOW, events);

test('issue 44, critério 2: reabrir zera voltas, avaliação e PRs, e volta a provar na base nova', () => {
  const events = delivered();
  events.push({ v: 1, seq: events.length + 1, at: at(50), type: 'published', repository: 'p', into: 'main', url: 'https://example.com/pull/7' } as RunEvent);
  const before = state(events);
  assert.equal(before.status, 'delivered');
  assert.equal(before.published.length, 1);

  const after = state(reopen(events));
  assert.equal(after.status, 'running');
  assert.equal(after.current, 'prove_old');
  assert.equal(after.base, 'b1');
  assert.equal(after.carried, 'T2');
  assert.equal(after.copied, false);
  assert.equal(after.moves, 0);
  assert.equal(after.delivery, undefined);
  assert.deepEqual(after.published, []);
  assert.equal(reviewState(after.review), 'unreviewed');
  assert.equal(after.earlier.length, 1);
  assert.equal(after.earlier[0]!.delivery.branch, 'fix/x');
  assert.equal(after.earlier[0]!.published.length, 1);
  assert.equal(after.branches.find(({ branch }) => branch === 'fix/x')?.reopened, true);
});

test('issue 44, critério 5: a nova entrega sai em outra branch, e a antiga continua listada', () => {
  const events = reopen(delivered());
  events.push(
    { v: 1, seq: events.length + 1, at: at(110), type: 'step_started', step: 'prove_old', visit: 2, interrupted: false } as RunEvent,
    { v: 1, seq: events.length + 2, at: at(111), type: 'step_finished', step: 'prove_old', verdict: 'ready', data: {} } as RunEvent,
    { v: 1, seq: events.length + 3, at: at(112), type: 'step_started', step: 'prove', visit: 2, interrupted: false, tree: 'T2' } as RunEvent,
    { v: 1, seq: events.length + 4, at: at(113), type: 'step_finished', step: 'prove', verdict: 'passed', data: {} } as RunEvent,
    { v: 1, seq: events.length + 5, at: at(114), type: 'step_started', step: 'deliver', visit: 2, interrupted: false, tree: 'T2' } as RunEvent,
    { v: 1, seq: events.length + 6, at: at(115), type: 'branching', step: 'deliver', branch: 'fix/x-2', commit: 'c2', base: 'b1' } as RunEvent,
    { v: 1, seq: events.length + 7, at: at(116), type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: 'fix/x-2', commit: 'c2', base: 'b1', from: 'refs/heads/main', attention: [] } } } as RunEvent,
    { v: 1, seq: events.length + 8, at: at(117), type: 'ended', state: 'delivered' } as RunEvent,
  );
  const done = state(events);
  assert.equal(done.status, 'delivered');
  assert.equal(done.delivery!.branch, 'fix/x-2');
  assert.equal(done.reopened, undefined);
  assert.equal(done.earlier.length, 1);
  assert.deepEqual(done.branches.map(({ branch }) => branch), ['fix/x', 'fix/x-2']);
});

test('issue 44, critério 6: desistir volta à entrega de antes, com a avaliação, os PRs e as branches', () => {
  const events = delivered();
  events.push({ v: 1, seq: events.length + 1, at: at(40), type: 'reviewed', result: 'accepted', text: 'ok' } as RunEvent);
  const accepted = state(events);
  const again = state([...reopen(events), { v: 1, seq: events.length + 2, at: at(101), type: 'ended', state: 'cancelled' } as RunEvent]);
  assert.equal(again.status, 'delivered');
  assert.equal(again.abandoned, true);
  assert.equal(again.delivery!.branch, 'fix/x');
  assert.deepEqual(again.review, accepted.review);
  assert.equal(again.branches.length, 1);
  assert.equal(again.branches[0]!.reopened, undefined);
  assert.equal(again.reopened, undefined);
  assert.equal(again.earlier.length, 0);
});

test('issue 44, critério 6: a nova prova abandonada aparece como branch abandonada, sem perder a que vale', () => {
  const events = reopen(delivered());
  events.push(
    { v: 1, seq: events.length + 1, at: at(110), type: 'step_started', step: 'prove_old', visit: 2, interrupted: false } as RunEvent,
    { v: 1, seq: events.length + 2, at: at(111), type: 'branching', step: 'deliver', branch: 'fix/x-2', commit: 'c2', base: 'b1' } as RunEvent,
    { v: 1, seq: events.length + 3, at: at(112), type: 'ended', state: 'cancelled' } as RunEvent,
  );
  const back = state(events);
  assert.equal(back.status, 'delivered');
  assert.equal(back.abandoned, true);
  assert.equal(back.delivery!.branch, 'fix/x');
  const extra = back.branches.find(({ branch }) => branch === 'fix/x-2');
  assert.equal(extra?.abandoned, true);
});

test('issue 44, critério 2: uma queda de checks depois de reabrir volta à base antiga, com a cópia que não existe', () => {
  const events = reopen(delivered());
  events.push({ v: 1, seq: events.length + 1, at: at(102), type: 'failed', step: 'deliver', reason: 'checks_broken', detail: 'x' } as RunEvent);
  const back = state(events);
  assert.equal(back.base, 'b0');
  assert.equal(back.copied, false);
  assert.equal(back.carried, 'T1');
  assert.equal(back.moves, 0);
  // Volta ao passo que trocou de base: retomar tenta entregar de novo.
  assert.equal(back.current, 'deliver');
});

test('issue 44, critério 3: reabrir uma execução que não está entregue é um journal ilegível', () => {
  const events: RunEvent[] = [
    { v: 1, seq: 1, at: at(0), type: 'run_created', project: 'p', flow: 'f' } as RunEvent,
    { v: 1, seq: 2, at: at(1), type: 'reopened', step: 'deliver', base: 'b1', tree: 'T2' } as RunEvent,
  ];
  assert.throws(() => state(events), /reabrir uma execução que não está entregue/);
});

// --- Dados das entregas montadas à mão ---

const MAIN = 'refs/heads/main';
const PULL = 'https://github.com/dona/loja/pull/7';
const TEXTS = ['entrega.md', 'pr.md', 'changes.patch'];
const START = Date.UTC(2026, 0, 1, 10);

const BY_HAND = {
  version: 1, flow: 'entrega', start: 'approve', steps: {
    approve: { kind: 'person', approves: 'ticket', question: 'Aprova o ticket?', next: { approved: 'write_proof', change_ticket: 'approve', cancel: 'cancelled' } },
    write_proof: agent('tester', { proof_ready: 'prove_old', product_question: 'ask' }),
    prove_old: { kind: 'script', prove: 'old', next: { ready: 'implement', ready_changed: 'prove', not_reproduced: 'ask', broken_proof: 'ask', environment: 'ask' } },
    implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'ask', no_change: 'ask' }),
    prove: { kind: 'script', prove: 'new', next: { passed: 'deliver', failed: 'ask', inconclusive: 'ask', environment: 'ask' } },
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered', base_changed: 'prove_old', conflict: 'ask' } },
    ask: person({ redo_proof: 'write_proof', recheck: 'prove_old', cancel: 'cancelled' }),
  },
};
const ONLY_DONE = { ...BY_HAND, steps: { ...BY_HAND.steps, deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } } };
const PROOF = { number: 1, cases: [{ case: 'mostra', command: ['sh', '-c', 'cat a.txt > /out/observed'], expected: 'novo' }], files: {} };
const OLD = { side: 'old', proof: 1, cases: [{ case: 'mostra', outcome: 'failed', why: 'different', expected: 'novo', observed: 'a' }] };
const NEW = { side: 'new', proof: 1, cases: [{ case: 'mostra', outcome: 'passed', expected: 'novo', observed: 'novo' }], checks: [] };
const ticketOf = (id: string): string => [`# T ${id}`, '', '**Kind**: feature', '', '## Problem', '', 'O texto está velho.', '', '## Criteria', '', '1. The system SHALL mostrar o texto novo', '', '## Cases', '', '### mostra', '', '- criterion: 1', '- level: command', '- action: ler o texto', '- expected: `novo`', '- uses: none', '', '## Delivery', '', `- title: T ${id}`, '- changes: O texto muda.', '- check: abra o texto e leia.', '', '## Scope', '', '- files: a.txt', '- risk: none', ''].join('\n');

type Given = { from?: string | null; changes?: Record<string, string>; review?: 'accepted' | 'refused'; published?: boolean; edited?: boolean; steps?: object };
type Made = { branch: string; commit: string; base: string; from: string | null; body: string };

/** Um repositório e uma execução escritos à mão, sem processo: quem decide o que cada passo devolveu é o teste. */
class Bench {
  readonly world: World;
  readonly first: string;

  constructor(t: TestContext) {
    this.world = new World(t);
    for (const name of ['XDG_CONFIG_HOME', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete this.world.env[name];
    this.world.env.GIT_CONFIG_GLOBAL = '/dev/null';
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'user.name', 'Ana');
    this.git('config', 'user.email', 'ana@example.com');
    this.first = this.commit({ 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n' }, 'primeiro');
  }

  /** Um git no repositório da pessoa, com a configuração de sempre. */
  git(...args: string[]): string {
    return execFileSync('git', [...ALONE, ...args], { cwd: this.world.path('repo'), env: this.world.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  }

  /** Grava um arquivo, criando as pastas que faltam. */
  write(file: string, text: string): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }

  /** Grava arquivos no repositório e faz um commit na branch atual. */
  commit(files: Record<string, string>, message: string): string {
    for (const [name, text] of Object.entries(files)) this.write(this.world.path('repo', name), text);
    this.git('add', '--', ...Object.keys(files));
    this.git('commit', '-q', '-m', message);
    return this.git('rev-parse', 'HEAD');
  }

  /** Um commit numa branch nova, a partir de `base`, e volta à `main`. */
  commitOn(branch: string, base: string, files: Record<string, string>, message: string): string {
    this.git('checkout', '-q', '-b', branch, base);
    const commit = this.commit(files, message);
    this.git('checkout', '-q', 'main');
    return commit;
  }

  /** Um commit a mais na `main`, que mexe só em `b.txt`. */
  advance(): string {
    return this.commit({ 'b.txt': 'b de hoje\n' }, 'muda b.txt');
  }

  /** Acrescenta eventos ao journal, com `seq` e `at` em sequência. */
  append(id: string, bodies: object[]): void {
    const file = this.world.runPath(id, 'events.jsonl');
    const count = fs.existsSync(file) ? this.world.events(id).length : 0;
    fs.appendFileSync(file, bodies.map((body, i) => `${JSON.stringify({ v: 1, seq: count + i + 1, at: new Date(START + (count + i) * 1000).toISOString(), ...body })}\n`).join(''));
  }

  /** Monta a execução: ticket, pasta da prova, flow e journal com `run_created` e a pergunta de aprovar, mais `tail`. */
  run(id: string, tail: object[] = [], { from = MAIN, steps = BY_HAND }: Given = {}): void {
    const { world } = this;
    const text = ticketOf(id);
    this.write(world.path(`${id}.md`), text);
    this.write(world.runPath(id, 'ticket.md'), text);
    this.write(world.runPath(id, 'lock'), '');
    fs.mkdirSync(world.runPath(id, 'logs'));
    // Um arquivo que a prova não tem: reaberta, a execução para em `proof_altered`, com caixa ou sem ela.
    this.write(world.runPath(id, 'proof-1', 'a-mais.txt'), '');
    this.write(world.runPath(id, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: world.path('fluxo/flow.json'), checks: [], review: true }));
    this.write(world.runPath(id, 'flow', 'flow.json'), JSON.stringify(steps));
    this.append(id, [
      { type: 'run_created', project: 'loja', flow: 'entrega', base: this.first, ...(from === null ? {} : { from }), ticket: { version: 1, sha256: sha256(text), found: {}, source: world.path(`${id}.md`) } },
      { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] },
      ...tail,
    ]);
  }

  /** Os eventos de uma prova que passou e entregou `made`, na visita `visit`. */
  proved(visit: number, { branch, commit, base, from, body }: Made): object[] {
    const tree = this.git('rev-parse', `${commit}^{tree}`);
    const delivery = { branch, commit, base, ...(from === null ? {} : { from }), attention: [], pull_text: sha256(body) };
    return [
      { type: 'step_started', step: 'prove', visit, interrupted: false, tree },
      { type: 'step_finished', step: 'prove', verdict: 'passed', summary: '', data: NEW },
      { type: 'step_started', step: 'deliver', visit, interrupted: false, tree },
      { type: 'branching', step: 'deliver', branch, commit, base },
      { type: 'step_finished', step: 'deliver', verdict: 'done', summary: branch, data: { delivery } },
      { type: 'ended', state: 'delivered', changes: 'saved' },
    ];
  }

  /** Uma entrega que passou, aceita ou recusada, com ou sem PR, e com o texto do PR editado ou não. */
  delivery(id: string, given: Given = {}): void {
    const { from = MAIN, changes = { 'a.txt': 'novo\n' }, review, published = false, edited = false } = given;
    const branch = `fix/${id}`;
    const commit = this.commitOn(branch, this.first, changes, `T ${id}\n\nO texto muda.\n\nOvenbird-Run: ${id}`);
    const body = `O texto muda.\n\nExecução ${id}.\n`;
    this.run(id, [
      { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
      { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false },
      { type: 'step_finished', step: 'write_proof', verdict: 'proof_ready', summary: '', data: { proof: PROOF } },
      { type: 'step_started', step: 'prove_old', visit: 1, interrupted: false },
      { type: 'step_finished', step: 'prove_old', verdict: 'ready', summary: '', data: OLD },
      { type: 'step_started', step: 'implement', visit: 1, interrupted: false },
      { type: 'step_finished', step: 'implement', verdict: 'done', summary: 'mudei o texto', data: { changed: true } },
      ...this.proved(1, { branch, commit, base: this.first, from, body }),
      ...(review === undefined ? [] : [{ type: 'reviewed', result: review, text: review === 'refused' ? 'não serve' : '' }]),
      ...(published ? [{ type: 'published', repository: 'dona/loja', into: 'main', url: PULL }] : []),
    ], given);
    this.write(this.world.runPath(id, 'entrega.md'), `# T ${id}\n\nO texto muda.\n`);
    this.write(this.world.runPath(id, 'pr.md'), edited ? `${body}\nEscrito pela pessoa.\n` : body);
    this.write(this.world.runPath(id, 'changes.patch'), `${this.git('diff', '--binary', '--full-index', this.first, commit)}\n`);
  }

  /** Os três textos da entrega, como estão no disco. Com `dir`, dentro de `deliveries/<n>`, por exemplo. */
  texts(id: string, ...dir: string[]): string[] {
    return TEXTS.map((file) => read(this.world.runPath(id, ...dir, file)));
  }
}

// --- Critério 1: o aviso de que a base andou traz o comando ---

test('issue 44, critério 1: o aviso traz o comando, e some quando a branch de partida não existe mais', (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.git('branch', 'velha', bench.first);
  bench.delivery('aaaaaa');
  bench.delivery('bbbbbb', { from: 'refs/heads/velha', changes: { 'c.txt': 'c novo\n' } });
  const lines = (...args: string[]): string[] => world.cli(...args).out.split('\n').filter((line) => line.startsWith('atenção: a ') || line.includes('reprove'));
  const aviso = 'para provar na main de hoje: ovenbird reprove aaaaaa';
  assert.deepEqual(lines('status', 'aaaaaa'), []);
  bench.advance();
  assert.deepEqual(lines('status', 'aaaaaa'), ['atenção: a main andou 1 commit depois desta prova, em outros arquivos', aviso]);
  assert.deepEqual(lines('publish', 'aaaaaa'), ['atenção: a main andou 1 commit depois desta prova, em outros arquivos', aviso]);
  bench.git('reset', '-q', '--hard', bench.first);
  bench.git('commit', '-q', '--amend', '-m', 'outra');
  assert.deepEqual(lines('status', 'aaaaaa'), ['atenção: a main foi reescrita depois desta prova', aviso]);
  bench.git('branch', '-q', '-D', 'velha');
  assert.deepEqual(lines('status', 'bbbbbb'), ['atenção: a velha, de onde esta entrega partiu, não existe mais; não dá para saber se esta prova ainda vale']);
});

// --- Critério 3: as recusas, cada uma com a sua mensagem e sem evento ---

const REFUSALS: [string, (bench: Bench) => void, string][] = [
  ['só run_created e asked', (bench) => bench.run('aaaaaa'), 'só dá para refazer a prova de uma entrega; a execução aaaaaa está waiting'],
  ['cancelada', (bench) => bench.run('aaaaaa', [{ type: 'ended', state: 'cancelled', changes: 'none' }]), 'só dá para refazer a prova de uma entrega; a execução aaaaaa está cancelled'],
  ['recusada, com a base andada', (bench) => { bench.delivery('aaaaaa', { review: 'refused' }); bench.advance(); }, 'você recusou esta entrega'],
  ['recusada, sem a base andar', (bench) => bench.delivery('aaaaaa', { review: 'refused' }), 'você recusou esta entrega'],
  ['base parada', (bench) => bench.delivery('aaaaaa'), 'a prova desta entrega já é da main de hoje'],
  ['já juntada com --no-ff', (bench) => { bench.delivery('aaaaaa'); bench.git('merge', '-q', '--no-ff', '-m', 'junta', 'fix/aaaaaa'); }, 'esta entrega já está na main'],
  ['já na main com a mesma marca', (bench) => {
    bench.delivery('aaaaaa');
    bench.commit({ 'a.txt': 'outro\n' }, 'T aaaaaa (#7)\n\nCom um ajuste à mão.\n\nOvenbird-Run: aaaaaa');
  }, 'esta entrega já está na main'],
  ['conflito', (bench) => {
    bench.delivery('aaaaaa', { changes: { 'a.txt': 'novo\n', 'b.txt': 'novo b\n' } });
    bench.commit({ 'a.txt': 'outro\n', 'b.txt': 'outro b\n' }, 'muda a e b');
  }, 'a mudança dá conflito com main em a.txt, b.txt; junte você mesmo, ou rode o ticket outra vez'],
  ['conflito, com o fluxo sem base_changed', (bench) => {
    bench.delivery('aaaaaa', { steps: ONLY_DONE });
    bench.commit({ 'a.txt': 'outro\n' }, 'muda a');
  }, 'a mudança dá conflito com main em a.txt; junte você mesmo, ou rode o ticket outra vez'],
  ['sem branch de partida', (bench) => { bench.delivery('aaaaaa', { from: null }); bench.advance(); }, 'esta entrega não partiu de uma branch, e não há uma base de hoje para provar'],
  ['branch de partida sumiu', (bench) => { bench.delivery('aaaaaa', { from: 'refs/heads/velha' }); bench.advance(); }, 'a velha, de onde esta entrega partiu, não existe mais'],
  ['fluxo sem base_changed', (bench) => { bench.delivery('aaaaaa', { steps: ONLY_DONE }); bench.advance(); }, 'o fluxo da execução aaaaaa não refaz a prova: o passo deliver não tem base_changed em next'],
  ['main com a pasta da prova', (bench) => { bench.delivery('aaaaaa'); bench.commit({ '.ovenbird/x.txt': 'x\n' }, 'prova'); }, 'a main agora tem .ovenbird, que é o lugar da prova'],
];

for (const [name, setup, message] of REFUSALS) {
  test(`issue 44, critério 3: ${name} recusa com 1, sem gravar evento`, (t) => {
    const bench = new Bench(t);
    setup(bench);
    const before = bench.world.events('aaaaaa').length;
    const result = bench.world.cli('reprove', 'aaaaaa');
    assert.deepEqual([result.code, result.err.split('\n')[0], bench.world.events('aaaaaa').length - before], [1, message, 0]);
    assert.equal(fs.existsSync(bench.world.runPath('aaaaaa', 'deliveries')), false);
  });
}

// --- Critério 4: machine.json inválido recusa antes de gravar ---

test('issue 44, critério 4: machine.json inválido recusa reprove com o caminho e o campo, sem gravar', (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa');
  bench.advance();
  bench.write(world.path('.config/ovenbird/machine.json'), '{"version":1,"slots":{"agent":0}}');
  const before = world.events('aaaaaa').length;
  const result = world.cli('reprove', 'aaaaaa');
  assert.deepEqual([result.code, result.err.split('\n')[0], world.events('aaaaaa').length - before], [1, `${world.path('.config/ovenbird/machine.json')}: slots.agent precisa ser um inteiro de 1 a 10, e é 0`, 0]);
});

// --- Critérios 2, 5 e 6: os comandos, com entregas montadas à mão ---

test('issue 44, critério 2: reprove reabre sem mexer no repositório, e a prova nova começa pela base de hoje', async (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa', { review: 'accepted', published: true, edited: true });
  const tip = bench.advance();
  const refs = bench.git('for-each-ref', '--format=%(refname) %(objectname)');
  const saved = bench.texts('aaaaaa');
  const expectedTree = bench.git('merge-tree', '--write-tree', 'main', 'fix/aaaaaa').split('\n')[0];
  const before = world.events('aaaaaa').length;
  const result = world.cli('reprove', 'aaaaaa');
  assert.equal(result.code, 0, result.err);
  assert.equal(result.out, `a execução aaaaaa vai ser provada na main de hoje (${tip.slice(0, 12)})\n`);
  const [first] = world.events('aaaaaa').slice(before) as Record<string, unknown>[];
  assert.deepEqual([first!.type, first!.step, first!.base, first!.tree], ['reopened', 'deliver', tip, expectedTree]);
  assert.deepEqual(bench.texts('aaaaaa', 'deliveries', '1'), saved);
  await world.settled('aaaaaa');
  assert.equal(bench.git('for-each-ref', '--format=%(refname) %(objectname)'), refs);
});

test('issue 44, critério 5: a segunda entrega tem outra branch, e o status e o publish trazem as linhas da anterior', async (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa', { review: 'accepted', published: true, edited: true });
  const base = bench.advance();
  for (const file of TEXTS) {
    fs.mkdirSync(world.runPath('aaaaaa', 'deliveries', '1'), { recursive: true });
    fs.copyFileSync(world.runPath('aaaaaa', file), world.runPath('aaaaaa', 'deliveries', '1', file));
  }
  const commit = bench.commitOn('fix/aaaaaa-2', base, { 'a.txt': 'novo\n' }, 'T aaaaaa\n\nO texto muda.\n\nOvenbird-Run: aaaaaa');
  bench.write(world.runPath('aaaaaa', 'pr.md'), 'texto novo\n');
  const tree = bench.git('rev-parse', `${commit}^{tree}`);
  bench.append('aaaaaa', [
    { type: 'reopened', step: 'deliver', base, tree },
    { type: 'step_started', step: 'prove_old', visit: 2, interrupted: false },
    { type: 'step_finished', step: 'prove_old', verdict: 'ready_changed', summary: '', data: OLD },
    ...bench.proved(2, { branch: 'fix/aaaaaa-2', commit, base, from: MAIN, body: 'texto novo\n' }),
  ]);
  const notes = ['branch: fix/aaaaaa-2', `o PR ${PULL} é da entrega anterior; feche-o se este o substitui`, `o texto do PR da entrega anterior, com o que você editou, está em ~/.local/state/ovenbird/runs/aaaaaa/deliveries/1/pr.md`, 'branch anterior: fix/aaaaaa'];
  const shown = (out: string): string[] => out.split('\n').filter((line) => line.startsWith('branch') || line.startsWith('o PR ') || line.startsWith('PR') || line.startsWith('o texto do PR da'));
  assert.deepEqual(shown(world.cli('status', 'aaaaaa').out).map((line) => line.split(', com ')[0]), notes.map((line) => line.split(', com ')[0]));
  // O `publish` mostra o caminho inteiro, e não `~`; e a linha da branch nova não é dele.
  const pulled = shown(world.cli('publish', 'aaaaaa').out).filter((line) => !line.startsWith('branch'));
  assert.deepEqual(pulled, [notes[1]!, notes[2]!.replace('~/.local', world.path('.local'))]);
  const status = world.status('aaaaaa');
  assert.equal(status.review.state, 'unreviewed');
  assert.equal(status.delivery.pull_requests, undefined);
  assert.equal(world.cli('review', 'aaaaaa', 'recusaria', 'nao').code, 0);
  assert.equal(world.status('aaaaaa').review.state, 'refused');
});

test('issue 44, critério 6: cancelar a nova prova volta à entrega de antes, com os textos e a avaliação', async (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa', { review: 'accepted', published: true, edited: true });
  bench.advance();
  const saved = bench.texts('aaaaaa');
  const review = world.status('aaaaaa').review;
  assert.equal(world.cli('reprove', 'aaaaaa').code, 0);
  await world.settled('aaaaaa');
  for (const file of TEXTS) fs.writeFileSync(world.runPath('aaaaaa', file), 'da prova nova\n');
  const result = world.cli('cancel', 'aaaaaa');
  const after = world.status('aaaaaa');
  assert.deepEqual([result.code, result.out, after.state, after.delivery.branch, after.delivery.pull_requests.length, after.review, bench.texts('aaaaaa'), world.events('aaaaaa').at(-1)!.type === 'ended' && (world.events('aaaaaa').at(-1) as { state?: string }).state],
    [0, 'a nova prova foi abandonada; continua valendo a entrega fix/aaaaaa\n', 'delivered', 'fix/aaaaaa', 1, review, saved, 'cancelled']);
  assert.equal(bench.git('worktree', 'list').split('\n').length, 1);
  assert.equal(world.cli('reprove', 'aaaaaa').code, 0);
  await world.settled('aaaaaa');
  assert.equal(world.events('aaaaaa').filter((event) => event.type === 'reopened').length, 2);
});

const PROGRAM = path.join(import.meta.dirname, '..', 'src', 'run-order.ts');

/** Manda a `src/run-order.ts` o cancelamento conferido, com `seen` igual ao número de eventos que a execução tem. */
function cancelByProgram(world: World, id: string): { code: number | null; out: string; err: string } {
  const input = JSON.stringify({ v: 1, run: id, seen: world.events(id).length, verb: 'cancel' });
  const result = spawnSync(process.execPath, [PROGRAM], { cwd: world.home, env: world.env, input, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

test('janela, critério 39: cancelar a nova prova pelo programa devolve `kept` com a branch, e a entrega de antes volta', async (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa', { review: 'accepted', published: true, edited: true });
  bench.advance();
  const saved = bench.texts('aaaaaa');
  assert.equal(world.cli('reprove', 'aaaaaa').code, 0);
  await world.settled('aaaaaa');
  const result = cancelByProgram(world, 'aaaaaa');
  const after = world.status('aaaaaa');
  assert.equal(result.out, '{"v":1,"done":true,"kept":"fix/aaaaaa"}\n');
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, '');
  assert.deepEqual([after.state, after.delivery.branch, bench.texts('aaaaaa')], ['delivered', 'fix/aaaaaa', saved]);
  assert.equal((world.events('aaaaaa').at(-1) as { state?: string }).state, 'cancelled');
});

test('janela, critério 39: se a cópia da entrega de antes sumiu, o programa recusa com o motivo e grava só a falha', async (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa', { review: 'accepted', published: true, edited: true });
  bench.advance();
  assert.equal(world.cli('reprove', 'aaaaaa').code, 0);
  await world.settled('aaaaaa');
  fs.rmSync(world.runPath('aaaaaa', 'deliveries'), { recursive: true, force: true });
  const before = world.events('aaaaaa').length;
  const result = cancelByProgram(world, 'aaaaaa');
  const refused = JSON.parse(result.out).refused as string[];
  assert.equal(result.code, 1, result.err);
  assert.equal(result.err, '');
  assert.match(refused[0]!, /^a execução aaaaaa não foi encerrada: a cópia da entrega anterior sumiu/);
  const events = world.events('aaaaaa');
  assert.equal(events.length, before + 1);
  assert.deepEqual({ type: events.at(-1)!.type, reason: (events.at(-1) as { reason?: string }).reason }, { type: 'failed', reason: 'copy_broken' });
});

test('issue 44, critério 6: depois de desistir, `caso` compara com o patch da entrega que vale', async (t) => {
  const bench = new Bench(t);
  const { world } = bench;
  bench.delivery('aaaaaa', { review: 'accepted', changes: { 'a.txt': 'novo\n', 'caso.txt': 'da entrega\n' } });
  bench.advance();
  assert.equal(world.cli('reprove', 'aaaaaa').code, 0);
  await world.settled('aaaaaa');
  fs.writeFileSync(world.runPath('aaaaaa', 'changes.patch'), 'da prova nova\n');
  assert.equal(world.cli('cancel', 'aaaaaa').code, 0);
  const item = /#(\d+)/.exec(world.cli('review', 'aaaaaa', 'defeito', 'o texto some').out)![1]!;
  bench.commit({ 'caso.txt': 'da entrega\n' }, 'o caso da entrega');
  const lines = world.cli('review', 'aaaaaa', 'caso', item, 'caso.txt').out.split('\n');
  assert.deepEqual(lines.slice(0, 2), [`caso de #${item}: caso.txt`, `atenção: caso.txt é o mesmo que a entrega escreveu, ou não mudou depois do registro de #${item}; confira se ele falha sem a correção`]);
});

// --- Critério 5 e 6: funções puras, o tempo e o aviso ---

test('issue 44, critério 2: o tempo volta a contar em reopened, e o intervalo até ele não é de ninguém', () => {
  const events = reopen(delivered());
  const tail: EventBody[] = [
    { type: 'baseline', checks: [], evidence: 'e' } as unknown as EventBody,
    { type: 'step_started', step: 'prove_old', visit: 2, interrupted: false },
    { type: 'step_finished', step: 'prove_old', verdict: 'ready', data: {} },
    { type: 'ended', state: 'cancelled' },
  ];
  const at_ = [130, 130, 190, 200];
  tail.forEach((body, i) => events.push({ v: 1, seq: events.length + 1, at: at(at_[i]!), ...body } as RunEvent));
  const times = measureTimes(FLOW, events);
  assert.equal(times.total, 110);
  assert.equal(times.waiting, 0);
});

test('issue 44, critério 6: desistir não avisa que terminou', () => {
  assert.equal(reasonToNotify(FLOW, state(delivered())), 'terminou (delivered): fix/x; veja com ovenbird pending');
  const events = reopen(delivered());
  events.push({ v: 1, seq: events.length + 1, at: at(101), type: 'ended', state: 'cancelled' } as RunEvent);
  assert.equal(reasonToNotify(FLOW, state(events)), undefined);
});

// --- Com o Claude de mentira: a execução inteira. A caixa não deixa abrir outra, então estes rodam fora dela. ---

async function shipped(world: DeliveryWorld): Promise<string> {
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  return id;
}

async function again(world: DeliveryWorld, id: string): Promise<Record<string, any>> {
  const result = world.cli('reprove', id);
  assert.equal(result.code, 0, result.err);
  return world.settled(id);
}

test('issue 44, critério 2: a entrega refeita com o Claude de mentira não chama quem prova, planeja ou implementa', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps(), project: { review: true } });
  const id = await shipped(world);
  fs.appendFileSync(world.runPath(id, 'pr.md'), 'Uma linha a mais.\n');
  world.advance({ 'andou.txt': '1\n' });
  const untouched = world.untouched();
  const commit = world.git('rev-parse', BRANCH(id)).trim();
  assertState(await again(world, id), 'delivered');
  assert.deepEqual(world.verdicts(id), [...STRAIGHT.slice(0, -1), 'review clean', 'deliver done', 'prove_old ready_changed', 'prove passed', 'review clean', 'deliver done']);
  assert.deepEqual([world.calls(id, 'tester').length, world.calls(id, 'planner').length, world.calls(id, 'implementer').length, world.calls(id, 'reviewer').length], [1, 1, 1, 2]);
  assert.equal(world.status(id).delivery.branch, `${BRANCH(id)}-2`);
  assert.deepEqual(world.branches().sort(), [BRANCH(id), `${BRANCH(id)}-2`].sort());
  assert.equal(world.git('rev-parse', BRANCH(id)).trim(), commit);
  assert.deepEqual(world.untouched(), untouched);
  assert.match(read(world.runPath(id, 'deliveries', '1', 'pr.md')), /Uma linha a mais\./);
});

test('issue 44, critério 2: uma prova nova que falha volta ao implementador, e a entrega sai no fim', async (t) => {
  const priced = (test: string): string => `import { GRATIS } from './gratis.mjs';\n\n\n\nexport const frete = (total) => (total ${test} 100 ? GRATIS : 15);\n`;
  const world = new DeliveryWorld(t, {
    steps: movingSteps(), files: { 'src/total.mjs': priced('>'), 'src/gratis.mjs': 'export const GRATIS = 0;\n' },
    script: { tester: [proof()], planner: ['plan();', 'plan();'], implementer: [done(priced('>=')), done(priced('>=').replace('GRATIS :', '0 :'))] },
  });
  const id = await shipped(world);
  world.advance({ 'src/gratis.mjs': 'export const GRATIS = 1;\n' });
  assertState(await again(world, id), 'delivered');
  const last = world.verdicts(id);
  assert.deepEqual(last.slice(last.lastIndexOf('prove_old ready_changed')), ['prove_old ready_changed', 'prove failed', 'plan planned', 'implement done', 'prove passed', 'review skipped', 'deliver done']);
  assert.deepEqual([world.calls(id, 'tester').length, world.calls(id, 'planner').length, world.calls(id, 'implementer').length], [1, 2, 2]);
});

test('issue 44, critério 2: o gasto da nova prova conta no limite da mesma execução, e sem saldo ela pausa', async (t) => {
  const world = new DeliveryWorld(t, {
    steps: movingSteps(), project: { review: true }, runtime: { ...PROOF_RUNTIME, limits: { usd: 1, minutes: 60 } },
    script: { reviewer: [`spend(1.25); ${review()}`, `spend(0.25); ${review()}`] },
  });
  const id = await shipped(world);
  world.advance({ 'andou.txt': '1\n' });
  const paused = await again(world, id);
  assertState(paused, 'waiting', 'cost_limit', 'review');
  assert.equal(paused.usage.usd, 1.25);
  assert.equal(world.calls(id, 'reviewer').length, 1);
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assertState(end, 'delivered');
  assert.deepEqual([end.usage.usd, end.usage.limits.usd, end.delivery.branch], [1.5, 2, `${BRANCH(id)}-2`]);
});

test('issue 44, critério 6: queda depois de os textos novos serem gravados volta à entrega de antes', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = await shipped(world);
  const saved = TEXTS.map((file) => read(world.runPath(id, file)));
  world.advance({ 'andou.txt': '1\n' });
  world.trap('update-ref', 'after', DIE);
  assert.equal(world.cli('reprove', id).code, 0);
  assertState(await world.settled(id), 'failed', 'interrupted');
  assert.equal(world.cli('cancel', id).code, 0);
  const status = world.status(id);
  assert.equal(status.state, 'delivered');
  assert.equal(status.delivery.branch, BRANCH(id));
  assert.deepEqual(TEXTS.map((file) => read(world.runPath(id, file))), saved);
  assert.ok(world.cli('status', id).out.split('\n').some((line) => line.startsWith(`branch: ${BRANCH(id)}-2, criada numa nova prova que foi abandonada`)));
  assertState(await again(world, id), 'delivered');
  assert.equal(world.status(id).delivery.branch, `${BRANCH(id)}-3`);
});

/** O condutor da nova prova morre com a entrega nova já gravada nos eventos, e antes do fim. */
async function diedDelivered(t: TestContext): Promise<{ world: DeliveryWorld; id: string; saved: string[]; texts: () => string[] }> {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = await shipped(world);
  const texts = (): string[] => TEXTS.map((file) => read(world.runPath(id, file)));
  const saved = texts();
  world.advance({ 'andou.txt': '1\n' });
  world.trap('apply', 'after', DIE);
  assertState(await again(world, id), 'failed', 'interrupted');
  const last = world.events(id).at(-1) as { type: string; step?: string; verdict?: string };
  assert.deepEqual([last.type, last.step, last.verdict], ['step_finished', 'deliver', 'done']);
  return { world, id, saved, texts };
}

test('issue 44, critério 6: queda no meio do cancel, com os textos antigos de volta: resume recusa, e cancel termina', async (t) => {
  const { world, id, saved, texts } = await diedDelivered(t);
  for (const file of TEXTS) fs.copyFileSync(world.runPath(id, 'deliveries', '1', file), world.runPath(id, file));
  const before = world.events(id).length;
  const refused = world.cli('resume', id);
  assert.deepEqual([refused.code, refused.err.trim(), world.events(id).length], [1, `a nova prova da execução ${id} estava sendo abandonada; para terminar: ovenbird cancel ${id}`, before]);
  assert.equal(world.cli('cancel', id).code, 0);
  const status = world.status(id);
  assert.deepEqual([status.state, status.delivery.branch, texts()], ['delivered', BRANCH(id), saved]);
});

test('issue 44, critério 5: queda depois da entrega nova, com os textos dela: resume entrega a segunda branch', async (t) => {
  const { world, id, saved } = await diedDelivered(t);
  const written = (): string[] => TEXTS.slice(0, 2).map((file) => read(world.runPath(id, file)));
  const fresh = written();
  assert.notEqual(fresh[0], saved[0]);
  assert.equal(world.cli('resume', id).code, 0);
  const status = await world.settled(id);
  assertState(status, 'delivered');
  assert.equal(status.delivery.branch, `${BRANCH(id)}-2`);
  assert.deepEqual(written(), fresh);
});

test('issue 44, critério 6: cancelamento atendido pelo condutor no meio da entrega, sem perder a entrega de antes', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = await shipped(world);
  const saved = TEXTS.map((file) => read(world.runPath(id, file)));
  const notices = world.notices().length;
  world.advance({ 'andou.txt': '1\n' });
  world.trap('update-ref', 'after', `: > '${world.runPath(id, 'cancel')}'`);
  assertState(await again(world, id), 'delivered');
  const status = world.status(id);
  assert.equal(status.delivery.branch, BRANCH(id));
  assert.deepEqual(TEXTS.map((file) => read(world.runPath(id, file))), saved);
  assert.equal(world.notices().length, notices);
});

test('issue 44, critério 5: a branch de uma entrega reaberta não é tomada por outra tentativa', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const first = world.git('rev-parse', 'main').trim();
  const id = await shipped(world);
  const commit = world.git('rev-parse', BRANCH(id)).trim();
  world.advance({ 'andou.txt': '1\n' });
  assertState(await again(world, id), 'delivered');
  world.git('reset', '-q', '--hard', first);
  assertState(await again(world, id), 'delivered');
  assert.equal(world.status(id).delivery.branch, `${BRANCH(id)}-3`);
  assert.equal(world.git('rev-parse', BRANCH(id)).trim(), commit);
});
