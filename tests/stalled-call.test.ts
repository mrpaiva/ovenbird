import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { test } from 'node:test';
import { type AgentOutcome, agentArgs, callProgram, emptyStream, findStall, type Finished, readLine, readOutcome, type Stop, type Stream } from '../src/agent/claude.ts';
import { serveCommands } from '../src/agent/commands.ts';
import type { Flow } from '../src/run/flow.ts';
import type { RunEvent } from '../src/run/journal.ts';
import { programBox } from '../src/agent/claude-box.ts';
import { commandBox, writeBoxFiles } from '../src/system/sandbox.ts';
import { computeState, nextAction } from '../src/run/state.ts';
import { AgentWorld, EDIT, flag } from './agents.ts';
import { DraftWorld } from './drafts.ts';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// A abertura de um programa que tem as ferramentas do implementador, como o de verdade.
const OPENING = {
  type: 'system', subtype: 'init', model: 'm',
  tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'StructuredOutput', 'mcp__ovenbird__run'],
  mcp_servers: [{ name: 'ovenbird', status: 'connected' }], apiKeySource: 'none',
};

/** Um uso de `Read` com o id dado: o pedido que o modelo faz. */
const useOf = (id: string): object => ({ type: 'assistant', message: { model: 'm', content: [{ type: 'tool_use', id, name: 'Read', input: {} }] } });
/** A resposta de uma ferramenta, com o id do pedido. */
const answerOf = (id: string): object => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: '' }] } });
/** `count` usos de `Read`, com ids diferentes. */
const idsOf = (count: number): string[] => Array.from({ length: count }, (_, i) => `u${i + 1}`);

/** A saída de uma chamada, linha a linha, como o condutor a lê. */
function streamOf(...events: object[]): Stream {
  const stream = emptyStream();
  for (const event of events) readLine(stream, JSON.stringify(event));
  return stream;
}

/** Uma chamada que acabou por `stop`, com a saída dada depois da abertura. */
function finished(stop: Stop | undefined, ...events: object[]): Finished {
  return { stream: streamOf(OPENING, ...events), stop, seconds: 1, problem: 'morreu' };
}

const answer = (verdict: string): object => ({ type: 'result', subtype: 'success', is_error: false, structured_output: { answer: { verdict, summary: 'ok' } } });

test('issue 114, parte 1, critério 1, função: uma chamada sem linha nova é encerrada a partir de 900 segundos', () => {
  const seen = [0, 899, 900, 7200].map((seconds) => findStall(emptyStream(), seconds) ?? null);
  const answered = findStall(streamOf({ type: 'result', subtype: 'success' }), 7200) ?? null;
  assert.deepEqual([...seen, answered], [null, null, 'agent_idle', 'agent_idle', null]);
});

test('issue 114, parte 1, critério 2, função: a chamada é encerrada com 401 usos de ferramenta, e não com 400', () => {
  const stalled = (events: object[]): string | null => findStall(streamOf(...events), 0) ?? null;
  const ids = idsOf(401);
  assert.deepEqual([
    stalled(idsOf(400).map(useOf)),
    stalled(ids.map(useOf)),
    stalled([...idsOf(400).map(useOf), { type: 'assistant', message: { model: 'm', content: [{ type: 'tool_use', id: 'resposta', name: 'StructuredOutput', input: {} }] } }]),
    stalled([...idsOf(400).map(useOf), useOf('u400')]),
    stalled([...ids.map(useOf), { type: 'result', subtype: 'success' }]),
    stalled([...ids.map(useOf), ...ids.map(answerOf)]),
  ], [null, 'agent_endless', null, null, null, 'agent_endless']);
});

