import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { checkFormat, listProblems, specProblems, waveLines, type Wave, type WaveIssue } from '../src/wave/wave.ts';
import { commit, ticket } from './tickets.ts';
import { CLI, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');

const APPROVED = '**Approved**: 2026-12-30 - user: "pode"';
const SPEC = ['# Loja', '', APPROVED, '', '## Criteria', '', '1. um', '2. dois', '3. três', ''].join('\n');

const issue = (id: string, criteria: number[], extra: Partial<WaveIssue> = {}): WaveIssue => ({ issue: id, criteria, ticket: `${id.slice(1)}.md`, ...extra });
const wave = (issues: WaveIssue[]): Wave => ({ version: 1, name: 'paralelo-3', project: 'loja', spec: 'docs/spec.md', issues });
/** O exemplo do ticket, com as duas issues na ordem do arquivo. */
const EXAMPLE = wave([issue('#47', [3, 2], { after: ['#46'], allows: ['dados', 'login ou permissão'] }), issue('#46', [1])]);
const EXAMPLE_LINES = [
  'onda paralelo-3: 2 issues, da spec docs/spec.md',
  '1. #46: critério 1',
  '2. #47, depois de #46: critérios 3 e 2; libera: dados, login ou permissão',
  'válido; a máquina e o login só são conferidos ao começar',
];

/** Um ticket que passa na conferência com o fluxo da onda, com a seção de entrega e o `## Scope` que ela pede. */
const TICKET = `${ticket({ delivery: '- title: x\n- changes: x\n- check: x' })}\n## Scope\n\n- files: docs/spec.md\n- risk: none\n`;

/** As linhas de um texto, sem a última vazia. */
const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

/** Um mundo com o repositório (a spec no commit), o projeto `loja` e a onda em `onda.json`, na pasta pessoal. */
function world(t: TestContext, { spec = SPEC, project = {}, onda = EXAMPLE }: { spec?: string; project?: Record<string, unknown>; onda?: unknown } = {}): World {
  const mundo = new World(t);
  commit(mundo, { 'docs/spec.md': spec });
  // O nome da branch inicial depende da máquina: a onda sempre parte da `main`.
  execFileSync('git', ['branch', '-M', 'main'], { cwd: mundo.path('repo'), env: mundo.env });
  // O fluxo da onda é o de `examples/entrega`, por caminho inteiro: os testes que movem o `project.json` de pasta continuam achando o mesmo arquivo.
  const waveFlow = path.join(ROOT, 'examples', 'entrega', 'flow', 'flow.json');
  write(mundo.path('.config/ovenbird/loja/project.json'), { version: 1, name: 'loja', repository: mundo.path('repo'), flow: 'flow.json', wave: { flow: waveFlow }, ...project });
  write(mundo.path('onda.json'), onda);
  // Os tickets das duas issues de EXAMPLE, ao lado da onda: a conferência deles não é o foco destes testes.
  write(mundo.path('46.md'), TICKET);
  write(mundo.path('47.md'), TICKET);
  return mundo;
}

/** Roda o git no repositório do mundo, com identidade própria. */
function git(mundo: World, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: mundo.path('repo'), env: mundo.env, encoding: 'utf8' }).trim();
}

/** O `wave check` a partir de uma pasta qualquer. */
function checkFrom(mundo: World, cwd: string, args: string[]): { code: number | null; out: string[]; err: string[] } {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, env: mundo.env, encoding: 'utf8' });
  return { code: result.status, out: lines(result.stdout), err: lines(result.stderr) };
}

/** Os caminhos de uma pasta, para ver se algo foi criado ou apagado. */
const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true }).map(String).sort();

/** A onda com uma issue `#46`, para trocar um campo de cada vez. */
const withIssue = (patch: Record<string, unknown>): Record<string, unknown> => ({
  version: 1, name: 'paralelo-3', project: 'loja', spec: 'docs/spec.md', issues: [{ issue: '#46', criteria: [1], ticket: '46.md', ...patch }],
});

