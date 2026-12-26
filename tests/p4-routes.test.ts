import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { finished } from './agents.ts';
import { assertState, CASE_1, done, FIXED, freight, proof, proofSteps, ProofWorld, sees, SOURCE, write } from './proofs.ts';
import { caseText } from './tickets.ts';
import { person } from './world.ts';

const wrong = (n: number): string => done(SOURCE.replace(': 15', `: ${n}`));

test('P15: um import quebrado e um nome que não existe voltam ao testador, com o motivo e o fim da saída; na segunda, a pessoa é chamada', async (t) => {
  const missing = `import { nada } from '../src/total.mjs';\nimport fs from 'node:fs';\nfs.writeFileSync('/out/observed', nada());\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [missing, '0'] }), proof({ 'case-1': [sees('m.nada'), '0'] })] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_proof');
  const [first, second] = finished(world, id, 'prove_old');
  assert.deepEqual([first.verdict, first.data.cases[0].why, second.verdict, second.data.cases[0].why], ['broken_proof', 'silent', 'broken_proof', 'missing_code']);
  assert.match(world.calls(id, 'tester')[1]!.prompt, /case-1, no código de partida: não respondeu: Node\.js v[^]*case-1 imprimiu, no fim:\n[^]*does not provide an export named 'nada'/);
  assert.equal(world.calls(id, 'planner').length, 0);
  const why = 'a resposta `undefined` parece código ausente; se ela é o próprio defeito, escreva `undefined` entre crases neste caso ou no critério dele, e responda change_ticket';
  assert.equal(second.summary, `case-1: ${why}`);
  assert.ok(world.lines(id).includes(`- case-1: prova quebrada: ${why}`));
  assert.ok(world.lines(id).includes('prova 2, no código antigo:'));
});

test('P15: quando o ticket traz o erro entre crases, ele é o próprio defeito', async (t) => {
  const text = freight().replace('devolve `0`', 'devolve `0`, e não `TypeError: nada is not a function`');
  const crash = `import * as m from '../src/total.mjs';\nimport fs from 'node:fs';\nlet seen;\ntry { seen = m.nada(); } catch (e) { seen = String(e); }\nfs.writeFileSync('/out/observed', String(m.frete(100) === 0 ? 0 : 'TypeError: nada is not a function'));\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [crash, '0'] })] } }, text);
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(finished(world, id, 'prove_old')[0].data.cases[0].why, 'different');
});

test('P15, P18: um programa que passa do prazo é prova quebrada no código antigo e falha no novo, mesmo tendo respondido', async (t) => {
  const slow = (when: string): string => `import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nfs.writeFileSync('/out/observed', String(frete(100)));\nif (${when}) setTimeout(() => {}, 60000);\n`;
  const steps = proofSteps({ prove_old: { ...proofSteps().prove_old, timeout_seconds: 1 }, prove: { ...proofSteps().prove, timeout_seconds: 1 } });
  const world = new ProofWorld(t, { steps, script: { tester: [proof({ 'case-1': [slow('true'), '0'] }), proof({ 'case-1': [slow('frete(100) === 0'), '0'] })] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.deepEqual([finished(world, id, 'prove_old')[0].verdict, finished(world, id, 'prove_old')[0].summary], ['broken_proof', 'case-1: passou de 1 segundos']);
  assert.deepEqual([finished(world, id, 'prove')[0].verdict, finished(world, id, 'prove')[0].summary], ['failed', 'case-1: passou de 1 segundos']);
  assert.ok(world.lines(id).includes('- case-1: falhou: passou de 1 segundos'));
});

test('P16: um defeito que não aparece chama a pessoa antes de pagar quem planeja; a prova refeita tem outro número', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [sees('m.frete(101)'), '0'] }), proof()] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_proof');
  assert.deepEqual([world.calls(id, 'planner').length, world.calls(id, 'implementer').length], [0, 0]);
  assert.ok(world.lines(id).includes('- case-1: já passa, e precisava falhar: veio `0`'));
  assertState(await world.answer(id, 'redo_proof'), 'delivered');
  assert.deepEqual(finished(world, id, 'write_proof').map((event) => event.data.proof.number), [1, 2]);
  assert.ok(fs.existsSync(world.runPath(id, 'proof-1/case-1.mjs')) && fs.existsSync(world.runPath(id, 'proof-2/case-1.mjs')));
});

