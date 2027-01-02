import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { PanelProblem, RunPanel } from '../../src/window/index.ts';
import { orderEnvironment, orderFrom, type Order, type Outcome, sendOrder } from '../src/order.ts';
import { flow, person, until, World } from '../../tests/world.ts';
import { REPOSITORY } from './runs.ts';

const ORDER: Order = { run: 'aaaaaa', seen: 2, verb: 'answer', option: 'yes', text: '--seen 9' };
const ORDER_LINE = '{"v":1,"run":"aaaaaa","seen":2,"verb":"answer","option":"yes","text":"--seen 9"}\n';
const ORDER_FILE = path.join(import.meta.dirname, '../src/order.ts');
const RUN_ORDER = path.join(REPOSITORY, 'src/run-order.ts');

let made = 0;

/** Escreve um programa do pedido na pasta do teste, com o corpo dado, e devolve o caminho dele. */
function program(world: World, body: string): string {
  made += 1;
  const file = world.path(`programa-${made}.mjs`);
  fs.writeFileSync(file, body);
  return file;
}

/** Um corpo que escreve estes bytes na saída e sai com `code`. Os bytes vêm em base64, para não haver escape a conferir. */
function raw(bytes: Buffer, code = 0): string {
  return `import { Buffer } from 'node:buffer';\nprocess.stdout.write(Buffer.from(${JSON.stringify(bytes.toString('base64'))}, 'base64'));\nprocess.exitCode = ${code};\n`;
}

/** Um corpo que escreve este texto na saída e sai com `code`. */
const printing = (out: string, code = 0): string => raw(Buffer.from(out), code);

/** Manda o pedido ao programa escrito com o corpo dado, no ambiente dado. */
const send = (world: World, body: string, env: NodeJS.ProcessEnv = world.env, order: Order = ORDER): Promise<Outcome> =>
  sendOrder(process.execPath, program(world, body), env, order);

test('janela, critério 18: o programa recebe o pedido inteiro numa linha, sem argumentos, e a resposta feita sai', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const seen = world.path('visto.json');
  const file = program(world, `
import fs from 'node:fs';
import { text } from 'node:stream/consumers';
const input = await text(process.stdin);
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ input, args: process.argv.length }));
console.log(JSON.stringify({ v: 1, done: true }));
`);
  assert.deepEqual(await sendOrder(process.execPath, file, world.env, ORDER), { done: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(seen, 'utf8')), { input: ORDER_LINE, args: 2 });
});

test('janela, critério 18: uma recusa devolve as linhas como vieram, com acento, espaços, ponto e linha vazia', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const lines = [' a --b ', 'não é ponto.', '', 'c'];
  assert.deepEqual(await send(world, raw(Buffer.from(`${JSON.stringify({ v: 1, refused: lines })}\n`), 1)), { refused: lines });
});

test('janela, critério 18: as duas formas valem com e sem a quebra de linha no fim', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  assert.deepEqual(await send(world, printing('{"v":1,"done":true}')), { done: true });
  assert.deepEqual(await send(world, printing('{"v":1,"done":true}\n')), { done: true });
  assert.deepEqual(await send(world, printing('{"v":1,"refused":["x"]}', 1)), { refused: ['x'] });
  assert.deepEqual(await send(world, printing('{"v":1,"refused":["x"]}\n', 1)), { refused: ['x'] });
});

test('janela, critério 38: o sim que diz a branch que volta a valer é um sim', { timeout: 20_000 }, async (t) => {
  assert.deepEqual(await send(new World(t), printing('{"v":1,"done":true,"kept":"feature/frete"}\n')), { done: true });
});

test('janela, critério 18: a saída de 65.536 bytes passa, e a de 65.537 é ilegível', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  // `{"v":1,"refused":["` e `"]}` e a quebra somam 23 bytes; o resto é x.
  const text = (fill: number): Buffer => Buffer.from(`${JSON.stringify({ v: 1, refused: ['x'.repeat(fill)] })}\n`);
  const fits = text(65_513);
  const over = text(65_514);
  assert.equal(fits.length, 65_536);
  assert.equal(over.length, 65_537);
  assert.deepEqual(await send(world, raw(fits, 1)), { refused: ['x'.repeat(65_513)] });
  assert.deepEqual(await send(world, raw(over, 1)), { unknown: 'a resposta do motor não pôde ser lida' });
});

