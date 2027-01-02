import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { checkFlow } from '../src/run/flow.ts';
import { finished } from './agents.ts';
import { BRANCH, deliverySteps, DeliveryWorld, movingSteps, promise, promised } from './deliveries.ts';
import { assertState, done, FIXED, proof, read, review, SOURCE, STRAIGHT, write } from './proofs.ts';
import { caseText } from './tickets.ts';
import { flow, person } from './world.ts';

const DELIVER = movingSteps().deliver as { next: Record<string, string> };
const deliver = (next: Record<string, string>): Record<string, object> => ({ deliver: { ...DELIVER, next } });

test('D29: o fluxo que refaz a prova é aceito, e a volta por base_changed não é repetição sem limite', () => {
  assert.deepEqual(checkFlow(flow('approve', movingSteps())), []);
});

for (const [name, extra, expected] of [
  ['só base_changed', deliver({ done: 'delivered', base_changed: 'prove_old' }), 'passo deliver: base_changed e conflict vêm juntos: falta o destino de um deles em next'],
  ['só conflict', deliver({ done: 'delivered', conflict: 'ask_base' }), 'passo deliver: base_changed e conflict vêm juntos: falta o destino de um deles em next'],
  ['base_changed para a prova no código novo', deliver({ ...DELIVER.next, base_changed: 'prove' }), 'passo deliver: next.base_changed precisa levar a prove_old, que roda a prova no código antigo'],
  ['conflict para um passo que pergunta outra coisa', deliver({ ...DELIVER.next, conflict: 'ask_work' }), 'passo deliver: next.conflict precisa levar a um passo de pessoa com "accepts": "old_base"'],
  ['as_is para outro passo', { ask_base: { ...movingSteps().ask_base, next: { as_is: 'plan', cancel: 'cancelled' } } }, 'passo ask_base: next.as_is precisa levar a deliver'],
  ['outro passo que leva à pergunta da base', { ask_review: person({ deliver: 'ask_base', cancel: 'cancelled' }) }, 'passo ask_review: next.deliver não pode levar a ask_base: só o conflict de deliver pergunta pela base'],
  ['dois passos que perguntam pela base', { ask_base2: movingSteps().ask_base! }, 'passo ask_base2: só pode haver um passo com "accepts": "old_base", e já existe ask_base'],
  ['old_base num deliver que não pergunta', { deliver: deliverySteps().deliver! }, 'passo ask_base: não pode ser alcançado a partir de approve'],
] as const) {
  test(`D29: ${name} é recusado`, () => {
    const errors = checkFlow(flow('approve', movingSteps(extra)));
    assert.ok(errors.includes(expected), JSON.stringify(errors, null, 2));
  });
}

test('D29: old_base num fluxo sem deliver é recusado', () => {
  const errors = checkFlow(flow('ask', { ask: { ...person({ ok: 'delivered' }), accepts: 'old_base' } }));
  assert.deepEqual(errors, ['passo ask: "accepts": "old_base" só vale num fluxo com deliver']);
});

test('D29: com um git antigo, run recusa o fluxo que refaz a prova, e só ele', (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const real = world.env.PATH!.split(':').map((dir) => `${dir}/git`).find((file) => fs.existsSync(file))!;
  const old = (version: string): void => fs.writeFileSync(world.path('bin/git'), `#!/bin/sh\ncase " $* " in *" --version "*) echo "git version ${version}"; exit 0;; esac\nexec ${real} "$@"\n`, { mode: 0o755 });
  old('2.40.4');
  const refused = world.cli('check', 'project.json', 'ticket.md');
  assert.deepEqual([refused.code, refused.err], [1, 'o git desta máquina é o 2.40, e refazer a prova quando a base anda pede o 2.41 ou mais novo; atualize o git, ou tire base_changed e conflict do passo deliver\n']);
  old('2.41.0');
  assert.equal(world.cli('check', 'project.json', 'ticket.md').code, 0);
  old('2.40.4');
  fs.writeFileSync(world.path('flow/flow.json'), JSON.stringify(flow('approve', deliverySteps())));
  assert.equal(world.cli('check', 'project.json', 'ticket.md').code, 0);
});

