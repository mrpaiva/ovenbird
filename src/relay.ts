import net from 'node:net';

// Roda dentro da caixa do agente, como servidor da ferramenta de comando. Só repassa: quem entende o
// pedido e abre a outra caixa é o condutor, do lado de fora.
const socket = net.connect(process.argv[2]!);
process.stdin.pipe(socket);
socket.pipe(process.stdout);
socket.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
socket.on('close', () => process.exit());
