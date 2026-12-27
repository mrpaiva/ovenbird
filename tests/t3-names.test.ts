import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { findNames } from '../src/names.ts';
import { approvedFlow, approvedScripts, caseText, commit, ticket } from './tickets.ts';
import { World } from './world.ts';

const uses = (names: string) =>
  ticket({ criteria: '1. The system SHALL x', names: '', cases: caseText('case-1', { old_code: 'fails', uses: names }) });

function repository(t: TestContext): World {
  const world = new World(t).write({ ticket: uses('none'), flow: approvedFlow(), scripts: approvedScripts });
  commit(world, {
    'src/color.ts': '// retry: tentar de novo\nexport function parseColor() {}\nColor.parse();\n',
    'docs/plan.md': 'formatColor vai existir\n',
    'src/loja café.ts': 'export const precoFinal = 1;\n',
  });
  fs.writeFileSync(world.path('repo/src/novo.ts'), 'export const semCommit = 1;\n');
  return world;
}

test('T16: nome que não está no ticket nem no último commit é recusado, com as duas saídas', (t) => {
  const world = repository(t);
  for (const name of ['formatColor', 'semCommit', 'src/novo.ts', 'parseCol', 'src']) {
    world.write({ ticket: uses(`parseColor, ${name}`) });
    const result = world.cli('run', 'project.json', 'ticket.md');
    assert.equal(result.code, 1, name);
    assert.equal(result.err, `ticket: caso case-1: ${name} não existe no último commit de ${world.path('repo')}; defina o nome em ## Names, ou use algo público no caso\n`);
  }
  assert.equal(fs.existsSync(world.path('.local')), false);
});

test('T16, T2: nome achado é aceito, e a aprovação mostra o arquivo e a linha', async (t) => {
  const world = repository(t).write({ ticket: uses('parseColor, `src/color.ts`, docs/plan.md, retry, Color, Color.parse, precoFinal') });
  const id = world.run();
  const { ticket: given } = await world.settled(id);
  assert.deepEqual(given.found, {
    parseColor: 'src/color.ts:2', 'src/color.ts': 'src/color.ts', 'docs/plan.md': 'docs/plan.md', retry: 'src/color.ts:1',
    Color: 'src/color.ts:3', 'Color.parse': 'src/color.ts:3', precoFinal: 'src/loja café.ts:1',
  });
  assert.match(world.cli('status', id).out, /usa: parseColor \(src\/color\.ts:2\), .*retry \(src\/color\.ts:1\)/);
  world.cli('answer', id, 'approved');
  await world.settled(id);
  assert.deepEqual((world.seen('build')[0] as unknown as { approved: { found: object } }).approved.found, given.found);
});

test('T16: nome definido em Names não é procurado, e só um dos casos pode errar', (t) => {
  const cases = `${caseText('a', { old_code: 'fails', uses: 'formatColor' })}\n${caseText('b', { uses: 'outraCoisa' })}`;
  const world = repository(t).write({ ticket: ticket({ criteria: '1. The system SHALL x', cases }) });
  assert.match(world.cli('check', 'project.json', 'ticket.md').err, /^ticket: caso b: outraCoisa não existe[^\n]*\n$/);
});

test('T16: repositório numa subpasta procura só dentro dela', async (t) => {
  const world = repository(t);
  commit(world, { 'app/main.ts': 'export const dentro = 1;\n' });
  assert.deepEqual(await findNames(world.path('repo/app'), ['dentro', 'parseColor', 'main.ts', '../src/color.ts']), {
    'main.ts': 'main.ts', dentro: 'main.ts:1',
  });
});

test('T17: sem git ou sem commit, só é recusado o ticket que precisa procurar um nome', (t) => {
  const world = new World(t).write({ ticket: uses('parseColor'), flow: approvedFlow(), scripts: approvedScripts });
  const check = () => world.cli('check', 'project.json', 'ticket.md');
  assert.match(check().err, /não consegui procurar os nomes do ticket no último commit de .*not a git repository/);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: world.path('repo') }).status, 0);
  assert.equal(check().code, 1);
  assert.match(check().err, /não consegui procurar os nomes do ticket no último commit/);
  world.write({ ticket: uses('none') });
  assert.equal(check().out, 'válido\n');
  world.write({ ticket: ticket() });
  assert.equal(check().out, 'válido\n');
});

test('T17: sem o git na máquina, o motivo aparece', (t) => {
  const world = repository(t).write({ ticket: uses('parseColor') });
  world.onlyPrograms('node', 'sh', 'flock', 'bwrap');
  assert.match(world.cli('check', 'project.json', 'ticket.md').err, /não consegui usar o git/);
});

test('T18: 10 nomes em 20 mil arquivos cabem nos 2 s do run', (t) => {
  const names = Array.from({ length: 10 }, (_, i) => `nome${19_000 + i * 100}`);
  const world = new World(t).withoutCompileCache().write({ ticket: uses(names.join(', ')), flow: approvedFlow(), scripts: approvedScripts });
  const files: Record<string, string> = {};
  for (let i = 0; i < 20_000; i++) files[path.join(`d${i % 200}`, `f${i}.ts`)] = `const nome${i} = 1;\n`.repeat(50);
  commit(world, files);
  let fastest = Infinity;
  for (let i = 0; i < 3 && fastest >= 2000; i++) {
    const start = performance.now();
    assert.equal(world.cli('run', 'project.json', 'ticket.md').code, 0);
    fastest = Math.min(fastest, performance.now() - start);
  }
  assert.ok(fastest < 2000, `${fastest} ms`);
});

test('T16: o mesmo caminho escrito de dois jeitos, e nomes que parecem caminho de fora, padrão ou opção', async (t) => {
  const world = repository(t);
  commit(world, { 'src/api.ts': "get('/api/users'); import '../shared/a'; // :!x --flag\n", 'LEIAME.MD': 'soNoDocumento\n', 'src/bin.dat': 'a\0soNoBinario\n' });
  const names = ['src/color.ts', './src/color.ts', '/api/users', '../shared/a', ':!x', '--flag', '..', '/etc/hosts', '../project.json', 'soNoDocumento', 'soNoBinario'];
  const found = await findNames(world.path('repo'), names);
  assert.deepEqual(found, {
    'src/color.ts': 'src/color.ts', './src/color.ts': 'src/color.ts', '/api/users': 'src/api.ts:1', '../shared/a': 'src/api.ts:1',
    ':!x': 'src/api.ts:1', '--flag': 'src/api.ts:1', ...('..' in found ? { '..': found['..'] } : {}),
  });
});

test('T16: parte de uma palavra acentuada não é a palavra', async (t) => {
  const world = repository(t);
  commit(world, { 'src/acento.ts': 'const formação = 1; const não = 2;\n' });
  assert.deepEqual(await findNames(world.path('repo'), ['forma', 'formação', 'não', 'n']), {
    'formação': 'src/acento.ts:1', 'não': 'src/acento.ts:1',
  });
});

test('T16: chamado de dentro de um gancho do git, procura no repositório do projeto', (t) => {
  const world = repository(t).write({ ticket: uses('parseColor') });
  Object.assign(world.env, { GIT_DIR: '/nada', GIT_WORK_TREE: '/nada', GIT_INDEX_FILE: '/nada' });
  assert.equal(world.cli('check', 'project.json', 'ticket.md').out, 'válido\n');
});
