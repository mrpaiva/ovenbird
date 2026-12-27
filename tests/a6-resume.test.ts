import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { AgentWorld, EDIT, flag } from './agents.ts';
import { kill, until } from './world.ts';

const HANG = 'await sleep(60000);';
const finished = (world: AgentWorld, id: string, step: string): any[] =>
  world.events(id).filter((event) => event.type === 'step_finished' && event.step === step);

/** Mata o condutor quando `ready` acontece, e espera a execução aparecer como interrompida. */
async function crash(world: AgentWorld, id: string, ready: () => boolean): Promise<void> {
  await until(ready);
  kill(world.conductor());
  assert.equal((await world.settled(id)).reason, 'interrupted');
}
const wrote = (world: AgentWorld, id: string, text: string) => () => {
  const file = world.runPath(id, 'worktree-1/src/color.ts');
  return fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(text);
};

test('A31: resultado gravado antes da queda é usado sem chamar o programa de novo', async (t) => {
  // O programa responde e demora a sair: o condutor morre com a resposta em disco e sem step_finished.
  const world = new AgentWorld(t, { script: { implementer: [`spend(0.3); ${EDIT} answer('done', { summary: 'troquei' }); ${HANG}`] } });
  const id = await world.approved();
  const stream = () => fs.readdirSync(world.runPath(id, 'logs')).find((name) => name.endsWith('implement.jsonl'));
  await crash(world, id, () => stream() !== undefined && fs.readFileSync(world.runPath(id, 'logs', stream()!), 'utf8').includes('"type":"result"'));
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.usd, end.usage_incomplete], ['delivered', 0.3, false]);
  assert.equal(world.calls(id, 'implementer').length, 1);
  assert.deepEqual([finished(world, id, 'implement')[0].verdict, finished(world, id, 'implement')[0].summary], ['done', 'troquei']);
  assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
});

test('A22, A32, A35: morto no meio, resume continua a mesma conversa, com a cópia como estava, na mesma visita', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`spend(0.4); ${EDIT} ${HANG}`, `if (!resumed) process.exit(9); spend(0.1); answer('done', { summary: fs.readFileSync('src/color.ts', 'utf8') });`] } });
  const id = await world.approved();
  await crash(world, id, wrote(world, id, '#0af'));
  const lost = world.status(id);
  assert.deepEqual([lost.usage.usd, lost.usage_incomplete], [0, true]);
  assert.match(world.cli('status', id).out, /gasto dos agentes: ao menos US\$ 0,00/);
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  // Só respondeu `done`, sem mudar mais nada: vale `done`, porque a mudança é desta visita.
  assert.deepEqual([end.state, finished(world, id, 'implement')[0].verdict], ['delivered', 'done']);
  assert.match(finished(world, id, 'implement')[0].summary, /#0af/);
  const [first, second] = world.calls(id, 'implementer');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  const starts = world.events(id).filter((event) => event.type === 'step_started' && event.step === 'implement') as { visit: number; tree: string; interrupted: boolean }[];
  assert.deepEqual(starts.map(({ visit, interrupted }) => [visit, interrupted]), [[1, false], [1, true]]);
  assert.equal(starts[0]!.tree, starts[1]!.tree);
  assert.deepEqual([end.usage.usd, end.usage_incomplete], [0.1, true]);
  assert.match(world.cli('status', id).out, /gasto dos agentes: ao menos US\$ 0,10 de 5,00/);
});

test('A32: conversa que sumiu do disco começa de novo, avisando que a cópia já tem trabalho', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} ${HANG}`, `answer('done');`] } });
  const id = await world.approved();
  await crash(world, id, wrote(world, id, '#0af'));
  fs.rmSync(world.runPath(id, 'sessions/-work'), { recursive: true });
  world.cli('resume', id);
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second] = world.calls(id, 'implementer');
  assert.equal(flag(second!, '--resume'), undefined);
  assert.notEqual(flag(second!, '--session-id'), flag(first!, '--session-id'));
  assert.match(second!.prompt, /já tinha começado, em uma conversa que se perdeu/);
  assert.match(second!.prompt, /# Ticket aprovado/);
  assert.ok(!first!.prompt.includes('se perdeu'));
});

test('A33: condutor morto com kill -9 não deixa processo das duas caixas', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`ignore(); run('echo x > src/comando; sleep 9873'); ${HANG}`] } });
  const id = await world.approved();
  await until(() => fs.existsSync(world.runPath(id, 'worktree-1/src/comando')));
  assert.ok(world.boxed('sleep 9873').length >= 1 && world.boxed('claude').length >= 1);
  kill(world.conductor());
  await until(() => world.boxed().length === 0, 5);
  assert.equal((await world.settled(id)).reason, 'interrupted');
});

test('A33: enquanto um processo de qualquer das duas caixas vive, resume recusa com 1', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} ${HANG}`, `answer('done');`] } });
  const id = await world.approved();
  await crash(world, id, wrote(world, id, '#0af'));
  const { spawn } = await import('node:child_process');
  const { identify } = await import('../src/process.ts');
  const { recordStep } = await import('../src/lock.ts');
  const alive = spawn('sleep', ['9874'], { env: world.env, stdio: 'ignore' });
  const dead = { pid: 1, born: 'nunca' };
  for (const order of [[dead, identify(alive.pid!)!], [identify(alive.pid!)!, dead]]) {
    recordStep(world.runPath(id, 'lock'), ...order);
    const refused = world.cli('resume', id);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /já tem um condutor ou passo vivo/);
  }
  alive.kill('SIGKILL');
  await until(() => world.cli('resume', id).code === 0);
  assert.equal((await world.settled(id)).state, 'delivered');
});

