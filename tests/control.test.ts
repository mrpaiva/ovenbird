import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { flow, person, until, World } from './world.ts';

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
