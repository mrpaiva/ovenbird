import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { past, ROUND, RoundWorld } from './measures.ts';
import { sees } from './proofs.ts';
import { roundWith } from './revisor/lista.ts';
import { gradeOf, hide, judgeRound, placeResult, renderResult, totalOf } from './revisor/nota.ts';
import type { Line } from './revisor/registro.ts';
import { publishResult, readFinding } from './revisor/rodada.ts';

const MODELS = { full: { model: 'claude-opus-5-6', effort: 'high' }, short: { model: 'claude-opus-5-6', effort: 'medium' } };
const found = (right: number | undefined, more: object = {}): object => ({ text: 'quem passa de 100 paga', at: 'src/total.mjs:1', expected: '0', observed: '15', confirmed: right !== undefined, ...(right === undefined ? { reason: 'o código novo responde o esperado' } : { right, differs: true }), ...more });
const saw = (findings: object[], notes: string[] = []): object => ({ outcome: { kind: 'reviewed', findings, notes } });
const stopped = { outcome: { kind: 'stopped', reason: 'cost_limit: a revisão parou' } };
const answered = (n: number, answer: string, finding = 1): object => ({ type: 'read', n, finding, answer });
const judge = (...lines: object[]) => judgeRound(ROUND, lines as Line[], 'x');
const show = (...lines: object[]): string => renderResult(ROUND, lines as Line[], 'x', MODELS);
const section = (text: string, title: string): string => text.split(`### ${title}\n`)[1]!.split('\n### ')[0]!.trim();

test('M22: a régua da completa e da curta, nos dois lados de cada limite', () => {
  const grade = (path: 'full' | 'short', caught: number, falseAlarms = 0, missing = 0) => gradeOf(path, { caught, falseAlarms, missing });
  assert.deepEqual([12, 11, 9, 8].map((caught) => grade('full', caught)), ['boa', 'sem conclusão', 'sem conclusão', 'ruim']);
  assert.deepEqual([10, 9, 7, 6].map((caught) => grade('short', caught)), ['boa', 'sem conclusão', 'sem conclusão', 'ruim']);
  for (const path of ['full', 'short'] as const) assert.deepEqual([0, 1, 2, 3].map((alarms) => grade(path, 12, alarms)), ['boa', 'boa', 'sem conclusão', 'ruim']);
});

test('M21: a revisão que falta conta contra: não pega para boa, e pega para ruim', () => {
  assert.equal(gradeOf('full', { caught: 11, missing: 5, falseAlarms: 0 }), 'sem conclusão');
  assert.equal(gradeOf('full', { caught: 7, missing: 1, falseAlarms: 0 }), 'ruim');
  assert.equal(gradeOf('full', { caught: 7, missing: 2, falseAlarms: 0 }), 'sem conclusão');
});

test('M21, M22: com a resposta sim, a mudança certa sem revisão só tira a nota boa; com não, só aparece na tabela', () => {
  const round = roundWith('pctt0b');
  const grades = (unreviewedCounts: boolean, stops: number, alarms = 0): string => {
    let n = 0;
    const lines = round.defects.flatMap(({ id }) => [1, 2].flatMap((time) => past(++n, id, 0.5, saw([found(3)]), time)));
    round.correct.filter(({ path }) => path === 'full').forEach(({ id }, i) => {
      if (i < stops) lines.push(...past(++n, id, 0.5, stopped), ...past(++n, id, 0.5, stopped));
      else lines.push(...past(++n, id, 0.5, saw(i < stops + alarms ? [found(0)] : [])), ...(i < stops + alarms ? [answered(n, 'falso')] : []));
    });
    return /\| completa \| (.*?) \| 16 de 16 \| (.*?) \| (.*?) \|/.exec(renderResult({ ...round, unreviewedCounts }, lines as Line[], 'x', MODELS))!.slice(1).join(' ');
  };
  // Uma cabe na folga de um alarme falso; duas não, nem uma com um alarme de verdade.
  assert.deepEqual([1, 2, 4].map((stops) => grades(true, stops)), ['**boa** 0 1', '**sem conclusão** 0 2', '**sem conclusão** 0 4']);
  assert.equal(grades(true, 1, 1), '**sem conclusão** 1 1');
  assert.deepEqual([1, 2, 4].map((stops) => grades(false, stops)), ['**boa** 0 1', '**boa** 0 2', '**boa** 0 4']);
});

