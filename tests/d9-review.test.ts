import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test, type TestContext } from 'node:test';
import { finished, type Options } from './agents.ts';
import { hidePath, mentions } from '../src/system/errors.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { BRANCH, DeliveryWorld, movingSteps, promise, promised } from './deliveries.ts';
import { assertState, done, FIXED, read, STRAIGHT, write } from './proofs.ts';
import { caseText } from './tickets.ts';

// O que a revisão independente achou, um teste para cada achado.

const HOME = '/home/ana';

test('D13: no texto da entrega, a pasta da pessoa some, seja o que for que venha colado nela', () => {
  const hide = (text: string): string => hidePath(text, HOME, '~', ' [cortado]');
  for (const before of ['', 'gcc -I', '-I2', '--dir=', '[31m', '\x1b[01m\x1b[K', '[01m [K', '(B', '[?25h', 'cwd...', 'erro\\n', '\\u0027', '\\u0022', 'file://ubuntu']) {
    assert.equal(hide(`${before}/home/ana/x`), `${before}~/x`, before);
  }
  assert.deepEqual(['\\/home\\/ana\\/x', '%2Fhome%2fana%2Fx', '&#x2F;home&#x2F;ana&#x2F;x', '\\u002Fhome\\u002Fana', 'tar: home/ana/x', '/home//ana/x', 'file:///home/ana/x', '/home/ana2', '/home/ana-x'].map(hide), ['~\\/x', '~%2Fx', '~&#x2F;x', '~', 'tar: ~/x', '~/x', 'file:~/x', '/home/ana2', '/home/ana-x']);
  assert.deepEqual(['cp /home/an [cortado]', 'cp /home [cortado]', '/home/bia [cortado]'].map(hide), ['cp  [cortado]', 'cp  [cortado]', '/home/bia [cortado]']);
  assert.equal(hidePath('a root do servidor, em /root/x', '/root', '~', ' [cortado]'), 'a root do servidor, em ~/x');
  const started = Date.now();
  for (const text of ['\\', '/', '/home/an', '%2F', '\\/']) hide(text.repeat(200_000 / text.length));
  assert.ok(Date.now() - started < 2000, 'um texto grande não pode parar o condutor');
});

test('D8: no ticket, a pasta da pessoa é achada também colada numa opção, e uma parecida não é recusada', () => {
  for (const text of ['gcc -I/home/ana/inc', '-I2/home/ana', '-isystem/home/ana', '--dir=/home/ana/x', 'file:///home/ana', '-Wl,-rpath,/home/ana', '(/home/ana)']) assert.equal(mentions(text, HOME), true, text);
  for (const text of ['/home/ana2', '/srv/home/ana', 'src/home/ana', './home/ana', '~/home/ana', 'a-b/home/ana', '/home/ana-x']) assert.equal(mentions(text, HOME), false, text);
  const errors = (check: string): string[] => readTicket(promised({ delivery: promise({ check }) }), [{ path: HOME, what: 'a sua pasta pessoal' }]).promiseErrors;
  assert.equal(errors('rode gcc -I/home/ana/inc x.c').length, 1);
  assert.deepEqual(errors('um comentário <!-- fechado --> não esconde nada'), []);
  assert.match(errors('veja <!-- o resto').join('\n'), /check abre um comentário com "<!--" e não o fecha/);
});

