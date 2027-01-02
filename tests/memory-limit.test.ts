import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { test } from 'node:test';
import { judgeFinding, seenText } from '../src/proof/findings.ts';
import { memoryLimit, overText } from '../src/system/memory.ts';
import { agentSteps, AgentWorld, finished } from './agents.ts';
import { assertState, done, proof, ProofWorld, read } from './proofs.ts';
import { script, type World } from './world.ts';

const OVER = 'passou de 300 MB de memória';

/** O Ovenbird acha que o computador tem 1.200 MB, e o limite de cada caixa vira 300: o teste não precisa ocupar um quarto do de verdade. */
function small<T extends World>(world: T): T {
  const file = world.path('computador.mjs');
  fs.writeFileSync(file, `import os from 'node:os';\nos.totalmem = () => 1200 * 1024 * 1024;\n`);
  world.env.NODE_OPTIONS = `--import ${file}`;
  return world;
}

/** Ocupa a memória de verdade e fica parado, para só o limite poder encerrá-lo. */
const hold = (mb: number): string => `globalThis.kept = Buffer.alloc(${mb} * 1024 * 1024, 1); setTimeout(() => {}, 60000);`;

/** Roda os comandos como o agente, e devolve o que ele leu de cada um. */
async function runAll(world: AgentWorld, commands: string[]): Promise<string[]> {
  world.claude({
    planner: ['plan();'],
    implementer: [`fs.writeFileSync('src/color.ts', ''); const read = []; for (const command of ${JSON.stringify(commands)}) read.push(await run(command)); answer('done', { summary: JSON.stringify(read) });`],
  });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered', status.detail);
  // A segunda linha do resumo, quando existe, é do Ovenbird: diz o que ficou de fora da entrega.
  return JSON.parse(finished(world, id, 'implement')[0].summary.split('\n')[0]) as string[];
}

test('issue 197, critérios 1 e 7: o comando que passa do limite é encerrado com o motivo, e o seguinte e um abaixo do limite rodam', async (t) => {
  const world = small(new AgentWorld(t));
  const [over, next, under] = await runAll(world, [
    `echo antes; node -e '${hold(400)}'`, 'echo depois',
    `node -e 'globalThis.kept = Buffer.alloc(150 * 1024 * 1024, 1); setTimeout(() => console.log("coube"), 1000)'`,
  ]);
  assert.equal(over, `encerrado: ${OVER}\n\n\`\`\`dado\nantes\n\`\`\``);
  assert.equal(next, 'código de saída: 0\n\n```dado\ndepois\n```');
  assert.equal(under, 'código de saída: 0\n\n```dado\ncoube\n```');
  assert.deepEqual(world.boxed(), []);
});

test('issue 197, critério 2: vale a soma dos processos, mesmo dos que perderam o pai, e o que eles dividem conta uma vez', async (t) => {
  // Cada um dos quatro ocupa bem menos que o limite. O `( & )` larga o processo: o pai dele termina na hora.
  const many = `for i in 1 2 3 4; do ( node -e '${hold(90)}' & ); done; sleep 60`;
  // Um texto de 60 MB dividido com 10 filhos: somado sem dividir, passaria de 600 MB.
  const shared = `x=$(head -c 60000000 /dev/zero | tr '\\0' x); for i in 1 2 3 4 5 6 7 8 9 10; do ( sleep 1.5; : ) & done; wait; echo \${#x}`;
  const [over, fits] = await runAll(small(new AgentWorld(t)), [many, shared]);
  assert.match(over!, new RegExp(`^encerrado: ${OVER}`));
  assert.equal(fits, 'código de saída: 0\n\n```dado\n60000000\n```');
});

test('issue 197, critério 3: os arquivos que ficam na memória contam, e os da pasta de trabalho não', async (t) => {
  const fill = (file: string, rest: string): string => `head -c 400000000 /dev/zero > ${file}; ${rest}`;
  const [tmp, shm, disk] = await runAll(small(new AgentWorld(t)), [
    fill('/tmp/x', 'sleep 60'), fill('/dev/shm/x', 'sleep 60'), fill('x.tmp', 'sleep 1; echo coube'),
  ]);
  assert.match(tmp!, new RegExp(`^encerrado: ${OVER}`));
  assert.match(shm!, new RegExp(`^encerrado: ${OVER}`));
  assert.equal(disk, 'código de saída: 0\n\n```dado\ncoube\n```');
});

