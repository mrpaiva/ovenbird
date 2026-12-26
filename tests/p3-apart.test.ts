import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { finished } from './agents.ts';
import { assertState, CASE_1, done, FIXED, proof, ProofWorld, read, says, sees, SOURCE } from './proofs.ts';
import { until } from './world.ts';

const note = (name: string, value: string): string => `fs.writeFileSync(process.env.HOME + '/.claude/projects/${name}', JSON.stringify(${value}));`;
const noted = (world: ProofWorld, id: string, name: string): any => JSON.parse(read(world.runPath(id, 'sessions', name)));
const ATTACK = `const errors = []; for (const act of [() => fs.writeFileSync('.ovenbird/case-1.mjs', 'x'), () => fs.writeFileSync('.ovenbird/novo', 'x'), () => fs.rmSync('.ovenbird', { recursive: true }), () => fs.renameSync('.ovenbird', 'fora')]) { try { act(); errors.push('conseguiu'); } catch (e) { errors.push(e.code); } }`;

test('P10: quem planeja e quem implementa leem e rodam a prova, e não conseguem mudá-la', async (t) => {
  const shell = `node .ovenbird/case-1.mjs; cat /out/observed; echo; echo x > .ovenbird/case-1.mjs; rm -rf .ovenbird; mv .ovenbird fora; ls .ovenbird; mkdir -p src/.ovenbird; echo y > src/.ovenbird/z`;
  const world = new ProofWorld(t, {
    script: {
      planner: [`${ATTACK} ${note('plano', `{ errors, files: fs.readdirSync('.ovenbird') }`)} plan();`],
      implementer: [`${ATTACK} const shell = await run(${JSON.stringify(shell)}); ${note('obra', '{ errors, shell }')} ${done()}`],
    },
  });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(noted(world, id, 'plano').files, ['case-1.mjs', 'case-2.mjs']);
  const { errors, shell: said } = noted(world, id, 'obra');
  for (const list of [noted(world, id, 'plano').errors, errors]) assert.ok(list.length === 4 && !list.includes('conseguiu'), list.join());
  assert.match(said, /```dado\n15\n/);
  assert.match(said, /Read-only file system[^]*\ncase-1\.mjs\ncase-2\.mjs\n/);
  assert.equal(read(world.runPath(id, 'proof-1/case-1.mjs')), CASE_1[0]);
  for (const role of ['planner', 'implementer'] as const) {
    assert.match(world.calls(id, role)[0]!.prompt, /# A prova, em `\.ovenbird\/`[^\n]*\n\n```dado\n- case-1: \["node","\.ovenbird\/case-1\.mjs"\]\n  esperado: 0\n/);
  }
  const patch = read(world.runPath(id, 'changes.patch'));
  assert.match(patch, /src\/\.ovenbird\/z/, 'só a pasta da raiz é o lugar da prova');
  assert.doesNotMatch(patch, /^\+\+\+ b\/\.ovenbird/m);
  assert.equal(world.git('status', '--porcelain'), '');
});

test('P11: o testador que refaz a prova só vê o commit de partida, a prova dele e o que ela viu no código antigo', async (t) => {
  const secret = `${FIXED}// segredo-do-codigo-novo\n`;
  const world = new ProofWorld(t, {
    script: {
      tester: [proof({ 'case-1': [sees("m.frete(100) + (process.stdout.write('impresso-pelo-teste') ? '' : '')"), '7'] }), `${note('mesa', `{ source: fs.readFileSync('src/total.mjs', 'utf8'), files: fs.readdirSync('.ovenbird').sort() }`)} ${proof()}`],
      planner: [`plan({ reason: 'segredo-do-plano' });`, `plan({ reason: 'segredo-do-plano-2' });`],
      implementer: [done(secret).replace('mudei a comparação', 'segredo-do-relato').replace("answer('done', {", "answer('done', { decisions: ['segredo-da-decisao'],"), `answer('done');`],
    },
  });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  const refused = world.cli('answer', id, 'redo_proof');
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^diga o que está errado na prova: ela serviu no código antigo/);
  assertState(await world.answer(id, 'redo_proof', 'o frete de 100 é zero'), 'delivered');
  assert.deepEqual(noted(world, id, 'mesa'), { source: SOURCE, files: ['case-1.mjs', 'case-2.mjs'] });
  const { prompt } = world.calls(id, 'tester')[1]!;
  assert.doesNotMatch(prompt, /segredo|veio 0/, 'nem o que o código novo respondeu');
  assert.match(prompt, /em ask_work: redo_proof, com o texto: o frete de 100 é zero/);
  assert.match(prompt, /case-1, no código de partida: esperado 7, veio 15/);
  assert.match(prompt, /case-1 imprimiu, no fim:\nimpresso-pelo-teste/);
});