test('issue 114, parte 1, critério 3, função: a chamada encerrada usa a resposta válida que já chegou, ou grava o motivo', () => {
  const show = (outcome: AgentOutcome): unknown[] => {
    if (outcome.kind === 'verdict') return [outcome.kind, outcome.verdict, outcome.summary];
    if (outcome.kind === 'failed' || outcome.kind === 'paused') return [outcome.kind, outcome.reason, outcome.detail];
    return [outcome.kind];
  };
  const overage = { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', isUsingOverage: true } };
  const rejected = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } };
  const seen = [
    show(readOutcome(finished('agent_idle'), 'implementer')),
    show(readOutcome(finished('agent_endless', { type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0.5 }), 'implementer')),
    show(readOutcome(finished('agent_idle', answer('done')), 'implementer')),
    show(readOutcome(finished('agent_idle', rejected), 'implementer')),
    show(readOutcome(finished('agent_endless', { type: 'result', subtype: 'error_max_budget_usd', is_error: true }), 'implementer')),
    show(readOutcome(finished('agent_idle', answer('talvez')), 'implementer')).slice(0, 2),
  ];
  assert.deepEqual(seen, [
    ['failed', 'agent_idle', 'o agente ficou 15 minutos sem dar sinal'],
    ['failed', 'agent_endless', 'o agente usou ferramentas 400 vezes sem terminar'],
    ['verdict', 'done', 'ok'],
    ['paused', 'usage_limit', 'o limite de uso do plano acabou'],
    ['paused', 'cost_limit', 'o gasto chegou ao limite no meio do passo'],
    ['failed', 'invalid_verdict'],
  ]);
  // Os outros casos: cancelar, crédito pago, programa trocado e a recusa do formato continuam como eram.
  assert.deepEqual(show(readOutcome(finished('cancelled', ...idsOf(401).map(useOf)), 'implementer')), ['cancelled']);
  assert.deepEqual(show(readOutcome(finished('agent_idle', overage), 'implementer')).slice(0, 2), ['paused', 'paid_credits']);
  const other = { ...OPENING, tools: ['Read'] };
  assert.deepEqual(show(readOutcome({ stream: streamOf(other), stop: 'agent_idle', seconds: 1, problem: '' }, 'implementer')).slice(0, 2), ['failed', 'agent_broken']);
  assert.deepEqual(show(readOutcome(finished('agent_endless', { type: 'result', subtype: 'error_max_structured_output_retries', is_error: true }), 'implementer')).slice(0, 2), ['failed', 'invalid_verdict']);
  // Sem `worker`, é o pedido mínimo: a abertura vem sem ferramentas, como a do modelo de teste.
  const minimal = { stream: streamOf({ type: 'system', subtype: 'init', model: 'm', tools: [], mcp_servers: [], apiKeySource: 'none' }), stop: 'agent_idle' as const, seconds: 1, problem: '' };
  assert.deepEqual(show(readOutcome(minimal)), ['failed', 'agent_idle', 'o agente ficou 15 minutos sem dar sinal']);
});

test('issue 114, parte 1, critério 4, função: na segunda travada seguida a execução para, e `resume` abre visita e conversa novas', () => {
  const flow = {
    version: 1, flow: 'f', start: 'implement',
    steps: {
      implement: {
        kind: 'agent', role: 'implementer', max_visits: 2,
        next: { done: 'delivered', no_change: 'implement', blocked: 'cancelled', contradiction: 'cancelled', exhausted: 'ask' },
      },
      ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'implement', cancel: 'cancelled' } },
    },
  } as unknown as Flow;
  const at = (n: number): string => `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`;
  const body = (value: object, n: number): RunEvent => ({ v: 1, seq: n, at: at(n), ...value } as unknown as RunEvent);
  const starts = body({ type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's1', tree: 't1' }, 2);
  const where = (events: RunEvent[]): string => {
    const state = computeState(flow, [body({ type: 'run_created', project: 'p', flow: 'f' }, 1), ...events]);
    const head = `${state.status} ${state.current}`;
    if (state.status !== 'running') return head;
    const action = nextAction(flow, state);
    if (action.do !== 'run') return head;
    return `${head} visita ${action.visit} ${action.interrupted} ${state.session === undefined ? 'conversa nova' : `conversa ${state.session}`}`;
  };
  // A primeira travada segue sozinha na visita 2; a segunda para. O `resumed` abre a visita 3, numa conversa nova.
  const second = body({ type: 'step_started', step: 'implement', visit: 2, interrupted: false, session: 's2', tree: 't1' }, 4);
  const seen = ['agent_idle', 'agent_endless'].flatMap((reason) => [
    where([starts, body({ type: 'failed', step: 'implement', reason, detail: 'x' }, 3)]),
    where([starts, body({ type: 'failed', step: 'implement', reason, detail: 'x' }, 3), second, body({ type: 'failed', step: 'implement', reason, detail: 'x' }, 5)]),
    where([starts, body({ type: 'failed', step: 'implement', reason, detail: 'x' }, 3), second, body({ type: 'failed', step: 'implement', reason, detail: 'x' }, 5), body({ type: 'resumed', step: 'implement', reason }, 6)]),
  ]);
  assert.deepEqual(seen, [
    'running implement visita 2 false conversa nova', 'failed implement', 'running implement visita 3 false conversa nova',
    'running implement visita 2 false conversa nova', 'failed implement', 'running implement visita 3 false conversa nova',
  ]);
});

