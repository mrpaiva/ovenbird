import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { checkProject, type Flow } from '../src/run/index.ts';
import { flowProblems } from '../src/wave/wave.ts';
import { commit } from './tickets.ts';
import { CLI, World } from './world.ts';

const SPEC = ['# Loja', '', '**Approved**: 2026-12-30 - user: "pode"', '', '## Criteria', '', '1. um', '2. dois', ''].join('\n');

/** O ticket mínimo que o fluxo da onda aceita: um caso, um escopo e uma entrega. */
const TICKET = [
  '# T', '', '**Kind**: feature', '', '## Problem', '', 'x', '', '## Criteria', '', '1. The system SHALL x', '',
  '## Cases', '', '### um', '', '- criterion: 1', '- level: command', '- action: rodar x', '- expected: `1`', '- uses: none', '',
  '## Delivery', '', '- title: x', '- changes: x', '- check: x', '', '## Scope', '', '- files: a.txt', '- risk: none', '',
].join('\n');

const aprova = (approved: string) => ({
  kind: 'person', approves: 'ticket', question: 'Aprova?', next: { approved, change_ticket: 'approve', cancel: 'cancelled' },
});
const build = { kind: 'script', command: ['true'], next: { done: 'delivered' } };

/** O fluxo do projeto: aprova e constrói. Não tem nada da onda. */
const FLUXO_DO_PROJETO = { version: 1, flow: 'f', start: 'approve', steps: { approve: aprova('build'), build } };

/** O fluxo da onda: aprova, prova no código antigo e no novo, e entrega numa branch. */
const FLUXO_DA_ONDA = {
  version: 1,
  flow: 'onda',
  start: 'approve',
  steps: {
    approve: aprova('prova'),
    prova: { kind: 'agent', role: 'tester', next: { proof_ready: 'antigo' } },
    antigo: {
      kind: 'script',
      prove: 'old',
      next: {
        ready: 'codigo', ready_changed: 'codigo', not_reproduced: 'cancelled', broken: 'cancelled', inconclusive: 'cancelled', environment: 'cancelled',
      },
    },
    codigo: { kind: 'agent', role: 'implementer', next: { done: 'novo' } },
    novo: { kind: 'script', prove: 'new', next: { passed: 'deliver', failed: 'cancelled', inconclusive: 'cancelled', environment: 'cancelled' } },
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
  },
};

/** A onda do ticket: duas issues, a segunda depois da primeira. */
const ONDA = {
  version: 1,
  name: 'n',
  project: 'cfg/project.json',
  spec: 'docs/spec.md',
  issues: [
    { issue: '#46', criteria: [1], ticket: '46.md' },
    { issue: '#47', criteria: [2], after: ['#46'], ticket: '47.md' },
  ],
};

const SAIDA_CERTA = ['onda n: 2 issues, da spec docs/spec.md', '1. #46: critério 1', '2. #47, depois de #46: critério 2',
  'válido; a máquina e o login só são conferidos ao começar'];

/** As linhas de um texto, sem a última vazia. */
const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** Troca a pasta temporária por `D`, para a saída ser a mesma em todo mundo. */
const comD = (mundo: World, list: string[]): string[] => list.map((line) => line.replaceAll(mundo.home, 'D'));

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

/** Um comando do Ovenbird a partir de uma pasta dada, com as linhas da saída e do erro. */
function runCli(mundo: World, cwd: string, ...args: string[]): { code: number | null; out: string[]; err: string[] } {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, env: mundo.env, encoding: 'utf8' });
  return { code: result.status, out: lines(result.stdout), err: lines(result.stderr) };
}

/** Os caminhos de uma pasta, para ver se algo foi criado ou apagado. */
const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true }).map(String).sort();

type Options = { project?: Record<string, unknown>; waveFlow?: unknown; onda?: object; spec?: string };

/**
 * O mundo da onda: o repositório com a spec no commit, `cfg/project.json` com o fluxo do projeto em `cfg/flow.json`,
 * o fluxo da onda em `cfg/onda/flow.json` (não é criado quando `waveFlow` é `null`), e `onda.json` com os dois tickets.
 */
