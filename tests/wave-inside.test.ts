import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { flow, person, until, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const RUN = 'aaaaaa';
const WAVE = { id: 'abc123', name: 'n', part: '46' };
const ONDA = 'esta execução é da onda n; use ovenbird wave';
const SEM_ONDA = 'a execução aaaaaa não é de uma onda';
const MAQUINA = 'slots.agent precisa ser um inteiro de 1 a 10, e é 0';
const SEEN = /mudou desde que você a viu/;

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
const STARTED = [{ type: 'step_started', step: 'faz', visit: 1, interrupted: false }];

/** O que um programa à parte vê do motor. As funções de apoio só leem o registro; nenhuma lê o relógio: a espera conta voltas. */
function cabecalho(): string {
  const motor = (...parts: string[]): string => JSON.stringify(path.join(ROOT, 'src', ...parts));
  return `import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import * as control from ${motor('control/control.ts')};
import * as store from ${motor('run/store.ts')};

const ONDA = { id: 'abc123', name: 'n', part: '46' };
const lista = [];
const anota = (valor) => {
  lista.push(valor);
  fs.writeFileSync('lista.json', JSON.stringify(lista));
};
const grava = (valor) => fs.writeFileSync('lista.json', JSON.stringify(valor));
const estado = (id) => {
  const run = store.findRun(id);
  return run === undefined ? undefined : store.viewRun(run).state?.status;
};
const visto = (id) => String(store.viewRun(store.findRun(id)).state.lastSeq);
async function espera(id, quer) {
  for (let volta = 0; volta < 400; volta++) {
    if (estado(id) === quer) return;
    await sleep(50);
  }
}
// Devolve a primeira linha do erro, ou nada se a chamada não falhou.
async function tenta(fn) {
  try {
    await fn();
    return null;
  } catch (erro) {
    return erro.message.split('\\n')[0];
  }
}
function tiraUltimo(id) {
  const arquivo = store.findRun(id).events;
  const linhas = fs.readFileSync(arquivo, 'utf8').split('\\n').filter((linha) => linha !== '');
  linhas.pop();
  fs.writeFileSync(arquivo, linhas.map((linha) => linha + '\\n').join(''));
}
`;
}

/** Roda `corpo` como um programa à parte, na pasta do mundo, e devolve o que ele gravou em `lista.json`. */
function programa(world: World, corpo: string): { code: number | null; err: string; lista: any } {
  const file = world.path('programa.mjs');
  fs.writeFileSync(file, cabecalho() + corpo);
  world.program = file;
  const { code, err } = world.cli();
  const arquivo = world.path('lista.json');
  return { code, err, lista: fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, 'utf8')) : undefined };
}

/** Um fluxo que para numa pergunta: `yes` leva a entregue, `no` a cancelada. Sem agente nem script, então o `bwrap` não entra. */
function mundoDaPergunta(t: TestContext): World {
  const world = new World(t);
  world.write({ flow: flow('ask', { ask: person({ yes: 'delivered', no: 'cancelled' }) }) });
  return world;
}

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

/** A máquina com um agente só de 0 vaga: `requireMachine` recusa. Devolve o caminho do arquivo. */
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

/** Os eventos de uma execução, com os campos que o teste lê (`wave`, `by`, `conversation`) tipados como texto. */
function eventos(world: World, id: string): Record<string, any>[] {
  return world.events(id) as Record<string, any>[];
}

// Critério 1: `startRun` grava a onda no `run_created`.