/** Um teste do projeto que diz quanto o arquivo `outro.txt` tem: a base nova muda o que ele mostra. */
const NOTES = { 'notas.txt': 'a\nb\nc\nd\ne\nf\n' };
const AGAIN = ['deliver base_changed', 'prove_old ready_changed', 'prove passed', 'review clean'];
const REVIEWED = [...STRAIGHT.slice(0, -1), 'review clean'];
/** O implementador muda também um arquivo que a base vai mudar em outra parte. */
const BOTH = `${write('A\nb\nc\nd\ne\nf\n', 'notas.txt')} ${done()}`;

test('D30, D31: a mudança vai para a base nova, tudo é provado de novo nela, e nenhum outro agente é chamado', async (t) => {
  const world = new DeliveryWorld(t, {
    steps: movingSteps(), files: { ...NOTES, 'protegido.txt': 'antes\n' }, script: { implementer: [BOTH] },
    project: { review: true, protected: ['package.json', 'protegido.txt'], checks: [{ name: 'tipos', command: ['test', '-f', 'package.json'] }] },
  });
  const id = world.run();
  await world.settled(id);
  const tip = world.advance({ 'notas.txt': 'a\nb\nc\nd\ne\nF\n', 'protegido.txt': 'depois\n' });
  const before = world.untouched();
  world.approve(id);
  const status = await world.settled(id);
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id), [...REVIEWED, ...AGAIN, 'deliver done']);
  assert.deepEqual([world.calls(id, 'tester').length, world.calls(id, 'planner').length, world.calls(id, 'implementer').length, world.calls(id, 'reviewer').length], [1, 1, 1, 2]);
  assert.equal(world.events(id).filter(({ type }) => type === 'baseline').length, 2);
  assert.equal(finished(world, id, 'deliver')[0].summary, `a main andou, e a prova roda de novo em ${tip.slice(0, 12)}`);

  assert.deepEqual([status.delivery.base, status.delivery.moved], [tip, undefined]);
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`).trim(), tip);
  assert.equal(world.git('show', `${BRANCH(id)}:notas.txt`), 'A\nb\nc\nd\ne\nF\n');
  assert.deepEqual(world.git('diff', '--name-only', 'main', BRANCH(id)).trim().split('\n'), ['notas.txt', 'src/total.mjs']);
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^{tree}`).trim(), world.tree(id));
  assert.deepEqual(world.untouched(), before);
  world.git('checkout', '-q', '--detach', 'main');
  world.git('apply', '--index', world.runPath(id, 'changes.patch'));
  assert.equal(world.git('write-tree').trim(), world.tree(id));
  assert.match(read(world.runPath(id, 'entrega.md')), new RegExp(`partiu de \`main\` \\(\`${tip.slice(0, 12)}\`\\)`));
});

