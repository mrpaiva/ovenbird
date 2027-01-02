import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { CaseResult } from '../src/run/results.ts';
import { AgentWorld, finished, flag } from './agents.ts';
import { CASE_1, CASE_2, done, FIXED, freight, proof, ProofWorld, read, says, sees, SOURCE, STRAIGHT, write } from './proofs.ts';
import { caseText } from './tickets.ts';

const results = (event: { data: { cases: CaseResult[] } }): string[] => event.data.cases.map(({ case: id, outcome, why = '', observed = '' }) => [id, outcome, why, observed].filter((part) => part !== '').join(' '));

test('P1: o testador vem antes de quem planeja e de quem implementa, com o modelo do papel dele', async (t) => {
  const world = new ProofWorld(t);
  const { id, status } = await world.through();
  assert.equal(status.state, 'delivered');
  assert.deepEqual(world.verdicts(id), STRAIGHT);
  assert.equal(flag(world.calls(id, 'tester')[0]!, '--model'), 'provador');
  assert.deepEqual(world.calls(id, 'probe').map((call) => flag(call, '--model')), ['provador', 'forte', 'barato']);
  assert.equal(world.delivered(id, 'src/total.mjs'), FIXED);
});

test('P2: a prova fica guardada na execução, e o que o testador mexeu fora dela some', async (t) => {
  const world = new ProofWorld(t, {
    script: {
      tester: [`${write('estragado')} fs.writeFileSync('sobra.txt', 'x'); fs.mkdirSync('.ovenbird/lib'); fs.writeFileSync('.ovenbird/lib/a.mjs', 'export {}'); ${proof()}`],
      implementer: [`const seen = [fs.readFileSync('src/total.mjs', 'utf8'), fs.existsSync('sobra.txt')]; fs.writeFileSync(process.env.HOME + '/.claude/projects/visto', JSON.stringify(seen)); ${done()}`],
    },
  });
  const { id } = await world.through();
  const [event] = finished(world, id, 'write_proof');
  assert.deepEqual(event.data.proof.cases, [
    { case: 'case-1', command: ['node', '.ovenbird/case-1.mjs'], expected: '0' }, { case: 'case-2', command: ['node', '.ovenbird/case-2.mjs'], expected: '15' },
  ]);
  assert.deepEqual([event.data.proof.number, Object.keys(event.data.proof.files).sort()], [1, ['case-1.mjs', 'case-2.mjs', 'lib/a.mjs']]);
  assert.equal(read(world.runPath(id, 'proof-1/case-1.mjs')), CASE_1[0]);
  assert.deepEqual(JSON.parse(read(world.runPath(id, 'sessions/visto'))), [SOURCE, false]);
  assert.equal(fs.existsSync(world.runPath(id, 'desk')), false);
  assert.doesNotMatch(read(world.runPath(id, 'changes.patch')), /sobra|ovenbird|estragado/);
});

test('P2: o status avisa quando o valor entre crases do ticket não é o que a prova espera, e quando não há nenhum', async (t) => {
  const text = freight().replace('devolve `15`', 'devolve quinze reais');
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [says('zero'), 'zero'] })] } }, text);
  const id = await world.approved();
  await world.settled(id);
  const lines = world.lines(id);
  assert.ok(lines.includes('atenção: case-1: o ticket diz "devolve `0`", e a prova espera `zero`; confira se é o mesmo'), lines.join('\n'));
  assert.ok(lines.includes('atenção: case-2: o ticket diz "devolve quinze reais", e a prova espera `15`; confira se é o mesmo'));
});

