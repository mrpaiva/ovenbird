import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { RunEvent } from '../src/run/journal.ts';
import { computeState, type RunState } from '../src/run/state.ts';
import type { Flow } from '../src/run/flow.ts';
import { until, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const RUN = 'aaaaaa';
const WAVE = { id: 'abc123', name: 'n', part: '46' };
const ONDA = 'esta execução é da onda n; use ovenbird wave';
const MAQUINA = 'slots.agent precisa ser um inteiro de 1 a 10, e é 0';

const FLOW = {
  version: 1,
  flow: 'f',
  start: 'pergunta',
  steps: {
    pergunta: { kind: 'person', question: 'Segue?', next: { sim: 'faz', cancel: 'cancelled' } },
    faz: { kind: 'script', command: ['true'], next: { done: 'delivered' } },
  },
};

const ASKED = [{ type: 'asked', step: 'pergunta', question: 'Segue?', options: ['sim', 'cancel'] }];
const ANSWERED = [{ type: 'answered', step: 'pergunta', verdict: 'sim', text: '' }];
const STARTED = [{ type: 'step_started', step: 'faz', visit: 1, interrupted: false }];

/** As situações da execução da onda: em pergunta, entregue, falhada e com o condutor vivo (`alive`). */
const SITUATIONS: [string, object[], boolean][] = [
  ['em pergunta', ASKED, false],
  ['entregue', [...ASKED, ...ANSWERED, ...STARTED, { type: 'step_finished', step: 'faz', verdict: 'done' }, { type: 'ended', state: 'delivered' }], false],
  ['falhada', [...ASKED, ...ANSWERED, ...STARTED, { type: 'failed', step: 'faz', reason: 'exit', detail: 'x' }], false],
  ['com o condutor vivo', [...ASKED, ...ANSWERED, ...STARTED], true],
];

/** Os comandos que mudam uma execução, com os argumentos que a pessoa usaria. */
const MOVES: string[][] = [
  ['answer', RUN, 'sim'],
  ['answer', RUN, 'nada', '--seen', '9'],
  ['resume', RUN],
  ['resume', RUN, '--seen', '9'],
  ['resume', RUN, '--now'],
  ['cancel', RUN],
  ['reprove', RUN],
  ['publish', RUN],
  ['publish', RUN, 'loja/repo'],
];

/** Escreve à mão a execução `id`, como o registro de um motor: a pasta, o projeto, o fluxo e os eventos. */
function writeRun(world: World, id: string, events: object[], wave?: object): void {
  const dir = world.runPath(id);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ticket.md'), '# T\n\nx\n');
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: '/x/repo', flow: '/x/flow.json' }) + '\n');
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(FLOW) + '\n');
  const created = { type: 'run_created', project: 'loja', flow: 'f', ...(wave === undefined ? {} : { wave }) };
  const all = [created, ...events].map((body, i) => ({ v: 1, seq: i + 1, at: `2026-12-30T10:00:0${i + 1}.000Z`, ...body }));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), all.map((event) => JSON.stringify(event) + '\n').join(''));
}

/** Prende a trava da execução com um `flock` vivo, como um condutor que trabalha. O `World` faz a limpeza. */
async function prender(world: World, id: string): Promise<void> {
  const lock = world.runPath(id, 'lock');
  spawn('flock', ['-o', lock, 'sleep', '60'], { env: world.env, stdio: 'ignore' });
  await until(() => spawnSync('flock', ['-n', lock, 'true'], { env: world.env }).status !== 0);
}

/** Um mundo com a execução `aaaaaa`, com a onda `wave` (ou sem ela), e com o condutor vivo se `alive`. */
async function mundo(t: TestContext, events: object[], wave: object | undefined, alive = false): Promise<World> {
  const world = new World(t);
  writeRun(world, RUN, events, wave);
  if (alive) await prender(world, RUN);
  return world;
}

/** A máquina com um agente só de 0 vaga: `requireMachine` recusa. */
function maquinaErrada(world: World): string {
  const file = world.path('.config', 'ovenbird', 'machine.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"version":1,"slots":{"agent":0}}\n');
  return file;
}

