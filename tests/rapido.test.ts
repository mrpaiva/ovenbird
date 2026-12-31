import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { World } from './world.ts';

const ROOT = path.dirname(import.meta.dirname);
const TEMPOS = path.join(ROOT, 'tests', 'tempos');
const LAST = 'Isto não é a suíte inteira. Antes do PR, rode os testes ligados à mudança.';
const out = (slow: number, skipped: number): string => `ficaram de fora: até ${slow} acima de 0,3 s e até ${skipped} que o CI pula, pelos tempos de 2026-12-30`;
const untimed = (count: number): string => `rodaram sem tempo guardado: ${count}. Para medir: npm run test:tempos`;

type Times = Record<string, Record<string, unknown>>;
type Options = { args?: string[]; env?: NodeJS.ProcessEnv; cpus?: string; raw?: string | null; clock?: boolean };
type Output = { code: number | null; out: string; err: string; ran: string[]; world: World };

/**
 * Roda o rápido numa cópia, com testes de brinquedo no lugar dos de verdade. Cada um pode chamar `ran(texto)`, para dizer que rodou.
 * O mundo já vem sem NODE_TEST_CONTEXT; a página do CI é trocada por um arquivo dele (critério 8).
 */
function quick(t: TestContext, files: Record<string, string>, times: Times, { args = [], env = {}, cpus, clock = false, raw = JSON.stringify({ runs: [3, 2, 1], measured: '2026-12-30', tests: times }) }: Options = {}): Output {
  const world = new World(t);
  const dir = world.path('tests', 'tempos');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['rapido.ts', 'reporter.ts', 'tempos.ts']) fs.copyFileSync(path.join(TEMPOS, name), path.join(dir, name));
  if (clock) {
    // Um programa em volta do verdadeiro troca o tempo que o Node mediu pelo que está no nome do teste.
    fs.renameSync(path.join(dir, 'reporter.ts'), path.join(dir, 'verdadeiro.ts'));
    fs.writeFileSync(path.join(dir, 'reporter.ts'), `import * as real from './verdadeiro.ts';
export const timed = (event: any) => real.timed({ ...event, data: { ...event.data, details: { ...event.data.details, duration_ms: Number(event.data.name) } } });
`);
  }
  if (raw !== null) fs.writeFileSync(path.join(dir, 'tempos.json'), raw);
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(world.path('tests', name), `import { describe, test } from 'node:test';\nimport fs from 'node:fs';\nconst ran = (text: string): void => fs.appendFileSync(process.env.HOME + '/ran', text + '\\n');\n${body}`);
  }
  fs.writeFileSync(world.path('ran'), '');
  const command = [process.execPath, path.join(dir, 'rapido.ts'), ...args];
  const [program, ...rest] = cpus === undefined ? command : ['taskset', '--cpu-list', cpus, ...command];
  const { status, stdout, stderr } = spawnSync(program!, rest, { cwd: world.path(), env: { ...world.env, GITHUB_STEP_SUMMARY: world.path('pagina'), ...env }, encoding: 'utf8' });
  return { code: status, out: stdout, err: stderr, ran: fs.readFileSync(world.path('ran'), 'utf8').split('\n').slice(0, -1).sort(), world };
}
/** Um teste que diz que rodou. */
const says = (name: string, more = ''): string => `test(${JSON.stringify(name)}, () => { ran(${JSON.stringify(`${name}${more}`)}); });\n`;

test('teste rápido, critério 16: ficam de fora só os de mais de 300 ms e os que o CI pula', (t) => {
  const { code, ran, out: text } = quick(t, { 'a.test.ts': ['300', '301', 'pulado', 'um'].map((name) => says(name)).join('') }, { 'a.test.ts': { 300: 300, 301: 301, pulado: null, um: 1 } });
  assert.deepEqual([code, ran, text], [0, ['300', 'um'], `rápido: 2 testes passaram\n${out(1, 1)}\n${LAST}\n`]);
});

test('teste rápido, critério 16: o filtro vale pelo nome inteiro e só no arquivo dele', (t) => {
  const { ran } = quick(t, {
    'a.test.ts': says('lento', ' a') + says('lento de novo') + says('mais lento'),
    'b.test.ts': says('lento', ' b'),
  }, { 'a.test.ts': { lento: 9000, 'lento de novo': 1, 'mais lento': 1 }, 'b.test.ts': { lento: 1 } });
  assert.deepEqual(ran, ['lento b', 'lento de novo', 'mais lento']);
});

