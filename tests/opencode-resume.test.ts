import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { emptyTurn, lastRefusal, opencodeArgs, outputUnread, readPiece, reminderLine, resumeTalk, spentTold, talkId, type Turn } from '../src/agent/opencode.ts';
import { type EventBody, Journal, type RunEvent } from '../src/run/journal.ts';
import { opencodePrompt, writeContinue } from '../src/agent/prompt.ts';
import { ROLES_DIR } from '../src/system/paths.ts';
import { readInstructions } from '../src/agent/roles.ts';
import type { RoleRuntime } from '../src/run/runtime.ts';
import { findOnPath } from '../src/system/sandbox.ts';
import { type RunDir, runDir } from '../src/run/store.ts';
import { AgentWorld, agent, RUNTIME } from './agents.ts';
import { assertState } from './proofs.ts';
import { approval, ticket } from './tickets.ts';
import { sha256 } from '../src/system/text.ts';
import { flow, kill, person, script, until, type World } from './world.ts';

// Os casos que só leem texto rodam em qualquer máquina. Os que abrem a caixa pulam, com o motivo escrito, quando o `bwrap`
// desta máquina não cria o namespace. Para rodar tudo: `npm run limitado -- node --test tests/opencode-resume.test.ts`.
// Estes testes usam o opencode de mentira de `tests/fake-opencode.mjs`, e não um opencode de terminal.
const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';

const MODEL = 'opencode/deepseek-v4.1-flash-free';
const OC = (model: string): RoleRuntime => ({ program: 'opencode', model });
const COLOR = 'export const formatColor = () => "#0af";\n';
const EDIT_COLOR = `edit('src/color.ts', ${JSON.stringify(COLOR)});`;
const EDIT_AND_DONE = `${EDIT_COLOR} await answer('done', { summary: 'troquei a cor' }); speak(0);`;
const GITATTR = '*.txt working-tree-encoding=UTF-16\n';
/** O texto do desfecho de uma resposta que não veio, e o do passo que terminou três vezes sem resposta: são três chamadas e dois lembretes, e não três lembretes. */
const SEM = 'o modelo terminou sem chamar ovenbird_answer';
const TRES = 'o modelo terminou 3 vezes sem uma resposta válida';
/** O começo do texto curto de hoje, o de `writeContinue` sem recusa. */
const GO_ON = 'O trabalho parou no meio e voltou agora';
const AVISO = 'em uma conversa que se perdeu';
const REFUSAL = `say({ type: 'tool_use', part: { tool: 'ovenbird_answer', state: { status: 'error', error: 'não vale' } } });`;

// As linhas de evento de cada caso puro, como `.ovenbird/comum.mjs` as grava.
const Fala = '{"type":"step_finish","sessionID":"ses_a1","part":{"cost":0}}';
const FalaB = '{"type":"step_finish","sessionID":"ses_b2","part":{"cost":0}}';
const Recusa = '{"type":"tool_use","sessionID":"ses_a1","part":{"tool":"ovenbird_answer","state":{"status":"error","error":"falta summary"}}}';
const Aceita = '{"type":"tool_use","sessionID":"ses_a1","part":{"tool":"ovenbird_answer","state":{"status":"completed","input":{"answer":{"verdict":"done","summary":"s"}}}}}';
const Ruim = '{"type":"tool_use","sessionID":"ses_a1","part":{"tool":"ovenbird_answer","state":{"status":"completed","input":{}}}}';
const Desvio = '{"type":"tool_use","sessionID":"ses_a1","part":{"tool":"bash","state":{"status":"completed","input":{}}}}';
const FalaInvalida = '{"type":"step_finish","sessionID":"ses_a-1","part":{"cost":0}}';
const Lembra = reminderLine(1);
const Lembra2 = reminderLine(2);

/** Os trechos de uma saída: começa com um `emptyTurn()`, como `runAgent` faz, e lê cada linha por `readPiece`. */
function saida(linhas: string[]): Turn[] {
  const turns = [emptyTurn()];
  for (const linha of linhas) readPiece(turns, linha);
  return turns;
}

/** Duas saídas na mesma conversa: a segunda começa com um trecho que leva o id da primeira. */
function conversa(a: string[], b: string[]): Turn[] {
  const turns = saida(a);
  turns.push(emptyTurn(talkId(turns)));
  for (const linha of b) readPiece(turns, linha);
  return turns;
}

// ——— Os casos que só leem texto ———

test('issue 171, parte I2, critério 1: cada trecho traz o id, se falou, e se trocou; o lembrete abre outro, do mais velho ao mais novo', () => {
  const v = (t: Turn): unknown[] => [t.session ?? null, t.spoke, t.switched];
  assert.equal(JSON.stringify([
    saida([Fala, Lembra, FalaB, Lembra2, Fala]).map(v),
    saida([Lembra, Fala]).map(v),
    saida([]).map(v),
  ]), '[[["ses_a1",true,false],["ses_a1",true,true],["ses_a1",true,false]],[[null,false,false],["ses_a1",true,false]],[[null,false,false]]]');
});

