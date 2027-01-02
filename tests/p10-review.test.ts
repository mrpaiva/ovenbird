import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { openLog } from '../src/system/log.ts';
import { checkFlow } from '../src/run/flow.ts';
import { findingProblem } from '../src/proof/findings.ts';
import { compareReports, readJunit } from '../src/proof/junit.ts';
import { missingCode } from '../src/proof/proof.ts';
import { agent, AgentWorld, finished } from './agents.ts';
import { assertState, CASE_1, done, FIXED, freight, proof, proofSteps, ProofWorld, read, review, sees, SOURCE, write } from './proofs.ts';
import { flow, script } from './world.ts';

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
  const { id, status } = await world.throughFailing();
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
  const unnamed = '(falha que o relatório conta e não nomeia)';
  assert.deepEqual([...readJunit(report('<testsuite name="g"><testcase name="a"/></testsuite><!-- pass 1 --><!-- fail 2 --><!-- cancelled 1 -->'))!], [['g > a', ['passed']], [unnamed, ['failed', 'failed', 'failed']]]);
  assert.deepEqual([...readJunit(report('<testcase name="a"><failure><![CDATA[<!-- fail 9 -->]]></failure></testcase><!-- fail 1 -->'))!], [['a', ['failed']]]);
  assert.deepEqual([...readJunit(report('<testsuite name="g"><error message="não montou"/></testsuite>'))!], [['g > (o grupo)', ['failed']]]);
  assert.equal(readJunit(report(`<testcase name="a"${' x="1"'.repeat(1_000_000)}/>`)), undefined);
});

test('P22: a comparação conta cada teste de um nome, e olha a posição dele', () => {
  const say = (before: string, now: string, name = 'a'): string => {
    const map = (text: string): never => new Map([[name, [...text].map((letter) => ({ P: 'passed', F: 'failed', S: 'skipped' })[letter])]]) as never;
    const { worse, missing, known, unclear, dropped } = compareReports(map(before), map(now));
    return Object.entries({ worse, missing, known, unclear, dropped }).filter(([, names]) => names.length > 0).map(([list]) => list).join();
  };
  for (const [before, now, expected] of [
    ['PPF', 'PFF', 'worse,known'], ['PPF', 'PPF', 'known'], ['PFP', 'PPF', 'unclear'], ['PF', 'PPF', 'unclear'], ['PF', 'PFP', 'unclear'], ['SF', 'FP', 'unclear'], ['F', 'PF', 'unclear'], ['F', 'F', 'known'],
    ['PP', 'PS', 'missing'], ['PP', 'F', 'worse,missing'], ['PF', 'P', 'missing'], ['F', '', 'dropped'], ['FF', 'F', 'unclear,dropped'], ['PF', 'PP', ''], ['PF', 'F', 'missing,unclear'],
    ['PS', 'SP', 'missing'], ['PFS', 'SFP', 'missing,known'], ['PF', 'PS', 'dropped'], ['P', 'SP', 'missing'], ['F', 'S', 'dropped'], ['F', 'P', ''], ['S', 'P', ''], ['P', 'PP', ''],
  ] as const) assert.equal(say(before, now), expected, `${before} ${now}`);
  assert.equal(say('F', 'F', '(falha que o relatório conta e não nomeia)'), 'unclear');
});

test('P22: sem entrar nem sair teste, nenhum que passava deixa de passar calado, e nada para à toa', () => {
  const all = (length: number): string[] => (length === 0 ? [''] : all(length - 1).flatMap((rest) => ['P', 'F', 'S'].map((letter) => letter + rest)));
  const map = (text: string): never => new Map([['a', [...text].map((letter) => ({ P: 'passed', F: 'failed', S: 'skipped' })[letter])]]) as never;
  for (const length of [1, 2, 3, 4]) {
    for (const before of all(length)) {
      for (const now of all(length)) {
        const { worse, missing, unclear } = compareReports(map(before), map(now));
        const pairs = [...before].map((letter, i) => letter + now[i]);
        assert.equal(worse.length + missing.length + unclear.length > 0, pairs.some((pair) => ['PF', 'PS', 'SF'].includes(pair)), `${before} ${now}`);
      }
    }
  }
});