test('teste rápido, critério 16: um nome com sinais ou quebra de linha tira só ele', (t) => {
  const odd = ['com\nquebra', 'a (b) [c] {d}', 'custa $1^2', 'a|b', 'src/cli.ts', 'a.b*c+d?', '\\d', '/x/i'];
  // Cada um destes casaria com o nome acima se ele fosse lido como uma expressão.
  const near = ['com', 'quebra', 'a b c d', 'a', 'b', 'src/cliXts', 'aXbbccd', '5', 'x'];
  const names = [...odd, ...near];
  const { code, ran, out: text } = quick(t, { 'a.test.ts': names.map((name, index) => `test(${JSON.stringify(name)}, () => ran('${index}'));\n`).join('') },
    { 'a.test.ts': Object.fromEntries([...odd.map((name) => [name, 400]), ...near.map((name) => [name, 1])]) });
  assert.deepEqual(ran.map(Number).sort((a, b) => a - b), near.map((_, index) => odd.length + index));
  assert.deepEqual([code, text], [0, `rápido: ${near.length} testes passaram\n${out(odd.length, 0)}\n${LAST}\n`]);
});

test('teste rápido, critério 16: um arquivo que não existe mais não conta entre os de fora', (t) => {
  assert.ok(quick(t, { 'a.test.ts': says('um') }, { 'a.test.ts': { um: 1 }, 'saiu.test.ts': { lento: 9000, pulado: null } }).out.includes(out(0, 0)));
});

test('teste rápido, critério 17: o teste sem tempo roda e é contado, mesmo num arquivo só de lentos ou que ninguém mediu', (t) => {
  const { code, ran, out: text } = quick(t, {
    'a.test.ts': says('lento') + says('novo'), 'b.test.ts': says('constructor'), 'c.test.ts': says('medido'),
  }, { 'a.test.ts': { lento: 9000 }, 'c.test.ts': { medido: 1 } });
  assert.deepEqual([code, ran, text], [0, ['constructor', 'medido', 'novo'], `rápido: 3 testes passaram\n${out(1, 0)}\n${untimed(2)}\n${LAST}\n`]);
});

test('teste rápido, critério 18: muitos arquivos não enchem a tela de avisos do Node', (t) => {
  const names = Array.from({ length: 12 }, (_, index) => `${index}.test.ts`);
  // Com poucas CPUs, nunca haveria mais de 10 abertos, e o teste não poderia falhar.
  const many = `--import=data:text/javascript,${encodeURIComponent('import os from "node:os"; os.availableParallelism = () => 13;')}`;
  const { code, err } = quick(t, Object.fromEntries(names.map((name) => [name, says(name)])), {}, { env: { NODE_OPTIONS: many } });
  assert.deepEqual([code, err], [0, '']);
});

for (const [cpus, most] of [['0', 1], ['0,1', 1], ['0-2', 2]] as const) {
  test(`teste rápido, critério 18: com as CPUs ${cpus}, roda no máximo ${most} por vez`, (t) => {
    const body = "test('um', async () => { ran('entra'); await new Promise((resolve) => setTimeout(resolve, 300)); ran('sai'); });\n";
    const { code, world } = quick(t, Object.fromEntries(['a', 'b', 'c', 'd'].map((name) => [`${name}.test.ts`, body])), {}, { cpus });
    let now = 0;
    const together = fs.readFileSync(world.path('ran'), 'utf8').split('\n').slice(0, -1).map((line) => (now += line === 'entra' ? 1 : -1));
    assert.deepEqual([code, together.length, Math.max(...together)], [0, 8, most]);
  });
}

test('teste rápido, critério 18: liga a compilação guardada, na pasta de NODE_COMPILE_CACHE ou na da pessoa', (t) => {
  const file = { 'a.test.ts': "test('um', () => ran(process.env.NODE_COMPILE_CACHE!));\n" };
  const own = quick(t, file, {}, { env: { NODE_COMPILE_CACHE: undefined } });
  const dir = own.world.path('.cache', 'ovenbird', 'compilacao');
  assert.deepEqual(own.ran, [dir]);
  assert.ok(fs.readdirSync(dir, { recursive: true }).length > 1, 'o Node precisa guardar algo ali');
  const given = own.world.path('outra');
  assert.deepEqual(quick(t, file, {}, { env: { NODE_COMPILE_CACHE: given } }).ran, [given]);
});

test('teste rápido, critério 19: o fim conta os pulados, os de fora, os sem tempo e os que passaram de 2 s nesta máquina', (t) => {
  const { code, out: text } = quick(t, {
    'a.test.ts': `${says('um')}test('desligado', { skip: 'motivo' }, () => {});\ntest('demora', () => new Promise((resolve) => setTimeout(resolve, 2050)));\n${says('lento')}`,
  }, { 'a.test.ts': { um: 1, desligado: 1, lento: 301 } });
  assert.deepEqual([code, text], [0, `rápido: 2 testes passaram\npulados ao rodar: 1\n${out(1, 0)}\n${untimed(1)}\npassaram de 2 s nesta máquina: 1\n${LAST}\n`]);
});