test('D13: o que um teste do projeto imprime não leva a pasta da pessoa ao texto, nem colorida, nem colada, nem cortada no meio', async (t) => {
  const world = new DeliveryWorld(t);
  const sdk = world.path('sdk');
  fs.mkdirSync(`${sdk}/bin`, { recursive: true });
  const bodies = {
    limpo: 'echo "$0: erro"', cor: `printf '\\033[31m%s: erro\\033[0m\\n' "$0"`, opcao: 'echo "gcc -I$(dirname $0)/include: erro"',
    json: `echo '{"detail":"Could not find \\u0027'"$0"'\\u0027"}'`, volta: `printf '%s%s\\n\\033[0m\\n' "$0" "$(printf '%01990d' 0)"`,
    sino: `printf '%s%s\\n\\007\\n' "$0" "$(printf '%01990d' 0)"`, tar: 'echo "tar: ${0#/}: erro"',
    gcc: `printf '\\033[01m\\033[K%s:1:1:\\033[m\\033[K erro\\n' "$0"`,
    corte: `echo "${'x'.repeat(202 - world.home.length)} $0: erro"`, longa: `printf '%s%s\\n' "$0" "$(printf '%01990d' 0)"`,
  };
  for (const [name, body] of Object.entries(bodies)) fs.writeFileSync(`${sdk}/bin/${name}`, `#!/bin/sh\n${body}\nexit 1\n`, { mode: 0o755 });
  const project = JSON.parse(read(world.path('project.json')));
  fs.writeFileSync(world.path('project.json'), JSON.stringify({ ...project, tools: [sdk], checks: Object.keys(bodies).map((name) => ({ name, command: [name] })) }));
  const { id, status } = await world.throughFailing();
  assertState(status, 'delivered');
  const text = read(world.runPath(id, 'entrega.md'));
  for (const name of ['limpo', 'cor']) assert.ok(text.includes(`~/sdk/bin/${name}: erro`), text);
  assert.ok(text.includes('~/sdk/bin/gcc:1:1: erro'), text);
  assert.ok(text.includes('\\u0027~/sdk/bin/json\\u0027'), text);
  assert.ok(text.includes('gcc -I~/sdk/bin/include: erro'), text);
  // Nem um pedaço que diga o nome da pasta.
  assert.doesNotMatch(text, new RegExp(world.home.slice(0, -2)), text);
  assert.doesNotMatch(text, new RegExp(world.home.slice(6)), text);
});

for (const [name, steps, filter, file, end] of [
  ['conferir se a mudança entra não busca nada na rede', undefined, 'blob:none', 'src/total.mjs', 'não deu para conferir se há conflito'],
  ['levar a mudança para a base nova não busca nada na rede, e a pessoa é chamada', movingSteps(), 'blob:none', 'outro.txt', 'a mudança entra sem conflito'],
  ['sem as pastas, a pessoa também é chamada', movingSteps(), 'tree:1', 'lib/outro.txt', 'a mudança entra sem conflito'],
] as const) test(`D4, D15: num clone parcial, ${name}`, async (t) => {
  const world = new DeliveryWorld(t, { ...(steps === undefined ? {} : { steps }), files: { 'outro.txt': 'a\n', 'lib/outro.txt': 'a\n' }, project: { base: 'origin/main' } });
  const [origin, repo] = [world.path('origem'), world.path('repo')];
  fs.renameSync(repo, origin);
  fs.mkdirSync(repo);
  for (const key of ['uploadpack.allowFilter', 'uploadpack.allowAnySHA1InWant']) world.git('-C', origin, 'config', key, 'true');
  world.git('clone', '-q', `--filter=${filter}`, `file://${origin}`, repo);
  world.git('config', 'user.name', 'Ana');
  world.git('config', 'user.email', 'ana@example.com');
  const id = world.run();
  await world.settled(id);
  fs.appendFileSync(`${origin}/${file}`, '\n\n\n\n// da origem\n');
  world.git('-C', origin, 'commit', '-qam', 'andou');
  world.git('fetch', '-q');
  const spy = world.path('espiao');
  fs.writeFileSync(spy, `#!/bin/sh\necho rodou >> ${world.path('rede')}\nexec git-upload-pack "$@"\n`, { mode: 0o755 });
  world.git('config', 'remote.origin.uploadpack', spy);
  world.approve(id);
  const status = await world.settled(id);
  if (steps !== undefined) {
    assertState(status, 'waiting', undefined, 'ask_base');
    assert.equal(status.previous.summary, 'não deu para conferir se a mudança entra em origin/main: falta aqui o conteúdo de arquivos dela, num clone parcial');
    await world.answer(id, 'as_is');
  }
  assertState(world.status(id), 'delivered');
  assert.equal(fs.existsSync(world.path('rede')), false);
  assert.ok(world.lines(id).some((line) => line.startsWith('atenção: a origin/main andou 1 commit ') && line.endsWith(`; ${end}`)));
});

/** Uma execução em que a pessoa muda a `main` antes de aprovar. */
async function moved(t: TestContext, options: Options, move: (repo: string) => void, text?: string): Promise<{ world: DeliveryWorld; id: string; status: Record<string, any> }> {
  const world = new DeliveryWorld(t, { steps: movingSteps(), ...options }, text);
  const id = world.run();
  await world.settled(id);
  move(world.path('repo'));
  world.git('add', '-A');
  world.git('commit', '-q', '-m', 'andou');
  world.approve(id);
  return { world, id, status: await world.settled(id) };
}

