import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { approval, ticket } from './tickets.ts';
import { flow, person, script, until, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');

/**
 * O que um programa à parte vê do motor: o cabeçalho traz os caminhos inteiros do motor, e as funções de apoio só leem
 * o registro da execução. Nenhum texto daqui lê o relógio: o prazo de cada espera são as voltas, e não o tempo.
 */
function cabecalho(): string {
  const motor = (...parts: string[]): string => JSON.stringify(path.join(ROOT, 'src', ...parts));
  return `import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import * as control from ${motor('control.ts')};
import * as store from ${motor('store.ts')};
import { acquireLock } from ${motor('lock.ts')};
import { Refused } from ${motor('errors.ts')};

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
async function espera(id, quer) {
  for (let volta = 0; volta < 400; volta++) {
    if (estado(id) === quer) return;
    await sleep(50);
  }
}
// Uma trava aberta aqui: algum descritor deste processo aponta para o arquivo da trava da execução.
function travaAberta(id) {
  const arquivo = fs.realpathSync(store.findRun(id).lock);
  return fs.readdirSync('/proc/self/fd').some((fd) => {
    try {
      return fs.realpathSync('/proc/self/fd/' + fd) === arquivo;
    } catch {
      return false;
    }
  });
}
// Tira o último evento, como se o processo tivesse caído antes de gravá-lo. Com \`at\`, troca a hora do novo último.
function tiraUltimo(id, at) {
  const arquivo = store.findRun(id).events;
  const linhas = fs.readFileSync(arquivo, 'utf8').split('\\n').filter((linha) => linha !== '');
  linhas.pop();
  if (at !== undefined) {
    const ultimo = JSON.parse(linhas.at(-1));
    ultimo.at = at;
    linhas[linhas.length - 1] = JSON.stringify(ultimo);
  }
  fs.writeFileSync(arquivo, linhas.map((linha) => linha + '\\n').join(''));
}
`;
}

/** Roda `corpo` como um programa à parte, na pasta do mundo, e devolve o que ele gravou em `lista.json`. */
function outroPrograma(world: World, corpo: string): { code: number | null; out: string; err: string; lista: any } {
  const file = world.path('programa.mjs');
  fs.writeFileSync(file, cabecalho() + corpo);
  world.program = file;
  const { code, out, err } = world.cli();
  const arquivo = world.path('lista.json');
  return { code, out, err, lista: fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, 'utf8')) : undefined };
}

/** Um fluxo que para numa pergunta e depois termina: sem agente nem script. */
function mundoDaPergunta(t: TestContext): World {
  const world = new World(t);
  world.write({ flow: flow('ask', { ask: person({ yes: 'delivered', no: 'cancelled' }) }) });
  return world;
}

test('módulos, critério 18: outro programa começa, espera e cancela uma execução, sem escrever na saída', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
anota(/^[A-Za-z0-9]{6}$/.test(id));
await espera(id, 'waiting');
anota(estado(id));
anota(await control.cancelRun(id));
anota(estado(id));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [true, 'waiting', {}, 'cancelled']);
});

test('módulos, critério 18: a trava só fica aberta até o programa fechá-la, e uma retomada que falha não a deixa presa', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
anota(travaAberta(id));
tiraUltimo(id);
await espera(id, 'failed');
// Uma pasta onde o arquivo do pedido de cancelamento deveria estar faz a retomada falhar.
fs.mkdirSync(store.findRun(id).cancel);
let falhou = false;
try {
  await control.resumeRun(id);
} catch {
  falhou = true;
}
anota(falhou);
anota(travaAberta(id));
fs.rmSync(store.findRun(id).cancel, { recursive: true, force: true });
await espera(id, 'failed');
await control.resumeRun(id);
anota(travaAberta(id));
await espera(id, 'waiting');
await control.cancelRun(id);
anota(travaAberta(id));
anota(estado(id));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [false, true, false, false, false, 'cancelled']);
});