test('issue 171, parte I2, critério 1: a conversa continua com o id só se um trecho falou, o id serve e a pasta tem algo', () => {
  const c = (turns: Turn[], kept: boolean): unknown => resumeTalk({ turns, kept, unread: false });
  assert.equal(JSON.stringify([
    c(saida([Fala]), true),
    c(conversa([Fala], []), true),
    c(conversa([Fala], [FalaB]), true),
    c(saida([Fala]), false),
    c(saida([]), true),
    c([], true),
    c(saida([FalaInvalida]), true),
  ]), '[{"how":"go_on","id":"ses_a1"},{"how":"go_on","id":"ses_a1"},{"how":"go_on","id":"ses_a1"},{"how":"new"},{"how":"new"},{"how":"new"},{"how":"new"}]');
});

test('issue 171, parte I2, critério 2: o motivo é o do último trecho que falou, e sem recusa guardada não há motivo', () => {
  const g = TRES;
  assert.equal(JSON.stringify([
    lastRefusal(saida([Recusa, Fala]), g),
    lastRefusal(conversa([Recusa, Fala], []), g),
    lastRefusal(saida([Recusa, Fala, Lembra, Fala]), g),
    lastRefusal(saida([Recusa, Fala]), undefined) ?? null,
    lastRefusal([], 'guardada'),
    lastRefusal(saida([Desvio, Fala]), 'guardada'),
  ]), JSON.stringify([
    'falta summary',
    'falta summary',
    SEM,
    null,
    'guardada',
    'guardada',
  ]));
});

test('issue 171, parte I2, critério 3: uma resposta aceita no último trecho vale sem o programa; uma que não serve não vale', () => {
  const r = (linhas: string[], unread: boolean): string => resumeTalk({ turns: saida(linhas), kept: true, unread }).how;
  assert.equal(JSON.stringify([
    r([Aceita, Fala], true),
    r([Aceita, Fala], false),
    r([Fala, Lembra, Aceita], true),
    r([Aceita, Fala, Lembra, Fala], true),
    r([Desvio, Aceita, Fala], true),
    r([Ruim, Fala], true),
    resumeTalk({ turns: saida([Aceita, Fala]), kept: false, unread: true }).how,
  ]), '["answered","go_on","answered","go_on","go_on","go_on","answered"]');
});

test('issue 171, parte I2, critério 4: a chamada que continua leva --session com o id, e a de uma visita nova não leva', () => {
  assert.deepEqual(opencodeArgs({ model: 'opencode/m', session: 'ses_a1' }).slice(-2), ['--session', 'ses_a1']);
  assert.equal(opencodeArgs({ model: 'opencode/m' }).includes('--session'), false);
});

test('issue 171, parte I2, critério 3: o gasto da resposta só conta como dito se um evento depois do começo do passo o trouxe', () => {
  const gasto = { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 };
  const inicio = { seq: 2, type: 'step_started', usage: { usd: 0, seconds: 0, models: [MODEL], cycles: 0 } };
  const dito = (events: object[]): boolean => spentTold(events as unknown as RunEvent[], 2);
  assert.deepEqual([
    dito([inicio]),
    dito([inicio, { seq: 3, type: 'failed', reason: 'copy_broken' }, { seq: 4, type: 'resumed' }]),
    dito([inicio, { seq: 3, type: 'failed', reason: 'copy_broken', usage: gasto }]),
    dito([{ seq: 1, type: 'failed', usage: gasto }, inicio]),
  ], [false, false, true, false]);
});

test('issue 171, parte I2, critério 3: a saída conta como não lida até um evento dizer o gasto dela, fora copy_broken e proof_altered', () => {
  const gasto = { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 };
  const inicio = { seq: 2, type: 'step_started', usage: { usd: 0, seconds: 0, models: [MODEL], cycles: 0 } };
  const nao = (events: object[]): boolean => outputUnread(events as unknown as RunEvent[], 2);
  assert.deepEqual([
    nao([inicio]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'ticket_altered' }, { seq: 4, type: 'resumed' }]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'checks_broken' }]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'copy_broken', usage: gasto }]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'proof_altered', usage: gasto }]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'copy_broken', usage: gasto }, { seq: 4, type: 'resumed' }, { seq: 5, type: 'failed', reason: 'ticket_altered' }]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'invalid_verdict', usage: gasto }]),
    nao([inicio, { seq: 3, type: 'failed', reason: 'invalid_verdict', usage: gasto }, { seq: 4, type: 'resumed' }, { seq: 5, type: 'failed', reason: 'ticket_altered' }]),
    nao([{ seq: 1, type: 'failed', usage: gasto }, inicio]),
  ], [true, true, true, true, true, true, false, false, true]);
});

// ——— Os casos que abrem a caixa, com o opencode de mentira ———

