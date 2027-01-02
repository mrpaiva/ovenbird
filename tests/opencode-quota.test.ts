import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { quotaFacts, quotaStop } from '../src/run/plan-limit.ts';
import type { RoleRuntime } from '../src/run/runtime.ts';
import { findOnPath } from '../src/system/sandbox.ts';
import { AgentWorld, agent, flag, RUNTIME } from './agents.ts';
import { assertState, FIXED, PROOF_RUNTIME, ProofWorld } from './proofs.ts';
import { approval } from './tickets.ts';
import { person, script, until, type World } from './world.ts';

// Os casos deste arquivo abrem a caixa: a pausa da cota, o `resume` e a fila passam pelo `bwrap` de verdade, com o opencode de
// mentira de `tests/fake-opencode.mjs`. Numa máquina sem o namespace, eles pulam com o motivo escrito. Para rodar tudo:
// `npm run limitado -- node --test tests/opencode-quota.test.ts` numa máquina com bwrap.
const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';

const MODEL = 'opencode/deepseek-v4.1-flash-free';
const OC = (model: string): RoleRuntime => ({ program: 'opencode', model });
const COLOR = 'export const formatColor = () => "#0af";\n';
const EDIT_AND_DONE = `edit('src/color.ts', ${JSON.stringify(COLOR)}); await answer('done', { summary: 'troquei a cor' }); speak(0);`;
const EDIT_TOTAL_AND_DONE = `edit('src/total.mjs', ${JSON.stringify(FIXED)}); await answer('done', { summary: 'mudei a comparação' }); speak(0);`;
/** O opencode de mentira some do roteiro com esta falha: a cota volta às 00:01 de 2099, que ainda não chegou. */
const FAIL_2099 = `fail({ type: 'provider.free-limit', message: 'cota', retryAfterMs: 60000 }, 4070908800000); process.exit(1);`;
const RESETS_2099 = '2099-01-01T00:01:00.000Z';

type Ev = Record<string, any>;
const eventsOf = (world: World, id: string): Ev[] => world.events(id) as unknown as Ev[];
/** Cada pausa: o passo, o motivo, o detalhe, o modelo, a execução de onde veio e a hora da volta. */
const pausesOf = (world: World, id: string): unknown[][] => eventsOf(world, id).flatMap((event) =>
  (event.type === 'paused' ? [[event.step, event.reason, event.detail, event.model, event.from_run, event.resets_at]] : []));
const visits = (world: World, id: string, step: string): number[] => eventsOf(world, id).flatMap((event) =>
  (event.type === 'step_started' && event.step === step ? [event.visit] : []));

/** As conversas que o opencode de mentira recebeu, na ordem em que chegaram. */
type Seen = { args: string[]; prompt: string };
function seenBy(world: World, id: string): Seen[] {
  const dir = world.runPath(id, 'opencode', 'seen');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Seen);
}

/** Uma execução escrita à mão: `runtime.json` com o login, quando há, e os eventos em linhas. */
function writeRun(home: string, id: string, login: string | undefined, lines: string[]): void {
  const dir = path.join(home, '.local', 'state', 'ovenbird', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  if (login !== undefined) fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles: {}, limits: { usd: 1, minutes: 1 }, login }));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), lines.map((line) => `${line}\n`).join(''));
}
const at = (minutes: number): string => new Date(Date.UTC(2026, 0, 1, 10, minutes)).toISOString();
const line = (seq: number, minutes: number, body: EventBody): string => JSON.stringify({ v: 1, seq, at: at(minutes), ...body });
/** A pausa `free_limit` de um modelo, como a escreve o passo do opencode. */
const free = (model: string, extra: Partial<EventBody> = {}): EventBody =>
  ({ type: 'paused', step: 'implement', reason: 'free_limit', detail: 'cota', model, ...extra }) as EventBody;

function fakeOpencode(world: AgentWorld, lines: string[], models: string[] = [MODEL]): void {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-opencode.mjs'), 'utf8');
  const file = world.path('bin/opencode');
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, source.replace('const SCRIPT = [];', () => `const SCRIPT = ${JSON.stringify(lines)};`).replace('const MODELS = [];', () => `const MODELS = ${JSON.stringify(models)};`), { mode: 0o755 });
}

