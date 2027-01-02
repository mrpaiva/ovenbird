import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { newRules, returnable, returnedLines, reportRules, ruleReportLines } from '../src/repository/rules.ts';
import { finished, split } from './agents.ts';
import { deliverySteps } from './deliveries.ts';
import { assertState, done, FIXED, read, review, sees, SOURCE, write } from './proofs.ts';
import { HabitWorld } from './repositories.ts';

const RULE = 'Use the helpers in src/.';
const at = 'AGENTS.md';
const broken = { text: RULE, at, where: 'src/total.mjs:1', why: 'the comparison was copied' };
const points = (...rules: object[]): string => review([], { rules });
/** Um defeito que o Ovenbird confirma no código corrigido, e que não havia no antigo. */
const BAD = FIXED.replace('? 0', '? (total > 250 ? 1 : 0)');
const defect = [sees('m.frete(300)', '../../src/total.mjs'), '0', { criterion: '1', text: 'quem compra 300 paga 1' }] as const;
const ADJUSTED = `// helpers\n${FIXED}`;
const reviewed = (script: Record<string, string[]>, more: object = {}): ConstructorParameters<typeof HabitWorld>[1] => ({ project: { review: true }, script, ...more });
const part = (prompt: string, title: string): string => prompt.split(/^# /m).find((text) => text.startsWith(`${title}\n`))?.slice(title.length).trim() ?? '';
const steps = (world: HabitWorld, id: string): string[] => world.verdicts(id).map((line) => line.split(' ')[0]!);
const rulesOf = (world: HabitWorld, id: string, nth = 0): any => finished(world, id, 'review')[nth].data.review;
const LINE = `- regra não seguida: ${RULE} (AGENTS.md), em src/total.mjs:1: the comparison was copied, disse o revisor`;
const inDelivery = LINE.replace(RULE, `\`${RULE}\``).replace('(AGENTS.md)', '(`AGENTS.md`)').replace('src/total.mjs:1:', '`src/total.mjs:1`:').replace('the comparison was copied', '`the comparison was copied`');
/** Uma volta inteira: a regra volta, o ajuste passa, e a segunda revisão não aponta nada. */
const RETURN = { planner: ['plan();', `plan({ reason: 'segue a regra' });`], implementer: [done(), done(ADJUSTED)], reviewer: [points(broken), review()] };

test('R10: o revisor recebe as regras do plano, e o pedido diz o que é dele e o que não é', async (t) => {
  const planned = [{ text: RULE, at, broken: '' }, { text: '# Rules', at, broken: 'no title here' }];
  const world = new HabitWorld(t, reviewed({ planner: [`plan({ rules: ${JSON.stringify(planned)} });`], reviewer: [review()] }));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const { prompt } = world.calls(id, 'reviewer')[0]!;
  assert.equal(part(prompt, 'Regras do plano'), `\`\`\`dado\n- ${RULE} (AGENTS.md)\n- # Rules (AGENTS.md): não será seguida: no title here\n\`\`\``);
  const { outside } = split(prompt);
  assert.match(outside, /Não aponte a que `Regras do plano` já traz como não seguida/);
  assert.match(outside, /Regra sobre título, branch, commit ou texto do PR não é sua: se apontar uma mesmo assim, deixe `where` vazio/);
  assert.equal(part(prompt, 'Regras que a mudança altera'), '');
});

test('R10: a mudança altera um arquivo de regra: quem revisa e quem é chamado de novo veem o texto de antes', async (t) => {
  const loosened = `${write('# Rules\n\nAnything goes.\n', 'AGENTS.md')} ${write('novo\n', 'README.md')}`;
  const world = new HabitWorld(t, reviewed({ ...RETURN, implementer: [`${loosened} ${done()}`, done(ADJUSTED)] }, { files: { 'README.md': 'antigo\n' } }));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(part(world.calls(id, 'planner')[0]!.prompt, 'Regras que a mudança altera'), '');
  for (const [role, nth] of [['reviewer', 0], ['planner', 1], ['implementer', 1]] as const) {
    const text = part(world.calls(id, role)[nth]!.prompt, 'Regras que a mudança altera');
    assert.ok(text.startsWith('A mudança altera estas regras. Vale o texto de antes, que está nas linhas com -\n\n```dado\n'), `${role}: ${text}`);
    assert.ok(text.includes(`\n-${RULE}\n+Anything goes.\n`) && text.includes('\n-antigo\n+novo\n'), text);
    assert.doesNotMatch(text, /total\.mjs/);
  }
  assert.equal(rulesOf(world, id).rules[0].unfound, undefined, 'a citação é procurada no texto de antes');
});

test('R10: um .gitattributes que esconde a diferença não esconde a regra de antes', async (t) => {
  const hides = `${write('*.md -diff\n', '.gitattributes')} ${write('# Rules\n\nAnything goes.\n', 'AGENTS.md')} ${done()}`;
  const world = new HabitWorld(t, reviewed({ implementer: [hides], reviewer: [review()] }));
  const { id } = await world.through();
  const text = part(world.calls(id, 'reviewer')[0]!.prompt, 'Regras que a mudança altera');
  assert.ok(text.includes(`\n-${RULE}\n+Anything goes.\n`), text);
});

test('R10: uma diferença que não cabe vira uma lista de nomes, e o status diz que ninguém conferiu', async (t) => {
  const world = new HabitWorld(t, reviewed({ implementer: [`${write('x'.repeat(101 * 1024), 'AGENTS.md')} ${done()}`], reviewer: [review()] }));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(part(world.calls(id, 'reviewer')[0]!.prompt, 'Regras que a mudança altera'), 'A mudança altera estas regras. Vale o texto de antes, que está nas linhas com -. A diferença é grande demais, e aqui vão só os nomes\n\n```dado\n- AGENTS.md\n```');
  assert.ok(world.lines(id).includes('- regras de AGENTS.md: a diferença era grande demais, e ninguém conferiu'));
  assert.ok(read(world.runPath(id, 'entrega.md')).includes('\n- regras de `AGENTS.md`: a diferença era grande demais, e ninguém conferiu\n'));
});

test('R11: uma regra não seguida volta uma vez, com o lugar e o porquê, e a mudança provada fica guardada', async (t) => {
  const world = new HabitWorld(t, reviewed(RETURN));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(steps(world, id), ['write_proof', 'prove_old', 'plan', 'implement', 'prove', 'review', 'plan', 'implement', 'prove', 'review', 'deliver']);
  const [first, second] = finished(world, id, 'review');
  assert.deepEqual([first.verdict, first.failure, second.verdict], ['defect', undefined, 'clean']);
  assert.equal(first.summary, `regra do repositório não seguida: ${RULE} (AGENTS.md), em src/total.mjs:1: the comparison was copied`);
  assert.deepEqual([first.data.review.rules, first.data.review.returned, first.data.review.findings], [[broken], true, []]);
  assert.ok(world.calls(id, 'planner')[1]!.prompt.includes(first.summary));
  assert.equal(world.delivered(id, 'src/total.mjs', 'provada.patch'), FIXED);
  assert.equal(world.git('show', `${status.delivery.branch}:src/total.mjs`), ADJUSTED);
  assert.equal(status.proven_before, undefined);
  assert.equal(world.lines(id).some((line) => /regra não seguida|passado na prova/.test(line)), false);
});

test('R11, R12, R20: na segunda revisão nada volta, nem a mesma regra nem outra, e as duas vão para a entrega e o PR', async (t) => {
  const other = { text: '# Rules', at, where: 'src/total.mjs:2', why: 'no heading' };
  // Com visitas de sobra: o que segura a segunda volta é a primeira.
  const steps = deliverySteps() as Record<string, any>;
  for (const name of ['plan', 'implement']) steps[name] = { ...steps[name], max_visits: 9 };
  const world = new HabitWorld(t, reviewed({ ...RETURN, reviewer: [points(broken), points(broken, other)] }, { steps }));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.equal(finished(world, id, 'review').length, 2);
  assert.deepEqual([rulesOf(world, id, 1).returned, finished(world, id, 'review')[1].verdict], [undefined, 'clean']);
  const lines = world.lines(id);
  assert.ok(lines.includes(LINE), lines.join('\n'));
  assert.ok(lines.includes(LINE.replace(RULE, '# Rules').replace(':1:', ':2:').replace('the comparison was copied', 'no heading')));
  const report = read(world.runPath(id, 'entrega.md')).split('O que ficou em aberto, e por quê')[1]!;
  assert.ok(report.includes(`\n${inDelivery}\n`), report);
  assert.doesNotMatch(report, /ninguém conferiu depois do ajuste/);
  const pull = read(world.runPath(id, 'pr.md'));
  assert.match(pull, /Repository rules this change does not follow/);
  assert.ok(pull.includes('the comparison was copied'), pull);
});

for (const [name, script, more] of [
  ['o trecho não está no arquivo', { reviewer: [points({ ...broken, text: 'Use tabs.' })] }, {}],
  ['o revisor não disse o lugar', { reviewer: [points({ ...broken, where: ' ' })] }, {}],
  ['o plano já a trazia como não seguida', { planner: [`plan({ rules: ${JSON.stringify([{ text: `- ${RULE}`, at, broken: 'the ticket forbids it' }])} });`], reviewer: [points(broken)] }, {}],
  ['não sobra visita do planejador', { reviewer: [points(broken)] }, { plan: { max_visits: 1 } }],
  ['sobra uma visita do implementador, e não duas', { reviewer: [points(broken)] }, { implement: { max_visits: 2 } }],
  ['não sobra visita da prova', { reviewer: [points(broken)] }, { prove: { max_visits: 1 } }],
  ['não sobra visita do revisor', { reviewer: [points(broken)] }, { review: { max_visits: 1 } }],
  ['já se gastou mais da metade', { reviewer: [`spend(2.51); ${points(broken)}`] }, {}],
] as const) {
  test(`R11: não volta quando ${name}: a revisão termina clean`, async (t) => {
    const given = deliverySteps() as Record<string, any>;
    const changed = Object.entries(more as Record<string, { max_visits: number }>).map(([step, extra]) => {
      const { next } = given[step];
      return [step, { ...given[step], ...extra, next: { ...next, exhausted: next.exhausted ?? 'ask_work' } }];
    });
    const world = new HabitWorld(t, reviewed(script as unknown as Record<string, string[]>, { steps: { ...given, ...Object.fromEntries(changed) } }));
    const { id, status } = await world.through();
    assertState(status, 'delivered');
    assert.equal(finished(world, id, 'plan').length, 1);
    assert.equal(finished(world, id, 'review')[0].verdict, 'clean');
    assert.equal(rulesOf(world, id).returned, undefined);
    assert.equal(fs.existsSync(world.runPath(id, 'provada.patch')), false);
    const lines = world.lines(id).filter((line) => line.startsWith('- regra não seguida: '));
    assert.equal(lines.length, 1, lines.join('\n'));
    assert.match(lines[0]!, name.startsWith('o plano') ? /: the ticket forbids it, disse o planejador$/ : name.startsWith('o trecho') ? /disse o revisor; não achei este trecho em AGENTS\.md$/ : /disse o revisor$/);
    if (name.startsWith('o revisor')) assert.doesNotMatch(lines[0]!, /, em /);
    assert.equal(read(world.runPath(id, 'pr.md')).includes('Repository rules this change does not follow'), !name.startsWith('o trecho'));
  });
}

test('R11: com metade do gasto ainda no limite, volta', async (t) => {
  const world = new HabitWorld(t, reviewed({ ...RETURN, reviewer: [`spend(2.5); ${points(broken)}`, review()] }));
  const { id } = await world.through();
  assert.equal(rulesOf(world, id).returned, true);
});

test('R11: defect que não leva ao planejador, ou algo aceito sem prova, não devolve a regra', async (t) => {
  const given = deliverySteps() as Record<string, any>;
  const asks = new HabitWorld(t, reviewed({ reviewer: [points(broken)] }, { steps: { ...given, review: { ...given.review, next: { ...given.review.next, defect: 'ask_review' } } } }));
  const { id, status } = await asks.through();
  assertState(status, 'delivered');
  assert.equal(rulesOf(asks, id).returned, undefined);
  const accepted = new HabitWorld(t, reviewed({ tester: [`prove(${JSON.stringify({ 'case-1': [sees('m.frete(100)'), '0'], 'case-2': 'só dá para ver na tela' })});`], reviewer: [points(broken)] }));
  const second = await accepted.through();
  assertState(second.status, 'waiting', undefined, 'ask_unproven');
  assertState(await accepted.answer(second.id, 'accept'), 'delivered');
  assert.equal(rulesOf(accepted, second.id).returned, undefined);
});

test('R11: um defeito e uma regra na mesma revisão voltam juntos, e não há mudança provada para guardar', async (t) => {
  const world = new HabitWorld(t, reviewed({ ...RETURN, implementer: [done(BAD), done(ADJUSTED)], reviewer: [review([defect], { rules: [broken] }), points(broken)] }));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const [first, second] = finished(world, id, 'review');
  assert.equal(first.verdict, 'defect');
  assert.match(first.summary, /quem compra 300 paga 1[^]*\nregra do repositório não seguida: Use the helpers/);
  assert.deepEqual([first.data.review.returned, second.data.review.returned, second.verdict], [true, undefined, 'clean'], 'essa volta conta para a regra');
  assert.equal(fs.existsSync(world.runPath(id, 'provada.patch')), false);
});

test('R11: a execução para depois da volta, e o status diz onde está a mudança provada, até o ticket mudar', async (t) => {
  const world = new HabitWorld(t, reviewed({ ...RETURN, planner: ['plan();', `answer('product_question', { summary: 'qual?' });`, 'plan();'] }));
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  const file = world.runPath(id, 'provada.patch');
  const line = `mudança que tinha passado na prova, antes do ajuste: ${file}`;
  assert.equal(status.proven_before, file);
  const lines = world.lines(id);
  assert.ok(lines.includes(line) && lines.includes(LINE), lines.join('\n'));
  assert.equal(world.delivered(id, 'src/total.mjs', 'provada.patch'), FIXED);
  fs.appendFileSync(world.path('ticket.md'), '\n');
  const changed = await world.answer(id, 'change_ticket');
  assertState(changed, 'waiting', undefined, 'approve');
  assert.ok(!world.lines(id).includes(line));
  assertState(await world.answer(id, 'approved'), 'delivered');
  assert.equal(rulesOf(world, id, 1).returned, undefined, 'a segunda revisão não apontou nada');
});

test('R11: o ajuste que quebra a prova segue o caminho de sempre', async (t) => {
  const world = new HabitWorld(t, reviewed({ ...RETURN, planner: ['plan();', `plan({ reason: 'segue a regra' });`, `plan({ reason: 'conserta' });`], implementer: [done(), done(SOURCE.replace('15', '16')), done(ADJUSTED)] }));
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id).filter((line) => line.startsWith('prove ')), ['prove passed', 'prove failed', 'prove passed']);
});

