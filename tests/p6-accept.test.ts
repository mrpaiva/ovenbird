import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { finished } from './agents.ts';
import { assertState, CASE_1, done, FIXED, freight, proof, proofSteps, ProofWorld, review, sees, SOURCE, STRAIGHT } from './proofs.ts';
import { caseText } from './tickets.ts';
import { kill, person, until } from './world.ts';

/** O segundo caso não tem como ser testado, e o teste do projeto some com a mudança. */
const open = (extra: object = {}): object => ({ tester: [proof({ 'case-2': 'precisa de internet' })], ...extra });
const VANISH = { name: 'testes', command: ['node', 'checar.mjs'], junit: true };
const CHECK = `import fs from 'node:fs';\nconst old = !fs.readFileSync('src/total.mjs', 'utf8').includes('>=');\nfs.writeFileSync('/out/junit.xml', '<testsuites><testcase name="a"/>' + (old ? '<testcase name="b"/>' : '') + '</testsuites>');\n`;
const answered = (world: ProofWorld, id: string): any[] => world.events(id).filter((event) => event.type === 'answered');

test('P24: accept grava os casos e os testes sem prova, segue para a revisão e fica no status até o fim', async (t) => {
  const world = new ProofWorld(t, { script: open(), project: { checks: [VANISH] }, files: { 'checar.mjs': CHECK } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  assert.ok(world.lines(id).includes('- case-2: não deu para testar: precisa de internet'));
  assertState(await world.answer(id, 'accept', 'testei à mão'), 'delivered');
  const { unproven, unproven_checks: checks, verdict, text } = answered(world, id).at(-1);
  assert.deepEqual([verdict, text, unproven, checks], ['accept', 'testei à mão', ['case-2'], ['testes']]);
  assert.equal(world.verdicts(id).at(-1), 'review skipped');
  const lines = world.lines(id);
  assert.ok(lines.includes('- case-2: não deu para testar: precisa de internet; aceito por você sem prova'), lines.join('\n'));
  assert.ok(lines.includes('- testes: sumiram ou foram pulados 1: b; aceito por você sem prova'));
  assert.deepEqual(world.status(id).proof.cases.map((item: { accepted?: true }) => item.accepted), [undefined, true]);
  const { out } = world.cli('stats');
  assert.match(out, /^\s*aceitos sem prova: 2 em 1 das 1 entregas$/m);
  const stats = JSON.parse(world.cli('stats', '--json').out);
  assert.deepEqual((stats.projects?.[0] ?? stats[0] ?? stats).unproven, { cases: 1, checks: 1, deliveries: 1 });
});

test('P27: sem nada aceito, a linha não aparece', async (t) => {
  const world = new ProofWorld(t);
  assertState((await world.through()).status, 'delivered');
  assert.doesNotMatch(world.cli('stats').out, /sem prova/);
});

test('P24: uma resposta chamada accept num passo sem accepts é uma resposta comum', async (t) => {
  const steps = proofSteps({ ask_work: person({ accept: 'plan', cancel: 'cancelled' }) });
  const world = new ProofWorld(t, { steps, script: { ...open(), implementer: [done(SOURCE.replace('15', '16')), `answer('done');`, done()] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assertState(await world.answer(id, 'accept'), 'waiting', undefined, 'ask_unproven');
  assert.equal(answered(world, id).at(-1).unproven, undefined);
  assert.ok(!world.lines(id).some((line) => line.includes('aceito por você')));
});

test('P25: o código muda depois do aceite, e a mesma pergunta volta', async (t) => {
  const defect = review([[sees("m.frete(100) + '/' + m.frete(200)", '../../src/total.mjs'), '0/0', { criterion: '1' }], [sees('m.frete(-1)', '../../src/total.mjs'), '0', { criterion: '1', text: 'negativo é cobrado' }]]);
  const world = new ProofWorld(t, {
    script: open({ implementer: [done(), done(FIXED.replace('(total >= 100', '(total < 0 || total >= 100'))], reviewer: [defect, review()] }), project: { review: true },
  });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  const again = await world.answer(id, 'accept');
  assert.deepEqual(finished(world, id, 'review')[0].data.review.findings.map((f: any) => [f.confirmed, f.observed, f.reason]), [[false, '0/0', 'o código novo responde o esperado'], [true, '15', undefined]]);
  assertState(again, 'waiting', undefined, 'ask_unproven');
  assert.deepEqual(world.verdicts(id).slice(-4), ['review defect', 'plan planned', 'implement done', 'prove inconclusive']);
  assert.ok(world.lines(id).includes('- case-2: não deu para testar: precisa de internet'), 'o aceite antigo não vale para o código novo');
  assertState(await world.answer(id, 'accept'), 'delivered');
});

test('P26: os dois textos do status, inteiros, e o mesmo no --json', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [CASE_1[0], '1'] })], implementer: [done(), `answer('done');`] } });
  const id = world.run();
  await world.settled(id);
  assert.equal(world.status(id).proof, undefined);
  assert.ok(!world.lines(id).some((line) => line.startsWith('prova ')));
  world.approve(id);
  await world.settled(id);
  const lines = world.lines(id);
  const at = lines.indexOf('prova 1, escrita antes do código:');
  assert.deepEqual(lines.slice(at, at + 8), [
    'prova 1, escrita antes do código:', '- case-1: falhou: esperado `1`, veio `0`', '- case-1: o ticket diz "devolve `0`"',
    '- case-2: passou: esperado `15`; antes da mudança já passava', '- case-2: o ticket diz "devolve `15`"',
    'testes do projeto: nenhum configurado', 'atenção: case-1: o ticket diz "devolve `0`", e a prova espera `1`; confira se é o mesmo',
    `evidência: ${world.evidence(id, 'prove', 1)}`,
  ]);
  const { proof: info } = world.status(id);
  assert.deepEqual([info.number, info.side, info.verdict, info.late, info.evidence], [1, 'new', 'failed', false, world.evidence(id, 'prove', 1)]);
  assert.deepEqual(info.cases[0], {
    case: 'case-1', outcome: 'failed', why: 'different', expected: '1', observed: '0', ticket_expected: 'devolve `0`',
    before: { case: 'case-1', outcome: 'failed', why: 'different', expected: '1', observed: '15' },
  });
  assert.ok(fs.existsSync(path.join(info.evidence, 'case-01-case-1', 'output.log')));
});