test('teste rápido, critério 19: 2.000 ms não passam de 2 s, e 2.000,1 ms passam', (t) => {
  const ends = (name: string): string => quick(t, { 'a.test.ts': says(name) }, { 'a.test.ts': { [name]: 1 } }, { clock: true }).out;
  assert.equal(ends('2000'), `rápido: 1 testes passaram\n${out(0, 0)}\n${LAST}\n`);
  assert.equal(ends('2000.1'), `rápido: 1 testes passaram\n${out(0, 0)}\npassaram de 2 s nesta máquina: 1\n${LAST}\n`);
});

test('teste rápido, critério 20: uma falha aparece com arquivo, nome e erro, e os outros rodam até o fim', (t) => {
  const { code, ran, out: text } = quick(t, {
    'a.test.ts': `test('quebra', () => { throw new Error('de propósito'); });\n${says('depois')}`,
    'b.test.ts': "describe('grupo', () => { test('de dentro', () => { throw new Error('lá dentro'); }); });\n",
    'c.test.ts': "import './nao-existe.mjs';\n",
    'd.test.ts': says('último'),
  }, { 'a.test.ts': { quebra: 1, depois: 1 }, 'd.test.ts': { último: 1 } });
  assert.deepEqual([code, ran], [1, ['depois', 'último']]);
  assert.match(text, /^falhou: a\.test\.ts: quebra\n {4}Error: de propósito\n/m);
  assert.match(text, /^falhou: b\.test\.ts: de dentro\n {4}Error: lá dentro\n/m);
  assert.match(text, /^falhou: c\.test\.ts: o arquivo falhou fora de um teste\n( {4}.*\n)*? {4}.*nao-existe\.mjs/m);
  assert.equal(text.match(/^falhou: /gm)!.length, 3);
  assert.ok(text.endsWith(`\nrápido: 3 falharam, 2 passaram\n${out(0, 0)}\n${LAST}\n`), text);
});

test('teste rápido, critério 20: o que falha fora de um teste aparece com a causa', (t) => {
  const { code, out: text } = quick(t, {
    'solto.test.ts': `${says('um')}Promise.reject(new Error('promessa solta'));\n`,
    'tarde.test.ts': `${says('dois')}setTimeout(() => { throw new Error('tarde demais'); }, 50);\n`,
    'morto.test.ts': "test('três', () => { process.kill(process.pid, 'SIGKILL'); });\n",
    'saiu.test.ts': "test('quatro', () => { process.exit(3); });\n",
    'grupo.test.ts': "import { after } from 'node:test';\ndescribe('grupo', () => { after(() => { throw new Error('na limpeza'); }); test('cinco', () => {}); });\n",
  }, {});
  assert.equal(code, 1);
  for (const [file, name, cause] of [
    ['solto', 'o arquivo falhou fora de um teste', 'promessa solta'], ['tarde', 'o arquivo falhou fora de um teste', 'tarde demais'],
    ['morto', 'o arquivo falhou fora de um teste', 'terminou pelo sinal SIGKILL'], ['saiu', 'o arquivo falhou fora de um teste', 'saiu com 3'],
    ['grupo', 'grupo', 'na limpeza'],
  ]) assert.match(text, new RegExp(`^falhou: ${file}\\.test\\.ts: ${name}\\n( {4}.*\\n)*? {4}.*${cause}`, 'm'));
  assert.equal(text.match(/^falhou: /gm)!.length, 5);
  assert.doesNotMatch(text, /^ {4}(tests|pass|duration_ms) /m);
});

test('teste rápido, critério 21: um teste por fazer não conta como passou nem como falha', (t) => {
  const body = "test('quebra', { todo: true }, () => { throw new Error('ainda não'); });\ntest('passa', { todo: 'depois' }, () => {});\n";
  const todo = 'por fazer (todo), sem contar como passou: 2';
  const alone = quick(t, { 'a.test.ts': body }, { 'a.test.ts': { quebra: 1, passa: 1 } });
  assert.deepEqual([alone.code, alone.out], [1, `nenhum teste rodou\n${todo}\n${out(0, 0)}\n${LAST}\n`]);
  const beside = quick(t, { 'a.test.ts': body + says('um') }, { 'a.test.ts': { quebra: 1, passa: 1, um: 1 } });
  assert.deepEqual([beside.code, beside.out], [0, `rápido: 1 testes passaram\n${todo}\n${out(0, 0)}\n${LAST}\n`]);
});

