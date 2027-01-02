import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { agentArgs, answerTool } from '../src/agent/claude.ts';
import { COMMAND_SECONDS, serveCommands } from '../src/agent/commands.ts';
import { commandBox, writeBoxFiles } from '../src/system/sandbox.ts';
import { until, World } from './world.ts';

// Os testes com `processo` no nome abrem a caixa de verdade, e por isso não rodam dentro de outra caixa.
// Os outros não abrem caixa: `box` lança um erro, e a resposta de `answer` não depende dela.

type Result = { isError?: boolean; content?: { text?: string }[]; tools?: { name: string; inputSchema?: unknown }[] };
type Arrived = { id: number; result: Result };
type Setup = { box?: () => string[]; answer?: boolean; seconds?: number };

const ANSWERED = 'Resposta recebida. Pode encerrar.';
const NO_TEXT = 'falta o texto do comando em command';
const NO_BOX = 'não consegui rodar o comando: sem caixa';

/** Um cliente: manda linhas JSON-RPC e guarda cada resposta na ordem em que chegou. */
function connect(socketPath: string) {
  const socket = net.connect(socketPath);
  const arrived: Arrived[] = [];
  let rest = '';
  let last = 0;
  socket.on('error', () => {}).setEncoding('utf8').on('data', (part: string) => {
    const lines = (rest + part).split('\n');
    rest = lines.pop()!;
    for (const line of lines) arrived.push(JSON.parse(line) as Arrived);
  });
  const newId = (): number => ++last;
  const line = (id: number, method: string, params: object): string => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
  const wait = async (id: number): Promise<Result> => {
    await until(() => arrived.some((reply) => reply.id === id));
    return arrived.find((reply) => reply.id === id)!.result;
  };
  const send = (method: string, params: object): number => {
    const id = newId();
    socket.write(line(id, method, params));
    return id;
  };
  const pedir = (method: string, params: object): Promise<Result> => wait(send(method, params));
  const chamar = async (name: string, args: unknown): Promise<[boolean, string | undefined]> => {
    const result = await pedir('tools/call', { name, arguments: args });
    return [Boolean(result.isError), result.content?.[0]?.text];
  };
  return { socket, arrived, newId, line, wait, send, pedir, chamar, responder: (x: unknown) => chamar('answer', x) };
}

/** Atende com a opção `answer` (a não ser que `answer: false`), e um cliente ligado a ele. */
async function serve(t: TestContext, setup: Setup = {}, world = new World(t)) {
  const commands = await serveCommands({
    socketPath: world.path('s'), logPath: world.path('log'), lockPath: world.path('lock'),
    box: setup.box ?? (() => { throw new Error('sem caixa'); }),
    ...(setup.answer === false ? {} : { answer: answerTool('implementer') }),
    ...(setup.seconds === undefined ? {} : { seconds: setup.seconds }),
  });
  t.after(() => commands.close());
  const client = connect(world.path('s'));
  t.after(() => client.socket.destroy());
  return { commands, ...client };
}

/** Atende com a caixa de verdade, numa pasta de trabalho com um `.git` vazio. */
async function boxed(t: TestContext, setup: Setup = {}) {
  const world = new World(t);
  const box = world.path('box');
  const work = world.path('work');
  writeBoxFiles(box);
  fs.mkdirSync(work);
  fs.writeFileSync(path.join(work, '.git'), '');
  const served = await serve(t, { ...setup, box: () => commandBox({ boxDir: box, work: { dir: work, locked: [] } }) }, world);
  return { ...served, work };
}

const ANSWER_DONE = { answer: { verdict: 'done', summary: 'feito' } };

// Critério 1: a ferramenta `answer` é oferecida com a opção, e só `run` sem ela.

