import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { judgeAgain, judgeReview } from '../src/findings.ts';
import { finished, flag, RUNTIME } from './agents.ts';
import { assertState, done, FIXED, ProofWorld, read, review, says, sees, SOURCE, STRAIGHT, write } from './proofs.ts';
import { kill, until } from './world.ts';

const looks = (call: string): string => sees(call, '../../src/total.mjs');
const ON = { review: true };
/** Negativo é cobrado no código novo, e o ticket fala dele. */
const NEGATIVE = [looks('m.frete(-1)'), '0', { criterion: '1', text: 'total negativo é cobrado', at: 'src/total.mjs:1' }];
const BETTER = 'export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n';
const findings = (world: ProofWorld, id: string, nth = 0): any[] => finished(world, id, 'review')[nth].data.review.findings;

test('P32: o revisor começa uma conversa nova, com ticket, mudança e resultados, e sem o plano nem o relato', async (t) => {
  const world = new ProofWorld(t, {
    project: ON,
    script: {
      planner: [`plan({ reason: 'segredo-do-plano', steps: ['segredo-do-passo'] });`],
      implementer: [`${write(FIXED)} answer('done', { summary: 'segredo-do-relato', decisions: ['segredo-da-decisao'] });`],
      reviewer: [`fs.writeFileSync('src/total.mjs', 'estragado'); fs.writeFileSync('lixo', 'x'); fs.writeFileSync(process.env.HOME + '/.claude/projects/mesa', JSON.stringify(fs.readdirSync('.ovenbird').sort())); ${review()}`],
    },
  });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id), [...STRAIGHT.slice(0, -1), 'review clean']);
  const [call] = world.calls(id, 'reviewer');
  assert.deepEqual([flag(call!, '--model'), flag(call!, '--resume')], ['olhador', undefined]);
  assert.notEqual(flag(call!, '--session-id'), flag(world.calls(id, 'implementer')[0]!, '--session-id'));
  const { prompt } = call!;
  assert.doesNotMatch(prompt, /segredo/);
  for (const part of [/O frete de 100 reais é cobrado/, /\+export const frete = \(total\) => \(total >= 100/, /case-1/, /15/, /\.ovenbird\/case-1\.mjs/]) assert.match(prompt, part);
  assert.deepEqual(JSON.parse(read(world.runPath(id, 'sessions/mesa'))), ['case-1.mjs', 'case-2.mjs', 'review']);
  assert.equal(world.delivered(id, 'src/total.mjs'), FIXED);
  assert.doesNotMatch(read(world.runPath(id, 'changes.patch')), /lixo|ovenbird/);
  assert.equal(fs.existsSync(world.runPath(id, 'desk')), false);
});