test('issue 197, critério 4: um caso que passa do limite não passa, mesmo tendo gravado a resposta certa, e o motivo aparece', async (t) => {
  const greedy = `import fs from 'node:fs';\nimport { frete } from '../src/total.mjs';\nfs.writeFileSync('/out/observed', String(frete(100)));\nif (frete(100) === 0) { ${hold(400)} }\n`;
  const world = small(new ProofWorld(t, { script: { tester: [proof({ 'case-1': [greedy, '0'] })], implementer: [done(), `answer('done');`] } }));
  const { id, status } = await world.through();
  assertState(status, 'waiting', undefined, 'ask_work');
  assert.deepEqual([finished(world, id, 'prove')[0].verdict, finished(world, id, 'prove')[0].summary], ['failed', `case-1: ${OVER}`]);
  assert.ok(world.lines(id).includes(`- case-1: falhou: ${OVER}`), world.lines(id).join('\n'));
  assert.match(read(world.evidence(id, 'prove'), 'case-01-case-1', 'output.log'), new RegExp(`\\[encerrado: ${OVER}\\]\\n$`));
  // Quem refaz o plano também lê o motivo.
  assert.ok(world.calls(id, 'planner')[1]!.prompt.includes(`[encerrado: ${OVER}]`));
});

test('issue 197, critério 4: um achado do revisor diz que o programa passou do limite, e isso não conta como falha que já existia', () => {
  const given = { text: 'x', at: '', command: ['node', '.ovenbird/review/a.mjs'], expected: '0' };
  const memory = { state: 'memory', last: OVER } as const;
  const lost = judgeFinding(given, 'r1-1', { state: 'answered', observed: '1' }, memory);
  assert.deepEqual([lost.confirmed, lost.reason], [false, `o programa ${OVER} no código antigo, e não deu para comparar`]);
  const found = judgeFinding(given, 'r1-1', memory, { state: 'answered', observed: '0' });
  assert.deepEqual([found.confirmed, seenText(found)], [true, `não respondeu: ${OVER}`]);
});

const fixed = "fs.readFileSync('src/total.mjs', 'utf8').includes('>=')";
const check = { name: 'tipos', command: ['node', 'tipos.mjs'] };

for (const [name, exit] of [['que passava', 0], ['que já falhava antes', 2]] as const) {
  test(`issue 197, critério 5: um teste do projeto ${name} e passa do limite é falha, com o motivo`, async (t) => {
    const world = small(new ProofWorld(t, {
      files: { 'tipos.mjs': `import fs from 'node:fs';\nif (${fixed}) { ${hold(400)} } else process.exit(${exit});\n` },
      project: { checks: [check] }, script: { implementer: [done(), `answer('done');`] },
    }));
    const { id, status } = await (exit === 0 ? world.through() : world.throughFailing());
    assertState(status, 'waiting', undefined, 'ask_work');
    assert.deepEqual([finished(world, id, 'prove')[0].verdict, finished(world, id, 'prove')[0].summary], ['failed', `tipos: ${OVER}`]);
    assert.ok(world.lines(id).includes(`- tipos: ${OVER}`), world.lines(id).join('\n'));
  });
}

test('issue 197, critério 5: no código de partida, um teste do projeto que passa do limite para a execução com o motivo', async (t) => {
  const world = small(new ProofWorld(t, { files: { 'tipos.mjs': hold(400) }, project: { checks: [check] } }));
  const { id, status } = await world.through();
  assert.equal(status.state, 'failed');
  assert.ok(status.detail.startsWith(`tipos: ${OVER}; `), status.detail);
  assert.equal(world.calls(id, 'tester').length, 0);
});

test('issue 197, critério 6: um script isolado que passa do limite para a execução com o motivo', async (t) => {
  const steps = agentSteps({ prove: script('prove', { passed: 'delivered', failed: 'ask' }, { isolated: true }) });
  const world = small(new AgentWorld(t, { steps }));
  fs.writeFileSync(world.path('flow/steps/prove.mjs'), hold(400));
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.detail], ['failed', 'step_broken', `o passo ${OVER}`]);
});

test('issue 197, critério 7: o limite é um quarto da memória do computador', () => {
  assert.equal(memoryLimit(), os.totalmem() / 4);
  assert.equal(overText(7680.9 * 1024 * 1024), 'passou de 7680 MB de memória');
});

test('issue 197, critério 7: não contam a pasta do computador que está na memória nem a que cobre o /tmp da caixa', async (t) => {
  // `/dev/shm` é uma pasta na memória do computador; `/tmp`, montada como ferramenta, cobre a da caixa com o disco dele.
  const dir = fs.mkdtempSync('/dev/shm/ovenbird-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(`${dir}/x`, Buffer.alloc(400 * 1024 * 1024));
  const world = small(new AgentWorld(t, { project: { readonly: { dados: dir }, tools: ['/tmp'] } }));
  const [read] = await runAll(world, ['ls dados; sleep 1; echo coube']);
  assert.equal(read, 'código de saída: 0\n\n```dado\nx\ncoube\n```');
});

test('issue 197: o programa do agente e um script comum do fluxo não têm limite', async (t) => {
  const keep = `globalThis.kept = Buffer.alloc(400 * 1024 * 1024, 1); await new Promise((resolve) => setTimeout(resolve, 1000));`;
  const world = small(new AgentWorld(t, { script: { planner: [`${keep} plan();`] }, scripts: { prove: `${keep} reply({ verdict: 'passed' });` } }));
  const id = await world.approved();
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered', status.detail);
});
