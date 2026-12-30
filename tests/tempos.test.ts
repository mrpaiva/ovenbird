import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { TestEvent } from 'node:test/reporters';
import { readReasons, summary, type Timed, timed } from './tempos/reporter.ts';
import { readTimes, type Times } from './tempos/tempos.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const HEAD = 'Tempo dos testes, parte 2: meta de 2 s, aviso acima de 5 s. O aviso não reprova o CI.';
const took = (ms: number | null, name = 'um', file = 'a.test.ts'): Timed => ({ file, name, ms });
const ended = (duration_ms: number, more: object = {}): TestEvent =>
  ({ type: 'test:pass', data: { name: 'um', file: path.join(ROOT, 'tests', 'a.test.ts'), nesting: 0, details: { duration_ms, type: 'test' }, ...more } }) as TestEvent;

const stored = (tests: Times['tests']): Times => ({ runs: [3, 2, 1], measured: '2026-12-30', tests });

/** O que outro passo já tinha escrito na página: o reporter acrescenta, não apaga. */
const BEFORE = 'outro passo\n';

type Output = { code: number | null; out: string; page: string };
type Options = { env?: NodeJS.ProcessEnv; reasons?: string | null; times?: string | null; slowed?: Record<string, number>; reporter?: boolean };

/**
 * Roda testes de brinquedo com o reporter, numa cópia dele ao lado dos motivos e dos tempos do teste.
 * Tira o que faria o Node não rodar nada, e troca a página do CI por um arquivo do teste (critério 8).
 * `slowed` diz quanto cada teste teria demorado, sem esperar de verdade.
 */
function report(t: TestContext, files: Record<string, string>, { env = {}, reasons = '{}', times = JSON.stringify(stored({})), slowed = {}, reporter = true }: Options = {}): Output {
  const world = new World(t);
  for (const name of ['reporter.ts', 'tempos.ts']) fs.copyFileSync(path.join(ROOT, 'tests/tempos', name), world.path(name));
  if (reasons !== null) fs.writeFileSync(world.path('motivos.json'), reasons);
  if (times !== null) fs.writeFileSync(world.path('tempos.json'), times);
  fs.writeFileSync(world.path('lento.mjs'), `import reporter from './reporter.ts';
const slowed = ${JSON.stringify(slowed)};
async function* slow(events) {
  for await (const event of events) {
    if (event.data?.details !== undefined && event.data.name in slowed) event.data.details.duration_ms = slowed[event.data.name];
    yield event;
  }
}
export default async function* (events) {
  yield* reporter(slow(events));
}
`);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(world.path(name), `import { describe, test } from 'node:test';\n${body}`);
  fs.writeFileSync(world.path('pagina'), BEFORE);
  const { NODE_TEST_CONTEXT: _, ...clean } = process.env;
  const { status, stdout } = spawnSync(process.execPath, [
    '--test', '--test-reporter=spec', '--test-reporter-destination=spec.txt',
    ...(reporter ? ['--test-reporter=./lento.mjs', '--test-reporter-destination=stdout'] : []), '*.test.mjs',
  ], { cwd: world.path(), env: { ...clean, PARTE: '2', GITHUB_STEP_SUMMARY: world.path('pagina'), ...env }, encoding: 'utf8' });
  return { code: status, out: stdout, page: fs.readFileSync(world.path('pagina'), 'utf8') };
}
/** O resumo, sem as linhas `tempo`. */
const summaryOf = (out: string): string => out.split('\n').filter((line) => !line.startsWith('tempo ')).join('\n');

test('teste rápido, critério 1: o resumo diz a parte, as contagens e cada teste acima de 5 s, do mais lento para o mais rápido', () => {
  const tests = [
    took(5001, 'quase', 'd8.test.ts'), took(12_300, 'cancela\nno meio', 's5.test.ts'), took(3000), took(1), took(2), took(null, 'pulado'),
  ].map((item, index) => (item.name === 'um' ? { ...item, name: `um ${index}` } : item));
  assert.deepEqual(summary(tests, { 's5.test.ts': { 'cancela\nno meio': 'espera o prazo\nde verdade' } }, '2'), [
    HEAD,
    '2 acima de 5 s, 1 entre 2 e 5 s, 2 até 2 s, 1 pulados',
    '12,3 s  s5.test.ts: cancela no meio',
    '        motivo: espera o prazo de verdade',
    '5,1 s  d8.test.ts: quase',
    '        sem motivo escrito',
  ]);
});

