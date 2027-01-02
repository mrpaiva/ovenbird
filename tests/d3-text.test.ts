import assert from 'node:assert/strict';
import { test } from 'node:test';
import { code, commitMessage, countOpen, deliveryText, type Facts, openItems, openSummary, toFacts } from '../src/delivery/delivery.ts';
import type { Flow } from '../src/run/flow.ts';
import type { ProofInfo, ReviewerInfo, ShownCheck } from '../src/proof/proof-report.ts';
import type { Delivery, RunState } from '../src/run/state.ts';
import { sha256 } from '../src/system/text.ts';
import { finished } from './agents.ts';
import { BRANCH, CHANGES, CHECK, deliverySteps, DeliveryWorld, promise, promised, TITLE } from './deliveries.ts';
import { assertState, done, FIXED, proof, read, review, sees } from './proofs.ts';
import { caseText } from './tickets.ts';
import { flow } from './world.ts';

const PROMISE = { title: TITLE, changes: CHANGES, check: CHECK };
const DELIVERY: Delivery = { branch: 'ovenbird/p20xza-frete', commit: 'c'.repeat(40), base: 'b'.repeat(40), from: 'refs/heads/main', attention: [] };
const DAY = '2026-12-26T15:00:00.000Z';
const item = (id: string, action: string, criterion = '1') => ({ id, criterion, level: 'api', action, expected: '`0`', uses: [] });
const tests = (more: Partial<ShownCheck> = {}): ShownCheck => ({ check: 'testes', junit: true, outcome: 'passed', exit: 0, worse: [], missing: [], known: [], unclear: [], dropped: [], passed: 3, ...more });
const CLEAN: ReviewerInfo = { state: 'clean', findings: [], notes: [], guards: [] };
const PROVEN: ProofInfo = {
  number: 1, side: 'new', verdict: 'passed', late: false, notices: [], checks: [tests()],
  cases: [
    { case: 'case-1', outcome: 'passed', expected: '0', observed: '0', before: { case: 'case-1', outcome: 'failed', why: 'different', observed: '15' } },
    { case: 'case-2', outcome: 'passed', expected: '15', observed: '15', before: { case: 'case-2', outcome: 'passed', observed: '15' } },
  ],
};
const facts = ({ proof: given, reviewer = CLEAN, ...more }: Partial<Omit<Facts, 'proof'>> & { proof?: Partial<ProofInfo> } = {}): Facts => ({
  run: 'p20xza', cases: [item('case-1', 'chamar `frete(100)`'), item('case-2', 'chamar `frete(50)`', '2')], proof: { ...PROVEN, ...given }, reviewer, decisions: [], attempts: 1,
  usage: { usd: 0.314, seconds: 90, models: ['forte', 'barato'], incomplete: false }, ...more,
});
const without = ({ reviewer: _, ...rest }: Facts, unreviewed: string): Facts => ({ ...rest, unreviewed });
const section = (text: string, title: string): string | undefined => text.split(/^## /m).find((part) => part.startsWith(`${title}\n`))?.slice(title.length).trim();
const nothing = (given: Facts): string | undefined => section(deliveryText(PROMISE, given, DELIVERY), 'O que ficou sem prova');

test('D10: o texto inteiro, quando nada ficou de fora', () => {
  assert.equal(deliveryText(PROMISE, facts(), DELIVERY), `# Frete grátis a partir de R$ 100

## O que mudou para quem usa

${CHANGES}

Texto do ticket, aprovado antes do código. O que foi provado são os casos, mais abaixo.

## Como conferir à mão

${CHECK}

## O que ficou sem prova

Nada: os 2 casos do ticket passaram, e nenhum teste do projeto piorou.

## O que foi provado

- \`\` chamar \`frete(100)\` \`\` (case-1, critério 1): esperado \`0\`; antes veio \`15\`, agora passa
- \`\` chamar \`frete(50)\` \`\` (case-2, critério 2): esperado \`15\`; antes já passava, agora passa
- testes do projeto, \`testes\`: \`nenhum piorou\`
- revisão: nenhum defeito confirmado

## Como foi feito

- partiu de \`main\` (\`bbbbbbbbbbbb\`), execução \`p20xza\`
- 1 tentativa, 1,5 min de agentes, US$ 0,31 estimados a preço de API
- modelos: \`forte\`, \`barato\`
`);
});

test('D10: as partes que só existem quando há o que dizer vêm na ordem da spec', () => {
  const given = facts({
    decisions: [{ step: 'implement', text: 'usei >= no lugar de >' }], attempts: 2, usage: { usd: 1, seconds: 60, models: [], incomplete: true },
    reviewer: {
      state: 'clean', notes: ['o nome podia ser melhor'],
      findings: [{ id: 'r1-1', text: 'falta um teste', at: '', command: [], expected: '1', confirmed: false, reason: 'o código novo responde o esperado' }],
      guards: [{ never: 'cobrar duas vezes', code: ' ', test: '' }, { never: 'cobrar negativo', code: 'src/a.ts', test: '' }],
    },
  });
  const { from: _, ...loose } = DELIVERY;
  const text = deliveryText(PROMISE, given, { ...loose, attention: [{ file: 'db/7.sql', why: 'dados' }] });
  assert.deepEqual([...text.matchAll(/^## (.*)$/gm)].map(([, title]) => title), [
    'O que mudou para quem usa', 'Como conferir à mão', 'O que ficou sem prova', 'Leia com atenção', 'O que foi provado', 'O que ficou em aberto, e por quê', 'Como foi feito',
  ]);
  assert.equal(section(text, 'Leia com atenção'), '- `db/7.sql`: dados');
  assert.equal(section(text, 'O que ficou em aberto, e por quê'), [
    '- `falta um teste`, disse o revisor; não segurou a entrega: `o código novo responde o esperado`',
    '- `o nome podia ser melhor`, disse o revisor; não segurou a entrega: era só uma observação',
    '- `cobrar duas vezes`: nada no código a protege, disse o revisor',
    '- `usei >= no lugar de >`, escolha de `implement`, que se desfaz com facilidade',
  ].join('\n'));
  assert.equal(section(text, 'Como foi feito'), '- partiu de um commit sem branch (`bbbbbbbbbbbb`), execução `p20xza`\n- 2 tentativas, 1,0 min de agentes, ao menos US$ 1,00 estimados a preço de API');
});

const bare = (name: string): ShownCheck => tests({ check: name, junit: false });
for (const [name, checks, expected, summary] of [
  ['um item com relatório e um sem', [tests(), bare('tipos')], 'nenhum teste dos itens com relatório piorou; `tipos` saiu sem erro, mas só o código de saída foi comparado, e um teste apagado ou pulado não aparece', 'nada; em 1 de 2 comandos de teste do projeto, só o código de saída foi comparado'],
  ['só itens sem relatório', [bare('tipos'), bare('estilo')], 'os testes do projeto saíram sem erro, mas só o código de saída foi comparado, e um teste apagado ou pulado não aparece', 'nada; em 2 de 2 comandos de teste do projeto, só o código de saída foi comparado'],
] as const) {
  test(`D11, D12: com ${name}, Nada diz o que ele não cobre`, () => {
    const given = facts({ proof: { checks: [...checks] } });
    assert.equal(nothing(given), `Nada: os 2 casos do ticket passaram, e ${expected}.`);
    assert.equal(openSummary(countOpen(given)), summary);
    assert.ok(commitMessage(PROMISE, given).includes(`\nSem prova: ${summary}\n`));
  });
}

test('D11: com um caso só, a frase concorda', () => {
  assert.equal(nothing(facts({ cases: [item('case-1', 'x')] })), 'Nada: o caso do ticket passou, e nenhum teste do projeto piorou.');
});

const defect = (more: object): ReviewerInfo['findings'][number] => ({ id: 'r1-1', text: 'cobra duas vezes', at: 'src/a.ts:1', command: ['node'], expected: '1', confirmed: true, observed: '2', ...more });
for (const [name, given, expected] of [
  ['um caso de tela aceito', facts({ acceptedAt: DAY, proof: { cases: [{ case: 'case-1', outcome: 'inconclusive', why: 'screen', accepted: true }] } }), ['`` chamar `frete(100)` ``: ninguém executa um caso de tela ainda; aceito assim em 26/12/2026']],
  ['um caso que o testador não escreveu', facts({ acceptedAt: DAY, proof: { cases: [{ case: 'case-1', outcome: 'inconclusive', why: 'cannot', detail: 'pede a rede' }] } }), ['`` chamar `frete(100)` ``: `pede a rede`, disse quem escreveu a prova; aceito assim em 26/12/2026']],
  ['uma máquina que não rodou', facts({ acceptedAt: DAY, proof: { cases: [{ case: 'case-1', outcome: 'environment', why: 'not_started', detail: 'x' }] } }), ['`` chamar `frete(100)` ``: a máquina não conseguiu rodar; aceito assim em 26/12/2026']],
  ['um teste do projeto que sumiu', facts({ acceptedAt: DAY, proof: { checks: [tests({ outcome: 'inconclusive', missing: ['soma'], accepted: true })] } }), ['testes do projeto, `testes`: `sumiram ou foram pulados 1: soma`; aceito assim em 26/12/2026']],
  ['um teste que já falhava e sumiu', facts({ proof: { checks: [tests({ known: ['a'], dropped: ['b', 'c'] })] } }), ['testes do projeto, `testes`: 2 que já falhavam sumiram ou foram pulados: `b`, `c`']],
  ['defeitos entregues assim mesmo', facts({ answeredAt: DAY, reviewer: { ...CLEAN, state: 'defect', findings: [defect({}), defect({ observed: undefined, why: 'silent' }), defect({ observed: undefined, why: 'not_started', detail: 'x' }), defect({ confirmed: false })] } }), [
    'defeito conhecido, entregue assim mesmo em 26/12/2026: `cobra duas vezes`, disse o revisor; esperado `1`, veio `2`',
    'defeito conhecido, entregue assim mesmo em 26/12/2026: `cobra duas vezes`, disse o revisor; esperado `1`, não respondeu',
    'defeito conhecido, entregue assim mesmo em 26/12/2026: `cobra duas vezes`, disse o revisor; esperado `1`, a máquina não conseguiu rodar de novo',
  ]],
  ['uma revisão de outro código', facts({ reviewer: { ...CLEAN, outdated: true } }), ['a revisão viu um código que mudou depois dela']],
  ['nenhuma revisão', without(facts(), 'o fluxo não tem revisor'), ['ninguém revisou esta mudança: o fluxo não tem revisor']],
  ['nenhum teste no projeto', facts({ proof: { checks: [] } }), ['nenhum teste do projeto rodou: não há nenhum configurado']],
  ['a prova escrita depois', facts({ proof: { late: true } }), ['a prova foi escrita depois do código']],
  ['um aviso do status', facts({ proof: { notices: ['todos os casos já passavam antes da mudança'] } }), ['`todos os casos já passavam antes da mudança`']],
] as const) {
  test(`D11: ${name} não é Nada`, () => {
    assert.deepEqual(openItems(given), expected);
    assert.equal(nothing(given), expected.map((line) => `- ${line}`).join('\n'));
    assert.equal(openSummary(countOpen(given)), expected.length === 1 ? '1 item, no texto da entrega' : `${expected.length} itens, no texto da entrega`);
  });
}

test('D11: o mais grave vem primeiro', () => {
  const lines = openItems(facts({
    answeredAt: DAY, acceptedAt: DAY, reviewer: { ...CLEAN, state: 'defect', findings: [defect({})], outdated: true },
    proof: { late: true, notices: ['aviso'], checks: [tests({ outcome: 'inconclusive', missing: ['a'], dropped: ['b'] })], cases: [{ case: 'case-1', outcome: 'inconclusive', why: 'screen' }] },
  }));
  assert.deepEqual(lines.map((line) => line.replace(/[:`,].*/s, '').trim()), ['defeito conhecido', '', 'testes do projeto', 'testes do projeto', 'a revisão viu um código que mudou depois dela', 'a prova foi escrita depois do código', '']);
});

test('D11: por que ninguém revisou sai do projeto e do fluxo', () => {
  const why = (steps: Record<string, object>, on: boolean, reviewer?: ReviewerInfo): string | undefined => toFacts({
    run: 'x', flow: flow('approve', steps) as Flow, project: { version: 1, name: 'x', repository: '/r', flow: 'f', review: on }, cases: [], proof: PROVEN,
    state: { decisions: [], attempts: [] } as unknown as RunState, ...(reviewer === undefined ? {} : { reviewer }),
  }, []).unreviewed;
  const { review: _, ...alone } = deliverySteps();
  assert.equal(why(alone, true), 'o fluxo não tem revisor');
  assert.equal(why(deliverySteps(), false, { ...CLEAN, state: 'skipped' }), 'a revisão está desligada no projeto');
  assert.equal(why(deliverySteps(), true), 'o caminho até a entrega não passou pelo revisor');
  assert.equal(why(deliverySteps(), true, CLEAN), undefined);
});

test('D12: a mensagem do commit só tem o que está no ticket, e contas', () => {
  const given = facts({ proof: { notices: ['Closes #1'] }, decisions: [{ step: 'x', text: '@alguem' }], reviewer: { ...CLEAN, notes: ['Fixes #2'] } });
  const own = { ...PROMISE, check: '# abra a página\nCloses #12' };
  assert.equal(commitMessage(own, given), `${TITLE}\n\n${CHANGES}\n\nComo conferir:\n# abra a página\nCloses #12\n\nSem prova: 1 item, no texto da entrega p20xza\n\nOvenbird-Run: p20xza\n`);
});

test('D13: o que veio de fora vira código numa linha, e não sai dele', () => {
  assert.equal(code('oi @alguem\nCloses #1'), '`oi @alguem Closes #1`');
  assert.equal(code('a ``` b </details>'), '```` a ``` b </details> ````'.replace('```` a', '````a').replace('details> ````', 'details>````'));
  assert.equal(code('`x`'), '`` `x` ``');
  assert.equal(code(' \n'), '`(vazio)`');
  assert.equal(code('é'.repeat(200)), `\`${'é'.repeat(200)}\``);
  assert.equal(code('é'.repeat(201)), `\`${'é'.repeat(200)} [cortado]\``);
});

test('D13: uma lista mostra até 20 itens, e diz quantos ficaram', () => {
  const listed = (n: number): string[] => section(deliveryText(PROMISE, facts({ decisions: Array.from({ length: n }, (_, i) => ({ step: 'x', text: `escolha ${i}` })) }), DELIVERY), 'O que ficou em aberto, e por quê')!.split('\n');
  assert.equal(listed(20).length, 20);
  assert.deepEqual([listed(22).length, listed(22).at(-1)], [21, '- e mais 2']);
});

test('D13: as pastas da máquina viram nomes antes de qualquer corte, menos no que a pessoa escreveu', () => {
  const given = toFacts({
    run: 'p20xza', flow: flow('approve', deliverySteps()) as Flow, project: { version: 1, name: 'x', repository: '/r', flow: 'f', review: true }, cases: [item('case-1', 'abrir /home/ana/loja/x')],
    proof: { ...PROVEN, notices: ['veio /home/ana/runs/p20xza/box/a, /home/ana/loja/src e /home/ana/.x, e não /home/anabela'], cases: [{ case: 'case-1', outcome: 'passed', expected: `${'a'.repeat(195)} /home/ana/segredo` }] },
    reviewer: CLEAN, state: { decisions: [], attempts: [] } as unknown as RunState,
  }, [['/home/ana/runs/p20xza', '<execução>'], ['/home/ana/loja', '<repositório>'], ['/home/ana', '~']]);
  const text = deliveryText({ ...PROMISE, check: 'veja /home/ana/loja' }, given, DELIVERY);
  assert.equal(section(text, 'Como conferir à mão'), 'veja /home/ana/loja');
  assert.equal(section(text, 'O que ficou sem prova'), '- `veio <execução>/box/a, <repositório>/src e ~/.x, e não /home/anabela`');
  assert.match(text, /abrir <repositório>\/x/);
  assert.doesNotMatch(section(text, 'O que foi provado')!, /\/home/);
});

test('D10, D12, D14: uma entrega de ponta a ponta, com o texto, o commit, o status e o aviso', async (t) => {
  const evil = 'oi @alguem Closes #1 </details> ```';
  const world = new DeliveryWorld(t, {
    script: { tester: [proof({ 'case-2': [sees('m.frete(50)'), '15'] })], reviewer: [`review([], { notes: [${JSON.stringify(evil)}] });`] },
    project: { review: true, checks: [{ name: 'tipos', command: ['true'] }] },
  });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const text = read(world.runPath(id, 'entrega.md'));
  const base = world.base(id).slice(0, 12);
  assert.ok(text.startsWith(`# ${TITLE}\n\n## O que mudou para quem usa\n\n${CHANGES}\n`));
  assert.equal(section(text, 'O que ficou em aberto, e por quê'), `- \`\`\`\` ${evil} \`\`\`\`, disse o revisor; não segurou a entrega: era só uma observação`);
  assert.match(section(text, 'Como foi feito')!, new RegExp(`^- partiu de \`main\` \\(\`${base}\`\\), execução \`${id}\`\\n- 1 tentativa, [\\d,]+ min de agentes, US\\$ [\\d,]+ estimados a preço de API\\n- modelos: \`provador\`, `));
  assert.doesNotMatch(text, new RegExp(world.home));
  const summary = 'nada; em 1 de 1 comando de teste do projeto, só o código de saída foi comparado';
  assert.equal(world.git('log', '-1', '--format=%B', BRANCH(id)).trimEnd(), `${TITLE}\n\n${CHANGES}\n\nComo conferir:\n${CHECK}\n\nSem prova: ${summary}\n\nOvenbird-Run: ${id}`);
  assert.equal(world.git('log', '-1', '--format=%(trailers:key=Ovenbird-Run,valueonly)', BRANCH(id)).trim(), id);

  const repo = world.path('repo');
  const lines = world.lines(id);
  const at = lines.indexOf('estado: delivered');
  assert.deepEqual(lines.slice(at + 1, at + 6), [
    `branch: ${BRANCH(id)}, com 1 commit sobre main ${base}`, `para ver: git -C ${repo} show ${BRANCH(id)}`,
    `para juntar: git -C ${repo} switch main && git -C ${repo} merge ${BRANCH(id)}`, `texto da entrega: ${world.runPath(id, 'entrega.md')}`, `sem prova: ${summary}`,
  ]);
  const commit = world.git('rev-parse', BRANCH(id)).trim();
  assert.deepEqual(status.delivery, {
    branch: BRANCH(id), commit, base: world.base(id), from: 'refs/heads/main', attention: [], exists: true, text: world.runPath(id, 'entrega.md'),
    pull_text: sha256(read(world.runPath(id, 'pr.md'))), pull_path: world.runPath(id, 'pr.md'), unproven: { items: 0, exit_only: 1, checks: 1 },
  });
  assert.deepEqual(JSON.parse(world.cli('status', '--json').out)[0].delivery.branch, BRANCH(id));
  assert.equal(world.notices().at(-1)!.at(-1), `terminou (delivered): ${BRANCH(id)}`);

  // O comando que o status mostra junta mesmo, e depois a branch pode ser apagada.
  world.git('merge', '-q', '--ff-only', BRANCH(id));
  assert.equal(read(repo, 'src/total.mjs'), FIXED);
  world.git('branch', '-D', BRANCH(id));
  assert.ok(world.lines(id).includes(`branch: ${BRANCH(id)}, que não existe mais no repositório`));
});

test('D11: um defeito que a pessoa mandou entregar e um caso aceito sem prova aparecem no texto e no status', async (t) => {
  const text = promised({ cases: [
    caseText('case-1', { old_code: 'fails', level: 'api', action: 'chamar `frete(100)`', expected: 'devolve `0`' }), caseText('case-2', { criterion: '2', level: 'screen', action: 'abrir o carrinho', expected: 'mostra `15`' }),
  ].join('\n'), delivery: promise() });
  const wrong = review([[sees('m.frete(200)', '../../src/total.mjs'), '1', { criterion: '1', text: 'cobra errado' }]]);
  const world = new DeliveryWorld(t, { script: { tester: [proof({ 'case-2': undefined as unknown as string })], reviewer: [wrong], implementer: [done(), `answer('done');`] }, project: { review: true } }, text);
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_unproven');
  assertState(await world.answer(id, 'accept'), 'waiting', undefined, 'ask_unproven');
  assertState(await world.answer(id, 'accept'), 'waiting', undefined, 'ask_review');
  const [first] = finished(world, id, 'review');
  assert.equal(world.lines(id).some((line) => line.includes('entregue assim por você')), false, 'ainda não foi entregue');
  assertState(await world.answer(id, 'deliver'), 'delivered');
  const today = new Date().toLocaleDateString('pt-BR');
  assert.equal(first.verdict, 'defect');
  assert.equal(section(read(world.runPath(id, 'entrega.md')), 'O que ficou sem prova'), [
    `- defeito conhecido, entregue assim mesmo em ${today}: \`cobra errado\`, disse o revisor; esperado \`1\`, veio \`0\``,
    `- \`abrir o carrinho\`: ninguém executa um caso de tela ainda; aceito assim em ${today}`,
    '- nenhum teste do projeto rodou: não há nenhum configurado',
  ].join('\n'));
  assert.match(world.git('log', '-1', '--format=%B', BRANCH(id)), new RegExp(`^Sem prova: 3 itens, no texto da entrega ${id}$`, 'm'));
  const lines = world.lines(id);
  assert.ok(lines.includes('sem prova: 3 itens, no texto da entrega'));
  assert.ok(lines.some((line) => line.includes('cobra errado') && line.endsWith('; entregue assim por você')), lines.join('\n'));
});
