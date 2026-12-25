// Dentro de uma caixa sem rede: uma API de mentira, e o Claude Code de verdade falando com ela.
// Uso: node fake-api.mjs <roteiro.json> <programa> [argumentos]. Cada item do roteiro é uma resposta do modelo.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

// Com OAUTH, também um serviço de login em que cada token de renovação vale uma vez, contado numa pasta que as caixas dividem.
const oauth = process.env.OAUTH;
if (oauth !== undefined) {
  const used = oauth + '/used';
  https.createServer({ key: fs.readFileSync(oauth + '/key.pem'), cert: fs.readFileSync(oauth + '/cert.pem') }, (request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const send = (status, value) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(value));
      };
      if (!request.url.includes('oauth/token')) return send(404, {});
      const token = JSON.parse(body).refresh_token;
      const known = fs.existsSync(used) ? fs.readFileSync(used, 'utf8').split('\n') : [];
      if (known.includes(token)) return send(400, { error: 'invalid_grant', error_description: 'Refresh token not found or invalid' });
      fs.appendFileSync(used, token + '\n');
      // Demora, para a outra sessão chegar no meio da renovação.
      setTimeout(() => send(200, {
        token_type: 'Bearer', access_token: 'acesso-novo', refresh_token: 'renovar-novo', expires_in: 28800, scope: 'user:inference user:profile user:sessions:claude_code',
      }), 1000);
    });
  }).listen(8443, '127.0.0.1');
  // O programa fala com o endereço de verdade do login por um proxy, que entrega tudo ao serviço acima.
  http.createServer().on('connect', (request, socket) => {
    const inside = net.connect(8443, '127.0.0.1', () => socket.write('HTTP/1.1 200 OK\r\n\r\n'));
    inside.pipe(socket).pipe(inside);
    for (const side of [inside, socket]) side.on('error', () => {});
  }).listen(8100, '127.0.0.1');
}

const [planPath, program, ...args] = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
let turn = 0;

const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const json = (status, value, headers = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(value));
    };
    if (!request.url.startsWith('/v1/messages') || request.url.includes('count_tokens')) {
      return json(404, { type: 'error', error: { type: 'not_found_error', message: 'não há' } });
    }
    const { model } = JSON.parse(body);
    const step = plan[Math.min(turn++, plan.length - 1)];
    if (step.status !== undefined) {
      return json(step.status, { type: 'error', error: { type: step.type, message: step.message } }, step.headers);
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', ...step.headers });
    const event = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const usage = { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    event('message_start', { message: { id: `msg_${turn}`, type: 'message', role: 'assistant', model: step.model ?? model, content: [], stop_reason: null, stop_sequence: null, usage } });
    step.content.forEach((block, index) => {
      const tool = block.type === 'tool_use';
      event('content_block_start', { index, content_block: tool ? { type: 'tool_use', id: `toolu_${turn}_${index}`, name: block.name, input: {} } : { type: 'text', text: '' } });
      event('content_block_delta', { index, delta: tool ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } : { type: 'text_delta', text: block.text } });
      event('content_block_stop', { index });
    });
    const stop_reason = step.content.some(({ type }) => type === 'tool_use') ? 'tool_use' : 'end_turn';
    event('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 200 } });
    event('message_stop', {});
    response.end();
  });
});
server.listen(8099, '127.0.0.1', () => {
  const child = spawn(program, args, { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 1));
});
