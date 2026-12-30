#!/usr/bin/env node
// Um Claude Code de mentira: fala o mesmo formato, segue um roteiro e nunca usa a rede.
// O teste põe o roteiro no lugar de SCRIPT. O que ele viu fica em `sessions/seen`, na pasta da execução.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const SCRIPT = {};
const CONFIG = process.env.HOME + '/.claude';
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

if (args[0] === '--version') {
  console.log(`${SCRIPT.version ?? '2.1.358'} (Claude Code)`);
  process.exit(0);
}
if (args[0] === 'auth') {
  const loggedIn = fs.existsSync(CONFIG + '/.credentials.json');
  console.log(JSON.stringify({ loggedIn, authMethod: loggedIn ? SCRIPT.auth ?? 'claude.ai' : 'none' }));
  process.exit(loggedIn ? 0 : 1);
}

const prompt = fs.readFileSync(0, 'utf8');
const model = option('--model');
const tools = option('--tools').split(',').filter((name) => name !== '');
const answers = option('--json-schema') ?? '';
const role = tools.length === 0 ? 'probe' : answers.includes('open_question') ? 'writer' : answers.includes('wrong_fixes') ? 'reader' : !tools.includes('Edit') ? 'planner' : answers.includes('proof_ready') ? 'tester' : answers.includes('reviewed') ? 'reviewer' : 'implementer';
const session = option('--resume') ?? option('--session-id') ?? 'nenhuma';

const seen = CONFIG + '/projects/seen';
fs.mkdirSync(seen, { recursive: true });
const count = fs.readdirSync(seen).filter((name) => name.startsWith(role + '-')).length + 1;
const name = `${role}-${String(count).padStart(3, '0')}.json`;
fs.writeFileSync(seen + '/.new', JSON.stringify({ args, prompt, env: process.env }));
fs.renameSync(seen + '/.new', seen + '/' + name);

// A conversa guarda o gasto só quando o programa sai por conta própria, como no de verdade.
const file = `${CONFIG}/projects/-work/${session}.jsonl`;
const spent = option('--resume') && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).spent : 0;
fs.mkdirSync(CONFIG + '/projects/-work', { recursive: true });
const remember = (value) => fs.writeFileSync(file, JSON.stringify({ type: 'user', spent: value }));
if (!fs.existsSync(file)) remember(0);

const say = (event) => fs.writeSync(1, JSON.stringify(event) + '\n');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let usd = 0;
const spend = (value) => (usd += value);
const end = (event) => {
  remember(spent + usd);
  say({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: spent + usd, modelUsage: { [model]: { contextWindow: 1_000_000 } }, ...event });
};
// Ao receber o pedido de encerrar, o de verdade sai com o gasto. `ignore()` faz um que não atende.
let deaf = false;
const ignore = () => (deaf = true);
process.on('SIGINT', () => {
  if (deaf) return;
  end({ subtype: 'error_during_execution', is_error: true });
  process.exit(0);
});
const limit = (info) => say({ type: 'rate_limit_event', rate_limit_info: info });
const STOP = { reason: 'missing', tried: ['procurei no projeto'] };
const REUSE = { project: 'nada parecido', platform: 'não precisa', dependencies: 'nenhuma instalada' };
const answer = (verdict, extra = {}) => end({ structured_output: { answer: { verdict, summary: '', stop: STOP, ...extra } } });
const plan = (extra = {}) => answer('planned', { plan: { reason: 'primeiro plano', files: ['src/color.ts'], steps: ['trocar a cor'], avoid: ['o tema claro'], reuse: REUSE, ...extra } });

/** Escreve um ticket, com os campos trocados por `more`. */
const draft = (more = {}, extra = {}) => answer('drafted', { ticket: { ...SCRIPT.ticket, ...more }, ...extra });
const doubt = (...wrong) => answer('read', { wrong_fixes: wrong.map(([fix, passes]) => ({ fix, passes })) });

