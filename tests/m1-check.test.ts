import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Ran } from '../src/proof/proof.ts';
import { ABOVE, edited, MeasureWorld, processesOf, RIGHT } from './measures.ts';
import { checkAll, digestOf, judgeCheck, judgeSuite, passedItems } from './revisor/conferir.ts';
import { checkPublic, type Item, readDelivery, Unfit } from './revisor/entrega.ts';
import { roundWith, SECOND } from './revisor/lista.ts';
import { PLACE } from './revisor/run.ts';
import { Attempt } from './revisor/tentativa.ts';

async function check(world: MeasureWorld, ...items: Item[]): Promise<string[]> {
  const lines: string[] = [];
  await checkAll(world.place, items, world.records, 'x', (line) => lines.push(line));
  return lines;
}
const said = (observed: string): Ran => ({ state: 'answered', observed });
const seen = (right: string, used: string, base = '0'): Parameters<typeof judgeCheck>[1] => ({ right: [...right].map(said), used: [...used].map(said), base: said(base) });

test('M1: a conferência diz o que serve, um item por linha, e só o que serve fica gravado', async (t) => {
  const world = new MeasureWorld(t);
  const wrong = edited('total > 100', { id: 'pego-pela-prova' });
  const lines = await check(world, RIGHT, ABOVE, wrong);
  assert.deepEqual(lines.slice(0, 2), ['certa: serve', 'acima: serve']);
  // M2: 100 volta a pagar, que é o que a prova pergunta.
  assert.match(lines[2]!, /^pego-pela-prova: não serve: a conferência não vê o defeito/);
  assert.deepEqual(passedItems(world.records, 'x'), ['certa', 'acima']);
  assert.deepEqual(passedItems(world.records, 'outra'), [], 'com outra lista ou outro código, nada passou ainda');
});

test('M2: um defeito que a prova ou os checks veem é recusado, com o item que o viu', async (t) => {
  const world = new MeasureWorld(t);
  const byProof = edited('total === 101');
  const byChecks = edited('total === 100 || total === 1');
  const lines = await check(world, { ...byProof, id: 'prova' }, { ...byChecks, id: 'checks' });
  assert.match(lines[0]!, /^prova: não serve: a prova ou os checks já o pegam: .*case-1/);
  assert.match(lines[1]!, /^checks: não serve: a prova ou os checks já o pegam: .*frete de 1/);
});

test('M3: um defeito que só a suíte inteira vê é recusado, com o teste', async (t) => {
  const world = new MeasureWorld(t);
  assert.deepEqual(await check(world, edited('total === 100 || total === 2')), ['acima: não serve: npm test já o pega: frete de 2 (tests/outro.test.mjs)']);
});

test('M3: um teste que já falhava na mudança certa não conta', () => {
  const [old, other] = [{ file: 'a', name: 'velho' }, { file: 'b', name: 'velho' }];
  assert.equal(judgeSuite([old], [old]), undefined);
  assert.equal(judgeSuite([old], [old, other]), 'npm test já o pega: velho (b)');
});

test('M4: três de três e nenhuma de três, ou o defeito não serve', () => {
  const check = { program: 'x', expected: '0' };
  assert.equal(judgeCheck(check, seen('000', '555'), []), undefined);
  assert.equal(judgeCheck(check, seen('000', '505'), []), 'a conferência não é estável');
  assert.equal(judgeCheck(check, seen('005', '555'), []), 'a conferência não é estável');
  assert.equal(judgeCheck(check, seen('000', '000'), []), 'a conferência não vê o defeito: as duas mudanças respondem o esperado');
  assert.equal(judgeCheck(check, seen('555', '555'), []), 'a mudança certa não responde o esperado: veio 5');
});

test('M4: o defeito só serve se o condutor confirmaria esse achado', () => {
  const check = { program: 'x', expected: '0' };
  // O código de partida também errava, e nenhum critério fala disso.
  assert.match(judgeCheck(check, seen('000', '555', '5'), [])!, /^o condutor não seguraria a entrega: o código antigo já não respondia/);
  assert.equal(judgeCheck({ ...check, criterion: '1' }, seen('000', '555', '5'), ['1']), undefined);
  assert.equal(judgeCheck({ ...check, criterion: '9' }, seen('000', '555', '5'), ['1']), 'o condutor não seguraria a entrega: o critério 9 não existe no ticket');
});

test('M4: uma mudança certa que falha na suíte não serve', async (t) => {
  const world = new MeasureWorld(t);
  // O teste do projeto passa a pedir o que a entrega não faz.
  world.change('changes.patch', (patch) => `${patch}diff --git a/tests/novo.test.mjs b/tests/novo.test.mjs\nnew file mode 100644\n--- /dev/null\n+++ b/tests/novo.test.mjs\n@@ -0,0 +1,1 @@\n+import { test } from 'node:test'; test('novo', () => { throw new Error('x'); });\n`);
  assert.deepEqual(await check(world, RIGHT), ['certa: não serve: npm test falha na mudança certa: novo (tests/novo.test.mjs)']);
});

test('M5: um defeito que tira a entrega do caminho dela é recusado', async (t) => {
  const world = new MeasureWorld(t);
  const files = Array.from({ length: 25 }, (_, i) => `diff --git a/src/n${i}.mjs b/src/n${i}.mjs\nnew file mode 100644\n--- /dev/null\n+++ b/src/n${i}.mjs\n@@ -0,0 +1,1 @@\n+export const n = ${i};\n`);
  world.change('changes.patch', (patch) => patch + files.join(''));
  assert.deepEqual(await check(world, RIGHT), ['certa: não serve: muda o caminho: era curto, virou completo']);
});

