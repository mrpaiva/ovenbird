import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { answerTool } from '../src/agent/claude.ts';
import { opencodePrompt } from '../src/agent/prompt.ts';
import { activeStop, planFacts } from '../src/run/plan-limit.ts';
import type { RunEvent } from '../src/run/journal.ts';
import { callUsage, emptyTurn, opencodeArgs, readTurnLine, turnOutcome, type Turn } from '../src/agent/opencode.ts';
import { claudeModels } from '../src/agent/programs.ts';
import type { RoleRuntime, RuntimePlan } from '../src/run/runtime.ts';
import { findOnPath } from '../src/system/sandbox.ts';
import { AgentWorld, agent, agentSteps, RUNTIME } from './agents.ts';
import { assertState, FIXED } from './proofs.ts';
import { ShortWorld, SHORT_RUNTIME } from './shorts.ts';
import { approval } from './tickets.ts';
import { kill, person, script, until, type World } from './world.ts';

// Os casos que só leem texto rodam em qualquer máquina. Os que abrem a caixa pulam, com o motivo escrito, quando o `bwrap`
// desta máquina não cria o namespace. Para rodar tudo: `npm run limitado -- node --test tests/opencode-run.test.ts`
// numa máquina com bwrap. Estes testes usam o opencode de mentira de `tests/fake-opencode.mjs`, e não um opencode de terminal.
const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';

const MODEL = 'opencode/deepseek-v4.1-flash-free';
const OC = (model: string): RoleRuntime => ({ program: 'opencode', model });
const C = (model: string): RoleRuntime => ({ program: 'claude-code', model, effort: 'low' });
const OPENCODE_TAIL = 'Para rodar comandos, use a ferramenta `ovenbird_run`. Para responder, chame a ferramenta `ovenbird_answer` uma vez, no fim: texto solto não conta como resposta.';
const COLOR = 'export const formatColor = () => "#0af";\n';
const EDIT_COLOR = `edit('src/color.ts', ${JSON.stringify(COLOR)});`;
const EDIT_AND_DONE = `${EDIT_COLOR} await answer('done', { summary: 'troquei a cor' }); speak(0);`;
/** O texto do desfecho de uma resposta que não veio, e o do passo que terminou três vezes sem resposta: são três chamadas e dois lembretes, e não três lembretes. */
const SEM = 'o modelo terminou sem chamar ovenbird_answer';
const TRES = 'o modelo terminou 3 vezes sem uma resposta válida';
const EDIT_TOTAL_AND_DONE = `edit('src/total.mjs', ${JSON.stringify(FIXED)}); await answer('done', { summary: 'mudei a comparação' }); speak(0);`;

/** A linha de evento de cada item: `Fala` é o fim de um passo, `Usa` é uma ferramenta usada, como o opencode as conta. */
const Fala = (cost: number | string): string => JSON.stringify({ type: 'step_finish', sessionID: 'ses_a1', part: { cost } });
const Usa = (tool: string, status = 'completed'): string => JSON.stringify({ type: 'tool_use', sessionID: 'ses_a1', part: { tool, state: { status, input: {} } } });

/** O resumo de uma saída: cada linha lida, como `runOpencode` faz. */
function trecho(lines: string[]): Turn {
  const turn = emptyTurn();
  for (const line of lines) readTurnLine(turn, line);
  return turn;
}

/** Um evento do Ovenbird, como o teste o lê. */
type Ev = Record<string, any>;
const eventsOf = (world: AgentWorld, id: string): Ev[] => world.events(id) as unknown as Ev[];
const implementEnd = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'step_finished' && event.step === 'implement');
/** O fim de uma visita que falhou: ela grava `failed`, e não `step_finished`. */
const implementFailure = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'failed' && event.step === 'implement');
const implementStart = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'step_started' && event.step === 'implement');

/** O arquivo de registro de um passo (`<seq>-implement.<ext>`) na pasta de logs da execução, ou `undefined` se ainda não existe. */
function stepFile(world: World, id: string, ext: string): string | undefined {
  const dir = world.runPath(id, 'logs');
  if (!fs.existsSync(dir)) return undefined;
  const name = fs.readdirSync(dir).find((file) => file.endsWith(`-implement.${ext}`));
  return name === undefined ? undefined : path.join(dir, name);
}

