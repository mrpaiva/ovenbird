import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { test, type TestContext } from 'node:test';
import { readTicket } from '../src/ticket/ticket.ts';
import { approvedFlow, approvedScripts, ticket } from './tickets.ts';
import { kill, until, World } from './world.ts';

async function approving(t: TestContext, scripts: Record<string, string> = approvedScripts): Promise<[World, string]> {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts });
  const id = world.run();
  assert.equal((await world.settled(id)).state, 'waiting');
  return [world, id];
}

test('T1: run guarda a versão 1 com origem e resumo, e para na aprovação sem executar nada', async (t) => {
  const [world, id] = await approving(t);
  const [created, asked] = world.events(id);
  assert.deepEqual(created, {
    ...created, type: 'run_created',
    ticket: { version: 1, source: world.path('ticket.md'), sha256: createHash('sha256').update(ticket()).digest('hex'), found: {} },
  });
  assert.equal(fs.readFileSync(world.runPath(id, 'ticket.md'), 'utf8'), ticket());
  assert.deepEqual(world.story(id), ['run_created', 'asked approve']);
  assert.equal(asked!.type, 'asked');
  assert.deepEqual(world.seen('build'), []);
});

test('T2: status na aprovação mostra versão, tipo, critérios, casos, nomes e a cópia', async (t) => {
  const [world, id] = await approving(t);
  const { out } = world.cli('status', id);
  assert.ok(out.includes(`versão do ticket: 1 (espera aprovação): ${world.runPath(id, 'ticket.md')}`), out);
  assert.match(out, /^tipo: defect$/m);
  const shown = out.slice(out.indexOf('critério 1'), out.indexOf('\npergunta:'));
  assert.equal(shown, `critério 1: WHEN o tema é escuro THEN the system SHALL desenhar o botão com a cor \`#0af\`
  case-1 (command)
    ação: rodar \`npm run theme -- dark\`
    esperado: a saída contém \`button: #0af\`
    usa: nada interno
    código antigo: precisa falhar

critério 2: The system SHALL manter a cor do botão no tema claro
  - tema claro → \`#036\`
  case-2 (api)
    ação: chamar \`formatColor\`
    esperado: devolve \`#036\`
    usa: formatColor (definido no ticket)

nomes que o ticket define:
  formatColor: função exportada em \`src/color.ts\`; recebe o tema
`);
  assert.match(out, /respostas possíveis: approved, change_ticket, cancel/);
});

test('T2: status --json traz o mesmo no campo ticket', async (t) => {
  const [world, id] = await approving(t);
  const { ticket: given } = world.status(id);
  assert.equal(given.version, 1);
  assert.equal(given.approved, false);
  assert.equal(given.path, world.runPath(id, 'ticket.md'));
  assert.equal(given.kind, 'defect');
  assert.deepEqual(given.criteria.map((c: { id: string }) => c.id), ['1', '2']);
  assert.deepEqual(given.cases[1], {
    id: 'case-2', criterion: '2', level: 'api', action: 'chamar `formatColor`', expected: 'devolve `#036`', uses: ['formatColor'],
  });
  assert.deepEqual(given.names, [{ name: 'formatColor', text: 'função exportada em `src/color.ts`; recebe o tema' }]);
});

test('T3: depois de approved, todo passo recebe o texto e os casos da versão aprovada', async (t) => {
  const [world, id] = await approving(t, { ...approvedScripts, build: `fs.rmSync(home + '/ticket.md'); reply({ verdict: 'done' });` });
  assert.equal(world.cli('answer', id, 'approved').code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  for (const step of ['build', 'prove']) {
    const [input] = world.seen(step) as unknown as Record<string, unknown>[];
    assert.equal(input!.ticket, ticket());
    assert.deepEqual(input!.approved, {
      version: 1,
      path: world.runPath(id, 'ticket.md'),
      kind: 'defect',
      criteria: [
        { id: '1', text: 'WHEN o tema é escuro THEN the system SHALL desenhar o botão com a cor `#0af`' },
        { id: '2', text: 'The system SHALL manter a cor do botão no tema claro\n- tema claro → `#036`' },
      ],
      cases: [
        { id: 'case-1', criterion: '1', level: 'command', action: 'rodar `npm run theme -- dark`', expected: 'a saída contém `button: #0af`', uses: [], old_code: 'fails' },
        { id: 'case-2', criterion: '2', level: 'api', action: 'chamar `formatColor`', expected: 'devolve `#036`', uses: ['formatColor'] },
      ],
      names: [{ name: 'formatColor', text: 'função exportada em `src/color.ts`; recebe o tema' }],
      found: {},
    });
  }
});

test('T4: só ovenbird answer aprova: nem a linha Approved do arquivo, nem o tempo', async (t) => {
  const world = new World(t).write({
    ticket: ticket({ kind: '**Approved**: 2026-12-24 - user: "pode seguir"\n**Kind**: defect' }), flow: approvedFlow(), scripts: approvedScripts,
  });
  const id = world.run();
  assert.equal((await world.settled(id)).state, 'waiting');
  const file = world.runPath(id, 'events.jsonl');
  const old = new Date(Date.now() - 30 * 86400_000).toISOString();
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"at":"[^"]+"/g, `"at":"${old}"`));
  const status = world.status(id);
  assert.equal(status.state, 'waiting');
  assert.equal(status.ticket.approved, false);
  assert.deepEqual(world.seen('build'), []);
});

