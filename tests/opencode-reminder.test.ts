import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { exitProblem, follow } from '../src/agent/claude.ts';
import { afterTurn, callEnd, callUsage, emptyTurn, leftAfter, type OpencodeOutcome, opencodeArgs, readTurnLine, sumUsage, turnOutcome, type Turn } from '../src/agent/opencode.ts';
import type { RoleRuntime } from '../src/run/runtime.ts';
import { findOnPath } from '../src/system/sandbox.ts';
import { AgentWorld, agent, RUNTIME } from './agents.ts';
import { assertState } from './proofs.ts';
import { approval } from './tickets.ts';
import { person, script, until, type World } from './world.ts';

// Os casos que só leem texto rodam em qualquer máquina. Os que abrem a caixa pulam, com o motivo escrito, quando o `bwrap`
// desta máquina não cria o namespace. Para rodar tudo: `npm run limitado -- node --test tests/opencode-reminder.test.ts`
// numa máquina com bwrap. Estes testes usam o opencode de mentira de `tests/fake-opencode.mjs`, e não um opencode de terminal.
const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';

const MODEL = 'opencode/deepseek-v4.1-flash-free';
const OC = (model: string): RoleRuntime => ({ program: 'opencode', model });
const OPENCODE_TAIL = 'Para rodar comandos, use a ferramenta `ovenbird_run`. Para responder, chame a ferramenta `ovenbird_answer` uma vez, no fim: texto solto não conta como resposta.';
const COLOR = 'export const formatColor = () => "#0af";\n';
const EDIT_COLOR = `edit('src/color.ts', ${JSON.stringify(COLOR)});`;
const EDIT_AND_DONE = `${EDIT_COLOR} await answer('done', { summary: 'troquei a cor' }); speak(0);`;
/** O texto do desfecho de uma resposta que não veio: o mesmo que `invalid_verdict` leva sem ferramenta recusada. */
const SEM = 'o modelo terminou sem chamar ovenbird_answer';
const TRES = 'o modelo terminou 3 vezes sem uma resposta válida';
const TROCA = 'o opencode trocou de conversa no meio do trabalho';

/** A linha de evento de cada item: `Fala` é o fim de um passo, `Usa` é uma ferramenta usada, como o opencode as conta. */
const Fala = (id: string, cost: number | string = 0): string => JSON.stringify({ type: 'step_finish', sessionID: id, part: { cost } });
const Usa = (tool: string, status = 'completed'): string => JSON.stringify({ type: 'tool_use', sessionID: 'ses_a1', part: { tool, state: { status, input: {} } } });

/** O resumo de uma saída: cada linha lida, como `runOpencode` faz. */
function trecho(lines: string[], session?: string): Turn {
  const turn = emptyTurn(session);
  for (const line of lines) readTurnLine(turn, line);
  return turn;
}

/** O desfecho de um trecho, com as opções de `runOpencode` que não mudam a conta. */
const outcomeOf = (turn: Turn): OpencodeOutcome => turnOutcome({ turn, listed: true, model: MODEL, run: 'r', problem: 'p' });

/** O texto de um desfecho recusado: o detalhe, ou a falha inteira se não for uma. */
const detailOf = (outcome: OpencodeOutcome): string => (outcome.kind === 'failed' ? outcome.detail : outcome.kind);

// ——— Os casos que só leem texto ———

test('issue 171, parte I1, critério 1: o lembrete sai duas vezes, e na terceira falha o passo grava invalid_verdict com o texto final', () => {
  const sem = { kind: 'failed', reason: 'invalid_verdict', detail: SEM } as const;
  assert.deepEqual([afterTurn(sem, 0), afterTurn(sem, 1), afterTurn(sem, 2)], [
    { remind: SEM },
    { remind: SEM },
    { end: { kind: 'failed', reason: 'invalid_verdict', detail: TRES } },
  ]);
});