test('teste rápido, critério 21: quando o filtro tira tudo, nada rodou, e isso é falha', (t) => {
  const { code, ran, out: text } = quick(t, { 'a.test.ts': says('lento'), 'b.test.ts': says('outro') }, { 'a.test.ts': { lento: 301 }, 'b.test.ts': { outro: null } });
  assert.deepEqual([code, ran, text], [1, [], `nenhum teste rodou\n${out(1, 1)}\n${LAST}\n`]);
});

test('teste rápido, critério 21: só pulados também é falha', (t) => {
  const { code, out: text } = quick(t, { 'a.test.ts': "test('desligado', { skip: true }, () => {});\n" }, {});
  assert.deepEqual([code, text], [1, `nenhum teste rodou\npulados ao rodar: 1\n${out(0, 0)}\n${LAST}\n`]);
});

test('teste rápido, critério 21: sem arquivo de teste, ou com o Node recusando rodar, nada rodou', (t) => {
  assert.match(quick(t, {}, {}).out, /^nenhum teste rodou$/m);
  const { code, ran, out: text } = quick(t, { 'a.test.ts': says('um') }, {}, { env: { NODE_TEST_CONTEXT: 'child-v8' } });
  assert.deepEqual([code, ran], [1, []]);
  assert.match(text, /^nenhum teste rodou$/m);
});

test('teste rápido, critério 22: tempos que faltam ou não servem são recusados, sem rodar teste', (t) => {
  const tests = (ms: string): string => `{ "measured": "2026-12-30", "tests": { "a.test.ts": { "um": ${ms} } } }`;
  const wrong = 'em a.test.ts, o tempo de "um" não é um inteiro a partir de 0 nem null';
  for (const [raw, reason] of [
    [null, 'o arquivo não existe'], ['{', undefined], ['[]', 'esperava um objeto com "tests"'], ['{ "tests": {} }', 'falta a data em "measured"'],
    [tests('-1'), wrong], [tests('1.5'), wrong], [tests('"1"'), wrong],
  ] as const) {
    const { code, ran, out: text, err } = quick(t, { 'a.test.ts': says('um') }, {}, { raw });
    assert.deepEqual([code, ran, text], [1, [], '']);
    if (reason === undefined) assert.match(err, /^não li tests\/tempos\/tempos\.json: .+\. Para refazer: npm run test:tempos\n$/);
    else assert.equal(err, `não li tests/tempos/tempos.json: ${reason}. Para refazer: npm run test:tempos\n`);
  }
  assert.equal(quick(t, { 'a.test.ts': says('um') }, {}, { raw: tests('0') }).code, 0);
});

test('teste rápido, critério 22: um argumento é recusado com saída 2, sem rodar teste', (t) => {
  const { code, ran, out: text, err } = quick(t, { 'a.test.ts': says('um') }, {}, { args: ['tests/a.test.ts'] });
  assert.deepEqual([code, ran, text, err], [2, [], '', 'test:rapido não recebe argumentos; para rodar um arquivo: node --test <arquivo>\n']);
});

/** As linhas de uma seção de um documento da raiz do projeto. */
const section = (file: string, title: string): string[] => {
  const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  const start = lines.indexOf(title);
  assert.notEqual(start, -1, `${file} não tem a seção ${title}`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines.slice(start + 1, end === -1 ? undefined : end);
};

test('teste rápido, critérios 23 e 24: o AGENTS.md traz os dois itens da spec, cada um no seu lugar', () => {
  const plan = fs.readFileSync(path.join(ROOT, '.specs/features/teste-rapido/plan.md'), 'utf8');
  const [cycles, goal, ...more] = [...plan.matchAll(/^ *> (- \*\*.*)$/gm)].map((match) => match[1]);
  assert.match(cycles!, /^- \*\*São dois ciclos/);
  assert.match(goal!, /^- \*\*A meta é até 2 s por teste/);
  assert.deepEqual(more, []);

  assert.equal(section('AGENTS.md', '## Antes de entregar').find((line) => line.startsWith('- ')), cycles);
  assert.ok(section('AGENTS.md', '## Testes').includes(goal!));
});

test('teste rápido, critério 25: package.json, docs/desenvolvimento.md e AGENTS.md usam o mesmo nome', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(scripts['test:rapido'], 'node tests/limitado/run.ts node tests/tempos/rapido.ts');
  assert.equal(scripts['test:tempos'], 'node tests/tempos/atualizar.ts');

  const page = section('docs/desenvolvimento.md', '# Testar o Ovenbird');
  const suite = page.findIndex((line) => line.startsWith('O `npm test` roda a suíte inteira.'));
  assert.match(page.slice(suite).join('\n'), /^.*\n\n- `npm run test:rapido` .*\n- `npm run test:tempos` /);
  assert.match(section('AGENTS.md', '## Antes de entregar').join('\n'), /`npm run test:rapido`/);
});