/** As conversas que o opencode de mentira recebeu, na ordem em que chegaram. */
type Seen = { args: string[]; prompt: string };
function seenBy(world: AgentWorld, id: string): Seen[] {
  const dir = world.runPath(id, 'opencode', 'seen');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Seen);
}

test('issue 171, parte F2, critério 2: o texto do opencode é o do Claude Code, com as ferramentas do Ovenbird no fim', () => {
  const text = opencodePrompt('Faça isto.\n');
  const lines = text.split('\n');
  assert.deepEqual([lines[0], lines.length, lines[2]?.replaceAll('`', ''), text.includes('`ovenbird_run`'), text.includes('`ovenbird_answer`')], [
    'Faça isto.', 4, OPENCODE_TAIL.replaceAll('`', ''), true, true,
  ]);
});

test('issue 171, parte F2, critério 3: a ferramenta de resposta confere a resposta na hora, com o motivo', () => {
  const check = answerTool('implementer').check;
  assert.equal(check({ answer: { verdict: 'done', summary: 'x' } }) ?? null, null);
  assert.equal(check({ answer: { verdict: 'reviewed', summary: 'x' } }) ?? null, 'veredito "reviewed"; o papel implementer responde done, contradiction, blocked');
});

test('issue 171, parte F2, critério 4: o desfecho do opencode vem de turnOutcome, com o texto de hoje para o tempo e a conversa sem ferramentas', () => {
  const outcome = (troca: object) => turnOutcome({ turn: trecho([Fala(0)]), listed: true, model: 'opencode/m', run: 'r', problem: 'p', ...troca });
  const first = outcome({ stop: 'time_limit' }) as { reason: string; detail: string };
  const second = outcome({ listed: false }) as { reason: string; detail: string };
  assert.deepEqual([first.reason, first.detail, second.reason, second.detail], [
    'time_limit', 'o tempo dos agentes chegou ao limite no meio do passo', 'agent_broken', 'o opencode abriu sem as ferramentas do Ovenbird',
  ]);
});

test('issue 171, parte F2, critério 5: o gasto da chamada soma o custo, o tempo com uma casa, os ciclos e o modelo, e o gratuito soma 0', () => {
  const gasto = (lines: string[], seconds: number) => {
    const usage = callUsage({ turn: trecho(lines), seconds }, 'opencode/m');
    return [usage.usd, usage.seconds, usage.models, usage.cycles, 'incomplete' in usage, 'session_usd' in usage];
  };
  assert.deepEqual(gasto([Fala(0), Usa('edit'), Usa('ovenbird_run'), Fala(0)], 12.34), [0, 12.3, ['opencode/m'], 1, false, false]);
  assert.deepEqual(gasto([Fala(0.1), Fala(0.2)], 1), [0.3, 1, ['opencode/m'], 0, false, false]);
  assert.deepEqual(gasto([], 2), [0, 2, [], 0, false, false]);
});

test('issue 171, parte F2, critério 6: o pedido mínimo só tem modelos do Claude Code, e o completo vem antes do curto', () => {
  const config = (roles: Record<string, RoleRuntime>, short?: Record<string, RoleRuntime>): RuntimePlan => ({
    version: 1, roles, limits: { usd: 1, minutes: 1 }, ...(short === undefined ? {} : { short }),
  });
  const all = ['tester', 'planner', 'implementer', 'reviewer'] as const;
  const base = { tester: C('t'), planner: C('p'), implementer: OC(MODEL), reviewer: C('p') };
  assert.deepEqual([
    claudeModels(config(base), all, false),
    claudeModels(config(base, { implementer: C('c') }), all, true),
    claudeModels(config(base, { implementer: C('c') }), all, false),
  ], [['t', 'p'], ['t', 'p', 'c'], ['t', 'p']]);
  assert.deepEqual(claudeModels(config({ implementer: OC(MODEL) }), ['implementer'], false), []);
});