test('issue 171, parte I1, critério 1: o lembrete leva o motivo da recusa, que pode ser o de uma resposta que não serve', () => {
  const recusa = trecho([JSON.stringify({ type: 'tool_use', sessionID: 'ses_a1', part: { tool: 'ovenbird_answer', state: { status: 'error', error: 'não vale' } } }), Fala('ses_a1')]);
  assert.deepEqual(afterTurn(outcomeOf(recusa), 0), { remind: 'não vale' });
});

test('issue 171, parte I1, critério 1: qualquer outro desfecho encerra o passo como hoje, sem lembrete', () => {
  const others: OpencodeOutcome[] = [
    { kind: 'cancelled' },
    { kind: 'verdict', verdict: 'done', summary: 's' },
    { kind: 'paused', reason: 'free_limit', detail: 'd' },
    { kind: 'paused', reason: 'time_limit', detail: 'd' },
    { kind: 'failed', reason: 'agent_broken', detail: 'd' },
    { kind: 'failed', reason: 'agent_unavailable', detail: 'd' },
  ];
  assert.deepEqual(others.map((outcome) => JSON.stringify(afterTurn(outcome, 0)) === JSON.stringify({ end: outcome })), others.map(() => true));
});

test('issue 171, parte I1, critério 2: um evento com outro sessionID é agent_broken, e um id vazio ou igual não conta', () => {
  assert.deepEqual([
    detailOf(outcomeOf(trecho([Fala('ses_b2')], 'ses_a1'))),
    detailOf(outcomeOf(trecho([Fala(''), Fala('ses_a1')], 'ses_a1'))),
    detailOf(outcomeOf(trecho([Fala('ses_b2')]))),
  ], [TROCA, SEM, SEM]);
});

test('issue 171, parte I1, critério 2: a troca de conversa encerra a chamada, como um desvio', () => {
  const turn = trecho([Fala('ses_b2')], 'ses_a1');
  assert.equal(callEnd({ turn, listed: true, cancelled: false, seconds: 1, limit: 10, stuck: false }), 'broken');
});

test('issue 171, parte I1, critério 3: a soma das chamadas soma o custo, o tempo, os ciclos, e cada modelo uma vez; sem chamadas, tudo zero', () => {
  const soma = sumUsage([
    { usd: 0.1, seconds: 1.1, models: ['opencode/m'], cycles: 1 },
    { usd: 0.2, seconds: 2.2, models: [], cycles: 2 },
    { usd: 0, seconds: 0.3, models: ['opencode/m'], cycles: 0 },
  ]);
  assert.deepEqual([soma.usd, soma.seconds, soma.models, soma.cycles], [0.3, 3.6, ['opencode/m'], 3]);
  assert.deepEqual(sumUsage([]), { usd: 0, seconds: 0, models: [], cycles: 0 });
});

test('issue 171, parte I1, critério 3: uma edição num trecho e o comando no seguinte não somam um ciclo, e no mesmo trecho somam', () => {
  const edita = callUsage({ turn: trecho([Usa('edit')]), seconds: 1 }, 'm');
  const roda = callUsage({ turn: trecho([Usa('ovenbird_run')]), seconds: 1 }, 'm');
  assert.equal(sumUsage([edita, roda]).cycles, 0);
  assert.equal(callUsage({ turn: trecho([Usa('edit'), Usa('ovenbird_run')]), seconds: 1 }, 'm').cycles, 1);
});