test('teste rápido, critério 1: o limite fica na faixa de baixo', () => {
  const count = (ms: number): string => summary([took(ms)], {}, '2')[1]!;
  assert.equal(count(2000), '0 acima de 5 s, 0 entre 2 e 5 s, 1 até 2 s, 0 pulados');
  assert.equal(count(2001), '0 acima de 5 s, 1 entre 2 e 5 s, 0 até 2 s, 0 pulados');
  assert.equal(count(5000), '0 acima de 5 s, 1 entre 2 e 5 s, 0 até 2 s, 0 pulados');
  assert.equal(count(5001), '1 acima de 5 s, 0 entre 2 e 5 s, 0 até 2 s, 0 pulados');
});

test('teste rápido, critério 1: o tempo é arredondado para cima antes de qualquer conta', () => {
  for (const [given, expected] of [[300.4, 301], [300, 300], [2000.1, 2001], [5000.2, 5001], [0.05, 1]] as const) {
    assert.equal(timed(ended(given))?.ms, expected, `${given} ms`);
  }
});

test('teste rápido, critério 1: o tempo mostrado sobe para o décimo seguinte, e o que já é décimo fica', () => {
  const shown = (ms: number): string => summary([took(ms)], {}, '2')[2]!;
  assert.deepEqual([5001, 5100, 5101, 6000, 59_999].map(shown), ['5,1 s', '5,1 s', '5,2 s', '6,0 s', '60,0 s'].map((time) => `${time}  a.test.ts: um`));
});

test('teste rápido, critério 1: sem PARTE, a primeira linha não diz a parte', () => {
  assert.equal(summary([], {})[0], 'Tempo dos testes: meta de 2 s, aviso acima de 5 s. O aviso não reprova o CI.');
  assert.equal(summary([], {}, '')[0], 'Tempo dos testes: meta de 2 s, aviso acima de 5 s. O aviso não reprova o CI.');
});

test('teste rápido, critério 1: o mesmo texto vai para o registro e, num bloco de código, para a página da rodada', (t) => {
  const { code, out, page } = report(t, { 'a.test.mjs': "test('lento', () => {});\ntest('curto', () => {});\n" }, {
    slowed: { lento: 5000.2, curto: 1 }, reasons: '{ "a.test.mjs": { "lento": "espera o prazo" } }',
  });
  const text = `${HEAD}\n1 acima de 5 s, 0 entre 2 e 5 s, 1 até 2 s, 0 pulados\n5,1 s  a.test.mjs: lento (sem tempo guardado)\n        motivo: espera o prazo\n`;
  assert.deepEqual([code, summaryOf(out), page], [0, text, `${BEFORE}\`\`\`\n${text}\`\`\`\n`]);
});

test('teste rápido, critério 1: sem a página do CI, o resumo sai só no registro', (t) => {
  const { code, out, page } = report(t, { 'a.test.mjs': "test('curto', () => {});\n" }, { slowed: { curto: 1 }, env: { GITHUB_STEP_SUMMARY: '' } });
  assert.deepEqual([code, summaryOf(out), page], [0, `${HEAD}\n0 acima de 5 s, 0 entre 2 e 5 s, 1 até 2 s, 0 pulados\n`, BEFORE]);
});

test('teste rápido, critério 1: um motivo em branco não conta, e um nome como constructor não acha um motivo que ninguém escreveu', () => {
  for (const tests of [[took(6000)], [took(6000, 'constructor')]]) {
    assert.equal(summary(tests, { 'a.test.ts': { um: ' ' } }, '2')[3], '        sem motivo escrito');
  }
});

test('teste rápido, critério 1: toda quebra de linha no nome vira um espaço', () => {
  for (const end of ['\n', '\r', '\r\n']) {
    assert.equal(summary([took(6000, `antes${end}depois`)], {}, '2')[2], '6,0 s  a.test.ts: antes depois', JSON.stringify(end));
  }
});