test('P32: desligado, não chama o programa nem pede o modelo dele', async (t) => {
  const { reviewer: _, ...roles } = { ...RUNTIME.roles, tester: { program: 'claude-code', model: 'provador', effort: 'high' }, reviewer: undefined };
  const world = new ProofWorld(t, { runtime: { ...RUNTIME, roles } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(world.calls(id, 'reviewer').length, 0);
  assert.equal(world.calls(id, 'probe').length, 3);
  assert.ok(world.lines(id).includes('revisão: desligada no projeto'));
});

test('P33: cada achado roda nos dois códigos, e só o confirmado bloqueia', async (t) => {
  const broke = done('export const frete = (total) => (total >= 100 ? 0 : 15);\nexport const nome = () => "novo";\n');
  const crash = `import fs from 'node:fs';\nimport { frete } from '../../src/total.mjs';\nif (frete(100) === 0) throw new Error('caiu');\nfs.writeFileSync('/out/observed', 'bom');\n`;
  const list = [
    [looks("(m.nome ?? (() => 'velho'))()"), 'velho', { text: 'quebrou o nome' }],
    [looks('m.frete(-1)'), '0', { text: 'negativo, já existia' }],
    [looks('m.frete(-1)'), '0', { text: 'negativo, com critério', criterion: '1' }],
    [looks('m.frete(200)'), '0', { text: 'está certo', criterion: '1' }],
    [looks('m.nada()'), '0', { text: 'nunca responde', criterion: '1' }],
    [crash, 'bom', { text: 'agora cai' }],
    [says('x'), '0', { text: '  ' }],
    [says('x'), '0', { text: 'critério de mentira', criterion: '9' }],
    [says('x'), '0', { text: 'fora do lugar', command: ['node', '.ovenbird/case-1.mjs'] }],
    [says('x'), ' ', { text: 'sem esperado' }],
    [says('x'), '0', { text: 'máquina', command: ['nao-existe', '.ovenbird/review/11.mjs'] }],
  ];
  const world = new ProofWorld(t, { project: ON, files: { 'src/total.mjs': SOURCE }, script: { implementer: [broke, done()], reviewer: [review(list), review()] } });
  const { id } = await world.through();
  const [event] = finished(world, id, 'review');
  assert.equal(event.verdict, 'defect');
  assert.deepEqual(findings(world, id).map(({ text, confirmed, reason = '' }) => [text, confirmed, reason.replace(/: .*/, '')]), [
    ['quebrou o nome', true, ''],
    ['negativo, já existia', false, 'o código antigo já não respondia o esperado, e nenhum critério do ticket fala disso'],
    ['negativo, com critério', true, ''],
    ['está certo', false, 'o código novo responde o esperado'],
    ['nunca responde', false, 'o programa não responde em nenhum dos dois códigos'],
    ['agora cai', true, ''],
    ['  ', false, 'o achado não diz o que está errado'],
    ['critério de mentira', false, 'o critério 9 não existe no ticket'],
    ['fora do lugar', false, 'nenhum programa dele está em .ovenbird/review/'],
    ['sem esperado', false, 'o achado não diz o que devia aparecer'],
    ['máquina', false, 'a máquina não conseguiu rodar o programa'],
  ]);
  const { prompt } = world.calls(id, 'planner')[1]!;
  assert.match(prompt, /quebrou o nome \(src\/color\.ts:1\): esperado velho, veio novo\n/);
  assert.match(prompt, /r1-1: node \.ovenbird\/review\/1\.mjs\n\n\.ovenbird\/review\/1\.mjs:\nimport fs/, 'o programa vai junto, porque a pasta dele não existe para quem conserta');
  assert.match(prompt, /agora cai [^\n]*esperado bom, não respondeu/);
  assert.doesNotMatch(prompt, /já existia|está certo|nunca responde|critério de mentira/);
});

test('P33: só observações não seguram a entrega, e o status as mostra', async (t) => {
  const world = new ProofWorld(t, { project: ON, script: { reviewer: [review([[looks('m.frete(200)'), '0', { text: 'engano' }]], { notes: ['o nome podia ser outro'], guards: [{ never: 'cobrar 100', code: 'src/total.mjs:1', test: 'case-1' }, { never: 'perder pedido', code: '', test: '' }] })] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const lines = world.lines(id);
  const at = lines.indexOf('revisão: nenhum defeito confirmado');
  assert.deepEqual(lines.slice(at, at + 6), [
    'revisão: nenhum defeito confirmado', '- observação: engano; não bloqueia: o código novo responde o esperado', '- observação: o nome podia ser outro',
    'o que nunca pode acontecer, segundo o revisor, sem conferência do Ovenbird:',
    '- cobrar 100: protege: src/total.mjs:1; teste que cai sem isso: case-1', '- perder pedido: protege: nada; teste que cai sem isso: nenhum',
  ]);
  assert.deepEqual(world.status(id).reviewer.state, 'clean');
});

test('P34: o achado confirmado é rodado antes de chamar o modelo; consertado, o revisor olha de novo', async (t) => {
  const world = new ProofWorld(t, { project: ON, script: { implementer: [done(), done(BETTER)], reviewer: [review([NEGATIVE]), review()] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id).slice(-5), ['review defect', 'plan planned', 'implement done', 'prove passed', 'review clean']);
  assert.equal(world.calls(id, 'reviewer').length, 2);
  assert.equal(world.delivered(id, 'src/total.mjs'), BETTER);
  assert.ok(world.lines(id).includes('revisão: nenhum defeito confirmado'));
});

test('P34, P35: o mesmo achado pela segunda vez chama a pessoa sem pagar o modelo, qualquer que seja a resposta, e ela pode entregar assim', async (t) => {
  const timed = [looks("m.frete(-1) + ' às ' + process.hrtime.bigint()"), '0', { criterion: '1', text: 'total negativo é cobrado', at: 'src/total.mjs:1' }];
  const world = new ProofWorld(t, { project: ON, script: { implementer: [done(), done(`${FIXED}// tentei\n`)], reviewer: [review([timed], { notes: ['uma nota'] })] } });
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_review');
  assert.equal(world.calls(id, 'reviewer').length, 1);
  const [first, second] = finished(world, id, 'review');
  assert.equal(first.failure, second.failure);
  assert.notEqual(first.data.review.findings[0].observed, second.data.review.findings[0].observed);
  assert.match(world.cli('status', id).out, /^revisão: 1 defeito confirmado\n- r1-1: total negativo é cobrado \(src\/total\.mjs:1\): esperado `0`, veio `15 às \d+`\n- observação: uma nota$/m);
  assertState(await world.answer(id, 'deliver'), 'delivered');
  assert.match(world.cli('status', id).out, /- r1-1: total negativo é cobrado [^\n]*; entregue assim por você\n/);
  assert.equal(world.status(id).reviewer.delivered_anyway, true);
});

test('P33: um achado já confirmado que a máquina não consegue rodar de novo continua valendo', () => {
  const given = { id: 'r1-1', text: 'x', at: '', command: ['node', '.ovenbird/review/1.mjs'], expected: '0', confirmed: true, observed: '15' };
  const again = judgeAgain(given, { state: 'not_started', last: 'bwrap: nada' });
  assert.deepEqual([again.confirmed, again.why, again.observed], [true, 'not_started', undefined]);
  assert.match(judgeReview([again]).summary, /a máquina não conseguiu rodar de novo: bwrap: nada/);
  assert.equal(judgeAgain(given, { state: 'answered', observed: '0\n' }).confirmed, false);
  assert.equal(judgeAgain(given, { state: 'timeout', seconds: 1, last: '' }).confirmed, true);
});

test('P33: um link ou arquivos demais em .ovenbird/review não derrubam a revisão', async (t) => {
  const world = new ProofWorld(t, { project: ON, script: { reviewer: [`fs.symlinkSync('/etc/hostname', '.ovenbird/review/a-nome'); fs.writeFileSync('.ovenbird/review/grande', Buffer.alloc(10 * 1024 * 1024 + 1)); ${review([NEGATIVE])}`, review()], implementer: [done(), done(BETTER)] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const first = finished(world, id, 'review')[0].data.review;
  assert.ok(first.notes.some((note: string) => /a-nome é um link/.test(note)), JSON.stringify(first.notes));
  assert.equal(fs.existsSync(world.runPath(id, 'findings-1/review/a-nome')), false);
});

test('P29: morto no meio dos achados, eles rodam de novo e o modelo não é chamado', async (t) => {
  const slow = `import fs from 'node:fs';\nif (!fs.existsSync('sorte/siga')) await new Promise((r) => setTimeout(r, 60000));\nfs.writeFileSync('/out/observed', '0');\n`;
  const world = new ProofWorld(t, { project: { ...ON, readonly: { sorte: 'sorte' } }, script: { reviewer: [review([[slow, '0']])] } });
  fs.mkdirSync(world.path('sorte'));
  const id = await world.approved();
  await until(() => world.boxed('review/1.mjs').length > 0, 30);
  kill(world.conductor());
  assert.equal((await world.settled(id)).reason, 'interrupted');
  await until(() => world.boxed('review/1.mjs').length === 0, 5);
  fs.writeFileSync(world.path('sorte/siga'), '');
  world.cli('resume', id);
  assertState(await world.settled(id), 'delivered');
  assert.equal(world.calls(id, 'reviewer').length, 1);
  assert.equal(findings(world, id)[0].reason, 'o código novo responde o esperado');
});

test('P30: cancel durante os achados encerra em 5 s', async (t) => {
  const world = new ProofWorld(t, { project: ON, script: { reviewer: [review([['setInterval(() => {}, 1000);', '0']])] } });
  world.uncached();
  const id = await world.approved();
  await until(() => world.boxed('review/1.mjs').length > 0, 30);
  const start = performance.now();
  assert.equal(world.cli('cancel', id).code, 0);
  assert.ok(performance.now() - start < 5500);
  assertState(await world.settledAlone(id), 'cancelled');
  assert.deepEqual(world.boxed('review/1.mjs'), []);
  assert.equal(world.delivered(id, 'src/total.mjs'), FIXED);
});

test('P36: as instruções dos dois papéis são copiadas para a execução, e dizem o que a spec pede sem pedir economia', async (t) => {
  const world = new ProofWorld(t, { project: ON });
  const { id } = await world.through();
  const wanted = {
    tester: [/\/out\/observed/, /código de saída/, /import/, /código de hoje/, /só para leitura/, /\/tmp/, /código do caractere|código de cada caractere/, /prazo/],
    reviewer: [/\/out\/observed/, /\.ovenbird\/review\//, /lugares parecidos|outros lugares/, /afroux/, /copiad/, /Must never/],
  };
  for (const [role, parts] of Object.entries(wanted)) {
    const text = read(world.runPath(id, 'roles', `${role}.md`));
    assert.equal(text, read(import.meta.dirname, '..', 'roles', `${role}.md`));
    for (const part of parts) assert.match(text, part, `${role}: ${part}`);
    assert.doesNotMatch(text, /token|seja (breve|curto|rápido)|economi/i);
  }
});