for (const [name, body, usd, incomplete] of [
  ['que atende', `spend(0.7); ${EDIT} ${HANG}`, 0.7, false],
  ['que ignora o pedido', `ignore(); spend(0.7); ${EDIT} ${HANG}`, 0, true],
] as const) {
  test(`A34: cancel durante um agente ${name} termina em até 5 s, com a mudança salva e o gasto que ele disse`, async (t) => {
    const world = new AgentWorld(t, { script: { implementer: [body] } });
    world.uncached();
    const id = await world.approved();
    await until(wrote(world, id, '#0af'));
    const start = performance.now();
    const result = world.cli('cancel', id);
    const seconds = (performance.now() - start) / 1000;
    assert.equal(result.code, 0, result.err);
    assert.ok(seconds <= 5, `demorou ${seconds} s`);
    const status = await world.settled(id);
    assert.deepEqual([status.state, status.changes.state, status.usage.usd, status.usage_incomplete], ['cancelled', 'saved', usd, incomplete]);
    assert.deepEqual(world.boxed(), []);
    assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
  });
}

test('A34: cancel com um comando do agente rodando também encerra os dois', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`await run('echo x > src/comando; trap "" INT TERM; sleep 9875'); answer('done');`] } });
  world.uncached();
  const id = await world.approved();
  await until(() => fs.existsSync(world.runPath(id, 'worktree-1/src/comando')));
  const start = performance.now();
  assert.equal(world.cli('cancel', id).code, 0);
  assert.ok(performance.now() - start <= 5000);
  assert.deepEqual(world.boxed(), []);
  assert.equal(world.delivered(id, 'src/comando'), 'x\n');
});

test('A35: numa conversa retomada, o que já foi contado não é somado de novo', async (t) => {
  // Depois de sair por conta própria, o programa volta com o total da conversa, que inclui o trecho anterior.
  const world = new AgentWorld(t, {
    runtime: { version: 1, roles: { planner: { program: 'claude-code', model: 'forte', effort: 'high' }, implementer: { program: 'claude-code', model: 'barato', effort: 'low' } }, limits: { usd: 1, minutes: 60 } },
    script: { implementer: [`${EDIT} spend(1); end({ subtype: 'error_max_budget_usd', is_error: true });`, `if (spent !== 1) process.exit(9); spend(0.25); answer('done');`] },
  });
  const id = await world.approved();
  await world.settled(id);
  world.cli('resume', id);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.usd, end.usage_incomplete], ['delivered', 1.25, false]);
  assert.deepEqual(finished(world, id, 'implement')[0].usage.session_usd, 1.25);
});

test('A32: queda durante a criação da cópia não a deixa pela metade', async (t) => {
  const world = new AgentWorld(t);
  const id = world.run();
  await world.settled(id);
  // O que uma queda no meio de `git worktree add` deixa: a pasta e a linha dela, sem os arquivos.
  world.git('worktree', 'add', '-q', '--detach', '--no-checkout', world.runPath(id, 'worktree-1'));
  world.approve(id);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(fs.readFileSync(world.runPath(id, 'changes.patch'), 'utf8').match(/^diff --git .*/gm), ['diff --git a/src/color.ts b/src/color.ts']);
  assert.equal(world.git('worktree', 'list').trim().split('\n').length, 1);
});

test('A23: cópia apagada por fora para a execução com copy_broken, sem fingir que não havia mudança', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction', { summary: '?' });`] } });
  const id = await world.approved();
  await world.settled(id);
  fs.rmSync(world.runPath(id, 'worktree-1'), { recursive: true });
  world.cli('answer', id, 'continue');
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason], ['failed', 'copy_broken']);
  assert.match(status.detail, /a cópia de trabalho sumiu/);
  world.cli('cancel', id);
  assert.equal((await world.settled(id)).changes.state, 'unsaved');
});
