import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { branchName } from '../src/repository/branch.ts';
import { commitMessage, type Facts } from '../src/delivery/delivery.ts';
import { branchPrefixes, mergedBranch } from '../src/repository/habits.ts';
import type { ShownCheck } from '../src/proof/proof-report.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { DeliveryWorld, promise, promised } from './deliveries.ts';
import { assertState } from './proofs.ts';
import { ENGLISH, english, HabitWorld } from './repositories.ts';

for (const [name, names, taken, expected] of [
  ['três nomes ao todo já são um costume', ['fix/a', 'fix/b', 'feature/c'], [], { defect: 'fix', feature: 'feature' }],
  ['dois não são', ['fix/a', 'feature/c', 'release/1', 'hotfix/2', 'ovenbird/x', 'dependabot/npm/fix/a'], [], undefined],
  ['o mesmo nome conta uma vez', ['fix/a', 'fix/a', 'fix/a', 'feature/c'], [], undefined],
  ['vale o mais usado de cada tipo', ['bugfix/a', 'bugfix/b', 'fix/c', 'feat/d', 'feat/e', 'feature/f'], [], { defect: 'bugfix', feature: 'feat' }],
  ['no empate, fix e feature', ['bugfix/a', 'fix/c', 'feat/d', 'feature/f'], [], { defect: 'fix', feature: 'feature' }],
  ['sem nenhum do tipo, fix e feature', ['feat/d', 'feat/e', 'feat/f'], [], { defect: 'fix', feature: 'feat' }],
  ['uma branch chamada fix tira só esse', ['feature/a', 'feature/b', 'feature/c'], ['fix'], { feature: 'feature' }],
  ['um começo sem nada depois não é um nome', ['fix/', 'feature/b', 'feature/c'], [], undefined],
] as const) {
  test(`R13: ${name}`, () => assert.deepEqual(branchPrefixes(names, taken), expected));
}

test('R13: o nome vem do título, sem o tipo, sem acento e cortado no fim de uma palavra; a execução fecha', () => {
  const named = (title: string): string => branchName('9qwzjr', title, { prefix: 'fix' });
  assert.equal(named('fix(sessions): keep the screen of a session that works in the background'), 'fix/keep-the-screen-of-a-session-that-works-9qwzjr');
  assert.equal(named('Ação & Reação'), 'fix/acao-reacao-9qwzjr');
  assert.equal(named('fix: 修正'), 'fix/9qwzjr');
  assert.equal(named(`${'a'.repeat(36)} bcd`), `fix/${'a'.repeat(36)}-bcd-9qwzjr`, 'quarenta letras cabem inteiras');
  assert.equal(named(`${'a'.repeat(36)} bcde`), `fix/${'a'.repeat(36)}-9qwzjr`, 'com quarenta e uma, a última palavra sai');
  assert.equal(named('b'.repeat(41)), `fix/${'b'.repeat(40)}-9qwzjr`, 'uma palavra só é cortada no meio');
  assert.equal(branchName('9qwzjr', 'fix(sessions): keep the screen of a session that works in the background'), 'ovenbird/9qwzjr-fix-sessions-keep-the-screen-of-a', 'o corte vale também sem costume');
});

test('R13: o nome da branch sai do assunto de uma junção do GitHub, e de mais nenhuma', () => {
  assert.equal(mergedBranch('Merge pull request #195 from ana/feature/session-fork'), 'feature/session-fork');
  for (const subject of ['Merge branch \'fix/a\' into main', 'Merge pull request #1', 'Revert "Merge pull request #1 from ana/fix/a"']) assert.equal(mergedBranch(subject), undefined);
});

test('R13: as junções, os remotos e as branches daqui contam, e a entrega sai com o nome mostrado na aprovação', async (t) => {
  const world = new HabitWorld(t);
  world.merged('fix/old-one');
  world.git('update-ref', 'refs/remotes/origin/feature/far', 'HEAD');
  const at = (): string => world.check().lines[2]!;
  assert.equal(at(), 'branch da entrega: ovenbird/<execução>-fix-cart-stop-charging-shipping-for-an');
  world.git('branch', 'feature/here');
  assert.equal(at(), 'branch da entrega: fix/stop-charging-shipping-for-an-order-of-<execução>');
  const id = await world.approved();
  assert.deepEqual((world.events(id)[0] as { branches?: object }).branches, { defect: 'fix', feature: 'feature' });
  // Os nomes mudam no meio, e o da entrega não: vale o que a pessoa viu.
  world.git('branch', '-D', 'feature/here');
  const name = `fix/stop-charging-shipping-for-an-order-of-${id}`;
  const status = await world.settled(id);
  assertState(status, 'delivered');
  assert.equal(status.delivery.branch, name);
  assert.equal(world.git('log', '-1', '--format=%s', name).trim(), ENGLISH.title);
  assert.deepEqual(world.branches(), []);
});

