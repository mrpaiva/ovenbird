import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { openLog } from '../src/commands.ts';
import { checkFlow } from '../src/flow.ts';
import { findingProblem } from '../src/findings.ts';
import { compareReports, readJunit } from '../src/junit.ts';
import { missingCode } from '../src/proof.ts';
import { finished } from './agents.ts';
import { assertState, CASE_1, done, FIXED, freight, proof, proofSteps, ProofWorld, review, sees, SOURCE, write } from './proofs.ts';
import { flow } from './world.ts';

// O que a revisão independente achou. Cada teste cai no código revisado.

const looks = (call: string): string => sees(call, '../../src/total.mjs');
const NODE = { name: 'testes', command: ['node', '--test', '--test-reporter=junit', '--test-reporter-destination=/out/junit.xml'], junit: true };
const suite = (body: string): string => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { frete } from '../src/total.mjs';\n${body}`;
const report = (inside: string): string => `<testsuites>${inside}</testsuites>`;

for (const [name, before, after, verdict, line] of [
    ['vários com o mesmo nome, outro quebra onde já falhava um', "test('sempre', () => assert.fail('x'));\nfor (const [n, r] of [[-1, 7], [300, 0], [301, 0]]) test('tabela', () => assert.equal(frete(n), r));", FIXED.replace('? 0', '? (total > 250 ? 1 : 0)'), 'failed', /^testes: pioraram 1: tests\/t\.test\.mjs > tabela$/],
  ['um teste que tem outros dentro quebra, e já havia um vermelho', "test('ja falhava', () => assert.fail('x'));\ntest('tabela', async (t) => { await t.test('dentro', () => {}); assert.equal(frete(300), 0); });", FIXED.replace('? 0', '? (total > 250 ? 1 : 0)'), 'failed', /^testes: pioraram 1: \(falha que o relatório conta e não nomeia\)$/],
] as const) {
  test(`P22: ${name}: ${verdict}`, async (t) => {
    const world = new ProofWorld(t, { files: { 'tests/t.test.mjs': suite(before) }, project: { checks: [NODE] }, script: { implementer: [done(after), `answer('done');`] } });
    const { id, status } = await world.through();
    const [event] = finished(world, id, 'prove');
    assert.equal(event.verdict, verdict, status.detail);
    assert.match(event.summary, line);
  });
}

test('P22: de dois testes com o mesmo nome, apagar um aparece', async (t) => {
  const two = suite("test('a', () => assert.equal(frete(10), 15));\ntest('a', () => assert.equal(frete(20), 15));");
  const world = new ProofWorld(t, { files: { 'tests/t.test.mjs': two }, project: { checks: [NODE] }, script: { implementer: [`${write(two.replace(/\ntest\('a', \(\) => assert\.equal\(frete\(20\).*/, ''), 'tests/t.test.mjs')} ${done()}`] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  assert.equal(finished(world, id, 'prove')[0].summary, 'testes: sumiram ou foram pulados 1: tests/t.test.mjs > a');
});

test('P22: um teste que já falhava e foi apagado não segura a entrega, e o status diz', async (t) => {
  const red = suite("test('verde', () => {});\ntest('vermelho', () => assert.fail('x'));");
  const world = new ProofWorld(t, { files: { 'tests/t.test.mjs': red }, project: { checks: [NODE] }, script: { implementer: [`${write(red.replace(/\ntest\('vermelho.*/, ''), 'tests/t.test.mjs')} ${done()}`] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const lines = world.lines(id);
  assert.ok(lines.includes('- testes: 1 que já falhavam sumiram ou foram pulados: tests/t.test.mjs > vermelho'), lines.join('\n'));
});

test('P22: a ferramenta continua saindo com erro, mas nenhum teste falha mais: a pessoa é que diz se piorou', async (t) => {
  const code = `import fs from 'node:fs';\nconst old = !fs.readFileSync('src/total.mjs', 'utf8').includes('>=');\nfs.writeFileSync('/out/junit.xml', '<testsuites><testcase name="a">' + (old ? '<failure/>' : '') + '</testcase></testsuites>');\nprocess.exit(1);\n`;
  const world = new ProofWorld(t, { files: { 'checar.mjs': code }, project: { checks: [{ name: 'testes', command: ['node', 'checar.mjs'], junit: true }] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  const line = 'saiu com 1 sem nenhum teste falhando, e não dá para saber se piorou';
  assert.equal(finished(world, id, 'prove')[0].summary, `testes: ${line}`);
  assertState(await world.answer(id, 'accept'), 'delivered');
  assert.ok(world.lines(id).includes(`- testes: ${line}; aceito por você sem prova`));
});

test('P22: o relatório que não rodou teste nenhum vira aviso', async (t) => {
  const code = `import fs from 'node:fs';\nfs.writeFileSync('/out/junit.xml', '<testsuites/>');\n`;
  const world = new ProofWorld(t, { files: { 'checar.mjs': code }, project: { checks: [{ name: 'testes', command: ['node', 'checar.mjs'], junit: true }] } });
  const { id } = await world.through();
  assert.ok(world.lines(id).includes('atenção: testes não rodou nenhum teste no código antigo, e não vai mostrar se algo piorou'));
});

test('P22: a conta do fim do relatório do Node, a falha de um grupo e a etiqueta que não cabe', () => {
  const tally = (passed: number, failed: number, skipped = 0): object => ({ passed, failed, skipped });
  assert.deepEqual([...readJunit(report('<testsuite name="g"><testcase name="a"/></testsuite><!-- pass 1 --><!-- fail 2 --><!-- cancelled 1 -->'))!], [['g > a', tally(1, 0)], ['(falha que o relatório conta e não nomeia)', tally(0, 3)]]);
  assert.deepEqual([...readJunit(report('<testcase name="a"><failure><![CDATA[<!-- fail 9 -->]]></failure></testcase><!-- fail 1 -->'))!], [['a', tally(0, 1)]]);
  assert.deepEqual([...readJunit(report('<testsuite name="g"><error message="não montou"/></testsuite>'))!], [['g > (o grupo)', tally(0, 1)]]);
  assert.equal(readJunit(report(`<testcase name="a"${' x="1"'.repeat(1_000_000)}/>`)), undefined);
});

test('P22: a comparação conta cada teste de um nome', () => {
  const map = (passed: number, failed: number, skipped = 0): never => new Map([['a', { passed, failed, skipped }]]) as never;
  const say = (before: never, now: never): string => {
    const { worse, missing, known, dropped } = compareReports(before, now);
    return Object.entries({ worse, missing, known, dropped }).filter(([, names]) => names.length > 0).map(([name]) => name).join();
  };
  assert.equal(say(map(2, 1), map(1, 2)), 'worse');
  assert.equal(say(map(2, 1), map(2, 1)), 'known');
  assert.equal(say(map(2, 0), map(1, 0, 1)), 'missing');
  assert.equal(say(map(2, 0), map(0, 1)), 'worse,missing');
  assert.equal(say(map(1, 1), map(1, 0)), 'dropped');
  assert.equal(say(map(1, 1), map(2, 0)), '');
});

test('P6: um revisor antes da prova, ou que entrega sozinho com um defeito, é recusado', () => {
  const steps = proofSteps();
  const next = (name: string, more: object): Record<string, object> => ({ [name]: { ...steps[name], next: { ...(steps[name] as { next: object }).next, ...more } } });
  const errors = (extra: Record<string, object>): string[] => checkFlow(flow('approve', proofSteps(extra)));
  assert.deepEqual(errors(next('approve', { approved: 'review' })).filter((error) => error.startsWith('passo review')), ['passo review: é alcançado sem passar por passed de prove nem por accept, e não haveria o que revisar']);
  assert.deepEqual(errors(next('review', { defect: 'delivered' })), ['passo review: next.defect não pode levar a delivered: só a resposta de uma pessoa entrega com um defeito confirmado']);
  assert.equal(errors(next('review', { repeated: 'delivered' })).length > 0, true);
});

test('P35: a revisão de um código que mudou depois diz isso', async (t) => {
  const world = new ProofWorld(t, { project: { review: true }, script: { planner: ['plan();', `answer('product_question', { summary: 'qual?' });`], reviewer: [review([[looks('m.frete(-1)'), '0', { criterion: '1', text: 'negativo é cobrado' }]])] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.ok(world.lines(id).includes('revisão: 1 defeito confirmado'));
  fs.writeFileSync(world.runPath(id, 'worktree-1/src/total.mjs'), `${SOURCE}// à mão\n`);
  assertState(await world.answer(id, 'recheck'), 'waiting', undefined, 'ask_work');
  assert.equal(world.verdicts(id).at(-2), 'prove failed');
  assert.ok(world.lines(id).includes('revisão: 1 defeito confirmado, num código que mudou depois'), world.lines(id).join('\n'));
  assert.equal(world.status(id).reviewer.outdated, true);
});

test('P35: um achado consertado ao lado de um que não foi diz que foi consertado', async (t) => {
  const two = review([[looks('m.frete(-1)'), '0', { criterion: '1', text: 'negativo' }], [looks('m.frete(NaN)'), '0', { criterion: '1', text: 'não é número' }]]);
  const world = new ProofWorld(t, { project: { review: true }, script: { implementer: [done(), done('export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n')], reviewer: [two] } });
  const { id, status } = await world.through();
  assert.equal(world.calls(id, 'reviewer').length, 1, status.detail);
  assert.ok(world.lines(id).includes('- observação: negativo; não bloqueia: foi consertado: o código novo responde o esperado'), world.lines(id).join('\n'));
});

test('P26: o caso que passou do prazo mostra a última linha do que imprimiu', async (t) => {
  const slow = `import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nconsole.log('esperando o banco');\nif (frete(100) === 0) setTimeout(() => {}, 60000);\nelse fs.writeFileSync('/out/observed', '15');\n`;
  const steps = proofSteps({ prove: { ...proofSteps().prove, timeout_seconds: 1 } });
  const world = new ProofWorld(t, { steps, script: { tester: [proof({ 'case-1': [slow, '0'] })], implementer: [done(), `answer('done');`] } });
  const { id } = await world.through();
  assert.ok(world.lines(id).includes('- case-1: falhou: passou de 1 segundos: esperando o banco'), world.lines(id).join('\n'));
});

test('P26, P31: na aprovação de uma versão nova, a prova da anterior não aparece ao lado do ticket novo', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': 'precisa de internet' })] } });
  const { id } = await world.through();
  fs.writeFileSync(world.path('ticket.md'), freight().replace('devolve `0`', 'devolve `7`'));
  await world.answer(id, 'change_ticket');
  assert.equal(world.status(id).proof, undefined);
  assert.ok(!world.lines(id).some((line) => /a prova espera|^prova /.test(line)));
});

test('P28: o que a pessoa mudou à mão num arquivo protegido é desfeito, e ela fica sabendo', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': 'precisa de internet' })] }, project: { protected: ['package.json'] } });
  const { id } = await world.through();
  const file = world.runPath(id, 'worktree-1/package.json');
  fs.writeFileSync(file, '{"a":1}\n');
  const { code, err } = world.cli('answer', id, 'accept');
  assert.equal(code, 1);
  assert.equal(err, 'isto não pode mudar nesta execução, e foi desfeito na cópia: package.json\nconfira, e responda de novo\n');
  fs.writeFileSync(file, '{"a":1}\n');
  await world.answer(id, 'recheck');
  const notice = 'atenção: isto mudou na cópia fora da vez do agente, não pode mudar nesta execução, e foi desfeito: package.json';
  assert.ok(world.lines(id).includes(notice), world.lines(id).join('\n'));
  assertState(await world.answer(id, 'accept'), 'delivered');
  assert.ok(world.lines(id).includes(notice));
});

test('P18: um arquivo no lugar da pasta de um readonly é falha do código, e não da máquina', async (t) => {
  const world = new ProofWorld(t, {
    files: { 'libs/a.txt': 'x' }, project: { readonly: { 'libs/pronto': 'deps' } },
    script: { tester: [proof({ 'case-1': [CASE_1[0].replace("import * as m", "fs.readFileSync('libs/pronto/b.txt');\nimport * as m"), '0'] })], implementer: [`fs.rmSync('libs', { recursive: true }); fs.writeFileSync('libs', ''); ${done()}`, `answer('done');`] },
  });
  fs.mkdirSync(world.path('deps'));
  fs.writeFileSync(world.path('deps/b.txt'), '');
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.deepEqual([finished(world, id, 'prove')[0].verdict, finished(world, id, 'prove')[0].data.cases[0].why], ['failed', 'silent']);
});

test('P14: tirar a permissão de /out não vira problema da máquina', async (t) => {
  const shut = `import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nfs.writeFileSync('/out/observed', '15');\nif (frete(100) === 0) fs.chmodSync('/out', 0);\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [shut, '0'] })], implementer: [done(), `answer('done');`] } });
  const { id } = await world.through();
  assert.equal(finished(world, id, 'prove')[0].verdict, 'failed');
});

for (const [name, tester, problem] of [
  ['mais de 1000 arquivos', `for (let i = 0; i < 1000; i++) fs.writeFileSync('.ovenbird/n' + i, ''); ${proof()}`, /^são mais de 1000 arquivos$/m],
  ['um caminho longo demais', `const back = process.cwd(); process.chdir('.ovenbird'); for (let i = 0; i < 20; i++) { fs.mkdirSync('d'.repeat(250)); process.chdir('d'.repeat(250)); } process.chdir(back); ${proof()}`, /é um caminho longo demais/],
  ['um caractere nulo no comando', `prove(${JSON.stringify({ 'case-1': CASE_1 })}, { cases: [{ case: 'case-1', command: ['node', 'a\\0b'], expected: '0' }, { case: 'case-2', cannot: 'x' }] });`, /^case-1: o comando tem um caractere nulo$/],
] as const) {
  test(`P2: ${name} é prova quebrada, e não uma execução parada`, async (t) => {
    const world = new ProofWorld(t, { script: { tester: [tester, `fs.rmSync('.ovenbird', { recursive: true }); fs.mkdirSync('.ovenbird'); ${proof()}`] } });
    const { id, status } = await world.through();
    assert.match(finished(world, id, 'prove_old')[0].summary, problem);
    assertState(status, 'delivered');
  });
}

test('P2: exatamente 1000 arquivos cabem, e um deles pode se chamar __proto__', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [`for (let i = 0; i < 997; i++) fs.writeFileSync('.ovenbird/n' + i, ''); fs.writeFileSync('.ovenbird/__proto__', ''); ${proof()}`] } });
  assertState((await world.through()).status, 'delivered');
});

test('P15: cada termo da resposta precisa estar entre crases, e não só um deles', () => {
  const seen = "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/work/src/x.mjs'";
  assert.notEqual(missingCode(seen, 'hoje aparece `Cannot find module`'), undefined);
  assert.equal(missingCode(seen, `hoje aparece \`${seen}\``), undefined);
});

test('P19: o disco cheio não derruba quem guarda a saída de um programa', () => {
  const log = openLog('/dev/full');
  log('x');
  log(Buffer.from('y'));
  log.close();
});

test('P33: um achado chamado por um shell também conta', () => {
  const given = { text: 'x', at: '', command: ['sh', '-c', 'node .ovenbird/review/a.mjs'], expected: '0' };
  assert.equal(findingProblem(given, [], { 'review/a.mjs': '' }), undefined);
  assert.match(findingProblem({ ...given, command: ['sh', '-c', 'node x.mjs'] }, [], { 'review/a.mjs': '' })!, /nenhum programa dele/);
});