test('issue 171, parte B, critério 1: com a opção, as ferramentas são run e answer, e o formato de answer é o do implementer', async (t) => {
  const { pedir } = await serve(t);
  const tools = (await pedir('tools/list', {})).tools ?? [];
  assert.deepEqual(tools.map(({ name }) => name), ['run', 'answer']);
  const args = agentArgs({ worker: 'implementer', model: 'm', effort: 'medium', usd: 1, session: 's', resume: false });
  const offered = tools.find(({ name }) => name === 'answer');
  assert.deepEqual(offered?.inputSchema, JSON.parse(args[args.indexOf('--json-schema') + 1]!));
});

test('issue 171, parte B, critério 1: sem a opção, só run é oferecida, igual à run com a opção', async (t) => {
  const withOption = (await (await serve(t)).pedir('tools/list', {})).tools ?? [];
  const without = (await (await serve(t, { answer: false })).pedir('tools/list', {})).tools ?? [];
  assert.deepEqual(without.map(({ name }) => name), ['run']);
  assert.deepEqual(without[0], withOption[0]);
});

test('issue 171, parte B, critério 1: sem a opção, answer é tratada como antes: sem texto, erro; com comando, vai à fila', async (t) => {
  const { chamar } = await serve(t, { answer: false });
  assert.deepEqual(await chamar('answer', ANSWER_DONE), [true, NO_TEXT]);
  assert.deepEqual(await chamar('answer', { command: 'true' }), [true, NO_BOX]);
});

// Critério 2: uma resposta que vale é aceita, na hora, sem erro.

test('issue 171, parte B, critério 2: uma resposta que vale recebe o texto de aceite, sem erro', async (t) => {
  const { responder } = await serve(t);
  assert.deepEqual(await responder(ANSWER_DONE), [false, ANSWERED]);
  assert.deepEqual(await responder({ answer: { verdict: 'contradiction', summary: 'x', stop: { reason: 'missing', tried: ['li o ticket'] } } }), [false, ANSWERED]);
  assert.deepEqual(await responder({ answer: { verdict: 'blocked', summary: 'x', stop: { tried: ['rodei os testes'] } } }), [false, ANSWERED]);
});

test('issue 171, parte B, critério 2: done sem summary também vale', async (t) => {
  const { responder } = await serve(t);
  assert.deepEqual(await responder({ answer: { verdict: 'done' } }), [false, ANSWERED]);
});

test('issue 171, parte B, critério 2: a resposta é conferida com 100 comandos esperando, e não entra na conta', async (t) => {
  const { socket, arrived, newId, line, wait } = await serve(t);
  const queued = Array.from({ length: 100 }, () => line(newId(), 'tools/call', { name: 'run', arguments: { command: 'true' } })).join('');
  const tooMany = newId();
  const ok = newId();
  // Numa escrita só: o condutor lê tudo antes de o primeiro da fila terminar.
  socket.write(queued + line(tooMany, 'tools/call', { name: 'run', arguments: { command: 'true' } }) + line(ok, 'tools/call', { name: 'answer', arguments: ANSWER_DONE }));
  await wait(ok);
  const first = arrived.slice(0, 2).map(({ id, result }) => [id, result.isError, result.content?.[0]?.text]);
  assert.deepEqual(first, [
    [tooMany, true, 'há 100 comandos esperando; espere um terminar'],
    [ok, false, ANSWERED],
  ]);
});

test('issue 171, parte B, critério 2: answerTool confere pelo papel, e um revisor não aceita o veredito de implementer', () => {
  const reviewer = answerTool('reviewer');
  assert.equal(reviewer.check({ answer: { verdict: 'reviewed', summary: 'x', findings: [] } }), undefined);
  assert.ok(reviewer.check(ANSWER_DONE)?.startsWith('veredito "done"; o papel reviewer responde '));
});

// Critério 3: uma resposta que não vale devolve o motivo, e o atendimento segue.

