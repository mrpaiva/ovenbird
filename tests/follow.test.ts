import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { World, until } from './world.ts';

// Daqui para baixo se testa `src/follow.ts`: o laço de um leitor aberto, usado por um programa de fora.

const FOLLOW = path.join(import.meta.dirname, '..', 'src', 'follow.ts');
const ID = 'aaaaaa';
const NOVA = 'aaaaab';

/** Põe uma execução com o leitor aberto: monta a pasta fora de `runs` e a leva para lá com um `rename`. */
function poe(world: World, id: string): void {
  const dir = world.path('fora', id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'ticket.md'), '# Um ticket\n');
  fs.writeFileSync(
    path.join(dir, 'project.json'),
    JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: 'flow.json' }),
  );
  fs.writeFileSync(
    path.join(dir, 'flow', 'flow.json'),
    JSON.stringify({
      version: 1,
      flow: 'f',
      start: 'b',
      steps: { b: { kind: 'person', question: 'Segue?', next: { yes: 'delivered', cancel: 'cancelled' } } },
    }),
  );
  const at = '2026-12-01T12:00:00.000Z';
  const events = [
    { v: 1, seq: 1, at, type: 'run_created', project: 'loja', flow: 'f' },
    { v: 1, seq: 2, at, type: 'asked', step: 'b', question: 'Segue?', options: ['yes', 'cancel'] },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  fs.mkdirSync(world.path('.local', 'state', 'ovenbird', 'runs'), { recursive: true });
  fs.renameSync(dir, world.runPath(id));
}

test('janela, critério 8: um programa de fora vê uma execução nova por followRuns, e sai com 0 quando a entrada fecha', async (t) => {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  world.env.TZ = 'UTC';
  poe(world, ID);
  const comparadas = world.path('comparadas');
  fs.writeFileSync(
    world.path('leitor.mjs'),
    [
      `import { followRuns } from ${JSON.stringify(FOLLOW)};`,
      "import fs from 'node:fs';",
      'let vez = 0;',
      'followRuns(',
      "  (execucoes) => ({ type: 'conta', n: execucoes.length, vez: ++vez }),",
      `  (a, b) => { fs.appendFileSync(${JSON.stringify(comparadas)}, JSON.stringify([a.vez, b.vez]) + '\\n'); return a.n === b.n; },`,
      ');',
      '',
    ].join('\n'),
  );
  const child = spawn(process.execPath, [world.path('leitor.mjs')], { cwd: world.home, env: world.env });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (err += chunk));
  const fim = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  // Só as linhas inteiras: a última peça, ainda sem quebra, fica de fora.
  const completas = (): Record<string, any>[] => out.split('\n').slice(0, -1).map((line) => JSON.parse(line));
  const contas = (): Record<string, any>[] => completas().filter((line) => line.type === 'conta');

  await until(() => contas().length >= 1);
  // A segunda leitura, sem mudança, prova que `same` evita repetir a linha.
  await until(() => fs.existsSync(comparadas));
  poe(world, NOVA);
  await until(() => contas().length >= 2);
  child.stdin.end();
  const code = await fim;

  assert.deepEqual(contas().map((line) => line.n), [1, 2]);
  assert.equal(code, 0);
  assert.equal(err, '');
  // `same` recebe o último escrito, e não o último lido: até a segunda linha escrita, todos os pares partem da primeira.
  const ultima = contas()[1]!.vez;
  const pares = fs.readFileSync(comparadas, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as [number, number]);
  const ate = pares.filter(([, depois]) => depois <= ultima);
  assert.ok(ate.length >= 2, `pares até ${ultima}: ${JSON.stringify(pares)}`);
  assert.ok(ate.every(([antes]) => antes === 1), JSON.stringify(pares));
});

test('janela, critério 8: importar src/follow.ts não escreve nada, e followRuns e write são funções', async (t) => {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  world.env.TZ = 'UTC';
  const resposta = world.path('resposta.json');
  fs.writeFileSync(
    world.path('programa.mjs'),
    [
      "import fs from 'node:fs';",
      `import * as follow from ${JSON.stringify(FOLLOW)};`,
      `fs.writeFileSync(${JSON.stringify(resposta)}, JSON.stringify([typeof follow.followRuns, typeof follow.write]));`,
      '',
    ].join('\n'),
  );
  world.program = world.path('programa.mjs');
  // A entrada fica aberta: o programa tem de terminar sozinho.
  let fim = false;
  let resultado: { code: number | null; out: string; err: string } | undefined;
  void world.cliAsync().then((r) => {
    resultado = r;
    fim = true;
  });
  await until(() => fim, 10);
  assert.deepEqual(resultado, { code: 0, out: '', err: '' });
  assert.equal(fs.readFileSync(resposta, 'utf8'), '["function","function"]');
});