test('D30: se o defeito já não existe na base nova, a pessoa é chamada', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'src/total.mjs': SOURCE.replace('> 100', '> 99') });
  world.approve(id);
  const status = await world.settled(id);
  // O conserto da pessoa mexe na mesma linha: primeiro há conflito.
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'a mudança dá conflito com main em src/total.mjs');
  const lines = world.lines(id);
  assert.ok(lines.includes('passo anterior: deliver (conflict): a mudança dá conflito com main em src/total.mjs'));
  assert.equal(lines.some((line) => line.startsWith('tentativas:') || line.startsWith('antes de continuar:')), false);

  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`).trim(), world.base(id));
  assert.ok(world.lines(id).some((line) => /^atenção: a main andou 1 commit .*; há conflito em src\/total\.mjs$/.test(line)));
  assert.deepEqual(world.verdicts(id), [...STRAIGHT, 'deliver conflict', 'deliver done']);
});

test('D30: na base nova o defeito não aparece mais: not_reproduced, e a pessoa decide', async (t) => {
  // A base conserta o defeito por outro arquivo, sem conflito com a mudança.
  const other = `import { LIMITE } from './limite.mjs';\n\n\n\nexport const frete = (total) => (total > LIMITE ? 0 : 15);\n`;
  const world = new DeliveryWorld(t, {
    steps: movingSteps(), files: { 'src/total.mjs': other, 'src/limite.mjs': 'export const LIMITE = 100;\n' },
    script: { implementer: [done(other.replace('> LIMITE', '>= LIMITE'))] },
  });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'src/limite.mjs': 'export const LIMITE = 99;\n' });
  world.approve(id);
  assertState(await world.settled(id), 'waiting', undefined, 'ask_proof');
  assert.deepEqual(world.verdicts(id).slice(-2), ['deliver base_changed', 'prove_old not_reproduced']);
  // Cancelada aqui, a mudança sai para a base nova.
  assert.equal(world.cli('cancel', id).code, 0);
  world.git('apply', '--check', world.runPath(id, 'changes.patch'));
});

test('D33: a base que anda pela terceira vez chama a pessoa, sem provar de novo', async (t) => {
  // O revisor é o último antes da entrega, e a cada vez que ele responde a base anda.
  const world = new DeliveryWorld(t, { steps: movingSteps(), project: { review: true } });
  const id = await moving(world, 3);
  const status = world.status(id);
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'a main andou de novo depois de duas provas refeitas');
  assert.deepEqual(world.verdicts(id), [...REVIEWED, ...AGAIN, ...AGAIN, 'deliver conflict']);
  const proven = world.events(id).findLast((event) => event.type === 'step_finished' && event.verdict === 'base_changed') as { data: { base: string } } | undefined;
  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`).trim(), proven!.data.base);
  assert.ok(world.lines(id).some((line) => line.startsWith('atenção: a main andou 1 commit ') && line.endsWith('; a mudança entra sem conflito')));
});

test('D33: se a base para depois de duas provas refeitas, a entrega sai sem perguntar', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps(), project: { review: true } });
  const id = await moving(world, 2);
  assertState(world.status(id), 'delivered');
  assert.deepEqual(world.verdicts(id), [...REVIEWED, ...AGAIN, ...AGAIN, 'deliver done']);
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`), world.git('rev-parse', 'main'));
});

test('D33: a branch que sumiu não tem onde provar de novo: a entrega sai na base provada, com o aviso', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = world.run();
  await world.settled(id);
  world.git('branch', '-m', 'main', 'outra');
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(world.verdicts(id), [...STRAIGHT, 'deliver done']);
  assert.ok(world.lines(id).includes('atenção: a main, de onde a execução partiu, não existe mais'));
});

test('D33: se o git não sabe juntar as duas, a pessoa decide; se o código muda depois da resposta, ela é chamada de novo', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'andou.txt': '1\n' });
  world.trap('merge-tree', 'before', 'exit 129');
  world.approve(id);
  const status = await world.settled(id);
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'não deu para conferir se a mudança entra em main');

  fs.appendFileSync(world.runPath(id, 'worktree-1/src/total.mjs'), '// depois\n');
  world.advance({ 'src/total.mjs': SOURCE.replace('> 100', '> 99') });
  assertState(await world.answer(id, 'as_is'), 'failed', 'changed_after_proof', 'prove');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'waiting', undefined, 'ask_base');
  assert.equal(world.verdicts(id).at(-1), 'deliver conflict');
  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.equal(world.git('show', `${BRANCH(id)}:src/total.mjs`), `${FIXED}// depois\n`);
});