const diff = (world: DeliveryWorld, id: string): string[] => world.git('diff', '--name-status', 'main', BRANCH(id)).trim().split('\n');
const folder = (dir: string, file: string, text: string): string => `fs.mkdirSync('${dir}', { recursive: true }); ${write(text, `${dir}/${file}`)}`;

test('D30: um arquivo da mudança que a base nova passou a ignorar continua nela, até o fim', async (t) => {
  const { world, id, status } = await moved(t, { script: { implementer: [`${folder('docs', 'manual.log', 'texto\n')} ${done()}`] } }, (repo) => fs.writeFileSync(`${repo}/.gitignore`, '*.log\n'));
  assertState(status, 'delivered');
  assert.deepEqual(diff(world, id), ['A\tdocs/manual.log', 'M\tsrc/total.mjs']);
  world.git('checkout', '-q', '--detach', 'main');
  world.git('apply', '--index', world.runPath(id, 'changes.patch'));
  assert.equal(world.git('write-tree').trim(), world.tree(id));
});

test('D33: uma base que ganhou .ovenbird não perde a pasta: a pessoa é chamada', async (t) => {
  const { world, id, status } = await moved(t, {}, (repo) => {
    fs.mkdirSync(`${repo}/.ovenbird`);
    fs.writeFileSync(`${repo}/.ovenbird/project.json`, '{}\n');
  });
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'a main agora tem .ovenbird, que é o lugar da prova');
  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`), world.git('rev-parse', 'main~1'));
});

test('D33: se a base levou para um lugar protegido um arquivo que a mudança edita, a pessoa é chamada, com o nome dele', async (t) => {
  const notes = Array.from({ length: 20 }, (_, i) => `linha ${i}\n`).join('');
  const { world, id, status } = await moved(t, {
    files: { 'notas.txt': notes }, project: { protected: ['package.json', 'oficial/**'] },
    script: { implementer: [`${write(notes.replace('linha 3\n', 'linha 3, nova\n'), 'notas.txt')} ${done()}`] },
  }, (repo) => {
    fs.mkdirSync(`${repo}/oficial`);
    fs.renameSync(`${repo}/notas.txt`, `${repo}/oficial/notas.txt`);
  });
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'a mudança não entra inteira em main: ela perderia oficial/notas.txt');
  // Olhar não mexeu na cópia: o que foi provado sai inteiro.
  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.match(world.git('show', `${BRANCH(id)}:notas.txt`), /^linha 3, nova$/m);
});

test('D30: se a base nova já tem a mudança, a pessoa é chamada, e nenhum agente roda de novo', async (t) => {
  const text = promised({ kind: '**Kind**: feature', cases: [
    caseText('case-1', { level: 'api', action: 'chamar `frete(100)`', expected: 'devolve `0`' }), caseText('case-2', { criterion: '2', level: 'api', action: 'chamar `frete(50)`', expected: 'devolve `15`' }),
  ].join('\n'), delivery: promise() });
  const { world, id, status } = await moved(t, {}, (repo) => fs.writeFileSync(`${repo}/src/total.mjs`, FIXED), text);
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'a main já tem esta mudança, e não sobrou nada para provar nela');
  assert.deepEqual([world.calls(id, 'planner').length, world.calls(id, 'implementer').length], [1, 1]);
});

test('D15, D33: uma pasta que a base dividiu em duas é um conflito, mesmo sem um arquivo na lista do git', async (t) => {
  const files = Object.fromEntries(['a', 'b', 'c', 'd'].map((name) => [`velha/${name}.txt`, Array.from({ length: 12 }, (_, i) => `${name} ${i}\n`).join('')]));
  const { world, id, status } = await moved(t, { files, script: { implementer: [`${write('novo\n', 'velha/novo.txt')} ${done()}`] } }, (repo) => {
    for (const [dir, names] of [['um', ['a', 'b']], ['dois', ['c', 'd']]] as const) {
      fs.mkdirSync(`${repo}/${dir}`);
      for (const name of names) fs.renameSync(`${repo}/velha/${name}.txt`, `${repo}/${dir}/${name}.txt`);
    }
  });
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, 'a mudança dá conflito com main em velha');
  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.ok(world.lines(id).some((line) => line.endsWith('; há conflito em velha')));
});

test('D32: com o disco cheio na troca de base, cancel não perde a mudança: grava para a base nova, ou diz que não encerrou', async (t) => {
  const world = new DeliveryWorld(t, { steps: movingSteps() });
  const id = world.run();
  await world.settled(id);
  world.advance({ 'andou.txt': '1\n' });
  world.dieAfter('merge-tree', 'worktree');
  world.approve(id);
  assertState(await world.settled(id), 'failed', 'interrupted');
  // Nem a mudança cabe.
  world.trap('apply', 'before', 'echo "fatal: No space left on device" >&2; exit 128');
  fs.rmSync(world.path('armadilha'), { recursive: true, force: true });
  const { code, err } = world.cli('cancel', id);
  assert.deepEqual([code, err], [1, `a execução ${id} não foi encerrada: git apply: fatal: No space left on device; a mudança continua guardada na execução, e não numa pasta; quando resolver: ovenbird cancel ${id}, ou ovenbird resume ${id}\n`]);
  assertState(world.status(id), 'failed', 'copy_broken');
  assert.equal(world.cli('cancel', id).code, 0);
  assert.deepEqual([world.status(id).state, world.status(id).changes.state], ['cancelled', 'saved']);
  world.git('apply', '--index', world.runPath(id, 'changes.patch'));
  assert.deepEqual([read(world.path('repo/src/total.mjs')), read(world.path('repo/andou.txt'))], [FIXED, '1\n']);
});

test('D30: se os testes do projeto não rodam na base nova, retomar depois do conserto entrega nela, sem pagar de novo', async (t) => {
  const good = `echo '<testsuite><testcase classname="a" name="b"/></testsuite>' > /out/junit.xml\n`;
  const world = new DeliveryWorld(t, { steps: movingSteps(), files: { 'gera.sh': good }, project: { checks: [{ name: 'unit', command: ['sh', 'gera.sh'], junit: true }] } });
  const id = world.run();
  await world.settled(id);
  const broken = world.advance({ 'gera.sh': 'exit 1\n' });
  world.approve(id);
  const status = await world.settled(id);
  assertState(status, 'failed', 'checks_broken', 'deliver');
  assert.ok(status.detail.endsWith(`, no commit ${broken.slice(0, 12)}, o último de main; a mudança provada voltou para a base anterior; conserte e use ovenbird resume ${id}, que tenta a entrega outra vez`), status.detail);
  // O que está na cópia continua lá: uma mudança à mão não some, e precisa ser provada.
  const extra = world.runPath(id, 'worktree-1/mao.txt');
  fs.writeFileSync(extra, 'x');
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'changed_after_proof', 'prove');
  fs.rmSync(extra);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'failed', 'checks_broken', 'deliver');
  const tip = world.advance({ 'gera.sh': good });
  assert.equal(world.cli('resume', id).code, 0);
  const last = await world.settled(id);
  assertState(last, 'delivered');
  assert.equal(last.delivery.base, tip);
  assert.deepEqual(world.verdicts(id).slice(STRAIGHT.length), ['deliver base_changed', 'prove passed', 'review skipped', 'deliver base_changed', 'deliver base_changed', 'prove_old ready_changed', 'prove passed', 'review skipped', 'deliver done']);
  assert.deepEqual([world.calls(id, 'planner').length, world.calls(id, 'implementer').length], [1, 1]);
});

test('D30: se eles nunca voltam a rodar, a pessoa pode entregar na base provada, ou cancelar com a mudança para ela', async (t) => {
  const good = `echo '<testsuite><testcase classname="a" name="b"/></testsuite>' > /out/junit.xml\n`;
  const world = new DeliveryWorld(t, { steps: movingSteps(), files: { 'gera.sh': good }, project: { checks: [{ name: 'unit', command: ['sh', 'gera.sh'], junit: true }] } });
  const id = world.run();
  await world.settled(id);
  const base = world.base(id);
  const broken = world.advance({ 'gera.sh': 'exit 1\n' });
  world.approve(id);
  for (let n = 1; n <= 2; n++) {
    assertState(await world.settled(id), 'failed', 'checks_broken', 'deliver');
    assert.equal(world.cli('resume', id).code, 0);
  }
  const status = await world.settled(id);
  assertState(status, 'waiting', undefined, 'ask_base');
  assert.equal(status.previous.summary, `os testes do projeto não rodam na main, no commit ${broken.slice(0, 12)}`);
  assertState(await world.answer(id, 'as_is'), 'delivered');
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`).trim(), base);
});

