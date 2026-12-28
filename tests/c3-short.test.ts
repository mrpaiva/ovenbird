import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { finished } from './agents.ts';
import { assertState, done, FIXED, proof, read, review, sees, write } from './proofs.ts';
import { doneWith, scope, shortSteps, ShortWorld, small } from './shorts.ts';
import { DeliveryWorld } from './deliveries.ts';

const LIGHT = /Esta é a revisão curta, de um ticket pequeno/;

test('C4, C8, C9: check e a aprovação sugerem o curto, e ele usa os modelos dele, os mesmos passos e a revisão curta', async (t) => {
  const world = new ShortWorld(t);
  assert.match(world.cli('check', 'project.json', 'ticket.md').out, /^caminho sugerido: curto \(1 arquivo previsto, 2 casos, nenhum risco\)\nválido$/m);
  const id = world.run();
  const asking = await world.settled(id);
  assert.deepEqual([asking.suggested_path.path, asking.options, asking.path], ['short', ['approved', 'change_ticket', 'cancel', 'approved_short'], undefined]);
  assert.ok(world.lines(id).includes('caminho sugerido: curto (1 arquivo previsto, 2 casos, nenhum risco)'));
  const status = await world.answer(id, 'approved_short');
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id).map((line) => line.split(' ')[0]), ['write_proof', 'prove_old', 'plan', 'implement', 'prove', 'review', 'deliver']);
  assert.deepEqual(['tester', 'planner', 'implementer', 'reviewer'].map((role) => world.models(id, role as 'tester')), [['provador-curto'], ['forte-curto'], ['barato'], ['olhador-curto']]);
  const { prompt } = world.calls(id, 'reviewer')[0]!;
  assert.match(prompt, LIGHT);
  // A curta só acrescenta onde olhar: o que procurar é a instrução inteira de sempre.
  assert.ok(prompt.includes(read(path.join(import.meta.dirname, '../roles/reviewer.md')).trim()));
  assert.deepEqual(status.path, { now: 'short' });
  assert.ok(world.lines(id).includes('caminho: curto'));
  assert.match(read(world.runPath(id, 'entrega.md')), /^- caminho curto$/m);
  assert.doesNotMatch(read(world.runPath(id, 'pr.md')), /caminho/);
});

test('C8: approved segue no completo, com os modelos de sempre e sem a parte curta', async (t) => {
  const world = new ShortWorld(t);
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual([world.models(id, 'tester'), world.models(id, 'planner'), world.models(id, 'reviewer')], [['provador'], ['forte'], ['olhador']]);
  assert.doesNotMatch(world.calls(id, 'reviewer')[0]!.prompt, LIGHT);
  assert.ok(world.lines(id).includes('caminho: completo'));
});

test('C8: um modelo que não existe, em qualquer dos dois caminhos, para antes do primeiro agente', async (t) => {
  for (const wrong of ['olhador', 'olhador-curto']) {
    const world = new ShortWorld(t, { script: { probe: [`if (model === '${wrong}') end({ is_error: true, subtype: 'success', result: 'modelo desconhecido' }); else end({ result: 'OK' });`] } });
    const { id, status } = await world.short();
    assertState(status, 'failed', 'agent_unavailable');
    assert.match(status.detail, new RegExp(`o modelo ${wrong} não respondeu`));
    assert.deepEqual(world.calls(id, 'tester'), []);
  }
});

test('C5, C6: num ticket com risco o curto não é opção, e approved_short é recusado sem gravar nada', async (t) => {
  const world = new ShortWorld(t, { files: { 'src/session.ts': 'export const cookie = 1;\n' } }, small(scope('src/total.mjs, src/session.ts')));
  const id = world.run();
  const asking = await world.settled(id);
  assert.deepEqual([asking.suggested_path.locked, asking.options.includes('approved_short')], [true, false]);
  const before = world.events(id).length;
  const { code, err } = world.cli('answer', id, 'approved_short');
  assert.equal(code, 1);
  assert.equal(err, `o curto não vale para este ticket\nsrc/session.ts mexe em: login ou permissão\npara seguir pelo completo: ovenbird answer ${id} approved\n`);
  assert.equal(world.events(id).length, before);
  assertState(await world.answer(id, 'approved'), 'delivered');
});

test('C4: com 4 arquivos previstos o completo é sugerido, e a pessoa ainda escolhe o curto', async (t) => {
  const world = new ShortWorld(t, {}, small(scope('src/total.mjs, src/a.mjs, src/b.mjs, src/c.mjs')));
  assert.match(world.cli('check', 'project.json', 'ticket.md').out, /caminho sugerido: completo, porque são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3\n/);
  const { status } = await world.short();
  assertState(status, 'delivered');
  assert.deepEqual(status.path, { now: 'short' });
});

