import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { finished } from './agents.ts';
import { assertState, done, FIXED, freight, proof, proofSteps, ProofWorld, read, STRAIGHT, write } from './proofs.ts';
import { until } from './world.ts';

/** Grava um relatório: cada nome e como ele terminou. O arquivo lista os testes; o programa é do projeto. */
const CHECK = `import fs from 'node:fs';
const cases = JSON.parse(fs.readFileSync('testes.json', 'utf8'));
const body = Object.entries(cases).map(([name, how]) => \`<testcase name="\${name}">\${how === 'passou' ? '' : how === 'pulou' ? '<skipped/>' : '<failure/>'}</testcase>\`).join('');
fs.writeFileSync('/out/junit.xml', '<testsuites>' + body + '</testsuites>');
console.log('fim dos testes');
process.exit(Object.values(cases).includes('falhou') ? 1 : 0);
`;
const JUNIT = { name: 'testes', command: ['node', 'checar.mjs'], junit: true };
const PLAIN = { name: 'tipos', command: ['node', 'tipos.mjs'] };
const files = (cases: Record<string, string>, more = {}): Record<string, string> => ({ 'checar.mjs': CHECK, 'testes.json': JSON.stringify(cases), ...more });
const change = (cases: object): string => `${write(JSON.stringify(cases), 'testes.json')} ${done()}`;

for (const [name, before, after, verdict, about, line] of [
  ['um teste que passava e agora falha', { a: 'passou', b: 'falhou' }, { a: 'falhou', b: 'falhou' }, 'failed', 'testes: pioraram 1: a', '- testes: pioraram 1: a'],
  ['um teste novo que falha', { a: 'passou' }, { a: 'passou', c: 'falhou' }, 'failed', 'testes: pioraram 1: c', '- testes: pioraram 1: c'],
  ['um teste que sumiu', { a: 'passou', b: 'passou' }, { a: 'passou' }, 'inconclusive', 'testes: sumiram ou foram pulados 1: b', '- testes: sumiram ou foram pulados 1: b'],
  ['um teste que passou a ser pulado', { a: 'passou' }, { a: 'pulou' }, 'inconclusive', 'testes: sumiram ou foram pulados 1: a', '- testes: sumiram ou foram pulados 1: a'],
  ['um que já falhava antes', { a: 'passou', b: 'falhou' }, { a: 'passou', b: 'falhou' }, 'passed', '', '- testes: nenhum piorou; 1 já falhavam antes: b'],
  ['um que já era pulado e sumiu', { a: 'passou', b: 'pulou' }, { a: 'passou' }, 'passed', '', '- testes: nenhum piorou'],
] as const) {
  test(`P22: ${name}: ${verdict}`, async (t) => {
    const world = new ProofWorld(t, { files: files(before), project: { checks: [JUNIT] }, script: { implementer: [change(after)] } });
    const id = await world.approved();
    await world.called(id, 'implementer');
    const status = await world.settled(id);
    const [event] = finished(world, id, 'prove');
    assert.deepEqual([event.verdict, event.summary], [verdict, about], status.detail);
    if (verdict === 'passed') assertState(status, 'delivered');
    else assert.notEqual(status.state, 'delivered');
    const lines = world.lines(id);
    assert.equal(lines[lines.indexOf('testes do projeto:') + 1], line, lines.join('\n'));
  });
}

