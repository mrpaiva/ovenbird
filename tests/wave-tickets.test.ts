import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { afterProblems, type WaveIssue } from '../src/wave/wave.ts';
import { caseText, commit } from './tickets.ts';
import { CLI, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');

const APPROVED = '**Approved**: 2026-12-30 - user: "pode"';
const SPEC = ['# Loja', '', APPROVED, '', '## Criteria', '', '1. um', '2. dois', ''].join('\n');
const SPEC_SEM_APROVACAO = SPEC.replace(APPROVED, 'Aprovada por alguém');

/** Um caso que passa na conferência do fluxo da onda, com o que ele usa. */
const caso = (uses = 'none') => caseText('um', { criterion: '1', level: 'command', action: 'rodar x', expected: '`1`', uses });

type Parts = { kind?: string; cases?: string; after?: string; uses?: string; scope?: string[] };

/** O texto de um ticket: as seções que o fluxo da onda pede. `cases: ''` tira a seção `## Cases`; `after` entra em `## Scope`. */
function textOf({ kind = 'feature', cases, after, uses = 'none', scope = ['- files: a.txt', '- risk: none'] }: Parts = {}): string {
  const body = cases ?? caso(uses);
  return [
    '# T', '', `**Kind**: ${kind}`, '', '## Problem', '', 'x', '', '## Criteria', '', '1. The system SHALL x', '',
    ...(body === '' ? [] : ['## Cases', '', body.replace(/\n$/, ''), '']),
    '## Delivery', '', '- title: x', '- changes: x', '- check: x', '',
    '## Scope', '', ...scope, ...(after === undefined ? [] : [`- after: ${after}`]), '',
  ].join('\n');
}

const issue = (id: string, criteria: number[], extra: Partial<WaveIssue> = {}): WaveIssue => ({ issue: id, criteria, ticket: `${id.slice(1)}.md`, ...extra });

/** A onda do exemplo: `#46` e `#47`, que espera pela `#46`. */
const ONDA = { version: 1, name: 'n', project: 'cfg/project.json', spec: 'docs/spec.md', issues: [issue('#46', [1]), issue('#47', [2], { after: ['#46'] })] };
const ondaCom = (issues: WaveIssue[], extra: Record<string, unknown> = {}) => ({ ...ONDA, issues, ...extra });

/** As linhas de um texto, sem a última vazia. */
const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** A saída de tudo certo do exemplo, sem a última linha vazia. */
const CERTO = [
  'onda n: 2 issues, da spec docs/spec.md',
  '1. #46: critério 1',
  '2. #47, depois de #46: critério 2',
  'válido; a máquina e o login só são conferidos ao começar',
];

function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
}

/** Um mundo com o repositório (a spec e `a.txt` no commit, na branch `main`), o projeto `loja` com o fluxo da onda, a onda e os tickets na pasta pessoal. */
function mundoOnda(t: TestContext, { onda = ONDA, tickets = { '46.md': textOf(), '47.md': textOf({ after: '#46' }) }, spec = SPEC }: { onda?: unknown; tickets?: Record<string, string | Buffer>; spec?: string } = {}): World {
  const mundo = new World(t);
  commit(mundo, { 'docs/spec.md': spec, 'a.txt': 'a\n' });
  execFileSync('git', ['branch', '-M', 'main'], { cwd: mundo.path('repo'), env: mundo.env });
  writeProject(mundo, {});
  fs.mkdirSync(mundo.path('cfg/onda'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'examples', 'entrega', 'flow', 'flow.json'), mundo.path('cfg/onda/flow.json'));
  write(mundo.path('onda.json'), onda);
  for (const [name, text] of Object.entries(tickets)) write(mundo.path(name), text);
  return mundo;
}

/** O projeto da pasta `cfg`, com o que o teste muda. */
function writeProject(mundo: World, extra: Record<string, unknown>): void {
  write(mundo.path('cfg/project.json'), { version: 1, name: 'loja', repository: mundo.path('repo'), flow: 'flow.json', wave: { flow: 'onda/flow.json' }, ...extra });
}

/** O `wave check` a partir de uma pasta, com as linhas de saída e de erro. */
function check(mundo: World, cwd: string, file = 'onda.json'): { code: number | null; out: string[]; err: string[] } {
  const result = spawnSync(process.execPath, [CLI, 'wave', 'check', file], { cwd, env: mundo.env, encoding: 'utf8' });
  return { code: result.status, out: lines(result.stdout), err: lines(result.stderr) };
}

