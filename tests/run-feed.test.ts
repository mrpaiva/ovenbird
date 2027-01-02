import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { stripTypeScriptTypes } from 'node:module';
import { sha256 } from '../src/system/text.ts';
import { single } from './reviews.ts';
import { commit } from './tickets.ts';
import { until, World } from './world.ts';

// Datas fixas nos eventos: o leitor lê a hora do relógio só para a linha `at`, que estes casos conferem pelo formato.
const ROOT = path.join(import.meta.dirname, '..');
const FEED = path.join(ROOT, 'src', 'run-feed.ts');
const RUN = 'aaaaaa';
const AT = '2026-12-01T12:00:00.000Z';
const LATER = '2026-12-01T12:01:30.000Z';
const TICKET = '# Frete grátis\n\n## Problem\n\nQuem compra R$ 100\npaga o frete.\n\nOutro parágrafo.\n';
const SECOND = '# Frete grátis\n\n## Problem\n\nFrete para o Sul.\n';
const EXAMPLE = fs.readFileSync(path.join(ROOT, 'examples', 'entrega', 'flow', 'flow.json'), 'utf8');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Body = Record<string, unknown>;

/** O programa do painel, num mundo de teste: a pasta temporária é a `HOME`, com o fuso e sem a configuração global do git. */
function feed(t: TestContext): World {
  const world = new World(t);
  world.program = FEED;
  world.env.TZ = 'UTC';
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  return world;
}

/**
 * Escreve uma execução à mão, como o disco a guarda: pasta, `lock` vazio, `project.json`, o fluxo, o ticket e os eventos. `copies`
 * são as outras versões do ticket; `raw` troca os eventos por um texto cru.
 */
function writeRun(world: World, id: string, events: Body[], options: { ticket?: string; copies?: Record<number, string>; flow?: string; raw?: string; runtime?: string } = {}): void {
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: 'flow.json' }));
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), options.flow ?? EXAMPLE);
  fs.writeFileSync(path.join(dir, 'ticket.md'), options.ticket ?? TICKET);
  for (const [version, text] of Object.entries(options.copies ?? {})) fs.writeFileSync(path.join(dir, `ticket-${version}.md`), text);
  if (options.runtime !== undefined) fs.writeFileSync(path.join(dir, 'runtime.json'), options.runtime);
  const lines = events.map((body, i) => JSON.stringify({ v: 1, seq: i + 1, at: AT, ...body }));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), options.raw ?? `${lines.join('\n')}\n`);
}

/** O evento que cria a execução, com o ticket da versão 1 guardado com o hash dele. */
const created = (world: World, text = TICKET): Body => ({
  type: 'run_created',
  project: 'loja',
  flow: 'f',
  ticket: { version: 1, sha256: sha256(text), found: {}, source: world.path('ticket.md') },
});
const ASKED: Body = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved'] };
const APPROVED: Body = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };

/** Roda o leitor com uma execução e devolve a linha JSON dele, com o código de saída. */
function readRun(world: World, id = RUN): { code: number | null; line: Record<string, unknown>; out: string; err: string } {
  const { code, out, err } = world.cli(id);
  return { code, out, err, line: JSON.parse(out.trimEnd()) as Record<string, unknown> };
}

test('janela, critério 5: o leitor escreve uma linha com o cabeçalho de uma espera de aprovação, e sai com 0', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const { code, out, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(err, '');
  assert.equal(out.trimEnd().split('\n').length, 1);
  assert.match(String(line.at), ISO);
  // `ago` depende da hora de quando o teste roda: confere-se à parte, e sai da comparação da linha.
  const { ago, ...stop } = line.stop as Record<string, unknown>;
  assert.match(String(ago), /^(agora|há \d+ (min|h|dias?))$/);
  assert.deepEqual(
    { ...line, at: undefined, stop },
    {
      v: 1,
      type: 'run',
      at: undefined,
      run: RUN,
      seen: 2,
      project: 'loja',
      title: 'Frete grátis',
      summary: 'Quem compra R$ 100 paga o frete.',
      chips: ['Ticket novo'],
      steps: [
        { name: 'Aprovar', kind: 'person', state: 'you' },
        { name: 'Escrever a prova', kind: 'agent', state: 'todo' },
        { name: 'Provar o código de hoje', kind: 'script', state: 'todo' },
        { name: 'Planejar', kind: 'agent', state: 'todo' },
        { name: 'Implementar', kind: 'agent', state: 'todo' },
        { name: 'Provar a mudança', kind: 'script', state: 'todo' },
        { name: 'Revisar', kind: 'agent', state: 'todo' },
        { name: 'Entregar', kind: 'script', state: 'todo' },
      ],
      heading: 'Aprovar',
      intro: 'Você confere o que tem que dar. Depois do sim, isso não muda sem você.',
      ticket: { version: 1, path: world.path('ticket.md'), whole: TICKET, cases: [], source: `Do arquivo ${world.path('ticket.md')}.`, warnings: [] },
      stop: {
        since: AT,
        question: 'Aprova este ticket?',
        act: 'approve',
        options: [
          { verdict: 'approved', title: 'Aprovar e começar' },
          { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: `Para mudar o ticket, edite ${world.path('ticket.md')} e clique aqui.` },
        ],
        cancel: {
          title: 'Cancelar esta execução?',
          line: '“Frete grátis” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.',
          points: ['O ticket, o registro e a mudança feita até aqui ficam guardados.', 'Nenhuma branch é criada.'],
          button: 'Cancelar a execução',
        },
      },
    },
  );
});

/** Prende a trava de uma execução com um `flock` vivo, e espera que ela esteja presa. O `World` faz a limpeza. */
async function hold(world: World, lock: string): Promise<void> {
  spawn('flock', ['-o', lock, 'sleep', '60'], { env: world.env, stdio: 'ignore' });
  await until(() => spawnSync('flock', ['-n', lock, 'true'], { env: world.env }).status !== 0);
}

/** O estado que o leitor dá a cada passo, pelo nome. */
function stateOf(line: Record<string, unknown>, name: string): unknown {
  return (line.steps as { name: string; state: string }[]).find((step) => step.name === name)?.state;
}

test('janela, critério 5: uma execução presa na fila de vaga mostra o passo atual como now, e you quando a vaga não existe', async (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, { type: 'baseline', checks: [], evidence: 'x' }, { type: 'queued', step: 'write_proof', slot: 'agent' }], { copies: { 1: TICKET } });
  await hold(world, world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'lock'));
  assert.equal(stateOf(readRun(world).line, 'Escrever a prova'), 'now');
  // Com a vaga de agente em zero, a fila não anda: a pessoa precisa olhar.
  fs.mkdirSync(world.path('.config', 'ovenbird'), { recursive: true });
  fs.writeFileSync(world.path('.config', 'ovenbird', 'machine.json'), JSON.stringify({ version: 1, slots: { agent: 0 } }));
  assert.equal(stateOf(readRun(world).line, 'Escrever a prova'), 'you');
});