test('teste rápido, critério 2: sem teste acima de 5 s, o resumo tem só as duas primeiras linhas', () => {
  assert.deepEqual(summary([took(5000), took(1, 'dois'), took(null, 'três')], {}, '2'), [HEAD, '0 acima de 5 s, 1 entre 2 e 5 s, 1 até 2 s, 1 pulados']);
});

test('teste rápido, critério 3: com um teste que falha, o resumo sai do mesmo jeito, e a falha conta pelo tempo dela', (t) => {
  const { code, out } = report(t, { 'a.test.mjs': "test('quebra', () => { throw new Error('de propósito'); });\ntest('passa', () => {});\n" }, { slowed: { quebra: 7000, passa: 1 } });
  assert.deepEqual([code, summaryOf(out)], [1, `${HEAD}\n1 acima de 5 s, 0 entre 2 e 5 s, 1 até 2 s, 0 pulados\n7,0 s  a.test.mjs: quebra (sem tempo guardado)\n        sem motivo escrito\n`]);
});

test('teste rápido, critério 4: motivos que faltam ou não servem viram uma linha do resumo, e a saída continua 0', (t) => {
  for (const [reasons, problem] of [
    [null, /^não li tests\/tempos\/motivos\.json: o arquivo não existe$/],
    ['{', /^não li tests\/tempos\/motivos\.json: .+$/],
    ['null', /^não li tests\/tempos\/motivos\.json: esperava um objeto com os arquivos de teste$/],
  ] as const) {
    const { code, out, page } = report(t, { 'a.test.mjs': "test('lento', () => {});\n" }, { slowed: { lento: 6000 }, reasons });
    const lines = summaryOf(out).trimEnd().split('\n');
    assert.equal(code, 0);
    assert.match(lines[2]!, problem);
    assert.deepEqual(lines.toSpliced(2, 1), [HEAD, '1 acima de 5 s, 0 entre 2 e 5 s, 0 até 2 s, 0 pulados', '6,0 s  a.test.mjs: lento (sem tempo guardado)', '        sem motivo escrito']);
    assert.ok(page.includes(lines[2]!));
  }
});

test('teste rápido, critério 4: tempos que faltam ou não servem viram uma linha do resumo, que segue sem eles, e a saída continua 0', (t) => {
  for (const [times, problem] of [
    [null, /^não li tests\/tempos\/tempos\.json: o arquivo não existe$/],
    ['{', /^não li tests\/tempos\/tempos\.json: .+$/],
    ['{ "measured": "2026-12-30", "tests": { "a.test.mjs": { "lento": 1.5 } } }', /^não li tests\/tempos\/tempos\.json: em a\.test\.mjs, o tempo de "lento" não é um inteiro a partir de 0 nem null$/],
  ] as const) {
    const { code, out, page } = report(t, { 'a.test.mjs': "test('lento', () => {});\n" }, { slowed: { lento: 6000 }, times });
    const lines = summaryOf(out).trimEnd().split('\n');
    assert.equal(code, 0);
    assert.match(lines[2]!, problem);
    assert.deepEqual(lines.toSpliced(2, 1), [HEAD, '1 acima de 5 s, 0 entre 2 e 5 s, 0 até 2 s, 0 pulados', '6,0 s  a.test.mjs: lento', '        sem motivo escrito']);
    assert.ok(page.includes(lines[2]!));
  }
});

test('teste rápido, critério 4: o erro dos motivos diz o arquivo de teste e o nome', () => {
  assert.throws(() => readReasons('[]'), /esperava um objeto com os arquivos de teste/);
  assert.throws(() => readReasons('{ "a.test.ts": "texto" }'), /em a\.test\.ts, esperava um objeto com os nomes dos testes/);
  assert.throws(() => readReasons('{ "a.test.ts": { "um": 3 } }'), /em a\.test\.ts, o motivo de "um" não é um texto/);
  assert.deepEqual(readReasons('{ "a.test.ts": { "um": "espera" } }'), { 'a.test.ts': { um: 'espera' } });
});

