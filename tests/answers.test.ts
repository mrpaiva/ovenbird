import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as answers from '../src/agent/answers.ts';
import * as draft from '../src/preparation/draft.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
/** Os formatos da resposta de quem escreve o ticket, que saíram de `src/preparation/draft.ts` para `src/agent/answers.ts`. */
const FORMATS = ['toDraft', 'toAdvice', 'ADVICE_REASONS', 'MAX_WRONG'];
const NAMES = [...FORMATS, 'Draft', 'WrongFix', 'Advice'];

/** Uma declaração do nome, e não o `type Advice` de dentro de um import. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=)`);

test('módulos, critério 13: quem chama o agente é importado sem draft.ts', async (t) => {
  const world = new World(t);
  const motor = world.path('motor');
  fs.cpSync(path.join(ROOT, 'src'), path.join(motor, 'src'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(motor, 'package.json'));
  fs.rmSync(path.join(motor, 'src', 'preparation', 'draft.ts'));

  const url = pathToFileURL(path.join(motor, 'src', 'agent', 'claude.ts')).href;
  const code = `const m = await import(${JSON.stringify(url)}); console.log(typeof m.readOutcome);`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: motor, env: world.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'function');
});

test('módulos, critério 24: os formatos da resposta estão em answers.ts, e draft.ts não os declara, não os exporta nem os repassa', () => {
  const answersText = fs.readFileSync(path.join(ROOT, 'src', 'agent', 'answers.ts'), 'utf8');
  const draftText = fs.readFileSync(path.join(ROOT, 'src', 'preparation', 'draft.ts'), 'utf8');

  for (const name of FORMATS) {
    assert.ok(Object.keys(answers).includes(name), `answers.ts exporta ${name}`);
    assert.ok(!Object.keys(draft).includes(name), `draft.ts não exporta ${name}`);
  }
  for (const name of NAMES) {
    // A busca tem de achar a declaração em answers.ts; senão a conferência de draft.ts passaria sem provar nada.
    assert.match(answersText, declared(name), `a busca acha ${name} em answers.ts`);
    assert.doesNotMatch(draftText, declared(name), `draft.ts não declara ${name}`);
  }
  assert.doesNotMatch(draftText, /^\s*export\s+(?:type\s+)?[{*]/m, 'draft.ts não repassa nomes de outro arquivo');
  assert.equal(answers.MAX_WRONG, 3);
});
