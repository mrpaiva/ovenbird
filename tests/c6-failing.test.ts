import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { DeliveryWorld, movingSteps } from './deliveries.ts';
import { assertState, freight, proof, ProofWorld, read, STRAIGHT } from './proofs.ts';

const last = (id: string): string => `a caixa não tem rede nem deixa abrir outra caixa. Se o comando não serve: ovenbird cancel ${id}, corrija checks e rode outra vez. Se a falha é esperada, ou é o que este ticket conserta: ovenbird resume ${id}`;
const sh = (name: string, script: string, junit = false): object => ({ name, command: ['sh', '-c', script], ...(junit ? { junit } : {}) });
/** Grava um relatório com estes testes, `sim` para os que passam, e sai com `exit`. */
const report = (cases: Record<string, string>, exit: number): string => {
  const body = Object.entries(cases).map(([name, how]) => `<testcase classname="t" name="${name}">${how === 'sim' ? '' : how === 'pulou' ? '<skipped/>' : '<failure/>'}</testcase>`).join('');
  return `echo '<testsuite>${body}</testsuite>' > /out/junit.xml; echo fim; exit ${exit}`;
};
const called = (world: ProofWorld, id: string): number => (['tester', 'planner', 'implementer', 'reviewer'] as const).reduce((sum, role) => sum + world.calls(id, role).length, 0);
const count = (world: ProofWorld, id: string, type: string): number => world.events(id).filter((event) => event.type === type).length;

test('C23: itens que falham inteiros param a execução antes de qualquer modelo, uma linha para cada um, com o que fazer', async (t) => {
  const world = new ProofWorld(t, { project: { checks: [sh('testes', 'echo um; echo "bwrap: não deu"; exit 1'), sh('lint', 'exit 0'), sh('tipos', 'exit 2'), sh('unit', report({ a: 'não', b: 'não' }, 1), true)] } });
  const { id, status } = await world.through();
  assertState(status, 'failed', 'checks_failing', 'write_proof');
  const lines = [
    'testes: já sai com 1 no código antigo, e não vai mostrar se algo piorou: bwrap: não deu',
    'tipos: já sai com 2 no código antigo, e não vai mostrar se algo piorou: não imprimiu nada',
    'unit: já sai com 1 no código antigo, sem nenhum teste passar, e só vai mostrar falha a mais: fim',
    last(id),
  ];
  assert.deepEqual(status.detail.split('\n'), lines);
  const shown = world.lines(id);
  assert.deepEqual(shown.slice(shown.indexOf('estado: failed (checks_failing)') + 1).slice(0, 4), [`detalhe: ${lines[0]}`, ...lines.slice(1).map((line) => `  ${line}`)]);
  assert.deepEqual([called(world, id), count(world, id, 'probing'), count(world, id, 'baseline')], [0, 0, 0]);
  assert.match(world.notices().at(-1)!.join('\n'), /parou no passo write_proof \(checks_failing\): 3 itens de checks já falham no código antigo; veja com ovenbird pending$/);
});

test('C23: resume roda os itens de novo e segue até a entrega, com o aviso até o fim, e nenhuma falha dessas para outra vez', async (t) => {
  // `tipos` passa na primeira vez e falha na segunda; `testes` faz o contrário: um arquivo de fora da caixa diz qual é a vez.
  const world = new ProofWorld(t, { project: { checks: [sh('testes', 'test -e deps/vez'), sh('tipos', 'test ! -e deps/vez'), sh('unit', report({ a: 'não' }, 1), true)], readonly: { deps: 'deps' } } });
  fs.mkdirSync(world.path('deps'));
  const { id, status } = await world.through();
  assertState(status, 'failed', 'checks_failing', 'write_proof');
  assert.match(status.detail, /^testes: [^\n]*\nunit: /);
  assert.match(world.notices().at(-1)!.join('\n'), /: 2 itens de checks já falham/);
  fs.writeFileSync(world.path('deps/vez'), '');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(world.verdicts(id), STRAIGHT);
  const baseline = world.events(id).find((event) => event.type === 'baseline') as any;
  assert.deepEqual(baseline.checks.map(({ check, exit }: any) => [check, exit]), [['testes', 0], ['tipos', 1], ['unit', 1]]);
  assert.deepEqual(world.lines(id).filter((line) => line.startsWith('atenção: ')), [
    'atenção: tipos já sai com 1 no código antigo, e não vai mostrar se algo piorou: não imprimiu nada',
    'atenção: unit já sai com 1 no código antigo, sem nenhum teste passar, e só vai mostrar falha a mais: fim',
  ]);
});

for (const [name, cases, exit, notice] of [
  ['uns passam e outros falham', { a: 'sim', b: 'não' }, 1, undefined],
  ['nenhum teste rodou, e saiu com 0', {}, 0, 'atenção: unit não rodou nenhum teste no código antigo, e não vai mostrar se algo piorou'],
  ['todos foram pulados, e saiu com 0', { a: 'pulou' }, 0, 'atenção: unit não rodou nenhum teste no código antigo, e não vai mostrar se algo piorou'],
] as const) {
  test(`C23: com junit, ${name}: a execução segue sem parar`, async (t) => {
    const world = new ProofWorld(t, { project: { checks: [sh('unit', report(cases, exit), true)] } });
    const { id, status } = await world.through();
    assertState(status, 'delivered');
    assert.deepEqual(world.lines(id).filter((line) => line.startsWith('atenção: ')), notice === undefined ? [] : [notice]);
  });
}

