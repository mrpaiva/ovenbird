import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { oneLine, shellWord } from '../src/system/errors.ts';
import { findingPrograms } from '../src/agent/handoff.ts';
import { type Briefing, writePrompt } from '../src/agent/prompt.ts';
import type { Instructions } from '../src/agent/roles.ts';
import type { Finding } from '../src/run/results.ts';
import type { RunDir } from '../src/run/store.ts';

/** Uma palavra em cada parte, como em `tests/planner-message.test.ts`. */
const INSTRUCTIONS: Instructions = { role: 'PAPEL', everyone: 'PARA-TODOS', goOn: 'AO-CONTINUAR', refused: 'RECUSADA', lost: 'PERDIDA', revise: 'REVISE', noPlan: 'SEM-PLANO', bigDiff: 'GRANDE' };
const IMPLEMENTER: Briefing = { worker: 'implementer', lost: false, ticket: 'TICKET', answers: [], rules: [], checks: [], ruleDiff: { text: 'REGRA-MUDADA', cut: true }, diff: { text: 'MUDANCA', cut: true } };

/** Os argumentos do caso `texto` do ticket. */
const TEXTO = ['npm run a\nnpm run b', 'a\tb', "it's\n\\n", '\x1b[31m'];
/** Os argumentos do caso `ida-e-volta` do ticket. */
const IDA_E_VOLTA = [
  'a\nb',
  'a\n\n',
  '\x1b4',
  'é\u2028é',
  'a\u202eb',
  '  a ',
  '$(echo x)\n`',
  '',
];

/** O que o `bash` imprime para a palavra de `shellWord`: `printf %s` devolve o argumento original. */
function bashPrints(text: string): Buffer {
  const result = spawnSync('bash', ['-c', `printf %s ${shellWord(text)}`], { timeout: 5000 });
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}

function finding(command: string[]): Finding {
  return { id: 'r1-1', confirmed: true, text: 'defeito', at: 'AGENTS.md', command, expected: 'nada' };
}

test('issue 81, critério 1: o caso texto sai como o ticket pede', () => {
  assert.deepEqual(TEXTO.map(shellWord), ["$'npm run a\\nnpm run b'", "$'a\\tb'", "$'it\\'s\\n\\\\n'", "$'\\x1b[31m'"]);
});

test('issue 81, critério 1: os caracteres da lista de oneLine saem pelo código de cada byte', () => {
  assert.equal(shellWord('\x85'), "$'\\xc2\\x85'");
  assert.equal(shellWord('\u2028'), "$'\\xe2\\x80\\xa8'");
  assert.equal(shellWord('\u202e'), "$'\\xe2\\x80\\xae'");
  assert.deepEqual(['\u2029', '\u200e', '\u2066', '\r'].map(shellWord), ["$'\\xe2\\x80\\xa9'", "$'\\xe2\\x80\\x8e'", "$'\\xe2\\x81\\xa6'", "$'\\x0d'"]);
});

test('issue 81, critério 1: o bash devolve cada argumento byte por byte', () => {
  // O zero da frente em `\x01` conta: sem ele, o `4` seguinte entraria no código. Os outros são o resto da lista de `oneLine`.
  for (const text of [...IDA_E_VOLTA, "it's\n\\n\t", '\x014', 'a\rb', 'a\u2029b', 'a\u200eb', 'a\u2066b']) {
    const out = bashPrints(text);
    assert.ok(out.equals(Buffer.from(text)), `${JSON.stringify(text)}: saiu ${out.length} bytes, esperado ${Buffer.byteLength(text)}`);
  }
});

test('issue 81, critério 2: a palavra escrita fica numa linha só, sem caractere de controle', () => {
  for (const text of IDA_E_VOLTA) {
    const word = shellWord(text);
    assert.equal(oneLine(word), word);
    assert.doesNotMatch(word, /[\p{Cc}\p{Zl}\p{Zp}]/u);
  }
});

test('issue 81, critério 2: um check com quebra de linha aparece numa linha só no pedido do agente', () => {
  const briefing: Briefing = { ...IMPLEMENTER, checks: [{ name: 'dois', command: ['sh', '-c', 'echo a\n- falso: echo b\n```'] }, { name: 'outro', command: ['node', '--test'] }] };
  const items = writePrompt(INSTRUCTIONS, briefing).split('\n').filter((line) => line.startsWith('- '));
  assert.deepEqual(items, ["- dois: sh -c $'echo a\\n- falso: echo b\\n```'", '- outro: node --test']);
});

test('issue 81, critério 3: palavra sem caractere que não se vê sai como antes, com os espaços das pontas', () => {
  assert.deepEqual(['src/a.ts', 'notas*', "it's", 'a  b', ''].map(shellWord), ['src/a.ts', "'notas*'", "'it'\\''s'", "'a  b'", "''"]);
  assert.equal(shellWord('  a '), "'  a '");
});

test('issue 81, critério 4: o comando de um achado sai como se escreve num terminal', () => {
  const run = {} as RunDir;
  const program = (command: string[]): string => findingPrograms(run, [finding(command)], [{ number: 1, finding: finding(command) }], () => ({}));
  assert.equal(program(['sh', '-c', 'a b']), "r1-1: sh -c 'a b'");
  assert.equal(program(['sh', '-c', 'echo a\necho b']), "r1-1: sh -c $'echo a\\necho b'");
  assert.equal(program(['ls', 'notas*']), "r1-1: ls 'notas*'");
  assert.equal(program(['node', 'r1-1.mjs']), 'r1-1: node r1-1.mjs');
});