// Os testes abaixo abrem o programa do agente, com o Claude de mentira e a caixa de verdade. Num teste, não rodam
// dentro de uma caixa: o `bwrap` não abre outro dentro dela. Rodam com `node --test tests/stalled-call.test.ts`, fora da caixa.

/** Uma chamada do implementador, com o roteiro dado, e o silêncio que encerra. Os comandos dela são os de verdade. */
async function call(world: AgentWorld, script: string, { idleSeconds, seconds = 60 }: { idleSeconds: number; seconds?: number }): Promise<Finished> {
  world.claude({ implementer: [script] });
  const [box, work, sessions] = [world.path('box'), world.path('work'), world.path('sessions')];
  writeBoxFiles(box);
  fs.mkdirSync(work);
  fs.writeFileSync(path.join(work, '.git'), '');
  fs.mkdirSync(sessions);
  fs.writeFileSync(world.path('lock'), '');
  const socket = path.join(box, 'run.sock');
  const commands = await serveCommands({
    socketPath: socket, logPath: world.path('commands.log'), lockPath: world.path('lock'), box: () => commandBox({ boxDir: box, work: { dir: work, locked: [] } }),
  });
  try {
    return await callProgram({
      box: programBox({ boxDir: box, program: world.path('bin/claude'), login: world.path('.claude'), sessions, work: { dir: work, locked: [] }, writable: true, socket }),
      args: agentArgs({ worker: 'implementer', model: 'barato', effort: 'medium', usd: 1, session: randomUUID(), resume: false }),
      prompt: 'faça a mudança\n', streamPath: world.path('stream.jsonl'), logPath: world.path('call.log'), lockPath: world.path('lock'),
      cwd: world.home, seconds, isCancelled: () => false, worker: 'implementer', activeAt: commands.activeAt, idleSeconds,
    });
  } finally {
    await commands.close();
  }
}

test('issue 114, parte 1, critério 1, processo: uma chamada que fica em silêncio é encerrada com agent_idle', async (t) => {
  const world = new AgentWorld(t);
  const done = await call(world, 'await sleep(60000);', { idleSeconds: 1.5 });
  assert.equal(done.stop, 'agent_idle');
  assert.deepEqual(readOutcome(done, 'implementer'), { kind: 'failed', reason: 'agent_idle', detail: 'o agente ficou 15 minutos sem dar sinal' });
});

test('issue 114, parte 1, critério 1, processo: um pedaço sem fim de linha não é sinal de vida', async (t) => {
  const world = new AgentWorld(t);
  const done = await call(world, `for (;;) { process.stdout.write(' '); await sleep(200); }`, { idleSeconds: 1.5 });
  assert.equal(done.stop, 'agent_idle');
});

test('issue 114, parte 1, critério 1, processo: uma chamada que escreve de tempos em tempos, por mais que o prazo, continua', async (t) => {
  const world = new AgentWorld(t);
  const done = await call(world, `for (let i = 0; i < 5; i++) { await sleep(500); speak('ok'); } answer('done');`, { idleSeconds: 1.5 });
  assert.equal(done.stop, undefined);
  assert.equal(readOutcome(done, 'implementer').kind, 'verdict');
});

test('issue 114, parte 1, critério 1, processo: dois comandos pedidos juntos, cada um mais longo que o prazo, não são silêncio', async (t) => {
  const world = new AgentWorld(t);
  const done = await call(world, `await Promise.all([run('sleep 1.8'), run('sleep 1.8')]); answer('done');`, { idleSeconds: 1.5 });
  assert.equal(done.stop, undefined);
  assert.equal(readOutcome(done, 'implementer').kind, 'verdict');
});

test('issue 114, parte 1, critério 1, processo: `activeAt` marca o comando rodando e na fila, e o fim do último', async (t) => {
  const world = new AgentWorld(t);
  const [box, work] = [world.path('box'), world.path('work')];
  writeBoxFiles(box);
  fs.mkdirSync(work);
  fs.writeFileSync(path.join(work, '.git'), '');
  fs.writeFileSync(world.path('lock'), '');
  const commands = await serveCommands({
    socketPath: path.join(box, 'run.sock'), logPath: world.path('log'), lockPath: world.path('lock'),
    box: () => commandBox({ boxDir: box, work: { dir: work, locked: [] } }),
  });
  try {
    // Duas leituras com 50 ms no meio: iguais quando nada roda, e crescendo enquanto algo roda ou espera.
    const pair = async (): Promise<[number, number]> => {
      const before = commands.activeAt();
      await sleep(50);
      return [before, commands.activeAt()];
    };
    assert.equal(commands.activeAt(), -Infinity);
    const socket = net.connect(path.join(box, 'run.sock'));
    const lines = readline.createInterface({ input: socket })[Symbol.asyncIterator]();
    for (const id of [1, 2]) socket.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'run', arguments: { command: 'sleep 0.6' } } }) + '\n');
    await sleep(100);
    const [a, b] = await pair();
    assert.ok(b > a, 'com um comando rodando, o silêncio não começa');
    await lines.next();
    const [c, d] = await pair();
    assert.ok(d > c, 'com o segundo ainda na fila, também não');
    await lines.next();
    const [e, f] = await pair();
    assert.equal(f, e, 'depois do último, o relógio para');
    assert.ok(e > d, 'e para na hora em que o último terminou');
    socket.destroy();
  } finally {
    await commands.close();
  }
});