/** Um mundo em que só o implementador escreve, com o opencode no lugar dele: aprova, implementa, prova e entrega. */
function soloWorld(t: TestContext, lines: string[]): AgentWorld {
  const world = new AgentWorld(t, {
    runtime: { ...RUNTIME, roles: { implementer: OC(MODEL) } },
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

test('issue 171, parte G, critério 1: a cota que acabou numa execução pausa as outras antes de o opencode abrir, com o modelo e a hora de volta (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, roles: { planner: RUNTIME.roles.planner, implementer: OC(MODEL) } }, script: { planner: ['spend(0.5); plan();'] } });
  fakeOpencode(world, [FAIL_2099]);
  // A execução A bate na cota de verdade.
  const a = await world.approved();
  assertState(await world.settled(a), 'waiting', 'free_limit', 'implement');
  assert.equal(seenBy(world, a).length, 1);

  // A execução B planeja, e pausa antes de chamar o opencode: nada é cobrado pela visita, e o opencode não abre.
  const b = await world.approved();
  const status = await world.settled(b);
  assertState(status, 'waiting', 'free_limit', 'implement');
  assert.equal(status.usage.usd, 0.5);
  assert.deepEqual(pausesOf(world, b), [['implement', 'free_limit', `a cota gratuita do opencode acabou na execução ${a}`, MODEL, a, RESETS_2099]]);
  assert.equal(eventsOf(world, b).find((event) => event.type === 'paused')?.usage, undefined);
  assert.deepEqual(visits(world, b, 'implement'), []);
  assert.deepEqual(seenBy(world, b), []);
  assert.equal(fs.existsSync(world.runPath(b, 'opencode')), false);
});

test('issue 171, parte G, critério 1: uma parada de outro login pausa a execução do mesmo jeito, sem abrir o opencode (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  writeRun(world.home, 'parada', '/outro', [line(1, 0, free(MODEL))]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'free_limit', 'implement');
  assert.deepEqual(pausesOf(world, id), [['implement', 'free_limit', 'a cota gratuita do opencode acabou na execução parada', MODEL, 'parada', undefined]]);
  assert.deepEqual(seenBy(world, id), []);
});

test('issue 171, parte G, critério 1: quem esperou uma vaga de agente confere a cota outra vez, devolve a vaga e pausa sem abrir o opencode (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  const totals = world.path('.config/ovenbird/machine.json');
  fs.mkdirSync(path.dirname(totals), { recursive: true });
  fs.writeFileSync(totals, JSON.stringify({ version: 1, slots: { agent: 1, proof: 1 } }));
  const slots = world.path('.local/state/ovenbird/slots/agent');
  fs.mkdirSync(slots, { recursive: true });
  const entry = path.join(slots, '000000001-outra1');
  const holder = spawn('flock', ['-o', entry, 'sleep', '300'], { stdio: 'ignore', detached: true });
  const release = (): void => {
    try {
      process.kill(-holder.pid!, 'SIGKILL');
    } catch {
      // Já foi encerrado.
    }
  };
  t.after(release);
  await until(() => fs.existsSync(entry) && spawnSync('flock', ['-n', entry, 'true']).status === 1);

  const id = await world.approved();
  await until(() => world.events(id).at(-1)?.type === 'queued');
  // A cota acaba agora, com a execução já na fila: a primeira conferência não tinha como ver.
  writeRun(world.home, 'parada', world.path('.claude'), [line(1, 0, free(MODEL))]);
  release();
  await world.settled(id);
  assert.deepEqual(world.events(id).slice(-3).map(({ type }) => type), ['queued', 'slot_granted', 'paused']);
  assert.deepEqual(pausesOf(world, id), [['implement', 'free_limit', 'a cota gratuita do opencode acabou na execução parada', MODEL, 'parada', undefined]]);
  assert.deepEqual(seenBy(world, id), []);
  assert.deepEqual(fs.readdirSync(slots).filter((name) => name.endsWith(id)), []);
});

test('issue 171, parte G, critério 2: a cota sem hora de volta vale só para o modelo dela, e uma hora já passada não pausa (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [EDIT_AND_DONE]);
  writeRun(world.home, 'parada', undefined, [line(1, 0, free('opencode/big-pickle'))]);
  writeRun(world.home, 'outraa', undefined, [line(1, 0, free(MODEL, { resets_at: '2026-01-01T11:00:00.000Z' }))]);
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(pausesOf(world, id), []);
  assert.equal(seenBy(world, id).length, 1);
});

test('issue 171, parte G, critério 3: o resume tenta uma vez, a cota volta a bater com outra hora, e a execução seguinte passa depois da resposta do modelo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = soloWorld(t, [FAIL_2099, EDIT_AND_DONE]);
  // A: a cota do modelo acabou, sem hora de volta.
  writeRun(world.home, 'parada', world.path('.claude'), [line(1, 0, free(MODEL))]);
  // B: pausa por causa de A, a pessoa retoma, e o opencode bate na cota de novo, com a hora de 2099.
  const b = await world.approved();
  await world.settled(b);
  assert.deepEqual(pausesOf(world, b), [['implement', 'free_limit', 'a cota gratuita do opencode acabou na execução parada', MODEL, 'parada', undefined]]);
  assert.equal(world.cli('resume', b).code, 0);
  assertState(await world.settled(b), 'waiting', 'free_limit', 'implement');
  const second = pausesOf(world, b)[1];
  assert.deepEqual([second?.[1], second?.[3], second?.[4], second?.[5]], ['free_limit', MODEL, undefined, RESETS_2099]);
  assert.equal(seenBy(world, b).length, 1);

  // O segundo `resume` responde: B chega a delivered, com as duas visitas do implementador.
  assert.equal(world.cli('resume', b).code, 0);
  assertState(await world.settled(b), 'delivered');
  assert.deepEqual(visits(world, b, 'implement'), [1, 1]);

  // C começa depois que B respondeu: a resposta do modelo libera a parada de A, e C passa sem pausa.
  fakeOpencode(world, [EDIT_AND_DONE]);
  const c = await world.approved();
  assert.equal((await world.settled(c)).state, 'delivered');
  assert.deepEqual(pausesOf(world, c), []);
});

