import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { probeArgs } from '../src/agent/claude.ts';
import { agentSteps, AgentWorld, EDIT, flag } from './agents.ts';
import { Bench, say, skip } from './real-claude.ts';
import { commit, ticket } from './tickets.ts';
import { person, script } from './world.ts';

test('A36: versão nova do ticket começa numa cópia limpa do mesmo commit, e o trabalho antigo vai para um arquivo', async (t) => {
  const world = new AgentWorld(t, {
    script: {
      planner: [`plan({ reason: 'plano da versão um' });`, `plan({ reason: fs.readFileSync('src/color.ts', 'utf8') + fs.existsSync('velho.txt') });`],
      implementer: [`${EDIT} fs.writeFileSync('velho.txt', 'x'); spend(0.5); answer('contradiction', { summary: 'dúvida da versão um' });`, `fs.writeFileSync('novo.txt', 'y'); answer('done');`],
    },
  });
  const id = await world.approved();
  await world.settled(id);
  commit(world, { 'src/depois.ts': 'commit feito depois do run' });
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Outro texto' }));
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  assert.ok(fs.existsSync(world.runPath(id, 'worktree-1')), 'antes de aprovar, nada é trocado');
  world.approve(id);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.usd], ['delivered', 0.5]);
  const plans = world.events(id).filter((event) => event.type === 'step_finished' && event.step === 'plan') as { data: { plan: { revision: number; reason: string } } }[];
  assert.deepEqual(plans[1]!.data.plan, { ...plans[1]!.data.plan, revision: 1, reason: 'export const formatColor = () => "#036";\nfalse' });
  const [first, second] = world.calls(id, 'planner');
  for (const old of ['versão um', 'velho.txt', 'O que já mudou', 'Plano anterior']) assert.ok(!second!.prompt.includes(old), old);
  assert.notEqual(flag(second!, '--session-id'), flag(first!, '--session-id'));
  assert.equal(world.delivered(id, 'velho.txt', 'changes-1.patch'), 'x');
  assert.equal(world.delivered(id, 'novo.txt'), 'y');
  assert.ok(!fs.readFileSync(world.runPath(id, 'changes.patch'), 'utf8').includes('velho.txt'));
  assert.equal(world.calls(id, 'probe').length, 2, 'os modelos já responderam nesta execução');
  assert.equal(world.git('worktree', 'list').trim().split('\n').length, 1);
});

test('A36: cancelar com a versão nova ainda em aprovação salva o trabalho da antiga em changes.patch', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction');`] } });
  const id = await world.approved();
  await world.settled(id);
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Outro texto' }));
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  world.cli('cancel', id);
  assert.equal((await world.settled(id)).changes.state, 'saved');
  assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
});

test('A37: nada na pasta da execução traz o login nem o que mais há na pasta dele', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['plan();'], implementer: [`await run('env; ls -la ~; cat ~/.claude/.credentials.json'); ${EDIT} answer('contradiction');`] } });
  fs.writeFileSync(world.path('.claude/history.jsonl'), 'historico-plantado');
  fs.writeFileSync(world.path('.claude/.credentials.json'), '{"claudeAiOauth":{"accessToken":"token-plantado"}}');
  const id = await world.approved();
  await world.settled(id);
  world.cli('cancel', id);
  await world.settled(id);
  const files = fs.readdirSync(world.runPath(id), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
  assert.ok(files.length > 10);
  for (const file of files) assert.ok(!/(token|historico)-plantado/.test(fs.readFileSync(file, 'latin1')), file);
});

test('A38: status mostra gasto e tempo contra os limites, e o papel e o modelo do passo em andamento', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['spend(1.256); plan();'], implementer: [`${EDIT} await sleep(60000);`] } });
  const id = await world.approved();
  await world.called(id, 'implementer');
  const { usage, usage_incomplete } = world.status(id);
  const { by_role: parts, ...total } = usage;
  assert.deepEqual(Object.keys(parts), ['probe', 'planner', 'implementer']);
  assert.deepEqual({ ...total, seconds: 0 }, {
    usd: 1.256, seconds: 0, models: ['forte', 'barato'], limits: { usd: 5, minutes: 60 }, estimate: true, role: 'implementer', model: 'barato',
  });
  assert.equal(usage_incomplete, false);
  const text = world.cli('status', id).out;
  assert.match(text, /^gasto dos agentes: US\$ 1,26 de 5,00, estimado a preço de API, sem contar o passo em andamento$/m);
  assert.match(text, /^tempo dos agentes: \d+,\d de 60 min$/m);
  assert.match(text, /^agente em andamento: implementer, com barato$/m);
  world.cli('cancel', id);
});

test('A38: execução sem passo agent não ganha nenhum campo de agente', async (t) => {
  const world = new AgentWorld(t, { steps: { approve: agentSteps().approve!, plan: script('prove', { passed: 'delivered', failed: 'ask' }), ask: person({ continue: 'plan', change_ticket: 'approve', cancel: 'cancelled' }) } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual(Object.keys(status).sort(), ['dir', 'id', 'idle_seconds', 'last_event_at', 'review', 'seen', 'state', 'step', 'ticket', 'times', 'title']);
  assert.ok(!/agentes|mudança/.test(world.cli('status', id).out));
  assert.deepEqual(Object.keys(world.events(id)[0]!).sort(), ['at', 'flow', 'project', 'seq', 'ticket', 'type', 'v']);
  assert.deepEqual(fs.readdirSync(world.runPath(id)).sort(), ['events.jsonl', 'flow', 'lock', 'logs', 'project.json', 'ticket.md']);
});

test('A39: com o login vencido, a caixa e uma sessão comum da pessoa fazem uma renovação só, e a pasta fica como estava', { skip }, async (t) => {
  const bench = new Bench(t);
  bench.credentials({ accessToken: 'acesso-velho', refreshToken: 'renovar-velho', expiresAt: Date.now() - 60_000 });
  const planted: Record<string, string> = { 'history.jsonl': '{"x":"historico"}\n', 'CLAUDE.md': 'memoria\n', 'settings.json': '{"hooks":{}}\n', 'projects/outro/a.jsonl': 'conversa\n' };
  fs.mkdirSync(path.join(bench.login, 'projects/outro'), { recursive: true });
  for (const [name, text] of Object.entries(planted)) fs.writeFileSync(path.join(bench.login, name), text);
  const extra = bench.oauth();
  // A sessão comum enxerga a pasta inteira, sem nada coberto; a da caixa, só o login.
  const daily = [...extra, '--bind', bench.login, '/home/agent/.claude'];
  const args = probeArgs('claude-haiku-5-5', 1);
  const [box, other] = await Promise.all([bench.claude(args, [say('OK')], { extra }), bench.claude(args, [say('OK')], { extra: daily })]);
  assert.deepEqual([box.stream.result?.is_error, other.stream.result?.is_error], [false, false], box.out + other.out);
  assert.deepEqual(fs.readFileSync(path.join(bench.dir, 'oauth/used'), 'utf8'), 'renovar-velho\n');
  const { claudeAiOauth } = JSON.parse(fs.readFileSync(path.join(bench.login, '.credentials.json'), 'utf8'));
  assert.deepEqual([claudeAiOauth.accessToken, claudeAiOauth.refreshToken], ['acesso-novo', 'renovar-novo']);
  for (const [name, text] of Object.entries(planted)) assert.equal(fs.readFileSync(path.join(bench.login, name), 'utf8'), text, name);
  // Depois das duas, qualquer uma continua entrando.
  assert.equal((await bench.claude(args, [say('OK')], { extra: daily })).stream.result?.is_error, false);
});