test('P16: nenhum caso que precisa falhar tem programa: not_reproduced', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': 'precisa de internet' })] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_proof');
  assert.equal(finished(world, id, 'prove_old')[0].verdict, 'not_reproduced');
  assert.ok(world.lines(id).includes('- case-1: não dá para testar: precisa de internet'));
});

test('P16: numa funcionalidade em que tudo já passava, a execução segue, e o aviso fica até o fim', async (t) => {
  const text = freight({ kind: '**Kind**: feature', cases: `${caseText('case-1', { level: 'api', expected: '`0`' })}\n${caseText('case-2', { criterion: '2', level: 'api', expected: '`15`' })}` });
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [sees('m.frete(101)'), '0'] })] } }, text);
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.ok(world.lines(id).includes('atenção: todos os casos já passavam antes da mudança; a prova não mostra que ela fez diferença'));
});

test('P17: no código novo, uma falha vence um caso que não rodou, que é sempre inconclusive e nunca roda', async (t) => {
  const text = freight({ cases: `${caseText('case-1', { old_code: 'fails', level: 'api', expected: '`0`' })}\n${caseText('case-2', { criterion: '2', level: 'screen', expected: '`15`' })}` });
  const world = new ProofWorld(t, { script: { tester: [`prove(${JSON.stringify({ 'case-1': CASE_1 })});`], implementer: [wrong(3), done()] } }, text);
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  assert.deepEqual(finished(world, id, 'prove').map(({ verdict }) => verdict), ['failed', 'inconclusive']);
  assert.equal(finished(world, id, 'prove')[1].summary, 'case-2: não deu para testar: caso de tela');
  assert.deepEqual(fs.readdirSync(world.evidence(id, 'prove', 1)), ['case-01-case-1']);
});

test('P18, P20: programa que não responde no código novo é falha, vai ao planejador com o fim da saída, e na segunda vez igual a pessoa é chamada', async (t) => {
  const broken = done('export const outro = 1;\n');
  const late = `console.log('começo-' + 'x'.repeat(3000)); const m = await import('../src/total.mjs');\nconsole.log(Math.random(), 'fim-da-saida');\n(await import('node:fs')).writeFileSync('/out/observed', String(m.frete(100)));\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [late, '0'] })], implementer: [broken, `${write('export const outro = 2;\n')} answer('done');`, done()] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  const [first, second] = finished(world, id, 'prove');
  assert.deepEqual([first.verdict, first.failure, first.data.cases[0].why], ['failed', second.failure, 'silent']);
  assert.match(first.summary, /^case-1: esperado 0, não respondeu\ncase-2: esperado 15, não respondeu$/);
  const { prompt } = world.calls(id, 'planner')[1]!;
  assert.match(prompt, /case-1 imprimiu, no fim:\n[^]*fim-da-saida/);
  assert.doesNotMatch(prompt, /começo-/);
  assertState(await world.answer(id, 'continue'), 'delivered');
});

test('P19: um programa que não existe na caixa é repetido uma vez, e vira environment; o que imita o erro do bwrap, não', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [`fs.writeFileSync('.ovenbird/a.mjs', ''); answer('proof_ready', { cases: [{ case: 'case-1', command: ['programa-que-nao-ha'], expected: '0' }, { case: 'case-2', command: ['node', '.ovenbird/a.mjs'], expected: '15' }] });`] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_proof');
  const [event] = finished(world, id, 'prove_old');
  assert.deepEqual([event.verdict, event.data.cases[0].why, event.data.cases[1].why], ['environment', 'not_started', 'silent']);
  assert.match(event.summary, /^case-1: a máquina não conseguiu rodar: bwrap: execvp programa-que-nao-ha: No such file or directory$/);
  const faker = `console.error('bwrap: execvp x: No such file or directory');\nprocess.exit(1);\n`;
  const other = new ProofWorld(t, { script: { tester: [proof({ 'case-2': [faker, '15'] })] } });
  const second = await other.through();
  assertState(second.status, 'waiting', undefined, 'ask_work');
  assert.equal(finished(other, second.id, 'prove')[0].data.cases[1].why, 'silent');
});

test('P19: uma caixa que não abre só na primeira vez não muda nada', async (t) => {
  const world = new ProofWorld(t);
  const id = world.run();
  await world.settled(id);
  // Falha uma vez, no primeiro caso da prova.
  const real = world.env.PATH!.split(':').map((dir) => `${dir}/bwrap`).find((file) => fs.existsSync(file))!;
  fs.writeFileSync(world.path('bin/bwrap'), `#!/bin/sh\nif [ -d "${world.runPath(id, 'evidence')}" ] && [ ! -e "${world.home}/falhou" ]; then touch "${world.home}/falhou"; echo "bwrap: sem sorte" >&2; exit 1; fi\nexec ${real} "$@"\n`, { mode: 0o755 });
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.ok(fs.existsSync(world.path('falhou')));
});