test('issue 171, parte I1, critério 3: o resumo de uma chamada com ponto de partida lê só o que vem depois dele', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-i1-'));
  try {
    const file = path.join(dir, 'saida');
    fs.writeFileSync(file, 'uma\n');
    const from = fs.statSync(file).size;
    fs.appendFileSync(file, 'duas\ntres\n');
    const reader = follow(file, [] as string[], (lines, line) => { lines.push(line); }, from);
    try {
      assert.deepEqual(reader.end(), ['duas', 'tres']);
    } finally {
      reader.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('issue 171, parte I1, critério 3: o fim de uma chamada é a última linha que ela escreveu, ou como saiu; um acento antes do começo não atrapalha', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-i1-'));
  try {
    const log = path.join(dir, 'log');
    fs.writeFileSync(log, 'ação antiga\n');
    const from = fs.statSync(log).size;
    const saiu = { code: 1, signal: null };
    assert.equal(exitProblem(log, saiu, from), 'saiu com 1');
    fs.appendFileSync(log, 'linha nova\n');
    assert.equal(exitProblem(log, saiu, from), 'linha nova');
    assert.equal(exitProblem(log, saiu), 'linha nova');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('issue 171, parte I1, critério 4: o que sobra é o de antes menos o gasto, nunca menos que zero, e sem erro de ponto flutuante', () => {
  const gasto = (usd: number, seconds: number) => ({ usd, seconds, models: [], cycles: 0 });
  assert.deepEqual([
    leftAfter({ usd: 1, seconds: 60 }, gasto(0.3, 20.5)),
    leftAfter({ usd: 1, seconds: 60 }, gasto(1.5, 60.2)),
    leftAfter({ usd: 1, seconds: 60 }, gasto(1, 60)),
    leftAfter({ usd: 0.3, seconds: 0.3 }, gasto(0.1, 0.1)),
  ], [
    { usd: 0.7, seconds: 39.5 },
    { usd: 0, seconds: 0 },
    { usd: 0, seconds: 0 },
    { usd: 0.2, seconds: 0.2 },
  ]);
});

// ——— Os casos que abrem a caixa, com o opencode de mentira ———

type Ev = Record<string, any>;
type Seen = { args: string[]; prompt: string };
const eventsOf = (world: AgentWorld, id: string): Ev[] => world.events(id) as unknown as Ev[];
const implementEnd = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'step_finished' && event.step === 'implement');
const implementFailure = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'failed' && event.step === 'implement');

/** As conversas que o opencode de mentira recebeu, na ordem em que chegaram. */
function seenBy(world: AgentWorld, id: string): Seen[] {
  const dir = world.runPath(id, 'opencode', 'seen');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Seen);
}

/** O arquivo de saída do passo `implement` (`<seq>-implement.<ext>`), ou `undefined` se ainda não existe. */
function stepFile(world: World, id: string, ext: string): string | undefined {
  const dir = world.runPath(id, 'logs');
  if (!fs.existsSync(dir)) return undefined;
  const name = fs.readdirSync(dir).find((file) => file.endsWith(`-implement.${ext}`));
  return name === undefined ? undefined : path.join(dir, name);
}

function fakeOpencode(world: AgentWorld, lines: string[], models: string[] = [MODEL]): void {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-opencode.mjs'), 'utf8');
  const file = world.path('bin/opencode');
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, source.replace('const SCRIPT = [];', () => `const SCRIPT = ${JSON.stringify(lines)};`).replace('const MODELS = [];', () => `const MODELS = ${JSON.stringify(models)};`), { mode: 0o755 });
}

/** Um mundo em que só o implementador escreve, com o opencode no lugar dele. */
function soloWorld(t: TestContext, lines: string[], { minutes = RUNTIME.limits.minutes, usd = RUNTIME.limits.usd }: { minutes?: number; usd?: number } = {}): AgentWorld {
  const world = new AgentWorld(t, {
    runtime: { ...RUNTIME, roles: { implementer: OC(MODEL) }, limits: { usd, minutes } },
    steps: {
      approve: approval({ approved: 'implement' }),
      implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
      prove: script('prove', { passed: 'delivered', failed: 'ask' }),
      ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
    },
  });
  fakeOpencode(world, lines);
  return world;
}

const REFUSAL = `say({ type: 'tool_use', part: { tool: 'ovenbird_answer', state: { status: 'error', error: 'não vale' } } });`;

test('issue 171, parte I1, critério 1: a primeira chamada termina muda, e o lembrete chega na mesma conversa, com o motivo e a parte das ferramentas (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  const [, second] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.ok(second?.prompt.includes(SEM));
  assert.equal(second?.prompt.trimEnd().endsWith(OPENCODE_TAIL), true);
  assert.equal(second?.prompt.includes('# Ticket aprovado'), false);
});