function listar(dir: string, sub = ''): string[] {
  return fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(sub, entry.name);
    return entry.isDirectory() ? [`${rel}/`, ...listar(dir, rel)] : [rel];
  }).sort();
}

/** O que um comando que recusa não pode mudar: os eventos e a lista de arquivos da pasta da execução. */
function foto(world: World, id = RUN): { events: string; files: string[] } {
  const dir = world.runPath(id);
  return { events: fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8'), files: listar(dir) };
}

function linhasDe(text: string): string[] {
  return text.split('\n');
}

for (const [nome, events, alive] of SITUATIONS) {
  test(`issue 115, parte 7, critério 1: numa execução da onda ${nome}, os comandos que a movem saem com 1, sem gravar nem enviar nada`, async (t) => {
    const world = await mundo(t, events, WAVE, alive);
    for (const args of MOVES) {
      const antes = foto(world);
      const result = world.cli(...args);
      assert.equal(result.code, 1, args.join(' '));
      assert.equal(result.err, `${ONDA}\n`, args.join(' '));
      assert.equal(result.out, '', args.join(' '));
      assert.deepEqual(foto(world), antes, args.join(' '));
    }
  });
}

test('issue 115, parte 7, critério 1: com a máquina errada, a recusa da onda vem antes do erro da máquina', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  maquinaErrada(world);
  for (const args of MOVES) {
    const antes = foto(world);
    const result = world.cli(...args);
    assert.equal(result.code, 1, args.join(' '));
    assert.equal(result.err, `${ONDA}\n`, args.join(' '));
    assert.deepEqual(foto(world), antes, args.join(' '));
  }
});

test('issue 115, parte 7, critério 1: argumentos errados numa execução da onda continuam saindo com 2', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  for (const args of [['answer', RUN], ['resume'], ['cancel'], ['publish', RUN, 'a/b', 'c']]) {
    const result = world.cli(...args);
    assert.equal(result.code, 2, args.join(' '));
    assert.notEqual(result.err, `${ONDA}\n`, args.join(' '));
  }
});

test('issue 115, parte 7, critério 1: o nome da onda sai numa linha só na recusa', async (t) => {
  const world = await mundo(t, ASKED, { ...WAVE, name: 'telas\nde junho' });
  const result = world.cli('answer', RUN, 'sim');
  assert.equal(result.code, 1);
  assert.equal(result.err, 'esta execução é da onda telas de junho; use ovenbird wave\n');
});

test('issue 115, parte 7, critério 1: sem o campo wave, cada comando faz o de hoje', async (t) => {
  const world = await mundo(t, ASKED, undefined);
  const resume = world.cli('resume', RUN);
  assert.equal(resume.code, 1);
  assert.equal(resume.err, 'só dá para retomar uma execução failed ou parada num limite; aaaaaa está waiting\n');
  const now = world.cli('resume', RUN, '--now');
  assert.equal(now.code, 1);
  assert.equal(now.err, 'a execução aaaaaa não espera outra execução\n');
  const reprove = world.cli('reprove', RUN);
  assert.equal(reprove.code, 1);
  assert.equal(reprove.err, 'só dá para refazer a prova de uma entrega; a execução aaaaaa está waiting\n');
  const publish = world.cli('publish', RUN);
  assert.equal(publish.code, 1);
  assert.equal(publish.err, 'só dá para publicar uma entrega; a execução aaaaaa está waiting\n');
  const seen = world.cli('answer', RUN, 'nada', '--seen', '9');
  assert.equal(seen.code, 1);
  assert.match(seen.err, /mudou desde que você a viu/);
});

test('issue 115, parte 7, critério 1: sem o campo wave, cancel cancela e answer cancel encerra a execução', async (t) => {
  const cancelWorld = await mundo(t, ASKED, undefined);
  const cancel = cancelWorld.cli('cancel', RUN);
  assert.equal(cancel.code, 0, cancel.err);
  assert.equal(cancel.out.trim(), 'a execução aaaaaa foi cancelada');

  const answerWorld = await mundo(t, ASKED, undefined);
  const answer = answerWorld.cli('answer', RUN, 'cancel');
  assert.equal(answer.code, 0, answer.err);
  assert.equal(answerWorld.events(RUN).at(-1)?.type, 'answered');
  assert.equal((await answerWorld.settled(RUN)).state, 'cancelled');
});