test('janela, critério 5: uma execução que espera outra anda como now, e vira you quando a outra termina cancelada', async (t) => {
  const world = feed(t);
  commit(world, { 'arquivo.txt': 'x\n' });
  const git = (...args: string[]): string => {
    const result = spawnSync('git', ['-C', world.path('repo'), ...args], { env: world.env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  git('branch', '-M', 'main');
  const head = git('rev-parse', 'HEAD');
  const flow = JSON.parse(EXAMPLE) as Record<string, unknown>;
  // `bbbbbb` anda sozinha, com a trava presa, e `aaaaaa` espera por ela.
  writeRun(world, 'bbbbbb', [{ type: 'run_created', project: 'loja', flow: 'f' }, { type: 'baseline', checks: [], evidence: 'x' }, { type: 'step_started', step: 'plan', visit: 1, interrupted: false }], { flow: JSON.stringify({ ...flow, start: 'plan' }) });
  writeRun(world, RUN, [
    { type: 'run_created', project: 'loja', flow: 'f', base: head, from: 'refs/heads/main' },
    { type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: bbbbbb', on: [{ run: 'bbbbbb' }] },
  ], { flow: JSON.stringify({ ...flow, start: 'write_proof' }) });
  await hold(world, world.path('.local', 'state', 'ovenbird', 'runs', 'bbbbbb', 'lock'));
  await hold(world, world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'lock'));
  assert.equal(stateOf(readRun(world).line, 'Escrever a prova'), 'now');
  // A outra termina cancelada: a espera não tem mais para onde ir, e a pessoa precisa olhar.
  writeRun(world, 'bbbbbb', [{ type: 'run_created', project: 'loja', flow: 'f' }, { type: 'ended', state: 'cancelled' }], { flow: JSON.stringify({ ...flow, start: 'plan' }) });
  assert.equal(stateOf(readRun(world).line, 'Escrever a prova'), 'you');
});

test('janela, critério 5: um passo de 90 s e um gasto de 0,216 dão as etiquetas de tempo e de gasto', (t) => {
  const world = feed(t);
  const step = { step: 'write_proof', visit: 1, interrupted: false };
  writeRun(world, RUN, [
    created(world),
    ASKED,
    APPROVED,
    { type: 'step_started', ...step },
    { type: 'step_finished', ...step, at: LATER, verdict: 'product_question', summary: 'dúvida', data: {}, usage: { usd: 0.216, seconds: 90, models: ['m'] } },
    { type: 'asked', step: 'ask_tester', question: 'Responde?', options: ['continue'], at: LATER },
  ]);
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.deepEqual(line.chips, ['1 min', 'US$ 0,22']);
});

test('janela, critério 5: uma cópia do ticket alterada tira só o resumo, e a linha segue', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world, 'outro texto, que não é o do arquivo'), ASKED]);
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.equal('summary' in line, false);
  assert.equal(line.title, 'Frete grátis');
  assert.deepEqual(line.chips, ['Ticket novo']);
});

test('janela, critério 5: a versão 2 lê o ticket-2.md e mostra o resumo dele, com a etiqueta da versão', (t) => {
  const world = feed(t);
  const changed: Body = { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: sha256(SECOND), found: {} } };
  writeRun(world, RUN, [created(world), ASKED, changed, ASKED], { copies: { 2: SECOND } });
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.equal(line.summary, 'Frete para o Sul.');
  assert.deepEqual(line.chips, ['Ticket, versão 2']);
});

test('janela, critério 5: um fluxo sem aprovação lê o resumo de ticket.md, e não tem etiqueta de ticket', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [{ type: 'run_created', project: 'loja', flow: 'teste' }], { flow: JSON.stringify(single) });
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.equal(line.summary, 'Quem compra R$ 100 paga o frete.');
  assert.deepEqual(line.chips, []);
});

test('janela, critério 9: um evento que não lê deixa a mensagem de que não consigo ler, com o motivo numa linha', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [], { raw: 'nada\n' });
  const { code, line, err } = readRun(world);
  assert.equal(code, 0);
  assert.equal(err, '');
  assert.equal(line.v, 1);
  assert.equal(line.type, 'problem');
  assert.equal(line.text, 'Não consigo ler esta execução.');
  assert.equal(typeof line.why, 'string');
  assert.notEqual(line.why, '');
  assert.equal(String(line.why).includes('\n'), false);
});

test('janela, critério 9: uma execução que não existe, ou um texto que não é identificador, é a mesma mensagem, com 0', (t) => {
  const world = feed(t);
  const gone = { v: 1, type: 'problem', text: 'Esta execução não existe mais.' };
  for (const id of ['zzzzzz', '../x']) {
    const { code, out, err } = world.cli(id);
    assert.equal(code, 0);
    assert.equal(err, '');
    assert.deepEqual(JSON.parse(out), gone);
  }
});

test('janela, critério 9: sem argumento, ou com mais de um, a mensagem vai para o erro, nada sai e o código é 1', (t) => {
  const world = feed(t);
  for (const args of [[], [RUN, 'outro']]) {
    const { code, out, err } = world.cli(...args);
    assert.equal(code, 1);
    assert.equal(out, '');
    assert.notEqual(err, '');
  }
});

/** O que está na pasta `.local` do mundo: o nome, o conteúdo e a data de cada coisa. */
function snapshot(root: string): Record<string, string> {
  const found: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      const name = path.relative(root, file);
      const { mtimeMs } = fs.statSync(file);
      if (entry.isDirectory()) {
        found[name] = `dir ${mtimeMs}`;
        walk(file);
      } else {
        found[name] = `file ${mtimeMs} ${fs.readFileSync(file, 'utf8')}`;
      }
    }
  };
  walk(root);
  return found;
}

/** Os imports de um arquivo de `src/` que apontam para outro arquivo do motor, depois de tirar os tipos, como o Node os vê. */
const IMPORT = /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]/g;

function importsOf(file: string): string[] {
  const code = stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  return [...code.matchAll(IMPORT)]
    .map((match) => match[1] ?? match[2] ?? match[3]!)
    .filter((target) => target.startsWith('.'))
    .map((target) => path.posix.join(path.posix.dirname(file), target.replace(/\.js$/, '.ts')))
    .filter((target) => fs.existsSync(path.join(ROOT, target)))
    .flatMap((target) => (DOOR.test(target) ? behindDoor(code, target) : [target]));
}

/** A porta de um módulo, que só repassa nomes. */
const DOOR = /^src\/[^/]+\/index\.ts$/;
/** Os nomes de `{ a, b as c }`, como o outro arquivo os chama. */
const namesIn = (list: string): string[] => list.split(',').map((name) => name.trim().split(/\s+as\s+/)[0]!).filter((name) => name !== '');

/**
 * Os arquivos de trás da porta que trazem os nomes que `code` importa dela. A porta repassa também o que o leitor não
 * usa, e segui-la inteira acusaria todo leitor. Um import que não diz os nomes alcança a porta inteira.
 */
