import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { type CheckResult, type NewResult, itemsBy } from '../src/run/results.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
/** Os vinte tipos que saíram de `proof.ts`, `junit.ts`, `findings.ts`, `habits.ts`, `rules.ts` e `pull-text.ts`, além de `itemsBy`. */
const TYPES = ['CaseProgram', 'Proof', 'Outcome', 'Why', 'CaseResult', 'CheckWhy', 'CheckResult', 'BaselineCheck', 'OldResult', 'NewResult', 'Comparison', 'GivenFinding', 'Guard', 'Finding', 'ReviewResult', 'Kept', 'Prefixes', 'PlanRule', 'ReviewedRule', 'Pending'];
const OLD = ['src/proof/proof.ts', 'src/proof/junit.ts', 'src/proof/findings.ts', 'src/repository/habits.ts', 'src/repository/rules.ts', 'src/delivery/pull-text.ts'];

/** Uma declaração do nome, e não um import ou um repasse. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=)`);

/** Uma conferência do item, com todos os campos que `CheckResult` exige. */
const check = (name: string, outcome: CheckResult['outcome'], passed: number): CheckResult => ({
  check: name, outcome, exit: outcome === 'passed' ? 0 : null, junit: false,
  worse: [], missing: [], known: [], unclear: [], dropped: [], passed,
});

test('módulos, critério 13: os resultados gravados são importados sem nenhum outro arquivo do motor', (t) => {
  const world = new World(t);
  const base = world.path('base');
  fs.mkdirSync(path.join(base, 'src', 'run'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(base, 'package.json'));
  fs.copyFileSync(path.join(ROOT, 'src', 'run', 'results.ts'), path.join(base, 'src', 'run', 'results.ts'));

  const url = pathToFileURL(path.join(base, 'src', 'run', 'results.ts')).href;
  const code = `await import(${JSON.stringify(url)}); console.log('ok');`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: base, env: world.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ok');

  // Um `import type` some na execução, e a cópia sozinha não o acusaria: o texto confere.
  const source = fs.readFileSync(path.join(ROOT, 'src', 'run', 'results.ts'), 'utf8');
  assert.doesNotMatch(source, /^\s*import\b/m, 'results.ts não tem import');
  assert.doesNotMatch(source, /from '\.{1,2}\//, 'results.ts não importa arquivo do motor');
});

test('módulos, critério 24: os vinte tipos e itemsBy estão em results.ts, e os seis arquivos antigos não os declaram nem repassam', () => {
  const result: NewResult = {
    side: 'new', proof: 1,
    cases: [
      { case: 'a', outcome: 'passed' },
      { case: 'b', outcome: 'failed' },
      { case: 'c', outcome: 'passed' },
    ],
    checks: [check('t', 'passed', 1), check('u', 'environment', 0)],
  };
  assert.deepEqual(itemsBy(result, 'passed'), ['a', 'c', 't']);
  assert.deepEqual(itemsBy(result, 'failed'), ['b']);
  assert.deepEqual(itemsBy(result, 'environment'), ['u']);
  assert.deepEqual(itemsBy(result, 'inconclusive'), []);

  assert.equal(TYPES.length, 20);
  const source = fs.readFileSync(path.join(ROOT, 'src', 'run', 'results.ts'), 'utf8');
  for (const name of [...TYPES, 'itemsBy']) {
    // A busca tem de achar a declaração no arquivo novo; senão a conferência dos antigos passaria sem provar nada.
    assert.match(source, declared(name), `a busca acha ${name} em results.ts`);
  }

  for (const file of OLD) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const name of [...TYPES, 'itemsBy']) assert.doesNotMatch(text, declared(name), `${file} não declara ${name}`);
    assert.doesNotMatch(text, /^\s*export\s+(?:type\s+)?[{*]/m, `${file} não repassa nomes de outro arquivo`);
    assert.doesNotMatch(text, /\bexport\s[^;\n]*\bfrom\s+'/, `${file} não repassa com export … from`);
  }
});