const PRECISA_CRITERIA = 'criteria precisa ser uma lista de números inteiros a partir de 1, sem repetir';
const PRECISA_SPEC = 'spec precisa ser um caminho relativo dentro do repositório';
const NOME = 'name só aceita letras minúsculas sem acento, números e hífen';
const PRECISA_AFTER = 'after precisa ser uma lista de issues como "#46", sem repetir';
const PRECISA_ALLOWS = 'allows só aceita, sem repetir: dados, login ou permissão, dinheiro, dependência, roda sozinho, atualização automática, regra do repositório';

test('issue 115, parte 1, critério 1: a onda do exemplo do ticket sai com a ordem e o que cada issue libera', (t) => {
  assert.deepEqual(waveLines(EXAMPLE), EXAMPLE_LINES);
  const mundo = world(t);
  const result = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(result.code, 0);
  assert.deepEqual(lines(result.out), EXAMPLE_LINES);
  assert.equal(result.err, '');
});

test('issue 115, parte 1, critério 1: com seis issues, a ordem é a primeira do arquivo cujas dependências já andaram', () => {
  const six = wave([
    issue('#5', [1], { after: ['#3'] }), issue('#4', [1]), issue('#3', [1], { after: ['#2'] }),
    issue('#2', [1]), issue('#6', [1]), issue('#1', [1], { after: ['#4', '#3', '#5'] }),
  ]);
  assert.equal(waveLines(six)[0], 'onda paralelo-3: 6 issues, da spec docs/spec.md');
  assert.deepEqual(waveLines(six).slice(1, -1), [
    '1. #4: critério 1',
    '2. #2: critério 1',
    '3. #3, depois de #2: critério 1',
    '4. #5, depois de #3: critério 1',
    '5. #6: critério 1',
    '6. #1, depois de #4, #3 e #5: critério 1',
  ]);
});

test('issue 115, parte 1, critério 1: uma issue só sai como "1 issue", e três itens saem com vírgula e "e"', () => {
  assert.deepEqual(waveLines(wave([issue('#7', [1])])).slice(0, 2), ['onda paralelo-3: 1 issue, da spec docs/spec.md', '1. #7: critério 1']);
  const three = wave([issue('#1', [1]), issue('#2', [2]), issue('#3', [3]), issue('#4', [1, 2, 3], { after: ['#1', '#2', '#3'] })]);
  assert.equal(waveLines(three)[4], '4. #4, depois de #1, #2 e #3: critérios 1, 2 e 3');
});

test('issue 115, parte 1, critério 2: o projeto por caminho parte da pasta da onda, a spec vem do commit e nada é gravado', (t) => {
  const mundo = world(t, { onda: { ...EXAMPLE, project: '../../cfg/project.json' } });
  fs.mkdirSync(mundo.path('cfg'));
  fs.renameSync(mundo.path('.config/ovenbird/loja/project.json'), mundo.path('cfg/project.json'));
  fs.rmSync(mundo.path('.config'), { recursive: true });
  fs.mkdirSync(mundo.path('ondas/a'), { recursive: true });
  fs.renameSync(mundo.path('onda.json'), mundo.path('ondas/a/onda.json'));
  fs.renameSync(mundo.path('46.md'), mundo.path('ondas/a/46.md'));
  fs.renameSync(mundo.path('47.md'), mundo.path('ondas/a/47.md'));
  // Uma mudança sem commit na spec não conta: vale o que está no commit.
  fs.writeFileSync(mundo.path('repo/docs/spec.md'), 'nada\n');
  const before = listing(mundo.home);
  const result = checkFrom(mundo, mundo.path('repo'), ['wave', 'check', '../ondas/a/onda.json']);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out.length, 4);
  assert.deepEqual(result.err, []);
  assert.deepEqual(listing(mundo.home), before, 'nada foi criado nem apagado');
});

