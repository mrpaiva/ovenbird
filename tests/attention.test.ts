import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { isUnsure, pathWords, readAttention, speaksOfAccess } from '../src/repository/attention.ts';
import { branchName, shortName } from '../src/repository/branch.ts';
import { plannedBranch } from '../src/ticket/planned.ts';

const ROOT = path.join(import.meta.dirname, '..');

/** Uma declaração do nome, e não um import ou um repasse. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=)`);

/** Os nomes que saíram de `src/delivery/delivery.ts` e de `src/delivery/habits-report.ts`, e onde estão agora. */
const ATTENTION = ['Changed', 'ERASES_POSIX', 'ERASES_LINE', 'isUnsure', 'speaksOfAccess', 'readAttention', 'pathWords'];
const BRANCH = ['branchName', 'shortName'];
const PLANNED = ['Planned', 'plannedBranch'];
const OLD = ['src/delivery/delivery.ts', 'src/delivery/habits-report.ts'];

test('módulos, critério 24: as marcas de atenção, os nomes de branch e a branch planejada estão nos arquivos novos, e os dois antigos não os declaram nem repassam', () => {
  // Os mesmos valores do caso `mesma-leitura` do ticket.
  assert.deepEqual(pathWords('src/AuthToken.cs'), ['src', 'src', 'authtoken', 'auth', 'token', 'cs', 'cs']);
  assert.equal(isUnsure('src/session.ts'), true);
  assert.equal(speaksOfAccess('signInWithGoogle'), true);
  const why = readAttention([
    { file: 'db/migrations/1.txt', erases: false },
    { file: 'src/a.ts', erases: false, rule: true },
  ]).map((item) => item.why);
  assert.deepEqual(why, ['dados', 'muda uma regra do repositório']);
  assert.equal(shortName('refs/remotes/upstream/main'), 'upstream/main');
  assert.equal(branchName('abc123', 'Frete grátis'), 'ovenbird/abc123-frete-gratis');
  assert.equal(plannedBranch({
    run: 'abc123',
    kind: 'defect',
    promise: { title: 'fix(login): Ação rápida', changes: 'x', check: 'y' },
    prefixes: { defect: 'fix' },
  }), 'fix/acao-rapida-abc123');

  // A busca tem de achar cada declaração no arquivo novo; senão a conferência dos antigos passaria sem provar nada.
  const attention = fs.readFileSync(path.join(ROOT, 'src', 'repository', 'attention.ts'), 'utf8');
  const branch = fs.readFileSync(path.join(ROOT, 'src', 'repository', 'branch.ts'), 'utf8');
  const planned = fs.readFileSync(path.join(ROOT, 'src', 'ticket', 'planned.ts'), 'utf8');
  for (const name of ATTENTION) assert.match(attention, declared(name), `a busca acha ${name} em attention.ts`);
  for (const name of BRANCH) assert.match(branch, declared(name), `a busca acha ${name} em branch.ts`);
  for (const name of PLANNED) assert.match(planned, declared(name), `a busca acha ${name} em planned.ts`);

  for (const file of OLD) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const name of [...ATTENTION, ...BRANCH, ...PLANNED]) assert.doesNotMatch(text, declared(name), `${file} não declara ${name}`);
    assert.doesNotMatch(text, /^\s*export\s+(?:type\s+)?[{*]/m, `${file} não repassa nomes de outro arquivo`);
    assert.doesNotMatch(text, /\bexport\s[^;\n]*\bfrom\s+'/, `${file} não repassa com export … from`);
  }
});

test('módulos, critério 13: a atenção, os nomes de branch e a branch planejada não dependem da entrega, e habits.ts não depende do ticket', () => {
  const read = (file: string): string => fs.readFileSync(path.join(ROOT, 'src', file), 'utf8');
  const attention = read('repository/attention.ts');
  const branch = read('repository/branch.ts');
  const planned = read('ticket/planned.ts');
  const habits = read('repository/habits.ts');

  // A busca tem de achar um import que existe em cada arquivo; senão a conferência abaixo passaria sem provar nada.
  assert.match(attention, /from '\.\.\/run\/index\.ts'/, 'a busca acha o import de run em attention.ts');
  assert.match(branch, /from '\.\/habits\.ts'/, 'a busca acha o import de habits.ts em branch.ts');
  assert.match(planned, /from '\.\.\/repository\/index\.ts'/, 'a busca acha o import de repository em planned.ts');
  assert.match(habits, /from '\.\.\/system\/index\.ts'/, 'a busca acha o import de system em habits.ts');

  for (const [file, source] of [['attention.ts', attention], ['branch.ts', branch], ['planned.ts', planned]] as const) {
    assert.doesNotMatch(source, /from '[^']*\/delivery(?:\.ts|\/)/, `${file} não importa delivery`);
    assert.doesNotMatch(source, /from '[^']*\/habits-report\.ts'/, `${file} não importa habits-report.ts`);
  }
  assert.doesNotMatch(habits, /from '[^']*\/ticket(?:\.ts|\/)/, 'habits.ts não importa ticket');
});
