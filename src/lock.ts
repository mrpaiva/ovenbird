import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

/**
 * Pega a trava exclusiva e devolve o descritor aberto, ou `undefined` se ela já tem dono.
 * A trava vale enquanto alguém mantiver o descritor aberto: quem o herda também a segura.
 */
export function acquireLock(path: string, waitSeconds = 0): number | undefined {
  const fd = fs.openSync(path, 'a');
  const args = waitSeconds > 0 ? ['-w', String(waitSeconds), '3'] : ['-n', '3'];
  const result = spawnSync('flock', args, { stdio: ['ignore', 'ignore', 'pipe', fd], encoding: 'utf8' });
  if (result.status === 0) return fd;
  fs.closeSync(fd);
  if (result.status === 1) return undefined;
  throw new Error(`não consegui usar o flock: ${result.error?.message ?? result.stderr.trim()}`);
}

/**
 * Diz se a trava está presa sem tentar pegá-la, para nunca atrapalhar quem está começando.
 * O dispositivo vem do ponto de montagem porque o de `stat` difere do que o kernel mostra em btrfs.
 */
export function isLocked(path: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(path, 'r');
  } catch {
    return false;
  }
  try {
    const mountId = /^mnt_id:\s*(\d+)$/m.exec(fs.readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))?.[1];
    const mount = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').find((l) => l.startsWith(`${mountId} `));
    const [major, minor] = (mount?.split(' ')[2] ?? '').split(':').map(Number);
    const inode = String(fs.fstatSync(fd, { bigint: true }).ino);
    return fs.readFileSync('/proc/locks', 'utf8').split('\n').some((line) => {
      const fields = line.trim().split(/\s+/);
      if (fields[1] !== 'FLOCK') return false;
      const [lockMajor = '', lockMinor = '', lockInode] = (fields[5] ?? '').split(':');
      return lockInode === inode && parseInt(lockMajor, 16) === major && parseInt(lockMinor, 16) === minor;
    });
  } finally {
    fs.closeSync(fd);
  }
}