test('issue 115, parte 1, critério 2: a spec vem do commit de base do projeto, e não do HEAD', (t) => {
  const mundo = world(t, { project: { base: 'velha' } });
  git(mundo, 'branch', 'velha');
  fs.writeFileSync(mundo.path('repo/docs/spec.md'), 'nada\n');
  git(mundo, 'commit', '-q', '-am', 'nada');
  const result = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(result.code, 0, result.err);
  assert.equal(lines(result.out).length, 4);
});

test('issue 115, parte 1, critério 2: um nome sem configuração é recusado, mesmo com um arquivo com esse nome na pasta atual', (t) => {
  const mundo = world(t, { onda: { ...EXAMPLE, project: 'outro' } });
  fs.writeFileSync(mundo.path('outro'), '{}');
  const result = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(lines(result.err), ['não há uma configuração com o nome outro', 'as que existem: loja']);
});

test('issue 115, parte 1, critério 2: um projeto configurado cujo nome termina em .json é achado pelo nome', (t) => {
  const mundo = world(t, { onda: { ...EXAMPLE, project: 'loja.json' } });
  fs.renameSync(mundo.path('.config/ovenbird/loja'), mundo.path('.config/ovenbird/loja.json'));
  // Um arquivo com esse nome na pasta da onda não é lido no lugar da configuração.
  write(mundo.path('loja.json'), {});
  const result = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(lines(result.out), EXAMPLE_LINES);
  assert.equal(result.err, '');
});

test('issue 115, parte 1, critério 2: um caminho só com o nome do arquivo parte da pasta da onda, e não da atual', (t) => {
  const mundo = world(t, { onda: { ...EXAMPLE, project: 'projeto.json' } });
  fs.mkdirSync(mundo.path('ondas'));
  fs.renameSync(mundo.path('onda.json'), mundo.path('ondas/onda.json'));
  fs.renameSync(mundo.path('46.md'), mundo.path('ondas/46.md'));
  fs.renameSync(mundo.path('47.md'), mundo.path('ondas/47.md'));
  fs.renameSync(mundo.path('.config/ovenbird/loja/project.json'), mundo.path('ondas/projeto.json'));
  // Um arquivo com esse nome na pasta atual não é lido: a pasta atual não conta.
  write(mundo.path('projeto.json'), {});
  const result = mundo.cli('wave', 'check', 'ondas/onda.json');
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(lines(result.out), EXAMPLE_LINES);
  assert.equal(result.err, '');
});