test('teste rápido, critério 4: os motivos do repositório têm o formato certo', () => {
  readReasons(fs.readFileSync(path.join(ROOT, 'tests/tempos/motivos.json'), 'utf8'));
});

test('teste rápido, critério 4: uma página que não pode ser escrita vira uma linha do registro, e a saída continua 0', (t) => {
  const { code, out } = report(t, { 'a.test.mjs': "test('curto', () => {});\n" }, { slowed: { curto: 1 }, env: { GITHUB_STEP_SUMMARY: '/nao-existe/pagina' } });
  assert.deepEqual([code, summaryOf(out)], [0, `${HEAD}\n0 acima de 5 s, 0 entre 2 e 5 s, 1 até 2 s, 0 pulados\nnão escrevi o resumo na página: o arquivo não existe\n`]);
});

test('teste rápido, critério 4: com ou sem o reporter, a saída do node --test é a mesma', (t) => {
  for (const [body, expected] of [["test('passa', () => {});\n", 0], ["test('falha', () => { throw new Error('de propósito'); });\n", 1], ["import './nao-existe.mjs';\n", 1]] as const) {
    const codes = [true, false].map((reporter) => report(t, { 'a.test.mjs': body }, { reporter }).code);
    assert.deepEqual(codes, [expected, expected], body);
  }
});

test('teste rápido, critério 5: o resumo termina com cada nome repetido no arquivo e cada teste dentro de outro ou de um grupo, uma vez', (t) => {
  const { code, out } = report(t, {
    'a.test.mjs': "test('dobro', () => {});\ntest('dobro', () => {});\ntest('dobro', () => {});\ntest('pai', async (t) => { await t.test('filho', () => {}); });\ndescribe('grupo', () => { test('no grupo', () => {}); });\n",
    'b.test.mjs': "test('pai', () => {});\n",
  }, { slowed: { pai: 6000 } });
  assert.equal(code, 0);
  assert.deepEqual(summaryOf(out).trimEnd().split('\n').slice(-5), [
    '6,0 s  b.test.mjs: pai (sem tempo guardado)',
    '        sem motivo escrito',
    'o rápido pode deixar de fora sem contar: a.test.mjs: dobro',
    'o rápido pode deixar de fora sem contar: a.test.mjs: filho',
    'o rápido pode deixar de fora sem contar: a.test.mjs: no grupo',
  ]);
});

test('teste rápido, critério 6: o registro tem uma linha por teste, com o pulado e o de dentro marcados, e nenhuma para o grupo ou o arquivo', (t) => {
  const { out } = report(t, {
    'a.test.mjs': "test('com\\nquebra', () => {});\ntest('pulado', { skip: 'motivo' }, () => {});\ntest('pai', async (t) => { await t.test('filho', () => {}); });\ndescribe('grupo', () => { test('no grupo', () => {}); });\n",
    'b.test.mjs': "test('falha', () => { throw new Error('de propósito'); });\n",
    'vazio.test.mjs': '',
    'z.test.mjs': "import './nao-existe.mjs';\n",
  }, { slowed: { 'com\nquebra': 300.4, pai: 2, filho: 1, 'no grupo': 1, falha: 9 } });
  assert.deepEqual(out.split('\n').filter((line) => line.startsWith('tempo ')), [
    'tempo {"file":"a.test.mjs","name":"com\\nquebra","ms":301}',
    'tempo {"file":"a.test.mjs","name":"pulado","ms":null}',
    'tempo {"file":"a.test.mjs","name":"filho","ms":1,"inside":true}',
    'tempo {"file":"a.test.mjs","name":"pai","ms":2}',
    'tempo {"file":"a.test.mjs","name":"no grupo","ms":1,"inside":true}',
    'tempo {"file":"b.test.mjs","name":"falha","ms":9}',
  ]);
  assert.match(out, /^0 acima de 5 s, 0 entre 2 e 5 s, 5 até 2 s, 1 pulados$/m);
});