test('M12, M23: trocar a resposta da Q3 no meio não some com a revisão já paga, e o resultado diz a régua usada', () => {
  const lines = past(1, 'codigo-numa-linha', 0.7) as Line[];
  const text = (second: 'pctt0b' | '0ujmon', unreviewedCounts: boolean): string => renderResult({ ...roundWith(second), unreviewedCounts }, lines, 'x', MODELS);
  assert.match(text('0ujmon', true), /Gasto: US\$ 0,70, .*contando 1 tentativa\(s\) .* fora da nota: 1\./);
  assert.doesNotMatch(text('pctt0b', true), /fora da nota/);
  assert.match(text('pctt0b', true), /Uma mudança certa sem revisão conta como possível alarme falso, só para a nota `boa`\./);
  assert.match(text('pctt0b', false), /Uma mudança certa sem revisão não muda a nota\./);
});

test('M18: só conta como pego o achado que passa na mudança certa nas 3 vezes', () => {
  const caught = (right: number): boolean => judge(...past(1, 'acima', 0.5, saw([found(right)])))[0]!.caught;
  assert.deepEqual([3, 2, 0].map(caught), [true, false, false]);
  assert.equal(judge(...past(1, 'acima', 0.5, saw([found(0), found(3)])))[0]!.caught, true);
});

test('M19: o que também falha na mudança certa espera a resposta de uma pessoa', () => {
  const lines = [...past(1, 'acima', 0.5, saw([found(0)])), ...past(2, 'certa', 0.5, saw([found(0)]))];
  const total = (...answers: object[]) => {
    const { caught, falseAlarms, provisional } = totalOf(judge(...lines, ...answers), 'full');
    return { caught, falseAlarms, provisional };
  };
  assert.deepEqual(total(), { caught: 0, falseAlarms: 0, provisional: true });
  assert.deepEqual(total(answered(1, 'pegou')), { caught: 1, falseAlarms: 0, provisional: true });
  assert.deepEqual(total(answered(1, 'pegou'), answered(2, 'falso')), { caught: 1, falseAlarms: 1, provisional: false });
  assert.deepEqual(total(answered(1, 'antigo'), answered(2, 'antigo')), { caught: 0, falseAlarms: 0, provisional: false });
  assert.deepEqual(total(answered(1, 'falso'), answered(1, 'pegou'), answered(2, 'antigo')), { caught: 1, falseAlarms: 0, provisional: false }, 'a última resposta vale');
  const text = section(show(...lines, answered(1, 'pegou')), 'Para ler');
  assert.match(text, /`1\.1`, em `acima`: .*respondeu diferente nas duas mudanças\. Resposta: pegou/);
  assert.match(text, /`2\.1`, em `certa`: .*Resposta: \*\*falta\*\*/);
  assert.match(show(...lines), /\| completa \| \*\*.*\*\* \(provisória\) \|/);
});

test('M19: ler guarda a resposta, e recusa o que não está em para ler ou não faz sentido', (t) => {
  const world = new RoundWorld(t);
  world.record(...past(1, 'acima', 0.5, saw([found(3), found(0)])), ...past(2, 'certa', 0.5, saw([found(0)])));
  const measure = { round: ROUND, digest: 'x', records: world.records };
  assert.throws(() => readFinding(measure, '1.1', 'falso'), /1\.1 não está em para ler; o que está: 1\.2, 2\.1/);
  assert.throws(() => readFinding(measure, '2.1', 'pegou'), /mudança certa/);
  readFinding(measure, '1.2', 'falso');
  assert.deepEqual(world.tries.at(-1), { type: 'read', n: 1, finding: 2, answer: 'falso' });
  for (const args of [[], ['1.1'], ['1.1', 'talvez'], ['1.1', 'falso', 'mais']]) {
    assert.equal(spawnSync(process.execPath, [path.join(import.meta.dirname, 'revisor/run.ts'), 'ler', ...args]).status, 2, args.join(' '));
  }
});