test('issue 115, parte 1, critério 3: cada valor errado de cada campo sai com o texto do ticket', () => {
  const cases: [string, Record<string, unknown>, string[]][] = [
    ['version', { version: 2 }, ['version precisa ser 1']],
    ['project vazio', { project: '' }, ['project precisa ser um texto']],
    ['name com maiúscula', { name: 'Loja' }, [NOME]],
    ['name com hífen no começo', { name: '-a' }, [NOME]],
    ['name com hífen no fim', { name: 'a-' }, [NOME]],
    ['name com acento', { name: 'ação' }, [NOME]],
    ...['/a', '../a', './a', 'a//b', 'a/../b', 'a/', '', 7].map((spec): [string, Record<string, unknown>, string[]] => [`spec ${JSON.stringify(spec)}`, { spec }, [PRECISA_SPEC]]),
    ['issues vazia', { issues: [] }, ['issues precisa ser uma lista com ao menos uma issue']],
    ['issues que não é lista', { issues: 'x' }, ['issues precisa ser uma lista com ao menos uma issue']],
    ['issue sem #', withIssue({ issue: '46' }), ['issues: o item 1: issue precisa ser como "#46"']],
    ['issue #0', withIssue({ issue: '#0' }), ['issues: o item 1: issue precisa ser como "#46"']],
    ['item que não é objeto', { issues: [3] }, ['issues: o item 1: precisa ser um objeto']],
    ['criteria com zero', withIssue({ criteria: [0] }), [`#46: ${PRECISA_CRITERIA}`]],
    ['criteria com decimal', withIssue({ criteria: [1.5] }), [`#46: ${PRECISA_CRITERIA}`]],
    ['criteria com texto', withIssue({ criteria: ['1'] }), [`#46: ${PRECISA_CRITERIA}`]],
    ['criteria repetido', withIssue({ criteria: [1, 1] }), [`#46: ${PRECISA_CRITERIA}`]],
    ['criteria vazia', withIssue({ criteria: [] }), [`#46: ${PRECISA_CRITERIA}`]],
    ['after repetido', withIssue({ after: ['#45', '#45'] }), [`#46: ${PRECISA_AFTER}`]],
    ['after sem #', withIssue({ after: ['45'] }), [`#46: ${PRECISA_AFTER}`]],
    ['allows fora da lista', withIssue({ allows: ['tudo'] }), [`#46: ${PRECISA_ALLOWS}`]],
    ['allows repetido', withIssue({ allows: ['dados', 'dados'] }), [`#46: ${PRECISA_ALLOWS}`]],
    ['ticket número', withIssue({ ticket: 3 }), ['#46: ticket precisa ser um texto']],
    ['falta ticket', withIssue({ ticket: undefined }), ['#46: falta o campo ticket']],
    ['campo a mais', { teto: 5, issues: [] }, ['campo desconhecido: teto', 'issues precisa ser uma lista com ao menos uma issue']],
    ['falta name', { name: undefined }, ['falta o campo name']],
  ];
  for (const [label, patch, expected] of cases) {
    const value = { version: 1, name: 'paralelo-3', project: 'loja', spec: 'docs/spec.md', issues: [{ issue: '#46', criteria: [1], ticket: '46.md' }], ...patch };
    assert.deepEqual(checkFormat(value).sort(), [...expected].sort(), label);
  }
});

test('issue 115, parte 1, critério 3: after e allows vazios ou ausentes são aceitos', () => {
  assert.deepEqual(checkFormat(withIssue({ after: [], allows: [] })), []);
  assert.deepEqual(checkFormat(withIssue({})), []);
});

test('issue 115, parte 1, critério 3: um arquivo que não existe, um JSON quebrado e um `[]` saem com o texto da recusa', (t) => {
  const mundo = world(t);
  fs.rmSync(mundo.path('onda.json'));
  const missing = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(missing.code, 1);
  assert.deepEqual(lines(missing.err), ['não consegui ler a onda: onda.json não existe']);
  fs.writeFileSync(mundo.path('onda.json'), '{');
  const broken = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(broken.code, 1);
  assert.ok(lines(broken.err)[0]!.startsWith('a onda onda.json não é um JSON válido: '), broken.err);
  fs.writeFileSync(mundo.path('onda.json'), '[]');
  assert.deepEqual(lines(mundo.cli('wave', 'check', 'onda.json').err), ['a onda precisa ser um objeto JSON']);
});

test('issue 115, parte 1, critério 3: um caminho com quebra de linha sai numa linha só, em wave check e em check', (t) => {
  const mundo = world(t);
  assert.deepEqual(lines(mundo.cli('wave', 'check', 'on\nda.json').err), ['não consegui ler a onda: on da.json não existe']);
  assert.deepEqual(lines(mundo.cli('check', 'flo\nw.json').err), ['não consegui ler o fluxo: flo w.json não existe']);
});

test('issue 115, parte 1, critério 4: issue repetida sai sozinha, sem procurar voltas', () => {
  const repeated = [issue('#1', [1], { after: ['#2'] }), issue('#2', [1], { after: ['#1'] }), issue('#1', [1])];
  assert.deepEqual(listProblems(repeated), ['#1 aparece mais de uma vez em issues']);
});

test('issue 115, parte 1, critério 4: after com issue fora da lista sai com o nome dela', () => {
  assert.deepEqual(listProblems([issue('#47', [1], { after: ['#45'] })]), ['#47: #45 não está nesta onda']);
});

