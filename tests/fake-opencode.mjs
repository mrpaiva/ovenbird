#!/usr/bin/env node
// Um opencode de mentira: fala o mesmo formato de eventos, segue um roteiro e chama as ferramentas do Ovenbird pelo servidor
// que a configuração da caixa aponta. O teste põe o roteiro no lugar de SCRIPT e os modelos no lugar de MODELS. O que ele
// viu fica em `$HOME/.local/share/opencode/seen`, que é a pasta `opencode/` da execução.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

const SCRIPT = [];
const MODELS = [];
const args = process.argv.slice(2);

if (args[0] === '--version') {
  console.log('opencode v2.6.7');
  process.exit(0);
}
if (args[0] === 'models') {
  console.log(MODELS.join('\n'));
  process.exit(0);
}

const prompt = fs.readFileSync(0, 'utf8');
const seen = `${process.env.HOME}/.local/share/opencode/seen`;
fs.mkdirSync(seen, { recursive: true });
const count = fs.readdirSync(seen).filter((name) => name.endsWith('.json')).length + 1;
// Escrito com nome provisório e trocado depois: quem lê nunca pega um arquivo pela metade.
fs.writeFileSync(`${seen}/.new`, JSON.stringify({ args, prompt, env: process.env }));
fs.renameSync(`${seen}/.new`, `${seen}/${String(count).padStart(3, '0')}.json`);

// O último corpo se repete, como no Claude de mentira.
const body = SCRIPT[Math.min(count, SCRIPT.length) - 1];
if (body === undefined) {
  console.error(`o teste não disse o que o opencode faz na vez ${count}`);
  process.exit(3);
}

let deaf = false;
process.on('SIGINT', () => {
  if (deaf) return;
  process.exit(130);
});

// A conversa que o programa diz ter: a que veio depois de `--session`, ou `ses_a1` numa conversa nova. Um evento pode trazer o seu.
const sessionArg = args.indexOf('--session');
const session = sessionArg === -1 ? 'ses_a1' : args[sessionArg + 1];
const say = (event) => fs.writeSync(1, JSON.stringify({ ...event, sessionID: event.sessionID ?? session }) + '\n');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ignore = () => {
  deaf = true;
};
const speak = (cost = 0) => say({ type: 'step_finish', part: { cost } });
const used = (tool, status = 'completed', input = {}) => say({ type: 'tool_use', part: { tool, state: { status, input } } });
/** Um evento de erro; com `timestamp`, ele sai com essa hora, como o provedor a manda. */
const fail = (error, timestamp) => say({ type: 'error', error, ...(timestamp === undefined ? {} : { timestamp }) });
/** Grava um texto na pasta de dados do opencode de mentira, que o teste lê como `opencode/<nome>` da execução. */
const keep = (name, text) => {
  const dir = `${process.env.HOME}/.local/share/opencode`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/${name}`, String(text));
};
const edit = (file, text) => {
  fs.writeFileSync(file, text);
  used('edit', 'completed', { filePath: file });
};

// O repasse das ferramentas do Ovenbird: o servidor MCP da configuração da caixa, falado por linhas de JSON.
const config = JSON.parse(fs.readFileSync('/etc/opencode/opencode.json', 'utf8'));
const [command, ...rest] = config.mcp.servers.ovenbird.command;
const relay = spawn(command, rest, { stdio: ['pipe', 'pipe', 'inherit'] });
let nextId = 1;
let pending = '';
const waiting = new Map();
relay.stdout.setEncoding('utf8').on('data', (chunk) => {
  const lines = (pending + chunk).split('\n');
  pending = lines.pop();
  for (const line of lines) {
    const { id, result } = JSON.parse(line);
    waiting.get(id)?.(result);
  }
});
const ask = (method, params) => new Promise((resolve) => {
  const id = nextId++;
  waiting.set(id, resolve);
  relay.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});
if (!body.startsWith('// sem lista')) {
  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'opencode-de-mentira', version: '0' } });
  relay.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  await ask('tools/list', {});
}
const call = async (name, input) => {
  const result = await ask('tools/call', { name, arguments: input });
  return result;
};
/** Usa uma ferramenta do Ovenbird e devolve o texto dela; o evento vai com o que foi pedido. */
const useOvenbird = async (name, input) => {
  const result = await call(name, input);
  used(`ovenbird_${name}`, result.isError ? 'error' : 'completed', input);
  return result.content[0].text;
};
const run = (command) => useOvenbird('run', { command });
const answer = (verdict, extra = {}) => useOvenbird('answer', { answer: { verdict, summary: '', ...extra } });
/** Um CONNECT pela ponte do HTTPS_PROXY, como o programa faria: devolve a primeira linha da resposta. */
const connect = (to) => new Promise((resolve, reject) => {
  const proxy = new URL(process.env.HTTPS_PROXY);
  const socket = net.connect(Number(proxy.port), proxy.hostname, () => socket.write(`CONNECT ${to} HTTP/1.1\r\nHost: ${to}\r\n\r\n`));
  socket.once('data', (data) => {
    resolve(data.toString().split('\r\n')[0]);
    socket.destroy();
  });
  socket.on('error', reject);
});

/** Uma conexão direta, sem a ponte: devolve `ligou` ou o código do erro de rede. */
const direct = (host, port) => new Promise((resolve) => {
  const socket = net.connect(port, host, () => {
    socket.destroy();
    resolve('ligou');
  });
  socket.on('error', (error) => resolve(error.code));
  socket.setTimeout(5000, () => {
    socket.destroy();
    resolve('demorou');
  });
});

const helpers = { fs, prompt, args, say, sleep, ignore, speak, used, fail, keep, edit, run, answer, connect, direct, call };
await new (Object.getPrototypeOf(async () => {}).constructor)(...Object.keys(helpers), body)(...Object.values(helpers));
relay.stdin.end();
process.exit(0);