/** Os caminhos de uma pasta, para ver se algo foi criado ou apagado. */
const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true }).map(String).sort();

const git = (mundo: World, ...args: string[]): string => execFileSync('git', args, { cwd: mundo.path('repo'), env: mundo.env, encoding: 'utf8' }).trim();

test('issue 115, parte 3, critério 1: um ticket que não existe sai com a issue antes, e o caminho parte da pasta da onda', (t) => {
  const mundo = mundoOnda(t);
  fs.rmSync(mundo.path('46.md'));
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: não consegui ler o ticket: 46.md não existe']);
});

test('issue 115, parte 3, critério 1: em ../ondas/onda.json, o caminho do ticket sai como ../ondas/46.md', (t) => {
  const mundo = mundoOnda(t, { onda: { ...ONDA, project: '../cfg/project.json' } });
  fs.mkdirSync(mundo.path('ondas'));
  for (const name of ['onda.json', '47.md']) fs.renameSync(mundo.path(name), mundo.path(`ondas/${name}`));
  const result = check(mundo, mundo.path('repo'), '../ondas/onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: não consegui ler o ticket: ../ondas/46.md não existe']);
});

test('issue 115, parte 3, critério 1: um ticket vazio sai com o caminho como está na onda', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': '', '47.md': textOf({ after: '#46' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: o ticket está vazio: 46.md']);
});

test('issue 115, parte 3, critério 1: um ticket só com espaços é vazio, e o caminho sai a partir da pasta da onda', (t) => {
  const mundo = mundoOnda(t, { onda: { ...ONDA, project: '../cfg/project.json' } });
  fs.mkdirSync(mundo.path('ondas'));
  for (const name of ['onda.json', '47.md']) fs.renameSync(mundo.path(name), mundo.path(`ondas/${name}`));
  write(mundo.path('ondas/46.md'), ' \n\t\n');
  const result = check(mundo, mundo.home, 'ondas/onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: o ticket está vazio: ondas/46.md']);
});

test('issue 115, parte 3, critério 1: um ticket com vários erros leva a issue em cada linha', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': '# x\n', '47.md': textOf({ after: '#46' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.ok(result.err.length > 1, result.err.join('\n'));
  for (const line of result.err) assert.ok(line.startsWith('#46: ticket: '), line);
});

test('issue 115, parte 3, critério 1: o ticket é da pessoa: num fluxo sem caminho curto, uma seção a mais não é recusada', (t) => {
  const livre = textOf().replace(/## Scope[\s\S]*$/, '## Notas\n\nx\n');
  const mundo = mundoOnda(t, { tickets: { '46.md': livre, '47.md': textOf() } });
  const file = mundo.path('cfg/onda/flow.json');
  const flow = JSON.parse(fs.readFileSync(file, 'utf8')) as { steps: Record<string, { next: Record<string, string> }> };
  for (const step of Object.values(flow.steps)) delete step.next.approved_short;
  write(file, flow);
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.err, []);
});

test('issue 115, parte 3, critério 1: um fifo no lugar do ticket é recusado, sem ficar esperando', (t) => {
  const mundo = mundoOnda(t);
  fs.rmSync(mundo.path('46.md'));
  execFileSync('mkfifo', [mundo.path('46.md')]);
  const result = spawnSync(process.execPath, [CLI, 'wave', 'check', 'onda.json'], { cwd: mundo.home, env: mundo.env, encoding: 'utf8', timeout: 20_000 });
  assert.equal(result.status, 1, 'o comando ficou parado no fifo');
  assert.deepEqual(lines(result.stderr), ['#46: o ticket precisa ser um arquivo comum: 46.md']);
});

test('issue 115, parte 3, critério 1: uma pasta no lugar do ticket não é lida como ticket', (t) => {
  const mundo = mundoOnda(t);
  fs.rmSync(mundo.path('46.md'));
  fs.mkdirSync(mundo.path('46.md'));
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: o ticket precisa ser um arquivo comum: 46.md']);
});

test('issue 115, parte 3, critério 1: um ticket que não está em UTF-8 sai com a recusa dele', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': Buffer.from([0xff, 0xfe, 0x41]), '47.md': textOf({ after: '#46' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: o ticket não está em UTF-8: 46.md']);
});

