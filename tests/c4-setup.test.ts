import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { checkProject } from '../src/run/flow.ts';
import { checkWorker } from '../src/agent/programs.ts';
import { checkRuntime } from '../src/run/runtime.ts';
import { deduce } from '../src/preparation/setup.ts';
import { ShortWorld, small } from './shorts.ts';
import { World } from './world.ts';

const scripts = (given: Record<string, string>): string => JSON.stringify({ scripts: given });
const checks = (given: Record<string, string>): unknown => deduce({ files: [], packageJson: scripts(given), hasModules: true }).checks;
const TIME = 'aviso: cada item de checks precisa terminar em 10 minutos, sem rede e sem abrir outra caixa';

/** Uma máquina com um repositório, sem nenhuma configuração. */
class SetupWorld extends World {
  repo(name: string, files: Record<string, string>, branch = 'main'): string {
    const dir = this.path(name);
    fs.mkdirSync(dir, { recursive: true });
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    this.git(dir, 'init', '-q', '-b', branch);
    this.git(dir, 'config', 'user.name', 'Ana');
    this.git(dir, 'config', 'user.email', 'ana@example.com');
    this.commit(dir);
    return dir;
  }

  commit(dir: string): void {
    this.git(dir, 'add', '.');
    this.git(dir, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'um');
  }

  git(dir: string, ...args: string[]): string {
    return execFileSync('git', args, { cwd: dir, env: this.env, encoding: 'utf8' });
  }

  config(name: string, ...parts: string[]): string {
    return this.path('.config/ovenbird', name, ...parts);
  }

  project(name: string): Record<string, any> {
    return JSON.parse(fs.readFileSync(this.config(name, 'project.json'), 'utf8'));
  }
}

const NODE = { 'package.json': scripts({ test: 'node --test', typecheck: 'tsc --noEmit', lint: 'eslint .' }), 'src/a.ts': '' };

test('C13: o Vitest e o node --test entram com relatório, e o resto só pelo código de saída', () => {
  const cases: [string, string[], boolean][] = [
    ['vitest', ['npx', 'vitest', 'run', '--configLoader', 'runner', '--reporter=junit', '--outputFile=/out/junit.xml'], true],
    ['vitest run --project "a b"', ['npx', 'vitest', 'run', '--configLoader', 'runner', '--reporter=junit', '--outputFile=/out/junit.xml', '--project', 'a b'], true],
    ['npx vitest run src', ['npx', 'vitest', 'run', '--configLoader', 'runner', '--reporter=junit', '--outputFile=/out/junit.xml', 'src'], true],
    ["node --import=./a.mjs --test 'tests/*.test.ts'", ['node', '--import=./a.mjs', '--test', '--test-reporter=junit', '--test-reporter-destination=/out/junit.xml', 'tests/*.test.ts'], true],
    ['jest --ci', ['npm', 'test'], false],
    ['vitest run && tsc', ['npm', 'test'], false],
    ['TZ=UTC vitest run', ['npm', 'test'], false],
    ['node --test $FILES', ['npm', 'test'], false],
    ['vitest run --reporter=dot', ['npm', 'test'], false],
    ['vitest bench', ['npm', 'test'], false],
    ['node tests/run.js', ['npm', 'test'], false],
  ];
  for (const [script, command, junit] of cases) {
    assert.deepEqual(checks({ test: script }), [{ name: 'testes', command, ...(junit ? { junit: true } : {}) }], script);
  }
});

test('C13: o que roda antes dos testes só roda pelo npm, então eles vão por ele', () => {
  assert.deepEqual(checks({ pretest: 'node gera.mjs', test: 'vitest run' }), [{ name: 'testes', command: ['npm', 'test'] }]);
});