test('módulos, critério 18: retomar recusa um pedido feito antes do último evento, e um último evento no futuro não recusa', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
tiraUltimo(id);
await espera(id, 'failed');
let recusa;
try {
  await control.resumeRun(id, { askedAt: 0 });
} catch (erro) {
  recusa = erro.message.replaceAll(id, 'X');
}
anota(recusa);
await control.resumeRun(id);
await espera(id, 'waiting');
anota(estado(id));
// O último evento com hora no futuro: o relógio da máquina foi atrasado, e o pedido não é recusado.
tiraUltimo(id, '2999-01-01T00:00:00.000Z');
await espera(id, 'failed');
await control.resumeRun(id, { askedAt: 0 });
await espera(id, 'waiting');
anota(estado(id));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, ['a execução X mudou agora há pouco; veja o status', 'waiting', 'waiting']);
});

test('módulos, critério 18: sem sh no PATH, startRun lança o erro de hoje e o programa segue de pé', async (t) => {
  const world = mundoDaPergunta(t);
  world.onlyPrograms('flock');
  const { code, out, err, lista } = outroPrograma(world, `
let erro;
try {
  control.startRun(await control.prepareRun('project.json', 'ticket.md'));
} catch (e) {
  erro = e.message;
}
anota(erro);
await sleep(300);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, ['não consegui iniciar o condutor']);
});

test('módulos, critério 18: o condutor que startRun abre fica com a trava, e o programa não a segura', async (t) => {
  const world = mundoDaPergunta(t);
  // Um `sh` que só dorme: o condutor de verdade não é preciso para provar que a trava passou a ele.
  fs.writeFileSync(world.path('bin', 'sh'), '#!/bin/bash\nexec sleep 30\n', { mode: 0o755 });
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
anota(travaAberta(id));
const fd = acquireLock(store.findRun(id).lock);
anota(fd === undefined);
if (fd !== undefined) fs.closeSync(fd);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [false, true]);
});

test('módulos, critério 18: reprove recusa um pedido de antes do último evento, e recusado depois de pegar a trava não a deixa aberta', async (t) => {
  const world = mundoDaPergunta(t);
  const id = world.run();
  // Responder antes de a pergunta estar gravada seria recusado pela hora do pedido, como manda o critério 3.
  await until(() => world.status(id).state === 'waiting');
  const answered = world.cli('answer', id, 'yes');
  assert.equal(answered.code, 0, answered.err);
  await world.settled(id);
  const { code, out, err, lista } = outroPrograma(world, `
let recusaAntiga;
try {
  await control.reproveRun(${JSON.stringify(id)}, { askedAt: 0 });
} catch (erro) {
  recusaAntiga = erro.message;
}
anota(recusaAntiga);
let recusaDepois;
try {
  await control.reproveRun(${JSON.stringify(id)});
} catch (erro) {
  recusaDepois = erro.message;
}
anota(recusaDepois);
anota(travaAberta(${JSON.stringify(id)}));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.match(lista[0], /mudou agora há pouco/);
  assert.match(lista[1], /não criou uma branch/);
  assert.equal(lista[2], false);
});

test('módulos, critério 19: as cinco recusas do caso recusa vêm com o texto inteiro, e todas são Refused', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
const tenta = async (chamada) => {
  try {
    await chamada();
    return ['sem recusa', false];
  } catch (erro) {
    return [erro.message.replaceAll(id, 'X'), erro instanceof Refused];
  }
};
const resultados = [];
resultados.push(await tenta(() => control.resumeRun('zzzzzz')));
resultados.push(await tenta(() => control.resumeRun(id)));
resultados.push(await tenta(() => control.resumeNow(id)));
resultados.push(await tenta(() => control.reproveRun(id)));
await control.cancelRun(id);
resultados.push(await tenta(() => control.cancelRun(id)));
grava(resultados);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista.map(([mensagem]: [string]) => mensagem), [
    'a execução zzzzzz não existe',
    'só dá para retomar uma execução failed ou parada num limite; X está waiting',
    'a execução X não espera outra execução',
    'só dá para refazer a prova de uma entrega; a execução X está waiting',
    'a execução X já terminou: cancelled',
  ]);
  assert.deepEqual(lista.map(([, classe]: [string, boolean]) => classe), [true, true, true, true, true]);
});

test('módulos, critério 18: outro programa responde uma execução e a leva até o fim, sem escrever na saída', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
anota((await control.answerRun(id, 'yes')) === undefined);
await espera(id, 'delivered');
anota(estado(id));
anota(store.readEvents(store.findRun(id)).filter((evento) => evento.type === 'answered').map((evento) => [evento.verdict, evento.text]));
const outro = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(outro, 'waiting');
await control.answerRun(outro, 'yes', { text: 'pode ir', seen: '2', conversation: { said: 'pode seguir, sim' } });
await espera(outro, 'delivered');
const resposta = store.readEvents(store.findRun(outro)).find((evento) => evento.type === 'answered');
anota(resposta.text);
anota(resposta.conversation);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [true, 'delivered', [['yes', '']], 'pode ir', { said: 'pode seguir, sim' }]);
});