test('issue 115, parte 8, critério 1: startRun com a onda grava wave no run_created, e ele fica depois de a execução parar', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, err, lista } = programa(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'), { wave: ONDA });
anota(id);
await espera(id, 'waiting');
anota(estado(id));
`);
  assert.equal(code, 0, err);
  const [id, status] = lista;
  assert.equal(status, 'waiting');
  assert.deepEqual(eventos(world, id)[0]!.wave, WAVE);
  assert.deepEqual(eventos(world, id).at(-1)?.type, 'asked');
});

test('issue 115, parte 8, critério 1: startRun sem a onda, com {} ou com wave undefined cria run_created sem a chave wave', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, err, lista } = programa(world, `
const ready = await control.prepareRun('project.json', 'ticket.md');
const ids = [control.startRun(ready), control.startRun(ready, {}), control.startRun(ready, { wave: undefined })];
for (const id of ids) await espera(id, 'waiting');
grava(ids);
`);
  assert.equal(code, 0, err);
  assert.equal(lista.length, 3);
  for (const id of lista) {
    assert.equal(Object.hasOwn(eventos(world, id)[0]!, 'wave'), false, id);
  }
});

// Critério 2: com o identificador da onda, as funções fazem o de sempre.

test('issue 115, parte 8, critério 2: answerRun com a onda grava by wave em answered, e a execução chega a delivered', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, err, lista } = programa(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'), { wave: ONDA });
anota(id);
await espera(id, 'waiting');
await control.answerRun(id, 'yes', { text: '', seen: visto(id), conversation: { said: 'sim' }, wave: 'abc123' });
await espera(id, 'delivered');
anota(estado(id));
`);
  assert.equal(code, 0, err);
  const [id, status] = lista;
  assert.equal(status, 'delivered');
  const answered = eventos(world, id).find((event) => event.type === 'answered') as Record<string, unknown>;
  assert.equal(answered.by, 'wave');
  assert.equal(answered.verdict, 'yes');
  assert.deepEqual(answered.conversation, { said: 'sim' });
});

test('issue 115, parte 8, critério 2: a resposta da pessoa, com {} ou com wave undefined, grava answered sem by', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, err, lista } = programa(world, `
const a = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
const b = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(a, 'waiting');
await espera(b, 'waiting');
await control.answerRun(a, 'yes');
await control.answerRun(b, 'yes', { wave: undefined });
await espera(a, 'delivered');
await espera(b, 'delivered');
grava([a, b]);
`);
  assert.equal(code, 0, err);
  for (const id of lista) {
    const answered = eventos(world, id).find((event) => event.type === 'answered') as Record<string, unknown>;
    assert.equal(Object.hasOwn(answered, 'by'), false, id);
  }
});

test('issue 115, parte 8, critério 2: resumeRun com a onda retoma a execução interrompida, e o resumed não leva by', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, err, lista } = programa(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'), { wave: ONDA });
anota(id);
await espera(id, 'waiting');
tiraUltimo(id);
await espera(id, 'failed');
await control.resumeRun(id, { wave: 'abc123' });
await espera(id, 'waiting');
anota(estado(id));
`);
  assert.equal(code, 0, err);
  const [id, status] = lista;
  assert.equal(status, 'waiting');
  const resumed = eventos(world, id).find((event) => event.type === 'resumed') as Record<string, unknown>;
  assert.ok(resumed, 'sem evento resumed');
  assert.equal(Object.hasOwn(resumed, 'by'), false);
});

test('issue 115, parte 8, critério 2: cancelRun com a onda cancela com seen certo e sem ele', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, err, lista } = programa(world, `
const a = control.startRun(await control.prepareRun('project.json', 'ticket.md'), { wave: ONDA });
const b = control.startRun(await control.prepareRun('project.json', 'ticket.md'), { wave: ONDA });
anota([a, b]);
await espera(a, 'waiting');
await espera(b, 'waiting');
anota(await control.cancelRun(a, { wave: 'abc123', seen: visto(a) }));
anota(await control.cancelRun(b, { wave: 'abc123' }));
anota(estado(a));
anota(estado(b));
`);
  assert.equal(code, 0, err);
  const [[a, b], ...resto] = lista;
  assert.deepEqual(resto, [{}, {}, 'cancelled', 'cancelled']);
  for (const id of [a, b]) {
    const last = eventos(world, id).at(-1) as Record<string, unknown>;
    assert.equal(last.type, 'ended', id);
    assert.equal(last.state, 'cancelled', id);
  }
});

test('issue 115, parte 8, critério 2: cancelRun com a onda numa execução rodando espera a trava e encerra depois do pedido', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, STARTED, WAVE);
  const lock = world.runPath(RUN, 'lock');
  // Um condutor que segura a trava até o pedido `cancel` aparecer: prova que o pedido foi deixado e atendido.
  const holder = spawn('flock', ['-o', lock, 'sh', '-c', 'while [ ! -e "$1" ]; do sleep 0.05; done', 'sh', world.runPath(RUN, 'cancel')], { env: world.env, stdio: 'ignore' });
  await until(() => spawnSync('flock', ['-n', lock, 'true'], { env: world.env }).status !== 0);
  const { code, err, lista } = programa(world, `
anota(await control.cancelRun('aaaaaa', { wave: 'abc123' }));
anota(estado('aaaaaa'));
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, [{}, 'cancelled']);
  assert.equal(fs.existsSync(world.runPath(RUN, 'cancel')), true, 'o pedido de cancelamento não foi deixado');
  await until(() => holder.exitCode !== null);
  const last = eventos(world, RUN).at(-1) as Record<string, unknown>;
  assert.equal(last.type, 'ended');
  assert.equal(last.state, 'cancelled');
});