test('issue 115, parte 3, critério 1: um nome de ticket com quebra de linha sai numa linha só', (t) => {
  const mundo = mundoOnda(t, { onda: ondaCom([issue('#46', [1], { ticket: 'sem\nnome.md' }), issue('#47', [2], { after: ['#46'] })]) });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.equal(result.err.length, 1, result.err.join('\n'));
  assert.ok(result.err[0]!.startsWith('#46: não consegui ler o ticket: '), result.err[0]);
});

test('issue 115, parte 3, critério 1: um caminho absoluto que existe vale como está', (t) => {
  const mundo = mundoOnda(t);
  write(mundo.path('onda.json'), ondaCom([issue('#46', [1], { ticket: mundo.path('46.md') }), issue('#47', [2], { after: ['#46'] })]));
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.out, CERTO);
});

test('issue 115, parte 3, critério 1: um caminho absoluto que não existe sai como está na onda', (t) => {
  const mundo = mundoOnda(t);
  const sumido = mundo.path('nada.md');
  write(mundo.path('onda.json'), ondaCom([issue('#46', [1], { ticket: sumido }), issue('#47', [2], { after: ['#46'] })]));
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [`#46: não consegui ler o ticket: ${sumido} não existe`]);
});

test('issue 115, parte 3, critério 1: o mesmo arquivo em três itens só tem os erros do texto uma vez, com o caminho do segundo', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf({ cases: '' }), '47.md': textOf({ after: '#46' }) } });
  write(mundo.path('onda.json'), ondaCom([
    issue('#46', [1]),
    issue('#47', [2], { ticket: './46.md', after: ['#46'] }),
    issue('#48', [2], { ticket: mundo.path('46.md') }),
  ]));
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [
    '#46: ticket: falta a seção ## Cases',
    '#47: o ticket ./46.md já é o da #46',
    `#48: o ticket ${mundo.path('46.md')} já é o da #46`,
  ]);
});

test('issue 115, parte 3, critério 1: um link para o ticket não é o mesmo arquivo: cada um é conferido', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf({ cases: '' }), '47.md': textOf({ after: '#46' }) } });
  fs.rmSync(mundo.path('47.md'));
  fs.symlinkSync('46.md', mundo.path('link.md'));
  write(mundo.path('onda.json'), ondaCom([issue('#46', [1]), issue('#47', [2], { ticket: 'link.md', after: ['#46'] })]));
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#46: ticket: falta a seção ## Cases', '#47: ticket: falta a seção ## Cases']);
});

test('issue 115, parte 3, critério 1: com a branch ovenbird, os dois tickets são recusados, cada um com a issue antes', (t) => {
  const mundo = mundoOnda(t);
  git(mundo, 'branch', 'ovenbird');
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.equal(result.err.length, 2, result.err.join('\n'));
  assert.ok(result.err[0]!.startsWith('#46: ') && result.err[0]!.includes('ovenbird'), result.err[0]);
  assert.ok(result.err[1]!.startsWith('#47: ') && result.err[1]!.includes('ovenbird'), result.err[1]);
});

test('issue 115, parte 3, critério 1: com o costume fix/ no repositório, a branch ovenbird não atrapalha tickets de defeito', (t) => {
  // Um defeito precisa de um caso que falhe no código antigo.
  const falha = caseText('um', { criterion: '1', level: 'command', action: 'rodar x', expected: '`1`', uses: 'none', old_code: 'fails' });
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf({ kind: 'defect', cases: falha }), '47.md': textOf({ kind: 'defect', cases: falha, after: '#46' }) } });
  for (const name of ['fix/a', 'fix/b', 'fix/c', 'ovenbird']) git(mundo, 'branch', name);
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.out, CERTO);
});

test('issue 115, parte 3, critério 2: afterProblems aceita a espera direta, a indireta e a dependência que a onda garante', () => {
  const issues = [issue('#46', [1]), issue('#47', [2], { after: ['#46'] }), issue('#48', [2], { after: ['#47'] })];
  assert.deepEqual(afterProblems(issues, '#47', { line: 3, items: ['#46'] }), []);
  assert.deepEqual(afterProblems(issues, '#48', { line: 3, items: ['#46'] }), []);
  assert.deepEqual(afterProblems(issues, '#48', { line: 3, items: ['#47'] }), []);
});