test('C13: os tipos e o lint entram pelo nome do script, menos o que muda arquivos', () => {
  assert.deepEqual(checks({ test: 'node --test', 'type-check': 'tsc', lint: 'eslint .' }), [
    { name: 'testes', command: ['node', '--test', '--test-reporter=junit', '--test-reporter-destination=/out/junit.xml'], junit: true },
    { name: 'tipos', command: ['npm', 'run', 'type-check'] },
    { name: 'lint', command: ['npm', 'run', 'lint'] },
  ]);
  for (const lint of ['eslint . --fix', 'prettier -w .', 'biome check --apply .', 'biome check --write', 'npm run -s lint:js', 'concurrently "eslint . --fix" "tsc"', 'run-p "lint:js -- --fix"', 'eslint --fix; true', '(eslint --fix)', 'eslint --fix&&tsc', 'run-s lint:*', 'npm-run-all lint:js', 'node --run lint:js', 'npm --silent run lint:js', 'concurrently npm:lint:js', 'yarn lint:js', 'pnpm lint:js', 'npm-run-all --parallel "lint:**"', 'prettier "src/**/*.+(ts|js)" -w', 'tsc --noEmit -w']) {
    const fixes = deduce({ files: [], packageJson: scripts({ lint, 'lint:js': 'npm run fix', fix: 'eslint --fix', test: 'jest' }), hasModules: true });
    assert.deepEqual(fixes.checks!.map(({ name }) => name), ['testes'], lint);
    assert.ok(fixes.warnings.includes('aviso: o script lint muda arquivos em vez de só conferir, então ficou fora de checks'), lint);
  }
  for (const hook of ['prelint', 'postlint']) assert.deepEqual(checks({ [hook]: 'eslint --fix', lint: 'eslint .' }), [], hook);
  for (const lint of ['prettier --check . && npm run lint:js', 'npm run lint:js -w pkg', 'eslint --fix-dry-run .', 'npx eslint . && npx prettier --check .', 'npx eslint src format', 'npx eslint *', 'run-s lint:*', 'npx prettier --check . -w web']) {
    assert.deepEqual(checks({ lint, 'lint:js': 'eslint --fix-type=layout .', 'lint:js:fix': 'eslint --fix', prettier: 'prettier --write .', format: 'prettier --write .' }), [{ name: 'lint', command: ['npm', 'run', 'lint'] }], lint);
  }
});

test('C13: sem package.json, sem o script ou com um que não dá para ler, checks fica vazio com o aviso', () => {
  const none = (why: string): string => `aviso: ${why}, então nenhum teste do projeto vai rodar; se ele tem testes, escreva o comando em checks`;
  const given: [string | undefined, string][] = [
    [undefined, none('não há package.json na raiz')],
    ['{', none('não consegui ler o package.json')],
    ['[]', none('não consegui ler o package.json')],
    ['{"scripts": 3}', none('não consegui ler o package.json')],
    ['{}', none('o package.json não tem o script test')],
    [scripts({ test: 'echo "Error: no test specified" && exit 1' }), none('o package.json não tem o script test')],
  ];
  for (const [packageJson, warning] of given) {
    const made = deduce({ files: [], hasModules: false, ...(packageJson === undefined ? {} : { packageJson }) });
    assert.deepEqual(made.checks, []);
    assert.deepEqual(made.warnings, [warning, TIME]);
  }
});

test('C13: ficam protegidos os arquivos de dependência, de CI e de configuração de teste, e só eles', () => {
  const guarded = ['package.json', 'package-lock.json', 'packages/a/package.json', 'api/Loja.csproj', '.gitlab-ci.yml', 'azure-pipelines.yml', 'azure-pipelines-pr.yaml', 'Jenkinsfile', 'vitest.config.ts', 'packages/a/vite.config.mjs', 'jest.config.js', 'vitest.workspace.ts', 'jest.setup.config.json', '.mocharc.yml', 'pytest.ini', 'karma.conf.js'];
  const free = ['src/a.ts', 'src/a.test.ts', '.github/ISSUE_TEMPLATE/bug.md', 'docs/github/workflows.md', 'src/config.ts', 'src/vitest.ts', 'README.md'];
  const made = deduce({ files: [...guarded, ...free, '.github/workflows/ci.yml', '.github/workflows/b.yml', '.github/actions/x/action.yml'], hasModules: false });
  assert.deepEqual(made.protected, [...guarded, '.github/workflows', '.github/actions'].sort());
});

test('C13: um nome com o que um padrão não aceita continua protegido', () => {
  const { protected: guarded } = deduce({ files: ['app/[id]/package.json', '!x/package.json'], hasModules: false });
  assert.deepEqual(guarded, ['?x/package.json', 'app/?id?/package.json']);
  assert.deepEqual(checkProject({ version: 1, name: 'a', repository: 'a', flow: 'a', protected: guarded }), []);
});