test('issue 171, parte I1, critério 1: três chamadas sem resposta gravam invalid_verdict com o texto final, e um resume abre outro passo, com a primeira chamada na mesma conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // Sem o último roteiro, o opencode de mentira repete a fala muda: cada visita tem três chamadas.
  const world = soloWorld(t, ['speak(0.1);']);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'failed', 'invalid_verdict', 'implement');
  assert.equal(status.detail, TRES);
  assert.equal(seenBy(world, id).length, 3);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'invalid_verdict', 'implement');
  const seen = seenBy(world, id);
  assert.equal(seen.length, 6);
  assert.deepEqual(seen[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.deepEqual(seen[3]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.deepEqual(seen[4]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I1, critério 1: a recusa da ferramenta de resposta vai no lembrete, com o motivo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${REFUSAL} speak(0.1);`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  assert.ok(seenBy(world, id)[1]?.prompt.includes('não vale'));
});

test('issue 171, parte I1, critério 1: uma resposta completed que não serve vai ao lembrete com o texto de turnOutcome (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const noChange = JSON.stringify({ type: 'tool_use', sessionID: 'ses_a1', part: { tool: 'ovenbird_answer', state: { status: 'completed', input: { answer: { verdict: 'no_change', summary: 'nada' } } } } });
  const expected = detailOf(outcomeOf(trecho([noChange, Fala('ses_a1')])));
  const world = soloWorld(t, [`say(${JSON.stringify({ type: 'tool_use', part: { tool: 'ovenbird_answer', state: { status: 'completed', input: { answer: { verdict: 'no_change', summary: 'nada' } } } } })}); speak(0.1);`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  assert.ok(seenBy(world, id)[1]?.prompt.includes(expected));
});

test('issue 171, parte I1, critério 1: um id inválido na primeira chamada faz o lembrete ir sem --session, com o texto inteiro; a resposta com outro id continua a conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [
    `say({ type: 'step_finish', sessionID: 'ses_a-1', part: { cost: 0.1 } });`,
    `say({ type: 'step_finish', sessionID: 'ses_b2', part: { cost: 0.1 } });`,
    EDIT_AND_DONE,
  ]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  const [, second, third] = seenBy(world, id);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL }));
  assert.ok(second?.prompt.includes('# Ticket aprovado'));
  assert.ok(second?.prompt.includes('em uma conversa que se perdeu'));
  assert.ok(second?.prompt.includes(SEM));
  assert.equal(second?.prompt.trimEnd().endsWith(OPENCODE_TAIL), true);
  assert.deepEqual(third?.args, opencodeArgs({ model: MODEL, session: 'ses_b2' }));
});

test('issue 171, parte I1, critério 1: um evento sem step_finish na primeira chamada também leva o texto inteiro, sem --session (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`say({ type: 'step_start', part: {} });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  const second = seenBy(world, id)[1];
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL }));
  assert.ok(second?.prompt.includes('em uma conversa que se perdeu'));
});

test('issue 171, parte I1, critério 1: a cota gratuita na chamada do lembrete pausa com o modelo, sem terceira chamada (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `speak(0.2); fail({ type: 'provider.free-limit', message: 'cota' });`]);
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.reason, 'free_limit');
  assert.equal(seenBy(world, id).length, 2);
  const paused = eventsOf(world, id).find((event) => event.type === 'paused' && event.step === 'implement') as Ev;
  assert.equal(paused.model, MODEL);
  // O gasto das duas chamadas vai no evento de pausa, como no de falha.
  assert.equal(paused.usage.usd, 0.3);
  assert.deepEqual(paused.usage.models, [MODEL]);
});

test('issue 171, parte I1, critério 1: um erro de autenticação na chamada do lembrete dá agent_unavailable (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `fail({ type: 'provider.auth', message: 'sem chave' });`]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'agent_unavailable', 'implement');
  assert.equal(seenBy(world, id).length, 2);
});