test('P26: no código antigo, cada caso diz o que mostrou', async (t) => {
  const text = freight({ cases: [caseText('case-1', { old_code: 'fails', level: 'api', expected: '`0`' }), caseText('case-2', { criterion: '2', level: 'api', expected: '`15`' }), caseText('case-3', { level: 'api', expected: '`9`' }), caseText('case-4', { level: 'screen', expected: '`x`' }), caseText('case-5', { old_code: 'fails', level: 'api', expected: '`0`' })].join('\n') });
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-3': CASE_1.with(1, '9') as [string, string], 'case-5': [sees('m.frete(500)'), '0'] })] } }, text);
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_proof');
  const lines = world.lines(id);
  const at = lines.indexOf('prova 1, no código antigo:');
  assert.deepEqual(lines.slice(at + 1, at + 11).filter((line) => !line.includes('o ticket diz')), [
    '- case-1: falhou, como devia: esperado `0`, veio `15`', '- case-2: já passa', '- case-3: ainda não passa', '- case-4: não dá para testar: caso de tela',
    '- case-5: já passa, e precisava falhar: veio `0`',
  ]);
});

test('P26: um valor enorme ou com várias linhas cabe numa linha', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': [sees("'a\\n'.repeat(500)"), 'a\n'.repeat(500)] })] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const line = world.lines(id).find((text) => text.startsWith('- case-2: passou'))!;
  assert.ok(line.length < 400 && line.includes('[cortado]'), line);
});

test('P28: mudou o código à mão enquanto esperava: accept é recusado, e recheck prova e entrega o que a pessoa fez', async (t) => {
  const world = new ProofWorld(t, { script: open() });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  const mine = `${FIXED}// à mão\n`;
  fs.writeFileSync(world.runPath(id, 'worktree-1/src/total.mjs'), mine);
  const { code, err } = world.cli('answer', id, 'accept');
  assert.equal(code, 1);
  assert.equal(err, `o código mudou depois da prova, então o que você aceitaria não é o que ela mostrou\npara provar de novo: ovenbird answer ${id} recheck\n`);
  await world.answer(id, 'recheck');
  assertState(await world.answer(id, 'accept'), 'delivered');
  assert.equal(world.delivered(id, 'src/total.mjs'), mine);
});