test('D30: na base nova, o que foi aceito sem prova é perguntado de novo, e um caso que passou a falhar volta ao planejador', async (t) => {
  const text = promised({ cases: [
    caseText('case-1', { old_code: 'fails', level: 'api', action: 'chamar `frete(100)`', expected: 'devolve `0`' }), caseText('case-2', { criterion: '2', level: 'screen', action: 'abrir o carrinho', expected: 'mostra `15`' }),
  ].join('\n'), delivery: promise() });
  // O frete passa a vir de outro arquivo, que a base muda sem conflito.
  const priced = (test: string): string => `import { GRATIS } from './gratis.mjs';\n\n\n\nexport const frete = (total) => (total ${test} 100 ? GRATIS : 15);\n`;
  const world = new DeliveryWorld(t, {
    steps: movingSteps(), files: { 'src/total.mjs': priced('>'), 'src/gratis.mjs': 'export const GRATIS = 0;\n' },
    script: { tester: [proof({ 'case-2': undefined as unknown as string })], planner: ['plan();', 'plan();'], implementer: [done(priced('>=')), done(priced('>=').replace('GRATIS :', '0 :'))] },
  }, text);
  const id = await world.approved();
  assertState(await world.settled(id), 'waiting', undefined, 'ask_unproven');
  world.advance({ 'andou.txt': '1\n' });
  assertState(await world.answer(id, 'accept'), 'waiting', undefined, 'ask_unproven');
  assert.deepEqual(world.verdicts(id).slice(-3), ['deliver base_changed', 'prove_old ready_changed', 'prove inconclusive']);
  world.advance({ 'src/gratis.mjs': 'export const GRATIS = 1;\n' });
  assertState(await world.answer(id, 'accept'), 'waiting', undefined, 'ask_unproven');
  const last = world.verdicts(id);
  assert.deepEqual(last.slice(last.lastIndexOf('deliver base_changed')), ['deliver base_changed', 'prove_old ready_changed', 'prove failed', 'plan planned', 'implement done', 'prove inconclusive']);
  assertState(await world.answer(id, 'accept'), 'delivered');
});

/** Aprova e faz a base andar tantas vezes, sempre com o revisor trabalhando. */
async function moving(world: DeliveryWorld, times: number): Promise<string> {
  const wait = (n: number): string => `while (!fs.existsSync(process.env.HOME + '/.claude/projects/segue-${n}')) await sleep(20); ${review()}`;
  world.claude({ tester: [proof()], planner: ['plan();'], implementer: [done()], reviewer: [1, 2, 3].map(wait) });
  const id = await world.approved();
  for (let n = 1; n <= 3; n++) {
    await world.called(id, 'reviewer', n);
    if (n <= times) world.advance({ 'andou.txt': `${n}\n` });
    fs.writeFileSync(world.runPath(id, `sessions/segue-${n}`), '');
  }
  await world.settled(id);
  return id;
}

for (const [name, command] of [['antes de a cópia ser escrita', 'worktree'], ['com a cópia pela metade', 'ls-files']] as const) {
  test(`D32: morto na troca de base, ${name}, resume termina a troca e prova na base nova`, async (t) => {
    const world = new DeliveryWorld(t, { steps: movingSteps(), files: NOTES, script: { implementer: [BOTH] } });
    const id = world.run();
    await world.settled(id);
    const tip = world.advance({ 'notas.txt': 'a\nb\nc\nd\ne\nF\n' });
    // A armadilha só arma depois de a mudança estar pronta para a base nova.
    world.dieAfter('merge-tree', command);
    world.approve(id);
    assertState(await world.settled(id), 'failed', 'interrupted');
    assert.equal(world.verdicts(id).at(-1), 'deliver base_changed');
    assert.equal(world.cli('resume', id).code, 0);
    const status = await world.settled(id);
    assertState(status, 'delivered');
    assert.deepEqual(world.verdicts(id), [...STRAIGHT, 'deliver base_changed', 'prove_old ready_changed', 'prove passed', 'review skipped', 'deliver done']);
    assert.equal(status.delivery.base, tip);
    assert.deepEqual([world.git('show', `${BRANCH(id)}:notas.txt`), world.git('show', `${BRANCH(id)}:src/total.mjs`)], ['A\nb\nc\nd\ne\nF\n', FIXED]);
  });
}

test('D32: morta na troca de base e depois cancelada, a mudança é salva para a base nova', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps(), files: NOTES, script: { implementer: [BOTH] } });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'notas.txt': 'a\nb\nc\nd\ne\nF\n' });
  world.dieAfter('merge-tree', 'worktree');
  world.approve(id);
  assertState(await world.settled(id), 'failed', 'interrupted');
  assert.equal(world.cli('cancel', id).code, 0);
  assertState(world.status(id), 'cancelled');
  world.git('apply', world.runPath(id, 'changes.patch'));
  assert.deepEqual([read(world.path('repo/notas.txt')), read(world.path('repo/src/total.mjs'))], ['A\nb\nc\nd\ne\nF\n', FIXED]);
});