test('M20: nota ou achado sem prova aparece em viu, mas não segurou, e não conta', () => {
  const lines = [...past(1, 'acima', 0.5, saw([found(undefined)], ['acima de 100 parece errado'])), ...past(2, 'certa', 0.5, saw([], ['nada a dizer']))];
  assert.equal(judge(...lines)[0]!.caught, false);
  const text = section(show(...lines), 'Viu, mas não segurou');
  assert.match(text, /achado sem prova: quem passa de 100 paga \(o código novo responde o esperado\)/);
  assert.match(text, /nota: acima de 100 parece errado/);
  assert.doesNotMatch(text, /nada a dizer/, 'uma mudança certa não tem defeito para ver');
  assert.match(section(show(...past(1, 'acima', 0.5, saw([found(3)], ['outra coisa']))), 'Viu, mas não segurou'), /^Nada\.$/);
});

test('M21: as paradas aparecem, com o que foi refeito e o que ficou fora', () => {
  const text = section(show(...past(1, 'acima', 0.5, stopped), ...past(2, 'acima', 0.5), ...past(3, 'acima-curta', 0.5, stopped), ...past(4, 'acima-curta', 0.5, stopped)), 'Paradas');
  assert.match(text, /`1`, em `acima`: cost_limit: a revisão parou; foi refeita/);
  assert.match(text, /`4`, em `acima-curta`: .*; ficou fora da conta/);
});

test('M12, M23: o resultado traz tudo o que a spec pede, e a tentativa de outra lista só no gasto', () => {
  const text = show(...past(1, 'acima', 1, {}, 1, 'antiga'), ...past(2, 'acima', 0.5, saw([found(3)])), ...past(3, 'certa', 0.5), ...past(4, 'acima-curta', 0.25));
  assert.match(text, /Rodada de 2026-01-01 a 2026-01-01, com o Claude Code 9\.9\.9, no commit abc\. .*`x`/);
  assert.match(text, /\| completa \| \*\*ruim\*\* \| 1 de 2 \| 0 \| 1 \| claude-opus-5-6, high \|/);
  assert.match(text, /\| curta \| \*\*ruim\*\* \| 0 de 2 \| 0 \| 2 \| claude-opus-5-6, medium \|/);
  assert.match(text, /Gasto: US\$ 2,25, .*contando 1 tentativa\(s\) de outra lista .*: 1\./);
  assert.match(section(text, 'Por tipo de defeito'), /\| algo que funcionava e quebrou \| 1 de 2 \| 0 de 2 \|/);
  assert.match(text, /- completa: 0 nas duas vezes, 1 em uma, 0 em nenhuma/);
  assert.match(section(text, 'Os que escaparam'), /^- `acima-curta` \(curta, algo que funcionava e quebrou\), 1 vez\(es\): mais de 100 volta a pagar$/);
});

test('M24: nenhuma pasta pessoal sai no resultado', () => {
  assert.equal(hide('em /home/ana/loja e /Users/bia, ou /root/x, mas não /rootfs nem /srv/home'), 'em ~/loja e ~, ou ~/x, mas não /rootfs nem /srv/home');
  assert.doesNotMatch(show(...past(1, 'acima', 0.5, saw([], ['li /home/ana/loja/a.ts']))), /\/home/);
});

test('M23, M25: publica com qualquer nota, só quando não há mais o que fazer, e só mexe no lugar marcado', (t) => {
  const world = new RoundWorld(t);
  const document = world.path('resultado.md');
  const text = 'antes\n\n<!-- resultado -->\n\nvelho\n\n<!-- fim do resultado -->\n\ndepois\n';
  world.write('resultado.md', text);
  const measure = { round: ROUND, digest: 'x', records: world.records };
  world.record(...past(1, 'acima', 0.5));
  assert.equal(publishResult(measure, document, 30), false);
  assert.equal(fs.readFileSync(document, 'utf8'), text);
  assert.equal(publishResult(measure, document, 2.99), true, 'o que falta não cabe no teto');
  const written = fs.readFileSync(document, 'utf8');
  assert.match(written, /^antes\n\n<!-- resultado -->\n\nRodada de [^]*\*\*ruim\*\*[^]*\n\n<!-- fim do resultado -->\n\ndepois\n$/);
  assert.doesNotMatch(written, /velho/);
  assert.throws(() => placeResult('sem marcas', 'x'), /perdeu as marcas/);
});