test('issue 115, parte 8, critério 2: com a onda, answerRun recusa seen errado e resposta inexistente, sem gravar', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
anota(await tenta(() => control.answerRun('aaaaaa', 'sim', { wave: 'abc123', seen: '9' })));
anota(await tenta(() => control.answerRun('aaaaaa', 'nada', { wave: 'abc123' })));
`);
  assert.equal(code, 0, err);
  assert.match(lista[0], SEEN);
  assert.equal(lista[1], '"nada" não é uma resposta possível');
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 2: com a onda e a máquina errada, answerRun e resumeRun dão o erro da máquina, sem gravar', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  const machine = maquinaErrada(world);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
anota(await tenta(() => control.answerRun('aaaaaa', 'sim', { wave: 'abc123' })));
anota(await tenta(() => control.resumeRun('aaaaaa', { wave: 'abc123' })));
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, [`${machine}: ${MAQUINA}`, `${machine}: ${MAQUINA}`]);
  assert.deepEqual(foto(world), antes);
});

// Critério 3: quem não é a onda da execução é recusado, sem gravar.

test('issue 115, parte 8, critério 3: numa execução da onda, sem a opção, com undefined, com outro id ou com vazio, as três funções recusam', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
const erros = [];
for (const op of [undefined, { wave: undefined }, { wave: 'zzz999' }, { wave: '' }]) {
  erros.push(await tenta(() => control.answerRun('aaaaaa', 'sim', op)));
  erros.push(await tenta(() => control.resumeRun('aaaaaa', op)));
  erros.push(await tenta(() => control.cancelRun('aaaaaa', op)));
}
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, Array(12).fill(ONDA));
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 3: numa execução sem onda, com um identificador, as três funções recusam, sem gravar', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
const erros = [];
for (const op of [{ wave: 'abc123' }, { wave: '' }]) {
  erros.push(await tenta(() => control.answerRun('aaaaaa', 'sim', op)));
  erros.push(await tenta(() => control.resumeRun('aaaaaa', op)));
  erros.push(await tenta(() => control.cancelRun('aaaaaa', op)));
}
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, Array(6).fill(SEM_ONDA));
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 3: a recusa vem antes da máquina e de --seen, juntos e separados, numa execução da onda', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  const machine = maquinaErrada(world);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
const erros = [];
for (const op of [{}, { seen: '9' }, { wave: 'zzz999' }, { wave: 'zzz999', seen: '9' }]) {
  erros.push(await tenta(() => control.answerRun('aaaaaa', 'sim', op)));
  erros.push(await tenta(() => control.resumeRun('aaaaaa', op)));
  erros.push(await tenta(() => control.cancelRun('aaaaaa', op)));
}
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, Array(12).fill(ONDA), machine);
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 3: a recusa vem antes da máquina e de --seen numa execução sem onda, com identificador', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED);
  const machine = maquinaErrada(world);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
anota(await tenta(() => control.answerRun('aaaaaa', 'sim', { wave: 'abc123', seen: '9' })));
anota(await tenta(() => control.resumeRun('aaaaaa', { wave: 'abc123', seen: '9' })));
anota(await tenta(() => control.cancelRun('aaaaaa', { wave: 'abc123', seen: '9' })));
anota(await tenta(() => control.answerRun('aaaaaa', 'sim', { seen: '9' })));
anota(await tenta(() => control.resumeRun('aaaaaa', { seen: '9' })));
anota(await tenta(() => control.cancelRun('aaaaaa', { seen: '9' })));
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista.slice(0, 3), [SEM_ONDA, SEM_ONDA, SEM_ONDA]);
  // Sem o identificador, a máquina (em answer e resume) e --seen (em cancel) respondem como hoje.
  assert.equal(lista[3], `${machine}: ${MAQUINA}`);
  assert.equal(lista[4], `${machine}: ${MAQUINA}`);
  assert.match(lista[5], SEEN);
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 3: --seen errado, sem máquina errada, não passa na frente da recusa da onda', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
const erros = [];
for (const op of [{ seen: '9' }, { wave: 'zzz999', seen: '9' }]) {
  erros.push(await tenta(() => control.answerRun('aaaaaa', 'sim', op)));
  erros.push(await tenta(() => control.cancelRun('aaaaaa', op)));
}
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, [ONDA, ONDA, ONDA, ONDA]);
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 3: um wave gravado sem id continua recusado, com ou sem a opção', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, { name: 'n', part: '46' });
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
const erros = [];
erros.push(await tenta(() => control.answerRun('aaaaaa', 'sim')));
erros.push(await tenta(() => control.resumeRun('aaaaaa')));
erros.push(await tenta(() => control.cancelRun('aaaaaa')));
erros.push(await tenta(() => control.answerRun('aaaaaa', 'sim', { wave: 'x' })));
erros.push(await tenta(() => control.resumeRun('aaaaaa', { wave: 'x' })));
erros.push(await tenta(() => control.cancelRun('aaaaaa', { wave: 'x' })));
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, Array(6).fill(ONDA));
  assert.deepEqual(foto(world), antes);
});

test('issue 115, parte 8, critério 3: com a opção, uma execução que não existe ou não pode ser lida dá os erros de hoje', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  writeRun(world, 'cccccc', []);
  fs.writeFileSync(world.runPath('cccccc', 'events.jsonl'), 'x\n');
  const { code, err, lista } = programa(world, `
const erros = {};
for (const id of ['bbbbbb', 'cccccc']) {
  erros[id] = [
    await tenta(() => control.answerRun(id, 'sim', { wave: 'abc123' })),
    await tenta(() => control.resumeRun(id, { wave: 'abc123' })),
    await tenta(() => control.cancelRun(id, { wave: 'abc123' })),
  ];
}
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista.bbbbbb, Array(3).fill('a execução bbbbbb não existe'));
  for (const erro of lista.cccccc) assert.match(erro, /^não consigo ler a execução cccccc: /);
});