type Ev = Record<string, any>;
type Seen = { args: string[]; prompt: string };
const eventsOf = (world: AgentWorld, id: string): Ev[] => world.events(id) as unknown as Ev[];
const startsOf = (world: AgentWorld, id: string): Ev[] =>
  eventsOf(world, id).filter((event) => event.type === 'step_started' && event.step === 'implement');
const implementEnd = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'step_finished' && event.step === 'implement');

/** As conversas que o opencode de mentira recebeu, na ordem em que chegaram. */
function seenBy(world: AgentWorld, id: string): Seen[] {
  const dir = world.runPath(id, 'opencode', 'seen');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Seen);
}

/** O arquivo de saída do passo `implement` mais novo, ou `''` se ainda não há nenhum. */
function newest(world: World, id: string, ext: string): string {
  const dir = world.runPath(id, 'logs');
  if (!fs.existsSync(dir)) return '';
  const names = fs.readdirSync(dir)
    .filter((name) => name.endsWith(`-implement.${ext}`))
    .sort((a, b) => Number(a.split('-')[0]) - Number(b.split('-')[0]));
  return names.length === 0 ? '' : path.join(dir, names.at(-1)!);
}

/** O que a saída mais nova já tem: `''` se o arquivo ainda não existe. */
const newestText = (world: World, id: string): string => {
  const file = newest(world, id, 'jsonl');
  return file === '' ? '' : fs.readFileSync(file, 'utf8');
};

/**
 * Espera a chamada de número `calls`, a primeira de uma abertura, terminar uma fala. Só o texto não basta: depois de um
 * `resume`, a saída mais nova ainda é a da visita anterior, que já tem uma fala.
 */
async function spoken(world: AgentWorld, id: string, calls: number): Promise<void> {
  await until(() => seenBy(world, id).length === calls && newestText(world, id).includes('step_finish'));
}

function fakeOpencode(world: AgentWorld, lines: string[], models: string[] = [MODEL]): void {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-opencode.mjs'), 'utf8');
  const file = world.path('bin/opencode');
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, source.replace('const SCRIPT = [];', () => `const SCRIPT = ${JSON.stringify(lines)};`).replace('const MODELS = [];', () => `const MODELS = ${JSON.stringify(models)};`), { mode: 0o755 });
}

/**
 * Um mundo em que só o implementador escreve, com o opencode no lugar dele. `fresh` o deixa sem a compilação guardada,
 * como um teste de prazo precisa.
 */
function soloWorld(t: TestContext, lines: string[], { minutes = RUNTIME.limits.minutes, usd = RUNTIME.limits.usd, fresh = false }: { minutes?: number; usd?: number; fresh?: boolean } = {}): AgentWorld {
  const world = new AgentWorld(t, {
    runtime: { ...RUNTIME, roles: { implementer: OC(MODEL) }, limits: { usd, minutes } },
    steps: {
      approve: approval({ approved: 'implement' }),
      implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
      prove: script('prove', { passed: 'delivered', failed: 'ask' }),
      ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
    },
  });
  if (fresh) world.uncached();
  fakeOpencode(world, lines);
  return world;
}

/** O texto que a segunda chamada devia levar, sem recusa guardada: o de `writeContinue`, no pedido do opencode. */
const goOnPrompt = (world: AgentWorld, id: string, refused?: string): string =>
  opencodePrompt(writeContinue(readInstructions(world.runPath(id, 'roles'), 'implementer'), refused));

/** Uma linha de `step_started` com o tempo, para a data da saída no critério 3. */
const lastStart = (world: AgentWorld, id: string): Ev => startsOf(world, id).at(-1)!;

// Critério 1: a conversa continua depois de cada queda, com o id e a mesma chave.

test('issue 171, parte I2, critério 1: depois de free_limit com fala, a retomada continua a conversa com --session (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.free-limit', message: 'cota' });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'free_limit', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [, second] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.equal(startsOf(world, id)[0]?.session, startsOf(world, id)[1]?.session);
});