test('P22: cem grupos um dentro do outro são lidos, e cento e um não; um nome enorme é cortado', () => {
  const nest = (groups: number): string => report(`${'<testsuite name="g">'.repeat(groups)}<testcase name="a"><failure/></testcase>${'</testsuite>'.repeat(groups)}`);
  assert.deepEqual([...readJunit(nest(3))!], [['g > g > g > a', ['failed']]]);
  assert.equal(readJunit(nest(100))!.size, 1);
  assert.equal(readJunit(nest(101)), undefined);
  const long = 'x'.repeat(200_000);
  const names = [...readJunit(report(`<testcase name="${long}a"/><testcase name="${long}b"/>`))!.keys()];
  assert.equal(names.length, 2, 'dois nomes que só mudam no fim são dois testes');
  assert.ok(names.every((name) => name.startsWith('x'.repeat(500)) && name.length < 600));
  const start = performance.now();
  assert.equal(readJunit(report(`<testsuite name="${long}">${'<testcase name="a"><failure/></testcase>'.repeat(5000)}</testsuite>`))!.size, 1);
  const groups = Array.from({ length: 100 }, (_, i) => `<testsuite name="${`${i}`.padEnd(499, 'y')}">`).join('');
  const tests = Array.from({ length: 4000 }, (_, i) => `<testcase name="${i}"/>`).join('');
  assert.equal(readJunit(report(`${groups}${tests}${'</testsuite>'.repeat(100)}`))!.size, 4000);
  assert.ok([...readJunit(report(`${groups}${tests}${'</testsuite>'.repeat(100)}`))!.keys()].every((name) => name.length < 600), 'o caminho dos grupos também tem limite');
  assert.equal(readJunit(report(`${'<a>'.repeat(60_000)}${'<testcase name="a"/>'.repeat(28_000)}${'</a>'.repeat(60_000)}`))!.size, 1);
  assert.equal(readJunit(report(`<testcase name="a">${'<a>'.repeat(80_000)}${'</a>'.repeat(80_000)}</testcase>`))!.size, 1);
  assert.ok(performance.now() - start < 5000);
});

test('P22: grupos e arquivos com o mesmo nome não juntam dois testes', () => {
  const inside = '<failure/>';
  assert.equal(readJunit(report(`<testsuite name="a">${inside}<testsuite name="a">${inside}</testsuite></testsuite>`))!.size, 2);
  assert.equal(readJunit(report('<testsuite name="a"><testcase name="t"/><testsuite name="a"><testcase name="t"/></testsuite><testsuite name=""><testcase name="u"/></testsuite></testsuite>'))!.size, 3);
  assert.equal(readJunit(report('<testsuite name="a"><testsuite name="b"><testcase name="t" file="a"/><testcase name="t" file="b"/></testsuite></testsuite>'))!.size, 2);
});

test('P22: muitos testes com o mesmo nome, e um número qualquer no fim do relatório, não prendem o condutor', () => {
  const start = performance.now();
  assert.equal(readJunit(report('<testcase name="a"/>'.repeat(100_000)))!.get('a')!.length, 100_000);
  assert.equal(readJunit(report('<testcase name="a"/><!-- fail 4000000000 -->'))!.get('(falha que o relatório conta e não nomeia)')!.length, 1000);
  assert.equal(readJunit(report(`${'<testsuite name="g">'.repeat(4000)}${'<testcase name="a"/>'.repeat(400)}${'</testsuite>'.repeat(4000)}`)), undefined);
  assert.ok(performance.now() - start < 5000);
});

for (const [name, before, about] of [
  ['um laço com o mesmo nome', "for (const [n, r] of [[10, 15], [100, 0], [300, 0]]) test('tabela', () => assert.equal(frete(n), r));", 'tests/t.test.mjs > tabela'],
  ['testes que têm outros dentro', "test('cem', async (t) => { await t.test('x', () => {}); assert.equal(frete(100), 0); });\ntest('caro', async (t) => { await t.test('x', () => {}); assert.equal(frete(300), 0); });", '(falha que o relatório conta e não nomeia)'],
] as const) {
  test(`P22: um conserta e outro quebra, em ${name}: a pessoa é que diz`, async (t) => {
    const world = new ProofWorld(t, { files: { 'tests/t.test.mjs': suite(before) }, project: { checks: [NODE] }, script: { implementer: [done(FIXED.replace('? 0', '? (total > 250 ? 1 : 0)'))] } });
    const { id, status } = await world.through();
    assertState(status, 'waiting', undefined, 'ask_unproven');
    assert.equal(finished(world, id, 'prove')[0].summary, `testes: falham como antes, mas podem não ser os mesmos: ${about}`);
    assert.ok(world.lines(id).includes(`- testes: falham como antes, mas podem não ser os mesmos: ${about}`));
  });
}