test('módulos, critério 18: uma resposta recusada com a trava na mão não a deixa aberta, nem a que é aceita', async (t) => {
  const world = new World(t);
  world.write({ flow: flow('approve', { approve: approval({ approved: 'delivered' }) }), ticket: ticket() });
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
const antes = fs.readFileSync(store.findRun(id).events);
const texto = fs.readFileSync('ticket.md', 'utf8');
fs.appendFileSync('ticket.md', 'Linha nova.\\n');
let recusa;
try {
  await control.answerRun(id, 'approved');
} catch (erro) {
  recusa = erro.message;
}
anota(recusa !== undefined && recusa.startsWith('o ticket mudou depois da versão 1'));
anota(travaAberta(id));
anota(fs.readFileSync(store.findRun(id).events).equals(antes));
fs.writeFileSync('ticket.md', texto);
await control.answerRun(id, 'approved');
anota(travaAberta(id));
await espera(id, 'delivered');
anota(estado(id));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [true, false, true, false, 'delivered']);
});

test('módulos, critério 18: responder recusa um pedido feito antes do último evento, e um último evento no futuro não recusa', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
let recusa;
try {
  await control.answerRun(id, 'yes', { askedAt: 0 });
} catch (erro) {
  recusa = erro.message.replaceAll(id, 'X');
}
anota(recusa);
await control.answerRun(id, 'yes');
await espera(id, 'delivered');
anota(estado(id));
const outro = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(outro, 'waiting');
// O último evento com hora no futuro: o relógio da máquina foi atrasado, e o pedido não é recusado.
const arquivo = store.findRun(outro).events;
const linhas = fs.readFileSync(arquivo, 'utf8').split('\\n').filter((linha) => linha !== '');
const ultimo = JSON.parse(linhas.at(-1));
ultimo.at = '2999-01-01T00:00:00.000Z';
linhas[linhas.length - 1] = JSON.stringify(ultimo);
fs.writeFileSync(arquivo, linhas.map((linha) => linha + '\\n').join(''));
await control.answerRun(outro, 'yes', { askedAt: 0 });
await espera(outro, 'delivered');
anota(estado(outro));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, ['a execução X mudou agora há pouco; veja o status', 'delivered', 'delivered']);
});

test('módulos, critério 18: o condutor que answerRun abre fica com a trava, e o programa não a segura', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
// Um \`sh\` que só dorme, para o condutor que answerRun abre: o de verdade não é preciso para provar que a trava passou a ele.
fs.writeFileSync('bin/sh', '#!/bin/bash\\nexec sleep 30\\n', { mode: 0o755 });
await control.answerRun(id, 'yes');
anota(travaAberta(id));
const fd = acquireLock(store.findRun(id).lock);
anota(fd === undefined);
if (fd !== undefined) fs.closeSync(fd);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [false, true]);
});