test('issue 171, parte I2, critério 1: depois de um limite de US$ com fala, a retomada continua a conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.25);', EDIT_AND_DONE], { usd: 0.2 });
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'cost_limit', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 1: depois de um erro de autenticação com fala, a retomada continua a conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 1: depois do kill -9 do condutor com uma fala, a retomada continua a conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1); await sleep(60000);', EDIT_AND_DONE]);
  const id = await world.approved();
  await spoken(world, id, 1);
  kill(world.conductor());
  assert.equal((await world.settled(id)).reason, 'interrupted');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 1: depois de um desvio com fala, a retomada continua a conversa, no id de antes (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); used('bash');`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 1: uma troca de conversa no lembrete volta à conversa de antes, e não à trocada (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1);`, `say({ type: 'step_finish', sessionID: 'ses_b2', part: { cost: 0 } });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const third = seenBy(world, id)[2];
  assert.deepEqual(third?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.ok(third?.prompt.includes(GO_ON));
});

test('issue 171, parte I2, critério 1: a primeira chamada retomada sem fala leva o lembrete na mesma conversa, com o texto curto (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.free-limit', message: 'cota' });`, `say({ type: 'step_start', part: {} });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'free_limit', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [, retried, reminded] = seenBy(world, id);
  assert.deepEqual(retried?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.deepEqual(reminded?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.ok(reminded?.prompt.includes(SEM));
  assert.equal(reminded?.prompt.includes('# Ticket aprovado'), false);
});

test('issue 171, parte I2, critério 1: a retomada que morre sem evento deixa a seguinte na conversa do trecho anterior, com as três chaves iguais (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.free-limit', message: 'cota' });`, 'process.exit(1);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'free_limit', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const starts = startsOf(world, id);
  assert.equal(starts.length, 3);
  assert.equal(new Set(starts.map((event) => event.session)).size, 1);
  assert.deepEqual(seenBy(world, id)[2]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 1: sem fala nenhuma, a retomada abre outra conversa, com o texto inteiro, o aviso e chave nova (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['process.exit(1);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [, second] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL }));
  assert.ok(second?.prompt.includes('# Ticket aprovado'));
  assert.ok(second?.prompt.includes(AVISO));
  const starts = startsOf(world, id);
  assert.notEqual(starts[0]?.session, starts[1]?.session);
});

test('issue 171, parte I2, critério 1: um id que não é do opencode não serve: a retomada abre outra conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`say({ type: 'step_finish', sessionID: 'ses_a-1', part: { cost: 0 } }); say({ type: 'error', sessionID: 'ses_a-1', error: { type: 'provider.auth', message: 'sem chave' } });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [, second] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL }));
  assert.ok(second?.prompt.includes(AVISO));
});

test('issue 171, parte I2, critério 1: uma pasta opencode/ apagada abre outra conversa, com o texto inteiro (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  fs.rmSync(world.runPath(id, 'opencode'), { recursive: true, force: true });
  fakeOpencode(world, [EDIT_AND_DONE]);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [first] = seenBy(world, id);
  assert.deepEqual(first?.args, opencodeArgs({ model: MODEL }));
  assert.ok(first?.prompt.includes(AVISO));
});

test('issue 171, parte I2, critério 1: uma pasta opencode/ vazia abre outra conversa, com o texto inteiro (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  const dir = world.runPath(id, 'opencode');
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  fakeOpencode(world, [EDIT_AND_DONE]);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [first] = seenBy(world, id);
  assert.deepEqual(first?.args, opencodeArgs({ model: MODEL }));
  assert.ok(first?.prompt.includes(AVISO));
});

test('issue 171, parte I2, critério 1: uma visita nova, que não é retomada, abre sempre outra conversa, sem o aviso (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); await answer('blocked', { failure: 'falta uma coisa', stop: { tried: ['olhei'] } });`, EDIT_AND_DONE]);
  const id = await world.approved();
  const waiting = await world.settled(id);
  assert.deepEqual([waiting.state, waiting.step], ['waiting', 'ask']);
  assert.equal(world.cli('answer', id, 'continue').code, 0);
  assertState(await world.settled(id), 'delivered');
  const [, second] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL }));
  assert.equal(second?.prompt.includes(AVISO), false);
  const starts = startsOf(world, id);
  assert.notEqual(starts[0]?.session, starts[1]?.session);
});

test('issue 171, parte I2, critério 1: uma troca de conversa na própria retomada também volta à conversa de antes (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, `say({ type: 'step_finish', sessionID: 'ses_b2', part: { cost: 0 } });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[2]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 1: os trechos de uma conversa perdida não contam na seguinte: se ela também não fala, a retomada abre outra (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  fs.rmSync(world.runPath(id, 'opencode'), { recursive: true, force: true });
  fakeOpencode(world, ['process.exit(1);', EDIT_AND_DONE]);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [, second] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL }));
  assert.ok(second?.prompt.includes(AVISO));
});

test('issue 171, parte I2, critério 1: uma saída que falta conta como vazia, e a retomada abre outra conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  fs.rmSync(newest(world, id, 'jsonl'));
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL }));
});

// Critério 2: o texto curto leva a recusa do último trecho que falou, e sem recusa, o de sempre.

test('issue 171, parte I2, critério 2: sem recusa guardada, o pedido é o texto curto de hoje, também com um erro de ferramenta no trecho (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${REFUSAL} speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(seenBy(world, id)[1]?.prompt, goOnPrompt(world, id));
});

test('issue 171, parte I2, critério 2: com três falhas, a última com a recusa "não vale", a retomada leva essa recusa no texto curto (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', 'speak(0.1);', `${REFUSAL} speak(0.1);`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'invalid_verdict', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(seenBy(world, id)[3]?.prompt, goOnPrompt(world, id, 'não vale'));
});

test('issue 171, parte I2, critério 2: depois de um resume que fala e cai com o condutor, o pedido seguinte não leva a recusa de antes (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', 'speak(0.1);', 'speak(0.1);', 'speak(0.1); await sleep(60000);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'invalid_verdict', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  await spoken(world, id, 4);
  kill(world.conductor());
  await world.settled(id);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(seenBy(world, id)[4]?.prompt, goOnPrompt(world, id));
});