test('P34: um script da pessoa que devolve um campo review não é uma revisão', async (t) => {
  const world = new AgentWorld(t, { scripts: { prove: `console.log(JSON.stringify({ verdict: 'failed', failure: 'x', data: { review: 'pendente' } }));` } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.state, 'waiting', status.detail);
  assert.ok(world.calls(id, 'planner').length > 1);
});

test('P6: um revisor antes da prova, ou que entrega sozinho com um defeito, é recusado', () => {
  const steps = proofSteps();
  const next = (name: string, more: object): Record<string, object> => ({ [name]: { ...steps[name], next: { ...(steps[name] as { next: object }).next, ...more } } });
  const errors = (extra: Record<string, object>): string[] => checkFlow(flow('approve', proofSteps(extra)));
  assert.deepEqual(errors(next('approve', { approved: 'review' })).filter((error) => error.startsWith('passo review')), ['passo review: é alcançado sem passar por passed de prove nem por accept, e não haveria o que revisar']);
  const refused = (verdict: string): string[] => [`passo review: next.${verdict} chega a delivered sem outra revisão nem a resposta de uma pessoa, e o defeito confirmado seria entregue`];
  assert.deepEqual(errors(next('review', { defect: 'delivered' })), refused('defect'));
  assert.deepEqual(errors({ ...next('review', { repeated: 'note' }), note: script('note', { done: 'delivered', failed: 'ask_review' }) }), refused('repeated'));
  assert.deepEqual(errors({ ...next('review', { defect: 'replan' }), replan: agent('planner', { planned: 'implement', product_question: 'ask_work', exhausted: 'delivered' }, { max_visits: 1 }) }), refused('defect'));
  // Uma triagem depois da prova pularia a revisão também na volta, com o defeito no código.
  assert.deepEqual(errors({ ...next('prove', { passed: 'gate' }), gate: script('gate', { big: 'review', small: 'delivered' }) }), refused('defect'));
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

test('P35: o implementador só perguntou, sem mexer: a revisão continua sendo deste código', async (t) => {
  const ask = `answer('contradiction', { summary: 'e agora?', stop: { reason: 'missing', tried: ['x'] } });`;
  const world = new ProofWorld(t, { project: { review: true }, script: { implementer: [done(), ask], reviewer: [review([[looks('m.frete(-1)'), '0', { criterion: '1', text: 'negativo é cobrado' }]])] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.ok(world.lines(id).includes('revisão: 1 defeito confirmado'), world.lines(id).join('\n'));
  fs.writeFileSync(world.runPath(id, 'worktree-1/src/total.mjs'), `${FIXED}// à mão\n`);
  assertState(await world.answer(id, 'continue'), 'waiting', undefined, 'ask_work');
  assert.ok(world.lines(id).includes('revisão: 1 defeito confirmado, num código que mudou depois'), 'desta vez, quem mexeu foi a pessoa');
});

test('P34: num fluxo com prova, o campo review de um script também não se passa pela revisão', async (t) => {
  const steps = proofSteps({ prove: { ...proofSteps().prove, next: { ...(proofSteps().prove as { next: object }).next, passed: 'lint' } }, lint: script('lint', { done: 'review', failed: 'ask_work' }) });
  const lint = `console.log(JSON.stringify({ verdict: 'done', data: { review: { number: 1, files: {}, findings: [] } } }));`;
  const world = new ProofWorld(t, { project: { review: true }, steps, scripts: { lint }, script: { implementer: [done(), done('export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n')], reviewer: [review([[looks('m.frete(-1)'), '0', { criterion: '1' }]]), review()] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(world.calls(id, 'reviewer').length, 2);
});

test('P35: o implementador mexeu depois da revisão e parou: a revisão já é de outro código', async (t) => {
  const stop = `${write(`${FIXED}// mexi\n`)} answer('contradiction', { summary: 'e agora?', stop: { reason: 'missing', tried: ['x'] } });`;
  const world = new ProofWorld(t, { project: { review: true }, script: { implementer: [done(), stop], reviewer: [review([[looks('m.frete(-1)'), '0', { criterion: '1', text: 'negativo é cobrado' }]])] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.ok(world.lines(id).includes('revisão: 1 defeito confirmado, num código que mudou depois'), world.lines(id).join('\n'));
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
  // Em qualquer resposta que continua: adiante, seria desfeito sem ela saber.
  fs.writeFileSync(file, '{"a":1}\n');
  assert.equal(world.cli('answer', id, 'recheck').err, err);
  assertState(await world.answer(id, 'accept'), 'delivered');
  assert.doesNotMatch(read(world.runPath(id, 'changes.patch')), /package\.json/);
});

test('P28: o que mudou num arquivo protegido com a execução parada por erro é desfeito, e o status diz', async (t) => {
  const world = new ProofWorld(t, { script: { implementer: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); ${done()}`] }, project: { protected: ['package.json'] } });
  const id = await world.approved();
  await world.called(id, 'implementer');
  fs.appendFileSync(world.runPath(id, 'proof-1/case-1.mjs'), '// x');
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  assertState(await world.settled(id), 'failed', 'proof_altered');
  fs.writeFileSync(world.runPath(id, 'proof-1/case-1.mjs'), CASE_1[0]);
  fs.writeFileSync(world.runPath(id, 'worktree-1/package.json'), '{"a":1}\n');
  world.cli('resume', id);
  assertState(await world.settled(id), 'delivered');
  const notice = 'atenção: isto mudou na cópia fora da vez do agente, não pode mudar nesta execução, e foi desfeito: package.json';
  assert.ok(world.lines(id).includes(notice), world.lines(id).join('\n'));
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

for (const [name, project, implementer] of [
  ['um arquivo no lugar da pasta', { node_modules: 'deps' }, "fs.writeFileSync('node_modules', 'x');"],
  ['um arquivo no lugar da pasta, escrita com barra no fim,', { 'node_modules/': 'deps' }, "fs.writeFileSync('node_modules', 'x');"],
  ['uma pasta no lugar do arquivo', { 'dados.txt': 'deps/b.txt' }, "fs.mkdirSync('dados.txt'); fs.writeFileSync('dados.txt/a', '');"],
] as const) {
  test(`P18: ${name} de um readonly também é falha do código`, async (t) => {
    const file = Object.keys(project)[0] === 'dados.txt' ? 'dados.txt' : 'node_modules/b.txt';
    const world = new ProofWorld(t, { project: { readonly: project }, script: { tester: [proof({ 'case-1': [CASE_1[0].replace('import * as m', `fs.readFileSync('${file}');\nimport * as m`), '0'] })], implementer: [`${implementer} ${done()}`, `answer('done');`] } });
    fs.mkdirSync(world.path('deps'));
    fs.writeFileSync(world.path('deps/b.txt'), '');
    const { id, status } = await world.through();
    assertState(status, 'waiting', undefined, 'ask_work');
    assert.deepEqual([finished(world, id, 'prove')[0].verdict, finished(world, id, 'prove')[0].data.cases[0].why], ['failed', 'silent']);
  });
}

test('P34: o programa de um achado chega ao planejador com o que ele importa, qualquer que seja o jeito de escrever o caminho', async (t) => {
  const main = `import { x } from './ajuda.mjs';\n${looks('m.frete(x)')}`;
  const reviewer = `fs.writeFileSync('.ovenbird/review/ajuda.mjs', 'export const x = -1;\\n'); fs.writeFileSync('.ovenbird/review/outro.mjs', 'nada a ver'); review(${JSON.stringify([[main, '0', { criterion: '1', command: ['node', '.ovenbird/./review/1.mjs'] }]])});`;
  const world = new ProofWorld(t, { project: { review: true }, script: { implementer: [done(), done('export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n')], reviewer: [reviewer, review()] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const { prompt } = world.calls(id, 'planner')[1]!;
  assert.match(prompt, /\.ovenbird\/review\/1\.mjs:\nimport \{ x \}/);
  assert.match(prompt, /\.ovenbird\/review\/ajuda\.mjs:\nexport const x = -1;/);
  assert.doesNotMatch(prompt, /nada a ver/);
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