function behindDoor(code: string, door: string): string[] {
  const module = path.posix.basename(path.posix.dirname(door));
  const exported = [...stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, door), 'utf8')).matchAll(/export\s*\{([^}]*)\}\s*from\s*'\.\/([^']+)'/g)]
    .map((match) => ({ names: namesIn(match[1]!), file: path.posix.join(path.posix.dirname(door), match[2]!) }));
  const uses = [...code.matchAll(new RegExp(`['"][^'"]*/${module}/index\\.ts['"]`, 'g'))].length;
  const named = [...code.matchAll(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*['"][^'"]*/${module}/index\\.ts['"]`, 'g'))];
  if (uses !== named.length) return exported.map(({ file }) => file);
  return [...new Set(named.flatMap((match) => namesIn(match[1]!)).map((name) => {
    const from = exported.find(({ names }) => names.includes(name));
    assert.ok(from, `a porta ${door} precisa repassar ${name}`);
    return from.file;
  }))];
}

/** Tudo o que um arquivo alcança pelos imports, ele mesmo incluído. */
function reach(start: string): Set<string> {
  const found = new Set([start]);
  const queue = [start];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const target of importsOf(file)) {
      if (!found.has(target)) {
        found.add(target);
        queue.push(target);
      }
    }
  }
  return found;
}

test('janela, critério 11: rodar o leitor não muda nada em .local, e .config não aparece', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const before = snapshot(world.path('.local'));
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.equal(line.type, 'run');
  assert.deepEqual(snapshot(world.path('.local')), before);
  assert.equal(fs.existsSync(world.path('.config')), false);
});

test('janela, critério 11: o leitor não alcança o que grava: control, launch nem cli, por nenhum import', () => {
  const reached = reach('src/run-feed.ts');
  // Sem estas três pontas, a busca não prova nada: o leitor precisa alcançar o que lê, e o que escreve pelo programa de pedido, sim.
  assert.ok(reached.has('src/board/seen.ts'), 'a busca tem de alcançar src/board/seen.ts');
  assert.ok(reached.has('src/run/store.ts'), 'a busca tem de alcançar src/run/store.ts');
  for (const banned of ['src/control/control.ts', 'src/system/launch.ts', 'src/cli.ts', 'src/terminal/cli.ts']) assert.equal(reached.has(banned), false, `o leitor não pode alcançar ${banned}`);
  const writer = reach('src/run-order.ts');
  assert.ok(writer.has('src/control/control.ts'), 'a busca tem de alcançar src/control/control.ts a partir de src/run-order.ts');
  assert.ok(writer.has('src/system/launch.ts'), 'a busca tem de alcançar src/system/launch.ts a partir de src/run-order.ts');
});

// O que o ticket diz no leitor: os casos, o que fica de fora, os limites, o texto inteiro e os avisos, numa execução de verdade.

const FULL = '# Frete grátis\n\n## Problem\n\nPaga frete.\n\n## Cases\n\n### um\n\n- criterion: 1\n- level: command\n- action: pedir\n- expected: ok\n- uses: none\n\n## Out of scope\n\nO cupom.\n';
const RUNTIME = '{"version":1,"roles":{},"limits":{"usd":5,"minutes":30}}';
const PAUSED: Body = { type: 'paused', step: 'write_proof', reason: 'cost_limit', detail: 'x' };
const RESUMED: Body = { type: 'resumed', step: 'write_proof', reason: 'cost_limit' };
const FRASE = 'US$ 5,00 e 30 min de trabalho. Se passar, eu paro e pergunto.';

test('janela, critério 6: um ticket completo dá o texto inteiro, os casos e o que fica de fora', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world, FULL), ASKED], { ticket: FULL });
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.deepEqual(line.ticket, {
    version: 1,
    path: world.path('ticket.md'),
    whole: FULL,
    cases: [{ id: 'um', action: 'pedir', expected: 'ok' }],
    outside: 'O cupom.',
    source: `Do arquivo ${world.path('ticket.md')}.`,
    warnings: [],
  });
});

test('janela, critério 7: o original igual, ou igual a menos o que o TLC anota, não dá aviso; uma linha a mais dá o aviso; apagado não dá', (t) => {
  const world = feed(t);
  const source = world.path('ticket.md');
  writeRun(world, RUN, [created(world), ASKED]);
  fs.writeFileSync(source, TICKET);
  assert.deepEqual((readRun(world).line.ticket as Body).warnings, []);
  fs.writeFileSync(source, `# Frete grátis\n**Approved**: 2026-01-01\n\n## Problem\n\nQuem compra R$ 100\npaga o frete.\n\nOutro parágrafo.\n`);
  assert.deepEqual((readRun(world).line.ticket as Body).warnings, []);
  fs.writeFileSync(source, `${TICKET}Uma linha a mais.\n`);
  assert.deepEqual((readRun(world).line.ticket as Body).warnings, ['O arquivo do ticket mudou. Aqui está a versão 1.']);
  fs.rmSync(source);
  const gone = readRun(world);
  assert.equal(gone.code, 0);
  assert.deepEqual((gone.line.ticket as Body).warnings, []);
});

test('janela, critério 7: a versão 2 lê ticket-2.md, e o aviso de arquivo mudado diz versão 2', (t) => {
  const world = feed(t);
  const changed: Body = { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: sha256(SECOND), found: {} } };
  writeRun(world, RUN, [created(world), ASKED, changed, ASKED], { copies: { 2: SECOND } });
  fs.writeFileSync(world.path('ticket.md'), 'outro texto\n');
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.equal((line.ticket as Body).whole, SECOND);
  assert.deepEqual((line.ticket as Body).warnings, ['O arquivo do ticket mudou. Aqui está a versão 2.']);
});

test('janela, critério 7: com os limites, a frase começa com US$ 5,00 e 30 min; depois de uma pausa e uma retomada pelo gasto, ela soma o que foi liberado', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED], { runtime: RUNTIME });
  assert.equal((readRun(world).line.ticket as Body).limits, FRASE);
  const world2 = feed(t);
  writeRun(world2, RUN, [created(world2), ASKED, APPROVED, PAUSED, RESUMED], { runtime: RUNTIME });
  assert.equal((readRun(world2).line.ticket as Body).limits, 'US$ 10,00 e 30 min de trabalho. Se passar, eu paro e pergunto.');
});

test('janela, critério 7: sem runtime.json, ou com um que não é JSON, o limite falta e o resto da linha sai', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const none = readRun(world);
  assert.equal(none.code, 0);
  assert.equal('limits' in (none.line.ticket as Body), false);
  assert.equal(none.line.summary, 'Quem compra R$ 100 paga o frete.');
  const broken = feed(t);
  writeRun(broken, RUN, [created(broken), ASKED], { runtime: 'não é json' });
  const bad = readRun(broken);
  assert.equal(bad.code, 0);
  assert.equal('limits' in (bad.line.ticket as Body), false);
  assert.equal(bad.line.title, 'Frete grátis');
});

test('janela, critério 7: com a cópia alterada, ou ausente, a saída é 0 e ticket traz só limits, path, source e version', (t) => {
  const changed = feed(t);
  // A cópia da versão 1 é o `ticket.md` da execução: trocada, não confere com o `sha256` gravado.
  writeRun(changed, RUN, [created(changed), ASKED], { runtime: RUNTIME, ticket: 'outro texto, que não é o do arquivo\n' });
  const altered = readRun(changed);
  assert.equal(altered.code, 0);
  assert.deepEqual(Object.keys(altered.line.ticket as Body).sort(), ['limits', 'path', 'source', 'version']);
  const missing = feed(t);
  writeRun(missing, RUN, [created(missing), ASKED], { runtime: RUNTIME });
  fs.rmSync(missing.path('.local', 'state', 'ovenbird', 'runs', RUN, 'ticket.md'));
  const gone = readRun(missing);
  assert.equal(gone.code, 0);
  assert.deepEqual(Object.keys(gone.line.ticket as Body).sort(), ['limits', 'path', 'source', 'version']);
  assert.equal(gone.line.summary, undefined);
});

test('janela, critério 7: num fluxo sem aprovação, ticket traz whole, cases, warnings e limits, sem version, path nem source', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [{ type: 'run_created', project: 'loja', flow: 'teste' }], { flow: JSON.stringify(single), runtime: RUNTIME });
  const { code, line } = readRun(world);
  assert.equal(code, 0);
  assert.deepEqual(line.ticket, { whole: TICKET, cases: [], warnings: [], limits: FRASE });
});

/** Uma execução provada no código de partida e na primeira tentativa, com um caso, `um`. */
function proved(world: World): Body[] {
  const step = (name: string, extra: Body = {}): Body => ({ type: 'step_started', step: name, visit: 1, interrupted: false, ...extra });
  const done = (name: string, verdict: string, extra: Body = {}): Body => ({ type: 'step_finished', step: name, verdict, ...extra });
  return [
    created(world, FULL),
    ASKED,
    APPROVED,
    step('write_proof'),
    done('write_proof', 'proof_ready', { data: { proof: { number: 1, cases: [{ case: 'um', command: ['x'], expected: 'certo' }], files: {} } } }),
    step('prove_old'),
    done('prove_old', 'ready', { data: { side: 'old', proof: 1, cases: [{ case: 'um', outcome: 'failed', why: 'different', expected: 'certo', observed: 'errado' }] } }),
    step('plan'),
    done('plan', 'planned'),
    step('implement', { tree: 'c' }),
    done('implement', 'done'),
    step('prove', { tree: 'c' }),
    done('prove', 'passed', { data: { side: 'new', proof: 1, cases: [{ case: 'um', outcome: 'passed', expected: 'certo', observed: 'certo\n' }], checks: [] } }),
  ];
}