test('issue 171, parte B, critério 3: uma resposta que não vale devolve o motivo, e a seguinte que vale é aceita', async (t) => {
  const { responder } = await serve(t);
  const seen = [
    await responder({ answer: { verdict: 'reviewed', summary: 'x', findings: [] } }),
    await responder({ answer: { verdict: 'no_change', summary: 'x' } }),
    await responder({ answer: { verdict: 'blocked', summary: 'x', stop: { tried: [] } } }),
    await responder({ answer: { verdict: 'blocked', summary: 'x' } }),
    await responder({}),
    await responder(undefined),
    await responder(ANSWER_DONE),
  ];
  assert.deepEqual(seen, [
    [true, 'veredito "reviewed"; o papel implementer responde done, contradiction, blocked'],
    [true, 'veredito "no_change"; o papel implementer responde done, contradiction, blocked'],
    [true, 'blocked não diz o que já foi tentado (stop.tried)'],
    [true, 'blocked não diz o que já foi tentado (stop.tried)'],
    [true, 'a resposta não traz um veredito: vazia'],
    [true, 'a resposta não traz um veredito: vazia'],
    [false, ANSWERED],
  ]);
});

test('issue 171, parte B, critério 3: contradiction com um motivo fora da lista diz quais valem', async (t) => {
  const { responder } = await serve(t);
  const [isError, text] = await responder({ answer: { verdict: 'contradiction', summary: 'x', stop: { reason: 'grande', tried: ['li'] } } });
  assert.equal(isError, true);
  assert.ok(text?.startsWith('motivo "grande" em stop.reason; contradiction só vale por um destes: suspicious, '), text);
});

test('issue 171, parte B, critério 3: contradiction sem motivo diz que o motivo falta', async (t) => {
  const { responder } = await serve(t);
  const [isError, text] = await responder({ answer: { verdict: 'contradiction', summary: 'x', stop: { tried: ['li'] } } });
  assert.equal(isError, true);
  assert.ok(text?.startsWith('motivo ausente em stop.reason; contradiction só vale por um destes: '), text);
});

test('issue 171, parte B, critério 3: o motivo que volta ao agente tem no máximo 2.000 caracteres', async (t) => {
  const { responder } = await serve(t);
  const [isError, text] = await responder({ answer: { verdict: 'a'.repeat(900_000), summary: 'x' } });
  assert.deepEqual([isError, text?.length, text?.startsWith('veredito "aaa')], [true, 2000, true]);
});

test('issue 171, parte B, critério 3: uma resposta muito aninhada vira erro, e o condutor segue atendendo', async (t) => {
  const { socket, newId, wait, responder } = await serve(t);
  // Um JSON de 400 mil colchetes cabe no limite do pedido; a conferência não pode derrubar o condutor.
  const nested = '['.repeat(200_000) + ']'.repeat(200_000);
  const id = newId();
  socket.write(`{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"answer","arguments":{"answer":{"verdict":${nested}}}}}\n`);
  const result = await wait(id);
  assert.equal(result.isError, true);
  assert.ok(result.content?.[0]?.text?.startsWith('não consegui conferir a resposta: '), result.content?.[0]?.text);
  assert.deepEqual(await responder(ANSWER_DONE), [false, ANSWERED]);
});

// Critério 4: `run` continua como antes, com e sem a opção.

for (const answer of [true, false]) {
  test(`issue 171, parte B, critério 4: run com comando em branco recebe o erro, ${answer ? 'com' : 'sem'} a opção`, async (t) => {
    const { chamar } = await serve(t, { answer });
    assert.deepEqual(await chamar('run', { command: ' ' }), [true, NO_TEXT]);
  });
}

// Critério 5: listed() diz se o programa já pediu a lista de ferramentas.

for (const answer of [true, false]) {
  test(`issue 171, parte B, critério 5: listed() só vira verdadeiro depois de tools/list, ${answer ? 'com' : 'sem'} a opção`, async (t) => {
    const { commands, pedir, chamar } = await serve(t, { answer });
    const seen = [commands.listed()];
    await pedir('initialize', { protocolVersion: '2025-06-18' });
    seen.push(commands.listed());
    await chamar('run', { command: ' ' });
    seen.push(commands.listed());
    await pedir('tools/list', {});
    seen.push(commands.listed());
    assert.deepEqual(seen, [false, false, false, true]);
  });
}

// Testes `processo`: abrem a caixa de verdade.