test('C7: um fluxo sem approved_short não fala de caminho, e ## Scope nele é texto livre', async (t) => {
  const world = new DeliveryWorld(t, {}, small('\n## Scope\n\nqualquer coisa\n'));
  assert.doesNotMatch(world.cli('check', 'project.json', 'ticket.md').out, /caminho/);
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(status.path, undefined);
  assert.doesNotMatch(world.lines(id).join('\n') + read(world.runPath(id, 'entrega.md')), /^(- )?caminho/m);
  const refused = new ShortWorld(t, {}, small('\n## Scope\n\nqualquer coisa\n')).cli('check', 'project.json', 'ticket.md');
  assert.deepEqual([refused.code, /ticket: linha \d+: ## Scope: não é "- <campo>: <valor>"/.test(refused.err)], [1, true]);
});

test('C10: um arquivo fora dos previstos passa ao completo depois da prova, com a revisão completa e a mesma prova', async (t) => {
  const world = new ShortWorld(t, { script: { implementer: [doneWith('src/outro.mjs', 'export const x = 1;\n')] } });
  const { id, status } = await world.short();
  assertState(status, 'delivered');
  assert.deepEqual([world.models(id, 'tester'), world.models(id, 'reviewer')], [['provador-curto'], ['olhador']]);
  assert.doesNotMatch(world.calls(id, 'reviewer')[0]!.prompt, LIGHT);
  assert.deepEqual(status.path, { now: 'full', left_short: { step: 'prove', reasons: ['src/outro.mjs, fora dos arquivos previstos'], risky: false } });
  const text = 'completo desde prove: src/outro.mjs, fora dos arquivos previstos';
  assert.ok(world.lines(id).includes(`caminho: ${text}`));
  assert.ok(read(world.runPath(id, 'entrega.md')).includes(`- caminho ${text}\n`));
});

test('C10: um arquivo de teste fora dos previstos e 200 linhas ficam no curto; 201 linhas, não', async (t) => {
  const lines = (n: number): string => FIXED + '// x\n'.repeat(n);
  // A linha do conserto conta duas vezes: a que saiu e a que entrou.
  for (const [extra, path] of [[198, 'short'], [199, 'full']] as const) {
    const world = new ShortWorld(t, { script: { implementer: [`fs.mkdirSync('tests', { recursive: true }); ${write('// teste\n'.repeat(500), 'tests/total.test.mjs')} ${done(lines(extra))}`] } });
    const { status } = await world.short();
    assertState(status, 'delivered');
    assert.equal(status.path.now, path, `${extra} linhas a mais`);
  }
});

test('C4, C10: a documentação não conta no que o ticket prevê nem no que a mudança toca, e uma spec fora dos previstos conta', async (t) => {
  const mkdir = (dir: string): string => `fs.mkdirSync('${dir}', { recursive: true });`;
  const planned = small(scope('src/total.mjs, src/a.mjs, src/b.mjs, README.md, docs/uso.md, .specs/features/limite/plan.md'));
  const long = '# Uso\n'.repeat(300);
  for (const [extra, now] of [['docs/outro.md', 'short'], ['.specs/features/outra/plan.md', 'full']] as const) {
    const docs = [['README.md', long], ['docs/uso.md', long], ['.specs/features/limite/plan.md', long], [extra, 'x\n']].map(([file, text]) => write(text!, file)).join(' ');
    const world = new ShortWorld(t, { script: { implementer: [`${mkdir('docs')} ${mkdir('.specs/features/limite')} ${mkdir('.specs/features/outra')} ${docs} ${done()}`] } }, planned);
    assert.match(world.cli('check', 'project.json', 'ticket.md').out, /caminho sugerido: curto \(3 arquivos previstos, /);
    const { id, status } = await world.short();
    assertState(status, 'delivered');
    assert.equal(status.path.now, now, extra);
    if (now === 'full') assert.ok(world.lines(id).includes(`caminho: completo desde prove: ${extra}, fora dos arquivos previstos`), world.lines(id).join('\n'));
  }
});

test('C11: um risco que só a mudança mostra refaz a prova com o modelo do completo, e o código é provado de novo', async (t) => {
  const world = new ShortWorld(t, { script: { implementer: [doneWith('src/acl.mjs', 'export const x = 1;\n')], tester: [proof(), proof({ 'case-2': [sees('m.frete(99)'), '15'] })] } });
  const { id, status } = await world.short();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id), [
    'write_proof proof_ready', 'prove_old ready', 'plan planned', 'implement done', 'prove passed',
    'write_proof proof_ready', 'prove_old ready_changed', 'prove passed', 'review clean', 'deliver done',
  ]);
  assert.deepEqual([world.models(id, 'tester'), world.models(id, 'reviewer')], [['provador-curto', 'provador'], ['olhador']]);
  // Quem a refaz não recebe a do modelo do curto.
  assert.doesNotMatch(world.calls(id, 'tester')[1]!.prompt, /Prova anterior/);
  assert.ok(world.lines(id).includes('caminho: completo desde prove: src/acl.mjs fala de permissão (acl); src/acl.mjs, fora dos arquivos previstos; a prova foi refeita'));
  assert.deepEqual(finished(world, id, 'prove').map(({ data }) => data.widened?.length), [2, undefined]);
});

test('C11: depois de sair do curto por outro motivo, um risco ainda refaz a prova que veio dele', async (t) => {
  const broken = FIXED.replace(': 15', ': total < 0 ? 99 : 15');
  const acl = doneWith('src/acl.mjs', 'export const x = 1;\n');
  const ways: [object, string][] = [
    [{ implementer: [done(broken), acl], reviewer: [review([[sees('m.frete(-1)', '../../src/total.mjs'), '15', { criterion: '2' }]]), review()] }, 'completo desde review: a revisão confirmou um defeito; src/acl.mjs fala de permissão (acl); a prova foi refeita'],
    [{ planner: ['plan();', `plan({ reason: 'a prova falhou' });`], implementer: [`fs.writeFileSync('src/outro.mjs', 'export const x = 1;\\n'); answer('done', { summary: 'errei' });`, acl] }, 'completo desde prove: src/outro.mjs, fora dos arquivos previstos; src/acl.mjs fala de permissão (acl); a prova foi refeita'],
  ];
  for (const [script, line] of ways) {
    const world = new ShortWorld(t, { script: { tester: [proof(), proof()], ...script } });
    const { id, status } = await world.short();
    assertState(status, 'delivered');
    assert.deepEqual(world.models(id, 'tester'), ['provador-curto', 'provador']);
    assert.equal(world.models(id, 'reviewer').at(-1), 'olhador');
    assert.ok(world.lines(id).includes(`caminho: ${line}`), world.lines(id).filter((one) => one.startsWith('caminho')).join());
  }
});

test('C11: a prova que não passou também é refeita, mesmo com as visitas do testador gastas', async (t) => {
  const steps = shortSteps();
  (steps.write_proof as { max_visits: number }).max_visits = 1;
  const world = new ShortWorld(t, { steps, script: {
    implementer: [`${write('export const x = 1;\n', 'src/acl.mjs')} answer('done', { summary: 'errei' });`, done()],
    tester: [proof(), proof()], planner: ['plan();', `plan({ reason: 'a prova falhou' });`],
  } });
  const { id, status } = await world.short();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id).slice(4, 8), ['prove failed', 'write_proof proof_ready', 'prove_old ready_changed', 'prove failed']);
  assert.deepEqual(world.models(id, 'planner'), ['forte-curto', 'forte']);
});