test('issue 171, parte I2, critério 2: com três falhas e a pasta apagada, o texto inteiro leva o motivo da última, e não o resumo das três (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', 'speak(0.1);', 'speak(0.1);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'invalid_verdict', 'implement');
  fs.rmSync(world.runPath(id, 'opencode'), { recursive: true, force: true });
  fakeOpencode(world, [EDIT_AND_DONE]);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const [first] = seenBy(world, id);
  assert.deepEqual(first?.args, opencodeArgs({ model: MODEL }));
  assert.ok(first?.prompt.includes('# Ticket aprovado'));
  assert.ok(first?.prompt.includes(SEM));
  assert.equal(first?.prompt.includes(TRES), false);
});

// Critério 3: a resposta que ficou no disco vale sem outra chamada, com o gasto e o tempo dela.

test('issue 171, parte I2, critério 3: a resposta que ficou na saída vale na retomada, com o gasto das chamadas e o tempo até a última escrita (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `ignore(); ${EDIT_COLOR} await run('true'); speak(0.2); await answer('done', { summary: 'x' }); await sleep(60000);`]);
  const id = await world.approved();
  await until(() => newestText(world, id).includes('ovenbird_answer'));
  kill(world.conductor());
  await world.settled(id);
  // A última escrita da saída sai 7 s depois de a visita começar: é o tempo que a resposta leva.
  const when = new Date(lastStart(world, id).at);
  when.setSeconds(when.getSeconds() + 7);
  fs.utimesSync(newest(world, id, 'jsonl'), when, when);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(seenBy(world, id).length, 2);
  const end = implementEnd(world, id) as Ev;
  assert.deepEqual([end.usage.usd, end.usage.cycles, end.usage.models, end.usage.seconds], [0.3, 1, [MODEL], 7]);
  assert.equal((await world.settled(id)).usage_incomplete, false);
});

test('issue 171, parte I2, critério 3: a resposta achada no disco leva só o gasto da saída dela, e não o das aberturas anteriores (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); fail({ type: 'provider.auth', message: 'sem chave' });`, `ignore(); ${EDIT_COLOR} speak(0.2); await answer('done', { summary: 'x' }); await sleep(60000);`]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  await until(() => newestText(world, id).includes('ovenbird_answer'));
  kill(world.conductor());
  await world.settled(id);
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assertState(end, 'delivered');
  assert.deepEqual([implementEnd(world, id)?.usage.usd, end.usage.usd, seenBy(world, id).length], [0.2, 0.3, 2]);
});

test('issue 171, parte I2, critério 3: a mesma resposta, com a pasta opencode/ apagada, entrega sem chamar o programa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `ignore(); ${EDIT_COLOR} await run('true'); speak(0.2); await answer('done', { summary: 'x' }); await sleep(60000);`]);
  const id = await world.approved();
  await until(() => newestText(world, id).includes('ovenbird_answer'));
  kill(world.conductor());
  await world.settled(id);
  fs.rmSync(world.runPath(id, 'opencode'), { recursive: true, force: true });
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(fs.existsSync(world.runPath(id, 'opencode')), false);
});

test('issue 171, parte I2, critério 3: uma resposta já lida, com copy_broken, vale de novo na retomada com gasto zero e sem "ao menos" (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.5); fs.writeFileSync('.gitattributes', ${JSON.stringify(GITATTR)}); fs.writeFileSync('a.txt', 'abc'); used('edit'); await answer('done', { summary: 'x' });`]);
  const id = await world.approved();
  const broken = await world.settled(id);
  assert.deepEqual([broken.state, broken.reason, broken.usage.usd, broken.usage_incomplete], ['failed', 'copy_broken', 0.5, false]);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).reason, 'copy_broken');
  fs.rmSync(world.runPath(id, 'worktree-1/.gitattributes'));
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.equal(end.state, 'delivered');
  assert.deepEqual(implementEnd(world, id)?.usage, { usd: 0, seconds: 0, models: [MODEL], cycles: 0 });
  assert.deepEqual([end.usage.usd, end.usage_incomplete], [0.5, false]);
  assert.equal(seenBy(world, id).length, 1);
});

test('issue 171, parte I2, critério 3: o mesmo com o motivo trocado à mão para proof_altered, a resposta já lida vale de novo com gasto zero (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.5); fs.writeFileSync('.gitattributes', ${JSON.stringify(GITATTR)}); fs.writeFileSync('a.txt', 'abc'); used('edit'); await answer('done', { summary: 'x' });`]);
  const id = await world.approved();
  assert.equal((await world.settled(id)).reason, 'copy_broken');
  // O motivo vira `proof_altered` à mão: a resposta não se perde, e a execução fica parada com o motivo novo.
  const journal = world.runPath(id, 'events.jsonl');
  fs.writeFileSync(journal, fs.readFileSync(journal, 'utf8').replace('"reason":"copy_broken"', '"reason":"proof_altered"'));
  assert.equal(world.status(id).reason, 'proof_altered');
  fs.rmSync(world.runPath(id, 'worktree-1/.gitattributes'));
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.equal(end.state, 'delivered');
  assert.deepEqual(implementEnd(world, id)?.usage, { usd: 0, seconds: 0, models: [MODEL], cycles: 0 });
  assert.equal(seenBy(world, id).length, 1);
});