test('R13: uma branch fix que só está no remoto tira o prefixo, e não impede a entrega', (t) => {
  const world = new HabitWorld(t);
  for (const name of ['a', 'b', 'c']) world.git('branch', `feature/${name}`);
  assert.match(world.check().lines[2]!, /: fix\//);
  world.git('update-ref', 'refs/remotes/origin/fix', 'HEAD');
  const { code, lines } = world.check();
  assert.deepEqual([code, lines[2]], [0, 'branch da entrega: ovenbird/<execução>-fix-cart-stop-charging-shipping-for-an']);
});

test('R13: com regra escrita, sem costume e sem - branch:, check avisa', (t) => {
  const warning = 'aviso: não achei um costume de nome de branch; se uma regra escrita diz qual é, ponha o nome em "- branch:", em ## Delivery';
  const world = new HabitWorld(t);
  assert.deepEqual(world.check().warnings, [warning]);
  fs.writeFileSync(world.path('ticket.md'), english({ branch: 'feature/1234-shipping' }));
  assert.deepEqual([world.check().warnings, world.check().lines[2]], [[], 'branch da entrega: feature/1234-shipping-<execução>']);
  // O README e o modelo de PR não são sinal de que há uma regra de branch.
  const plain = new DeliveryWorld(t, { files: { 'README.md': 'x', '.github/pull_request_template.md': 'x' } });
  assert.equal(plain.cli('check', 'project.json', 'ticket.md').err, '');
});

test('R14: - branch: é opcional, e só aceita um nome que o git aceita e que não precisa de aspas', () => {
  const read = (branch: string): { branch?: string; problems: string[] } => {
    const { promise: given, promiseErrors } = readTicket(promised({ delivery: promise({ branch }) }));
    return { ...(given.branch === undefined ? {} : { branch: given.branch }), problems: promiseErrors.map((line) => line.replace(/^linha \d+: /, '')) };
  };
  const git = (name: string): boolean => spawnSync('git', ['check-ref-format', '--branch', name]).status === 0;
  for (const name of ['feature/1234-exportar', 'a', 'x_1.2/B', 'a./b', 'a/-b', 'a.lockx', 'a'.repeat(100)]) {
    assert.deepEqual(read(name), { branch: name, problems: [] });
    assert.ok(git(name), name);
  }
  const refused = ['a b', 'ação', 'a..b', 'a//b', 'a/', '/a', '-a', 'a.', '.a', 'a/.b', 'a.lock', 'a.lock/b', 'HEAD', 'a~1', 'a:b', 'refs/heads/x', '@', 'a@{1}', 'a\'b', '$(x)', 'a'.repeat(101)];
  for (const name of refused) {
    assert.deepEqual(read(name).problems, [`## Delivery: branch só aceita até 100 letras sem acento, números, ponto, traço, sublinhado e barra, sem começar por traço nem por refs/, num nome que o git aceite: ${name}`]);
  }
  // Tudo o que o git recusa entre letras comuns também é recusado aqui.
  const letters = ['a', '.', '/', '-', '.lock', 'HEAD', '_'];
  const all = letters.flatMap((a) => letters.flatMap((b) => letters.map((c) => a + b + c)));
  const wrong = all.filter((name) => read(name).problems.length === 0 && !git(name));
  assert.deepEqual(wrong, []);
  assert.equal(readTicket(promised()).promise.branch, undefined);
});

test('R14: a branch do ticket termina com a execução; um começo ocupado é recusado no check, no run e na resposta', async (t) => {
  const world = new HabitWorld(t, {}, english({ branch: 'feature/1234-shipping' }));
  world.git('branch', 'feature');
  const taken = `ticket: já existe uma branch chamada feature em ${world.path('repo')}, e o git não aceita outra que comece por feature/; escolha outro nome`;
  assert.deepEqual([world.check().code, world.check().warnings], [1, [taken]]);
  assert.equal(world.cli('run', 'project.json', 'ticket.md').err, `${taken}\n`);
  world.git('branch', '-D', 'feature');
  // Só no remoto ela também impede: o envio seria recusado, depois de tudo pago.
  world.git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
  assert.deepEqual(world.check().warnings, [taken.replace('chamada feature', 'chamada origin/feature')]);
  world.git('update-ref', '-d', 'refs/remotes/origin/feature');
  world.git('update-ref', 'refs/remotes/origin/feature/other', 'HEAD');
  const id = world.run();
  await world.settled(id);
  assert.ok(world.lines(id).includes(`branch da entrega: feature/1234-shipping-${id}`));
  world.git('branch', 'team');
  fs.writeFileSync(world.path('ticket.md'), english({ branch: 'team/shipping' }));
  const { code, err } = world.cli('answer', id, 'change_ticket');
  assert.deepEqual([code, err.split('\n')[0]], [1, taken.replaceAll('feature', 'team')]);
  fs.writeFileSync(world.path('ticket.md'), english({ branch: 'shipping' }));
  assert.equal(world.cli('answer', id, 'change_ticket').code, 0);
  await world.settled(id);
  world.approve(id);
  assert.equal((await world.settled(id)).delivery.branch, `shipping-${id}`);
});

test('R14: uma branch ovenbird só impede quem começaria por ovenbird/, também na resposta que muda o ticket', async (t) => {
  const world = new HabitWorld(t, {}, english({ branch: 'shipping' }));
  world.git('branch', 'ovenbird');
  const id = world.run();
  await world.settled(id);
  fs.writeFileSync(world.path('ticket.md'), english());
  assert.match(world.cli('answer', id, 'change_ticket').err, /^já existe uma branch chamada ovenbird em \S+, e o git não aceita outra que comece por ovenbird\/; troque o nome dela\n/);
});

const FACTS: Facts = { run: '9qwzjr', cases: [], proof: { notices: [], checks: [] }, decisions: [], attempts: 1 };
const check = (name: string, junit: boolean): ShownCheck => ({ check: name, junit, outcome: 'passed', exit: 0, worse: [], missing: [], known: [], unclear: [], dropped: [], passed: 1 });
test('R16: as partes fixas do commit em inglês, com as mesmas contas', () => {
  const written = (proof: Facts['proof']): string => commitMessage(ENGLISH, { ...FACTS, proof }, 'en');
  const rest = (summary: string): string => `${ENGLISH.title}\n\n${ENGLISH.changes}\n\nHow to check:\n${ENGLISH.check}\n\nNot proven: ${summary}\n\nOvenbird-Run: 9qwzjr\n`;
  assert.equal(written({ notices: [], checks: [check('testes', true)] }), rest('nothing'));
  assert.equal(written({ notices: [], checks: [check('tipos', false)] }), rest('nothing; in 1 of 1 project test command, only the exit code was compared'));
  assert.equal(written({ notices: [], checks: [check('tipos', false), check('testes', true)] }), rest('nothing; in 1 of 2 project test commands, only the exit code was compared'));
  assert.equal(written({ notices: [] }), rest('1 item, in the delivery text of run 9qwzjr'));
  assert.equal(written({ notices: ['x'] }), rest('2 items, in the delivery text of run 9qwzjr'));
});

test('R16: o commit sai na língua do ticket, e não na do repositório', async (t) => {
  const world = new HabitWorld(t, {}, english({ title: 'feat: x', branch: 'a' }));
  const { id } = await world.through();
  assert.match(world.git('log', '-1', '--format=%B', `a-${id}`), /\n\nHow to check:\n.*\n\nNot proven: 2 items, in the delivery text of run \w{6}\n\nOvenbird-Run: /);
  const other = new HabitWorld(t, {}, promised({ delivery: promise({ branch: 'a' }) }));
  const { id: second } = await other.through();
  assert.match(other.git('log', '-1', '--format=%B', `a-${second}`), /\n\nComo conferir:\n[^]*\n\nSem prova: 2 itens, no texto da entrega \w{6}\n\n/);
});
