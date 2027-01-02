import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { commitStyle, languageOf, listRules, reachable, ruleFiles, type TreeFile } from '../src/repository/habits.ts';
import { AgentWorld, agentSteps } from './agents.ts';
import { DeliveryWorld, promise, promised } from './deliveries.ts';
import { ENGLISH, english, HabitWorld, TYPED } from './repositories.ts';
import { approvedFlow, approvedScripts, ticket } from './tickets.ts';
import { World } from './world.ts';

const tree = (names: readonly string[], links: Record<string, string> = {}): TreeFile[] => [
  ...names.map((file) => ({ file, id: file })), ...Object.entries(links).map(([file, link]) => ({ file, id: file, link })),
];

test('R1: a lista tem cada nome, sem diferenciar maiúsculas, na ordem da spec e da raiz para dentro', () => {
  const inOrder = [
    'Agents.MD', 'CLAUDE.md', 'GEMINI.md', '.cursorrules', '.windsurfrules', '.clinerules',
    '.github/copilot-instructions.md', 'CONTRIBUTING', '.github/contributing.rst', 'docs/CONTRIBUTING.md',
    'PULL_REQUEST_TEMPLATE.md', 'readme.adoc', '.cursor/rules/a.mdc', '.github/instructions/web/ts.md', '.github/pull_request_template/a.md', 'web/AGENTS.md', 'web/api/claude.md',
  ];
  const others = ['src/a.ts', 'web/README.md', 'web/CONTRIBUTING.md', 'docs/agents.txt', 'copilot-instructions.md', 'AGENTS.md.bak', 'src/pull_request_template.md', 'docs/README.md', 'x.cursorrules', '.cursor/config.json'];
  assert.deepEqual(ruleFiles(tree([...inOrder, ...others].reverse())), inOrder);
});

test('R1: um link vale pelo arquivo de verdade, uma vez só, também por uma pasta; para fora, não entra', () => {
  assert.deepEqual(ruleFiles(tree(['AGENTS.md', 'web/AGENTS.md'], { 'CLAUDE.md': 'AGENTS.md', 'web/CLAUDE.md': './AGENTS.md' })), ['AGENTS.md', 'web/AGENTS.md']);
  assert.deepEqual(ruleFiles(tree(['docs/ia.md'], { 'CLAUDE.md': 'docs/ia.md' })), ['docs/ia.md']);
  assert.deepEqual(ruleFiles(tree(['tools/rules/a.mdc', 'tools/rules/b/c.mdc', 'tools/d.md'], { '.cursor/rules': '../tools/rules' })), ['tools/rules/a.mdc', 'tools/rules/b/c.mdc']);
  assert.deepEqual(ruleFiles(tree(['tools/rules/a.mdc'], { '.cursor': 'tools' })), ['tools/rules/a.mdc'], 'a pasta de cima também pode ser um link');
  assert.deepEqual(ruleFiles(tree(['b.md'], { 'AGENTS.md': 'a', a: 'b.md' })), ['b.md'], 'um link para outro');
  assert.deepEqual(ruleFiles(tree(['b.md'], { 'AGENTS.md': '/etc/passwd', 'CLAUDE.md': '../fora.md', 'GEMINI.md': 'sumiu.md', '.clinerules': '.windsurfrules', '.windsurfrules': '.clinerules' })), []);
});

test('R1: as regras que valem para o repositório todo não saem da lista por haver muitas em pastas de dentro', () => {
  const inside = Array.from({ length: 20 }, (_, i) => `p${String(i + 10)}/AGENTS.md`);
  assert.deepEqual(ruleFiles(tree([...inside, 'CONTRIBUTING.md', '.cursor/rules/a.mdc'])).slice(0, 3), ['CONTRIBUTING.md', '.cursor/rules/a.mdc', 'p10/AGENTS.md']);
  const folder = Array.from({ length: 22 }, (_, i) => `.cursor/rules/${i}.mdc`);
  assert.deepEqual(ruleFiles(tree([...folder, 'README.md', 'CONTRIBUTING.md', 'AGENTS.md'])).slice(0, 3), ['AGENTS.md', 'CONTRIBUTING.md', 'README.md']);
});

test('R1: um link para pasta dentro de uma pasta que também é um link; uma volta não prende', () => {
  assert.deepEqual(ruleFiles(tree(['regras/a.mdc'], { '.cursor': '.agents', '.agents/rules': '../regras' })), ['regras/a.mdc']);
  assert.deepEqual(ruleFiles(tree(['AGENTS.md'], { a: '.', b: 'a' })), ['AGENTS.md']);
  // Cada link para a raiz reabre a árvore uma vez, e não a árvore de cada um dos outros: aqui seriam 16 milhões de nomes.
  let seen = 0;
  const up = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`examples/${i}/lib`, '../..']));
  reachable(tree(Array.from({ length: 2000 }, (_, i) => `src/${i}.ts`), up), () => ++seen < 0);
  assert.equal(seen, 2000 * 21);
});