test('janela, critério 18: o resultado só sai no fim da saída, e não na primeira linha', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const body = `console.log('{"v":1,"done":true}');
await new Promise((resolve) => setTimeout(resolve, 200));
console.log('lixo');
`;
  assert.deepEqual(await send(world, body), { unknown: 'a resposta do motor não pôde ser lida' });
});

test('janela, critério 20: um programa que termina sem resposta diz o motivo, pela regra do leitor', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const cases = [
    ['process.exit(3);\n', 'o programa terminou com o código 3, sem dizer por quê'],
    ["process.kill(process.pid, 'SIGKILL');\n", 'o programa terminou com SIGKILL, sem dizer por quê'],
    ['', 'o programa terminou com o código 0, sem dizer por quê'],
    ['throw new Error("EACCES: sem permissão.");\n', 'EACCES: sem permissão'],
  ] as const;
  const answers = await Promise.all(cases.map(([body]) => send(world, body)));
  assert.deepEqual(answers, cases.map(([, unknown]) => ({ unknown })));
  assert.deepEqual(await sendOrder('/nao/existe/node', program(world, ''), world.env, ORDER), { unknown: 'spawn /nao/existe/node ENOENT' });
});

test('janela, critério 20: sem um Node que abre, a promessa não é recusada e devolve só `unknown`', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const result = await sendOrder('', program(world, ''), world.env, ORDER);
  assert.deepEqual(Object.keys(result), ['unknown']);
});

test('janela, critério 20: uma resposta que não é uma das duas formas é ilegível', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const bodies = [
    printing('oi\n'),
    printing('\n'),
    printing('null'),
    printing('[]'),
    printing('{"v":1,"refused":[]}', 1),
    printing('{"v":1,"refused":[1]}', 1),
    printing('{"v":1,"refused":"x"}', 1),
    printing('{"v":1,"done":false}'),
    printing('{"done":true}'),
    printing('{"v":2,"done":true}'),
    printing('{"v":1,"done":true,"x":1}'),
    printing('{"v":1,"done":true,"kept":1}'),
    printing('{"v":1,"done":true,"kept":"b","x":1}'),
    printing('{"v":1,"done":true,"refused":["x"]}'),
    printing('{"v":1,"done":true}\n{"v":1,"done":true}\n'),
    raw(Buffer.concat([Buffer.from('{"v":1,"refused":["a'), Buffer.from([0xff]), Buffer.from('"]}\n')]), 1),
  ];
  const answers = await Promise.all(bodies.map((body) => send(world, body)));
  assert.deepEqual(answers, bodies.map(() => ({ unknown: 'a resposta do motor não pôde ser lida' })));
});

test('janela, critério 20: o erro é guardado só no fim, e o que ficou é o último', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const body = `process.stderr.write('Error: começo\\n');
for (let i = 0; i < 64; i++) process.stderr.write('x'.repeat(1023) + '\\n');
process.stderr.write('fim\\n');
process.exitCode = 1;
`;
  assert.deepEqual(await send(world, body), { unknown: 'fim' });
});

test('janela, critério 20: um programa que sai sem ler a entrada, com um pedido de 1.000.000 de caracteres, não derruba quem chamou', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const big = { ...ORDER, text: 'a'.repeat(1_000_000) };
  assert.deepEqual(await send(world, 'process.exit(3);\n', world.env, big), { unknown: 'o programa terminou com o código 3, sem dizer por quê' });
});

test('janela, critério 23: quem chamou morre por SIGKILL no grupo, e o programa do pedido já mandado termina sozinho', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const order = program(world, `
import fs from 'node:fs';
import { text } from 'node:stream/consumers';
await text(process.stdin);
fs.writeFileSync(${JSON.stringify(world.path('leu'))}, '');
for (let i = 0; i < 500 && !fs.existsSync(${JSON.stringify(world.path('siga'))}); i++) await new Promise((resolve) => setTimeout(resolve, 20));
if (fs.existsSync(${JSON.stringify(world.path('siga'))})) fs.writeFileSync(${JSON.stringify(world.path('fim'))}, '');
`);
  const caller = world.path('quem-chama.mjs');
  fs.writeFileSync(caller, `import { sendOrder } from ${JSON.stringify(ORDER_FILE)};\nawait sendOrder(process.execPath, ${JSON.stringify(order)}, process.env, ${JSON.stringify(ORDER)});\n`);
  // `detached` faz de quem chama o líder de um grupo novo: o sinal para o grupo não chega ao programa do pedido.
  const child = spawn(process.execPath, [caller], { detached: true, stdio: 'ignore', env: world.env });
  await until(() => fs.existsSync(world.path('leu')));
  const exited = once(child, 'exit');
  process.kill(-(child.pid as number), 'SIGKILL');
  const [, signal] = await exited;
  assert.equal(signal, 'SIGKILL');
  assert.equal(fs.existsSync(world.path('fim')), false);
  fs.writeFileSync(world.path('siga'), '');
  await until(() => fs.existsSync(world.path('fim')));
});