const PLAIN_CODE = (exit: string): string => `import fs from 'node:fs';\nconsole.log('erro de tipos');\nprocess.exit(${exit});\n`;
const fixed = "fs.readFileSync('src/total.mjs', 'utf8').includes('>=')";
const ONLY = '; só o código de saída foi comparado, então teste apagado ou pulado não aparece';
for (const [name, check, more, verdict, line] of [
  ['sem junit, piorou', PLAIN, { 'tipos.mjs': PLAIN_CODE(`${fixed} ? 2 : 0`) }, 'failed', `falhou: saiu com 2, e antes saía com 0${ONLY}`],
  ['sem junit, já falhava', PLAIN, { 'tipos.mjs': PLAIN_CODE(`${fixed} ? 1 : 2`) }, 'passed', `já falhava antes, e não dá para saber se piorou${ONLY}`],
  ['sem junit, passou', PLAIN, { 'tipos.mjs': PLAIN_CODE('0') }, 'passed', `passou${ONLY}`],
  ['com junit, saiu com erro sem nenhum teste falhando', JUNIT, { 'testes.json': '{"a":"passou"}', 'checar.mjs': CHECK.replace(/process\.exit.*/, `process.exit(${fixed} ? 3 : 0);`) }, 'failed', 'falhou: saiu com 3, e antes saía com 0'],
  ['com junit, sem relatório', JUNIT, { 'testes.json': '{"a":"passou"}', 'checar.mjs': `${CHECK.replace(/process\.exit.*/, '')}if (${fixed}) fs.rmSync('/out/junit.xml');` }, 'failed', 'não gravou um relatório que dê para ler'],
  ['com junit, relatório cortado', JUNIT, { 'testes.json': '{"a":"passou"}', 'checar.mjs': `${CHECK.replace(/process\.exit.*/, '')}if (${fixed}) fs.writeFileSync('/out/junit.xml', '<testsuites><testcase name="a">');` }, 'failed', 'não gravou um relatório que dê para ler'],
] as const) {
  test(`P22: item ${name}: ${verdict}`, async (t) => {
    const world = new ProofWorld(t, { files: more, project: { checks: [check] }, script: { implementer: [done(), `answer('done');`] } });
    const { id } = await (name === 'sem junit, já falhava' ? world.throughFailing() : world.through());
    assert.equal(finished(world, id, 'prove')[0].verdict, verdict);
    const lines = world.lines(id);
    assert.equal(lines[lines.indexOf('testes do projeto:') + 1], `- ${check.name}: ${line}`, lines.join('\n'));
    const notice = 'atenção: tipos já sai com 2 no código antigo, e não vai mostrar se algo piorou: erro de tipos';
    assert.equal(lines.includes(notice), name === 'sem junit, já falhava');
  });
}

test('P22: um item que passa do prazo é falha', async (t) => {
  const world = new ProofWorld(t, {
    files: { 'tipos.mjs': `import fs from 'node:fs';\nif (${fixed}) setTimeout(() => {}, 60000);\n` }, project: { checks: [PLAIN] },
    steps: proofSteps({ prove: { ...proofSteps().prove, timeout_seconds: 1 } }), script: { implementer: [done(), `answer('done');`] },
  });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.equal(finished(world, id, 'prove')[0].summary, 'tipos: passou de 1 segundos');
  assert.ok(world.lines(id).includes('- tipos: passou de 1 segundos'));
});

test('P22: os testes do Node rodam de verdade, e um todo que falha não é piora', async (t) => {
  const code = `import assert from 'node:assert/strict';\nimport { describe, test } from 'node:test';\nimport { frete } from '../src/total.mjs';\ndescribe('frete', () => { test('abaixo', () => assert.equal(frete(10), 15)); test('um dia', { todo: true }, () => assert.equal(1, 2)); test('caro', () => assert.equal(frete(100), 15)); });\n`;
  const world = new ProofWorld(t, {
    files: { 'tests/total.test.mjs': code }, script: { implementer: [done(), `answer('done');`] },
    project: { checks: [{ name: 'testes', command: ['node', '--test', '--test-reporter=junit', '--test-reporter-destination=/out/junit.xml'], junit: true }] },
  });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  const [event] = finished(world, id, 'prove');
  assert.equal(event.verdict, 'failed');
  assert.match(event.summary, /^testes: pioraram 1: [^\n]*frete > caro$/);
  assert.match(world.calls(id, 'planner')[1]!.prompt, /frete > caro/);
});