function mundoOnda(t: TestContext, { project = {}, waveFlow = FLUXO_DA_ONDA, onda = ONDA, spec = SPEC }: Options = {}): World {
  const mundo = new World(t);
  commit(mundo, { 'docs/spec.md': spec, 'a.txt': 'a\n' });
  // O nome da branch inicial depende da máquina: a onda sempre parte da `main`.
  execFileSync('git', ['branch', '-M', 'main'], { cwd: mundo.path('repo'), env: mundo.env });
  writeJson(mundo.path('cfg/project.json'), {
    version: 1, name: 'loja', repository: mundo.path('repo'), flow: 'flow.json', wave: { flow: 'onda/flow.json' }, ...project,
  });
  writeJson(mundo.path('cfg/flow.json'), FLUXO_DO_PROJETO);
  if (waveFlow !== null) writeJson(mundo.path('cfg/onda/flow.json'), waveFlow);
  writeJson(mundo.path('onda.json'), onda);
  fs.writeFileSync(mundo.path('46.md'), TICKET);
  fs.writeFileSync(mundo.path('47.md'), TICKET);
  return mundo;
}

/** Um fluxo com os passos dados, para `flowProblems`, que só olha se há um passo que aprova e um que entrega. */
const flowWith = (steps: Record<string, object>): Flow => ({ version: 1, flow: 'x', start: Object.keys(steps)[0]!, steps }) as unknown as Flow;
const PASSO_APROVA = { kind: 'person', approves: 'ticket', question: '?', next: { approved: 'entrega', cancel: 'cancelled' } };
const PASSO_ENTREGA = { kind: 'script', deliver: 'branch', next: { done: 'delivered' } };
const PASSO_SCRIPT = { kind: 'script', command: ['true'], next: { done: 'delivered' } };

test('issue 115, parte 2, critério 1: o campo wave do projeto é um objeto com flow, e cada erro diz o que falta', () => {
  const base = { version: 1, name: 'loja', repository: '/x', flow: 'flow.json' };
  assert.deepEqual(checkProject({ ...base, wave: { flow: 'onda/flow.json' } }), []);
  const cases: [unknown, string][] = [
    [1, 'wave precisa ser um objeto'],
    [null, 'wave precisa ser um objeto'],
    [[], 'wave precisa ser um objeto'],
    [{}, 'wave: falta o campo flow'],
    [{ flow: 1 }, 'wave: flow precisa ser um texto'],
    [{ flow: ' ' }, 'wave: flow precisa ser um texto'],
    [{ flow: 'x', cor: 1 }, 'wave: campo desconhecido: cor'],
  ];
  for (const [wave, line] of cases) assert.deepEqual(checkProject({ ...base, wave }), [line]);
});

test('issue 115, parte 2, critério 1: com wave certo, check faz o mesmo, sem ler o fluxo da onda, nem quando ele falta ou está quebrado', (t) => {
  const sem = mundoOnda(t, { project: { wave: undefined } });
  const semSaida = runCli(sem, sem.home, 'check', 'cfg/project.json', '46.md');
  assert.equal(semSaida.code, 0, semSaida.err.join('\n'));
  for (const [nome, project, flow] of [
    ['com wave certo', {}, FLUXO_DA_ONDA],
    ['sem o arquivo do fluxo da onda', {}, null],
    ['com o fluxo da onda quebrado', {}, '{'],
  ] as const) {
    const mundo = mundoOnda(t, { project, waveFlow: flow });
    const saida = runCli(mundo, mundo.home, 'check', 'cfg/project.json', '46.md');
    assert.equal(saida.code, semSaida.code, nome);
    assert.deepEqual(comD(mundo, saida.out), comD(sem, semSaida.out), nome);
    assert.deepEqual(comD(mundo, saida.err), comD(sem, semSaida.err), nome);
  }
});

test('issue 115, parte 2, critério 1: um wave errado sai com 1 em check e em wave check, com a linha do projeto', (t) => {
  const mundo = mundoOnda(t, { project: { wave: {} } });
  const check = runCli(mundo, mundo.home, 'check', 'cfg/project.json', '46.md');
  assert.equal(check.code, 1);
  assert.ok(check.err.includes('projeto: wave: falta o campo flow'), check.err.join('\n'));
  const waveCheck = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(waveCheck.code, 1);
  assert.deepEqual(waveCheck.err, ['projeto: wave: falta o campo flow']);
});

test('issue 115, parte 2, critério 1: run com o fluxo da onda quebrado segue, e guarda o caminho inteiro do fluxo', (t) => {
  const mundo = mundoOnda(t, { waveFlow: '{' });
  const started = runCli(mundo, mundo.home, 'run', 'cfg/project.json', '46.md');
  assert.equal(started.code, 0, started.err.join('\n'));
  const id = started.out[0]!;
  const saved = JSON.parse(fs.readFileSync(mundo.runPath(id, 'project.json'), 'utf8'));
  assert.equal(saved.wave.flow, mundo.path('cfg', 'onda', 'flow.json'));
});