test('issue 171, parte I1, critério 1: o opencode que some do PATH durante a primeira chamada dá agent_broken antes do lembrete, com o gasto dela (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`speak(0.1); while (!fs.existsSync(process.env.HOME + '/.local/share/opencode/siga')) await sleep(20);`]);
  // Só os programas desta lista: sem isso, o opencode de verdade desta máquina entraria no lugar do que sumiu.
  world.onlyPrograms('bwrap', 'claude', 'flock', 'git', 'node', 'opencode', 'prlimit', 'setpriv', 'sh');
  const id = await world.approved();
  await until(() => seenBy(world, id).length === 1);
  fs.rmSync(world.path('bin/opencode'));
  fs.writeFileSync(world.runPath(id, 'opencode', 'siga'), '');
  const status = await world.settled(id);
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, 'o programa opencode não está mais no PATH');
  assert.equal(seenBy(world, id).length, 1);
  assert.equal((implementFailure(world, id) as Ev).usage.usd, 0.1);
});

test('issue 171, parte I1, critério 2: a chamada do lembrete diz outro id, e o passo grava agent_broken (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `say({ type: 'step_finish', sessionID: 'ses_b2', part: { cost: 0 } });`]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, TROCA);
  assert.deepEqual(seenBy(world, id)[1]?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
});

test('issue 171, parte I1, critério 2: um sessionID vazio não conta como outra conversa, e o passo segue e entrega (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `say({ type: 'step_finish', sessionID: '', part: { cost: 0 } });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
});

test('issue 171, parte I1, critério 3: um step_started e um fim só para o passo, com o custo, os ciclos e o modelo das chamadas somados (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // Cada uma das duas primeiras edita e roda no mesmo trecho: um ciclo cada. A terceira só edita e responde: nenhum.
  const world = soloWorld(t, [`${EDIT_COLOR} await run('true'); speak(0.1);`, `${EDIT_COLOR} await run('true'); speak(0.2);`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  assert.equal(eventsOf(world, id).filter((event) => event.type === 'step_started' && event.step === 'implement').length, 1);
  // Só um fim do passo: ou ele entrega, ou falha, nunca os dois.
  assert.equal(eventsOf(world, id).filter((event) => (event.type === 'step_finished' || event.type === 'failed') && event.step === 'implement').length, 1);
  const end = implementEnd(world, id) as Ev;
  assert.deepEqual([end.usage.usd, end.usage.models, end.usage.cycles], [0.3, [MODEL], 2]);
});

test('issue 171, parte I1, critério 3: uma visita que falha soma o gasto das três chamadas no evento de falha (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', 'speak(0.2);', 'speak(0.3);']);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'invalid_verdict', 'implement');
  const failure = implementFailure(world, id) as Ev;
  assert.deepEqual([failure.usage.usd, failure.usage.models], [0.6, [MODEL]]);
  assert.equal(eventsOf(world, id).filter((event) => event.type === 'step_started' && event.step === 'implement').length, 1);
});

test('issue 171, parte I1, critério 3: a chamada do lembrete segura a vaga de agente até ela terminar (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', `while (!fs.existsSync(process.env.HOME + '/.local/share/opencode/siga')) await sleep(20); ${EDIT_AND_DONE}`]);
  const id = await world.approved();
  const slots = world.path('.local', 'state', 'ovenbird', 'slots', 'agent');
  const held = (): number => (fs.existsSync(slots) ? fs.readdirSync(slots).length : 0);
  await until(() => seenBy(world, id).length === 2);
  assert.equal(held(), 1);
  fs.writeFileSync(world.runPath(id, 'opencode', 'siga'), '');
  assertState(await world.settled(id), 'delivered');
  assert.equal(held(), 0);
});

test('issue 171, parte I1, critério 3: a saída traz os trechos em ordem, com cada aviso de lembrete numa linha só, mesmo depois de um trecho sem quebra (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ["speak(0.1); fs.writeSync(1, 'sem quebra');", 'speak(0.1);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  const file = stepFile(world, id, 'jsonl');
  assert.ok(file !== undefined);
  const text = fs.readFileSync(file, 'utf8');
  const [first, rest] = text.split('\n--- ovenbird: lembrete 1 ---\n');
  assert.ok(first?.endsWith('sem quebra'));
  const [middle, last] = (rest ?? '').split('\n--- ovenbird: lembrete 2 ---\n');
  assert.ok(middle?.includes('step_finish'));
  assert.ok(last?.includes('ovenbird_answer'));
});