test('issue 171, parte F2, critério 7: a resposta de um modelo do opencode não encerra a parada do plano do Claude', () => {
  const pausa = { seq: 1, at: '2026-12-31T10:00:00.000Z', type: 'paused', step: 'plan', reason: 'paid_credits', detail: 'x' } as unknown as RunEvent;
  const resposta = (modelo: string): RunEvent[] => [
    { seq: 2, at: '2026-12-31T11:00:00.000Z', type: 'step_started', step: 'implement', visit: 1, interrupted: false } as unknown as RunEvent,
    { seq: 3, at: '2026-12-31T11:01:00.000Z', type: 'step_finished', step: 'implement', verdict: 'done', summary: '', usage: { usd: 0, seconds: 1, models: [modelo] } } as unknown as RunEvent,
  ];
  const now = new Date('2026-12-31T12:00:00.000Z');
  // A pergunta é sempre pelo Claude: o que muda é só o modelo que respondeu.
  const barrado = (modelo: string): boolean => activeStop([planFacts('outra', [pausa, ...resposta(modelo)])], 'claude-opus-5-6', now, 'esta') !== undefined;
  assert.deepEqual([barrado('opencode/a'), barrado('claude-haiku-5-5')], [true, false]);
});

test('issue 171, parte F2, critério 2: os argumentos do opencode não levam id do Ovenbird', () => {
  const args = opencodeArgs({ model: MODEL });
  assert.equal(args.includes('--session'), false);
  assert.deepEqual(args.slice(0, 2), ['run', '--standalone']);
});

/** O opencode de mentira: o roteiro e os modelos entram no lugar das listas vazias de `fake-opencode.mjs`. */
function fakeOpencode(world: AgentWorld, lines: string[], models: string[] = [MODEL]): void {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-opencode.mjs'), 'utf8');
  const file = world.path('bin/opencode');
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, source.replace('const SCRIPT = [];', () => `const SCRIPT = ${JSON.stringify(lines)};`).replace('const MODELS = [];', () => `const MODELS = ${JSON.stringify(models)};`), { mode: 0o755 });
}

type SoloOptions = { minutes?: number; project?: object; runtime?: object };

/** Um mundo em que só o implementador escreve: aprova, implementa, prova e entrega, sem planejador nem revisor. */
function soloWorld(t: TestContext, lines: string[], { minutes = RUNTIME.limits.minutes, project = {}, runtime }: SoloOptions = {}): AgentWorld {
  const world = new AgentWorld(t, {
    runtime: runtime ?? { ...RUNTIME, roles: { implementer: OC(MODEL) }, limits: { usd: RUNTIME.limits.usd, minutes } },
    steps: {
      approve: approval({ approved: 'implement' }),
      implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
      prove: script('prove', { passed: 'delivered', failed: 'ask' }),
      ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
    },
    project,
  });
  fakeOpencode(world, lines);
  return world;
}

/** Um fluxo com o caminho curto, em que o implementador pode ser o opencode no caminho completo e o Claude no curto, ou o contrário. */
function shortWorld(t: TestContext, implementer: RoleRuntime, shortImplementer: RoleRuntime): ShortWorld {
  const runtime = { ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer }, short: { ...SHORT_RUNTIME.short, implementer: shortImplementer } };
  return new ShortWorld(t, { runtime });
}

test('issue 171, parte F2, critério 1: run cria a execução com o opencode no implementer, sem recusar, e avisa que o código sai do computador (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  const result = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(result.code, 0);
  assert.match(result.err, new RegExp(`aviso: quem escreve o código é ${MODEL.replace(/[.]/g, '\\.')}, na nuvem:`));
  const [id] = fs.readdirSync(world.path('.local', 'state', 'ovenbird', 'runs'));
  assert.ok(id !== undefined);
  assert.equal(eventsOf(world, id)[0]?.type, 'run_created');
  await world.settled(id);
});

