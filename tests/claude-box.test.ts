import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { defaultLogin, PROGRAM, PROGRAM_GONE, programBox } from '../src/agent/claude-box.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Uma declaração do nome, e não um import ou um repasse. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=)`);
/** Um repasse: `export { … } from` ou `export * from`. */
const REEXPORT = /export\s*(?:\{[^}]*\}|\*)\s*from/;

test('módulos, critério 16: a caixa do Claude Code monta as mesmas opções, na mesma ordem, e as declarações saíram de sandbox.ts', (t) => {
  const world = new World(t);
  const T = world.path('t');
  for (const dir of ['login/cache', 'caixa', 'conversas']) fs.mkdirSync(path.join(T, dir), { recursive: true });
  for (const file of ['login/.credentials.json', 'login/settings.json']) fs.writeFileSync(path.join(T, file), '{}');

  const box = programBox({
    boxDir: path.join(T, 'caixa'), program: '/bin/true', login: path.join(T, 'login'), sessions: path.join(T, 'conversas'), socket: path.join(T, 'run.sock'),
  });
  const setenv: string[] = [];
  for (let i = 0; i < box.length; i++) {
    if (box[i] === '--setenv' && !['PATH', 'HOME', 'LANG'].includes(box[i + 1]!)) setenv.push(`${box[i + 1]}=${box[i + 2]}`);
  }
  const shown = [PROGRAM, ...setenv, ...box.slice(box.indexOf('--share-net'))]
    .map((arg) => arg.split(T).join('T').replace(/^.*\/src\/relay\.ts$/, 'relay'));
  assert.deepEqual(shown, [
    '/opt/claude/claude', 'ENABLE_CLAUDEAI_MCP_SERVERS=false', 'CLAUDE_CODE_DISABLE_ARTIFACT=1', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1',
    'CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK=1', 'CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK=1', 'DISABLE_AUTOUPDATER=1',
    '--share-net', '--ro-bind-try', '/etc/resolv.conf', '/etc/resolv.conf', '--ro-bind', '/bin/true', '/opt/claude/claude',
    '--bind', 'T/login', '/home/agent/.claude', '--tmpfs', '/home/agent/.claude/cache', '--ro-bind', 'T/caixa/empty', '/home/agent/.claude/settings.json',
    '--bind', 'T/conversas', '/home/agent/.claude/projects', '--ro-bind', 'relay', '/opt/ovenbird/relay.ts', '--ro-bind', 'T/run.sock', '/opt/ovenbird/run.sock',
    '--dir', '/work', '--chdir', '/work',
  ]);

  const claudeBox = read('src/agent/claude-box.ts');
  const sandbox = read('src/system/sandbox.ts');
  for (const name of ['PROGRAM', 'PROGRAM_ENV', 'programBox', 'loginArgs']) {
    assert.match(claudeBox, declared(name), `${name} devia estar em src/agent/claude-box.ts`);
    assert.doesNotMatch(sandbox, declared(name), `${name} não devia estar em src/system/sandbox.ts`);
  }
  assert.doesNotMatch(claudeBox, REEXPORT);
  assert.doesNotMatch(sandbox, REEXPORT);
  assert.doesNotMatch(sandbox, /claude-box/);
});

test('módulos, critério 16: defaultLogin() lê a pasta pessoal a cada chamada, e intake.ts e preflight.ts a usam', (t) => {
  const before = process.env.HOME;
  t.after(() => {
    if (before === undefined) delete process.env.HOME;
    else process.env.HOME = before;
  });
  process.env.HOME = '/a';
  const first = defaultLogin();
  process.env.HOME = '/b';
  assert.deepEqual([first, defaultLogin()], ['/a/.claude', '/b/.claude']);
  assert.match(read('src/preparation/intake.ts'), /runtime\.login \?\? defaultLogin\(\)/);
  assert.match(read('src/agent/preflight.ts'), /login === defaultLogin\(\)/);
});

test('módulos, critério 16: sandbox.ts, machine.ts e intake.ts não trazem claude fora de comentário nem de import', () => {
  // Uma linha conta se traz `claude` e não é import nem comentário. Antes de medir, a busca precisa achar o que deve.
  const count = (text: string): number => text.split('\n')
    .filter((line) => /claude/i.test(line) && !/^\s*(?:import |\/\/|\/\*|\*)/.test(line)).length;
  const fake = "const a = 'Claude';\nimport x from 'claude';\n// claude\n/* claude\n * claude\n";
  assert.equal(count(fake), 1);
  assert.ok(count(read('src/agent/claude-box.ts')) > 0);
  assert.deepEqual(['src/system/sandbox.ts', 'src/system/machine.ts', 'src/preparation/intake.ts'].map((file) => count(read(file))), [0, 0, 0]);
});

test('módulos, critério 16: a frase do programa que sumiu do PATH fica em claude-box.ts, e agent.ts e drafting.ts a usam', () => {
  assert.equal(PROGRAM_GONE, 'o programa claude não está mais no PATH');
  for (const file of ['src/agent/agent.ts', 'src/preparation/drafting.ts']) {
    assert.match(read(file), /\bPROGRAM_GONE\b/, file);
    assert.ok(!read(file).includes('o programa claude não está mais no PATH'), file);
  }
});