test('janela, critério 6: o leitor põe em proof o que cada prova viu, com Hoje e a tentativa provada, e o sinal de cada caso', (t) => {
  const world = feed(t);
  writeRun(world, RUN, proved(world), { ticket: FULL });
  const { code, line, err } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual(line.proof, {
    labels: ['Hoje', '1ª'],
    rows: [{ id: 'um', expected: 'certo', cells: [{ mark: '✕', text: 'errado' }, { mark: '✓', text: 'certo' }] }],
  });
});

test('janela, critério 6: com a cópia do ticket alterada, o leitor põe em proof as linhas da prova, e os casos do ticket faltam', (t) => {
  const world = feed(t);
  writeRun(world, RUN, proved(world), { ticket: FULL.replace('### um', '### outro') });
  const { code, line, err } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal('cases' in (line.ticket as object), false);
  const { rows } = line.proof as { rows: { id: string; expected?: string }[] };
  assert.deepEqual(rows.map(({ id, expected }) => [id, expected]), [['um', 'certo']]);
});

/**
 * Um leitor aberto, com a entrada ligada: as linhas inteiras que ele escreve, já lidas como JSON, o que foi para o erro, o código e se
 * ele saiu. Quem o encerra, também numa falha, é o `t.after` do `World`, que mata todo processo com o `HOME` dele.
 */
function follower(world: World, id = RUN) {
  const child = spawn(process.execPath, [FEED, id, '--follow'], { cwd: world.home, env: world.env });
  const f = { child, lido: [] as Record<string, unknown>[], err: '', resto: '', codigo: null as number | null, saiu: false };
  child.stdout.setEncoding('utf8').on('data', (texto: string) => {
    const partes = (f.resto + texto).split('\n');
    f.resto = partes.pop()!;
    for (const linha of partes) f.lido.push(JSON.parse(linha) as Record<string, unknown>);
  });
  child.stderr.setEncoding('utf8').on('data', (texto: string) => (f.err += texto));
  child.on('close', (codigo: number | null) => {
    f.codigo = codigo;
    f.saiu = true;
  });
  return f;
}
type Follower = ReturnType<typeof follower>;

/** Os tipos das linhas que o leitor aberto escreveu, sem os sinais de vida. */
const tipos = (f: Follower): unknown[] => f.lido.filter((linha) => linha.type !== 'alive').map((linha) => linha.type);

/** O evento que acrescenta a mudança: a execução cancelada, com seq 3, como o Ovenbird a grava. */
const ENDED_LINE = `${JSON.stringify({ v: 1, seq: 3, at: AT, type: 'ended', state: 'cancelled' })}\n`;

test('janela, critério 8: o leitor aberto escreve a linha logo e outra em até 2 s depois da mudança, com o sinal de vida aos 5 s, e sai com 0 quando a entrada fecha', async (t) => {
  const world = feed(t).uncached();
  writeRun(world, RUN, [created(world), ASKED]);
  writeRun(world, 'aaaaab', [created(world), ASKED]);
  const f = follower(world);
  await until(() => f.lido.length === 1, 10);
  // A mudança de outra execução, que não aparece neste painel, não escreve nada: só o sinal de vida aparece até aqui.
  const ate = await world.elapsed(() => {
    fs.appendFileSync(world.path('.local', 'state', 'ovenbird', 'runs', 'aaaaab', 'events.jsonl'), ENDED_LINE);
    return until(() => f.lido.some((linha) => linha.type === 'alive'), 10);
  });
  assert.ok(ate >= 4000 && ate <= 6000, `o sinal de vida saiu em ${ate} ms`);
  assert.deepEqual(f.lido.map((linha) => linha.type), ['run', 'alive']);
  const alive = f.lido[1]!;
  assert.deepEqual(Object.keys(alive).sort(), ['at', 'type', 'v']);
  assert.equal(alive.v, 1);
  assert.match(String(alive.at), ISO);
  // A mudança da execução deste painel aparece em até 2 s.
  const depois = await world.elapsed(() => {
    fs.appendFileSync(world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'events.jsonl'), ENDED_LINE);
    return until(() => f.lido.filter((linha) => linha.type === 'run').length === 2, 10);
  });
  assert.ok(depois <= 2000, `a mudança saiu em ${depois} ms`);
  assert.deepEqual(f.lido.filter((linha) => linha.type === 'run').map((linha) => linha.seen), [2, 3]);
  f.child.stdin.end();
  await until(() => f.saiu, 10);
  assert.equal(f.codigo, 0);
  assert.equal(f.err, '');
});

test('janela, critério 9: com o leitor aberto, a execução que some dá a mensagem uma vez, e a linha volta quando ela volta', async (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', RUN);
  const f = follower(world);
  await until(() => tipos(f).length === 1, 10);
  fs.renameSync(dir, world.path('fora'));
  await until(() => tipos(f).length === 2, 10);
  fs.renameSync(world.path('fora'), dir);
  await until(() => tipos(f).length === 3, 10);
  f.child.stdin.end();
  await until(() => f.saiu, 10);
  assert.deepEqual(tipos(f), ['run', 'problem', 'run']);
  assert.deepEqual(f.lido.find((linha) => linha.type === 'problem'), { v: 1, type: 'problem', text: 'Esta execução não existe mais.' });
  assert.equal(f.codigo, 0);
  assert.equal(f.err, '');
});

test('janela, critério 9: com o leitor aberto, um events.jsonl estragado dá uma única linha problem, com o motivo, e a linha volta quando ele é consertado', async (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const file = world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'events.jsonl');
  const tamanho = fs.statSync(file).size;
  const f = follower(world);
  await until(() => tipos(f).length === 1, 10);
  // Uma linha que não é JSON só conta como erro se outra vem depois dela: a última, sem outra depois, é tida como escrita pela metade.
  fs.appendFileSync(file, 'nada\nnada\n');
  // Espera um sinal de vida depois da mensagem: assim várias leituras passam com o arquivo estragado.
  const alivesDepois = (): number => {
    const i = f.lido.findIndex((linha) => linha.type === 'problem');
    return i === -1 ? 0 : f.lido.slice(i + 1).filter((linha) => linha.type === 'alive').length;
  };
  await until(() => alivesDepois() >= 1, 10);
  const problems = f.lido.filter((linha) => linha.type === 'problem');
  assert.equal(problems.length, 1);
  assert.equal(problems[0]!.text, 'Não consigo ler esta execução.');
  assert.ok(typeof problems[0]!.why === 'string' && problems[0]!.why !== '', 'a mensagem traz o motivo');
  fs.truncateSync(file, tamanho);
  await until(() => tipos(f).length === 3, 10);
  f.child.stdin.end();
  await until(() => f.saiu, 10);
  assert.deepEqual(tipos(f), ['run', 'problem', 'run']);
  assert.equal(f.codigo, 0);
  assert.equal(f.err, '');
});