test('issue 171, parte F2, critério 2: o opencode escreve a mudança e a execução vai de run a delivered, com o texto e os argumentos certos (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'delivered');
  const [first] = seenBy(world, id);
  assert.ok(first !== undefined);
  assert.deepEqual(first.args, opencodeArgs({ model: MODEL }));
  assert.equal(first.prompt.trimEnd().endsWith(OPENCODE_TAIL), true);
  assert.equal(world.calls(id, 'implementer').length, 0);
  // A saída e a ferramenta de comando se fecham com o passo: fechar apaga o socket, e o fim do condutor não apagaria.
  assert.deepEqual(fs.readdirSync(world.runPath(id, 'box')).filter((name) => name.endsWith('.sock')), []);
});

test('issue 171, parte F2, critério 2: o texto do opencode é o do Claude Code, mais a parte das ferramentas (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const opencode = soloWorld(t, [EDIT_AND_DONE]);
  const idOpencode = await opencode.approved();
  await opencode.settled(idOpencode);
  const claude = soloWorld(t, [], { runtime: { ...RUNTIME, roles: { implementer: C('barato') } } });
  const idClaude = await claude.approved();
  await claude.settled(idClaude);
  const forClaude = claude.calls(idClaude, 'implementer')[0]?.prompt ?? '';
  const forOpencode = seenBy(opencode, idOpencode)[0]?.prompt ?? '';
  // Os ids da execução entram no pedido: o do Claude vira o do opencode antes de comparar.
  assert.equal(forOpencode, opencodePrompt(forClaude.replaceAll(idClaude, idOpencode)));
  assert.equal(forClaude.includes('ovenbird_answer'), false);
  assert.equal(forClaude.includes('ovenbird_run'), false);
});

test('issue 171, parte F2, critério 2: de run a delivered no caminho completo, com o opencode no implementer e o Claude de mentira no resto; o pedido mínimo só tem modelos do Claude (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = shortWorld(t, OC(MODEL), C('barato-curto'));
  fakeOpencode(world, [EDIT_TOTAL_AND_DONE]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id), [
    'write_proof proof_ready', 'prove_old ready', 'plan planned', 'implement done', 'prove passed', 'review clean', 'deliver done',
  ]);
  assert.equal(seenBy(world, id).length, 1);
  assert.equal(world.calls(id, 'implementer').length, 0);
  assert.deepEqual(seenBy(world, id)[0]?.args, opencodeArgs({ model: MODEL }));
  const started = implementStart(world, id) as Ev | undefined;
  assert.ok(started !== undefined);
  assert.equal(seenBy(world, id)[0]?.args.some((arg) => arg === id || (started.session !== undefined && arg.includes(started.session))), false);
  const probing = eventsOf(world, id).find((event) => event.type === 'probing') as Ev | undefined;
  assert.deepEqual(probing?.models, ['provador', 'forte', 'olhador', 'provador-curto', 'forte-curto', 'barato-curto', 'olhador-curto']);
  assert.deepEqual(world.models(id, 'probe'), ['provador', 'forte', 'olhador', 'provador-curto', 'forte-curto', 'barato-curto', 'olhador-curto']);
});

test('issue 171, parte F2, critério 2: no caminho curto, o opencode escreve no lugar do Claude quando o curto o põe (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = shortWorld(t, C('barato-curto'), OC(MODEL));
  fakeOpencode(world, [EDIT_TOTAL_AND_DONE]);
  const { id, status } = await world.short();
  assertState(status, 'delivered');
  assert.equal(seenBy(world, id).length, 1);
  assert.equal(world.calls(id, 'implementer').length, 0);
});

test('issue 171, parte F2, critério 2: no caminho curto, o Claude escreve quando o curto o põe, e o opencode fica de fora (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = shortWorld(t, OC(MODEL), C('barato-curto'));
  fakeOpencode(world, [EDIT_TOTAL_AND_DONE]);
  const { id, status } = await world.short();
  assertState(status, 'delivered');
  assert.deepEqual(world.models(id, 'implementer'), ['barato-curto']);
  assert.deepEqual(seenBy(world, id), []);
});