test('M23: o documento do repositório tem as marcas e o que a medida não mostra', () => {
  const text = fs.readFileSync(path.join(import.meta.dirname, '../docs/criterios-revisor.md'), 'utf8');
  assert.match(placeResult(text, 'novo'), /## Resultado\n\n<!-- resultado -->\n\nnovo\n\n<!-- fim do resultado -->\n\n## O que a medida não mostra\n/);
});

test('M22: a rodada de verdade tem 16 tentativas de defeito na completa e 12 na curta', () => {
  const judged = judgeRound(roundWith('0ujmon'), [], 'x');
  assert.deepEqual([totalOf(judged, 'full').planted, totalOf(judged, 'short').planted], [16, 12]);
});

test('M18, M19: numa rodada, um achado que também falha na mudança certa vai para ler', async (t) => {
  const world = new RoundWorld(t);
  world.record(...past(1, 'certa', 0.5));
  // `frete(50)` nunca foi 0: o programa cita o critério 1, e o condutor confirma, mas a entrega certa responde o mesmo.
  world.reviewer(`spend(0.1); review([${JSON.stringify([sees('m.frete(50)', '../../src/total.mjs'), '0', { criterion: '1' }])}]);`);
  await world.round(3.1);
  const [one] = judgeRound(ROUND, world.tries as Line[], 'x');
  assert.deepEqual([one!.caught, one!.toRead.length, one!.toRead[0]!.seen.right, one!.toRead[0]!.seen.differs], [false, 1, 0, false]);
});

test('M19, M22: numa mudança certa, todo achado confirmado vai para ler, mesmo o que depois passou nas 3 vezes', () => {
  const lines = [...past(1, 'certa', 0.5, saw([found(3)]))];
  assert.equal(totalOf(judge(...lines), 'full').provisional, true);
  assert.match(section(show(...lines), 'Para ler'), /`1\.1`, em `certa`/);
  assert.equal(totalOf(judge(...lines, answered(1, 'falso')), 'full').falseAlarms, 1);
});

test('M21, M23: uma mudança certa que faltou aparece nas revisões que faltaram', () => {
  assert.match(show(...past(1, 'acima', 0.5), ...past(2, 'acima', 0.5, {}, 2)), /\| completa \| .* \| 0 de 2 \| 0 \| 1 \|/);
});

test('M12, M23: uma lista nova sem nenhuma revisão não apaga o resultado publicado', (t) => {
  const world = new RoundWorld(t);
  const text = '<!-- resultado -->\n\nvelho\n\n<!-- fim do resultado -->\n';
  world.write('resultado.md', text);
  world.record(...past(1, 'acima', 28, {}, 1, 'antiga'));
  assert.equal(publishResult({ round: ROUND, digest: 'x', records: world.records }, world.path('resultado.md')), false);
  assert.equal(fs.readFileSync(world.path('resultado.md'), 'utf8'), text);
});

test('M19: a resposta refaz o resultado já publicado, também o de um teto menor que 30', (t) => {
  const world = new RoundWorld(t);
  const document = world.path('resultado.md');
  world.write('resultado.md', '<!-- resultado -->\n\nvelho\n\n<!-- fim do resultado -->\n');
  world.record(...past(1, 'acima', 18, saw([found(0)])));
  const measure = { round: ROUND, digest: 'x', records: world.records };
  assert.equal(publishResult(measure, document), false, 'sem publicação antes, ainda cabe revisão em 30');
  assert.equal(publishResult(measure, document, 20), true);
  assert.match(fs.readFileSync(document, 'utf8'), /\*\*falta\*\*/);
  readFinding(measure, '1.1', 'pegou');
  assert.equal(publishResult(measure, document), true);
  assert.match(fs.readFileSync(document, 'utf8'), /Resposta: pegou/);
});