test('P20: a mesma falha seguida chama na segunda; respostas diferentes, não; e no status só conta a prova no código novo', async (t) => {
  const world = new ProofWorld(t, { script: { implementer: [wrong(14), wrong(13), wrong(13)] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  const failures = finished(world, id, 'prove').map(({ failure }) => failure);
  assert.equal(failures.length, 3);
  assert.notEqual(failures[0], failures[1]);
  assert.equal(failures[1], failures[2]);
  assert.match(failures[1], /^case-1, case-2 \([0-9a-f]{8}\)$/);
  assert.equal(finished(world, id, 'prove')[0].summary, 'case-1: esperado 0, veio 14\ncase-2: esperado 15, veio 14');
  assert.deepEqual(status.attempts.map(({ check }: { check: { step: string; verdict: string } }) => [check.step, check.verdict]), Array(3).fill(['prove', 'failed']));
});

test('P20: uma prova refeita recomeça a contagem da mesma falha', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [CASE_1[0], '7'] }), proof({ 'case-1': [CASE_1[0], '8'] })], implementer: [done(), `answer('done');`] } });
  const { id } = await world.through();
  await world.answer(id, 'redo_proof', 'o esperado é outro');
  assert.deepEqual(world.verdicts(id).slice(-6), ['write_proof proof_ready', 'prove_old ready_changed', 'prove failed', 'plan planned', 'implement no_change', 'prove failed']);
});

test('P21: o mesmo código que falha e depois passa entrega, com o aviso até o fim', async (t) => {
  const world = new ProofWorld(t, { script: { implementer: [done(), `answer('done');`] } });
  // O caso lê uma pasta de fora, que muda entre uma prova e outra.
  world.write({ ticket: freight(), project: { runtime: 'claude.json', protected: [], checks: [], review: false, readonly: { sorte: 'sorte' } } });
  fs.mkdirSync(world.path('sorte'));
  world.claude({
    tester: [proof({ 'case-2': [`import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nfs.writeFileSync('/out/observed', String(frete(100) === 0 && !fs.existsSync('sorte/sim') ? 'azar' : 15));\n`, '15'] })],
    planner: ['plan();', `while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); plan({ reason: 'x' });`], implementer: [done(), `answer('done');`],
  });
  const id = await world.approved();
  await world.called(id, 'planner', 2);
  fs.writeFileSync(world.path('sorte/sim'), '');
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(world.verdicts(id).slice(-5), ['prove failed', 'plan planned', 'implement no_change', 'prove passed', 'review skipped']);
  assert.ok(world.lines(id).includes('atenção: este mesmo código falhou na prova anterior: case-2'), world.lines(id).join('\n'));
  assert.equal(world.delivered(id, 'src/total.mjs'), FIXED);
});

test('P15: rodar no código antigo sem prova nenhuma responde broken_proof, e o testador é chamado', async (t) => {
  const ask = `answer('product_question', { summary: 'qual?' });`;
  const world = new ProofWorld(t, { script: { tester: [ask, ask, proof()] }, steps: proofSteps({ ask_tester: person({ again: 'write_proof', skip: 'prove_old', cancel: 'cancelled' }) }) });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_tester');
  await world.answer(id, 'skip');
  assert.deepEqual(world.verdicts(id).slice(0, 3), ['write_proof product_question', 'prove_old broken_proof', 'write_proof product_question']);
  assert.equal(finished(world, id, 'prove_old')[0].summary, 'ninguém escreveu a prova ainda');
  assertState(await world.answer(id, 'again'), 'delivered');
});