test('D32: um ticket trocado no meio da troca de base guarda a mudança antiga para a base nova, sem desfazer nada dela', async (t) => {
  const { prove_old } = movingSteps() as { prove_old: { next: Record<string, string> } };
  const steps = movingSteps({ prove_old: { ...prove_old, max_visits: 1, next: { ...prove_old.next, exhausted: 'ask_proof' } } });
  const { world, id, status } = await moved(t, { steps }, (repo) => fs.writeFileSync(`${repo}/andou.txt`, 'da pessoa\n'));
  assertState(status, 'waiting', undefined, 'ask_proof');
  fs.writeFileSync(world.path('ticket.md'), promised().replace('Texto livre.', 'Outro texto.'));
  await world.answer(id, 'change_ticket');
  await world.answer(id, 'approved');
  world.git('apply', '--index', world.runPath(id, 'changes-1.patch'));
  assert.deepEqual([read(world.path('repo/src/total.mjs')), read(world.path('repo/andou.txt'))], [FIXED, 'da pessoa\n']);
});

test('D30: uma prova refeita no meio da troca de base não entrega a cópia antiga como se fosse da base nova', async (t) => {
  const { prove_old } = movingSteps() as { prove_old: { next: Record<string, string> } };
  const steps = movingSteps({ prove_old: { ...prove_old, max_visits: 1, next: { ...prove_old.next, exhausted: 'ask_proof' } } });
  const { world, id, status } = await moved(t, { steps }, (repo) => fs.writeFileSync(`${repo}/andou.txt`, 'da pessoa\n'));
  assertState(status, 'waiting', undefined, 'ask_proof');
  assertState(await world.answer(id, 'redo_proof', 'o caso precisa de outro valor'), 'delivered');
  assert.deepEqual(diff(world, id), ['M\tsrc/total.mjs']);
});