test('C12: um defeito confirmado pela revisão curta passa ao completo, com a próxima revisão completa', async (t) => {
  // O conserto errado passa nos dois casos, e cobra outra coisa de um total negativo.
  const broken = FIXED.replace(': 15', ': total < 0 ? 99 : 15');
  const world = new ShortWorld(t, { script: {
    implementer: [done(broken), done()], reviewer: [review([[sees('m.frete(-1)', '../../src/total.mjs'), '15', { criterion: '2' }]]), review()],
  } });
  const { id, status } = await world.short();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id).slice(4), ['prove passed', 'review defect', 'plan planned', 'implement done', 'prove passed', 'review clean', 'deliver done']);
  assert.deepEqual([world.models(id, 'reviewer'), world.models(id, 'planner'), world.models(id, 'tester')], [['olhador-curto', 'olhador'], ['forte-curto', 'forte'], ['provador-curto']]);
  assert.ok(world.lines(id).includes('caminho: completo desde review: a revisão confirmou um defeito'));
});

test('C8: mudar o ticket recomeça a escolha do caminho', async (t) => {
  const world = new ShortWorld(t, { script: { tester: [`answer('product_question', { summary: 'qual?' });`, proof()] } });
  const { id } = await world.short();
  fs.writeFileSync(world.path('ticket.md'), small(scope('src/total.mjs', 'money')));
  const asking = await world.answer(id, 'change_ticket');
  assert.equal(asking.suggested_path.locked, true);
  assert.equal(world.cli('answer', id, 'approved_short').code, 1);
  assertState(await world.answer(id, 'approved'), 'delivered');
  assert.deepEqual(world.models(id, 'tester'), ['provador-curto', 'provador']);
});