test('janela, critério 8: --follow só vale depois da execução, e qualquer outro argumento é recusado', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const acompanha = world.cli(RUN, '--follow');
  assert.equal(acompanha.code, 0, acompanha.err);
  assert.equal(acompanha.err, '');
  assert.equal(JSON.parse(acompanha.out.trimEnd()).type, 'run');
  const sumiu = world.cli('zzzzzz', '--follow');
  assert.equal(sumiu.code, 0, sumiu.err);
  assert.equal(sumiu.err, '');
  assert.deepEqual(JSON.parse(sumiu.out), { v: 1, type: 'problem', text: 'Esta execução não existe mais.' });
  const recusados: [string[], string][] = [
    [['--follow'], 'falta a execução: node src/run-feed.ts <execução> [--follow]'],
    [['--follow', RUN], 'falta a execução: node src/run-feed.ts <execução> [--follow]'],
    [[RUN, '--follow', '--follow'], 'argumento inesperado: --follow'],
    [[RUN, '--outro'], 'argumento inesperado: --outro'],
    [[RUN, '--outro', '--follow'], 'argumento inesperado: --outro'],
  ];
  for (const [args, msg] of recusados) {
    const { code, out, err } = world.cli(...args);
    assert.equal(code, 1, args.join(' '));
    assert.equal(out, '', args.join(' '));
    assert.equal(err, `${msg}\n`, args.join(' '));
  }
});

// A caixa `Sua vez` de uma aprovação (critérios 13, 14 e 25), lida do disco. O repositório tem `src/a.js`, e o ticket tem um caso e
// `## Scope`, com um arquivo e sem risco: o caminho que o motor sugere é o curto, salvo quando o ticket muda isso.

const SCOPED = '# Lista em ordem\n\n## Problem\n\nA lista sai fora de ordem.\n\n## Cases\n\n### um\n\n- criterion: 1\n- level: command\n- action: pedir\n- expected: ok\n- uses: none\n\n## Scope\n\n- files: src/a.js\n- risk: none\n';
const SHORT_LINE = 'Sugiro o curto: 1 arquivo previsto, 1 caso e nenhum risco.';
const WHY_SAME = 'Os passos são os mesmos nos dois. Se a mudança sair maior que o previsto, eu passo para o completo e aviso.';
const SOURCE_CHANGED = 'O arquivo do ticket mudou depois desta versão, e eu só aprovo a que está nele.';

/** O evento que cria a execução, com a base e a versão 1 do ticket guardadas. */
const createdOn = (world: World, base: string, text = SCOPED): Body => ({
  type: 'run_created',
  project: 'loja',
  flow: 'f',
  base,
  ticket: { version: 1, sha256: sha256(text), found: {}, source: world.path('ticket.md') },
});

/** Um repositório com `src/a.js` no commit de partida. Devolve o commit, que a execução guarda como base. */
function repoWithA(world: World): string {
  commit(world, { 'src/a.js': 'export const a = 1;\n' });
  return spawnSync('git', ['rev-parse', 'HEAD'], { cwd: world.path('repo'), env: world.env, encoding: 'utf8' }).stdout.trim();
}

/** A caixa da última linha `run` que o leitor aberto escreveu. */
function caixaDaUltima(f: { lido: Record<string, unknown>[] }): Record<string, unknown> | undefined {
  return f.lido.filter((linha) => linha.type === 'run').at(-1)?.stop as Record<string, unknown> | undefined;
}

/** Fecha o leitor aberto e confere que ele saiu com 0 e sem erro. */
async function fecha(f: { child: { stdin: { end(): void } }; saiu: boolean; codigo: number | null; err: string }): Promise<void> {
  f.child.stdin.end();
  await until(() => f.saiu, 10);
  assert.equal(f.codigo, 0);
  assert.equal(f.err, '');
}

test('janela, critério 13: o leitor põe na caixa a pergunta com o número de casos do ticket', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal((line.stop as Record<string, unknown>).question, 'Aprova este caso?');
});

test('janela, critério 14: com o curto sugerido, a caixa traz o caminho curto e as respostas Curto, Completo e Ler o ticket de novo', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as Record<string, unknown>;
  assert.deepEqual(stop.paths, { chosen: 'short', locked: false, line: SHORT_LINE, why: WHY_SAME });
  assert.deepEqual((stop.options as { verdict: string }[]).map(({ verdict }) => verdict), ['approved_short', 'approved', 'change_ticket']);
});

test('janela, critério 14: com quatro arquivos previstos, o caminho sugerido é o completo, com a frase dos arquivos', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  const text = SCOPED.replace('- files: src/a.js', '- files: src/a.js, src/b.js, src/c.js, src/d.js');
  writeRun(world, RUN, [createdOn(world, base, text), ASKED], { ticket: text });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal((line.stop as { paths: { line: string } }).paths.line, 'Sugiro o completo: são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3.');
});

test('janela, critério 14: com risco de dinheiro no ticket, o completo fica trancado e a linha diz Só o completo', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  const text = SCOPED.replace('- risk: none', '- risk: money');
  writeRun(world, RUN, [createdOn(world, base, text), ASKED], { ticket: text });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const paths = (line.stop as { paths: Record<string, unknown> }).paths;
  assert.equal(paths.locked, true);
  assert.equal(paths.line, 'Só o completo: o ticket declara risco de dinheiro.');
});

test('janela, critério 14: sem a pasta do repositório, a linha segue com stop e sem paths', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [createdOn(world, 'a'.repeat(40)), ASKED], { ticket: SCOPED });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal((line.stop as Record<string, unknown>).question, 'Aprova este caso?');
  assert.equal((line.stop as Record<string, unknown>).paths, undefined);
});

test('janela, critério 25: com a cópia do ticket alterada, a caixa diz o que houve e só deixa ler o ticket de novo', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: `${SCOPED}\nmudou\n` });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as { question: string; errors: string[]; options: { verdict: string }[]; paths?: unknown };
  assert.equal(stop.question, 'Aprova este ticket?');
  assert.equal(stop.errors.length, 1);
  assert.match(stop.errors[0]!, /^a cópia da versão 1 do ticket foi alterada: /);
  assert.equal(stop.paths, undefined);
  assert.deepEqual(stop.options.map(({ verdict }) => verdict), ['change_ticket']);
});

test('janela, critério 25: com a cópia do ticket ausente, a frase diz que ela sumiu', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  fs.rmSync(world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'ticket.md'));
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.match(String((line.stop as { errors: string[] }).errors[0]), /^a cópia da versão 1 do ticket sumiu: /);
});

test('janela, critério 25: com o arquivo de origem mudado, a caixa diz a frase e não deixa aprovar o curto', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  fs.writeFileSync(world.path('ticket.md'), `${SCOPED}\nmudou\n`);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as { errors: string[]; paths?: unknown; options: { verdict: string }[] };
  assert.deepEqual(stop.errors, [SOURCE_CHANGED]);
  assert.equal(stop.paths, undefined);
  assert.deepEqual(stop.options.map(({ verdict }) => verdict), ['change_ticket']);
});

test('janela, critério 25: com o arquivo de origem apagado, não há erro e a caixa deixa aprovar', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as { errors?: string[]; options: { verdict: string }[] };
  assert.equal(stop.errors, undefined);
  assert.deepEqual(stop.options.map(({ verdict }) => verdict), ['approved_short', 'approved', 'change_ticket']);
});

test('janela, critério 25: os erros que o motor gravou num wait_over saem um por item, sem paths e sem resposta de aprovar', (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [
    createdOn(world, base),
    ASKED,
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
    { type: 'waiting_on', step: 'approve', by: 'ticket', reason: 'dependency', on: [] },
    { type: 'wait_over', step: 'approve', how: 'ready', on: [], found: {}, errors: ['o ticket ficou sem caso', 'o caminho mudou'] },
    ASKED,
  ], { ticket: SCOPED });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as { errors: string[]; paths?: unknown; options: { verdict: string }[] };
  assert.deepEqual(stop.errors, ['o ticket ficou sem caso', 'o caminho mudou']);
  assert.equal(stop.paths, undefined);
  assert.deepEqual(stop.options.map(({ verdict }) => verdict), ['change_ticket']);
});