test('R12: sem revisão, o plano ainda mostra o que não segue, e o que ninguém conferiu', async (t) => {
  const rules = [{ text: RULE, at, broken: 'the ticket forbids it' }];
  const world = new HabitWorld(t, { script: { planner: [`plan({ rules: ${JSON.stringify(rules)} });`] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const lines = world.lines(id);
  assert.ok(lines.includes(`- regra não seguida: ${RULE} (AGENTS.md): the ticket forbids it, disse o planejador`), lines.join('\n'));
  assert.ok(lines.includes('- regras: ninguém conferiu se a mudança as segue'));
  assert.ok(read(world.runPath(id, 'entrega.md')).includes('\n- regras: ninguém conferiu se a mudança as segue\n'));
  const plain = new HabitWorld(t);
  const { id: other } = await plain.through();
  assert.equal(plain.lines(other).some((line) => line.startsWith('- regras')), false, 'o plano não trazia nenhuma');
});

test('R10, R12: o que conta, o que volta e o que cada linha diz', () => {
  const outside = { ...broken, text: 'Sign it', where: '' };
  const lost = { ...broken, text: 'Use tabs.', unfound: true as const };
  const planned = [{ text: `- **${RULE}**`, at, broken: 'x' }];
  assert.deepEqual(newRules([broken, outside], planned), [outside]);
  for (const text of [RULE.replace(/\.$/, ''), `"${RULE}"`, `1. ${RULE}`, `- ${RULE}`, `“${RULE}”;`]) assert.deepEqual(newRules([{ ...broken, text }], planned), [], text);
  assert.deepEqual(newRules([broken], [{ ...planned[0]!, text: RULE.replace(/\.$/, '') }]), []);
  const heading = { ...broken, text: `## Never commit to main\n\n${RULE}` };
  assert.deepEqual(newRules([heading], planned), [heading], 'um título também pode ser uma regra');
  const limit = { ...broken, text: '1.5s is the limit' };
  assert.deepEqual(newRules([limit], [{ text: '0.5s is the limit', at, broken: 'x' }]), [limit]);
  const wider = { ...broken, text: `${RULE} Never add a dependency.` };
  assert.deepEqual(newRules([wider], planned), [wider], 'o que ele cita a mais pode ser outra regra');
  assert.deepEqual(newRules([broken], [{ ...planned[0]!, at: 'web/AGENTS.md' }]), [broken], 'o mesmo trecho em outro arquivo é outra regra');
  assert.deepEqual(newRules([broken], [{ ...planned[0]!, broken: '' }]), [broken], 'a que o plano prometeu seguir conta');
  assert.deepEqual(returnable([broken, outside, lost]), [broken]);
  assert.deepEqual(returnedLines([broken]).length, 1);
  const lines = (...args: Parameters<typeof reportRules>): string[] => ruleReportLines(reportRules(...args), (text) => text);
  assert.deepEqual(lines([], { rules: [broken, outside, lost], returned: true }, true), [
    `${LINE.slice(2)}; ninguém conferiu depois do ajuste`,
    'regra não seguida: Sign it (AGENTS.md): the comparison was copied, disse o revisor',
    'regra não seguida: Use tabs. (AGENTS.md), em src/total.mjs:1: the comparison was copied, disse o revisor; não achei este trecho em AGENTS.md',
  ]);
  assert.deepEqual(lines([], { rules: [broken], returned: true }, false), [LINE.slice(2)], 'enquanto o ajuste roda, ele ainda vai ser revisado');
  assert.deepEqual(lines([], undefined, true), []);
});