test('janela, critério 24: o ambiente do pedido tira o que o npm e o Electron põem, e deixa o resto', () => {
  const env: NodeJS.ProcessEnv = {
    PATH: '/a/node_modules/.bin:/b:/n/node-gyp-bin:/c/node_modules/.bin/d:/b2', NODE: '/n', COLOR: '0', NODE_OPTIONS: '', npm_command: 'start',
    INIT_CWD: '/a', ELECTRON_X: '1', OVENBIRD_APP_NODE: '/n', CHROME_DESKTOP: 'x', HOME: '/h', EDITOR: 'vi',
  };
  const copy = structuredClone(env);
  const withoutNpm = { ...env };
  delete withoutNpm.npm_command;
  const first = orderEnvironment(env);
  assert.deepEqual(Object.keys(first).sort(), ['EDITOR', 'HOME', 'PATH']);
  assert.equal(first.PATH, '/b:/c/node_modules/.bin/d:/b2');
  assert.deepEqual(Object.keys(orderEnvironment(withoutNpm)).sort(), ['COLOR', 'EDITOR', 'HOME', 'NODE', 'PATH']);
  assert.deepEqual(env, copy);
});

test('janela, critério 24: as variáveis parecidas ficam, e o PATH sai por pasta, com a ordem e as repetidas', () => {
  const kept = orderEnvironment({
    NODES: '1', npmx: '1', NPM_TOKEN: 't', OVENBIRD_X: '1', CHROME_DEVEL_SANDBOX: '1', npm_command: 'start', NODE: '/n', COLOR: '0',
  });
  assert.deepEqual(Object.keys(kept).sort(), ['CHROME_DEVEL_SANDBOX', 'NODES', 'NPM_TOKEN', 'OVENBIRD_X', 'npmx']);
  assert.deepEqual(orderEnvironment({ HOME: '/h' }), { HOME: '/h' });
  const path = '/b:/b::/x/meu-node-gyp-bin:/x/node_modules/.bin/:/c/node_modules/.bin/d:/x/node-gyp-bin/:/b';
  const env = { PATH: path };
  assert.equal(orderEnvironment(env).PATH, '/b:/b::/x/meu-node-gyp-bin:/c/node_modules/.bin/d:/b');
  assert.equal(env.PATH, path);
});

test('janela, critério 24: um programa do pedido recebe exatamente o ambiente que `orderEnvironment` devolve', { timeout: 20_000 }, async (t) => {
  const world = new World(t);
  const seen = world.path('ambiente.json');
  const file = program(world, `
import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.env));
console.log('{"v":1,"done":true}');
`);
  const env = { ...world.env, npm_command: 'start', NODE_OPTIONS: '--no-warnings', INIT_CWD: '/a' };
  assert.deepEqual(await sendOrder(process.execPath, file, env, ORDER), { done: true });
  const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.deepEqual(got, orderEnvironment(env));
  assert.equal(got.HOME, world.home);
  assert.equal('NODE_OPTIONS' in got, false);
});

test('janela, critérios 18 e 20: o motor de verdade recusa um número velho com as frases dele, e o certo leva a execução a delivered', { timeout: 20_000 }, async (t) => {
  const world = new World(t).write({ flow: flow('ask', { ask: person({ yes: 'delivered', no: 'cancelled' }) }) });
  const id = world.run();
  await until(() => world.status(id).state === 'waiting');
  const old = await sendOrder(process.execPath, RUN_ORDER, world.env, { run: id, seen: 1, verb: 'answer', option: 'yes' });
  assert.deepEqual(old, {
    refused: [`a execução ${id} mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado`, `veja de novo: ovenbird status ${id}`],
  });
  assert.equal(world.events(id).length, 2);
  assert.deepEqual(await sendOrder(process.execPath, RUN_ORDER, world.env, { run: id, seen: 2, verb: 'answer', option: 'yes' }), { done: true });
  assert.equal((await world.settled(id)).state, 'delivered');
});