test('janela, critério 14: a sugestão guardada não é lida de novo enquanto a base e o ticket não mudam; com o erro, a caixa volta igual', async (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  const f = follower(world);
  await until(() => caixaDaUltima(f)?.paths !== undefined, 10);
  const primeiro = caixaDaUltima(f)!.paths;
  // Sem o repositório, a sugestão guardada continua valendo: o que muda a linha é a origem.
  fs.rmSync(world.path('repo'), { recursive: true });
  fs.writeFileSync(world.path('ticket.md'), `${SCOPED}\nmudou\n`);
  await until(() => caixaDaUltima(f)?.errors !== undefined, 10);
  assert.equal(caixaDaUltima(f)!.paths, undefined);
  fs.rmSync(world.path('ticket.md'));
  await until(() => caixaDaUltima(f)?.paths !== undefined, 10);
  assert.deepEqual(caixaDaUltima(f)!.paths, primeiro);
  await fecha(f);
});

test('janela, critério 14: um erro ao ler a sugestão não fica guardado: a leitura seguinte tenta de novo e traz o caminho', async (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  fs.renameSync(world.path('repo'), world.path('repo-longe'));
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED });
  const f = follower(world);
  await until(() => caixaDaUltima(f) !== undefined, 10);
  assert.equal(caixaDaUltima(f)!.paths, undefined);
  fs.renameSync(world.path('repo-longe'), world.path('repo'));
  await until(() => caixaDaUltima(f)?.paths !== undefined, 10);
  assert.equal((caixaDaUltima(f)!.paths as { chosen: string }).chosen, 'short');
  await fecha(f);
});

test('janela, critério 14: uma versão nova do ticket muda a sugestão: o risco de dinheiro da versão 2 tranca o caminho', async (t) => {
  const world = feed(t);
  const base = repoWithA(world);
  const dois = SCOPED.replace('- risk: none', '- risk: money');
  writeRun(world, RUN, [createdOn(world, base), ASKED], { ticket: SCOPED, copies: { 2: dois } });
  const f = follower(world);
  await until(() => (caixaDaUltima(f)?.paths as { locked?: boolean } | undefined)?.locked === false, 10);
  // A versão 2 entra numa gravação só: a resposta que pede o ticket de novo, e a pergunta de aprovar outra vez.
  const eventos = world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'events.jsonl');
  fs.appendFileSync(eventos, [
    JSON.stringify({ v: 1, seq: 3, at: AT, type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: sha256(dois), found: {} } }),
    JSON.stringify({ v: 1, seq: 4, at: AT, ...ASKED }),
  ].join('\n') + '\n');
  await until(() => (caixaDaUltima(f)?.paths as { locked?: boolean } | undefined)?.locked === true, 10);
  await fecha(f);
});

const PASSED_A = { case: 'a', outcome: 'passed', expected: '0', observed: '0' };
const FAILED_B = { case: 'b', outcome: 'failed', why: 'different', expected: '15', observed: '2' };
const MISSING_STOP = { reason: 'missing', tried: ['li o README', ' ', 'procurei no código'] };

test('janela, critério 26: o leitor põe na caixa de uma pergunta o que foi perguntado, o motivo e o que foi tentado, sem intro quando nada foi provado', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [
    created(world),
    ASKED,
    APPROVED,
    { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'write_proof', verdict: 'product_question', summary: 'Não sei a cidade.', data: { stop: MISSING_STOP } },
    { type: 'asked', step: 'ask_tester', question: 'Responde?', options: ['continue'] },
  ]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.heading, 'Decidir o que apareceu');
  assert.equal('intro' in line, false);
  const { ago, ...stop } = line.stop as Record<string, unknown>;
  assert.equal(typeof ago, 'string');
  assert.deepEqual(stop, {
    since: AT,
    question: 'Quem escreve a prova tem uma dúvida. Como seguir?',
    why: 'Não sei a cidade.',
    reason: 'Falta um fato, acesso ou dependência que só outra pessoa tem.',
    tried: ['li o README', 'procurei no código'],
    act: 'answer',
    options: [
      { verdict: 'continue', title: 'Continuar', help: 'o próximo passo é Escrever a prova' },
      { verdict: 'change_ticket', title: 'Mudar o ticket', help: `edite ${world.path('ticket.md')} antes de clicar; você aprova de novo` },
    ],
    textGoesTo: 'continue',
    cancel: {
      title: 'Cancelar esta execução?',
      line: '“Frete grátis” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.',
      points: ['O ticket, o registro e a mudança feita até aqui ficam guardados.', 'Nenhuma branch é criada.'],
      button: 'Cancelar a execução',
    },
  });
});

test('janela, critério 26: uma execução parada em ask_unproven traz o intro com a contagem da última tentativa provada', (t) => {
  const world = feed(t);
  const proof = { side: 'new', proof: 1, checks: [], cases: [PASSED_A, FAILED_B] };
  writeRun(world, RUN, [
    created(world),
    ASKED,
    APPROVED,
    { type: 'step_started', step: 'implement', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'implement', verdict: 'done' },
    { type: 'step_started', step: 'prove', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'prove', verdict: 'inconclusive', summary: 'Prova.', data: proof },
    { type: 'asked', step: 'ask_unproven', question: 'Isto ficou sem prova. Aceita assim?', options: ['accept'] },
  ]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.intro, '1 de 2 casos passaram na 1ª tentativa.');
  assert.equal((line.stop as Record<string, unknown>).act, 'answer');
});

test('janela, critério 27: as respostas da caixa trazem o caminho do ticket no apoio de Mudar o ticket', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false }, { type: 'step_finished', step: 'write_proof', verdict: 'product_question', summary: 'Dúvida.', data: {} }, { type: 'asked', step: 'ask_tester', question: 'Responde?', options: ['continue'] }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual((line.stop as { options: unknown }).options, [
    { verdict: 'continue', title: 'Continuar', help: 'o próximo passo é Escrever a prova' },
    { verdict: 'change_ticket', title: 'Mudar o ticket', help: `edite ${world.path('ticket.md')} antes de clicar; você aprova de novo` },
  ]);
});

test('janela, critério 29: o leitor põe em textGoesTo a resposta que leva a quem escreve a prova, e a caixa de uma aprovação não traz o campo', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false }, { type: 'step_finished', step: 'write_proof', verdict: 'product_question', summary: 'Dúvida.', data: {} }, { type: 'asked', step: 'ask_tester', question: 'Responde?', options: ['continue'] }]);
  assert.equal((readRun(world).line.stop as Record<string, unknown>).textGoesTo, 'continue');
  const approval = feed(t);
  writeRun(approval, RUN, [created(approval), ASKED]);
  assert.equal('textGoesTo' in (readRun(approval).line.stop as object), false);
});

// Parada por limite (critérios 31 e 32): o leitor põe a caixa de retomar, com o gasto e o que retomar libera.
const RUNTIME_LIMITS = '{"version":1,"roles":{"tester":{"program":"claude-code","model":"sonnet","effort":"medium"}},"limits":{"usd":2,"minutes":30}}';
const TO_IMPLEMENT = (() => {
  const flow = JSON.parse(EXAMPLE) as { steps: { approve: { next: Record<string, string> } } };
  flow.steps.approve.next.approved = 'implement';
  flow.steps.approve.next.approved_short = 'implement';
  return JSON.stringify(flow);
})();
const WRITING = { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false, session: 's1' };
const timePause = (usd: number, seconds: number, step = 'write_proof'): Body => ({ type: 'paused', step, reason: 'time_limit', detail: 'acabou', usage: { usd, seconds, models: ['sonnet'] } });

test('janela, critério 31: o leitor põe numa parada de tempo o título, a frase, a caixa de retomar e o gasto, com o limite de runtime.json', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, timePause(1.12, 1859)], { runtime: RUNTIME_LIMITS });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, 'Parei no limite de tempo. O que já foi feito está guardado.');
  assert.deepEqual(line.usage, { minutes: 30, of_minutes: 30, usd: 1.12, of_usd: 2 });
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'O tempo acabou no meio de Escrever a prova. Continuo?');
  assert.equal('why' in stop, false);
  assert.deepEqual(stop.resume, { label: 'Retomar com mais 30 min', line: 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.' });
});

