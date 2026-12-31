import { type ChildProcess, spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';

// A ponte: roda dentro da caixa, ao lado do programa do agente. Escuta em 127.0.0.1, numa porta que o sistema escolhe, e repassa
// cada conexão, sem olhar, ao socket da saída, que fica do lado de fora. Abre o programa com HTTPS_PROXY apontando para ela.
// Não importa nada de src/: a caixa a monta sozinha.

const [socketPath, program, ...args] = process.argv.slice(2);
if (socketPath === undefined || program === undefined) {
  console.error('uso: node src/bridge.ts <socket> <programa> [argumentos]');
  process.exit(2);
}

function fail(error: Error): never {
  console.error(`não consegui abrir ${program}: ${error.message}`);
  process.exit(127);
}

const server = net.createServer({ allowHalfOpen: true }, (inside) => {
  const outside = net.connect({ path: socketPath, allowHalfOpen: true });
  // Um erro numa ponta só termina essa conexão: a ponte e as outras seguem.
  inside.on('error', () => {});
  outside.on('error', () => {});
  inside.pipe(outside);
  outside.pipe(inside);
  outside.on('close', () => inside.destroySoon());
  inside.on('close', (hadError: boolean) => {
    if (hadError) outside.destroy();
    else outside.destroySoon();
  });
});

server.on('error', (error) => {
  if (server.listening) return;
  console.error(`não consegui abrir a porta da ponte: ${error.message}`);
  process.exit(1);
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as net.AddressInfo;
  // Os sinais vão ao programa, e a ponte só termina depois dele. Registrados antes do programa começar, no mesmo bloco.
  let child: ChildProcess | undefined;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => child?.kill(signal));
  }
  try {
    child = spawn(program, args, { stdio: 'inherit', env: { ...process.env, HTTPS_PROXY: `http://127.0.0.1:${port}` } });
  } catch (error) {
    fail(error as Error);
  }
  child.on('error', fail);
  child.on('exit', (code, signal) => process.exit(code ?? 128 + os.constants.signals[signal!]));
});
