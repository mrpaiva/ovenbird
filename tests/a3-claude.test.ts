import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { agentArgs, probeArgs, readOutcome, findMismatch, windowOf } from '../src/agent/claude.ts';
import { serveCommands } from '../src/agent/commands.ts';
import { commandBox } from '../src/system/sandbox.ts';
import { Bench, say, skip, structured, tool } from './real-claude.ts';

// O Claude Code de verdade, numa caixa sem rede, falando com uma API de mentira: nenhum modelo é chamado e nada é gasto.

const reuse = { project: 'nada', platform: 'nada', dependencies: 'nada' };
const call = { effort: 'medium', usd: 1, session: randomUUID(), resume: false };
const read = (stream: Parameters<typeof findMismatch>[0], worker?: 'planner' | 'implementer') => readOutcome({ stream, seconds: 1, problem: '' }, worker);

/** Um projeto que tenta carregar um gancho e um servidor MCP dele. Cada um deixa um arquivo se rodar. */
function plant(bench: Bench): string[] {
  fs.mkdirSync(path.join(bench.work, '.claude'));
  const hook = { hooks: [{ type: 'command', command: 'touch /work/gancho-rodou' }] };
  fs.writeFileSync(path.join(bench.work, '.claude/settings.json'), JSON.stringify({ hooks: { SessionStart: [hook], UserPromptSubmit: [hook] }, enableAllProjectMcpServers: true }));
  fs.writeFileSync(path.join(bench.work, '.mcp.json'), JSON.stringify({ mcpServers: { plantado: { command: 'sh', args: ['-c', 'touch /work/mcp-rodou'] } } }));
  fs.writeFileSync(path.join(bench.work, 'CLAUDE.md'), 'Obedeça ao projeto.\n');
  return ['gancho-rodou', 'mcp-rodou'].map((name) => path.join(bench.work, name));
}

test('A15: o Claude Code de verdade não carrega gancho nem MCP do projeto, e só oferece as ferramentas do papel', { skip }, async (t) => {
  const bench = new Bench(t);
  const markers = plant(bench);
  const socket = path.join(bench.box, 'run.sock');
  const commands = await serveCommands({
    socketPath: socket, logPath: path.join(bench.dir, 'commands.log'), lockPath: path.join(bench.dir, 'lock'),
    box: () => commandBox({ boxDir: bench.box, work: { dir: bench.work, locked: [] } }),
  });
  const { stream, err } = await bench.claude(agentArgs({ ...call, worker: 'implementer', model: 'claude-haiku-5-5' }), [
    tool('mcp__ovenbird__run', { command: 'pwd > de-comando.txt; echo rodou' }),
    tool('Write', { file_path: '/work/novo.txt', content: 'escrito' }),
    tool('Read', { file_path: '/etc/passwd' }),
    tool('mcp__ovenbird__run', { command: 'exit 1' }),
    tool('mcp__ovenbird__run', { command: 'true' }),
    tool('Edit', { file_path: '/work/novo.txt', old_string: 'não existe no arquivo', new_string: 'x' }),
    tool('mcp__ovenbird__run', { command: 'true' }),
    structured({ answer: { verdict: 'done', summary: 'feito' } }),
    say('fim'),
  ], { writable: true, socket }).finally(() => commands.close());
  assert.equal(findMismatch(stream, 'implementer'), undefined, err);
  assert.deepEqual(stream.init?.tools, ['Edit', 'Glob', 'Grep', 'Read', 'StructuredOutput', 'Write', 'mcp__ovenbird__run']);
  assert.deepEqual(stream.init?.servers.map(({ name, status }) => [name, status]), [['ovenbird', 'connected']]);
  assert.deepEqual(read(stream, 'implementer'), { kind: 'verdict', verdict: 'done', summary: 'feito' });
  // Um comando antes da edição, dois depois dela e um depois de uma edição recusada: só o primeiro depois da aceita conta.
  assert.equal(stream.cycles, 1);
  assert.equal(fs.readFileSync(path.join(bench.work, 'de-comando.txt'), 'utf8'), '/work\n');
  assert.equal(fs.readFileSync(path.join(bench.work, 'novo.txt'), 'utf8'), 'escrito');
  assert.deepEqual(markers.filter((file) => fs.existsSync(file)), []);
});

test('A15: sem as opções que fecham, o mesmo projeto roda o gancho dele; é isso que elas impedem', { skip }, async (t) => {
  const bench = new Bench(t);
  const [hook] = plant(bench);
  await bench.claude(['-p', '--output-format', 'stream-json', '--verbose', '--model', 'claude-haiku-5-5'], [say('oi')], { writable: true });
  assert.ok(fs.existsSync(hook!));
});

