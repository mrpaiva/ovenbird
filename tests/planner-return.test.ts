// Quando o planejador é chamado de novo, continua a conversa do plano anterior (issue 30, S1).
//
// Os testes com `AgentWorld` abrem a caixa dos comandos (`bwrap`) e rodam o Claude de mentira: não rodam dentro da caixa da
// prova. Para rodar: `node --test tests/planner-return.test.ts`. Os que não abrem caixa (`agentArgs`, `roles/comum.md`) rodam em qualquer lugar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { type TestContext, test } from 'node:test';
import { agentArgs, probeArgs } from '../src/agent/claude.ts';
import { agent, agentSteps, AgentWorld, type Seen, EDIT, finished, flag, RUNTIME, spentOut } from './agents.ts';
import { DeliveryWorld, movingSteps } from './deliveries.ts';
import { assertState, done, proof, ProofWorld, review, SOURCE, sees, write } from './proofs.ts';
import { kill, until } from './world.ts';

const LIST = 'Arquivos que mudaram desde o começo desta conversa';
const STOP = `{ reason: 'missing', tried: ['procurei no projeto'] }`;
const PLAN = (reason: string): string => `plan({ reason: '${reason}' });`;

/** Os arquivos da lista de quem volta, ou `null` se o pedido não a traz. `nenhum` vira uma lista vazia. */
function changedList(prompt: string): string[] | null {
  const start = prompt.indexOf(`# ${LIST}`);
  if (start === -1) return null;
  const rest = prompt.slice(start + 2 + LIST.length);
  const end = rest.search(/\n# /);
  const body = end === -1 ? rest : rest.slice(0, end);
  return [...body.matchAll(/^- (.+)$/gm)].map((match) => match[1]!);
}

/** Responde à pergunta da pessoa e espera a execução parar de novo. */
async function answer(world: AgentWorld, id: string, ...args: string[]): Promise<void> {
  const { code, err } = world.cli('answer', id, ...args);
  if (code !== 0) throw new Error(err);
  await world.settled(id);
}

/** Recua a hora da última escrita de cada trecho do planejador, como se a conversa tivesse parado esses segundos. */
function age(world: AgentWorld, id: string, seconds: number): void {
  const dir = world.runPath(id, 'logs');
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('-plan.jsonl'))) {
    const file = path.join(dir, name);
    const time = fs.statSync(file).mtimeMs / 1000 - seconds;
    fs.utimesSync(file, time, time);
  }
}

/** Um planejador que volta duas vezes: o implementador para em duas visitas, e o terceiro plano sai. */
function blockedTwice(world: AgentWorld): void {
  world.claude({
    planner: [`speak('um'); spend(1); ${PLAN('primeiro')}`, `speak('dois'); spend(1); ${PLAN('segundo')}`, `speak('tres'); spend(1); ${PLAN('terceiro')}`],
    implementer: [
      `${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`,
      `fs.writeFileSync('src/color.ts', 'export const formatColor = () => "#036";\\n'); fs.writeFileSync('src/novo.txt', 'x\\n'); answer('blocked', { summary: 'y', failure: 'b', stop: { tried: ['t'] } });`,
      `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`,
    ],
  });
}