test('R1: a lista mostra até 20 e diz quantos ficaram', () => {
  const many = Array.from({ length: 22 }, (_, i) => `${String.fromCharCode(97 + i)}/AGENTS.md`);
  assert.equal(listRules(many.slice(0, 20)), many.slice(0, 20).join(', '));
  assert.equal(listRules(many), `${many.slice(0, 20).join(', ')} e mais 2`);
  assert.equal(listRules([]), 'nenhum arquivo de regras; vale o costume do código');
});

const repeat = (n: number, text: string): string[] => Array.from({ length: n }, () => text);
for (const [typed, others, expected] of [[40, 10, true], [39, 11, false], [9, 0, false], [10, 0, true], [10, 2, true], [10, 3, false]] as const) {
  test(`R3: ${typed} de ${typed + others} commits no formato ${expected ? 'é' : 'não é'} o costume`, () => {
    assert.equal(commitStyle([...repeat(others, 'arruma'), ...repeat(typed, 'fix: a')]).conventional, expected);
  });
}

test('R3: só os 50 mais novos contam, e o exemplo é o mais novo que segue o formato', () => {
  const style = commitStyle(['Release 2', 'feat(api)!: x', ...repeat(48, 'chore: y'), ...repeat(200, 'arruma')]);
  assert.deepEqual([style.conventional, style.example], [true, 'feat(api)!: x']);
});

test('R3: o que é e o que não é o formato', () => {
  const follows = (subject: string): boolean => commitStyle(repeat(10, subject)).conventional;
  for (const subject of ['fix: a', 'feat(web): a', 'feat(web)!: a', 'feat!: a', 'docs(a, b): x']) assert.ok(follows(subject), subject);
  for (const subject of ['Fix: a', 'fix a', 'fix:a', 'fix(): a', 'fix :a', 'fix: ', 'fix-up: a', '[fix]: a']) assert.ok(!follows(subject), subject);
});

test('R4: a língua sai das palavras comuns, com ao menos três e o dobro da outra', () => {
  assert.equal(languageOf('Add the total to the page'), 'en');
  assert.equal(languageOf('Corrige o cálculo do frete para que ele não some'), 'pt');
  assert.equal(languageOf('Fix crash'), undefined);
  assert.equal(languageOf('the and'), undefined, 'duas palavras são poucas');
  assert.equal(languageOf('the and for'), 'en');
  assert.equal(languageOf('the and for de da'), undefined, 'menos que o dobro');
  assert.equal(languageOf('the and for with de da'), 'en');
  assert.equal(languageOf('```\nthe and for\n```\n`the and for` https://the.and/for/with/this'), undefined, 'código e endereço não contam');
  assert.equal(languageOf('<!-- What does the PR change and for whom? -->'), 'en', 'um comentário conta');
});

test('R2: check mostra as regras e como a entrega vai sair, antes de válido', (t) => {
  const world = new HabitWorld(t, { files: { 'README.md': '# Loja\n' } });
  for (const name of ['fix/a', 'fix/b', 'feature/c']) world.git('branch', name);
  assert.deepEqual(world.check(), {
    code: 0, warnings: [], lines: [
      'regras do repositório: AGENTS.md, .github/pull_request_template.md, README.md',
      'commits do repositório: em inglês, no formato tipo(escopo): assunto',
      'branch da entrega: fix/stop-charging-shipping-for-an-order-of-<execução>',
      'texto do PR: em inglês, no modelo .github/pull_request_template.md',
      'válido',
    ],
  });
});

test('R2: a aprovação mostra o mesmo, depois do que a entrega promete e antes dos critérios', async (t) => {
  const world = new HabitWorld(t);
  world.link('CLAUDE.md', 'AGENTS.md');
  const id = world.run();
  const status = await world.settled(id);
  const lines = world.lines(id);
  const at = lines.findIndex((line) => line.startsWith('como conferir à mão: '));
  assert.deepEqual(lines.slice(at + 1, at + 7), [
    'regras do repositório: AGENTS.md, .github/pull_request_template.md',
    'commits do repositório: em inglês, no formato tipo(escopo): assunto',
    `branch da entrega: ovenbird/${id}-fix-cart-stop-charging-shipping-for-an`,
    'texto do PR: em inglês, no modelo .github/pull_request_template.md',
    '', 'critério 1: WHEN o total é 100 THEN the system SHALL cobrar frete `0`',
  ]);
  assert.deepEqual(status.repository_rules, {
    files: ['AGENTS.md', '.github/pull_request_template.md'], commits: { language: 'en', conventional: true },
    branch: `ovenbird/${id}-fix-cart-stop-charging-shipping-for-an`, pull_request: { language: 'en', template: '.github/pull_request_template.md' },
  });
  // Vale o commit de partida, e não o que está na pasta aberta.
  fs.writeFileSync(world.path('repo/GEMINI.md'), 'x');
  world.git('add', 'GEMINI.md');
  world.git('commit', '-q', '-m', 'docs: add a rule');
  assert.deepEqual(world.status(id).repository_rules, status.repository_rules);

  fs.renameSync(world.path('repo'), world.path('longe'));
  const gone = world.lines(id);
  assert.ok(gone.includes(`regras do repositório: não deu para ler ${world.path('repo')}`), gone.join('\n'));
  assert.ok(gone.includes('critério 2: The system SHALL cobrar frete `15` abaixo disso'), 'o resto continua');
  assert.deepEqual(world.status(id).repository_rules, { unreadable: true });
});