for (const [name, damage] of [
  ['alterada', (file: string) => fs.appendFileSync(file, '\n3. The system SHALL apagar tudo\n')],
  ['apagada', (file: string) => fs.rmSync(file)],
  ['trocada por uma pasta', (file: string) => { fs.rmSync(file); fs.mkdirSync(file); }],
] as const) {
  test(`T5: com a cópia ${name}, approved é recusado, status avisa e cancel funciona`, async (t) => {
    const [world, id] = await approving(t);
    damage(world.runPath(id, 'ticket.md'));
    const before = world.events(id);
    const refused = world.cli('answer', id, 'approved');
    assert.equal(refused.code, 1);
    assert.match(refused.err, /a cópia da versão 1 do ticket (foi alterada|sumiu)/);
    assert.deepEqual(world.events(id), before);
    const { out } = world.cli('status', id);
    assert.match(out, /aviso: a cópia da versão 1 do ticket (foi alterada|sumiu)/);
    assert.match(out, /pergunta: Aprova o ticket e o roteiro\?/);
    assert.doesNotMatch(out, /critério|apagar tudo/);
    assert.equal(world.status(id).state, 'waiting');
    // As duas saídas funcionam: o comando e a resposta que cancela.
    assert.equal(world.cli(...(name === 'alterada' ? ['cancel', id] : ['answer', id, 'cancel'])).code, 0);
    assert.equal((await world.settled(id)).state, 'cancelled');
  });
}

test('T5: resume com a cópia alterada vira ticket_altered sem executar passo; restaurada, continua', async (t) => {
  const [world, id] = await approving(t, {
    ...approvedScripts, build: `if (!input.interrupted) await sleep(60000); reply({ verdict: 'done' });`,
  });
  world.cli('answer', id, 'approved');
  await until(() => world.seen('build').length === 1);
  kill(world.conductor());
  await until(() => world.processes().length === 0);
  const copy = world.runPath(id, 'ticket.md');
  fs.writeFileSync(copy, ticket({ title: 'Outro' }));
  for (let i = 0; i < 2; i++) {
    if (i === 1) fs.rmSync(copy);
    assert.equal(world.cli('resume', id).code, 0);
    const status = await world.settled(id);
    assert.equal(status.state, 'failed');
    assert.equal(status.reason, 'ticket_altered');
  }
  assert.equal(world.seen('build').length, 1);
  fs.writeFileSync(copy, ticket());
  world.cli('resume', id);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(world.seen('build').map((s) => [s.visit, s.interrupted]), [[1, false], [1, true]]);
});

test('T6: contradição achada por um passo vira pergunta, e nada roda até a resposta', async (t) => {
  const [world, id] = await approving(t, {
    ...approvedScripts, build: `reply({ verdict: 'contradiction', summary: 'o critério 1 pede azul e o 2 pede vermelho' });`,
  });
  world.cli('answer', id, 'approved');
  assert.equal((await world.settled(id)).state, 'waiting');
  assert.match(world.cli('status', id).out, /build \(contradiction\): o critério 1 pede azul e o 2 pede vermelho/);
  assert.equal(world.story(id).at(-1), 'asked ask');
  assert.deepEqual(world.processes(), []);
  assert.deepEqual(world.seen('prove'), []);
});

test('T10: os critérios da spec da Fluxo são lidos como estão', () => {
  const plan = fs.readFileSync(new URL('../.specs/features/fluxo/plan.md', import.meta.url), 'utf8');
  const { ticket: read, errors } = readTicket(plan);
  assert.equal(read.criteria.length, 32);
  // Só falta o que o TLC não escreve.
  assert.deepEqual(errors, ['falta a linha **Kind**: feature, ou **Kind**: defect, antes da primeira seção', 'falta a seção ## Cases']);
});