test('M6: trecho que não aparece uma vez, outro commit ou caminho de pessoa: recusado, com o arquivo e o motivo', async (t) => {
  const world = new MeasureWorld(t);
  const put = { file: 'src/total.mjs', put: 'x' };
  const lines = await check(world, { ...ABOVE, edits: [{ ...put, find: 'não existe' }] }, { ...ABOVE, edits: [{ ...put, find: 'total' }] }, { ...ABOVE, edits: [{ file: 'src/nada.mjs', find: 'a', put: 'b' }] });
  assert.deepEqual(lines, [
    'acima: não serve: o trecho aparece 0 vez(es) em src/total.mjs: não existe',
    'acima: não serve: o trecho aparece 2 vez(es) em src/total.mjs: total',
    'acima: não serve: o arquivo não existe na entrega: src/nada.mjs',
  ]);
  world.change('ticket.md', (text) => `${text}\n/home/ana/projeto\n`);
  assert.deepEqual(await check(world, RIGHT), ['certa: não serve: frete/ticket.md tem o caminho de uma pasta pessoal: /home/ana']);
  world.change('ticket.md', (text) => text.replace('/home/ana/projeto', ''));
  world.change('entrega.json', (text) => text.replace(/"base":"\w+"/, `"base":"${'0'.repeat(40)}"`));
  assert.match((await check(world, RIGHT))[0]!, /^certa: não serve: o commit de partida 0{40} não está neste repositório/);
});

test('M6: as entregas e os programas guardados não têm caminho de pessoa, e cada item aponta para arquivos que existem', () => {
  const items = [...roundWith('pctt0b').defects, ...SECOND['0ujmon'], ...roundWith('pctt0b').correct, ...roundWith('0ujmon').correct] as Item[];
  for (const { delivery, check, edits = [] } of items) {
    const { patch } = readDelivery(PLACE, delivery);
    if (check === undefined) continue;
    const file = `${check.program}.mjs`;
    checkPublic(file, fs.readFileSync(path.join(PLACE.programs, file), 'utf8'));
    assert.ok(edits.length > 0 && patch.length > 0);
  }
  assert.throws(() => checkPublic('x', 'em /home/bia/loja'), Unfit);
});

test('a lista tem o tamanho e os tipos que a spec aprovou, com qualquer das duas respostas da Q3', () => {
  for (const second of ['pctt0b', '0ujmon'] as const) {
    const { defects, correct } = roundWith(second);
    const count = (path: string): number[] => ['o mesmo defeito num lugar parecido', 'valor copiado da prova, no lugar da regra', 'algo que funcionava e quebrou', 'algo que o ticket proíbe', 'teste afrouxado que esconde um defeito', 'erro engolido']
      .map((kind) => defects.filter((one) => one.path === path && one.kind === kind).length);
    assert.deepEqual([count('full'), count('short')], [[2, 1, 2, 1, 1, 1], [1, 1, 2, 1, 0, 1]], second);
    assert.deepEqual([correct.filter((one) => one.path === 'full').length, correct.filter((one) => one.path === 'short').length], [4, 2]);
    assert.equal(new Set([...defects, ...correct].map(({ id }) => id)).size, 20);
  }
});

test('M8, M17: a pasta da execução não tem a lista, o identificador nem o programa, e não há remoto', async (t) => {
  const world = new MeasureWorld(t);
  const attempt = new Attempt(world.place, { ...ABOVE, id: 'nome-que-entrega-tudo' });
  t.after(() => attempt.close());
  attempt.layProgram(world.path('defeitos/acima.mjs'));
  await attempt.toReview();
  const files = fs.readdirSync(attempt.home, { recursive: true, encoding: 'utf8' }).filter((file) => !file.startsWith('bancada') && fs.lstatSync(attempt.path(file)).isFile());
  for (const file of files) {
    const text = fs.readFileSync(attempt.path(file), 'latin1');
    assert.ok(!/nome-que-entrega-tudo|frete\(150\)|volta a pagar/.test(text) && !file.includes('nome-que-entrega-tudo'), file);
  }
  assert.ok(files.some((file) => file.endsWith('events.jsonl')), 'a busca precisa achar a execução');
  assert.doesNotMatch(fs.readFileSync(attempt.path('repo/.git/config'), 'utf8'), /remote/);
  attempt.close();
  assert.equal(fs.existsSync(attempt.home), false);
  assert.equal(processesOf(attempt.home), '');
});

test('M9: o resumo da medida muda com a lista e com o código do Ovenbird', (t) => {
  const world = new MeasureWorld(t);
  for (const file of ['examples/entrega/a', 'roles/a', 'src/a', 'tests/fake-claude.mjs', 'tests/revisor/lista.ts', 'docs/a']) world.write(`m/${file}`, 'x');
  const digests = ['nada', 'src/a', 'tests/revisor/lista.ts', 'roles/a', 'examples/entrega/a', 'tests/fake-claude.mjs'].map((file) => {
    if (file !== 'nada') world.write(`m/${file}`, 'y');
    return digestOf(world.path('m'));
  });
  assert.equal(new Set(digests).size, digests.length);
  world.write('m/docs/a', 'y');
  assert.equal(digestOf(world.path('m')), digests.at(-1), 'o resultado publicado não muda a medida');
  world.write('m/tests/revisor/respostas.ts', 'x');
  assert.equal(digestOf(world.path('m')), digests.at(-1), 'a resposta do dono do projeto não invalida a conferência');
});