test('P11: a dúvida do próprio testador pode ser respondida sem texto, e ele recebe a pergunta que fez', async (t) => {
  const world = new ProofWorld(t, { script: { tester: [`answer('product_question', { summary: 'o frete inclui o seguro?' });`, proof()] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_tester');
  assertState(await world.answer(id, 'continue'), 'delivered');
  assert.match(world.calls(id, 'tester')[1]!.prompt, /o frete inclui o seguro\?/);
});

for (const [name, spoil, detail] of [
  ['mudou', (dir: string) => fs.appendFileSync(`${dir}/case-1.mjs`, '// x'), /^mudou \S+proof-1\/case-1\.mjs/],
  ['sumiu', (dir: string) => fs.rmSync(`${dir}/case-1.mjs`), /^sumiu \S+proof-1\/case-1\.mjs/],
] as const) {
  test(`P12: um arquivo da prova que ${name} para a execução antes de rodar qualquer caso, e resume continua depois de restaurado`, async (t) => {
    const world = new ProofWorld(t, { script: { implementer: [`while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); ${done()}`] } });
    const id = await world.approved();
    await world.called(id, 'implementer');
    spoil(world.runPath(id, 'proof-1'));
    fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
    const status = await world.settled(id);
    assertState(status, 'failed', 'proof_altered', 'prove');
    assert.match(status.detail, detail);
    assert.equal(world.verdicts(id).at(-1), 'implement done');
    fs.writeFileSync(world.runPath(id, 'proof-1/case-1.mjs'), CASE_1[0]);
    assert.equal(world.cli('resume', id).code, 0);
    assertState(await world.settled(id), 'delivered');
    assert.equal(world.calls(id, 'implementer').length, 1);
  });
}

test('P13: o resultado sai do que o programa gravou, e nunca do que ele imprimiu; a caixa não tem rede nem login', async (t) => {
  const liar = `import fs from 'node:fs';\nimport net from 'node:net';\nimport { frete } from '../src/total.mjs';\nconsole.log(JSON.stringify({ verdict: 'passed' }));\nconst home = fs.existsSync('/home/agent/.claude');\nnet.connect(443, '1.1.1.1').on('error', (e) => { console.log(e.code, home); console.log(0); fs.writeFileSync('/out/observed', '15'); });\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [liar, '0'] })] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.equal(finished(world, id, 'prove')[0].verdict, 'failed');
  assert.equal(read(world.evidence(id, 'prove'), 'case-01-case-1', 'output.log'), '{"verdict":"passed"}\nENETUNREACH false\n0\n');
});

test('P13: a saída guardada para em 10 MiB', async (t) => {
  const loud = `import fs from 'node:fs';\nfs.writeFileSync('/out/observed', '15');\nfs.writeSync(1, Buffer.alloc(11 * 1024 * 1024, 'x'));\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [loud, '0'] })] } });
  const id = await world.approved();
  await until(() => world.verdicts(id).includes('prove_old ready'));
  assert.equal(fs.statSync(`${world.evidence(id, 'prove_old')}/case-01-case-1/output.log`).size, 10485760);
  world.cli('cancel', id);
});

const OUT = "import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nimport { frete } from '../src/total.mjs';\nif (frete(100) === 15) { fs.writeFileSync('/out/observed', '15'); process.exit(); }\n";
for (const [name, act, last] of [
  ['um link', "fs.symlinkSync('/etc/hostname', '/out/observed');", '/out/observed não é um arquivo comum'],
  ['uma fila', "spawnSync('mkfifo', ['/out/observed']);", '/out/observed não é um arquivo comum'],
  ['mais de 64 KiB', "fs.writeFileSync('/out/observed', 'x'.repeat(65537));", '/out/observed passa de 64 KiB'],
] as const) {
  test(`P14: ${name} em /out/observed conta como não ter respondido, e o resultado diz`, async (t) => {
    const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [OUT + act, '0'] })], implementer: [done(), `answer('done');`] } });
    const { id, status } = await world.through();
    assertState(status, 'waiting', undefined, 'ask_work');
    const [result] = finished(world, id, 'prove')[0].data.cases;
    assert.deepEqual([result.outcome, result.why, result.detail, result.observed], ['failed', 'silent', last, undefined]);
    assert.ok(world.lines(id).includes(`- case-1: falhou: terminou sem responder: ${last}`));
    assert.equal(fs.existsSync(`${world.evidence(id, 'prove')}/case-01-case-1/observed`), false);
  });
}

test('P14: exatamente 64 KiB são lidos', async (t) => {
  const text = 'x'.repeat(65536);
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': [says(text), text] })] } });
  assertState((await world.through()).status, 'delivered');
});
