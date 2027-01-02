import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkWorker } from '../src/agent/programs.ts';
import { checkRuntime } from '../src/run/runtime.ts';

const ROOT = path.join(import.meta.dirname, '..');

function read(file: string): string {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

test('módulos, critério 17: checkRuntime confere cada papel só com a função que recebe, e só o implementer escreve código', () => {
  const value = {
    version: 1,
    roles: { planner: { program: 'p1' }, implementer: { program: 'p2' } },
    short: { implementer: { program: 'p3' } },
    ticket: { writer: { program: 'p4' }, reader: { program: 'p5' } },
  };
  const seen = checkRuntime(value, [], (given, writesCode) => [String(given.program) + ' ' + writesCode]);
  assert.deepEqual(seen, ['ticket: writer: p4 false', 'ticket: reader: p5 false', 'roles.planner: p1 false', 'roles.implementer: p2 true', 'short.implementer: p3 true']);
});

test('módulos, critério 17: checkWorker recusa um papel com os mesmos textos', () => {
  const seen = [
    checkWorker({ program: 'outro', model: 'a', effort: 'low' }, false),
    checkWorker({ program: 'outro', model: 'a', effort: 'low' }, true),
    checkWorker({ program: 'opencode', model: 'opencode/a' }, false),
    checkWorker({ program: 'opencode', model: 'a' }, true),
    checkWorker({ program: 'opencode', model: 'opencode/a' }, true),
    checkWorker({ program: 'claude-code', model: '-a', effort: 'muito' }, false),
    checkWorker({ program: 'claude-code', model: 'a', effort: 'max' }, false),
  ];
  assert.deepEqual(seen, [
    ['program só pode ser "claude-code"'],
    ['program só pode ser "claude-code" ou "opencode"'],
    ['program: o opencode só escreve o código; use "claude-code" neste papel'],
    ['model: com o opencode, o nome começa por opencode/, como opencode/deepseek-v4.1-flash-free'],
    [],
    ['model não parece o nome de um modelo', 'effort precisa ser um destes: low, medium, high, xhigh, max'],
    [],
  ]);
});

test('módulos, critério 16: runtime.ts e panel.ts não trazem claude fora de comentário', () => {
  // Uma linha conta se traz `claude` e não é comentário. Antes de medir, a conta precisa achar o que deve.
  const count = (text: string): number => text.split('\n')
    .filter((line) => /claude/i.test(line) && !/^\s*(?:\/\/|\/\*|\*)/.test(line)).length;
  const fake = "const a = 'Claude';\n// claude\n/* claude\n * claude\n";
  assert.equal(count(fake), 1);
  assert.ok(count(read('src/agent/programs.ts')) > 0);
  assert.deepEqual([count(read('src/run/runtime.ts')), count(read('src/window/panel.ts'))], [0, 0]);
});