test('P23: os checks rodam antes do primeiro modelo, uma vez por versão do ticket, e a prova refeita não os repete', async (t) => {
  const world = new ProofWorld(t, { files: files({ a: 'passou', b: 'falhou' }), project: { checks: [JUNIT] }, script: { tester: [proof({ 'case-1': ['', '0'] }), proof()] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const types = world.events(id).map((event) => event.type);
  assert.equal(types.filter((type) => type === 'baseline').length, 1);
  assert.ok(types.indexOf('baseline') < types.indexOf('step_started', types.indexOf('answered')), 'antes do testador');
  const baseline = world.events(id).find((event) => event.type === 'baseline') as any;
  assert.deepEqual(baseline.checks, [{ check: 'testes', junit: true, exit: 1, passed: 1, known: ['b'], last: 'fim dos testes' }]);
  assert.match(read(world.runPath(id, baseline.evidence), 'check-01-testes', 'junit.xml'), /<testcase name="b">/);
});

for (const [name, check, detail] of [
  ['não grava o relatório que promete', { name: 'testes', command: ['node', '-e', 'console.log("faltou o vitest"); process.exit(1)'], junit: true }, /^testes: saiu com 1 e não gravou em \/out\/junit\.xml um relatório que dê para ler[^]*faltou o vitest/],
  ['não começa', { name: 'testes', command: ['node_modules/vitest'] }, /^testes: [^]*(No such file|não existe|não conseguiu)/],
] as const) {
  test(`P23: um item que ${name} para antes de qualquer modelo, e resume roda de novo`, async (t) => {
    const world = new ProofWorld(t, { project: { checks: [check], readonly: { node_modules: 'deps' } } });
    fs.mkdirSync(world.path('deps'));
    if (name === 'não começa') fs.writeFileSync(world.path('deps/vitest'), '#!/nao/existe\n', { mode: 0o755 });
    const { id, status } = await world.through();
    assertState(status, 'failed', 'checks_broken', 'write_proof');
    assert.match(status.detail, detail);
    assert.match(status.detail, /se o conserto é fora do projeto, faça e use ovenbird resume/);
    for (const role of ['tester', 'planner', 'implementer'] as const) assert.equal(world.calls(id, role).length, 0);
    if (name !== 'não começa') return;
    fs.writeFileSync(world.path('deps/vitest'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    assert.equal(world.cli('resume', id).code, 0);
    assertState(await world.settled(id), 'delivered');
    assert.deepEqual(world.verdicts(id), STRAIGHT);
  });
}

test('P23: o aviso de um item que já saía com erro aparece desde o começo, também sem ter impresso nada', async (t) => {
  const world = new ProofWorld(t, { files: { 'tipos.mjs': 'process.exit(4);\n' }, project: { checks: [PLAIN] }, script: { tester: [`answer('product_question', { summary: 'qual?' });`] } });
  const { id, status } = await world.throughFailing();
  assertState(status, 'waiting', undefined, 'ask_tester');
  const line = 'atenção: tipos já sai com 4 no código antigo, e não vai mostrar se algo piorou: não imprimiu nada';
  assert.ok(world.lines(id).includes(line), world.lines(id).join('\n'));
  assert.equal(world.lines(id).some((text) => text.startsWith('prova ')), false);
  assert.deepEqual(world.status(id).proof, { notices: [line.slice('atenção: '.length)] });
});

test('P23: evidência apagada faz os checks rodarem de novo; versão nova do ticket também', async (t) => {
  const world = new ProofWorld(t, { files: { 'tipos.mjs': '' }, project: { checks: [PLAIN] }, script: { tester: [`answer('product_question', { summary: 'qual?' });`, `answer('product_question', { summary: 'qual?' });`, proof()] } });
  const count = (id: string): number => world.events(id).filter((event) => event.type === 'baseline').length;
  const { id } = await world.through();
  fs.rmSync(world.runPath(id, 'evidence'), { recursive: true });
  await world.answer(id, 'continue');
  assert.equal(count(id), 2);
  fs.writeFileSync(world.path('ticket.md'), freight({ title: 'Outro título' }));
  await world.answer(id, 'change_ticket');
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.equal(count(id), 3);
  assert.equal(world.delivered(id, 'src/total.mjs'), FIXED);
});

test('P23: cancel durante os checks encerra em 5 s, sem processo vivo', async (t) => {
  const world = new ProofWorld(t, { files: { 'tipos.mjs': 'setTimeout(() => {}, 60000);\n' }, project: { checks: [PLAIN] } }).uncached();
  const id = await world.approved();
  await until(() => world.boxed('tipos.mjs').length > 0);
  const time = await world.elapsed(() => assert.equal(world.cli('cancel', id).code, 0));
  assert.ok(time < 5500, `${time} ms`);
  assertState(await world.settledAlone(id), 'cancelled');
  assert.deepEqual(world.boxed('tipos.mjs'), []);
  assert.equal(world.calls(id, 'tester').length, 0);
});

for (const [name, act] of [['um link', "fs.symlinkSync('/etc/hostname', '/out/junit.xml');"], ['uma fila', "spawnSync('mkfifo', ['/out/junit.xml']);"]] as const) {
  test(`P14: ${name} em /out/junit.xml conta como relatório ausente`, async (t) => {
    const code = `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nif (!${fixed}) fs.writeFileSync('/out/junit.xml', '<testsuites><testcase name="a"/></testsuites>');\nelse { ${act} }\n`;
    const world = new ProofWorld(t, { files: { 'checar.mjs': code }, project: { checks: [JUNIT] }, script: { implementer: [done(), `answer('done');`] } });
    const { id, status } = await world.through();
    assertState(status, 'waiting', undefined, 'ask_work');
    assert.equal(finished(world, id, 'prove')[0].summary, 'testes: não gravou um relatório que dê para ler');
  });
}