test('issue 171, parte B, critério 2, processo: a resposta que vale chega antes de um comando que roda, e não o interrompe', async (t) => {
  const { chamar, send, wait, arrived, work } = await boxed(t);
  const command = send('tools/call', { name: 'run', arguments: { command: 'cd /work; touch comecou; sleep 2; echo fim' } });
  await until(() => fs.existsSync(path.join(work, 'comecou')));
  const answer = send('tools/call', { name: 'answer', arguments: ANSWER_DONE });
  await wait(answer);
  assert.deepEqual(arrived.map(({ id }) => id), [answer]);
  const text = (await wait(command)).content?.[0]?.text;
  assert.ok(text?.startsWith('código de saída: 0'), text);
  assert.ok(text?.includes('fim'), text);
  assert.deepEqual(arrived.map(({ id }) => id), [answer, command]);
  assert.deepEqual(await chamar('answer', ANSWER_DONE), [false, ANSWERED]);
});

for (const answer of [true, false]) {
  test(`issue 171, parte B, critério 4, processo: dois comandos na mesma escrita rodam um depois do outro, ${answer ? 'com' : 'sem'} a opção`, async (t) => {
    const { socket, newId, line, wait, work } = await boxed(t, { answer });
    const [first, second] = [newId(), newId()];
    socket.write(
      line(first, 'tools/call', { name: 'run', arguments: { command: 'cd /work; echo a >> ordem; sleep 0.4; echo b >> ordem' } }) +
      line(second, 'tools/call', { name: 'run', arguments: { command: 'cd /work; echo c >> ordem' } }),
    );
    await wait(first);
    await wait(second);
    assert.equal(fs.readFileSync(path.join(work, 'ordem'), 'utf8'), 'a\nb\nc\n');
  });

  test(`issue 171, parte B, critério 4, processo: a caixa não tem rede, ${answer ? 'com' : 'sem'} a opção`, async (t) => {
    const { chamar } = await boxed(t, { answer });
    const [, text] = await chamar('run', { command: '(exec 3<>/dev/tcp/1.1.1.1/80) 2>&1' });
    assert.ok(text?.includes('Network is unreachable'), text);
  });

  test(`issue 171, parte B, critério 4, processo: um comando que passa do prazo é encerrado, ${answer ? 'com' : 'sem'} a opção`, async (t) => {
    assert.equal(COMMAND_SECONDS, 600);
    const { chamar } = await boxed(t, { answer, seconds: 1 });
    const [, text] = await chamar('run', { command: 'sleep 30' });
    assert.ok(text?.startsWith('encerrado: passou de 1 segundos'), text);
  });
}

// Critério 2, processo: a resposta não fica guardada enquanto um comando espera. Mede a memória depois do `gc`.

for (const answer of [true, false]) {
  test(`issue 171, parte B, critério 2, processo: a resposta não fica guardada enquanto um comando espera, ${answer ? 'com' : 'sem'} a opção`, async (t) => {
    setFlagsFromString('--expose-gc');
    const clean = runInNewContext('gc') as () => void;
    const heapMB = (): number => {
      clean();
      return process.memoryUsage().heapUsed / 1024 ** 2;
    };
    const { socket, newId, line, pedir } = await boxed(t, { answer });
    socket.write(line(newId(), 'tools/call', { name: 'run', arguments: { command: 'sleep 60' } }));
    const before = heapMB();
    const extra = `[${'{},'.repeat(330_000)}{}]`;
    for (let i = 0; i < 10; i++) {
      const id = newId();
      // Com a opção: cinco comandos e cinco respostas; sem ela, dez pedidos de `answer` que vão à fila.
      const isRun = answer && i % 2 === 0;
      const args = isRun ? '{"command":"true"}' : `{"command":"true","answer":${extra}}`;
      socket.write(`{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"${isRun ? 'run' : 'answer'}","arguments":${args}}}\n`);
    }
    await pedir('tools/list', {});
    const grew = heapMB() - before;
    assert.ok(grew < 60, `dez pedidos grandes guardam ${Math.round(grew)} MB`);
  });
}
