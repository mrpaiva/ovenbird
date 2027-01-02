import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as delivery from '../src/delivery/delivery.ts';
import * as habits from '../src/repository/habits.ts';
import * as paths from '../src/system/paths.ts';
import * as proof from '../src/proof/proof.ts';
import * as text from '../src/system/text.ts';
import * as versions from '../src/run/versions.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
/** Os textos de base que saíram de `src/proof/proof.ts`, `src/delivery/delivery.ts`, `src/run/versions.ts` e `src/repository/habits.ts`. */
const MOVED = ['shorten', 'CUT', 'normalize', 'joinSome', 'shortId', 'sha256', 'Language'];
/** Os valores de runtime que os arquivos antigos não podem mais exportar. */
const VALUES = ['shorten', 'CUT', 'normalize', 'joinSome', 'shortId', 'sha256', 'PROOF_DIR'];

/** Uma declaração do nome, e não um import ou um repasse. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=)`);

test('módulos, critério 13: os textos e o caminho de base são importados só com errors.ts', (t) => {
  const world = new World(t);
  const base = world.path('base');
  fs.mkdirSync(path.join(base, 'src/system'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(base, 'package.json'));
  for (const file of ['src/system/errors.ts', 'src/system/text.ts', 'src/system/paths.ts']) fs.copyFileSync(path.join(ROOT, file), path.join(base, file));

  const url = (file: string): string => pathToFileURL(path.join(base, 'src/system', file)).href;
  const code = `await import(${JSON.stringify(url('text.ts'))}); await import(${JSON.stringify(url('paths.ts'))}); console.log('ok');`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: base, env: world.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ok');
});

test('módulos, critério 24: os textos e o caminho de base têm os mesmos valores, e os quatro arquivos antigos não os declaram nem repassam', () => {
  assert.equal(paths.PROOF_DIR, '.ovenbird');
  assert.equal(text.shorten('a\nb'), 'a b');
  assert.equal(text.shorten('abcdef', 3), 'abc [cortado]');
  assert.equal([...text.shorten('x'.repeat(2001))].length, 2010);
  assert.equal(text.shorten('x'.repeat(2000)), 'x'.repeat(2000));
  assert.equal(text.normalize('a\u00a0b\r\n\n'), 'a b');
  const letters = 'abcdefghijkl'.split('');
  assert.equal(text.joinSome(letters, 'en'), 'a, b, c, d, e and 7 more');
  assert.equal(text.joinSome(letters), 'a, b, c, d, e e mais 7');
  assert.equal(text.joinSome(letters.slice(0, 5)), 'a, b, c, d, e');
  assert.equal(text.shortId('0123456789abcdef'), '0123456789ab');
  assert.equal(text.sha256('a').slice(0, 8), 'ca978112');

  const textSource = fs.readFileSync(path.join(ROOT, 'src/system/text.ts'), 'utf8');
  const pathsSource = fs.readFileSync(path.join(ROOT, 'src/system/paths.ts'), 'utf8');
  for (const name of MOVED) {
    // A busca tem de achar a declaração no arquivo novo; senão a conferência dos antigos passaria sem provar nada.
    assert.match(textSource, declared(name), `a busca acha ${name} em text.ts`);
  }
  assert.match(pathsSource, declared('PROOF_DIR'), 'a busca acha PROOF_DIR em paths.ts');

  const old = { 'src/proof/proof.ts': proof, 'src/delivery/delivery.ts': delivery, 'src/run/versions.ts': versions, 'src/repository/habits.ts': habits };
  for (const [file, mod] of Object.entries(old)) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const name of VALUES) assert.ok(!Object.keys(mod).includes(name), `${file} não exporta ${name}`);
    for (const name of [...MOVED, 'PROOF_DIR']) assert.doesNotMatch(source, declared(name), `${file} não declara ${name}`);
    assert.doesNotMatch(source, /^\s*export\s+(?:type\s+)?[{*]/m, `${file} não repassa nomes de outro arquivo`);
    assert.doesNotMatch(source, /\bexport\s[^;\n]*\bfrom\s+'/, `${file} não repassa com export … from`);
  }
});