test('issue 171, parte I1, critério 3: o segundo lembrete diz o motivo dele, e não o da primeira chamada (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${REFUSAL} speak(0.1);`, 'speak(0.1);', EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'delivered');
  const seen = seenBy(world, id);
  assert.ok(seen[2]?.prompt.includes(SEM));
  assert.equal(seen[2]?.prompt.includes('não vale'), false);
});

test('issue 171, parte I1, critério 3: uma chamada que sai sem evento dá agent_broken com como saiu; e com a própria linha no log, dá a linha (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const mute = soloWorld(t, ["console.error('erro da primeira'); speak(0.1);", 'process.exit(1);']);
  const muteId = await mute.approved();
  const muteStatus = await mute.settled(muteId);
  assertState(muteStatus, 'failed', 'agent_broken', 'implement');
  assert.equal(muteStatus.detail, 'o programa do agente terminou sem resultado: saiu com 1');

  const own = soloWorld(t, ["console.error('erro da primeira'); speak(0.1);", "console.error('erro da segunda'); process.exit(1);"]);
  const ownId = await own.approved();
  const ownStatus = await own.settled(ownId);
  assertState(ownStatus, 'failed', 'agent_broken', 'implement');
  assert.equal(ownStatus.detail, 'o programa do agente terminou sem resultado: erro da segunda');
});

test('issue 171, parte I1, critério 4: cancel durante a chamada do lembrete, depois do step_finish dela, termina cancelado com o gasto das duas (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.1);', 'speak(0.2); await sleep(60000);']);
  const id = await world.approved();
  await until(() => seenBy(world, id).length === 2 && (fs.readFileSync(stepFile(world, id, 'jsonl') ?? '/dev/null', 'utf8').match(/step_finish/g)?.length ?? 0) >= 2);
  assert.equal(world.cli('cancel', id).code, 0);
  assertState(await world.settled(id), 'cancelled');
  assert.equal(seenBy(world, id).length, 2);
  const ended = eventsOf(world, id).find((event) => event.type === 'ended') as Ev;
  assert.deepEqual([ended.usage.usd, ended.usage.models], [0.3, [MODEL]]);
  assert.deepEqual(world.boxed(), []);
});

test('issue 171, parte I1, critério 4: o limite de US$ acabado com a primeira chamada pausa sem abrir outra, e a saída não tem lembrete (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(0.25);'], { usd: 0.2 });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.reason, 'cost_limit');
  assert.equal(status.detail, 'os agentes já gastaram o limite de US$ 0.2');
  assert.equal(seenBy(world, id).length, 1);
  const file = stepFile(world, id, 'jsonl');
  assert.equal(file === undefined ? false : fs.readFileSync(file, 'utf8').includes('--- ovenbird: lembrete'), false);
  const paused = eventsOf(world, id).find((event) => event.type === 'paused' && event.step === 'implement') as Ev;
  assert.equal(paused.usage.usd, 0.25);
});

test('issue 171, parte I1, critério 4: o limite de minutos acabado entre as chamadas para no tempo que sobrou, com o texto de hoje (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // A primeira chamada precisa de um evento: sem nenhum, ela seria agent_broken e não haveria lembrete.
  const world = soloWorld(t, ['speak(0); await sleep(1500);', 'await sleep(60000);'], { minutes: 0.06 });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.reason, 'time_limit');
  assert.equal(status.detail, 'o tempo dos agentes chegou ao limite no meio do passo');
  assert.equal(seenBy(world, id).length, 2);
  const paused = eventsOf(world, id).find((event) => event.type === 'paused' && event.step === 'implement') as Ev;
  // Com o limite inteiro outra vez, a segunda chamada passaria de 5 s: o que sobra é o que conta.
  assert.ok(paused.usage.seconds < 4.6, `o tempo gasto foi ${paused.usage.seconds}`);
});