test('módulos, critério 18: resumeNow que volta sem abrir um condutor não deixa a trava aberta', async (t) => {
  const world = new World(t);
  const run = world.runPath('aaaaaa');
  fs.mkdirSync(path.join(run, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(run, 'flow'), { recursive: true });
  fs.mkdirSync(world.path('repo'), { recursive: true });
  fs.writeFileSync(path.join(run, 'flow', 'flow.json'), JSON.stringify(flow('espera', { espera: script('espera', { done: 'delivered' }) })));
  fs.writeFileSync(path.join(run, 'project.json'), JSON.stringify({ version: 1, name: 'demo', repository: world.path('repo'), flow: 'flow/flow.json' }));
  fs.writeFileSync(path.join(run, 'ticket.md'), '# Um ticket\n');
  fs.writeFileSync(path.join(run, 'lock'), '');
  const at = '2026-01-01T00:00:00.000Z';
  fs.writeFileSync(path.join(run, 'events.jsonl'), [
    { v: 1, seq: 1, at, type: 'run_created', project: 'demo', flow: 'teste' },
    { v: 1, seq: 2, at, type: 'waiting_on', step: 'espera', by: 'ticket', reason: 'x', on: [{ issue: '#25' }] },
  ].map((evento) => JSON.stringify(evento) + '\n').join(''));
  const { code, out, err, lista } = outroPrograma(world, `
const real = fs.accessSync;
let feito = false;
// O fim da espera é gravado entre a leitura e a trava, como se o condutor que esperava o tivesse feito agora.
fs.accessSync = (arquivo, modo) => {
  if (!feito && String(arquivo).endsWith('/events.jsonl')) {
    feito = true;
    fs.appendFileSync(arquivo, JSON.stringify({ v: 1, seq: 3, at: '2026-01-01T00:00:00.000Z', type: 'wait_over', step: 'espera', how: 'ready', on: [{ issue: '#25' }], found: {} }) + '\\n');
  }
  return real(arquivo, modo);
};
anota(await control.resumeNow('aaaaaa'));
anota(travaAberta('aaaaaa'));
anota(store.readEvents(store.findRun('aaaaaa')).map((evento) => evento.type));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  // Sem `resumed`: nenhum condutor foi aberto.
  assert.deepEqual(lista, ['#25', false, ['run_created', 'waiting_on', 'wait_over']]);
});

test('módulos, critério 19: as quatro recusas de answerRun vêm com o texto inteiro, e todas são Refused', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, `
const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
await espera(id, 'waiting');
const tenta = async (chamada) => {
  try {
    await chamada();
    return ['sem recusa', false];
  } catch (erro) {
    return [erro.message.replaceAll(id, 'X'), erro instanceof Refused];
  }
};
const resultados = [];
resultados.push(await tenta(() => control.answerRun('zzzzzz', 'yes')));
resultados.push(await tenta(() => control.answerRun(id, 'talvez')));
resultados.push(await tenta(() => control.answerRun(id, 'yes', { seen: '9' })));
await control.cancelRun(id);
resultados.push(await tenta(() => control.answerRun(id, 'yes')));
grava(resultados);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista.map(([mensagem]: [string]) => mensagem), [
    'a execução zzzzzz não existe',
    '"talvez" não é uma resposta possível\nrespostas possíveis: yes, no',
    'a execução X mudou desde que você a viu: era #9 e agora está em #2; nada foi gravado\nveja de novo: ovenbird status X',
    'a execução X não espera resposta: está cancelled',
  ]);
  assert.deepEqual(lista.map(([, classe]: [string, boolean]) => classe), [true, true, true, true]);
});

/** Um programa à parte começa uma entrega: espera a pergunta, responde `yes` e espera `delivered`. */
const ENTREGA = `
async function entrega() {
  const id = control.startRun(await control.prepareRun('project.json', 'ticket.md'));
  await espera(id, 'waiting');
  await control.answerRun(id, 'yes');
  await espera(id, 'delivered');
  return id;
}
const ultimo = (id) => store.readEvents(store.findRun(id)).at(-1);
`;

test('módulos, critério 18: avaliar uma entrega devolve os dados, e a trava não fica aberta', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, ENTREGA + `
const id = await entrega();
anota(await control.reviewRun(id, { verb: 'recusaria', text: 'ficou errado' }));
anota([ultimo(id).type, ultimo(id).result, ultimo(id).text]);
anota(travaAberta(id));
anota((await control.reviewRun(id, { verb: 'recusaria', text: 'ficou errado' })) === undefined);
anota(store.readEvents(store.findRun(id)).length);
anota(await control.reviewRun(id, { verb: 'engano', item: 5, text: 'li errado' }));
anota(ultimo(id).type);
anota(travaAberta(id));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [
    { seq: 5 },
    ['reviewed', 'refused', 'ficou errado'],
    false,
    true,
    5,
    { seq: 6, withdrawn: '#5 (recusa): ficou errado' },
    'review_withdrawn',
    false,
  ]);
});

test('módulos, critério 18: um aceite devolve a comparação, e a conversa entra inteira no evento', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, ENTREGA + `
const id = await entrega();
anota(await control.reviewRun(id, { verb: 'aceitaria', text: 'bom' }, { seen: '4', conversation: { said: 'ficou bom, aceito' } }));
anota(ultimo(id).compared);
anota(ultimo(id).conversation);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [
    { seq: 5, compared: { problem: 'a execução não criou uma branch' } },
    { problem: 'a execução não criou uma branch' },
    { said: 'ficou bom, aceito' },
  ]);
});