// Janela, critério 17: a mensagem que a página recebeu, e o pedido que ela manda de volta.
const STOP = {
  act: 'approve',
  question: 'Aprova este caso?',
  since: '2026-01-01T11:00:00.000Z',
  ago: '1 h',
  options: [{ verdict: 'approved_short', title: 'Curto', help: 'h' }, { verdict: 'approved', title: 'Completo' }],
  paths: { chosen: 'short', locked: false, line: 'l', why: 'w' },
};
const MESSAGE = {
  v: 1, type: 'run', at: '2026-01-01T12:00:00.000Z', run: 'aaaaaa', seen: 9, project: 'loja', title: 'Frete', chips: [], steps: [],
  heading: 'Aprovar', intro: 'i', stop: STOP,
};
const SHOWN = MESSAGE as unknown as RunPanel;
const ASKED = { run: 'aaaaaa', seen: 9, verb: 'answer', option: 'approved' };
/** A mensagem com uma troca. Com `act` que o tipo do motor não tem, a conversão passa por `unknown`, como em `SHOWN`. */
const shownWith = (change: object): RunPanel => ({ ...MESSAGE, stop: { ...STOP, ...change } }) as unknown as RunPanel;
/** O pedido, lido como o de uma resposta. */
const answerFrom = (asked: unknown, shown: RunPanel): { option?: string; text?: string } | undefined => orderFrom(asked, shown) as { option?: string; text?: string } | undefined;
/** A página pode mandar a mensagem como vier, e `orderFrom` recebe qualquer coisa. */
const asShown = (value: unknown): RunPanel | PanelProblem | undefined => value as RunPanel | PanelProblem | undefined;

test('janela, critério 17: o pedido que cabe na última mensagem sai num objeto novo, só com os campos conferidos', () => {
  const before = structuredClone({ ASKED, SHOWN });
  const plain = orderFrom(ASKED, SHOWN);
  assert.deepEqual(plain, { run: 'aaaaaa', seen: 9, verb: 'answer', option: 'approved' });
  assert.notEqual(plain, ASKED);
  assert.equal('text' in (plain as object), false, 'sem texto, o objeto não traz o campo');
  for (const { verdict } of STOP.options) assert.equal(answerFrom({ ...ASKED, option: verdict }, SHOWN)?.option, verdict, verdict);
  assert.deepEqual(orderFrom({ ...ASKED, text: 'oi' }, SHOWN), { run: 'aaaaaa', seen: 9, verb: 'answer', option: 'approved', text: 'oi' });
  assert.deepEqual(orderFrom({ ...ASKED, text: '' }, SHOWN), { run: 'aaaaaa', seen: 9, verb: 'answer', option: 'approved', text: '' });
  const undef = orderFrom({ ...ASKED, text: undefined }, SHOWN);
  assert.deepEqual(undef, plain);
  assert.equal('text' in (undef as object), false, 'text igual a undefined não sai');
  assert.equal(answerFrom({ ...ASKED, text: 'a'.repeat(10_000) }, SHOWN)?.text?.length, 10_000);
  assert.equal(answerFrom({ ...ASKED, text: '🐦'.repeat(5_000) }, SHOWN)?.text?.length, 10_000);
  assert.deepEqual(orderFrom(ASKED, shownWith({ act: 'answer' })), plain);
  assert.deepEqual({ ASKED, SHOWN }, before, 'o pedido e a mensagem não mudam');
});