test('issue 115, parte 2, critério 2: sem wave, a falta sai com o caminho do projeto achado, também quando achado pelo nome', (t) => {
  const mundo = mundoOnda(t, { project: { wave: undefined }, waveFlow: null });
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [`falta o fluxo da onda em ${mundo.path('cfg', 'project.json')}`]);

  const nomeado = mundoOnda(t, { project: { wave: undefined }, waveFlow: null, onda: { ...ONDA, project: 'loja' } });
  fs.mkdirSync(nomeado.path('.config/ovenbird/loja'), { recursive: true });
  fs.renameSync(nomeado.path('cfg/project.json'), nomeado.path('.config/ovenbird/loja/project.json'));
  const byName = runCli(nomeado, nomeado.home, 'wave', 'check', 'onda.json');
  assert.equal(byName.code, 1);
  assert.deepEqual(byName.err, [`falta o fluxo da onda em ${nomeado.path('.config/ovenbird/loja/project.json')}`]);
});

test('issue 115, parte 2, critério 2: um projeto em pasta com quebra de linha no nome sai numa linha só', (t) => {
  const mundo = mundoOnda(t, { project: { wave: undefined }, onda: { ...ONDA, project: 'c\nfg/project.json' } });
  fs.renameSync(mundo.path('cfg'), mundo.path('c\nfg'));
  assert.deepEqual(comD(mundo, runCli(mundo, mundo.home, 'wave', 'check', 'onda.json').err), ['falta o fluxo da onda em D/c fg/project.json']);
});

test('issue 115, parte 2, critério 2: um fluxo da onda quebrado sai com as linhas de check, cada uma com o prefixo', (t) => {
  const casos: { nome: string; waveFlow: unknown; esperado?: string[] }[] = [
    { nome: 'que não existe', waveFlow: null, esperado: ['fluxo da onda: não consegui ler o fluxo: D/cfg/onda/flow.json não existe'] },
    { nome: 'que não é JSON', waveFlow: '{' },
    { nome: 'com version 2 e cor', waveFlow: { ...FLUXO_DA_ONDA, version: 2, cor: 1 }, esperado: ['fluxo da onda: campo desconhecido: cor', 'fluxo da onda: version precisa ser 1'] },
  ];
  for (const { nome, waveFlow, esperado } of casos) {
    const mundo = mundoOnda(t, { waveFlow });
    const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
    assert.equal(result.code, 1, nome);
    // A mesma saída que `check` dá para o arquivo do fluxo, com o prefixo na frente de cada linha.
    const direto = runCli(mundo, mundo.home, 'check', mundo.path('cfg', 'onda', 'flow.json'));
    assert.deepEqual(comD(mundo, result.err), comD(mundo, direto.err.map((line) => `fluxo da onda: ${line}`)), nome);
    if (esperado !== undefined) assert.deepEqual(comD(mundo, result.err), esperado, nome);
  }
});

test('issue 115, parte 2, critério 2: flowProblems pede um passo que aprova e um que entrega, na ordem', () => {
  assert.deepEqual(flowProblems(flowWith({ aprova: PASSO_APROVA, entrega: PASSO_ENTREGA })), []);
  assert.deepEqual(flowProblems(flowWith({ entrega: PASSO_ENTREGA })), ['precisa de um passo que aprova o ticket']);
  assert.deepEqual(flowProblems(flowWith({ aprova: PASSO_APROVA, script: PASSO_SCRIPT })), ['precisa de um passo que entrega numa branch']);
  assert.deepEqual(flowProblems(flowWith({ script: PASSO_SCRIPT })), [
    'precisa de um passo que aprova o ticket',
    'precisa de um passo que entrega numa branch',
  ]);
});

test('issue 115, parte 2, critério 2: um fluxo de um passo só dá as duas linhas pelo comando', (t) => {
  const umPasso = { version: 1, flow: 'onda', start: 'build', steps: { build: PASSO_SCRIPT } };
  const mundo = mundoOnda(t, { waveFlow: umPasso });
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [
    'fluxo da onda: precisa de um passo que aprova o ticket',
    'fluxo da onda: precisa de um passo que entrega numa branch',
  ]);
});