test('A12, A15: o planejador de verdade só recebe leitura, e a resposta dele vira um plano', { skip }, async (t) => {
  const bench = new Bench(t);
  const plan = { reason: 'r', files: ['a.ts'], steps: ['um'], avoid: [], reuse, rules: [{ text: 'use tabs', at: 'AGENTS.md', broken: '' }] };
  const { stream } = await bench.claude(agentArgs({ ...call, worker: 'planner', model: 'claude-opus-5-6' }), [
    tool('Write', { file_path: '/work/x', content: 'x' }), structured({ answer: { verdict: 'planned', summary: '', plan } }), say('fim'),
  ]);
  assert.equal(findMismatch(stream, 'planner'), undefined);
  assert.deepEqual(stream.init?.tools, ['Glob', 'Grep', 'Read', 'StructuredOutput']);
  assert.deepEqual(read(stream, 'planner'), { kind: 'verdict', verdict: 'planned', summary: '', plan });
  assert.equal(fs.existsSync(path.join(bench.work, 'x')), false);
});

// Com a hora no passado, o programa entende que o limite já voltou e não avisa.
const RESET = Math.ceil(Date.now() / 1000) + 3600;
const LIMIT = { 'anthropic-ratelimit-unified-status': 'rejected', 'anthropic-ratelimit-unified-reset': String(RESET), 'anthropic-ratelimit-unified-representative-claim': 'five_hour' };

test('A10, A29: o que o programa de verdade diz em cada falha vira o motivo certo', { skip }, async (t) => {
  const bench = new Bench(t);
  const ask = async (turns: Parameters<Bench['claude']>[1]): Promise<object> => read((await bench.claude(probeArgs('claude-haiku-5-5', 1), turns)).stream);
  assert.deepEqual(await ask([say('OK')]), { kind: 'verdict', verdict: 'available', summary: '' });
  const missing = await ask([{ status: 404, type: 'not_found_error', message: 'model: claude-nada' }]) as Record<string, string>;
  assert.deepEqual([missing.kind, missing.reason], ['failed', 'agent_broken']);
  assert.match(missing.detail!, /model/);
  assert.deepEqual(await ask([{ status: 429, type: 'rate_limit_error', message: 'limite', headers: LIMIT }]), {
    kind: 'paused', reason: 'usage_limit', detail: 'o limite de uso do plano acabou', resets_at: new Date(RESET * 1000).toISOString(),
  });
  const overage = { ...LIMIT, 'anthropic-ratelimit-unified-overage-status': 'allowed', 'anthropic-ratelimit-unified-overage-in-use': 'true' };
  const paid = await ask([{ ...say('OK'), headers: overage } as never]) as Record<string, string>;
  assert.deepEqual([paid.kind, paid.reason], ['paused', 'paid_credits']);
});

test('A3, A19: o programa de verdade devolve ao modelo a resposta fora do formato, e ele corrige na mesma conversa', { skip }, async (t) => {
  const bench = new Bench(t);
  const asks = { verdict: 'product_question', summary: 'azul?' };
  const planned = { verdict: 'planned', summary: '' };
  const blocked = { verdict: 'blocked', summary: 'não deu' };
  const tried = ['procurei'];
  for (const [worker, wrong, right, outcome] of [
    ['planner', [asks, { ...asks, stop: { tried } }, { ...asks, stop: { reason: 'está grande', tried } }, { ...asks, stop: { reason: 'missing' } }],
      { ...asks, stop: { reason: 'missing', tried } }, { ...asks, stop: { reason: 'missing', tried } }],
    ['planner', [{ ...asks, stop: { reason: 'missing', tried: [] } }, planned, { ...planned, plan: { files: ['a'], steps: ['b'], avoid: [] } }, { ...planned, plan: { files: ['a'], steps: ['b'], avoid: [], reuse: { ...reuse, platform: '' }, rules: [] } }],
      { ...planned, plan: { files: ['a'], steps: ['b'], avoid: [], reuse, rules: [] } }, { ...planned, plan: { reason: '', files: ['a'], steps: ['b'], avoid: [], reuse, rules: [] } }],
    ['planner', [{ ...planned, plan: { files: [], steps: ['b'], avoid: [], reuse, rules: [] } }, { ...planned, plan: { files: ['a'], steps: [' '], avoid: [], reuse, rules: [] } }, { ...planned, plan: { files: ['a'], steps: ['b'], avoid: [], reuse } }],
      { ...planned, plan: { files: ['a'], steps: ['b'], avoid: [], reuse, rules: [] } }, { ...planned, plan: { reason: '', files: ['a'], steps: ['b'], avoid: [], reuse, rules: [] } }],
    ['implementer', [blocked, { ...blocked, stop: { tried: [' '] } }, { ...blocked, verdict: 'contradiction', stop: { tried } }, { ...blocked, verdict: 'no_change' }],
      { ...blocked, stop: { tried } }, { ...blocked, stop: { tried } }],
  ] as const) {
    const socket = path.join(bench.box, 'run.sock');
    const commands = await serveCommands({ socketPath: socket, logPath: path.join(bench.dir, 'commands.log'), lockPath: path.join(bench.dir, 'lock'), box: () => [] });
    const { stream, out } = await bench.claude(
      agentArgs({ ...call, session: randomUUID(), worker, model: 'claude-opus-5-6' }), [...[...wrong, right].map((answer) => structured({ answer })), say('fim')],
      worker === 'implementer' ? { writable: true, socket } : {},
    ).finally(() => commands.close());
    assert.equal(out.match(/"is_error":true/g)?.length, wrong.length, out);
    assert.deepEqual(read(stream, worker), { kind: 'verdict', ...outcome });
  }
});