test('janela, critério 17: o pedido que não cabe não devolve nada, sem lançar erro', () => {
  const askedBad: [string, unknown][] = [
    ['nulo', null], ['indefinido', undefined], ['texto', 'approved'], ['número', 1], ['lista', []],
    ['execução outra', { ...ASKED, run: 'bbbbbb' }], ['execução ausente', { ...ASKED, run: undefined }],
    ['número velho', { ...ASKED, seen: 8 }], ['número texto', { ...ASKED, seen: '9' }], ['número ausente', { ...ASKED, seen: undefined }],
    ['verbo cancelar', { ...ASKED, verb: 'cancel' }], ['verbo retomar', { ...ASKED, verb: 'resume' }], ['verbo ausente', { ...ASKED, verb: undefined }],
    ['resposta cancelar', { ...ASKED, option: 'cancel' }], ['resposta herdada', { ...ASKED, option: 'toString' }],
    ['resposta numa lista', { ...ASKED, option: ['approved'] }], ['resposta ausente', { ...ASKED, option: undefined }],
    ['texto número', { ...ASKED, text: 1 }], ['texto nulo', { ...ASKED, text: null }], ['texto numa lista', { ...ASKED, text: ['oi'] }],
    ['texto de 10.001', { ...ASKED, text: 'a'.repeat(10_001) }], ['texto de 10.001 emoji', { ...ASKED, text: '🐦'.repeat(5_000) + 'a' }],
    ['chave extra', { ...ASKED, extra: 'x' }], ['chave extra indefinida', { ...ASKED, extra: undefined }], ['versão', { ...ASKED, v: 1 }],
  ];
  for (const [name, asked] of askedBad) assert.equal(orderFrom(asked, SHOWN), undefined, name);

  const shownBad: [string, RunPanel | PanelProblem | undefined][] = [
    ['sem mensagem', undefined],
    ['problema simples', asShown({ v: 1, type: 'problem', text: 't' })],
    ['problema com os campos da execução', asShown({ v: 1, type: 'problem', text: 't', run: 'aaaaaa', seen: 9, stop: STOP })],
    ['sem caixa', asShown({ ...MESSAGE, stop: undefined })],
    ['caixa de retomar', shownWith({ act: 'resume' })],
    ['caixa que só o terminal resolve', shownWith({ act: 'terminal' })],
    ['caixa sem respostas', shownWith({ options: [] })],
    ['caixa sem o campo de respostas', shownWith({ options: undefined })],
  ];
  for (const [name, shown] of shownBad) assert.equal(orderFrom(ASKED, shown), undefined, name);
  assert.equal(orderFrom(null, asShown(MESSAGE)), undefined, 'pedido nulo com a mensagem boa');
});

test('janela, critérios 17 e 34: o pedido de retomar só cabe na caixa que retoma, sem resposta nem texto', () => {
  const resume = shownWith({ act: 'resume', options: undefined, resume: { label: 'Retomar', line: 'l' } });
  const asked = { run: 'aaaaaa', seen: 9, verb: 'resume' };
  const made = orderFrom(asked, resume);
  assert.deepEqual(made, asked);
  assert.notEqual(made, asked);
  const bad: [string, unknown, RunPanel][] = [
    ['com resposta', { ...asked, option: 'approved' }, resume], ['com resposta indefinida', { ...asked, option: undefined }, resume],
    ['com texto', { ...asked, text: 'oi' }, resume], ['com texto vazio', { ...asked, text: '' }, resume], ['com outro campo', { ...asked, now: true }, resume],
    ['execução outra', { ...asked, run: 'bbbbbb' }, resume], ['número velho', { ...asked, seen: 8 }, resume],
    ['cancelar, sem a confirmação na caixa', { ...asked, verb: 'cancel' }, resume], ['uma resposta na caixa que retoma', ASKED, resume],
    ['numa aprovação', asked, SHOWN], ['numa pergunta', asked, shownWith({ act: 'answer' })], ['no que só o terminal resolve', asked, shownWith({ act: 'terminal' })],
  ];
  for (const [name, one, shown] of bad) assert.equal(orderFrom(one, shown), undefined, name);
});

test('janela, critérios 17 e 37: o pedido de cancelar cabe em toda caixa que traz a confirmação, e só nela, sem resposta nem texto', () => {
  const cancel = { title: 't', line: 'l', button: 'b' };
  const asked = { run: 'aaaaaa', seen: 9, verb: 'cancel' };
  const resume = { label: 'Retomar', line: 'l' };
  for (const change of [{}, { act: 'answer' }, { act: 'resume', options: undefined, resume }, { act: 'terminal', options: undefined }]) {
    assert.deepEqual(orderFrom(asked, shownWith({ ...change, cancel })), asked);
    assert.equal(orderFrom(asked, shownWith(change)), undefined, 'sem a confirmação');
  }
  const shown = shownWith({ cancel });
  for (const bad of [{ option: 'approved' }, { option: undefined }, { text: '' }, { seen: 8 }, { run: 'bbbbbb' }, { kept: 'x' }]) assert.equal(orderFrom({ ...asked, ...bad }, shown), undefined, JSON.stringify(bad));
});