test('issue 115, parte 1, critério 4: voltas de uma, duas e três issues têm uma linha cada', () => {
  assert.deepEqual(listProblems([issue('#5', [1], { after: ['#5'] })]), ['#5 espera por ela mesma']);
  assert.deepEqual(listProblems([issue('#6', [1], { after: ['#7'] }), issue('#7', [1], { after: ['#6'] })]), ['#6 e #7 esperam uma pela outra']);
  assert.deepEqual(listProblems([
    issue('#1', [1], { after: ['#3'] }), issue('#2', [1], { after: ['#1'] }), issue('#3', [1], { after: ['#2'] }),
  ]), ['#1, #2 e #3 esperam umas pelas outras']);
});

test('issue 115, parte 1, critério 4: quem só espera por uma volta, ou está entre duas, não aparece', () => {
  const list = [
    issue('#1', [1], { after: ['#2'] }), issue('#2', [1], { after: ['#1'] }), issue('#3', [1], { after: ['#1'] }),
    issue('#4', [1], { after: ['#5'] }), issue('#5', [1], { after: ['#4'] }), issue('#6', [1], { after: ['#3', '#4'] }),
  ];
  assert.deepEqual(listProblems(list), ['#1 e #2 esperam uma pela outra', '#4 e #5 esperam uma pela outra']);
  // Quem também espera por si mesma não ganha outra linha.
  assert.deepEqual(listProblems([issue('#1', [1], { after: ['#1', '#2'] }), issue('#2', [1], { after: ['#1'] })]), ['#1 e #2 esperam uma pela outra']);
});

test('issue 115, parte 1, critério 5: a aprovação só vale com data, hífen e user com texto na primeira linha que a tem', () => {
  const body = ['## Criteria', '', '1. um', '2. dois', '3. três'];
  const onda = wave([issue('#46', [1])]);
  const errors = (approval: string[]): string[] => specProblems(onda, ['# Loja', '', ...approval, '', ...body].join('\n'));
  const refused = ['a spec docs/spec.md não está aprovada'];
  assert.deepEqual(errors(['**Approved**: pendente']), refused);
  assert.deepEqual(errors(['**Approved**: 2026-12-30']), refused);
  assert.deepEqual(errors(['**Approved**: 2026-12-30 - pelo dono do projeto: "pode"']), refused);
  assert.deepEqual(errors(['**Approved**: 2026-12-30 - user: ""']), refused);
  assert.deepEqual(errors(['**Approved**: pendente - 2026-12-30 - user: "pode"']), refused);
  assert.deepEqual(errors([]), refused, 'sem linha nenhuma');
  assert.deepEqual(errors(['**Approved**: pendente', APPROVED]), refused, 'vale só a primeira');
  assert.deepEqual(errors(['**Approved**: 2026-12-30 - user: "pode", em resposta a "Aprova?"']), []);
  assert.deepEqual(specProblems(onda, ['# Loja', '', ...body, '', APPROVED, ''].join('\n')), refused, 'depois de ## Criteria não conta');
});

test('issue 115, parte 1, critério 5: a linha de aprovação dentro de um bloco de código não conta, nem com outra certa depois', () => {
  const onda = wave([issue('#46', [1])]);
  const inCode = ['# Loja', '', '```', APPROVED, '```', '', '**Approved**: pendente', '', '## Criteria', '', '1. um'].join('\n');
  assert.deepEqual(specProblems(onda, inCode), ['a spec docs/spec.md não está aprovada']);
  const afterCode = ['# Loja', '', '```', '**Approved**: pendente', '```', '', APPROVED, '', '## Criteria', '', '1. um'].join('\n');
  assert.deepEqual(specProblems(onda, afterCode), []);
});

