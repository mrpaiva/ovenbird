import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specProblems, type WaveIssue } from '../src/wave/wave.ts';

const APPROVED = '**Approved**: 2026-12-30 - user: "pode"';
const NOT_APPROVED = 'a spec docs/spec.md não está aprovada';
const NO_CRITERIA = 'a spec docs/spec.md não tem critérios numerados em ## Criteria';
const MISSING_2 = '#47: a spec docs/spec.md não tem o critério 2';

const issue = (id: string, criteria: number[], extra: Partial<WaveIssue> = {}): WaveIssue => ({ issue: id, criteria, ticket: `${id.slice(1)}.md`, ...extra });
const ISSUES = [issue('#46', [1]), issue('#47', [2], { after: ['#46'] })];

/** A spec: o título, o que vem antes de `## Criteria` (`head`) e os critérios (`body`). */
const spec = (head: string[], body: string[] = ['1. um', '2. dois']): string => ['# Loja', '', ...head, '', '## Criteria', '', ...body, ''].join('\n');
const problems = (content: string, issues: WaveIssue[] = ISSUES): string[] => specProblems({ spec: 'docs/spec.md', issues }, content);

test('issue 115, parte 4, critério 1: aprovação dentro de um comentário HTML não vale', () => {
  assert.deepEqual(problems(spec(['<!--', APPROVED, '-->', '', '**Approved**: pendente'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "<!-- pode -->"'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['<!--', APPROVED + ' --> fim'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['<div>', '<!--', APPROVED, '-->', '</div>'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['texto <!-- nota', APPROVED + ' --> fim'])), [NOT_APPROVED]);
});

test('issue 115, parte 4, critério 1: comentário que nunca fecha esconde o que vem depois', () => {
  assert.deepEqual(problems(spec(['<!--', APPROVED], ['1. um', '2. dois'])), [NOT_APPROVED, NO_CRITERIA]);
});

test('issue 115, parte 4, critério 1: aprovação que vale com comentário em volta', () => {
  assert.deepEqual(problems(spec(['<!--', '**Approved**: pendente', '-->', APPROVED])), []);
  assert.deepEqual(problems(spec([APPROVED + ' <!-- nota -->'])), []);
  assert.deepEqual(problems(spec(['texto <!-- aberto', '', APPROVED])), []);
});

test('issue 115, parte 4, critério 2: critério dentro de um comentário HTML não conta', () => {
  assert.deepEqual(problems(spec([APPROVED], ['1. um', '<!--', '2. dois', '-->'])), [MISSING_2]);
  assert.deepEqual(problems(spec([APPROVED], ['1. um', '2. <!-- dois -->'])), [MISSING_2]);
  assert.deepEqual(problems(spec([APPROVED], ['1. um', '<!--', '2. dois'])), [MISSING_2]);
  assert.deepEqual(problems(spec([APPROVED], ['1. um', '<!--', '2. dois --> fim'])), [MISSING_2]);
});

test('issue 115, parte 4, critério 2: um critério escondido no meio de um parágrafo não conta nem repete', () => {
  const nota = ['Nota <!-- antigo:', '2. dois', '-->', ''];
  assert.deepEqual(problems(spec([APPROVED], [...nota, '1. um'])), [MISSING_2]);
  assert.deepEqual(problems(spec([APPROVED], [...nota, '1. um', '2. dois'])), []);
  // Depois de um item de lista, o 2 começa outro item, e o comentário de cima não o esconde.
  assert.deepEqual(problems(spec([APPROVED], ['1. um <!-- nota', '2. dois', '-->'])), []);
  // O 1 abre uma lista mesmo abaixo de um texto.
  assert.deepEqual(problems(spec([APPROVED], ['Nota <!-- antigo:', '1. um', '2. dois'])), []);
});

test('issue 115, parte 4, critério 2: o mesmo número dentro e fora de um comentário conta uma vez', () => {
  assert.deepEqual(problems(spec([APPROVED], ['1. um', '2. dois', '<!--', '2. outro', '-->'])), []);
  assert.deepEqual(problems(spec([APPROVED], ['1. um', '2. dois <!-- nota -->'])), []);
});

test('issue 115, parte 4, critério 2: comentário que não fecha no parágrafo é texto', () => {
  assert.deepEqual(problems(spec([APPROVED], ['1. um <!-- nota', '2. dois'])), []);
});

test('issue 115, parte 4, critério 3: data que não existe no calendário não aprova', () => {
  for (const day of ['2026-02-30', '2100-02-29', '2026-13-01', '2026-04-31']) {
    assert.deepEqual(problems(spec([`**Approved**: ${day} - user: "pode"`])), [NOT_APPROVED], day);
  }
});

test('issue 115, parte 4, critério 3: data que existe aprova', () => {
  for (const day of ['2024-02-29', '2026-12-31']) {
    assert.deepEqual(problems(spec([`**Approved**: ${day} - user: "pode"`])), [], day);
  }
});

test('issue 115, parte 4, critério 1: um <!-- que a página mostra como texto não esconde a aprovação', () => {
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "pode tirar o `<!--`"'])), []);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "pode <!-- sim"'])), []);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "<!-- pode"'])), []);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "pode `<!--`" e `-->`'])), []);
  assert.deepEqual(specProblems({ spec: 'docs/spec.md', issues: [] }, '# Loja\n\n**Approved**: 2026-12-30 - user: "<!-- pode"'), [NO_CRITERIA]);
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', APPROVED])), []);
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', APPROVED, '', 'fim -->'])), []);
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', APPROVED, '- item -->'])), []);
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', APPROVED, '<!-- outro -->'])), []);
});

test('issue 115, parte 4, critério 1: um comentário que fecha no parágrafo esconde a aprovação', () => {
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', APPROVED, '-->'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', APPROVED, 'mais', 'fim -->'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "<!-- pode"', '--> fim'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['<div>', '**Approved**: 2026-12-30 - user: "<!-- pode"', '-->', '</div>'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "<!-- `pode` -->"'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['**Approved**: 2026-12-30 - user: "<!-- a -->" e <!-- b'])), [NOT_APPROVED]);
  assert.deepEqual(problems(spec(['**Status**: x <!-- nota', '**Approved**: pendente', '', APPROVED])), [NOT_APPROVED]);
});
