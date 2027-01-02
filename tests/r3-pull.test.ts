import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { type Facts, findOpen, openItems, openSummary, countOpen } from '../src/delivery/delivery.ts';
import type { ProofInfo, ReviewerInfo, ShownCheck } from '../src/proof/proof-report.ts';
import { pendingLine, type PullInput, pullText } from '../src/delivery/pull-text.ts';
import type { Pending } from '../src/run/results.ts';
import { findTemplate, readTemplate, scan } from '../src/repository/template.ts';
import { sha256 } from '../src/system/text.ts';
import { assertState, done, proof, read, review } from './proofs.ts';
import { ENGLISH, english, HabitWorld, TEMPLATE } from './repositories.ts';

const checked = (check: string, junit: boolean, more: Partial<ShownCheck> = {}): ShownCheck => ({ check, junit, outcome: 'passed', exit: 0, worse: [], missing: [], known: [], unclear: [], dropped: [], passed: 1, ...more });
const CLEAN: ReviewerInfo = { state: 'clean', findings: [], notes: ['o nome podia ser melhor'], guards: [] };
const DAY = '2026-12-26T15:00:00.000Z';
const CASES = Array.from({ length: 7 }, (_, i) => ({ id: `case-${i + 1}`, criterion: '1', level: 'api', action: `chamar o passo ${i + 1}`, expected: '`0`', uses: [] }));
const facts = ({ proof: given, ...more }: Partial<Omit<Facts, 'proof'>> & { proof?: Partial<ProofInfo> } = {}): Facts => ({
  run: '9qwzjr', cases: CASES, reviewer: CLEAN, decisions: [], attempts: 1, usage: { usd: 1.32, seconds: 458, models: ['forte'], incomplete: false },
  proof: {
    notices: [], checks: [checked('tipos', false), checked('lint', false), checked('testes', true)],
    cases: CASES.map(({ id }, i) => ({ case: id, outcome: 'passed', expected: '0', observed: '0', before: { case: id, outcome: i < 4 ? 'failed' : 'passed', why: 'different', observed: '1' } })),
    ...given,
  }, ...more,
});
const PROMISE = {
  title: 'fix(sessions): keep the screen of a session that works in the background',
  changes: 'Coming back to a Claude session that kept working in the background shows its screen again.',
  check: 'Start a Claude session and switch to another one.\nCome back after two minutes.',
};
const DELIVERY: PullInput['delivery'] = { branch: 'fix/x-9qwzjr', commit: 'c'.repeat(40), base: 'b'.repeat(40), from: 'refs/heads/main', attention: [] };
const input = (more: Partial<PullInput> = {}): PullInput => ({
  promise: PROMISE, facts: facts(), language: 'en', delivery: DELIVERY, files: [{ file: 'src/main/ring.test.ts', state: 'new' }, { file: 'src/main/ring.ts' }], template: TEMPLATE, ...more,
});
const write = (more: Partial<PullInput> = {}): string => pullText(input(more)).text;
const LAST = 'Generated with [Ovenbird](https://github.com/mrpaiva/ovenbird): written by AI agents in run `9qwzjr`, from a request that a person approved.';
const NOTHING = 'Nothing: all 7 cases of the ticket pass, and no test in the items with a report got worse; `tipos`, `lint` finished without errors, but only the exit code was compared, so a deleted or skipped test would not show.';
const PROVEN = '- 7 of 7 ticket cases pass; 4 failed in the old code\n- project tests: `tipos`, `lint`, `testes`\n- review: no confirmed defects';

test('issue 197, critério 4: um caso encerrado por memória no código antigo não conta como falha de antes no texto do PR', () => {
  const cases = facts().proof.cases!.map((item, i) => (i === 0 ? { ...item, before: { case: item.case, outcome: 'failed' as const, why: 'memory' as const, detail: 'passou de 300 MB de memória' } } : item));
  assert.ok(write({ facts: facts({ proof: { cases } }) }).includes('- 7 of 7 ticket cases pass; 3 failed in the old code\n'));
});