test('janela, critério 31: depois de duas paradas de tempo com uma retomada no meio, o rótulo segue com 30 min e o gasto mostra 60 min liberados', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [
    created(world), ASKED, APPROVED, WRITING, timePause(0.5, 1800),
    { type: 'resumed', step: 'write_proof', reason: 'time_limit' },
    { ...WRITING, interrupted: true }, timePause(0.25, 1859),
  ], { runtime: RUNTIME_LIMITS });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual(line.usage, { minutes: 60, of_minutes: 60, usd: 0.75, of_usd: 2 });
  assert.equal((line.stop as { resume: { label: string } }).resume.label, 'Retomar com mais 30 min');
});

test('janela, critério 31: um implementador com o opencode segue de Implementar, com a aprovação curta que leva a ele', (t) => {
  const world = feed(t);
  const runtime = '{"version":1,"roles":{"implementer":{"program":"opencode","model":"opencode/deepseek-v4.1-flash-free"}},"limits":{"usd":2,"minutes":30}}';
  writeRun(world, RUN, [created(world), ASKED, { ...APPROVED, verdict: 'approved_short' }, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's1' }, timePause(0.5, 60, 'implement')], { flow: TO_IMPLEMENT, runtime });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.heading, 'Implementar');
  assert.equal((line.stop as { resume: { line: string } }).resume.line, 'Retomar segue de Implementar, com um limite igual ao primeiro.');
});

test('janela, critério 31: com a aprovação curta que leva a Implementar e o Claude Code, a linha continua a mesma conversa', (t) => {
  const world = feed(t);
  const runtime = '{"version":1,"roles":{"implementer":{"program":"claude-code","model":"sonnet","effort":"medium"}},"limits":{"usd":2,"minutes":30}}';
  writeRun(world, RUN, [created(world), ASKED, { ...APPROVED, verdict: 'approved_short' }, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's1' }, timePause(0.5, 60, 'implement')], { flow: TO_IMPLEMENT, runtime });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal((line.stop as { resume: { line: string } }).resume.line, 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.');
});

test('janela, critério 31: um runtime.json que não é JSON tira o limite e o programa: Retomar, segue da etapa, e o gasto sem of_', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, timePause(1.12, 1859)], { runtime: '{não é json' });
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual(line.usage, { minutes: 30, usd: 1.12 });
  assert.deepEqual((line.stop as { resume: unknown }).resume, { label: 'Retomar', line: 'Retomar segue de Escrever a prova, com um limite igual ao primeiro.' });
});

test('janela, critério 32: o limite do plano traz o why com a hora da volta, e a cota gratuita e o crédito pago trazem só a pergunta e o botão', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'paused', step: 'write_proof', reason: 'usage_limit', detail: 'acabou', resets_at: '2026-12-02T15:04:00.000Z' }], { runtime: RUNTIME_LIMITS });
  const plan = readRun(world);
  assert.equal(plan.code, 0, plan.err);
  const planStop = plan.line.stop as Record<string, unknown>;
  assert.equal(planStop.question, 'O limite do seu plano acabou no meio de Escrever a prova. Continuo?');
  assert.equal(planStop.why, 'O limite volta em 02/12, às 15:04.');
  assert.deepEqual(planStop.resume, { label: 'Retomar', line: 'Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez.' });
  assert.equal('intro' in plan.line, false);
  assert.equal('usage' in plan.line, false);
  for (const [reason, question] of [['free_limit', 'A cota gratuita do opencode acabou no meio de Escrever a prova. Continuo?'], ['paid_credits', 'O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?']] as const) {
    const other = feed(t);
    writeRun(other, RUN, [created(other), ASKED, APPROVED, WRITING, { type: 'paused', step: 'write_proof', reason, detail: 'acabou' }], { runtime: RUNTIME_LIMITS });
    const { code, err, line } = readRun(other);
    assert.equal(code, 0, err);
    const stop = line.stop as Record<string, unknown>;
    assert.equal(stop.question, question);
    assert.equal('why' in stop, false);
    assert.deepEqual(stop.resume, { label: 'Retomar', line: 'Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez.' });
  }
});

// Janela, critérios 33 e 35: a caixa de uma queda e de uma falha no disco, do que só o terminal resolve, e da nova prova abandonada pela metade.

/** O botão que retoma uma queda ou uma falha, como o leitor o escreve. */
const RESUME_BUTTON = { label: 'Retomar deste passo', line: 'Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam.' };
/** A frase de uma parada que o quadro não conhece. */
const UNKNOWN_STOP = 'A execução parou por um motivo que esta janela não conhece.';
/** Um passo que começa, e um que termina com o veredito dado. */
const startsStep = (step: string, extra: Body = {}): Body => ({ type: 'step_started', step, visit: 1, interrupted: false, ...extra });
const endsStep = (step: string, verdict: string, extra: Body = {}): Body => ({ type: 'step_finished', step, verdict, ...extra });

/** Uma entrega feita com a base `a`, até o fim: a entrega de antes da nova prova. */
function deliveryOf(world: World): Body[] {
  return [
    { ...created(world), base: 'a' },
    ASKED,
    APPROVED,
    startsStep('write_proof'),
    endsStep('write_proof', 'proof_ready', { data: { proof: { number: 1, cases: [], files: {} } } }),
    startsStep('prove_old'),
    endsStep('prove_old', 'ready', { data: { side: 'old', proof: 1, cases: [] } }),
    startsStep('plan'),
    endsStep('plan', 'planned', { data: { plan: { files: [], steps: [] } } }),
    startsStep('implement'),
    endsStep('implement', 'done', { data: { changed: true } }),
    startsStep('prove', { tree: 'c' }),
    endsStep('prove', 'passed', { data: { side: 'new', proof: 1, cases: [], checks: [] } }),
    startsStep('review'),
    endsStep('review', 'skipped'),
    startsStep('deliver'),
    endsStep('deliver', 'done', { data: { delivery: { branch: 'fix/x', commit: 'b', base: 'a', attention: [] } } }),
    { type: 'ended', state: 'delivered' },
  ];
}

/** A nova prova: a entrega reaberta sobre a base `b`, provada de novo, e entregue outra vez, sem o `ended` final. */
function newProofOf(world: World): Body[] {
  return [
    ...deliveryOf(world),
    { type: 'reopened', step: 'deliver', base: 'b', tree: 'd' },
    startsStep('prove_old'),
    endsStep('prove_old', 'ready_changed', { data: { side: 'old', proof: 1, cases: [] } }),
    startsStep('prove', { tree: 'd' }),
    endsStep('prove', 'passed', { data: { side: 'new', proof: 1, cases: [], checks: [] } }),
    startsStep('review'),
    endsStep('review', 'skipped'),
    startsStep('deliver'),
    endsStep('deliver', 'done', { data: { delivery: { branch: 'fix/x', commit: 'c', base: 'b', attention: [] } } }),
  ];
}

test('janela, critério 33: uma execução que caiu traz a hora da queda pelo arquivo, a pergunta, o lugar e o botão que retoma', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING]);
  const file = world.path('.local', 'state', 'ovenbird', 'runs', RUN, 'events.jsonl');
  const when = new Date('2026-12-01T14:32:00.000Z');
  fs.utimesSync(file, when, when);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, 'O Ovenbird caiu em 01/12, às 14:32');
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'A execução parou sem terminar. Retomo?');
  assert.equal(stop.why, 'O Ovenbird caiu no meio de Escrever a prova.');
  assert.equal(stop.since, '2026-12-01T14:32:00.000Z');
  // `ago` depende da hora em que o teste roda: confere-se só o formato.
  assert.match(String(stop.ago), /^(agora|há \d+ (min|h|dias?))$/);
  assert.deepEqual(stop.resume, RESUME_BUTTON);
});