test('issue 115, parte 3, critério 2: afterProblems recusa a própria issue, um nome de execução, um dono com issue e um item que não é issue, um por item', () => {
  const issues = [issue('#46', [1]), issue('#47', [2], { after: ['#46'] })];
  assert.deepEqual(afterProblems(issues, '#46', { line: 3, items: ['#46'] }), ['o ticket depende de #46, que não está em after na onda']);
  assert.deepEqual(afterProblems(issues, '#47', { line: 3, items: ['novoNome', 'loja/repo#46', 'abcdef'] }), [
    'o ticket depende de novoNome, que não está em after na onda',
    'o ticket depende de loja/repo#46, que não está em after na onda',
    'o ticket depende de abcdef, que não está em after na onda',
  ]);
});

test('issue 115, parte 3, critério 2: afterProblems sem after, e com after vazio, não diz nada', () => {
  const issues = [issue('#46', [1]), issue('#47', [2], { after: ['#46'] })];
  assert.deepEqual(afterProblems(issues, '#47', undefined), []);
  assert.deepEqual(afterProblems(issues, '#47', { line: 3, items: [] }), []);
});

test('issue 115, parte 3, critério 2: um item vazio em after sai com a linha do check, e os outros itens continuam', () => {
  const issues = [issue('#46', [1]), issue('#47', [2], { after: ['#46'] })];
  assert.deepEqual(afterProblems(issues, '#47', { line: 12, items: ['', '#46'] }), [
    'ticket: linha 12: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem ""',
  ]);
});

test('issue 115, parte 3, critério 2: com issue repetida na lista, a comparação do after não sai, e o erro do formato sai', (t) => {
  const mundo = mundoOnda(t, {
    onda: ondaCom([issue('#46', [1]), issue('#47', [2]), issue('#47', [2], { ticket: '48.md' })]),
    tickets: { '46.md': textOf(), '47.md': textOf({ cases: '', after: '#46' }), '48.md': textOf() },
  });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#47 aparece mais de uma vez em issues', '#47: ticket: falta a seção ## Cases']);
});

test('issue 115, parte 3, critério 2: com issue repetida, nem o after das outras é comparado, mas um item vazio ainda sai', () => {
  const issues = [issue('#46', [1]), issue('#46', [1]), issue('#47', [2])];
  assert.deepEqual(afterProblems(issues, '#47', { line: 12, items: ['#99'] }), []);
  assert.deepEqual(afterProblems(issues, '#47', { line: 12, items: ['#99', ''] }), [
    'ticket: linha 12: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem ""',
  ]);
});

test('issue 115, parte 3, critério 2: depois de outro erro do mesmo ticket, o after sai por último', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf(), '47.md': textOf({ cases: '', after: '#46' }) }, onda: ondaCom([issue('#46', [1]), issue('#47', [2])]) });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#47: ticket: falta a seção ## Cases', '#47: o ticket depende de #46, que não está em after na onda']);
});

test('issue 115, parte 3, critério 2: a dependência indireta, pela onda, é aceita pelo comando', (t) => {
  const mundo = mundoOnda(t, {
    onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: ['#46'] }), issue('#48', [2], { after: ['#47'] })]),
    tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }), '48.md': textOf({ after: '#46' }) },
  });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
});

test('issue 115, parte 3, critério 3: um nome que ainda não existe sai como aviso, com saída 0, e a espera diz quando ele é conferido', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46', uses: 'novoNome' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.err, ['#47: novoNome ainda não existe na main; será conferido quando #46 ficar pronta']);
  assert.deepEqual(result.out, CERTO);
});

test('issue 115, parte 3, critério 3: a espera que vale é a da onda, mesmo que o ticket não a diga', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf(), '47.md': textOf({ uses: 'novoNome' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.err, ['#47: novoNome ainda não existe na main; será conferido quando #46 ficar pronta']);
});

test('issue 115, parte 3, critério 3: dois nomes que faltam saem um por linha', (t) => {
  const mundo = mundoOnda(t, {
    tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46', cases: `${caso('novoNome')}\n${caseText('dois', { criterion: '1', level: 'command', action: 'rodar y', expected: '`2`', uses: 'outroNome' })}` }) },
  });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.err.length, 2, result.err.join('\n'));
  assert.ok(result.err.includes('#47: novoNome ainda não existe na main; será conferido quando #46 ficar pronta'), result.err.join('\n'));
  assert.ok(result.err.includes('#47: outroNome ainda não existe na main; será conferido quando #46 ficar pronta'), result.err.join('\n'));
});