test('C23: com junit, sair com erro sem nenhum teste ter rodado também para', async (t) => {
  const { status, id } = await new ProofWorld(t, { project: { checks: [sh('unit', report({}, 3), true)] } }).through();
  assertState(status, 'failed', 'checks_failing');
  assert.equal(status.detail, `unit: já sai com 3 no código antigo, sem nenhum teste passar, e só vai mostrar falha a mais: fim\n${last(id)}`);
});

test('C23: um item que não grava o relatório vence um que falha inteiro, e depois do conserto a execução ainda para por este', async (t) => {
  const world = new ProofWorld(t, { project: { checks: [sh('tipos', 'exit 1'), sh('unit', `test -e deps/ok && { ${report({ a: 'sim' }, 0)}; }; exit 1`, true)], readonly: { deps: 'deps' } } });
  fs.mkdirSync(world.path('deps'));
  const { id, status } = await world.through();
  assertState(status, 'failed', 'checks_broken', 'write_proof');
  assert.match(status.detail, /^unit: /);
  fs.writeFileSync(world.path('deps/ok'), '');
  assert.equal(world.cli('resume', id).code, 0);
  const next = await world.settled(id);
  assertState(next, 'failed', 'checks_failing', 'write_proof');
  assert.match(next.detail, /^tipos: /);
  assert.equal(called(world, id), 0);
});

test('C23: depois da primeira vez, a evidência apagada roda os itens de novo sem parar; uma versão nova do ticket para', async (t) => {
  const ask = `answer('product_question', { summary: 'qual?' });`;
  const world = new ProofWorld(t, { project: { checks: [sh('tipos', 'test -e deps/ok'), sh('lint', 'exit 0')], readonly: { deps: 'deps' } }, script: { tester: [ask, ask, proof()] } });
  fs.mkdirSync(world.path('deps'));
  fs.writeFileSync(world.path('deps/ok'), '');
  const { id } = await world.through();
  fs.rmSync(world.path('deps/ok'));
  fs.rmSync(world.runPath(id, 'evidence'), { recursive: true });
  // Nunca parou por isso nesta versão, e mesmo assim não para: já houve um agente.
  assertState(await world.answer(id, 'continue'), 'waiting', undefined, 'ask_tester');
  assert.equal(count(world, id, 'baseline'), 2);
  assert.ok(world.lines(id).some((line) => line.startsWith('atenção: tipos já sai com 1')));
  fs.writeFileSync(world.path('ticket.md'), freight({ title: 'Outro título' }));
  await world.answer(id, 'change_ticket');
  world.approve(id);
  assertState(await world.settled(id), 'failed', 'checks_failing', 'write_proof');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
});

test('C23: uma execução de antes desta parada, com a base já gravada e nenhum agente chamado, também para uma vez', async (t) => {
  const world = new ProofWorld(t, { project: { checks: [sh('tipos', 'exit 1')] } });
  const { id } = await world.through();
  // Como a versão anterior deixava: a base gravada, e a execução parada no pedido mínimo.
  const file = world.runPath(id, 'events.jsonl');
  const events = world.events(id) as any[];
  const { seq, at } = events.at(-1);
  const old = [
    { v: 1, seq, at, type: 'baseline', checks: [{ check: 'tipos', junit: false, exit: 1, passed: 0, known: [], last: '' }], evidence: `evidence/${seq}` },
    { v: 1, seq: seq + 1, at, type: 'failed', step: 'write_proof', reason: 'agent_unavailable', detail: 'fora do ar' },
  ];
  fs.writeFileSync(file, [...events.slice(0, -1), ...old].map((event) => `${JSON.stringify(event)}\n`).join(''));
  assertState(world.status(id), 'failed', 'agent_unavailable');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'checks_failing', 'write_proof');
  assert.equal(called(world, id), 0);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(count(world, id, 'baseline'), 2);
});

test('C23: numa versão nova do ticket, a execução para de novo, mesmo que a pessoa tenha seguido na anterior', async (t) => {
  const world = new ProofWorld(t, { project: { checks: [sh('tipos', 'exit 1')] }, script: { tester: [`answer('product_question', { summary: 'qual?' });`, proof()] } });
  const { id, status } = await world.throughFailing();
  assertState(status, 'waiting', undefined, 'ask_tester');
  fs.writeFileSync(world.path('ticket.md'), freight({ title: 'Outro título' }));
  await world.answer(id, 'change_ticket');
  world.approve(id);
  assertState(await world.settled(id), 'failed', 'checks_failing', 'write_proof');
});

test('C23: se um item só falha na base nova, a entrega não para', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps(), files: { 'gera.sh': 'exit 0\n' }, project: { checks: [{ name: 'tipos', command: ['sh', 'gera.sh'] }] } });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'gera.sh': 'exit 1\n' });
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.equal(count(world, id, 'failed'), 0);
  assert.ok(read(world.runPath(id, 'entrega.md')).includes('tipos já sai com 1 no código antigo, e não vai mostrar se algo piorou'));
});