test('janela, critério 33: uma falha gravada traz o título, a frase do passo, Retomo? com o motivo e o botão que retoma', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'failed', step: 'write_proof', reason: 'agent_failed', detail: 'o programa saiu com 1' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.heading, 'Escrever a prova');
  assert.equal(line.intro, 'A execução falhou em Escrever a prova.');
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'Retomo?');
  assert.equal(stop.why, 'o programa saiu com 1');
  assert.deepEqual(stop.resume, RESUME_BUTTON);
});

test('janela, critério 33: uma falha de testes do projeto no disco traz a frase do quadro em intro', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'failed', step: 'write_proof', reason: 'checks_failing', detail: '' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal(line.intro, 'Os testes do projeto já falham antes da mudança.');
  assert.equal((line.stop as Record<string, unknown>).question, 'Retomo?');
});

test('janela, critério 35: uma parada que o quadro não conhece traz o motivo gravado, o terminal, e nem botão nem comando', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'paused', step: 'write_proof', reason: 'lua_cheia', detail: 'x' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal('intro' in line, false);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, UNKNOWN_STOP);
  assert.equal(stop.why, 'lua_cheia');
  assert.equal('resume' in stop, false);
  assert.equal('hint' in stop, false);
});

test('janela, critério 35: uma falha gravada sem o passo é terminal, com o motivo gravado e sem botão', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'failed', reason: 'agent_failed', detail: 'o programa saiu com 1' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal('intro' in line, false);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, UNKNOWN_STOP);
  assert.equal(stop.why, 'agent_failed');
  assert.equal('resume' in stop, false);
});

test('janela, critério 35: uma nova prova abandonada pela metade traz a pergunta, sem comando, sem título, motivo, intro nem botão', (t) => {
  const world = feed(t);
  writeRun(world, RUN, newProofOf(world));
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', RUN);
  fs.writeFileSync(path.join(dir, 'entrega.md'), 'Entrega nova.\n');
  fs.mkdirSync(path.join(dir, 'deliveries', '1'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'deliveries', '1', 'entrega.md'), 'Entrega nova.\n');
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal('heading' in line, false);
  assert.equal('intro' in line, false);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'terminal');
  assert.equal(stop.question, 'A nova prova estava sendo abandonada e parou no meio.');
  assert.equal('hint' in stop, false);
  assert.equal('why' in stop, false);
  assert.equal('resume' in stop, false);
});

test('janela, critério 35: com a entrega de antes diferente, a nova prova não está abandonada, e a linha é a caixa da queda', (t) => {
  const world = feed(t);
  writeRun(world, RUN, newProofOf(world));
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', RUN);
  fs.writeFileSync(path.join(dir, 'entrega.md'), 'Entrega nova.\n');
  fs.mkdirSync(path.join(dir, 'deliveries', '1'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'deliveries', '1', 'entrega.md'), 'Entrega antiga.\n');
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal('heading' in line, false);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'A execução parou sem terminar. Retomo?');
});

test('janela, critério 35: com a entrega de antes trocada por um link que aponta para ele mesmo, a conferência falha e a linha é a caixa da queda', (t) => {
  const world = feed(t);
  writeRun(world, RUN, newProofOf(world));
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', RUN);
  fs.writeFileSync(path.join(dir, 'entrega.md'), 'Entrega nova.\n');
  fs.mkdirSync(path.join(dir, 'deliveries', '1'), { recursive: true });
  const loop = path.join(dir, 'deliveries', '1', 'entrega.md');
  fs.symlinkSync(loop, loop);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'resume');
  assert.equal(stop.question, 'A execução parou sem terminar. Retomo?');
});

/** O `cancel` de uma execução que sai do quadro, com os itens dados, como o leitor o escreve. */
const CANCEL_RUN = (...points: string[]) => ({
  title: 'Cancelar esta execução?',
  line: '“Frete grátis” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.',
  points,
  button: 'Cancelar a execução',
});
/** O `cancel` de abandonar uma nova prova, com a branch da entrega que volta a valer. */
const ABANDON_RUN = (branch: string) => ({
  title: 'Abandonar a nova prova?',
  line: `“Frete grátis” volta a valer como foi entregue, na branch ${branch}. O que a nova prova fez não fica guardado.`,
  button: 'Abandonar a nova prova',
});
const FICA_RUN = 'O ticket, o registro e a mudança feita até aqui ficam guardados.';
const SEM_BRANCH_RUN = 'Nenhuma branch é criada.';

test('janela, critério 36: o leitor põe o cancelar numa parada por créditos, com o gasto da etiqueta', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'paused', step: 'write_proof', reason: 'paid_credits', detail: 'acabou', usage: { usd: 0.47, seconds: 60, models: ['sonnet'] } }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual((line.stop as Record<string, unknown>).cancel, CANCEL_RUN(FICA_RUN, SEM_BRANCH_RUN, 'O gasto até aqui, US$ 0,47, continua contado.'));
});

test('janela, critério 36: uma aprovação sem gasto traz o cancelar só com os dois itens fixos', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual((line.stop as Record<string, unknown>).cancel, CANCEL_RUN(FICA_RUN, SEM_BRANCH_RUN));
});

test('janela, critério 36: uma queda depois de a branch ser gravada não traz o item de nenhuma branch', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [...deliveryOf(world).slice(0, 16), { type: 'branching', step: 'deliver', branch: 'fix/x', commit: 'b', base: 'a' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.equal((line.stop as Record<string, unknown>).act, 'resume');
  assert.deepEqual((line.stop as Record<string, unknown>).cancel, CANCEL_RUN(FICA_RUN));
});

test('janela, critério 36: um lua_cheia é só do terminal, e a linha não traz cancelar', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [created(world), ASKED, APPROVED, WRITING, { type: 'paused', step: 'write_proof', reason: 'lua_cheia', detail: 'x' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'terminal');
  assert.equal('cancel' in stop, false);
});

test('janela, critério 38: uma nova prova parada em prove_old traz Abandonar a nova prova, com a branch da entrega de antes', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [...deliveryOf(world), { type: 'reopened', step: 'deliver', base: 'b', tree: 'd' }, startsStep('prove_old'), { type: 'paused', step: 'prove_old', reason: 'paid_credits', detail: 'acabou' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'resume');
  assert.deepEqual(stop.cancel, ABANDON_RUN('fix/x'));
});

test('janela, critério 38: uma nova prova que já gravou outra branch e caiu diz a branch da entrega de antes, fix/x', (t) => {
  const world = feed(t);
  writeRun(world, RUN, [...newProofOf(world).slice(0, -1), { type: 'branching', step: 'deliver', branch: 'fix/x-2', commit: 'c', base: 'b' }]);
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  assert.deepEqual((line.stop as Record<string, unknown>).cancel, ABANDON_RUN('fix/x'));
});

test('janela, critério 38: uma nova prova abandonada pela metade, no disco, é terminal sem hint nem resume, com o cancelar que diz fix/x', (t) => {
  const world = feed(t);
  writeRun(world, RUN, newProofOf(world));
  const dir = world.path('.local', 'state', 'ovenbird', 'runs', RUN);
  fs.writeFileSync(path.join(dir, 'entrega.md'), 'Entrega nova.\n');
  fs.mkdirSync(path.join(dir, 'deliveries', '1'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'deliveries', '1', 'entrega.md'), 'Entrega nova.\n');
  const { code, err, line } = readRun(world);
  assert.equal(code, 0, err);
  const stop = line.stop as Record<string, unknown>;
  assert.equal(stop.act, 'terminal');
  assert.equal('hint' in stop, false);
  assert.equal('resume' in stop, false);
  assert.deepEqual(stop.cancel, ABANDON_RUN('fix/x'));
});