/** Uma execução sem `wave`, uma que não existe e uma ilegível, com a máquina errada. */
function mundoDaOrdem(t: TestContext): { world: World; machine: string } {
  const world = new World(t);
  writeRun(world, RUN, ASKED);
  writeRun(world, 'cccccc', []);
  fs.writeFileSync(world.runPath('cccccc', 'events.jsonl'), 'x\n');
  return { world, machine: maquinaErrada(world) };
}

test('issue 115, parte 7, critério 1: com a máquina errada, a ordem dos erros é a de hoje (answer, resume e reprove)', (t) => {
  const { world, machine } = mundoDaOrdem(t);
  for (const id of [RUN, 'bbbbbb', 'cccccc']) {
    for (const args of [['answer', id, 'sim'], ['resume', id], ['resume', id, '--now'], ['reprove', id]]) {
      const result = world.cli(...args);
      assert.equal(result.code, 1, args.join(' '));
      assert.equal(result.err, `${machine}: ${MAQUINA}\n`, args.join(' '));
    }
  }
});

test('issue 115, parte 7, critério 1: com a máquina errada, a ordem dos erros é a de hoje (cancel e publish)', (t) => {
  const { world } = mundoDaOrdem(t);
  const naoExiste = world.cli('cancel', 'bbbbbb');
  assert.equal(naoExiste.code, 1);
  assert.equal(naoExiste.err, 'a execução bbbbbb não existe\n');
  assert.equal(world.cli('publish', 'bbbbbb').err, 'a execução bbbbbb não existe\n');
  for (const args of [['cancel', 'cccccc'], ['publish', 'cccccc']]) {
    const result = world.cli(...args);
    assert.equal(result.code, 1, args.join(' '));
    assert.ok(result.err.startsWith('não consigo ler a execução cccccc: '), args.join(' '));
  }
  const publish = world.cli('publish', RUN);
  assert.equal(publish.code, 1);
  assert.equal(publish.err, 'só dá para publicar uma entrega; a execução aaaaaa está waiting\n');
  const cancel = world.cli('cancel', RUN);
  assert.equal(cancel.code, 0, cancel.err);
  assert.equal(cancel.out.trim(), 'a execução aaaaaa foi cancelada');
});

test('issue 115, parte 7, critério 1: review numa entrega da onda continua valendo', async (t) => {
  const world = await mundo(t, [...ASKED, ...ANSWERED, ...STARTED, { type: 'step_finished', step: 'faz', verdict: 'done' }, { type: 'ended', state: 'delivered' }], WAVE);
  const result = world.cli('review', RUN, 'aceitaria', 'bom');
  assert.equal(result.code, 0, result.err);
  assert.equal(world.events(RUN).at(-1)?.type, 'reviewed');
});

test('issue 115, parte 7, critério 1: as funções de src/control recusam a execução da onda sem passar pelo comando', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  const control = JSON.stringify(path.join(ROOT, 'src', 'control', 'control.ts'));
  const file = world.path('programa.mjs');
  fs.writeFileSync(file, `import fs from 'node:fs';
import * as control from ${control};
const tenta = async (fn) => {
  try {
    await fn();
    return 'passou';
  } catch (erro) {
    return erro.message;
  }
};
const lista = [];
lista.push(await tenta(() => control.answerRun('aaaaaa', 'sim', { seen: '9' })));
lista.push(await tenta(() => control.resumeRun('aaaaaa', { seen: '9' })));
lista.push(await tenta(() => control.resumeNow('aaaaaa', { seen: '9' })));
lista.push(await tenta(() => control.cancelRun('aaaaaa', { seen: '9' })));
lista.push(await tenta(() => control.reproveRun('aaaaaa')));
lista.push(await tenta(async () => control.previewPublish('aaaaaa')));
lista.push(await tenta(() => control.publishDelivery('aaaaaa', 'loja/repo')));
fs.writeFileSync('lista.json', JSON.stringify(lista));
`);
  world.program = file;
  const antes = foto(world);
  const result = world.cli();
  assert.equal(result.code, 0, result.err);
  const lista = JSON.parse(fs.readFileSync(world.path('lista.json'), 'utf8'));
  assert.deepEqual(lista, Array(7).fill(ONDA));
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 7, critério 1: o pedido da janela numa execução da onda é recusado, e nada é gravado', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  const antes = foto(world);
  for (const pedido of [{ verb: 'answer', option: 'sim' }, { verb: 'resume' }, { verb: 'cancel' }]) {
    const { status, stdout } = spawnSync(process.execPath, [path.join(ROOT, 'src', 'run-order.ts')], {
      cwd: world.home, env: world.env, encoding: 'utf8', input: JSON.stringify({ v: 1, run: RUN, seen: 2, ...pedido }),
    });
    assert.equal(status, 1, pedido.verb);
    assert.deepEqual(JSON.parse(stdout), { v: 1, refused: [ONDA] });
  }
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 7, critério 2: status de uma execução da onda mostra a onda logo depois de estado', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  const linhas = linhasDe(world.cli('status', RUN).out);
  const at = linhas.findIndex((linha) => linha.startsWith('estado:'));
  assert.ok(at >= 0);
  assert.equal(linhas[at + 1], 'onda: n, parte 46');
});