test('issue 115, parte 2, critério 2: o caminho de wave.flow parte da pasta do project.json, e não da atual', (t) => {
  const mundo = mundoOnda(t, { onda: { ...ONDA, project: '../../cfg/project.json' } });
  fs.mkdirSync(mundo.path('ondas/a'), { recursive: true });
  fs.renameSync(mundo.path('onda.json'), mundo.path('ondas/a/onda.json'));
  fs.renameSync(mundo.path('46.md'), mundo.path('ondas/a/46.md'));
  fs.renameSync(mundo.path('47.md'), mundo.path('ondas/a/47.md'));
  // De dentro do repositório, nenhum caminho relativo ao fluxo pode valer: só o da pasta do projeto.
  const result = runCli(mundo, mundo.path('repo'), 'wave', 'check', mundo.path('ondas/a/onda.json'));
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.out, SAIDA_CERTA);
});

test('issue 115, parte 2, critério 3: com o fluxo certo, a última linha diz o que falta conferir, sem erro e sem gravar nada', (t) => {
  const mundo = mundoOnda(t);
  const antes = listing(mundo.home);
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 0, result.err.join('\n'));
  assert.deepEqual(result.out, SAIDA_CERTA);
  assert.deepEqual(result.err, []);
  assert.deepEqual(listing(mundo.home), antes, 'nada foi criado nem apagado');
});

test('issue 115, parte 2, critério 4: erro na lista, sem wave e critério que falta saem juntos, nessa ordem', (t) => {
  const onda = { ...ONDA, issues: [{ issue: '#46', criteria: [1], after: ['#45'], ticket: '46.md' }, { issue: '#47', criteria: [9], ticket: '47.md' }] };
  const mundo = mundoOnda(t, { project: { wave: undefined }, onda });
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(comD(mundo, result.err), [
    '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada',
    'falta o fluxo da onda em D/cfg/project.json',
    '#47: a spec docs/spec.md não tem o critério 9',
  ]);
});

test('issue 115, parte 2, critério 4: com o fluxo da onda inválido, a spec ainda é lida', (t) => {
  const onda = { ...ONDA, issues: [{ issue: '#46', criteria: [1], after: ['#45'], ticket: '46.md' }, { issue: '#47', criteria: [9], ticket: '47.md' }] };
  const mundo = mundoOnda(t, { waveFlow: { version: 2, flow: 'onda', start: 'x', steps: {} }, onda });
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.equal(result.err.length, 4);
  assert.equal(result.err[0], '#46: #45 não está nesta onda nem na main: nenhuma execução foi iniciada');
  assert.ok(result.err[1]!.startsWith('fluxo da onda: '), result.err[1]);
  assert.equal(result.err[3], '#47: a spec docs/spec.md não tem o critério 9');
});

test('issue 115, parte 2, critério 4: com repository numa pasta de dentro do repositório, saem só a lista e a raiz', (t) => {
  const onda = { ...ONDA, issues: [{ issue: '#46', criteria: [1], after: ['#45'], ticket: '46.md' }, { issue: '#47', criteria: [9], ticket: '47.md' }] };
  const mundo = mundoOnda(t, { project: { wave: undefined }, onda });
  // O projeto aponta para uma pasta de dentro do repositório: o commit de partida existe, mas a raiz não é ali.
  writeJson(mundo.path('cfg/project.json'), { version: 1, name: 'loja', repository: mundo.path('repo', 'docs'), flow: 'flow.json' });
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(comD(mundo, result.err), [
    '#46: #45 não está nesta onda',
    'projeto: repository precisa ser a raiz do repositório, e não uma pasta de dentro dele: D/repo/docs',
  ]);
});

test('issue 115, parte 2, critério 4: com a base errada e repository numa pasta de dentro, sai a base, como em check', (t) => {
  const mundo = mundoOnda(t, { project: { base: 'nada' } });
  const file = mundo.path('cfg/project.json');
  writeJson(file, { ...JSON.parse(fs.readFileSync(file, 'utf8')), repository: mundo.path('repo/docs') });
  const { code, err } = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(code, 1);
  assert.equal(err.length, 1, err.join('\n'));
  assert.ok(err[0]!.startsWith('projeto: base: nada não é um commit de '), err[0]);
});

test('issue 115, parte 2, critério 4: com repository que não existe, saem só a lista e o erro do projeto', (t) => {
  const onda = { ...ONDA, issues: [{ issue: '#46', criteria: [1], after: ['#45'], ticket: '46.md' }, { issue: '#47', criteria: [9], ticket: '47.md' }] };
  const mundo = mundoOnda(t, { project: { repository: '/nao-existe' }, waveFlow: '{', onda });
  const result = runCli(mundo, mundo.home, 'wave', 'check', 'onda.json');
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [
    '#46: #45 não está nesta onda',
    'projeto: repository não é uma pasta que existe: /nao-existe',
  ]);
});