test('módulos, critério 18: depois de um aceite, defeito e caso sem caso devolvem o número de cada evento, com a trava fechada', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, ENTREGA + `
const id = await entrega();
anota((await control.reviewRun(id, { verb: 'aceitaria', text: 'bom' })).seq);
anota(await control.reviewRun(id, { verb: 'defeito', text: 'quebrou' }));
anota([ultimo(id).type, ultimo(id).result, ultimo(id).text]);
anota(travaAberta(id));
anota(await control.reviewRun(id, { verb: 'sem-caso', item: 6, text: 'não dá para repetir' }));
anota([ultimo(id).type, ultimo(id).item, ultimo(id).none]);
anota(travaAberta(id));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [
    5,
    { seq: 6 },
    ['reviewed', 'defect', 'quebrou'],
    false,
    { seq: 7 },
    ['case_recorded', 6, 'não dá para repetir'],
    false,
  ]);
});

test('módulos, critério 18: se a gravação falha com a trava na mão, a trava fecha e nada é gravado; com a original de volta, a mesma chamada grava', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, ENTREGA + `
const id = await entrega();
const abrir = fs.openSync;
fs.openSync = (arquivo, modo, ...resto) => {
  if (String(arquivo).endsWith('/events.jsonl') && modo === 'a') throw new Error('disco cheio');
  return abrir(arquivo, modo, ...resto);
};
let erro;
try {
  await control.reviewRun(id, { verb: 'recusaria', text: 'ficou errado' });
} catch (e) {
  erro = e.message;
}
anota(erro);
anota(travaAberta(id));
anota(store.readEvents(store.findRun(id)).length);
fs.openSync = abrir;
anota(await control.reviewRun(id, { verb: 'recusaria', text: 'ficou errado' }));
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, ['disco cheio', false, 4, { seq: 5 }]);
});

test('módulos, critério 19: as seis recusas de reviewRun vêm com o texto inteiro, e as recusas do texto vêm antes da leitura', async (t) => {
  const world = mundoDaPergunta(t);
  const { code, out, err, lista } = outroPrograma(world, ENTREGA + `
const id = await entrega();
const tenta = async (chamada) => {
  try {
    await chamada();
    return ['sem recusa', false];
  } catch (erro) {
    return [erro.message.replaceAll(id, 'X'), erro instanceof Refused];
  }
};
const resultados = [];
resultados.push(await tenta(() => control.reviewRun('zzzzzz', { verb: 'aceitaria', text: '' })));
resultados.push(await tenta(() => control.reviewRun(id, { verb: 'defeito', text: 'x' })));
resultados.push(await tenta(() => control.reviewRun(id, { verb: 'caso', item: 9, file: 'a' })));
resultados.push(await tenta(() => control.reviewRun(id, { verb: 'aceitaria', text: '' }, { seen: '1' })));
resultados.push(await tenta(() => control.reviewRun(id, { verb: 'aceitaria', text: '' }, { askedAt: 0 })));
resultados.push(await tenta(() => control.reviewRun(id, { verb: 'recusaria', text: ' ' })));
resultados.push(await tenta(() => control.reviewRun('zzzzzz', { verb: 'defeito', text: ' ' })));
resultados.push(await tenta(() => control.reviewRun('zzzzzz', { verb: 'sem-caso', item: 5, text: '' })));
resultados.push(await tenta(() => control.reviewRun('zzzzzz', { verb: 'engano', item: 5, text: ' ' })));
resultados.push(store.readEvents(store.findRun(id)).length);
grava(resultados);
`);
  assert.equal(code, 0, err);
  assert.equal(out, '');
  assert.equal(err, '');
  assert.deepEqual(lista, [
    ['a execução zzzzzz não existe', true],
    ['a entrega X ainda não foi aceita; o que há de errado nela entra com: ovenbird review X recusaria <motivo>', true],
    ['a entrega X não tem o registro #9', true],
    ['a execução X mudou desde que você a viu: era #1 e agora está em #4; nada foi gravado\nveja de novo: ovenbird status X', true],
    ['a execução X mudou agora há pouco; veja o status', true],
    ['falta o motivo', true],
    ['falta dizer o que aconteceu', true],
    ['falta o motivo', true],
    ['falta o motivo', true],
    4,
  ]);
});