test('P28: uma mudança depois da prova para no fim, e resume prova de novo', async (t) => {
  // O revisor lê a pasta dele; aqui, quem muda a cópia de trabalho é alguém de fora.
  const world = new ProofWorld(t, { project: { review: true }, script: { reviewer: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); ${review()}`, review()] } });
  const id = await world.approved();
  await world.called(id, 'reviewer');
  const mine = `${FIXED}// depois da prova\n`;
  fs.writeFileSync(world.runPath(id, 'worktree-1/src/total.mjs'), mine);
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  const status = await world.settled(id);
  assertState(status, 'failed', 'changed_after_proof', 'prove');
  assert.equal(world.events(id).some((event) => event.type === 'ended'), false);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(world.verdicts(id).slice(-3), ['review clean', 'prove passed', 'review clean']);
  assert.equal(world.delivered(id, 'src/total.mjs'), mine);
});

test('P10: o que aparecer em .ovenbird na cópia nunca vira mudança', async (t) => {
  const world = new ProofWorld(t, { script: open() });
  const { id } = await world.through();
  fs.mkdirSync(world.runPath(id, 'worktree-1/.ovenbird'), { recursive: true });
  fs.writeFileSync(world.runPath(id, 'worktree-1/.ovenbird/case-1.mjs'), 'x');
  assertState(await world.answer(id, 'accept'), 'delivered');
  assert.doesNotMatch(fs.readFileSync(world.runPath(id, 'changes.patch'), 'utf8'), /ovenbird/);
});

test('P28: um arquivo que o git ignora não conta como mudança depois da prova', async (t) => {
  const world = new ProofWorld(t, { script: open(), files: { '.gitignore': 'dist/\n' } });
  const { id } = await world.through();
  fs.mkdirSync(world.runPath(id, 'worktree-1/dist'));
  fs.writeFileSync(world.runPath(id, 'worktree-1/dist/x'), '');
  assertState(await world.answer(id, 'accept'), 'delivered');
});

test('P30: a prova interrompida roda inteira de novo, numa evidência nova', async (t) => {
  const slow = `import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nif (frete(100) === 0 && !fs.existsSync('sorte/siga')) await new Promise((r) => setTimeout(r, 60000));\nfs.writeFileSync('/out/observed', '15');\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': [slow, '15'] })] }, project: { readonly: { sorte: 'sorte' } } });
  fs.mkdirSync(world.path('sorte'));
  const id = await world.approved();
  await until(() => world.story(id).at(-1) === 'step_started prove' && world.boxed('case-2').length > 0);
  kill(world.conductor());
  assert.equal((await world.settled(id)).reason, 'interrupted');
  await until(() => world.boxed('case-2').length === 0, 5);
  fs.writeFileSync(world.path('sorte/siga'), '');
  world.cli('resume', id);
  assertState(await world.settled(id), 'delivered');
  const starts = world.events(id).filter((event) => event.type === 'step_started' && event.step === 'prove') as unknown as { seq: number; visit: number; interrupted: boolean }[];
  assert.deepEqual(starts.map(({ visit, interrupted }) => [visit, interrupted]), [[1, false], [1, true]]);
  const [event] = finished(world, id, 'prove');
  assert.equal(event.data.evidence, `evidence/${starts[1]!.seq}`);
  assert.deepEqual(fs.readdirSync(world.evidence(id, 'prove')).sort(), ['case-01-case-1', 'case-02-case-2']);
  assert.ok(fs.existsSync(world.runPath(id, 'evidence', String(starts[0]!.seq), 'case-01-case-1')));
});

test('P30: cancel durante a prova encerra em 5 s, com a mudança salva e sem processo vivo', async (t) => {
  const stuck = `import { spawn } from 'node:child_process';\nimport fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nif (frete(100) === 0) { process.on('SIGTERM', () => {}); spawn('sleep', ['9871'], { detached: true }); setInterval(() => {}, 1000); } else fs.writeFileSync('/out/observed', '15');\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': [stuck, '15'] })] } });
  world.uncached();
  const id = await world.approved();
  await until(() => world.boxed('sleep 9871').length > 0);
  const start = performance.now();
  assert.equal(world.cli('cancel', id).code, 0);
  assert.ok(performance.now() - start < 5500);
  assertState(await world.settledAlone(id), 'cancelled');
  assert.deepEqual(world.boxed('case-2'), []);
  assert.equal(world.delivered(id, 'src/total.mjs'), FIXED);
  for (const name of ['deliverable', 'out', 'desk', 'stage']) assert.equal(fs.existsSync(world.runPath(id, name)), false, name);
});

const HANG = 'await sleep(60000);';
for (const role of ['tester', 'reviewer'] as const) {
  const step = role === 'tester' ? 'write_proof' : 'review';
  const say = role === 'tester' ? proof() : review();
  test(`P29: morto com a resposta do ${role} já no disco, resume a usa sem chamar o modelo`, async (t) => {
    const world = new ProofWorld(t, { script: { [role]: [`${say} ${HANG}`] }, project: { review: true } });
    const id = await world.approved();
    const stream = (): string | undefined => fs.readdirSync(world.runPath(id, 'logs')).find((name) => name.endsWith(`${step}.jsonl`));
    await until(() => fs.existsSync(world.runPath(id, 'logs')) && stream() !== undefined && fs.readFileSync(world.runPath(id, 'logs', stream()!), 'utf8').includes('"type":"result"'), 30);
    kill(world.conductor());
    assert.equal((await world.settled(id)).reason, 'interrupted');
    world.cli('resume', id);
    assertState(await world.settled(id), 'delivered');
    assert.equal(world.calls(id, role).length, 1);
    assert.deepEqual(world.verdicts(id), [...STRAIGHT.slice(0, -1), 'review clean']);
  });

  test(`P29: morto no meio do ${role}, resume continua a mesma conversa na pasta como estava, sem nova visita`, async (t) => {
    const world = new ProofWorld(t, { script: { [role]: [`fs.writeFileSync('.ovenbird/rascunho', 'x'); ${HANG}`, `if (!resumed || !fs.existsSync('.ovenbird/rascunho')) process.exit(9); ${say}`] }, project: { review: true } });
    const id = await world.approved();
    await until(() => fs.existsSync(world.runPath(id, 'desk/.ovenbird/rascunho')), 30);
    kill(world.conductor());
    assert.equal((await world.settled(id)).reason, 'interrupted');
    world.cli('resume', id);
    assertState(await world.settled(id), 'delivered');
    const starts = world.events(id).filter((event) => event.type === 'step_started' && event.step === step) as unknown as { visit: number }[];
    assert.deepEqual(starts.map(({ visit }) => visit), [1, 1]);
  });
}

test('P31: uma versão nova do ticket descarta prova, resultados e aceites, e o testador não recebe nada da antiga', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [CASE_1[0], '1234'], 'case-2': 'segredo-da-versao-1' }), proof()], implementer: [done(), `answer('done');`, done()] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  fs.writeFileSync(world.path('ticket.md'), freight({ title: 'O frete, de novo' }));
  await world.answer(id, 'change_ticket');
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(finished(world, id, 'write_proof').map((event) => event.data.proof.number), [1, 2]);
  assert.ok(fs.existsSync(world.runPath(id, 'proof-1/case-1.mjs')));
  assert.doesNotMatch(world.calls(id, 'tester')[1]!.prompt, /1234|segredo-da-versao-1/);
  assert.ok(world.lines(id).includes('prova 2, escrita antes do código:'), 'a cópia é nova');
});

test('P28: se a cópia não pode ser lida no fim, não há como dizer que ela foi provada, e nada é entregue', async (t) => {
  const world = new ProofWorld(t, { project: { review: true }, script: { reviewer: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); ${review()}`] } });
  const id = await world.approved();
  await world.called(id, 'reviewer');
  fs.renameSync(world.runPath(id, 'worktree-1'), world.runPath(id, 'fora'));
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  const status = await world.settled(id);
  assertState(status, 'failed', 'copy_broken');
  assert.equal(world.events(id).some((event) => event.type === 'ended'), false);
});

test('P12: um arquivo a mais na prova para antes de chamar outro agente', async (t) => {
  const world = new ProofWorld(t, { script: { planner: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); plan();`] } });
  const id = await world.approved();
  await world.called(id, 'planner');
  fs.writeFileSync(world.runPath(id, 'proof-1/novo.mjs'), '');
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  const status = await world.settled(id);
  assertState(status, 'failed', 'proof_altered', 'implement');
  assert.match(status.detail, /^apareceu \S+proof-1\/novo\.mjs/);
  assert.equal(world.calls(id, 'implementer').length, 0);
});