test('issue 171, parte I2, critério 3: uma fala, um desvio, uma resposta e o condutor morto: a resposta não vale, e a segunda chamada leva --session (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`ignore(); speak(0.1); used('bash'); await answer('done', { summary: 'x' }); await sleep(60000);`, EDIT_AND_DONE]);
  const id = await world.approved();
  await until(() => newestText(world, id).includes('ovenbird_answer'));
  kill(world.conductor());
  await world.settled(id);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I2, critério 3: uma resposta completed de input vazio não vale, e a retomada segue a conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`ignore(); speak(0.5); used('ovenbird_answer', 'completed', {}); await sleep(60000);`, EDIT_AND_DONE]);
  const id = await world.approved();
  await until(() => newestText(world, id).includes('ovenbird_answer'));
  kill(world.conductor());
  await world.settled(id);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

// Critério 3 com a execução montada à mão: o condutor roda de verdade, mas o opencode nunca é chamado, e por isso não abre a caixa.

const CONDUCTOR = path.join(import.meta.dirname, '..', 'src', 'conductor.ts');
const SRC = path.join(import.meta.dirname, '..', 'src');
const SESSION = '7a1c2e3f-4b5d-4e6f-8a9b-0c1d2e3f4a5b';
const FALA = (cost: number): string => `{"type":"step_finish","sessionID":"ses_a1","part":{"cost":${cost}}}`;
const EDITA = '{"type":"tool_use","sessionID":"ses_a1","part":{"tool":"edit","state":{"status":"completed","input":{"filePath":"src/color.ts"}}}}';
const RODA = '{"type":"tool_use","sessionID":"ses_a1","part":{"tool":"ovenbird_run","state":{"status":"completed","input":{}}}}';
/** Uma visita que já respondeu: uma fala, um lembrete, a edição e o comando, outra fala, e a resposta aceita. */
const RESPOSTA = [FALA(0.1), Lembra, EDITA, RODA, FALA(0.2), Aceita];
/** O passo `implement` acaba em `ask`, que espera uma pessoa: o condutor para ali, e o teste não precisa de mais nada. */
const HAND_FLOW = flow('implement', {
  implement: agent('implementer', { done: 'ask', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
  ask: person({ continue: 'implement', cancel: 'cancelled' }),
});
/** O mesmo fluxo, com a aprovação do ticket antes de `implement`: o ticket gravado tem resumo, como um ticket aprovado tem. */
const TICKET_FLOW = flow('approve', {
  approve: approval({ approved: 'implement' }),
  implement: agent('implementer', { done: 'ask', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
  ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
});
/** Cria a cópia da versão 1 em outro processo, com o ambiente do mundo, e imprime a árvore dela. */
const COPIA = String.raw`import { pathToFileURL } from 'node:url';
import path from 'node:path';
const [src, dir, base] = process.argv.slice(2);
const load = (name) => import(pathToFileURL(path.join(src, name)).href);
const { createCopy, snapshot } = await load('repository/worktree.ts');
const { runDir, readProject } = await load('run/store.ts');
const run = runDir(dir);
console.log(snapshot(createCopy(run, 1, base, readProject(run))));
`;

type Hand = { world: AgentWorld; id: string; run: RunDir; append: (body: EventBody) => RunEvent; conduct: () => void };

/**
 * Uma execução de `implement` montada à mão: `run_created`, a cópia e um `step_started` com a saída `linhas`. Nada é
 * escrito além disso: quem chama grava o `resumed` e conduz. Com `ticketed`, o ticket é o de `ticket()`, com o resumo dele
 * no `run_created`, e a aprovação já foi dada, para que uma cópia do ticket alterada seja um `ticket_altered` de verdade.
 */
function handRun(t: TestContext, linhas: string[], { ticketed = false }: { ticketed?: boolean } = {}): Hand {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  const id = 'abcdef';
  const run = runDir(world.runPath(id));
  const texto = ticketed ? ticket() : '# Um ticket\n';
  fs.mkdirSync(run.logs, { recursive: true });
  fs.mkdirSync(run.flowDir);
  fs.writeFileSync(path.join(run.flowDir, 'flow.json'), JSON.stringify(ticketed ? TICKET_FLOW : HAND_FLOW));
  fs.writeFileSync(run.project, JSON.stringify({ version: 1, name: 'demo', repository: world.path('repo'), flow: 'flow.json', runtime: 'claude.json' }));
  fs.writeFileSync(run.ticket, texto);
  fs.writeFileSync(run.runtime, JSON.stringify({ version: 1, roles: { implementer: OC(MODEL) }, limits: RUNTIME.limits, login: world.path('.claude') }));
  fs.cpSync(ROLES_DIR, run.roles, { recursive: true });
  const append = (body: EventBody): RunEvent => new Journal(run.events).append(body);
  const base = world.git('rev-parse', 'HEAD').trim();
  if (ticketed) {
    append({ type: 'run_created', project: 'demo', flow: 'teste', base, ticket: { version: 1, sha256: sha256(texto), found: {}, source: world.path('ticket.md') } });
    append({ type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] });
    append({ type: 'answered', step: 'approve', verdict: 'approved', text: '' });
  } else {
    append({ type: 'run_created', project: 'demo', flow: 'teste', base });
  }
  fs.writeFileSync(world.path('copia.mjs'), COPIA);
  const made = spawnSync(process.execPath, [world.path('copia.mjs'), SRC, run.dir, base], { env: world.env, encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const started = append({ type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: SESSION, tree: made.stdout.trim() });
  const file = run.stream(started.seq, 'implement');
  fs.writeFileSync(file, linhas.map((linha) => `${linha}\n`).join(''));
  // A última escrita da saída sai 7 s depois de a visita começar: é o tempo que a resposta leva.
  const when = new Date(started.at);
  when.setSeconds(when.getSeconds() + 7);
  fs.utimesSync(file, when, when);
  // O que o agente escreveu na cópia: a mudança que a resposta entrega.
  fs.writeFileSync(path.join(run.copy(1), 'src/color.ts'), COLOR);
  const conduct = (): void => {
    const lock = fs.openSync(run.lock, 'a');
    try {
      const result = spawnSync(process.execPath, [CONDUCTOR, run.dir], { env: world.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe', lock], timeout: 60_000 });
      assert.equal(result.status, 0, result.stderr);
    } finally {
      fs.closeSync(lock);
    }
  };
  return { world, id, run, append, conduct };
}

test('issue 171, parte I2, critério 3: condutor morto depois da resposta, a resposta do disco vale com o gasto e o tempo até a última escrita (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA);
  append({ type: 'resumed', step: 'implement', reason: 'interrupted' });
  conduct();
  const end = implementEnd(world, id) as Ev;
  assert.equal(end.verdict, 'done');
  assert.deepEqual(end.usage, { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 });
  assert.equal(fs.existsSync(run.opencode), false);
});

test('issue 171, parte I2, critério 3: a cópia que sumiu antes de ler a resposta não leva o gasto; quando volta, a resposta vale com o gasto dela (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA);
  const copy = run.copy(1);
  const moved = world.path('fora');
  fs.renameSync(copy, moved);
  append({ type: 'resumed', step: 'implement', reason: 'interrupted' });
  conduct();
  const last = eventsOf(world, id).at(-1)!;
  assert.deepEqual([last.type, last.reason, 'usage' in last], ['failed', 'copy_broken', false]);
  fs.renameSync(moved, copy);
  append({ type: 'resumed', step: 'implement', reason: 'copy_broken' });
  conduct();
  assert.deepEqual(implementEnd(world, id)?.usage, { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 });
  assert.equal(world.status(id).usage.usd, 0.3);
  assert.equal(fs.existsSync(run.opencode), false);
});

test('issue 171, parte I2, critério 3: a cópia do ticket alterada no primeiro resume não perde a resposta; restaurada, ela vale com o gasto somado uma vez (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA, { ticketed: true });
  const texto = fs.readFileSync(run.ticket, 'utf8');
  append({ type: 'resumed', step: 'implement', reason: 'interrupted' });
  fs.appendFileSync(run.ticket, 'mexido\n');
  conduct();
  const parou = eventsOf(world, id).at(-1)!;
  assert.deepEqual([parou.type, parou.reason, 'usage' in parou], ['failed', 'ticket_altered', false]);
  fs.writeFileSync(run.ticket, texto);
  append({ type: 'resumed', step: 'implement', reason: 'ticket_altered' });
  conduct();
  const end = implementEnd(world, id) as Ev | undefined;
  assert.ok(end, `sem step_finished de implement; o último evento é ${JSON.stringify(eventsOf(world, id).at(-1))}`);
  assert.equal(end.verdict, 'done');
  assert.deepEqual(end.usage, { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 });
  assert.equal(startsOf(world, id).length, 1);
  assert.equal(world.status(id).usage.usd, 0.3);
  assert.equal(fs.existsSync(run.opencode), false);
});

test('issue 171, parte I2, critério 3: uma resposta já lida, com copy_broken, vale de novo com gasto zero e o total segue com o gasto de antes (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA);
  append({ type: 'failed', step: 'implement', reason: 'copy_broken', detail: 'a cópia sumiu', usage: { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 } });
  append({ type: 'resumed', step: 'implement', reason: 'copy_broken' });
  conduct();
  assert.deepEqual(implementEnd(world, id)?.usage, { usd: 0, seconds: 0, models: [MODEL], cycles: 0 });
  assert.equal(world.status(id).usage.usd, 0.3);
  assert.equal(world.status(id).usage_incomplete, false);
  assert.equal(fs.existsSync(run.opencode), false);
});

test('issue 171, parte I2, critério 3: um checks_broken gravado sem ler a saída não perde a resposta, e o gasto dela vale uma vez (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA);
  append({ type: 'failed', step: 'implement', reason: 'checks_broken', detail: 'as checagens quebraram' });
  append({ type: 'resumed', step: 'implement', reason: 'checks_broken' });
  conduct();
  const end = implementEnd(world, id) as Ev | undefined;
  assert.ok(end, `sem step_finished de implement; o último evento é ${JSON.stringify(eventsOf(world, id).at(-1))}`);
  assert.equal(end.verdict, 'done');
  assert.deepEqual(end.usage, { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 });
  assert.equal(world.status(id).usage.usd, 0.3);
  assert.equal(fs.existsSync(run.opencode), false);
});

test('issue 171, parte I2, critério 3: uma resposta já lida, com copy_broken, e depois a cópia do ticket alterada, vale com gasto zero e sem gastar de novo (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA, { ticketed: true });
  const texto = fs.readFileSync(run.ticket, 'utf8');
  append({ type: 'failed', step: 'implement', reason: 'copy_broken', detail: 'a cópia sumiu', usage: { usd: 0.3, seconds: 7, models: [MODEL], cycles: 1 } });
  append({ type: 'resumed', step: 'implement', reason: 'copy_broken' });
  fs.appendFileSync(run.ticket, 'mexido\n');
  conduct();
  assert.equal(eventsOf(world, id).at(-1)?.reason, 'ticket_altered');
  fs.writeFileSync(run.ticket, texto);
  append({ type: 'resumed', step: 'implement', reason: 'ticket_altered' });
  conduct();
  const end = implementEnd(world, id) as Ev | undefined;
  assert.ok(end, `sem step_finished de implement; o último evento é ${JSON.stringify(eventsOf(world, id).at(-1))}`);
  assert.deepEqual(end.usage, { usd: 0, seconds: 0, models: [MODEL], cycles: 0 });
  assert.equal(world.status(id).usage.usd, 0.3);
  assert.equal(world.status(id).usage_incomplete, false);
  assert.equal(fs.existsSync(run.opencode), false);
});

test('issue 171, parte I2, critério 3: uma resposta que já virou falha com o gasto dito não volta a valer, e o limite para a execução (sem abrir a caixa)', (t) => {
  const { world, id, run, append, conduct } = handRun(t, RESPOSTA);
  append({ type: 'failed', step: 'implement', reason: 'invalid_verdict', detail: 'falta summary', usage: { usd: 5, seconds: 7, models: [MODEL], cycles: 1 } });
  append({ type: 'resumed', step: 'implement', reason: 'invalid_verdict' });
  conduct();
  const last = eventsOf(world, id).at(-1)!;
  assert.deepEqual([last.type, last.reason], ['paused', 'cost_limit']);
  assert.equal(implementEnd(world, id), undefined);
  assert.equal(fs.existsSync(run.opencode), false);
});

// Critério 4: cancel no meio da chamada que continua a conversa para em até 5 s, com changes.patch e sem processo da caixa.

test('issue 171, parte I2, critério 4: cancel no meio da chamada que continua a conversa para em até 5 s, com changes.patch e a caixa vazia (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1); fail({ type: \'provider.auth\', message: \'sem chave\' });', `${EDIT_COLOR} speak(0.1); await sleep(60000);`], { fresh: true });
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  await spoken(world, id, 2);
  const ms = await world.elapsed(() => assert.equal(world.cli('cancel', id).code, 0));
  assert.ok(ms <= 5000, `o cancelamento levou ${ms} ms`);
  const end = await world.settled(id);
  assert.equal(end.state, 'cancelled');
  assert.equal(end.changes.state, 'saved');
  assert.ok(fs.readFileSync(end.changes.path, 'utf8').includes('#0af'));
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.deepEqual(world.boxed(), []);
});

test('issue 171, parte I2, critério 4: o mesmo cancel, com o opencode que ignora o SIGINT, para em até 5 s e sem processo da caixa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1); fail({ type: \'provider.auth\', message: \'sem chave\' });', `ignore(); ${EDIT_COLOR} speak(0.1); await sleep(60000);`], { fresh: true });
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  await spoken(world, id, 2);
  const ms = await world.elapsed(() => assert.equal(world.cli('cancel', id).code, 0));
  assert.ok(ms <= 5000, `o cancelamento levou ${ms} ms`);
  const end = await world.settled(id);
  assert.equal(end.state, 'cancelled');
  assert.equal(end.changes.state, 'saved');
  assert.ok(fs.readFileSync(end.changes.path, 'utf8').includes('#0af'));
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.deepEqual(world.boxed(), []);
});