test('R16, R17, R21: o PR do repositório de referência, inteiro', () => {
  assert.equal(write(), `## Summary

<!-- What does this PR change and why? -->

${PROMISE.changes}

## Changes

- \`src/main/ring.test.ts\` (new)
- \`src/main/ring.ts\`

## <!-- Bullet list of the main changes -->

## Testing

<!-- How did you verify this works? -->

${PROMISE.check}

Steps to check by hand. What was proven is below.

**Not proven**

${NOTHING}

**Proven before delivery**

${PROVEN}

- [ ] Manual test
- [ ] Automated tests added/updated
- [ ] N/A

## Screenshots / Notes

<!-- Optional: UI screenshots, perf numbers, breaking changes, follow-ups -->

## Checklist

- [ ] Self-reviewed the diff
- [ ] No secrets or credentials committed
- [ ] Related issues linked (e.g. \`Closes #123\`)

${LAST}
`);
  assert.equal(pendingLine(pullText(input()).pending), 'para você completar em pr.md: 6 caixas; partes que não preenchi: Screenshots / Notes');
});

test('R16, R21: sem modelo, cada parte sob um título, sem a lista de arquivos', () => {
  const { template: _, ...rest } = input();
  assert.deepEqual(pullText(rest), {
    text: `## What changed\n\n${PROMISE.changes}\n\n## How to check\n\n${PROMISE.check}\n\nSteps to check by hand. What was proven is below.\n\n## Not proven\n\n${NOTHING}\n\n## Proven before delivery\n\n${PROVEN}\n\n${LAST}\n`,
    pending: { boxes: 0, empty: [], left: [] },
  });
  const text = pullText({ ...rest, language: 'pt', rules: [{ text: 'use tabs', at: 'AGENTS.md', why: 'o arquivo usa espaços' }], delivery: { ...DELIVERY, attention: [{ file: 'a.sql', why: 'dados' }], moved: { how: 'ahead', commits: 1, conflicts: [] } } }).text;
  assert.deepEqual([...text.matchAll(/^## (.*)$/gm)].map(([, title]) => title), ['O que mudou', 'Como conferir', 'Sem prova', 'Provado antes da entrega', 'Leia com atenção', 'Regras do repositório que esta mudança não segue']);
  assert.ok(text.includes('\n\nPassos para conferir à mão. O que foi provado está abaixo.\n\n'));
  assert.ok(text.includes('- 7 de 7 casos do ticket passam; 4 falhavam no código antigo\n- testes do projeto: `tipos`, `lint`, `testes`\n- revisão: nenhum defeito confirmado\n'));
  assert.ok(text.includes('- `a.sql`: dados\n- a `main` andou 1 commit desde `bbbbbbbbbbbb`, e a prova não o viu; a mudança entra sem conflito\n'));
  assert.ok(text.includes('- `use tabs` (`AGENTS.md`): `o arquivo usa espaços`\n'));
  assert.ok(text.endsWith('\n\nGenerated with [Ovenbird](https://github.com/mrpaiva/ovenbird): escrito por agentes de IA na execução `9qwzjr`, a partir de um pedido que uma pessoa aprovou.\n'));
});

test('R16: o PR não leva custo, modelo nem nota do revisor', () => assert.doesNotMatch(write(), /1[.,]32|forte|nome podia/));

const defect = (more: object): ReviewerInfo['findings'][number] => ({ id: 'r1-1', text: 'cobra duas vezes', at: '', command: [], expected: '1', confirmed: true, observed: '2', ...more });
for (const [name, given, en, pt] of [
  ['defeitos', facts({ answeredAt: DAY, reviewer: { ...CLEAN, state: 'defect', findings: [defect({}), defect({ why: 'silent' }), defect({ why: 'not_started' }), defect({ confirmed: false })] } }), [
    'known defect, delivered anyway on 2026-12-26: `cobra duas vezes`, said the reviewer; expected `1`, got `2`', 'known defect, delivered anyway on 2026-12-26: `cobra duas vezes`, said the reviewer; expected `1`, it did not answer',
    'known defect, delivered anyway on 2026-12-26: `cobra duas vezes`, said the reviewer; expected `1`, the machine could not run it again',
  ], undefined],
  ['casos', facts({ acceptedAt: DAY, proof: { cases: [{ case: 'case-1', outcome: 'inconclusive', why: 'screen' }, { case: 'case-2', outcome: 'inconclusive', why: 'cannot', detail: 'needs the network' }, { case: 'case-3', outcome: 'environment' }] } }), [
    '`chamar o passo 1`: no one runs screen cases yet; accepted like this on 2026-12-26', '`chamar o passo 2`: `needs the network`, said whoever wrote the proof; accepted like this on 2026-12-26',
    '`chamar o passo 3`: the machine could not run it; accepted like this on 2026-12-26',
  ], undefined],
  ['testes do projeto', facts({ acceptedAt: DAY, proof: { checks: [
    checked('a', true, { outcome: 'environment', detail: '/home/ana' }), checked('b', true, { outcome: 'inconclusive', unclear: ['x'] }), checked('c', true, { outcome: 'inconclusive', missing: ['x', 'y'] }),
    checked('d', true, { outcome: 'inconclusive', missing: ['x'], unclear: ['z'] }), checked('e', true, { known: ['k'], dropped: ['x', 'y'] }),
  ] } }), [
    'project tests, `a`: the machine could not run them; accepted like this on 2026-12-26', 'project tests, `b`: it was not possible to tell whether they got worse; accepted like this on 2026-12-26',
    'project tests, `c`: 2 disappeared or were skipped: `x`, `y`; accepted like this on 2026-12-26', 'project tests, `d`: 1 disappeared or was skipped: `x`; it was not possible to tell whether they got worse; accepted like this on 2026-12-26',
    'project tests, `e`: 2 that already failed disappeared or were skipped: `x`, `y`',
  ], [
    'testes do projeto, `a`: a máquina não conseguiu rodar; aceito assim em 26/12/2026', 'testes do projeto, `b`: não deu para saber se piorou; aceito assim em 26/12/2026',
    'testes do projeto, `c`: 2 sumiram ou foram pulados: `x`, `y`; aceito assim em 26/12/2026', 'testes do projeto, `d`: 1 sumiu ou foi pulado: `x`; não deu para saber se piorou; aceito assim em 26/12/2026',
    'testes do projeto, `e`: 2 que já falhavam sumiram ou foram pulados: `x`, `y`',
  ]],
  ['o que ninguém olhou', { ...facts({ unreviewed: 'o fluxo não tem revisor', proof: { checks: [], late: true } }), reviewer: { ...CLEAN, outdated: true as const } }, [
    'no one reviewed this change', 'the review saw code that changed after it', 'no project tests ran: none are configured', 'the proof was written after the code',
  ], ['ninguém revisou esta mudança', 'a revisão viu um código que mudou depois dela', 'nenhum teste do projeto rodou: não há nenhum configurado', 'a prova foi escrita depois do código']],
  ['os avisos', facts({ proof: { notices: ['um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'sem partes'] }, notices: [
    { kind: 'mismatch', case: 'case-1', ticket: 'devolve `0`', proof: '1' }, { kind: 'already_passed' }, { kind: 'flaky', names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, { kind: 'undone', names: ['package.json'] },
    { kind: 'no_tests', check: 'testes' }, { kind: 'already_fails', check: 'lint', exit: 2, last: 'não vai para o PR' },
    { kind: 'none_passes', check: 'unit', exit: 1, last: 'também não vai' },
  ] }), [
    '`case-1`: the ticket says `` devolve `0` ``, and the proof expects `1`', 'all cases already passed before the change, so the proof does not show that it made a difference',
    'this same code failed in the previous proof: `a`, `b`, `c`, `d`, `e` and 2 more', "this changed outside the agent's turn and was undone: `package.json`",
    '`testes` ran no tests in the old code, and cannot show whether something got worse', '`lint` already exits with 2 in the old code, and cannot show whether something got worse',
    '`unit` already exits with 1 in the old code with no test passing, and can only show additional failures', '`sem partes`',
  ], undefined],
] as const) {
  test(`R16: ${name}, nas duas línguas, com os mesmos itens do texto da entrega`, () => {
    const lines = (language: 'en' | 'pt'): string[] => {
      const { template: _, ...rest } = input({ facts: given, language });
      const text = pullText(rest).text;
      const title = language === 'en' ? '## Not proven\n\n' : '## Sem prova\n\n';
      return text.slice(text.indexOf(title) + title.length).split('\n\n')[0]!.split('\n').map((line) => line.replace(/^- /, ''));
    };
    assert.deepEqual(lines('en'), en);
    // Sem tradução própria, o português é o do texto da entrega.
    assert.deepEqual(lines('pt'), pt ?? openItems(given));
    assert.equal(openItems(given).length, en.length);
    assert.equal(findOpen(given).length, en.length);
    assert.match(openSummary(countOpen(given), '', 'en'), new RegExp(`^${en.length} items, `));
  });
}

for (const [name, checks, tests] of [
  ['com relatório', [checked('a', true)], 'no project test got worse'],
  ['sem relatório', [checked('a', false)], 'the project tests finished without errors, but only the exit code was compared, so a deleted or skipped test would not show'],
] as const) {
  test(`R16: nada sem prova, com testes ${name} e um caso só`, () => assert.ok(write({ facts: facts({ cases: CASES.slice(0, 1), proof: { checks: [...checks] } }) }).includes(`\nNothing: the case of the ticket passes, and ${tests}.\n`)));
}

test('R16: a base que andou, em inglês', () => {
  const moved = (given: PullInput['delivery']['moved']): string => /## Read carefully\n\n- (.*)/.exec(pullText({ ...input({ delivery: { ...DELIVERY, moved: given! } }), template: 'x' }).text)![1]!;
  assert.equal(moved({ how: 'ahead', commits: 2, conflicts: [] }), '`main` moved 2 commits since `bbbbbbbbbbbb`, and the proof did not see them; it merges cleanly');
  assert.equal(moved({ how: 'ahead', commits: 1, conflicts: ['a', 'b'] }), '`main` moved 1 commit since `bbbbbbbbbbbb`, and the proof did not see it; there are conflicts in `a`, `b`');
  assert.equal(moved({ how: 'rewritten' }), '`main` was rewritten since `bbbbbbbbbbbb`, and the proof did not see what changed; it was not possible to check for conflicts');
  assert.equal(moved({ how: 'gone' }), '`main`, where this run started, no longer exists');
});

const filled = (template: string, more: Partial<PullInput> = {}): string => write({ template, facts: facts({ proof: { checks: [checked('a', true)] } }), ...more });
const heads = (text: string): string[] => [...text.matchAll(/^(#+ .*|\*\*.*\*\*:?)$/gm)].map(([line]) => line);

test('R17: o modelo inteiro continua lá, letra por letra, e só entram linhas', () => {
  for (const template of [TEMPLATE, '# X\r\n\r\n## Summary\r\ntexto\r\n', '**Testing:**\n- [x] a\n', '## Notes\n<!-- a\nb -->\n<!-- c -->\nfim', '']) {
    const text = filled(template, { delivery: { ...DELIVERY, attention: [{ file: 'a.sql', why: 'dados' }] } }).split('\n');
    let at = 0;
    for (const line of template.trimEnd().split('\n')) {
      at = text.indexOf(line, at) + 1;
      assert.notEqual(at, 0, `sumiu, ou mudou de lugar: ${line}`);
    }
  }
});

test('R17: o título precisa ser igual; símbolo, acento, maiúscula e negrito não importam', () => {
  for (const title of ['## Summary', '# SUMMARY:', '### 📝 Summary ###', '**Summary**', '**Summary:**', '__What does this PR do?__', '## Descrição', '## O que muda, e por quê?', '#### What this PR does / why we need it:', '## Summary <!-- required -->']) {
    assert.equal(filled(`${title}\n`).startsWith(`${title}\n\n${PROMISE.changes}\n`), true, title);
  }
  for (const title of ['## What is the current behavior?', '## Summary (human written only)', '## In summary', 'Summary', '**Summary** of it', '```\n## Summary\n```', '<!--\n## Summary\n-->', '~~~md\n## Summary\n```\n~~~']) {
    assert.equal(filled(`${title}\n`).startsWith(`## What changed\n\n${PROMISE.changes}\n\n${title}`), true, title);
  }
});

test('R17: de dois títulos que servem, o primeiro recebe', () => {
  assert.deepEqual(heads(filled('## Test plan\n\n## Overview\n\n## Testing\n\n## Description\n')), ['## Test plan', '**Not proven**', '**Proven before delivery**', '## Overview', '## Testing', '## Description']);
});

test('R17: o que não tem lugar vai para fora do modelo, e nada some', () => {
  const more = { delivery: { ...DELIVERY, attention: [{ file: 'a.sql', why: 'dados' }] }, rules: [{ text: 'Use tabs', at: 'AGENTS.md', why: 'the file uses spaces' }] };
  assert.deepEqual(heads(filled('## Checklist\n', more)), ['## What changed', '## Checklist', '## How to check', '## Not proven', '## Proven before delivery', '## Read carefully', '## Repository rules this change does not follow']);
  assert.ok(filled('## Changes\n', more).startsWith(`## Changes\n\n${PROMISE.changes}\n\n- \`src/main/ring.test.ts\` (new)\n- \`src/main/ring.ts\`\n\n## How to check\n`), 'o que mudou vai antes dos arquivos');
  assert.ok(filled('## Notes\n', more).includes('## Notes\n\n**Read carefully**\n\n- `a.sql`: data\n\n**Repository rules this change does not follow**\n\n- `Use tabs` (`AGENTS.md`): `the file uses spaces`\n\n## How to check\n'));
  assert.doesNotMatch(filled('## Summary\n'), /ring\.ts/, 'sem lugar, os arquivos não aparecem');
});

test('R17: uma parte nunca entra dentro de um comentário', () => {
  for (const comments of ['<!-- a\nb --> texto', '<!-- a\n\nb -->\n\n<!-- c -->', '<!-- a --> <!-- b -->']) {
    const text = filled(`## Testing\n${comments}\n`);
    const { lines, open } = scan(text);
    assert.equal(open, undefined);
    const at = lines.findIndex((line) => line.text === '**Not proven**');
    assert.deepEqual([lines[at]!.title, lines[at]!.comment], ['Not proven', false], text);
    assert.equal(text.replace(/<!--[^]*?-->/g, '').includes('**Not proven**'), true, text);
  }
});

test('R17: até 20 arquivos, e quantos ficaram', () => {
  const files = Array.from({ length: 22 }, (_, i) => ({ file: `src/${i}.ts`, ...(i === 0 ? { state: 'deleted' as const } : {}) }));
  const lines = filled('## Changes\n', { files }).split('\n').filter((line) => /^- (`src|and)/.test(line));
  assert.deepEqual([lines.length, lines[0], lines.at(-1)], [21, '- `src/0.ts` (deleted)', '- and 2 more']);
});

const pending = (template: string, more: Partial<PullInput> = {}): Pending => pullText(input({ template, ...more })).pending;
for (const [name, template, expected] of [
  ['um título sem nada e um com texto do modelo', '## Risks\n\n## Rollout\nTell us the plan.\n', { boxes: 0, empty: ['Risks', 'Rollout'], left: [] }],
  ['um título que é só um comentário não conta', '## <!-- list -->\n', { boxes: 0, empty: [], left: [] }],
  ['um que tem dentro dele outro que recebeu', '# Pull request\n\n## Summary\n', { boxes: 0, empty: [], left: [] }],
  ['um com caixa, dele ou de dentro dele', '# Checklist\n## Code\n- [ ] a\n1. [x] b\n* [ ]\n', { boxes: 2, empty: [], left: [] }],
  ['instruções numa parte que recebeu', '## Summary\n\nPlease explain.\n\n## Testing\n- [ ] a\n<!-- b -->\n---\n', { boxes: 1, empty: [], left: ['Summary'] }],
  ['uma caixa num comentário ou num bloco de código', '<!--\n- [ ] a\n-->\n```\n- [ ] b\n```\n', { boxes: 0, empty: [], left: [] }],
] as const) {
  test(`R19: ${name}`, () => assert.deepEqual(pending(template), expected));
}

test('R17: um título dentro de um <details> não recebe nada, porque quem lê só o vê se abrir', () => {
  const text = write({ template: '## Summary\n\n<details>\n<summary>For maintainers</summary>\n\n## Testing\n\n</details>\n' });
  assert.ok(text.indexOf('## Not proven') > text.indexOf('</details>'), text);
  const late = write({ template: '## Summary\n\n<!-- a\nb --><details>\n\n## Testing\n\n</details>\n' });
  assert.ok(late.indexOf('## Not proven') > late.indexOf('</details>'), late);
  assert.ok(write({ template: '## Summary\n\n<details>\na\n</details>\n\n## Testing\n' }).includes('**Not proven**'), 'depois dele, recebe');
});

test('R17: se o nosso texto muda o sentido do modelo, ele vai inteiro antes, e nada se esconde', () => {
  // Sem nada no meio, `1.` é texto, e o bloco fecha. Com o nosso texto antes, ele vira um item de lista, e o bloco de baixo não fecha mais.
  const template = '**Testing**\n1.\n   ```\n`<!--`\n     text\nb\n   ```\n';
  const { text, pending: left } = pullText(input({ template }));
  assert.ok(text.startsWith('## What changed\n') && text.endsWith(`${LAST}\n\n${template}`), text);
  assert.deepEqual(left, { boxes: 0, empty: ['Testing'], left: [] });
});

test('R17: num modelo que não dá para seguir até o fim, o nosso texto vai inteiro antes dele', () => {
  for (const template of [
    '## Testing\n\n> <!-- describe the\nchange -->\n', '## Testing\n\n> <!-- describe the change\n', '<details>\n<summary>Logs</summary>\n\n    paste\n\n    </details>\n\n## Testing\n',
    '<details>\n\nuse `a\nb </details>` c\n\n## Testing\n', 'text <!-- <details>\n\n## Testing\n', '<pre>\n\n## Testing\n\n</pre>\n', 'text\n2. z\n   ```\n   ```\n## Testing\n', '> q\n<br>\n\n## Testing\n',
  ]) {
    const text = write({ template });
    assert.ok(text.startsWith('## What changed\n') && text.endsWith(`${LAST}\n\n${template}`), text);
  }
  for (const template of ['1. a\n2. b\n   ```sh\n   c\n   ```\n\n## Testing\n', '> a\n> b\n\n## Testing\n', 'Fixes # <!-- the\nissue -->\n\n## Testing\n', '<a href="x"><img src="y"></a>\n<br>\n## Testing\n', '| a | b |\n|---|---|\n| c | <!-- d --> |\n\n## Testing\n',
    '<!-- For long logs, use a <details> block. -->\n\n## Testing\n', 'Use `<details>` for logs.\n\n## Testing\n', '<details><summary>Logs</summary>paste</details>\n\n## Testing\n', '> See <https://example.com>\nand more\n\n## Testing\n',
    '<Paste the output, if any>\n```\nlogs\n\nmore\n```\n\n## Testing\n', '1.\tRun\n\n    ```sh\n    a\n    ```\n\n## Testing\n']) {
    assert.ok(write({ template }).includes(`${template.trimEnd()}\n\nStart a Claude session`), template);
  }
});

test('R17: um título dentro de um item de lista é do item', () => {
  const text = write({ template: '- [ ] box\n  ## Summary\n   ```\n- [ ] box\n' });
  assert.ok(text.startsWith('## What changed\n') && text.includes('- [ ] box\n  ## Summary\n   ```\n- [ ] box\n'), text);
});

test('R17: um texto recuado do modelo não entra na nossa lista', () => {
  const template = '## Testing\n   ```\n   npm test\n   ```\n## Outro\n';
  assert.ok(write({ template }).includes(`${PROVEN}\n\n<!-- -->\n\n   \`\`\`\n   npm test\n`), write({ template }));
  assert.ok(!write({ template: '## Testing\n\nHow?\n' }).includes('<!-- -->'));
  const inItem = write({ template: '- a\n**Testing**\n   ```\n- b\n' });
  assert.ok(inItem.includes('- a\n**Testing**\n   ```\n- b\n'), 'este negrito é o resto do item, e não um título');
});

test('R17: a marca invisível do começo de um arquivo não esconde o primeiro título', () => {
  const text = write({ template: '\uFEFF## Summary\n\n<!-- What? -->\n\n## Testing\n' });
  assert.ok(text.startsWith(`\uFEFF## Summary\n\n<!-- What? -->\n\n${PROMISE.changes}\n`), text);
});

test('R16: o que pede atenção vai até 20, e a base que andou não some', () => {
  const attention = Array.from({ length: 1200 }, (_, i) => ({ file: `migrations/${i}.sql`, why: 'dados' }));
  const text = write({ delivery: { ...DELIVERY, attention, moved: { how: 'ahead', ahead: 1 } as never } });
  assert.ok(text.includes('- `migrations/19.sql`: data\n- and 1180 more\n- '), text.slice(0, 3000));
  assert.ok(!text.includes('migrations/20.sql'));
});

test('R19: a linha tem só o que houver', () => {
  assert.equal(pendingLine({ boxes: 0, empty: [], left: [] }), undefined);
  assert.equal(pendingLine({ boxes: 1, empty: [], left: [] }), 'para você completar em pr.md: 1 caixa');
  assert.equal(pendingLine({ boxes: 0, empty: ['A', 'B'], left: ['C'] }), 'para você completar em pr.md: partes que não preenchi: A, B; instruções do modelo ainda no texto, em: C');
});

const tree = (...names: string[]) => names.map((file) => ({ file, id: file }));
test('R17: qual é o modelo: .github, raiz e docs, e só então o único de uma pasta', () => {
  assert.deepEqual(findTemplate(tree('docs/pull_request_template.md', 'PULL_REQUEST_TEMPLATE.md', '.github/PULL_REQUEST_TEMPLATE.md')), { file: '.github/PULL_REQUEST_TEMPLATE.md' });
  assert.deepEqual(findTemplate(tree('docs/pull_request_template.md', 'Pull_Request_Template.md')), { file: 'Pull_Request_Template.md' });
  assert.deepEqual(findTemplate(tree('.github/PULL_REQUEST_TEMPLATE/a.md', 'docs/pull_request_template.md')), { file: 'docs/pull_request_template.md' });
  assert.deepEqual(findTemplate(tree('.github/PULL_REQUEST_TEMPLATE/a.md', '.github/PULL_REQUEST_TEMPLATE/config.yml')), { file: '.github/PULL_REQUEST_TEMPLATE/a.md' });
  assert.equal(findTemplate(tree('src/pull_request_template.md', 'pull_request_template.md.bak')), undefined);
  assert.deepEqual(findTemplate([...tree('templates/pr.md'), { file: '.github/pull_request_template.md', id: 'x', link: '../templates/pr.md' }]), { file: 'templates/pr.md' });
});

test('R18: por que um modelo não serve', () => {
  assert.deepEqual(findTemplate(tree('.github/PULL_REQUEST_TEMPLATE/a.md', '.github/PULL_REQUEST_TEMPLATE/b.md')), { file: '.github/PULL_REQUEST_TEMPLATE', problem: 'há 2 modelos em .github/PULL_REQUEST_TEMPLATE, e quem escolhe é você' });
  const problem = (text: string | Buffer): string | undefined => (readTemplate('a.md', Buffer.from(text)) as { problem?: string } | undefined)?.problem;
  for (const text of ['## A\n<!-- b\n', '<!-- a --> <!-- b', '<!-- a --> <!-- b\nc -->\n', '- [ ] a\n  <!-- say\n-->\n- [ ] b\n', '<div>\n<!-- a\n\n-->\n']) assert.equal(problem(text), 'ele abre um comentário e não o fecha', text);
  for (const text of ['```\na', '~~~\n```\n', '1. ```sh\n   npm start\n```\n\n## Checklist\n', '-\n  ```sh\n  npm test\n```\n\n## Testing\n', '- - -\n  ```sh\n  npm test\n', '1.\tRun\n\n   ```sh\n\n## Testing\n', '- a\n\n```\nb\n']) assert.equal(problem(text), 'ele abre um bloco de código e não o fecha', text);
  for (const text of ['<details>\n## Testing\n', '<!-- a\nb --><details>\n', '<details open><summary>a</summary>\n<details>\n</details>\n']) assert.equal(problem(text), 'ele abre um <details> e não o fecha', text);
  for (const text of ['- ```js\n  a\n  ```\n', '1. ```\n   a\n     ```\n', 'Use `<!--` para comentar\n', 'Use `<details>`\n', '<details>\na\n</details>\n', '<details>\n<!-- a\nb --></details>\n', '- ```js\n  a\n', '1. a\n\n\t```\n\tb\n\t```\n2. c\n', '1. a\n   - ```\n     b\n     ```\n   - c\n', '- - a\nb\nc\n    ```\n    d\n    ```\n', '- a\n```\nb\n```\n', '- - -\n\n  ```sh\n  npm test\n```\n', '## A <!-- b\n', 'a <!-- b\n\n## C\n', 'a <!-- b\nc -->\n', '<br>\n```\na\n\nb\n']) assert.equal(problem(text), undefined, text);
  for (const text of ['<!-- a -->', '```\na\n````\n', '~~~\n```\n~~~', 'a --> b', '`` ` ``']) assert.equal(problem(text), undefined, text);
  assert.equal(problem(Buffer.from([0x61, 0xff])), 'ele não é um texto');
  assert.equal(problem('a\0b'), 'ele não é um texto');
  assert.equal(problem('é'.repeat(20_000)), undefined);
  assert.equal(problem('é'.repeat(20_001)), 'ele passa de 20 mil letras');
  assert.equal(readTemplate('a.md', Buffer.from(' \n')), undefined, 'um arquivo vazio é como não ter modelo');
});

test('R15, R19: a entrega grava o texto do PR e o status diz onde ele está e o que falta', async (t) => {
  const world = new HabitWorld(t);
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const file = world.runPath(id, 'pr.md');
  const text = read(file);
  assert.ok(text.startsWith(`## Summary\n\n<!-- What does this PR change and why? -->\n\n${ENGLISH.changes}\n\n## Changes\n\n- \`src/total.mjs\`\n\n## <!--`), text);
  assert.ok(text.endsWith(`Generated with [Ovenbird](https://github.com/mrpaiva/ovenbird): written by AI agents in run \`${id}\`, from a request that a person approved.\n`));
  assert.doesNotMatch(text, /US\$|provador|barato/);
  assert.match(read(world.runPath(id, 'entrega.md')), /US\$ .* estimados a preço de API/, 'o relatório da pessoa continua inteiro');
  assert.equal(status.delivery.pull_text, sha256(text));
  const lines = (): string[] => world.lines(id).filter((line) => /pr\.md/.test(line));
  assert.deepEqual(lines(), [`texto do PR: ${file}`, 'para você completar em pr.md: 6 caixas; partes que não preenchi: Screenshots / Notes']);
  world.git('remote', 'add', 'origin', 'https://github.com/ana/loja.git');
  assert.deepEqual(world.cli('publish', id).out.split('\n').filter((line) => /pr\.md/.test(line)), lines());
  fs.appendFileSync(file, 'x');
  assert.deepEqual(lines(), [`texto do PR: ${file}`], 'quem já mudou o arquivo sabe o que completou');
});

test('R18: um modelo que não serve avisa no check, na aprovação e na entrega, e o texto sai sem ele', async (t) => {
  const world = new HabitWorld(t, { files: { '.github/pull_request_template.md': '## Summary\n<!-- say what\n' } }, english({ branch: 'x' }));
  const warning = 'aviso: não usei o modelo de PR .github/pull_request_template.md: ele abre um comentário e não o fecha';
  const { warnings, lines } = world.check();
  assert.deepEqual([warnings, lines[3]], [[warning], 'texto do PR: em inglês, sem modelo']);
  const id = world.run();
  await world.settled(id);
  const shown = world.lines(id);
  assert.equal(shown[shown.indexOf('texto do PR: em inglês, sem modelo') + 1], warning);
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.ok(world.lines(id).includes(warning));
  assert.ok(read(world.runPath(id, 'pr.md')).startsWith('## What changed\n\n'));
});

test('R17: o modelo é o do commit de partida, e não o que a mudança deixou', async (t) => {
  const change = `fs.writeFileSync('.github/pull_request_template.md', '## Hidden\\n');`;
  const world = new HabitWorld(t, { script: { tester: [proof()], implementer: [`${change} ${done()}`], reviewer: [review()] }, project: { review: true } });
  const { id } = await world.through();
  assert.ok(read(world.runPath(id, 'pr.md')).startsWith('## Summary\n'));
});