test('issue 114, parte 1, critério 3, processo: o tempo da execução vence a parada quando os dois caem juntos', async (t) => {
  const world = new AgentWorld(t);
  // Sem nenhuma linha escrita, o silêncio também conta do começo da chamada: os dois prazos vencem na mesma volta, e quem decide é a ordem.
  const done = await call(world, '// sem init\nawait sleep(60000);', { idleSeconds: 1, seconds: 1 });
  assert.equal(done.stop, 'time_limit');
  assert.equal(done.stream.init, undefined, 'uma linha escrita faria o silêncio começar depois');
});

test('issue 114, parte 1, critério 2, processo: 401 usos em duas chamadas seguidas param a execução; a retomada abre outra conversa, com a contagem zerada', async (t) => {
  const world = new AgentWorld(t, {
    script: {
      implementer: [
        `${EDIT} spend(0.2); for (let i = 0; i < 401; i++) used('Read'); await sleep(60000);`,
        `for (let i = 0; i < 401; i++) used('Read'); await sleep(60000);`,
        `if (resumed) process.exit(9); for (let i = 0; i < 400; i++) used('Read'); await sleep(500); answer('done', { summary: 'troquei a cor' });`,
      ],
    },
  });
  const id = await world.approved();
  await world.settled(id);
  const failures = world.events(id).filter((event) => event.type === 'failed' && event.step === 'implement') as Record<string, any>[];
  assert.deepEqual(failures.map((failed) => failed.reason), ['agent_endless', 'agent_endless']);
  assert.equal(failures[0]?.detail, 'o agente usou ferramentas 400 vezes sem terminar');
  assert.equal(failures[0]?.usage?.usd, 0.2);
  const status = world.cli('status', id);
  assert.match(status.out, /failed \(agent_endless\)/);
  assert.match(status.out, /^detalhe: o agente usou ferramentas 400 vezes sem terminar$/m);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  const calls = world.calls(id, 'implementer');
  assert.equal(calls.length, 3);
  const sessions = calls.map((call) => flag(call, '--session-id'));
  assert.equal(new Set(sessions).size, 3, 'cada chamada abre uma conversa nova');
  assert.ok(calls.every((call) => flag(call, '--resume') === undefined), 'nenhuma chamada retoma uma conversa');
  const visits = world.events(id).filter((event) => event.type === 'step_started' && event.step === 'implement').map((event) => (event as Record<string, any>).visit);
  assert.deepEqual(visits, [1, 2, 3]);
});

test('issue 114, parte 1, critério 2, processo: 400 usos não param o planejador', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['for (let i = 0; i < 400; i++) used(\'Read\'); await sleep(500); plan();'] } });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('issue 114, parte 1, critério 4, processo: o pedido mínimo com 401 usos termina em agent_unavailable', async (t) => {
  const world = new AgentWorld(t, { script: { probe: ['for (let i = 0; i < 401; i++) used(\'Read\'); await sleep(60000);'] } });
  // O pedido mínimo sai depois da aprovação do plano: antes dela, nenhum modelo é pedido.
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.state, 'failed');
  assert.equal(status.reason, 'agent_unavailable');
  const failed = world.events(id).find((event) => event.type === 'failed') as Record<string, any>;
  assert.match(failed.detail, /^o modelo \S+ não respondeu ao pedido mínimo: o agente usou ferramentas 400 vezes sem terminar$/);
});

test('issue 114, parte 1, critério 4, processo: `ovenbird ticket` termina com o motivo na tela e não grava o ticket', async (t) => {
  const world = new DraftWorld(t, { writer: ['for (let i = 0; i < 401; i++) used(\'Read\'); await sleep(60000);'] });
  const { code, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 1);
  assert.match(err, /^nenhum ticket foi gravado: o agente usou ferramentas 400 vezes sem terminar\na conversa está em \//);
  assert.equal(world.tickets().includes('25.md'), false);
});