test('issue 30, critério 1: depois de duas paradas, o planejador continua a conversa, com a lista e o gasto de cada volta', async (t) => {
  const world = new AgentWorld(t);
  blockedTwice(world);
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second, third] = world.calls(id, 'planner');
  assert.equal(world.calls(id, 'planner').length, 3);
  assert.equal(flag(first!, '--resume'), undefined);
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(flag(third!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual([first, second, third].map((call) => flag(call!, '--autocompact') + ' ' + flag(call!, '--max-budget-usd')), ['1M 5', '1M 4', '1M 3']);
  assert.deepEqual(changedList(second!.prompt), ['src/color.ts']);
  assert.deepEqual(changedList(third!.prompt), ['src/color.ts', 'src/novo.txt']);
  assert.doesNotMatch(third!.prompt, /# Ticket aprovado/);
  assert.equal(world.status(id).usage.usd, 3);
  // O testador, o implementador e o revisor abrem outra conversa a cada visita.
  const implementers = world.calls(id, 'implementer');
  assert.equal(implementers.length, 3);
  assert.ok(implementers.every((call) => flag(call, '--resume') === undefined));
  assert.equal(new Set(implementers.map((call) => flag(call, '--session-id'))).size, 3);
});

test('issue 30, critério 1: uma pergunta do planejador respondida pela pessoa segue na mesma conversa, com a resposta e sem arquivos mudados', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('pergunta'); answer('product_question', { summary: 'qual cor?', stop: ${STOP} });`, `speak('de novo'); ${PLAN('com a resposta')}`],
  });
  const id = await world.approved();
  await world.settled(id);
  await answer(world, id, 'continue', 'azul, igual ao do menu');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(second!.prompt), []);
  assert.match(second!.prompt, /azul, igual ao do menu/);
});

test('issue 30, critério 4: a conversa parada 3300 s abre outra, com o texto inteiro', async (t) => {
  const world = new AgentWorld(t);
  world.claude({ planner: [`speak('pergunta'); answer('product_question', { summary: 'qual cor?', stop: ${STOP} });`, `speak('de novo'); ${PLAN('nova')}`] });
  const id = await world.approved();
  await world.settled(id);
  age(world, id, 3300);
  await answer(world, id, 'continue', 'azul');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), undefined);
  assert.notEqual(flag(second!, '--session-id'), flag(first!, '--session-id'));
  assert.match(second!.prompt, /# Ticket aprovado/);
  assert.equal(changedList(second!.prompt), null);
});

test('issue 30, critério 4: uma conversa que sumiu do disco abre outra, com o texto inteiro', async (t) => {
  const world = new AgentWorld(t);
  world.claude({ planner: [`speak('pergunta'); answer('product_question', { summary: 'qual cor?', stop: ${STOP} });`, `speak('de novo'); ${PLAN('nova')}`] });
  const id = await world.approved();
  await world.settled(id);
  fs.rmSync(world.runPath(id, 'sessions/-work'), { recursive: true });
  await answer(world, id, 'continue', 'azul');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), undefined);
  assert.notEqual(flag(second!, '--session-id'), flag(first!, '--session-id'));
  assert.match(second!.prompt, /# Ticket aprovado/);
});

test('issue 30, critério 4: a conversa parada 3000 s continua', async (t) => {
  const world = new AgentWorld(t);
  world.claude({ planner: [`speak('pergunta'); answer('product_question', { summary: 'qual cor?', stop: ${STOP} });`, `speak('de novo'); ${PLAN('nova')}`] });
  const id = await world.approved();
  await world.settled(id);
  age(world, id, 3000);
  await answer(world, id, 'continue', 'azul');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(second!.prompt), []);
});

test('issue 30, critério 7: o planejador que não chegou a falar, numa visita parada, volta com a lista do que mudou na pasta agora', async (t) => {
  const world = new ProofWorld(t, {
    script: {
      planner: [`speak('um'); ${PLAN('primeiro')}`, `spend(0.5); end({ subtype: 'error_max_budget_usd', is_error: true });`, `speak('tres'); ${PLAN('terceiro')}`],
      implementer: [`${write(WRONG)} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, done()],
    },
  });
  const id = await world.approved();
  // A visita para com o gasto do planejador; a pessoa muda um arquivo na pasta antes de mandar seguir.
  await world.settled(id);
  fs.writeFileSync(world.runPath(id, 'worktree-1', 'src', 'c.txt'), '9\n');
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, , third] = world.calls(id, 'planner');
  assert.equal(flag(third!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(third!.prompt)?.sort(), ['src/c.txt', 'src/total.mjs']);
  // O conteúdo também é o de agora, e não o do começo da visita: o arquivo novo está nele.
  const shown = third!.prompt.split('# O que já mudou na pasta de trabalho')[1] ?? '';
  assert.match(shown.split(/\n# /)[0]!, /src\/c\.txt/);
});

test('issue 30, critério 5: uma conversa que o programa resumiu não continua, e o planejador abre outra', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [
      `speak('um'); ${PLAN('primeiro')}`,
      `say({ type: 'system', subtype: 'compact_boundary' }); speak('dois'); ${PLAN('segundo')}`,
      `speak('tres'); ${PLAN('terceiro')}`,
    ],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `answer('blocked', { summary: 'y', failure: 'b', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second, third] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(flag(third!, '--resume'), undefined);
});

test('issue 30, critério 6: só o planejador ganha --autocompact 1M, nova ou retomada; o probe não', () => {
  const workers = ['planner', 'tester', 'implementer', 'reviewer', 'writer', 'reader'] as const;
  for (const resume of [false, true]) {
    for (const worker of workers) {
      const args = agentArgs({ worker, model: 'm', effort: 'low', usd: 1, session: 's', resume });
      const has = args.some((arg, i) => arg === '--autocompact' && args[i + 1] === '1M');
      assert.equal(has, worker === 'planner', `${worker}, resume ${resume}`);
    }
  }
  assert.equal(probeArgs('m', 1).includes('--autocompact'), false);
});

test('issue 30, critério 9: roles/comum.md tem os sete títulos de hoje, sem parte nova', () => {
  const text = fs.readFileSync(path.join(import.meta.dirname, '..', 'roles', 'comum.md'), 'utf8');
  const titles = text.split('\n').filter((line) => line.startsWith('# ')).map((line) => line.slice(2));
  assert.deepEqual(titles, ['Para todos', 'Ao continuar', 'Depois de uma resposta recusada', 'Quando a conversa se perdeu', 'Quando não há plano', 'Quando a mudança é grande demais', 'Ao revisar o plano']);
});

// --- Casos de borda: o que o programa escreve, o que a pessoa muda e o que a volta confere. ---

const WRONG = SOURCE.replace(': 15', ': 14');
const BETTER = 'export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n';
const NEGATIVE = [sees('m.frete(-1)', '../../src/total.mjs'), '0', { criterion: '1', text: 'total negativo é cobrado', at: 'src/total.mjs:1' }];
const OLD_PARTS = ['Para todos', 'Ao continuar', 'Depois de uma resposta recusada', 'Quando a conversa se perdeu', 'Ao revisar o plano', 'Quando não há plano', 'Quando a mudança é grande demais'];

/** Confere que a segunda chamada abre outra conversa, com o texto inteiro, e que a primeira não é a mesma. */
function opensNew(first: Seen, second: Seen): void {
  assert.equal(flag(second, '--resume'), undefined);
  assert.notEqual(flag(second, '--session-id'), flag(first, '--session-id'));
  assert.match(second.prompt, /# Ticket aprovado/);
  assert.equal(changedList(second.prompt), null);
}

/** Muda o `step_started` de `plan` no diário, com a execução parada. */
function editPlanStart(world: AgentWorld, id: string, change: (event: Record<string, any>) => void): void {
  const file = world.runPath(id, 'events.jsonl');
  const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, any>);
  change(lines.findLast((event) => event.type === 'step_started' && event.step === 'plan')!);
  fs.writeFileSync(file, lines.map((event) => JSON.stringify(event)).join('\n') + '\n');
}

/** O texto de cada trecho do planejador que ficou em `logs`. */
function planLogs(world: AgentWorld, id: string): string {
  const dir = world.runPath(id, 'logs');
  return fs.readdirSync(dir).filter((name) => name.endsWith('-plan.jsonl')).map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n');
}

/** Um planejador que pergunta, a pessoa responde depois: a execução fica parada na pergunta. */
async function asked(world: AgentWorld): Promise<string> {
  world.claude({
    planner: [`speak('pergunta'); answer('product_question', { summary: 'qual cor?', stop: ${STOP} });`, `speak('de novo'); ${PLAN('nova')}`],
    implementer: [`${EDIT} answer('done', { summary: 'troquei a cor' });`],
  });
  const id = await world.approved();
  await world.settled(id);
  return id;
}

test('issue 30, critério 2: a lista diz `nenhum` quando a pasta não mudou, e traz o que sumiu e o que nasceu em outra parada do implementador', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); spend(1); ${PLAN('primeiro')}`, `speak('dois'); spend(1); ${PLAN('segundo')}`, `speak('tres'); spend(1); ${PLAN('terceiro')}`],
    implementer: [
      `answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`,
      `fs.rmSync('src/color.ts'); fs.writeFileSync('src/novo.txt', 'x\\n'); answer('blocked', { summary: 'y', failure: 'b', stop: { tried: ['t'] } });`,
      `${EDIT} answer('done', { summary: 'ok' });`,
    ],
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second, third] = world.calls(id, 'planner');
  assert.match(second!.prompt, /Você volta a planejar, na mesma conversa\./);
  assert.match(second!.prompt, new RegExp(`# ${LIST}\\s+nenhum`));
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(third!.prompt)?.sort(), ['src/color.ts', 'src/novo.txt']);
  assert.equal(flag(third!, '--resume'), flag(first!, '--session-id'));
});