test('D30: um arquivo que a base nova ignora, e que está na mudança, não é dito fora dela', async (t) => {
  // Na base nova o frete vem de outro valor, e o implementador roda de novo.
  const priced = (test: string, value = 'GRATIS'): string => `import { GRATIS } from './gratis.mjs';\n\n\n\nexport const frete = (total) => (total ${test} 100 ? ${value} : 15);\n`;
  const { world, id, status } = await moved(t, {
    files: { 'src/total.mjs': priced('>'), 'src/gratis.mjs': 'export const GRATIS = 0;\n' },
    script: { planner: ['plan();', 'plan();'], implementer: [`${write('texto\n', 'manual.log')} ${done(priced('>='))}`, done(priced('>=', '0'))] },
  }, (repo) => {
    fs.writeFileSync(`${repo}/.gitignore`, '*.log\n');
    fs.writeFileSync(`${repo}/src/gratis.mjs`, 'export const GRATIS = 1;\n');
  });
  assertState(status, 'delivered');
  assert.deepEqual(diff(world, id), ['A\tmanual.log', 'M\tsrc/total.mjs']);
  assert.equal(finished(world, id, 'implement').some(({ summary }) => summary.includes('manual.log')), false);
});

test('D30: se a cópia já era da base nova quando os testes do projeto falharam nela, voltar não leva junto o que é da base', async (t) => {
  // Um script isolado escreve a cópia nova antes de os testes do projeto rodarem.
  const good = `echo '<testsuite><testcase classname="a" name="b"/></testsuite>' > /out/junit.xml\n`;
  const { prove_old, ask_proof } = movingSteps() as Record<string, { next: Record<string, string> }>;
  const steps = movingSteps({
    prove_old: { ...prove_old, max_visits: 1, next: { ...prove_old!.next, exhausted: 'lint' } },
    lint: { kind: 'script', command: ['node', '-e', `console.log('{"verdict":"ok"}')`], isolated: true, next: { ok: 'ask_proof' } }, ask_proof: ask_proof!,
  });
  const { world, id, status } = await moved(t, { steps, files: { 'gera.sh': good }, project: { checks: [{ name: 'unit', command: ['sh', 'gera.sh'], junit: true }] } }, (repo) => {
    fs.writeFileSync(`${repo}/gera.sh`, `grep -q '>= 100' src/total.mjs || exit 1\n${good}`);
    fs.writeFileSync(`${repo}/colega.txt`, 'da base\n');
  });
  assertState(status, 'waiting', undefined, 'ask_proof');
  assertState(await world.answer(id, 'recheck'), 'failed', 'checks_broken', 'deliver');
  assert.equal(world.cli('cancel', id).code, 0);
  world.git('checkout', '-q', '--detach', 'main~1');
  world.git('apply', '--index', world.runPath(id, 'changes.patch'));
  assert.equal(world.git('diff', '--cached', '--name-only').trim(), 'src/total.mjs');
});