test('issue 115, parte 1, critério 5: um critério pedido que falta, repete, está recuado, em bloco de código ou em outra seção conta como ausente', () => {
  const head = ['# Loja', '', APPROVED, '', '## Criteria', '', '1. um'];
  const onda = (criteria: number[]): Wave => wave([issue('#46', criteria)]);
  assert.deepEqual(specProblems(onda([99]), [...head, '2. dois'].join('\n')), ['#46: a spec docs/spec.md não tem o critério 99']);
  assert.deepEqual(specProblems(onda([2]), [...head, '2. dois', '2. de novo'].join('\n')), ['#46: o critério 2 aparece mais de uma vez na spec docs/spec.md']);
  assert.deepEqual(specProblems(onda([2]), [...head, '   2. dois'].join('\n')), ['#46: a spec docs/spec.md não tem o critério 2']);
  assert.deepEqual(specProblems(onda([2]), [...head, '```', '2. dois', '```'].join('\n')), ['#46: a spec docs/spec.md não tem o critério 2']);
  assert.deepEqual(specProblems(onda([2]), [...head, '', '## Notas', '', '2. dois'].join('\n')), ['#46: a spec docs/spec.md não tem o critério 2']);
});

test('issue 115, parte 1, critério 5: duas seções ## Criteria contam juntas, e sem nenhum critério sai só uma linha', () => {
  const onda = wave([issue('#46', [1, 4])]);
  const two = ['# Loja', '', APPROVED, '', '## Criteria', '', '1. um', '', '## Criteria', '', '4. quatro'].join('\n');
  assert.deepEqual(specProblems(onda, two), []);
  const none = ['# Loja', '', APPROVED, '', '## Criteria', '', 'sem número'].join('\n');
  assert.deepEqual(specProblems(onda, none), ['a spec docs/spec.md não tem critérios numerados em ## Criteria']);
});