test('issue 115, parte 8, critério 3: com a opção e a máquina errada, a ordem dos erros é a de hoje', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  writeRun(world, 'cccccc', []);
  fs.writeFileSync(world.runPath('cccccc', 'events.jsonl'), 'x\n');
  const machine = maquinaErrada(world);
  const { code, err, lista } = programa(world, `
const erros = {};
for (const id of ['bbbbbb', 'cccccc']) {
  erros[id] = [
    await tenta(() => control.answerRun(id, 'sim', { wave: 'abc123' })),
    await tenta(() => control.resumeRun(id, { wave: 'abc123' })),
    await tenta(() => control.cancelRun(id, { wave: 'abc123' })),
  ];
}
grava(erros);
`);
  assert.equal(code, 0, err);
  assert.equal(lista.bbbbbb[0], `${machine}: ${MAQUINA}`);
  assert.equal(lista.bbbbbb[1], `${machine}: ${MAQUINA}`);
  assert.equal(lista.bbbbbb[2], 'a execução bbbbbb não existe');
  assert.equal(lista.cccccc[0], `${machine}: ${MAQUINA}`);
  assert.equal(lista.cccccc[1], `${machine}: ${MAQUINA}`);
  assert.match(lista.cccccc[2], /^não consigo ler a execução cccccc: /);
});

test('issue 115, parte 8, critério 3: resumeNow, reproveRun, previewPublish e publishDelivery recusam a onda mesmo com a opção', async (t) => {
  const world = new World(t);
  writeRun(world, RUN, ASKED, WAVE);
  const antes = foto(world);
  const { code, err, lista } = programa(world, `
anota(await tenta(() => control.resumeNow('aaaaaa', { wave: 'abc123' })));
anota(await tenta(() => control.reproveRun('aaaaaa', { wave: 'abc123' })));
anota(await tenta(() => control.previewPublish('aaaaaa', { wave: 'abc123' })));
anota(await tenta(() => control.publishDelivery('aaaaaa', 'loja/repo', { wave: 'abc123' })));
`);
  assert.equal(code, 0, err);
  assert.deepEqual(lista, Array(4).fill(ONDA));
  assert.deepEqual(foto(world), antes);
});