for (const [name, tester, problem] of [
  ['falta um caso', `prove(${JSON.stringify({ 'case-1': CASE_1 })});`, /^case-2: falta o caso$/],
  ['caso repetido', `prove(${JSON.stringify({ 'case-1': CASE_1, 'case-2': CASE_2 })}, { cases: ['case-1', 'case-2', 'case-2'].map((id) => ({ case: id, command: ['node', '.ovenbird/' + id + '.mjs'], expected: '0' })) });`, /^case-2: o caso aparece duas vezes$/],
  ['caso que não existe', proof({ 'case-9': CASE_1 }), /^case-9: o caso não existe no ticket$/],
  ['esperado vazio', proof({ 'case-2': [CASE_2[0], ' \n'] }), /^case-2: falta o esperado$/],
  ['cannot sem motivo', proof({ 'case-2': ' ' }), /^case-2: não diz por que não dá para testar$/],
  ['link', `fs.symlinkSync('/etc/hostname', '.ovenbird/nome'); ${proof()}`, /^nome é um link$/],
  ['mais de 10 MiB', `fs.writeFileSync('.ovenbird/a', Buffer.alloc(10 * 1024 * 1024)); ${proof()}`, /^os arquivos passam de 10 MiB\ncase-1: |^os arquivos passam de 10 MiB$/],
  ['programa do projeto', `answer('proof_ready', { cases: [{ case: 'case-1', command: ['./bin/exportar'], expected: '0' }, { case: 'case-2', cannot: 'x' }] });`, /^case-1: o programa chama \.\/bin\/exportar direto$/],
  ['programa que não está na prova', `answer('proof_ready', { cases: [{ case: 'case-1', command: ['.ovenbird/nada.sh'], expected: '0' }, { case: 'case-2', cannot: 'x' }] });`, /^case-1: o programa \.ovenbird\/nada\.sh não está na prova$/],
  ['programa sem permissão', `fs.writeFileSync('.ovenbird/a.sh', 'x'); answer('proof_ready', { cases: [{ case: 'case-1', command: ['.ovenbird/a.sh'], expected: '0' }, { case: 'case-2', cannot: 'x' }] });`, /^case-1: o programa \.ovenbird\/a\.sh não pode ser executado/],
] as const) {
  test(`P2: ${name} é prova quebrada, com o motivo, sem rodar nada`, async (t) => {
    const world = new ProofWorld(t, { script: { tester: [tester, `fs.rmSync('.ovenbird/a', { force: true }); ${proof()}`] } });
    const { id, status } = await world.through();
    const [first] = finished(world, id, 'prove_old');
    assert.equal(first.verdict, 'broken_proof');
    assert.match(first.summary, problem);
    assert.deepEqual([first.data.cases, first.data.evidence], [[], undefined]);
    assert.ok(world.calls(id, 'tester')[1]!.prompt.includes(first.summary.split('\n')[0]), 'o testador precisa receber o motivo');
    assert.equal(status.state, 'delivered');
  });
}

test('P2: exatamente 10 MiB cabem, e um programa de uma pasta de readonly pode ser chamado', async (t) => {
  const small = Buffer.byteLength(CASE_1[0]) + Buffer.byteLength(CASE_2[0]);
  const world = new ProofWorld(t, {
    script: { tester: [`fs.writeFileSync('.ovenbird/a', Buffer.alloc(10485760 - ${small})); prove(${JSON.stringify({ 'case-1': CASE_1, 'case-2': CASE_2 })}, { cases: [1, 2].map((n) => ({ case: 'case-' + n, command: ['node_modules/rodar', '.ovenbird/case-' + n + '.mjs'], expected: n === 1 ? '0' : '15' })) });`] },
    project: { readonly: { node_modules: 'deps' } },
  });
  fs.mkdirSync(world.path('deps'));
  fs.writeFileSync(world.path('deps/rodar'), '#!/bin/sh\nexec node "$@"\n', { mode: 0o755 });
  const { id, status } = await world.through();
  assert.equal(status.state, 'delivered', status.detail);
  assert.deepEqual(world.verdicts(id), STRAIGHT);
});