test('issue 115, parte 3, critério 3: uma issue que espera duas diz "ficarem prontas"', (t) => {
  const mundo = mundoOnda(t, {
    onda: ondaCom([issue('#46', [1]), issue('#47', [1], { after: ['#46'] }), issue('#48', [2], { after: ['#46', '#47'] })]),
    tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46' }), '48.md': textOf({ after: '#46, #47', uses: 'novoNome' }) },
  });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.err, ['#48: novoNome ainda não existe na main; será conferido quando #46 e #47 ficarem prontas']);
});

test('issue 115, parte 3, critério 3: com after vazio na onda, o nome que falta é o erro de hoje', (t) => {
  const mundo = mundoOnda(t, { onda: ondaCom([issue('#46', [1]), issue('#47', [2], { after: [] })]), tickets: { '46.md': textOf(), '47.md': textOf({ uses: 'novoNome' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['#47: ticket: caso um: novoNome não existe no commit ' + git(mundo, 'rev-parse', 'HEAD').slice(0, 12) + ` de ${mundo.path('repo')}; defina o nome em ## Names, ou use algo público no caso`]);
});

test('issue 115, parte 3, critério 3: com HEAD solto como base, o aviso diz branch de partida', (t) => {
  const mundo = mundoOnda(t, { tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46', uses: 'novoNome' }) } });
  writeProject(mundo, { base: git(mundo, 'rev-parse', 'HEAD') });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.err, ['#47: novoNome ainda não existe na branch de partida; será conferido quando #46 ficar pronta']);
});

test('issue 115, parte 3, critério 3: com erro na spec, nenhum aviso sai', (t) => {
  const mundo = mundoOnda(t, { spec: SPEC_SEM_APROVACAO, tickets: { '46.md': textOf(), '47.md': textOf({ after: '#46', uses: 'novoNome' }) } });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['a spec docs/spec.md não está aprovada']);
});

test('issue 115, parte 3, critério 4: com tudo certo, a última linha diz o que falta conferir, e nada é gravado', (t) => {
  const mundo = mundoOnda(t);
  const antes = listing(mundo.home);
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.out, CERTO);
  assert.deepEqual(result.err, []);
  assert.deepEqual(listing(mundo.home), antes, 'nada foi criado nem apagado');
});

test('issue 115, parte 3, critério 5: lista, projeto, fluxo, spec e tickets saem nessa ordem, com os tickets na ordem do arquivo', (t) => {
  const mundo = mundoOnda(t, {
    onda: ondaCom([issue('#47', [9], { after: ['#45'] }), issue('#46', [1], { after: ['#45'] })]),
    tickets: {},
  });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [
    '#47: #45 não está nesta onda nem na main: nenhuma execução foi iniciada',
    '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada',
    '#47: a spec docs/spec.md não tem o critério 9',
    '#47: não consegui ler o ticket: 47.md não existe',
    '#46: não consegui ler o ticket: 46.md não existe',
  ]);
});

test('issue 115, parte 3, critério 5: sem o fluxo da onda no projeto, os tickets não são lidos', (t) => {
  const mundo = mundoOnda(t, { onda: ondaCom([issue('#47', [9], { after: ['#45'] }), issue('#46', [1], { after: ['#45'] })]), tickets: {} });
  writeProject(mundo, { wave: undefined });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.deepEqual(result.err.map((line) => line.split(mundo.home).join('D')), [
    '#47: #45 não está nesta onda nem na main: nenhuma execução foi iniciada',
    '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada',
    'falta o fluxo da onda em D/cfg/project.json',
    '#47: a spec docs/spec.md não tem o critério 9',
  ]);
});

test('issue 115, parte 3, critério 5: com o fluxo da onda inválido e os tickets apagados, só saem as linhas do fluxo', (t) => {
  const mundo = mundoOnda(t, { tickets: {} });
  write(mundo.path('cfg/onda/flow.json'), { version: 1, flow: 'onda', start: 'approve', steps: {} });
  const result = check(mundo, mundo.home);
  assert.equal(result.code, 1);
  assert.ok(result.err.length > 0, 'o fluxo inválido precisa dar erro');
  for (const line of result.err) assert.ok(line.startsWith('fluxo da onda: '), line);
});