test('issue 171, parte F2, critério 2: o caminho para fora é a saída, e o que ela recusa vai para o log do passo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${EDIT_COLOR} keep('conexao', await connect('example.com:443')); keep('direta', await direct('192.0.2.1', 443)); await answer('done', { summary: 'x' }); speak(0);`]);
  const id = await world.approved();
  await world.settled(id);
  const dir = world.runPath(id, 'opencode');
  assert.equal(fs.readFileSync(path.join(dir, 'conexao'), 'utf8').trim(), 'HTTP/1.1 403 Forbidden');
  assert.equal(fs.readFileSync(path.join(dir, 'direta'), 'utf8').trim(), 'ENETUNREACH');
  const seq = implementStart(world, id)?.seq;
  const log = fs.readFileSync(world.runPath(id, 'logs', `${seq}-implement.log`), 'utf8');
  assert.match(log, /saída recusada: example\.com:443/);
});

test('issue 171, parte F2, critério 2: sem o opencode no PATH depois do run, a execução falha com agent_broken (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'opencode', 'flock', 'sh', 'notify-send');
  const id = world.run();
  await world.settled(id);
  fs.rmSync(world.path('bin/opencode'), { force: true });
  world.approve(id);
  const status = await world.settled(id);
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, 'o programa opencode não está mais no PATH');
});

test('issue 171, parte F2, critério 3: o comando do opencode vai para a caixa de comandos, e a resposta é conferida na hora (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const cmd = 'cat src/color.ts; test -e /opt/ovenbird || echo sem-ovenbird; tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d " "';
  const world = soloWorld(t, [`${EDIT_COLOR} const texto = await run(${JSON.stringify(cmd)}); keep('comando', texto); speak(0); await answer('done', { summary: 'x' });`]);
  const id = await world.approved();
  await world.settled(id);
  const text = fs.readFileSync(world.runPath(id, 'opencode', 'comando'), 'utf8');
  assert.ok(text.startsWith('código de saída: 0'));
  assert.ok(text.includes('sem-ovenbird'));
  // A caixa de comandos tem só a interface `lo`: não é a caixa do programa, que tem rede.
  const interfaces = text.split('\n').map((line) => line.trim()).filter((line) => /^[a-z][a-z0-9.@-]*$/i.test(line) && line !== 'sem-ovenbird');
  assert.deepEqual(interfaces, ['lo']);
  const seq = implementStart(world, id)?.seq;
  assert.ok(fs.readFileSync(world.runPath(id, 'logs', `${seq}-implement.commands.log`), 'utf8').includes('cat src/color.ts'));
});

test('issue 171, parte F2, critério 3: a resposta recusada volta com o motivo, e a corrigida, mandada depois, vale (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${EDIT_COLOR} const motivo = await answer('reviewed', { summary: 'x' }); keep('motivo', motivo); await answer('done', { summary: 'troquei a cor' }); speak(0);`]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'delivered');
  const motivo = fs.readFileSync(world.runPath(id, 'opencode', 'motivo'), 'utf8');
  assert.ok(motivo.includes('veredito "reviewed"; o papel implementer responde done, contradiction, blocked'));
});

test('issue 171, parte F2, critério 4: sem mudança, o passo termina em no_change e vai para a pergunta (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`await answer('done', { summary: 'nada' }); speak(0);`]);
  const id = await world.approved();
  await world.settled(id);
  assert.equal(implementEnd(world, id)?.verdict, 'no_change');
});