test('issue 30, critério 8: o planejador recebe o que sobrou do limite, e o gasto de cada volta soma', async (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, limits: { usd: 4.1, minutes: 60 } } });
  world.claude({
    planner: [`speak('um'); spend(3.1); ${PLAN('primeiro')}`, `speak('dois'); spend(1.65); ${PLAN('segundo')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`],
  });
  const id = await world.approved();
  await world.settled(id);
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(first!, '--max-budget-usd'), '4.1');
  assert.equal(flag(second!, '--max-budget-usd'), '1');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(finished(world, id, 'plan')[1].usage.usd, 1.65);
});

test('issue 30, critério 3: um defeito da revisão volta ao planejador, que continua a conversa com o programa do defeito', async (t) => {
  const world = new ProofWorld(t, {
    project: { review: true },
    script: { planner: [`speak('um'); plan();`, `speak('dois'); plan();`], implementer: [done(), done(BETTER)], reviewer: [review([NEGATIVE]), review()] },
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(second!.prompt), ['src/total.mjs']);
  assert.match(second!.prompt, /r1-1: node \.ovenbird\/review\/1\.mjs/);
  assert.doesNotMatch(second!.prompt, /# Ticket aprovado/);
  assert.doesNotMatch(second!.prompt, /# Plano anterior, a revisar/);
});

test('issue 30, critério 3: uma prova que volta a falhar depois de recheck com texto da pessoa chega ao planejador na mesma conversa', async (t) => {
  const world = new ProofWorld(t, {
    script: {
      tester: [proof({ 'case-1': [sees("m.frete(100) + (process.stdout.write('impresso-pelo-teste') ? '' : '')"), '0'] })],
      planner: [`speak('um'); plan();`, `speak('dois'); plan();`],
      implementer: [`${write(WRONG)} answer('contradiction', { summary: 'x', stop: ${STOP} });`, done()],
    },
  });
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', undefined, 'ask_work');
  await world.answer(id, 'recheck', 'confira o frete de 100');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.match(second!.prompt, /confira o frete de 100/);
  assert.match(second!.prompt, /impresso-pelo-teste/);
});

test('issue 30, critério 4: uma pergunta respondida depois de a conversa sumir dos logs abre outra conversa', async (t) => {
  const world = new AgentWorld(t);
  const id = await asked(world);
  for (const name of fs.readdirSync(world.runPath(id, 'logs')).filter((file) => file.endsWith('-plan.jsonl'))) fs.rmSync(world.runPath(id, 'logs', name));
  await answer(world, id, 'continue', 'azul');
  const [first, second] = world.calls(id, 'planner');
  opensNew(first!, second!);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.events(id).some((event) => event.type === 'failed'), false);
});

test('issue 30, critério 4: a saída de só um dos trechos que sumiu também abre outra conversa', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `speak('dois'); answer('product_question', { summary: 'qual cor?', stop: ${STOP} });`, `speak('tres'); ${PLAN('terceiro')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await world.settled(id);
  const outputs = fs.readdirSync(world.runPath(id, 'logs')).filter((file) => file.endsWith('-plan.jsonl')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  assert.equal(outputs.length, 2);
  fs.rmSync(world.runPath(id, 'logs', outputs[0]!));
  await answer(world, id, 'continue', 'azul');
  const [first, second, third] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  opensNew(first!, third!);
});

test('issue 30, critério 1: num fluxo com dois passos de planejador, o segundo continua a conversa do primeiro', async (t) => {
  const world = new AgentWorld(t, {
    steps: agentSteps({
      implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'replan', no_change: 'replan', exhausted: 'ask' }, { max_visits: 3 }),
      replan: agent('planner', { planned: 'implement', product_question: 'ask' }),
    }),
  });
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `speak('dois'); ${PLAN('segundo')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(finished(world, id, 'replan').length, 1);
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(second!.prompt), ['src/color.ts']);
});

test('issue 30, critério 4: uma tree que não confere com a cópia, ou que falta, abre outra conversa', async (t) => {
  for (const change of [(event: Record<string, any>) => (event.tree = 'f'.repeat(40)), (event: Record<string, any>) => delete event.tree]) {
    const world = new AgentWorld(t);
    const id = await asked(world);
    editPlanStart(world, id, change);
    await answer(world, id, 'continue', 'azul');
    const [first, second] = world.calls(id, 'planner');
    opensNew(first!, second!);
    assert.equal((await world.settled(id)).state, 'delivered');
    assert.equal(world.events(id).some((event) => event.type === 'failed'), false);
  }
});

test('issue 30, critério 4: um plano refeito por prova nova abre outra conversa, com o texto inteiro', async (t) => {
  const world = new ProofWorld(t, {
    script: {
      tester: [proof(), proof()],
      planner: [`speak('um'); plan();`, `speak('dois'); plan();`],
      implementer: [`${write(WRONG)} answer('contradiction', { summary: 'x', stop: ${STOP} });`, done()],
    },
  });
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', undefined, 'ask_work');
  await world.answer(id, 'redo_proof', 'a prova esqueceu o frete de 100');
  const [first, second] = world.calls(id, 'planner');
  opensNew(first!, second!);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('issue 30, critério 4: quem espera uma vaga abre outra conversa se a espera passou de 55 minutos', async (t) => {
  const world = new AgentWorld(t);
  const totals = world.path('.config/ovenbird/machine.json');
  fs.mkdirSync(path.dirname(totals), { recursive: true });
  fs.writeFileSync(totals, JSON.stringify({ version: 1, slots: { agent: 1, proof: 1 } }));
  const id = await asked(world);
  const slots = world.path('.local/state/ovenbird/slots/agent');
  fs.mkdirSync(slots, { recursive: true });
  const entry = path.join(slots, '000000001-outra1');
  const holder = spawn('flock', ['-o', entry, 'sleep', '300'], { stdio: 'ignore', detached: true });
  const free = (): void => {
    try {
      process.kill(-holder.pid!, 'SIGKILL');
    } catch {
      // Já foi encerrado.
    }
  };
  t.after(free);
  await until(() => fs.existsSync(entry) && spawnSync('flock', ['-n', entry, 'true']).status === 1);
  // A vaga só é segurada depois da pergunta: a decisão tem de ser tomada com ela na mão.
  assert.equal(world.cli('answer', id, 'continue', 'azul').code, 0);
  await until(() => world.events(id).at(-1)?.type === 'queued');
  age(world, id, 3300);
  free();
  await world.settled(id);
  const [first, second] = world.calls(id, 'planner');
  opensNew(first!, second!);
  assert.ok(world.events(id).some((event) => event.type === 'slot_granted'));
});

/** A árvore do começo da visita interrompida não pode mais ser lida: a conversa nova parte da pasta como está agora. */
async function lostTree(t: TestContext, aged: boolean): Promise<void> {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, spentOut, `speak('tres'); ${PLAN('terceiro')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await world.settled(id);
  const tree = world.events(id).findLast((event): event is typeof event & { tree: string } => event.type === 'step_started' && event.step === 'plan')!.tree;
  fs.rmSync(world.runPath(id, 'objects', tree.slice(0, 2), tree.slice(2)));
  fs.writeFileSync(world.runPath(id, 'worktree-1', 'src', 'c.txt'), '9\n');
  if (aged) age(world, id, 3300);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, , third] = world.calls(id, 'planner');
  opensNew(first!, third!);
  assert.match(third!.prompt, /em uma conversa que se perdeu/);
  assert.match(third!.prompt, /# O que já mudou na pasta de trabalho[\s\S]*src\/c\.txt/);
  const last = world.events(id).findLast((event) => event.type === 'step_started' && event.step === 'plan') as { tree?: string };
  assert.notEqual(last.tree, tree);
  assert.equal(world.events(id).some((event) => event.type === 'failed'), false);
}

test('issue 30, critério 4: numa visita interrompida, a árvore que não pode ser lida abre outra conversa (conversa viva)', async (t) => {
  await lostTree(t, false);
});

test('issue 30, critério 4: numa visita interrompida, a árvore que não pode ser lida abre outra conversa (saída de 3300 s)', async (t) => {
  await lostTree(t, true);
});

test('issue 30, critério 4: uma execução com a base que mudou abre outra conversa do planejador depois da prova que falhou', async (t) => {
  const priced = (test: string): string => `import { GRATIS } from './gratis.mjs';\n\n\n\nexport const frete = (total) => (total ${test} 100 ? GRATIS : 15);\n`;
  const world = new DeliveryWorld(t, {
    steps: movingSteps(), files: { 'src/total.mjs': priced('>'), 'src/gratis.mjs': 'export const GRATIS = 0;\n' },
    script: { tester: [proof()], planner: ['speak(\'um\'); plan();', 'speak(\'dois\'); plan();'], implementer: [done(priced('>=')), done(priced('>=').replace('GRATIS :', '0 :'))] },
  });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'src/gratis.mjs': 'export const GRATIS = 1;\n' });
  world.approve(id);
  await world.settled(id);
  const verdicts = world.verdicts(id);
  assert.ok(verdicts.includes('prove failed'), verdicts.join(', '));
  const [first, second] = world.calls(id, 'planner');
  opensNew(first!, second!);
});

test('issue 30, critério 7: uma visita parada que já falou, com o gasto acabado, volta na mesma conversa com o Ao continuar', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `speak('dois'); ${spentOut}`, `speak('tres'); ${PLAN('terceiro')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await world.settled(id);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second, third] = world.calls(id, 'planner');
  assert.equal(flag(third!, '--resume'), flag(first!, '--session-id'));
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(changedList(third!.prompt), null);
  assert.match(third!.prompt, /O trabalho parou no meio e voltou agora/);
});

test('issue 30, critério 7: a visita parada, com a conversa vencida (3300 s), abre outra conversa', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `speak('dois'); ${spentOut}`, `speak('tres'); ${PLAN('terceiro')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await world.settled(id);
  age(world, id, 3300);
  assert.equal(world.cli('resume', id).code, 0);
  await world.settled(id);
  const [first, , third] = world.calls(id, 'planner');
  opensNew(first!, third!);
  assert.match(third!.prompt, /em uma conversa que se perdeu/);
});

test('issue 30, critério 7: quando o condutor cai numa visita falando, a volta segue a conversa, e a seguinte abre outra com o total ao menos', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `speak('dois'); await sleep(60000);`, `speak('tres'); ${PLAN('terceiro')}`, `speak('quatro'); ${PLAN('quarto')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('blocked', { summary: 'y', failure: 'b', stop: { tried: ['t'] } });`, `answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await until(() => planLogs(world, id).includes('"dois"'));
  kill(world.conductor());
  await until(() => world.boxed().length === 0, 5);
  assert.equal((await world.settled(id)).reason, 'interrupted');
  assert.equal(world.cli('resume', id).code, 0);
  await world.settled(id);
  const [first, second, third, fourth] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(flag(third!, '--resume'), flag(first!, '--session-id'));
  assert.match(third!.prompt, /O trabalho parou no meio e voltou agora/);
  opensNew(first!, fourth!);
  assert.equal(world.status(id).usage_incomplete, true);
  assert.match(world.cli('status', id).out, /ao menos US\$/);
});

test('issue 30, critério 7: quando o condutor cai antes de o modelo falar, a volta leva a mensagem inteira na mesma conversa, e a seguinte abre outra', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `await sleep(60000);`, `speak('tres'); ${PLAN('terceiro')}`, `speak('quatro'); ${PLAN('quarto')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('blocked', { summary: 'y', failure: 'b', stop: { tried: ['t'] } });`, `answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await until(() => world.calls(id, 'planner').length === 2);
  kill(world.conductor());
  await until(() => world.boxed().length === 0, 5);
  assert.equal((await world.settled(id)).reason, 'interrupted');
  assert.equal(world.cli('resume', id).code, 0);
  await world.settled(id);
  const [first, , third, fourth] = world.calls(id, 'planner');
  assert.equal(flag(third!, '--resume'), flag(first!, '--session-id'));
  assert.deepEqual(changedList(third!.prompt), ['src/color.ts']);
  assert.doesNotMatch(third!.prompt, /O trabalho parou no meio e voltou agora/);
  opensNew(first!, fourth!);
  assert.match(world.cli('status', id).out, /ao menos US\$/);
});

test('issue 30, critério 7: uma resposta completa que ficou no disco é usada sem chamar o modelo de novo, depois de queda', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); spend(1); ${PLAN('primeiro')}`, `speak('dois'); spend(0.3); ${PLAN('segundo')} await sleep(60000);`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = await world.approved();
  await until(() => (planLogs(world, id).match(/"type":"result"/g) ?? []).length >= 2);
  kill(world.conductor());
  await until(() => world.boxed().length === 0, 5);
  assert.equal((await world.settled(id)).reason, 'interrupted');
  assert.equal(world.cli('resume', id).code, 0);
  await world.settled(id);
  assert.equal(world.calls(id, 'planner').length, 2);
  assert.equal(world.status(id).usage.usd, 1.3);
  assert.equal(world.status(id).usage_incomplete, false);
});

test('issue 30, critério 9: uma execução começada com o roles/comum.md de antes continua a conversa, sem roles_broken', async (t) => {
  const world = new AgentWorld(t);
  world.claude({
    planner: [`speak('um'); ${PLAN('primeiro')}`, `speak('dois'); ${PLAN('segundo')}`],
    implementer: [`${EDIT} answer('blocked', { summary: 'x', failure: 'a', stop: { tried: ['t'] } });`, `fs.writeFileSync('src/fim.txt', 'x\\n'); answer('done', { summary: 'ok' });`],
  });
  const id = world.run();
  await world.settled(id);
  fs.writeFileSync(world.runPath(id, 'roles/comum.md'), OLD_PARTS.map((title) => `# ${title}\n\nx\n`).join('\n'));
  world.approve(id);
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(world.events(id).some((event) => (event as { reason?: string }).reason === 'roles_broken'), false);
});

test('issue 30, critério 10: a revisão e a prova refeita, cada uma em outra conversa, com o planejador na mesma conversa', async (t) => {
  const world = new ProofWorld(t, {
    project: { review: true },
    script: {
      tester: [proof({ 'case-2': undefined as unknown as string }), proof()],
      planner: [`speak('um'); plan();`, `speak('dois'); plan();`],
      implementer: [done(), done(BETTER)],
      reviewer: [review([NEGATIVE]), review()],
    },
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  for (const role of ['tester', 'implementer', 'reviewer'] as const) {
    const calls = world.calls(id, role);
    assert.equal(calls.length, 2, role);
    assert.equal(flag(calls[1]!, '--resume'), undefined, role);
    assert.notEqual(flag(calls[1]!, '--session-id'), flag(calls[0]!, '--session-id'), role);
  }
  const [first, second] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
});