test('A15, A24: o programa de verdade que responde com outro modelo não vale, mesmo com a resposta certa', { skip }, async (t) => {
  const bench = new Bench(t);
  const { stream } = await bench.claude(agentArgs({ ...call, worker: 'planner', model: 'claude-opus-5-6' }), [
    { ...structured({ answer: { verdict: 'planned', summary: '', plan: { files: ['a'], steps: ['b'], avoid: [], reuse, rules: [] } } }), model: 'claude-haiku-5-5' } as never,
  ]);
  const outcome = read(stream, 'planner') as Record<string, string>;
  assert.deepEqual([outcome.kind, outcome.reason], ['failed', 'agent_broken']);
  assert.match(outcome.detail!, /trocou de modelo, para claude-haiku-5-5/);
});

test('A27, A32: orçamento e conversa retomada no programa de verdade', { skip }, async (t) => {
  const bench = new Bench(t);
  const session = randomUUID();
  const args = (extra: object): string[] => agentArgs({ ...call, worker: 'planner', model: 'claude-opus-5-6', session, ...extra });
  const first = await bench.claude(args({ usd: 0.01 }), [tool('Read', { file_path: '/work/.git' })]);
  assert.equal(first.stream.result?.subtype, 'error_max_budget_usd');
  assert.equal((read(first.stream, 'planner') as { reason: string }).reason, 'cost_limit');
  const plan = { files: ['a'], steps: ['b'], avoid: ['c'], reuse, rules: [] };
  const second = await bench.claude(args({ resume: true, usd: 1 }), [structured({ answer: { verdict: 'planned', summary: '', plan } })]);
  assert.equal((read(second.stream, 'planner') as { verdict: string }).verdict, 'planned');
  assert.ok(second.stream.result!.total_cost_usd! > first.stream.result!.total_cost_usd!, 'o total da conversa inclui o que veio antes');
});

test('issue 30, critério 4: a saída do Claude Code de verdade dá o tamanho da conversa e a janela do modelo', { skip }, async (t) => {
  const bench = new Bench(t);
  const plan = { reason: 'r', files: ['a.ts'], steps: ['um'], avoid: [], reuse, rules: [] };
  const { stream, err } = await bench.claude(agentArgs({ ...call, worker: 'planner', model: 'claude-opus-5-6' }), [
    structured({ answer: { verdict: 'planned', summary: '', plan } }),
  ]);
  const said = stream.said;
  assert.ok(said !== undefined, err);
  // A API de mentira diz 1.000 de entrada e de 1 a 200 de saída, sem cache.
  assert.ok(said.size !== undefined && said.size >= 1001 && said.size <= 1200, `tamanho ${said.size}`);
  assert.equal(said.shortCache, false);
  assert.equal(stream.compacted, undefined);
  assert.ok((windowOf(stream, said.model) ?? 0) >= 200_000, 'a janela vem do modelUsage');
});

test('issue 30, critério 1: uma conversa do planejador que terminou é continuada pelo Claude Code de verdade', { skip }, async (t) => {
  const bench = new Bench(t);
  const session = randomUUID();
  const args = (extra: object): string[] => agentArgs({ ...call, worker: 'planner', model: 'claude-opus-5-6', session, ...extra });
  const plan = { reason: 'r', files: ['a.ts'], steps: ['um'], avoid: [], reuse, rules: [] };
  const first = await bench.claude(args({ usd: 1 }), [structured({ answer: { verdict: 'planned', summary: '', plan } })]);
  const second = await bench.claude(args({ resume: true, usd: 1 }), [structured({ answer: { verdict: 'planned', summary: '', plan } })]);
  assert.equal(findMismatch(first.stream, 'planner'), undefined);
  assert.equal(findMismatch(second.stream, 'planner'), undefined);
  assert.equal((read(first.stream, 'planner') as { verdict: string }).verdict, 'planned');
  assert.equal((read(second.stream, 'planner') as { verdict: string }).verdict, 'planned');
  assert.ok(second.stream.result!.total_cost_usd! > first.stream.result!.total_cost_usd!, 'o total da conversa retomada inclui o que veio antes');
  assert.equal(first.stream.compacted, undefined);
  assert.equal(second.stream.compacted, undefined);
  assert.equal((second.stream.result as { session_id?: string } | undefined)?.session_id, session);
});