test('teste rápido, critério 7: cada parte do CI usa o reporter no stdout, ao lado dos que já usava e antes dos arquivos', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const command = /run: >-\n((?: {10}.*\n)+)/.exec(workflow)![1]!.trim().split(/\s+/);
  assert.deepEqual(command, [
    'node', '--test', '--test-shard=${{', 'matrix.parte', '}}/${{', 'strategy.job-total', '}}',
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=./tests/shards/reporter.ts', '--test-reporter-destination="$GITHUB_OUTPUT"',
    '--test-reporter=./tests/tempos/reporter.ts', '--test-reporter-destination=stdout',
    "'tests/*.test.ts'",
  ]);
});

test('teste rápido, critério 8: o ajudante roda os testes e não escreve na página do CI', (t) => {
  const world = new World(t);
  fs.writeFileSync(world.path('ci'), 'resumo de verdade\n');
  const before = { page: process.env.GITHUB_STEP_SUMMARY, context: process.env.NODE_TEST_CONTEXT };
  const put = (name: string, value: string | undefined): void => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  t.after(() => {
    put('GITHUB_STEP_SUMMARY', before.page);
    put('NODE_TEST_CONTEXT', before.context);
  });
  put('GITHUB_STEP_SUMMARY', world.path('ci'));
  put('NODE_TEST_CONTEXT', 'child-v8');
  const { page } = report(t, { 'a.test.mjs': "test('curto', () => {});\n" }, { slowed: { curto: 1 } });
  assert.match(page, /1 até 2 s/);
  assert.equal(fs.readFileSync(world.path('ci'), 'utf8'), 'resumo de verdade\n');
});

test('teste rápido, critério 15: com os tempos guardados, os que só passaram de 5 s nesta rodada vão para um segundo bloco', () => {
  const times = stored({ 'a.test.ts': { sempre: 8900, 'só agora': 3100, 'também só agora': 5000, 'no limite': 5001, pulado: null }, 'outro.test.ts': { novo: 9000 } });
  const tests = [took(5100, 'só agora'), took(12_300, 'sempre'), took(5001, 'no limite'), took(9000, 'também só agora'), took(6000, 'novo'), took(5500, 'pulado'), took(3000, 'meio'), took(1, 'curto')];
  assert.deepEqual(summary(tests, { 'a.test.ts': { sempre: 'espera o prazo', 'só agora': 'não aparece' } }, '2', times), [
    HEAD,
    '6 acima de 5 s, 1 entre 2 e 5 s, 1 até 2 s, 0 pulados',
    '12,3 s  a.test.ts: sempre (menor guardado: 8,9 s)',
    '        motivo: espera o prazo',
    '6,0 s  a.test.ts: novo (sem tempo guardado)',
    '        sem motivo escrito',
    '5,5 s  a.test.ts: pulado (sem tempo guardado)',
    '        sem motivo escrito',
    '5,1 s  a.test.ts: no limite (menor guardado: 5,1 s)',
    '        sem motivo escrito',
    'Só nesta rodada:',
    '9,0 s  a.test.ts: também só agora (menor guardado: 5,0 s)',
    '5,1 s  a.test.ts: só agora (menor guardado: 3,1 s)',
  ]);
});

test('teste rápido, critério 15: sem nenhum só desta rodada, a linha do segundo bloco não aparece', () => {
  assert.deepEqual(summary([took(6000)], {}, '2', stored({ 'a.test.ts': { um: 7000 } })).slice(2), ['6,0 s  a.test.ts: um (menor guardado: 7,0 s)', '        sem motivo escrito']);
});

test('teste rápido, critério 15: o reporter lê os tempos que estão ao lado dele', (t) => {
  const { out } = report(t, { 'a.test.mjs': "test('lento', () => {});\n" }, { slowed: { lento: 6000 }, times: JSON.stringify(stored({ 'a.test.mjs': { lento: 3100 } })) });
  assert.deepEqual(summaryOf(out).trimEnd().split('\n').slice(2), ['Só nesta rodada:', '6,0 s  a.test.mjs: lento (menor guardado: 3,1 s)']);
});

test('teste rápido, critério 15: os tempos do repositório têm o formato certo', () => {
  assert.ok(Object.keys(readTimes(fs.readFileSync(path.join(ROOT, 'tests/tempos/tempos.json'), 'utf8')).tests).length > 0);
});