test('C13, C14: setup grava a configuração inteira e diz cada coisa que deduziu', (t: TestContext) => {
  const world = new SetupWorld(t);
  const repo = world.repo('loja', { ...NODE, '.gitignore': 'node_modules\n', 'vitest.config.ts': '' });
  fs.mkdirSync(path.join(repo, 'node_modules'));
  const { code, out, err } = world.cli('setup', 'loja');
  assert.deepEqual([code, err], [0, `${TIME}\n`]);
  const real = fs.realpathSync(repo);
  assert.deepEqual(world.project('loja'), {
    version: 1, name: 'loja', repository: real, base: 'main', flow: 'flow/flow.json', runtime: 'claude.json', readonly: { node_modules: `${real}/node_modules` },
    protected: ['package.json', 'vitest.config.ts'],
    checks: [
      { name: 'testes', command: ['node', '--test', '--test-reporter=junit', '--test-reporter-destination=/out/junit.xml'], junit: true },
      { name: 'tipos', command: ['npm', 'run', 'typecheck'] },
      { name: 'lint', command: ['npm', 'run', 'lint'] },
    ],
    review: true,
  });
  assert.deepEqual(fs.readdirSync(world.config('loja')).sort(), ['claude.json', 'flow', 'project.json', 'tickets']);
  assert.deepEqual(fs.readdirSync(world.config('')), ['loja']);
  assert.deepEqual(out.split('\n'), [
    `projeto loja configurado em ${world.config('loja')}`,
    `confira em ${world.config('loja', 'project.json')}:`,
    '  base: main (o origin não diz qual é a principal)',
    '  readonly: node_modules, a pasta que já está instalada',
    "  checks: testes: node --test '--test-reporter=junit' '--test-reporter-destination=/out/junit.xml' (do script test, com o resultado de cada teste)",
    '  checks: tipos: npm run typecheck (do script typecheck, só pelo código de saída)',
    '  checks: lint: npm run lint (do script lint, só pelo código de saída)',
    '  protected: package.json, vitest.config.ts',
    '  review: true (outro agente revisa a mudança)',
    `confira em ${world.config('loja', 'claude.json')}:`,
    `  limite: nenhum; para pôr um, acrescente limits em ${world.config('loja', 'claude.json')}`,
    'para conferir um ticket: ovenbird check loja <ticket.md>', '',
  ]);
});

test('C13: a base é a branch principal do origin, mesmo com outra aberta', (t) => {
  const world = new SetupWorld(t);
  const far = world.repo('longe', NODE, 'trunk');
  world.git(world.home, 'clone', '-q', far, world.path('loja'));
  world.git(world.path('loja'), 'checkout', '-q', '-b', 'feature/x');
  world.cli('setup', 'loja');
  assert.equal(world.project('loja').base, 'trunk');
  world.git(world.home, 'clone', '-q', far, world.path('outra'));
  world.git(world.path('outra'), 'checkout', '-q', '-b', 'feature/x');
  world.git(world.path('outra'), 'branch', '-q', '-D', 'trunk');
  world.cli('setup', 'outra');
  assert.equal(world.project('outra').base, 'origin/trunk');
});

test('C13: os scripts são os do commit de partida, e não os da pasta aberta', (t) => {
  const world = new SetupWorld(t);
  const repo = world.repo('loja', NODE);
  fs.writeFileSync(path.join(repo, 'package.json'), '{}');
  world.cli('setup', 'loja');
  assert.equal(world.project('loja').checks.length, 3);
});

test('C13, C15: a configuração que sai do setup é aceita pelo check, com o caminho curto', (t) => {
  const world = new SetupWorld(t);
  world.repo('loja', NODE);
  world.cli('setup', 'loja');
  const flow = world.cli('check', world.config('loja', 'flow/flow.json'));
  assert.deepEqual([flow.code, flow.out], [0, 'válido\n']);
  const { next } = JSON.parse(fs.readFileSync(world.config('loja', 'flow/flow.json'), 'utf8')).steps.approve;
  assert.equal(next.approved_short, next.approved);
  const runtime = JSON.parse(fs.readFileSync(world.config('loja', 'claude.json'), 'utf8'));
  assert.deepEqual(checkRuntime(runtime, ['tester', 'planner', 'implementer', 'reviewer'], checkWorker), []);
  assert.deepEqual(Object.keys(runtime.short), ['tester', 'planner', 'reviewer']);
});