test('issue 171, parte F2, critério 4: arquivo protegido mudado termina o passo em blocked (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`fs.mkdirSync('fixo'); edit('fixo/a', 'x'); speak(); await answer('done', { summary: 'x' });`], { project: { protected: ['fixo/**'] } });
  const id = await world.approved();
  await world.settled(id);
  assert.equal(implementEnd(world, id)?.verdict, 'blocked');
  assert.match(JSON.stringify(eventsOf(world, id)), /protected_files/);
});

test('issue 171, parte F2, critério 4: sem nenhuma ferramenta do Ovenbird, o passo termina como agent_broken (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['// sem lista\nspeak(0);']);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, 'o opencode abriu sem as ferramentas do Ovenbird');
});

test('issue 171, parte F2, critério 4: uma ferramenta que o opencode não devia usar termina o passo como agent_broken (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, ['speak(); used("bash"); await sleep(60000);']);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, 'o opencode usou uma ferramenta que não devia ter: bash');
});

test('issue 171, parte F2, critério 4: acabou o tempo sem resposta, o passo sai com o texto de tempo do Claude Code (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // Sem `ignore()`: o opencode de mentira sai no `SIGINT`, e o teste não espera o prazo inteiro.
  const world = soloWorld(t, ['await sleep(60000);'], { minutes: 0.03 });
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'waiting', 'time_limit', 'implement');
  assert.equal(status.detail, 'o tempo dos agentes chegou ao limite no meio do passo');
});

test('issue 171, parte F2, critério 4: cancelada no meio do passo, a execução termina como hoje e o gasto gravado vai para o status (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${EDIT_COLOR} speak(0.25); await sleep(60000);`]);
  const id = await world.approved();
  await until(() => {
    const file = stepFile(world, id, 'jsonl');
    return file !== undefined && fs.readFileSync(file, 'utf8').includes('step_finish');
  });
  assert.equal(world.cli('cancel', id).code, 0);
  const status = await world.settled(id);
  assertState(status, 'cancelled');
  assert.equal(status.changes.state, 'saved');
  assert.deepEqual(world.boxed(), []);
  assert.equal(status.usage.usd, 0.25);
  assert.equal(status.usage_incomplete, false);
  const ended = eventsOf(world, id).find((event) => event.type === 'ended') as Ev | undefined;
  assert.deepEqual(ended?.usage?.models, [MODEL]);
});

test('issue 171, parte F2, critério 5: o custo do opencode vai para o evento do passo, com o tempo, o modelo e os ciclos (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${EDIT_COLOR} await run('true'); speak(0.1); speak(0.2); await answer('done', { summary: 'x' });`]);
  const id = await world.approved();
  await world.settled(id);
  const usage = implementEnd(world, id)?.usage as Ev;
  assert.equal(usage.usd, 0.3);
  assert.equal(usage.cycles, 1);
  assert.deepEqual(usage.models, [MODEL]);
  assert.ok(usage.seconds > 0);
  assert.equal(Math.round(usage.seconds * 10), usage.seconds * 10);
  assert.equal('session_usd' in usage, false);
  assert.equal('incomplete' in usage, false);
});

test('issue 114, parte 3, critério 3: sem limits, o opencode recebe um lembrete e vai até a entrega, sem parar por gasto nem por tempo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const { limits: _limits, ...plan } = RUNTIME;
  const world = soloWorld(t, ['speak(50);', EDIT_AND_DONE], { runtime: { ...plan, roles: { implementer: OC(MODEL) } } });
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'delivered');
  assert.equal(seenBy(world, id).length, 2);
  assert.equal(status.usage.usd, 50);
  assert.equal('limits' in status.usage, false);
  assert.deepEqual(eventsOf(world, id).filter((event) => event.type === 'paused'), []);
});

test('issue 171, parte F2, critério 5: o modelo gratuito soma 0 e não deixa o gasto "ao menos"; sem evento nenhum, o passo falha com o gasto zerado (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`${EDIT_COLOR} await answer('done', { summary: 'x' }); speak(0);`]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'delivered');
  assert.equal((implementEnd(world, id)?.usage as Ev).usd, 0);
  assert.equal(status.usage_incomplete, false);
  assert.equal(world.cli('status', id).out.includes('ao menos'), false);
  // Sem probing: o pedido mínimo não tem modelo do Claude neste fluxo.
  assert.equal(eventsOf(world, id).some((event) => event.type === 'probing'), false);
  const slots = world.path('.local', 'state', 'ovenbird', 'slots', 'agent');
  const names = fs.existsSync(slots) ? fs.readdirSync(slots) : [];
  assert.equal(names.some((name) => name.includes(id)), false);

  const silent = soloWorld(t, ['// sem lista\nprocess.exit(1);']);
  const silentId = await silent.approved();
  const silentStatus = await silent.settled(silentId);
  assertState(silentStatus, 'failed', 'agent_broken', 'implement');
  const silentUsage = implementFailure(silent, silentId)?.usage as Ev;
  assert.deepEqual([silentUsage.usd, silentUsage.models], [0, []]);
  assert.equal(silentStatus.usage_incomplete, false);
  assert.equal(silent.cli('status', silentId).out.includes('ao menos'), false);

  // O quadro: com o gasto zero, não diz "ao menos" e mostra o gasto de hoje.
  world.program = path.join(import.meta.dirname, '..', 'src', 'board-feed.ts');
  const out = world.cli().out;
  assert.equal(out.includes('ao menos'), false);
  assert.deepEqual(JSON.parse(out).today, { usd: 0 });
});

test('issue 171, parte F2, critério 5: enquanto o opencode trabalha, o status diz o modelo em andamento (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [`while (!fs.existsSync(process.env.HOME + '/.local/share/opencode/siga')) await sleep(20); ${EDIT_AND_DONE}`]);
  const id = await world.approved();
  await until(() => seenBy(world, id).length === 1);
  assert.ok(world.cli('status', id).out.includes(`agente em andamento: implementer, com ${MODEL}`));
  fs.writeFileSync(world.runPath(id, 'opencode', 'siga'), '');
  assertState(await world.settled(id), 'delivered');
});

test('issue 171, parte F2, critério 5: quem cai no meio do passo deixa "ao menos", e a retomada lê a resposta que ficou na saída, sem outra chamada (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [
    `ignore(); ${EDIT_COLOR} speak(); await answer('done', { summary: 'x' }); await sleep(60000);`,
  ]);
  const id = await world.approved();
  await until(() => {
    const file = stepFile(world, id, 'jsonl');
    return file !== undefined && fs.readFileSync(file, 'utf8').includes('ovenbird_answer');
  });
  kill(world.conductor());
  const interrupted = await world.settled(id);
  assert.equal(interrupted.reason, 'interrupted');
  assert.match(world.cli('status', id).out, /ao menos/);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(seenBy(world, id).length, 1);
  const after = await world.settled(id);
  assert.equal(after.usage_incomplete, false);
});

test('issue 171, parte F2, critério 5: o limite de US$ gasto pelo Claude barra o passo do opencode, antes de ele começar (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = new AgentWorld(t, {
    runtime: { ...RUNTIME, roles: { planner: RUNTIME.roles.planner, implementer: OC(MODEL) }, limits: { usd: 1, minutes: RUNTIME.limits.minutes } },
    steps: agentSteps(),
    script: { planner: ['spend(1.5); plan();'] },
  });
  fakeOpencode(world, [EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'cost_limit', 'implement');
  assert.deepEqual(seenBy(world, id), []);
});

test('issue 171, parte F2, critério 5: o limite de minutos gasto pelo Claude barra o passo do opencode, com o tempo já usado (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = new AgentWorld(t, {
    runtime: { ...RUNTIME, roles: { planner: RUNTIME.roles.planner, implementer: OC(MODEL) }, limits: { usd: RUNTIME.limits.usd, minutes: 0.05 } },
    steps: agentSteps(),
    script: { planner: ['plan(); await sleep(3000);'] },
  });
  fakeOpencode(world, [EDIT_AND_DONE]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'waiting', 'time_limit', 'implement');
  assert.equal(status.detail, 'os agentes já usaram o limite de 0.05 minutos');
  assert.deepEqual(seenBy(world, id), []);
});

test('issue 171, parte F2, critério 7: uma parada de crédito pago do Claude barra o passo do Claude, e a execução do opencode segue (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  // Uma parada gravada à mão, como `writeRun` em `tests/plan-limit.test.ts`: crédito pago vale para toda família.
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', 'parada');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles: {}, limits: { usd: 1, minutes: 1 }, login: world.path('.claude') }));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), `${JSON.stringify({ v: 1, seq: 1, at: '2026-01-01T10:00:00.000Z', type: 'paused', step: 'plan', reason: 'paid_credits', detail: 'x' })}\n`);
  const opencodeRun = await world.approved();
  assertState(await world.settled(opencodeRun), 'delivered');

  // Agora o implementador é o Claude: a mesma parada barra o passo dele, antes de chamá-lo.
  fs.writeFileSync(world.path('claude.json'), JSON.stringify({ ...RUNTIME, roles: { implementer: C('claude-opus-5-6') }, limits: { usd: RUNTIME.limits.usd, minutes: RUNTIME.limits.minutes } }));
  const claudeRun = await world.approved();
  const status = await world.settled(claudeRun);
  assertState(status, 'waiting', 'paid_credits', 'implement');
  const paused = eventsOf(world, claudeRun).find((event) => event.type === 'paused') as Ev | undefined;
  assert.equal(paused?.from_run, 'parada');
  assert.deepEqual(world.calls(claudeRun, 'implementer'), []);
});

test('issue 171, parte F2, critério 4: a cota gratuita pausa o passo com o modelo e a hora de volta, e a retomada continua a mesma conversa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [
    `${EDIT_COLOR} speak(); fail({ type: 'provider.free-limit', message: 'cota', retryAfterMs: 60000 }, 1798711200000); process.exit(1);`,
    `edit('src/color.ts', ${JSON.stringify('export const formatColor = () => "#0b0";\n')}); speak(); await answer('done', { summary: 'x' });`,
  ]);
  const id = await world.approved();
  const status = await world.settled(id);
  assertState(status, 'waiting', 'free_limit', 'implement');
  const paused = eventsOf(world, id).find((event) => event.type === 'paused') as Ev | undefined;
  assert.equal(paused?.model, MODEL);
  assert.equal(paused?.resets_at, new Date(1798711260000).toISOString());
  assert.ok(paused?.usage !== undefined);

  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  const starts = eventsOf(world, id).filter((event) => event.type === 'step_started' && event.step === 'implement');
  assert.equal(starts.length, 2);
  assert.deepEqual(starts.map((event) => event.visit), [1, 1]);
  assert.equal(starts[0]?.tree, starts[1]?.tree);
  assert.equal(starts[0]?.session, starts[1]?.session);
  const [first, second] = seenBy(world, id);
  assert.equal(first?.args.includes('--session'), false);
  assert.deepEqual(second?.args, opencodeArgs({ model: MODEL, session: 'ses_a1' }));
  assert.ok(second?.prompt.includes('O trabalho parou no meio e voltou agora'));
  assert.equal(second?.prompt.includes('em uma conversa que se perdeu'), false);
  assert.equal(second?.prompt.includes('# Ticket aprovado'), false);
  assert.ok(second?.prompt.includes(OPENCODE_TAIL));
});

test('issue 171, parte F2, critério 4: a recusa guardada entra no pedido seguinte, e o gasto da primeira parada fica no evento (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // As três primeiras chamadas terminam sem resposta: a primeira e os dois lembretes. A visita falha na terceira.
  const world = soloWorld(t, ['speak(0.25);', 'speak(0.25);', 'speak(0.25);', 'process.exit(1);', `${EDIT_COLOR} await answer('done', { summary: 'x' }); speak(0);`]);
  const id = await world.approved();
  assertState(await world.settled(id), 'failed', 'invalid_verdict', 'implement');
  assert.equal((implementFailure(world, id)?.usage as Ev).usd, 0.75);

  // A segunda visita morre sem dizer nada: a recusa da primeira não pode se perder com ela.
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'agent_broken', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  // O texto curto leva o motivo do último trecho que falou: a recusa que a visita falha deixou, e não o resumo das três.
  const [, , , fourth, fifth] = seenBy(world, id);
  assert.deepEqual([fourth?.args, fifth?.args], [opencodeArgs({ model: MODEL, session: 'ses_a1' }), opencodeArgs({ model: MODEL, session: 'ses_a1' })]);
  for (const call of [fourth, fifth]) {
    assert.ok(call?.prompt.includes(SEM));
    assert.equal(call?.prompt.includes(TRES), false);
    assert.equal(call?.prompt.includes('# Ticket aprovado'), false);
  }
});