/** Grava os programas da prova e responde com eles: `{ 'case-1': [corpo, esperado] }`. Um texto no lugar do par é o motivo de não testar. */
const prove = (cases, extra = {}) => {
  for (const [id, given] of Object.entries(cases)) if (Array.isArray(given)) fs.writeFileSync(`.ovenbird/${id}.mjs`, given[0]);
  answer('proof_ready', { cases: Object.entries(cases).map(([id, given]) => (Array.isArray(given) ? { case: id, command: ['node', `.ovenbird/${id}.mjs`], expected: given[1] } : { case: id, cannot: given })), ...extra });
};
/** Responde com achados: `[corpo, esperado, resto]`. */
const review = (findings = [], extra = {}) => {
  const list = findings.map(([body, expected, more = {}], i) => {
    fs.writeFileSync(`.ovenbird/review/${i + 1}.mjs`, body);
    return { text: `achado ${i + 1}`, at: 'src/color.ts:1', command: ['node', `.ovenbird/review/${i + 1}.mjs`], expected, ...more };
  });
  answer('reviewed', { findings: list, notes: [], guards: [], ...extra });
};

const servers = Object.keys(JSON.parse(option('--mcp-config') ?? '{"mcpServers":{}}').mcpServers);
const init = (extra = {}) => say({
  type: 'system', subtype: 'init', model, apiKeySource: 'none',
  tools: [...tools, ...(role === 'probe' ? [] : ['StructuredOutput']), ...(servers.length > 0 ? ['mcp__ovenbird__run'] : [])],
  mcp_servers: servers.map((name) => ({ name, status: 'connected' })), ...extra,
});
/** Os dois eventos de uma ferramenta usada: o pedido do modelo e o que voltou. */
let uses = 0;
const used = (name, failed = false) => {
  const id = `toolu_${++uses}`;
  say({ type: 'assistant', message: { model, content: [{ type: 'tool_use', id, name, input: {} }] } });
  say({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: '', ...(failed ? { is_error: true } : {}) }] } });
};
const speak = (text, as = model) => say({ type: 'assistant', message: { model: as, content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 99, cache_read_input_tokens: 400, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 99 } } } });

/** Usa a ferramenta de comando como o programa de verdade: pelo servidor que veio em --mcp-config. */
async function run(command) {
  const server = JSON.parse(option('--mcp-config')).mcpServers.ovenbird;
  const relay = spawn(server.command, server.args, { stdio: ['pipe', 'pipe', 'inherit'] });
  let text = '';
  const waiting = new Map();
  relay.stdout.setEncoding('utf8').on('data', (chunk) => {
    const lines = (text + chunk).split('\n');
    text = lines.pop();
    for (const line of lines) {
      const { id, result } = JSON.parse(line);
      waiting.get(id)?.(result);
    }
  });
  const ask = (id, method, params) => new Promise((resolve) => {
    waiting.set(id, resolve);
    relay.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  await ask(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '0' } });
  relay.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const result = await ask(2, 'tools/call', { name: 'run', arguments: { command } });
  relay.stdin.end();
  used('mcp__ovenbird__run', result.isError);
  return result.content[0].text;
}

const BODIES = SCRIPT[role] ?? (role === 'probe' ? [`end({ result: 'OK' });`] : []);
const body = BODIES[Math.min(count, BODIES.length) - 1];
if (body === undefined) {
  console.error(`o teste não disse o que o ${role} faz na vez ${count}`);
  process.exit(3);
}
if (!body.startsWith('// sem init')) init();
const helpers = { fs, prompt, args, model, session, count, spent, say, sleep, spend, end, answer, plan, prove, review, draft, doubt, init, speak, used, run, spawn, option, ignore, limit, resumed: args.includes('--resume') };
await new (Object.getPrototypeOf(async () => {}).constructor)(...Object.keys(helpers), body)(...Object.values(helpers));