test('issue 115, parte 7, critério 2: status --json traz wave com id, name e part', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  assert.deepEqual(world.status(RUN).wave, WAVE);
});

test('issue 115, parte 7, critério 2: fora da onda, nem a linha nem o campo aparecem', async (t) => {
  const world = await mundo(t, ASKED, undefined);
  assert.ok(!linhasDe(world.cli('status', RUN).out).some((linha) => linha.startsWith('onda:')));
  assert.equal('wave' in world.status(RUN), false);
});

test('issue 115, parte 7, critério 2: a lista do status não muda com a onda', async (t) => {
  const world = await mundo(t, ASKED, WAVE);
  assert.ok(!linhasDe(world.cli('status').out).some((linha) => linha.startsWith('onda:')));
  assert.ok(!world.cli('status', '--json').out.includes('"wave"'));
});

test('issue 115, parte 7, critério 2: nome com quebra de linha sai numa linha só no texto, e íntegro no json', async (t) => {
  const world = await mundo(t, ASKED, { ...WAVE, name: 'telas\nde junho' });
  assert.ok(linhasDe(world.cli('status', RUN).out).includes('onda: telas de junho, parte 46'));
  assert.equal(world.status(RUN).wave.name, 'telas\nde junho');
});

test('issue 115, parte 7, critério 2: parte com quebra de linha sai numa linha só no texto', async (t) => {
  const world = await mundo(t, ASKED, { ...WAVE, part: '46\nb' });
  assert.ok(linhasDe(world.cli('status', RUN).out).includes('onda: n, parte 46 b'));
});

test('issue 115, parte 7, critério 2: a onda vem antes do que a execução aguarda', async (t) => {
  const espera = { type: 'waiting_on', step: 'faz', by: 'ticket', reason: 'after: #25', on: [{ issue: '#25' }] };
  const world = await mundo(t, [...ASKED, ...ANSWERED, espera], WAVE, true);
  const linhas = linhasDe(world.cli('status', RUN).out);
  const at = linhas.indexOf('onda: n, parte 46');
  assert.ok(linhas[at - 1]?.startsWith('estado:'));
  assert.ok(linhas[at + 1]?.startsWith('aguardando:'), linhas.join('\n'));
});

test('issue 115, parte 7, critério 2: computeState copia wave de run_created, e sem ele não há a chave', () => {
  const flow = FLOW as unknown as Flow;
  const eventos = (created: object): RunEvent[] => [created, ...ASKED].map((body, i) => ({ v: 1, seq: i + 1, at: `2026-12-30T10:00:0${i + 1}.000Z`, ...body })) as RunEvent[];
  const com: RunState = computeState(flow, eventos({ type: 'run_created', project: 'loja', flow: 'f', wave: WAVE }));
  assert.deepEqual(com.wave, WAVE);
  const sem: RunState = computeState(flow, eventos({ type: 'run_created', project: 'loja', flow: 'f' }));
  assert.equal(Object.hasOwn(sem, 'wave'), false);
});