test('issue 171, parte G, critério 2: a parada da própria execução não a pausa na visita seguinte, mesmo que a anterior não tenha fechado uma fala (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // Sem `speak`, a visita responde, mas o modelo não conta como quem respondeu: a parada da cota continua sendo a mais recente.
  const world = soloWorld(t, [FAIL_2099, `await answer('blocked', { failure: 'sem-saida', summary: 'não deu', stop: { tried: ['procurei'] } });`, EDIT_AND_DONE]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'free_limit', 'implement');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'waiting', undefined, 'ask');
  assert.equal(world.cli('answer', id, 'continue').code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(pausesOf(world, id).length, 1);
  assert.equal(seenBy(world, id).length, 3);
});

test('issue 171, parte G, critério 4: a cota do opencode não pausa o Claude, e o testador, o planejador e o revisor das outras começam (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const world = new ProofWorld(t, {
    project: { review: true },
    runtime: { ...PROOF_RUNTIME, roles: { ...PROOF_RUNTIME.roles, implementer: OC(MODEL) } },
  });
  fakeOpencode(world, [`while (!fs.existsSync(process.env.HOME + '/.local/share/opencode/siga')) await sleep(20); ${EDIT_TOTAL_AND_DONE}`]);
  writeRun(world.home, 'parada', world.path('.claude'), [line(1, 0, free(MODEL))]);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', 'free_limit', 'implement');
  // Só o implementador pausou: o pedido mínimo saiu para os modelos do Claude, e o testador e o planejador começaram.
  assert.deepEqual(pausesOf(world, id).map((pause) => pause[0]), ['implement']);
  assert.deepEqual(world.calls(id, 'tester').length, 1);
  assert.deepEqual(world.calls(id, 'planner').length, 1);
  assert.deepEqual(world.calls(id, 'reviewer').length, 0);
  assert.deepEqual(world.calls(id, 'probe').map((call) => flag(call, '--model')).sort(), ['forte', 'olhador', 'provador']);

  // A cota acabou para quem pausou; o `resume` abre o opencode, que espera o sinal para responder.
  assert.equal(world.cli('resume', id).code, 0);
  await until(() => seenBy(world, id).length === 1);
  const last = world.events(id).at(-1)!;
  // Outra execução bate na mesma cota no instante do último evento: a visita que começou antes dela não a encerra.
  const stop = { v: 1, seq: 1, at: last.at, type: 'paused', step: 'implement', reason: 'free_limit', detail: 'cota', model: MODEL };
  writeRun(world.home, 'outraa', world.path('.claude'), [JSON.stringify(stop)]);
  fs.writeFileSync(world.runPath(id, 'opencode', 'siga'), '');
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.calls(id, 'reviewer').length, 1);
  const facts = [quotaFacts(id, world.events(id)), quotaFacts('outraa', [stop as unknown as RunEvent])];
  assert.equal(quotaStop(facts, MODEL, new Date(last.at), id)?.run, 'outraa');
});

test('issue 171, parte G, critério 4: com o opencode como primeiro agente, a cota de um modelo do Claude na mesma conta o tira do pedido mínimo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  // O planejador é alcançável no fluxo: a falha da prova o leva ao passo de planejar. O opencode é o primeiro agente.
  const steps = {
    approve: approval({ approved: 'implement' }),
    implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
    prove: script('prove', { passed: 'delivered', failed: 'plan' }),
    plan: agent('planner', { planned: 'implement', product_question: 'ask' }),
    ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
  };
  const planner = RUNTIME.roles.planner.model;
  const barrado = new AgentWorld(t, { runtime: { ...RUNTIME, roles: { planner: RUNTIME.roles.planner, implementer: OC(MODEL) } }, steps });
  fakeOpencode(barrado, [EDIT_AND_DONE]);
  writeRun(barrado.home, 'parada', barrado.path('.claude'), [line(1, 0, { type: 'paused', step: 'implement', reason: 'usage_limit', detail: 'd', model: planner })]);
  const id = await barrado.approved();
  assert.equal((await barrado.settled(id)).state, 'delivered');
  assert.deepEqual(eventsOf(barrado, id).filter((event) => event.type === 'probing'), []);

  const livre = new AgentWorld(t, { runtime: { ...RUNTIME, roles: { planner: RUNTIME.roles.planner, implementer: OC(MODEL) } }, steps });
  fakeOpencode(livre, [EDIT_AND_DONE]);
  const other = await livre.approved();
  assert.equal((await livre.settled(other)).state, 'delivered');
  assert.deepEqual(flag(livre.calls(other, 'probe')[0]!, '--model'), planner);
});
