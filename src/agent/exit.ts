import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { oneLine } from '../system/index.ts';

// A saída: o único caminho para fora da caixa do opencode. Roda do lado de fora, com o condutor. Só liga a opencode.ai:443, e o
// endereço vem do código, nunca do pedido. Depois do pedido, não olha o conteúdo: repassa os bytes nos dois sentidos, e anota
// só a hora em que chegou o último byte do provedor.

const HOST = 'opencode.ai';
const PORT = 443;
const MAX_REQUEST_BYTES = 8192;
/** Quantas conexões ficam abertas ao mesmo tempo. Cada uma ocupa memória do condutor, e quem as abre é um programa da caixa. */
const MAX_CONNECTIONS = 100;
const BLANK = Buffer.from('\r\n\r\n');
const ESTABLISHED = 'HTTP/1.1 200 Connection Established\r\n\r\n';
const FORBIDDEN = 'HTTP/1.1 403 Forbidden\r\n\r\n';
const BAD_GATEWAY = 'HTTP/1.1 502 Bad Gateway\r\n\r\n';

export type Address = { host: string; port: number; allowHalfOpen: true };
export type ExitOptions = { socketPath: string; log: (text: string) => void; reach?: (to: Address) => net.Socket };

/** Só o pedido exato passa: outro método, outro endereço ou outra porta são recusados. */
const isAllowed = (line: string): boolean => /^CONNECT opencode\.ai:443 HTTP\/1\.[01]$/.test(line);

const firstLine = (text: string): string => text.split(/\r?\n/)[0]!;

/** A segunda palavra da primeira linha, como o log a mostra: sem controle e cortada em 200 caracteres. */
function askedAddress(text: string): string {
  const word = oneLine(firstLine(text).trim().split(/\s+/)[1] ?? '').slice(0, 200);
  return word === '' ? '<vazio>' : word;
}

/**
 * Abre o socket da saída e liga cada conexão que pede o endereço certo ao destino. Devolve como fechar tudo, e a hora
 * do último byte que chegou do provedor (no relógio de `performance.now()`; `-Infinity` enquanto nenhum chegou).
 */
export async function openExit(options: ExitOptions): Promise<{ close: () => Promise<void>; heardAt: () => number }> {
  const reach = options.reach ?? ((to: Address) => net.connect({ host: to.host, port: to.port, allowHalfOpen: to.allowHalfOpen }));
  const open = new Set<net.Socket>();
  let lastByteAt = -Infinity;
  const track = (socket: net.Socket): void => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    // Um erro numa ponta não derruba o condutor: a conexão termina, e as outras seguem.
    socket.on('error', () => {});
  };

  const serve = (client: net.Socket): void => {
    let head = Buffer.alloc(0);
    const onData = (chunk: Buffer): void => {
      head = Buffer.concat([head, chunk]);
      const end = head.subarray(0, MAX_REQUEST_BYTES).indexOf(BLANK);
      if (end === -1) {
        if (head.length > MAX_REQUEST_BYTES) refuse();
        return;
      }
      stop();
      if (!isAllowed(firstLine(head.subarray(0, end).toString('utf8')))) refuse();
      else connect(head.subarray(end + BLANK.length));
    };
    const onEnd = (): void => {
      stop();
      if (head.length > 0) refuse();
      else client.end();
    };
    // Tira os ouvintes antes de qualquer resposta: depois disso, nada mais é lido, guardado ou respondido.
    const stop = (): void => {
      client.off('data', onData);
      client.off('end', onEnd);
    };
    const refuse = (): void => {
      stop();
      options.log(`saída recusada: ${askedAddress(head.toString('utf8'))}\n`);
      client.write(FORBIDDEN);
      client.resume();
      client.destroySoon();
    };
    const unreachable = (): void => {
      client.write(BAD_GATEWAY);
      client.destroySoon();
    };
    const connect = (rest: Buffer): void => {
      client.pause();
      if (rest.length > 0) client.unshift(rest);
      let target: net.Socket;
      try {
        target = reach({ host: HOST, port: PORT, allowHalfOpen: true });
      } catch {
        unreachable();
        return;
      }
      track(target);
      let connected = false;
      target.once('connect', () => {
        connected = true;
        client.write(ESTABLISHED);
        client.pipe(target);
        target.pipe(client);
        // Depois do `pipe`, que continua quem repassa: este ouvinte só anota a hora, e não lê nada do cliente.
        target.on('data', () => {
          lastByteAt = performance.now();
        });
      });
      target.on('close', () => {
        if (!connected) client.write(BAD_GATEWAY);
        // `destroySoon` deixa sair o que ainda falta; `destroy` cortaria o fim de uma resposta.
        client.destroySoon();
      });
      client.on('close', (hadError: boolean) => {
        if (hadError || !connected) target.destroy();
        else target.destroySoon();
      });
    };

    client.on('data', onData);
    client.on('end', onEnd);
  };

  const server = net.createServer({ allowHalfOpen: true }, (client) => {
    track(client);
    serve(client);
  });
  server.maxConnections = MAX_CONNECTIONS;
  server.on('drop', () => options.log(`saída cheia: mais de ${MAX_CONNECTIONS} conexões abertas\n`));
  fs.rmSync(options.socketPath, { force: true });
  // O caminho de um socket não pode passar de cerca de cem letras; a partir da pasta atual ele é curto.
  await new Promise<void>((resolve, reject) => {
    server.on('listening', resolve);
    server.on('error', reject);
    server.listen(path.relative(process.cwd(), options.socketPath));
  });
  // Um erro ao aceitar conexão não pode derrubar o condutor.
  server.on('error', () => {});

  return {
    close: async () => {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      for (const socket of open) socket.destroy();
      await closed;
    },
    heardAt: () => lastByteAt,
  };
}
