// Abre o Ovenbird no terminal que o `script` deu, e conta como ele terminou. Os sinais do terminal chegam aqui também, e não o param.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [file, detached, ...args] = process.argv.slice(2);
for (const signal of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(signal, () => {});
// Solto, ele escreve no terminal sem ser avisado quando o terminal fecha.
const child = spawn(process.execPath, args, { stdio: 'inherit', detached: detached === 'solto' });
const save = (value) => {
  fs.writeFileSync(`${file}.novo`, JSON.stringify(value));
  fs.renameSync(`${file}.novo`, file);
};
save({ pid: child.pid });
child.on('exit', (code, signal) => save({ pid: child.pid, code, signal }));