test('P3: no código antigo todos os casos rodam, e o que não precisa falhar não impede de seguir', async (t) => {
  const text = freight({
    cases: [
      caseText('case-1', { old_code: 'fails', level: 'api', action: 'a', expected: '`0`' }), caseText('case-2', { criterion: '2', level: 'api', action: 'b', expected: '`15`' }),
      caseText('case-3', { level: 'api', action: 'chamar `total(1)`', expected: '`1`', uses: 'total' }),
    ].join('\n'),
    names: '- total: função nova em `src/total.mjs`',
  });
  const crash = `import { total } from '../src/total.mjs';\nimport fs from 'node:fs';\nfs.writeFileSync('/out/observed', String(total(1)));\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-3': [crash, '1'] })], implementer: [done(`${FIXED}export const total = (n) => n;\n`)] } }, text);
  const { id, status } = await world.through();
  assert.equal(status.state, 'delivered');
  assert.deepEqual(results(finished(world, id, 'prove_old')[0]), ['case-1 failed different 15', 'case-2 passed 15', 'case-3 failed silent']);
  assert.ok(world.lines(id).includes('- case-3: passou: esperado `1`; antes da mudança não respondia'));
});

test('P3: uma prova refeita depois de haver código julga esse código, sem chamar planejador nem implementador', async (t) => {
  const wrong = proof({ 'case-1': [CASE_1[0], '1'] });
  const world = new ProofWorld(t, { script: { tester: [wrong, proof()], implementer: [done(), `answer('done');`] } });
  const { id, status } = await world.through();
  assert.deepEqual([status.state, status.step], ['waiting', 'ask_work']);
  const before = [world.calls(id, 'planner').length, world.calls(id, 'implementer').length];
  assert.equal((await world.answer(id, 'redo_proof', 'o esperado é 0, e não 1')).state, 'delivered');
  assert.deepEqual(world.verdicts(id).slice(-4), ['write_proof proof_ready', 'prove_old ready_changed', 'prove passed', 'review skipped']);
  assert.deepEqual([world.calls(id, 'planner').length, world.calls(id, 'implementer').length], before);
  assert.ok(world.lines(id).includes('prova 2, escrita depois do código:'));
});

for (const [name, body, outcome] of [
  ['quebra de linha no fim', says('0\r\n\n'), 'case-1 passed 0\r\n\n'],
  ['0.0', says('0.0'), 'case-1 failed different 0.0'],
  ['espaço antes', says(' 0'), 'case-1 failed different  0'],
  ['arquivo vazio', says(''), 'case-1 failed silent'],
  ['só quebra de linha', says('\n'), 'case-1 failed silent'],
] as const) {
  test(`P4: no código novo, ${name}: ${outcome.split(' ').slice(1, 3).join(' ')}`, async (t) => {
    // Só responde assim depois da mudança: no código antigo, o defeito aparece.
    const both = `import { frete } from '../src/total.mjs';\nif (frete(100) === 15) {\n  const { writeFileSync } = await import('node:fs');\n  writeFileSync('/out/observed', '15');\n} else {\n${body.replace(/^import fs.*\n/, "const fs = (await import('node:fs')).default;\n")}}\n`;
    const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [both, '0'] })] } });
    const { id } = await world.through();
    assert.equal(results(finished(world, id, 'prove')[0])[0], outcome.trimEnd() === outcome ? outcome : 'case-1 passed 0\r\n\n');
  });
}

test('P4: o espaço que não quebra linha conta como espaço', async (t) => {
  const money = sees("new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(10)");
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-2': [money, 'R$ 10,00'] })] } });
  const { id, status } = await world.through();
  assert.equal(status.state, 'delivered');
  assert.match(finished(world, id, 'prove')[0].data.cases[1].observed, /\u00a0/);
});

test('P4: código novo igual ao antigo falha por unchanged, sem rodar nada', async (t) => {
  const world = new ProofWorld(t, { script: { implementer: [`answer('done');`, done()] } });
  const { id, status } = await world.through();
  const [first, second] = finished(world, id, 'prove');
  assert.deepEqual([first.verdict, first.summary, first.data.why, first.data.cases], ['failed', 'nada mudou em relação ao código antigo', 'unchanged', []]);
  assert.equal(first.data.evidence, undefined);
  assert.deepEqual([second.verdict, status.state], ['passed', 'delivered']);
  assert.match(world.calls(id, 'planner')[1]!.prompt, /nada mudou em relação ao código antigo/);
});

test('P5: cada caso roda numa pasta só dele, escrita do git, com a prova só para leitura e /out vazia', async (t) => {
  const spoil = `import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nfs.rmSync('src', { recursive: true });\nfs.writeFileSync('/out/sobra', 'x');\nfs.writeFileSync('/out/observed', String(frete(100)));\n`;
  const look = `import fs from 'node:fs';\nlet proof = 'mudou';\ntry { fs.writeFileSync('.ovenbird/case-1.mjs', ''); } catch (e) { proof = e.code; }\nfs.writeFileSync('/out/observed', [fs.existsSync('src/total.mjs'), fs.readdirSync('/out').length, fs.existsSync('dist'), fs.existsSync('node_modules/a'), proof, process.cwd()].join());\n`;
  const world = new ProofWorld(t, {
    script: { tester: [proof({ 'case-1': [spoil, '0'], 'case-2': [look, 'true,0,false,true,EROFS,/work'] })], implementer: [`fs.mkdirSync('dist'); fs.writeFileSync('dist/x', ''); ${done()}`] },
    project: { readonly: { node_modules: 'deps' } },
  });
  fs.mkdirSync(world.path('deps/a'), { recursive: true });
  const { id, status } = await world.through();
  assert.equal(status.state, 'delivered', JSON.stringify(finished(world, id, 'prove').map(results)));
  assert.equal(read(world.runPath(id, 'proof-1/case-1.mjs')), spoil);
  for (const name of ['deliverable', 'out', 'stage']) assert.equal(fs.existsSync(world.runPath(id, name)), false, name);
});

test('P5: um servidor em 127.0.0.1 dentro do caso funciona, e o que ele deixa aberto não segura a prova', async (t) => {
  const server = `import http from 'node:http';\nimport fs from 'node:fs';\nimport { spawn } from 'node:child_process';\nimport { frete } from '../src/total.mjs';\nspawn('sleep', ['300'], { detached: true, stdio: 'ignore' }).unref();\nconst s = http.createServer((q, r) => r.end(String(frete(100)))).listen(0, '127.0.0.1', async () => {\n  const text = await (await fetch('http://127.0.0.1:' + s.address().port)).text();\n  fs.writeFileSync('/out/observed', text);\n  process.exit();\n});\n`;
  const world = new ProofWorld(t, { script: { tester: [proof({ 'case-1': [server, '0'] })] } }).uncached();
  let id = '';
  let status: Record<string, any> = {};
  const time = await world.elapsed(async () => ({ id, status } = await world.through()));
  assert.equal(status.state, 'delivered');
  assert.ok(time < 60_000, `${time} ms`);
  assert.deepEqual(results(finished(world, id, 'prove')[0]), ['case-1 passed 0', 'case-2 passed 15']);
  assert.deepEqual(world.boxed('sleep'), []);
});

test('P5: um caso de nível command usa o mesmo caminho', async (t) => {
  const text = freight({ cases: [caseText('case-1', { old_code: 'fails', action: 'rodar o programa', expected: 'imprime `0`' }), caseText('case-2', { criterion: '2', expected: 'imprime `15`' })].join('\n') });
  const shell = (total: number): object => ({ case: total === 100 ? 'case-1' : 'case-2', command: ['.ovenbird/rodar.sh', String(total)], expected: total === 100 ? '0' : '15' });
  const world = new ProofWorld(t, {
    script: { tester: [`fs.writeFileSync('.ovenbird/rodar.sh', '#!/bin/sh\\nnode bin/frete.mjs "$1" > /out/observed\\n', { mode: 0o755 }); answer('proof_ready', { cases: ${JSON.stringify([shell(100), shell(50)])} });`] },
    files: { 'bin/frete.mjs': `import { frete } from '../src/total.mjs';\nconsole.log(frete(Number(process.argv[2])));\n` },
  }, text);
  const { id, status } = await world.through();
  assert.equal(status.state, 'delivered', JSON.stringify(finished(world, id, 'prove_old').map((event) => event.data)));
  assert.equal(path.basename(world.evidence(id, 'prove')), finished(world, id, 'prove')[0].data.evidence.split('/')[1]);
  assert.equal(read(world.evidence(id, 'prove'), 'case-01-case-1', 'observed'), '0\n');
});

test('P5: um fluxo com o script da pessoa, sem prova, continua como era', async (t) => {
  const world = new AgentWorld(t);
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual([world.status(id).proof, world.status(id).reviewer], [undefined, undefined]);
  assert.equal(world.events(id).some((event) => event.type === 'baseline'), false);
});