test('C14: setup não roda comando do repositório nem gancho dele', (t) => {
  const world = new SetupWorld(t);
  const spy = 'touch "$HOME/rodou"';
  const repo = world.repo('loja', { 'package.json': scripts({ test: spy, lint: spy, typecheck: spy, prepare: spy }) });
  for (const hook of ['post-checkout', 'pre-commit', 'reference-transaction']) fs.writeFileSync(path.join(repo, '.git/hooks', hook), `#!/bin/sh\n${spy}\n`, { mode: 0o755 });
  world.git(repo, 'config', 'core.fsmonitor', spy);
  assert.equal(world.cli('setup', 'loja').code, 0);
  assert.equal(fs.existsSync(world.path('rodou')), false);
});

test('C14: setup recusa um nome que já tem configuração, e não toca nela', (t) => {
  const world = new SetupWorld(t);
  world.repo('loja', NODE);
  world.cli('setup', 'loja');
  fs.writeFileSync(world.config('loja', 'project.json'), 'meu');
  const again = world.cli('setup', 'loja');
  assert.deepEqual([again.code, again.out], [1, '']);
  assert.equal(again.err, `já existe uma configuração com o nome loja: ${world.config('loja')}\nedite os arquivos dela, ou tire a pasta do lugar para começar de novo\n`);
  assert.equal(fs.readFileSync(world.config('loja', 'project.json'), 'utf8'), 'meu');
  assert.deepEqual(fs.readdirSync(world.config('')), ['loja']);
});

test('C13: setup só aceita a raiz de um repositório com commit', (t) => {
  const world = new SetupWorld(t);
  const repo = world.repo('loja', NODE);
  fs.mkdirSync(world.path('vazia'));
  world.git(world.path('vazia'), 'init', '-q');
  for (const [given, why] of [
    ['nada', 'não é uma pasta que existe: nada'], ['loja/src', `não é a raiz de um repositório do git: ${fs.realpathSync(repo)}/src`],
    ['seen', `não é a raiz de um repositório do git: ${fs.realpathSync(world.path('seen'))}`],
    ['vazia', `o repositório ainda não tem uma branch com commit: ${fs.realpathSync(world.path('vazia'))}`],
  ] as const) {
    const { code, err } = world.cli('setup', given);
    assert.deepEqual([code, err], [1, `${why}\n`]);
  }
  assert.equal(fs.existsSync(world.path('.config')), false);
  assert.equal(world.cli('setup').code, 2);
});

test('C15: um nome que não existe sai com 1 e lista os que existem', (t) => {
  const world = new SetupWorld(t);
  fs.writeFileSync(world.path('ticket.md'), '# x\n');
  const none = world.cli('check', 'loja', 'ticket.md');
  assert.deepEqual([none.code, none.err], [1, 'não há uma configuração com o nome loja\nnenhum projeto foi configurado; para configurar um: ovenbird setup <repositório>\n']);
  world.repo('site', NODE);
  world.repo('api', NODE);
  world.cli('setup', 'site');
  world.cli('setup', 'api');
  // Uma pasta com o nome dele no lugar em que se está não é uma configuração.
  fs.mkdirSync(world.path('loja'));
  for (const command of ['check', 'run', 'ticket']) {
    const { code, err } = world.cli(command, 'loja', 'ticket.md');
    assert.deepEqual([code, err], [1, 'não há uma configuração com o nome loja\nas que existem: api, site\n']);
  }
});

test('C15: check e run aceitam o nome, com a pasta do repositório de mesmo nome ao lado', async (t) => {
  const world = new ShortWorld(t, {}, small());
  fs.renameSync(world.path('project.json'), world.path('outro.json'));
  const made = world.cli('setup', 'repo');
  assert.equal(made.code, 0, made.err);
  // O fluxo e os modelos deste teste são os de mentira.
  fs.copyFileSync(world.path('flow/flow.json'), world.path('.config/ovenbird/repo/flow/flow.json'));
  fs.copyFileSync(world.path('claude.json'), world.path('.config/ovenbird/repo/claude.json'));
  const checked = world.cli('check', 'repo', 'ticket.md');
  assert.equal(checked.code, 0, checked.err);
  assert.match(checked.out, /caminho sugerido: curto/);
  const started = world.cli('run', 'repo', 'ticket.md');
  assert.equal(started.code, 0, started.err);
  const id = started.out.trim();
  await world.settled(id);
  const [created] = world.events(id);
  assert.equal(created?.type === 'run_created' && created.project, 'repo');
});