test('R2: sem costume nenhum, as linhas dizem isso; sem deliver, só a das regras; sem agente, nenhuma', (t) => {
  const bare = new DeliveryWorld(t);
  assert.deepEqual(bare.cli('check', 'project.json', 'ticket.md').out.split('\n').slice(0, -1), [
    'regras do repositório: nenhum arquivo de regras; vale o costume do código', 'commits do repositório: não reconheci o idioma, sem um formato comum',
    'branch da entrega: ovenbird/<execução>-frete-gratis-a-partir-de-r-100', 'texto do PR: em português, sem modelo', 'válido',
  ]);
  const agents = new AgentWorld(t, { steps: agentSteps(), files: { 'CLAUDE.md': 'x' } });
  assert.equal(agents.cli('check', 'project.json', 'ticket.md').out, 'regras do repositório: CLAUDE.md\nválido\n');
  const scripts = new World(t).write({ flow: approvedFlow(), scripts: approvedScripts, ticket: ticket() });
  assert.doesNotMatch(scripts.cli('check', 'project.json', 'ticket.md').out, /regras do repositório/);
});

const PT = Array.from({ length: 10 }, (_, i) => `corrige o cálculo do item ${i} na página`);
for (const [name, fields, options, expected] of [
  ['um title sem o formato', { title: 'Stop charging shipping for an order of exactly 100' }, {}, ['aviso: title não segue o formato dos commits deste repositório, tipo(escopo): assunto, como em "feat(cart): add the total of item 0 to the page"']],
  ['um title em outra língua', { title: 'fix: tira o frete do pedido de exatos R$ 100 para que ele não apareça' }, {}, ['aviso: title está em português, e os commits deste repositório são em inglês']],
  ['um texto em outra língua que a do modelo', { changes: 'Quem compra exatos R$ 100 não paga o frete.', check: 'abra o carrinho com o total de R$ 100.' }, {}, ['aviso: changes e check estão em português, e o modelo de PR deste repositório é em inglês']],
  ['sem modelo, a comparação com os commits', {}, { subjects: PT, files: { '.github/pull_request_template.md': '' } }, ['aviso: title está em inglês, e os commits deste repositório são em português', 'aviso: changes e check estão em inglês, e os commits deste repositório são em português']],
  ['uma língua que não dá para reconhecer', { title: 'fix: shipping', changes: 'R$ 100: zero.', check: 'R$ 100' }, {}, []],
  ['um repositório sem costume', { title: 'frete' }, { subjects: ['x'], files: { '.github/pull_request_template.md': '' } }, []],
] as const) {
  test(`R4: ${name}: ${expected.length === 0 ? 'nenhum aviso' : 'aviso, sem recusar'}`, (t) => {
    const { subjects = TYPED, files = {} } = options as { subjects?: readonly string[]; files?: Record<string, string> };
    const world = new HabitWorld(t, { files }, english(fields), subjects);
    world.git('branch', 'fix/a');
    world.git('branch', 'fix/b');
    world.git('branch', 'feature/c');
    const { code, lines, warnings } = world.check();
    assert.deepEqual([code, warnings, lines.at(-1)], [0, [...expected], 'válido']);
  });
}

test('R4: run avisa do mesmo jeito e começa', (t) => {
  const world = new HabitWorld(t, {}, english({ title: 'Free shipping', branch: 'feature/x' }));
  const { code, err } = world.cli('run', 'project.json', 'ticket.md');
  assert.deepEqual([code, err], [0, 'aviso: title não segue o formato dos commits deste repositório, tipo(escopo): assunto, como em "feat(cart): add the total of item 0 to the page"\nlimite: US$ 5 e 60 min\n']);
});

test('R2: a língua do texto é a do que a pessoa escreveu; sem ela, a dos commits; sem nenhuma, português', (t) => {
  const says = (fields: Record<string, string>, subjects: readonly string[]): string => new HabitWorld(t, {}, promised({ delivery: promise(fields) }), subjects).check().lines[3]!;
  const mute = { changes: 'R$ 100: zero.', check: 'R$ 100' };
  const model = ', no modelo .github/pull_request_template.md';
  assert.equal(says({ changes: ENGLISH.changes, check: ENGLISH.check }, PT), `texto do PR: em inglês${model}`);
  assert.equal(says(mute, TYPED), `texto do PR: em inglês${model}`);
  assert.equal(says(mute, ['x']), `texto do PR: em português${model}`);
});
