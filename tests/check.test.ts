import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Blocked, checkUnwritten, privateDirs } from '../src/ticket/check.ts';
import { Refused } from '../src/system/errors.ts';
import type { Flow } from '../src/run/flow.ts';
import { commit } from './tickets.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');

/** Uma declaração do nome, e não um import ou um repasse. Uma classe também conta. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=|class\s+${name}\b)`);

/** Os nomes que saíram de `src/preparation/intake.ts` para `src/ticket/check.ts`. */
const MOVED = ['checkTicket', 'checkUnwritten', 'privateDirs', 'Blocked'];

test('módulos, critério 24: a conferência do ticket está em check.ts, e intake.ts não a declara nem a repassa', (t) => {
  // Os mesmos valores do caso `mesma-recusa` do ticket: uma branch `ovenbird` no repositório impede a entrega.
  const world = new World(t);
  commit(world, { 'leia.txt': 'x\n' });
  execFileSync('git', ['branch', 'ovenbird'], { cwd: world.path('repo'), env: world.env });
  const flow = { steps: { entregar: { kind: 'script', deliver: 'branch', next: {} } } } as unknown as Flow;
  assert.throws(() => checkUnwritten(world.path('repo'), flow, undefined), (error: unknown) => {
    assert.ok(error instanceof Blocked, 'o erro é Blocked');
    assert.ok(error instanceof Refused, 'o erro é Refused');
    assert.ok(error.message.startsWith('já existe uma branch chamada ovenbird em '), 'a mensagem diz qual branch existe');
    assert.ok(error.message.endsWith('; troque o nome dela'), 'a mensagem termina por troque o nome dela');
    return true;
  });
  assert.deepEqual(privateDirs('/tmp/x').map(({ what }) => what), ['a pasta do repositório', 'a sua pasta pessoal']);

  // A busca tem de achar cada declaração no arquivo novo; senão a conferência do arquivo antigo passaria sem provar nada.
  const check = fs.readFileSync(path.join(ROOT, 'src', 'ticket', 'check.ts'), 'utf8');
  const intake = fs.readFileSync(path.join(ROOT, 'src', 'preparation', 'intake.ts'), 'utf8');
  for (const name of MOVED) assert.match(check, declared(name), `a busca acha ${name} em check.ts`);
  for (const name of MOVED) assert.doesNotMatch(intake, declared(name), `intake.ts não declara ${name}`);
  assert.doesNotMatch(intake, /^\s*export\s+(?:type\s+)?[{*]/m, 'intake.ts não repassa nomes de outro arquivo');
  assert.doesNotMatch(intake, /\bexport\s[^;\n]*\bfrom\s+'/, 'intake.ts não repassa com export … from');
});

test('módulos, critério 13: a conferência, a espera e o aviso de arquivos em comum não dependem da entrada da execução', () => {
  const read = (file: string): string => fs.readFileSync(path.join(ROOT, 'src', file), 'utf8');
  const check = read('ticket/check.ts');
  const dependency = read('parallel/dependency.ts');
  const overlap = read('parallel/overlap.ts');

  // A busca tem de achar um import que existe em cada arquivo; senão a conferência abaixo passaria sem provar nada.
  assert.match(check, /from '\.\/ticket\.ts'/, 'a busca acha o import de ticket.ts em check.ts');
  assert.match(dependency, /from '\.\.\/ticket\/index\.ts'/, 'a busca acha o import de ticket em dependency.ts');
  assert.match(overlap, /from '\.\.\/ticket\/index\.ts'/, 'a busca acha o import de ticket em overlap.ts');

  for (const [file, source] of [['check.ts', check], ['dependency.ts', dependency], ['overlap.ts', overlap]] as const) {
    assert.doesNotMatch(source, /from '[^']*\/(?:intake\.ts|preparation\/)/, `${file} não importa intake.ts`);
  }
});