test('issue 115, parte 1, critério 5: uma spec que não está no commit sai com a mensagem dela, e mais nada', (t) => {
  const mundo = world(t, { onda: { ...EXAMPLE, spec: 'docs/outra.md' } });
  const result = mundo.cli('wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  const commitId = git(mundo, 'rev-parse', 'HEAD').slice(0, 12);
  assert.deepEqual(lines(result.err), [`a spec docs/outra.md não existe no commit ${commitId} de ${mundo.path('repo')}`]);
});

test('issue 115, parte 1, critério 5: a spec da própria onda está aprovada e tem os critérios 11 e 53', () => {
  const plan = fs.readFileSync(path.join(ROOT, '.specs', 'features', 'onda', 'plan.md'), 'utf8');
  const onda = { ...wave([issue('#115', [11, 53])]), spec: '.specs/features/onda/plan.md' };
  assert.deepEqual(specProblems(onda, plan), []);
  // Para o teste poder falhar: um critério que a spec não tem é recusado.
  const missing = { ...wave([issue('#115', [999])]), spec: '.specs/features/onda/plan.md' };
  assert.deepEqual(specProblems(missing, plan), ['#115: a spec .specs/features/onda/plan.md não tem o critério 999']);
});

test('issue 115, parte 1, critério 6: os erros da lista vêm antes dos da aprovação, e os da aprovação antes dos critérios', (t) => {
  const mundo = world(t, {
    spec: SPEC.replace(APPROVED, '**Approved**: pendente'),
    onda: wave([issue('#47', [1], { after: ['#45'] }), issue('#46', [9])]),
  });
  assert.deepEqual(lines(mundo.cli('wave', 'check', 'onda.json').err), [
    '#47: #45 não está nesta onda nem na main: nenhuma execução foi iniciada',
    'a spec docs/spec.md não está aprovada',
    '#46: a spec docs/spec.md não tem o critério 9',
  ]);
});

test('issue 115, parte 1, critério 6: um projeto que não existe sai depois dos erros da lista, e a spec não é lida', (t) => {
  // A spec pediria o critério 9, que não existe: se ela fosse lida, esse erro apareceria.
  const mundo = world(t, { onda: { ...wave([issue('#47', [1], { after: ['#45'] }), issue('#46', [9])]), project: 'outro' } });
  const err = lines(mundo.cli('wave', 'check', 'onda.json').err);
  assert.deepEqual(err, ['#47: #45 não está nesta onda', 'não há uma configuração com o nome outro', 'as que existem: loja']);
});

test('issue 115, parte 1, critério 6: uma base que não é commit sai depois dos erros da lista, e a spec não é lida', (t) => {
  const mundo = world(t, { project: { base: 'nada' }, onda: wave([issue('#47', [1], { after: ['#45'] }), issue('#46', [9])]) });
  const err = lines(mundo.cli('wave', 'check', 'onda.json').err);
  assert.equal(err[0], '#47: #45 não está nesta onda');
  assert.ok(err[1]!.startsWith('projeto: base: nada não é um commit de '), err.join('\n'));
  assert.equal(err.length, 2, 'sem a mensagem de spec');
});

test('issue 115, parte 1, critério 6: repetida, fora da onda e voltas saem nesta ordem, cada grupo na ordem do arquivo', () => {
  assert.deepEqual(listProblems([issue('#1', [1], { after: ['#9'] }), issue('#2', [1]), issue('#2', [1])]), ['#2 aparece mais de uma vez em issues', '#1: #9 não está nesta onda']);
  // `#1` espera por `#3`, que não está na volta; a volta sai na ordem do arquivo, e não na da espera.
  assert.deepEqual(listProblems([
    issue('#1', [1], { after: ['#3', '#4'] }), issue('#2', [1], { after: ['#1'] }), issue('#3', [1]), issue('#4', [1], { after: ['#2', '#8'] }),
  ]), ['#4: #8 não está nesta onda', '#1, #2 e #4 esperam umas pelas outras']);
});

test('issue 115, parte 1, critério 3: o comando mostra todos os erros do formato, e só eles', (t) => {
  const mundo = world(t, { spec: 'nada\n', onda: { ...EXAMPLE, version: 2, teto: 5, issues: [issue('#1', [0]), issue('#1', [9])] } });
  const result = mundo.cli('wave', 'check', 'onda.json');
  assert.deepEqual([result.code, result.out, lines(result.err)], [1, '', ['campo desconhecido: teto', 'version precisa ser 1', `#1: ${PRECISA_CRITERIA}`]]);
});

test('issue 115, parte 1, critério 3: .git e um caractere nulo em spec, e um inteiro grande demais, são recusados', () => {
  const base = withIssue({});
  for (const spec of ['.git/config', 'a\0b']) assert.deepEqual(checkFormat({ ...base, spec }), [PRECISA_SPEC]);
  assert.deepEqual(checkFormat(withIssue({ criteria: [2 ** 53] })), [`#46: ${PRECISA_CRITERIA}`]);
});

test('issue 115, parte 1, critério 5: as bordas da aprovação e da seção de critérios', () => {
  const onda = wave([issue('#46', [1])]);
  const refused = ['a spec docs/spec.md não está aprovada'];
  const body = ['', '## Criteria', '', '1. um'];
  const errors = (...rows: string[]): string[] => specProblems(onda, rows.join('\n'));
  assert.deepEqual(errors('**Approved**: 2026-12-30 - user: "  "', ...body), refused, 'aspas só com espaço');
  assert.deepEqual(errors('**Approved**: 2026-12-30-user: "pode"', ...body), refused, 'hífen sem espaços');
  assert.deepEqual(errors('# Loja', '### Nota', APPROVED, ...body), [], 'um título de nível 3 não fecha o cabeçalho');
  assert.deepEqual(specProblems(onda, `\uFEFF${[APPROVED, ...body].join('\n')}`), [], 'com BOM');
  assert.deepEqual(specProblems(onda, [APPROVED, ...body].join('\r\n')), [], 'com CRLF');
  assert.deepEqual(errors('**Approved**: pendente'), [...refused, 'a spec docs/spec.md não tem critérios numerados em ## Criteria']);
  assert.deepEqual(errors(APPROVED, '', '## Criteria', '', '2. dois', '1. '), ['#46: a spec docs/spec.md não tem o critério 1'], 'número sem texto');
  assert.deepEqual(errors(APPROVED, '', '## Criteria', '', '2. dois', '', '# Outra', '', '1. um'), ['#46: a spec docs/spec.md não tem o critério 1'], 'um título de nível 1 fecha a seção');
});

test('issue 115, parte 1, decisões: o que vem do arquivo sai numa linha só', (t) => {
  const mundo = world(t, { onda: { ...EXAMPLE, spec: 'a\nb.md' } });
  assert.match(mundo.cli('wave', 'check', 'onda.json').err, /^a spec a b\.md não existe no commit .*\n$/);
  assert.deepEqual(specProblems({ ...EXAMPLE, spec: 'a\nb.md' }, ''), ['a spec a b.md não está aprovada', 'a spec a b.md não tem critérios numerados em ## Criteria']);
  assert.equal(waveLines({ ...EXAMPLE, spec: 'a\nb.md' })[0], 'onda paralelo-3: 2 issues, da spec a b.md');
  write(mundo.path('on\nda.json'), '{');
  assert.match(mundo.cli('wave', 'check', 'on\nda.json').err, /^a onda on da\.json não é um JSON válido: /);
  write(mundo.path('.config/ovenbird/loja/project.json'), { version: 1, name: 'loja', repository: mundo.path('repo'), flow: 'flow.json', base: 'na\nda' });
  assert.match(mundo.cli('wave', 'check', 'onda.json').err, /^projeto: base: na da não é um commit de /);
});

test('issue 115, parte 1, critério 2: as recusas do projeto continuam, e check ainda aceita um arquivo sem barra nem .json', (t) => {
  const mundo = world(t, { project: { repository: '/nao-existe' } });
  assert.deepEqual(lines(mundo.cli('wave', 'check', 'onda.json').err), ['projeto: repository não é uma pasta que existe: /nao-existe']);
  write(mundo.path('projeto'), '{}');
  assert.ok(mundo.cli('check', 'projeto', 'x.md').err.startsWith('projeto: falta o campo version'));
});

test('issue 115, parte 1, critério 7: argumentos errados saem com 2 e a mensagem de hoje', (t) => {
  const mundo = world(t);
  // Um erro de uso mostra a mensagem e depois o uso: aqui, só a primeira linha importa.
  assert.equal(lines(mundo.cli('wave').err)[0], 'falta o comando da onda: check ou status');
  assert.equal(lines(mundo.cli('wave', 'foo').err)[0], 'comando da onda desconhecido: foo');
  assert.deepEqual(lines(mundo.cli('wave', 'check').err)[0], 'esperava 1 argumento(s) e recebi 0');
  assert.deepEqual(lines(mundo.cli('wave', 'check', 'a', 'b').err)[0], 'esperava 1 argumento(s) e recebi 2');
  for (const args of [['wave'], ['wave', 'foo'], ['wave', 'check'], ['wave', 'check', 'a', 'b']]) assert.equal(mundo.cli(...args).code, 2, args.join(' '));
});

test('issue 115, parte 1, critério 7: --seen não vale em wave check', (t) => {
  const mundo = world(t);
  const result = mundo.cli('wave', 'check', 'onda.json', '--seen', '1');
  assert.equal(result.code, 2);
  assert.ok(lines(result.err)[0]!.startsWith('--seen só vale em answer, review e resume'), result.err);
});

test('issue 115, parte 1, critério 3: o exemplo do arquivo da onda em docs/comandos.md passa na conferência do formato', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'comandos.md'), 'utf8');
  const block = /```json\n([\s\S]*?)```/.exec(doc.slice(doc.indexOf('## O arquivo da onda')));
  assert.ok(block, 'a seção tem o exemplo num bloco json');
  assert.deepEqual(checkFormat(JSON.parse(block[1]!)), []);
  // Para o teste poder falhar: o mesmo exemplo com um campo errado é recusado.
  assert.deepEqual(checkFormat(JSON.parse(block[1]!.replace('"version":1', '"version":2'))), ['version precisa ser 1']);
});
