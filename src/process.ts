import fs from 'node:fs';

/** Um processo específico: o número sozinho pode ser reutilizado, o par com a hora de início não. */
export type ProcessId = { pid: number; born: string };

export function identify(pid: number): ProcessId | undefined {
  const stat = readStat(pid);
  return stat && { pid, born: stat.born };
}

export function isAlive({ pid, born }: ProcessId): boolean {
  const stat = readStat(pid);
  return stat !== undefined && stat.born === born && stat.state !== 'Z' && stat.state !== 'X';
}

export function killProcess(id: ProcessId): void {
  if (!isAlive(id)) return;
  try {
    process.kill(id.pid, 'SIGKILL');
  } catch {
    // Terminou entre a conferência e o sinal.
  }
}

/** Outros processos que têm este arquivo aberto no descritor `fd`. */
export function holders(file: string, fd: number): { id: ProcessId; name: string }[] {
  const real = fs.realpathSync(file);
  return fs.readdirSync('/proc').flatMap((entry) => {
    const pid = Number(entry);
    if (!Number.isInteger(pid) || pid === process.pid) return [];
    try {
      if (fs.readlinkSync(`/proc/${pid}/fd/${fd}`) !== real) return [];
      const name = fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
      const id = identify(pid);
      return id === undefined ? [] : [{ id, name }];
    } catch {
      return []; // De outro usuário, ou terminou durante a leitura.
    }
  });
}

function readStat(pid: number): { state: string; born: string } | undefined {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { state: fields[0]!, born: fields[19]! };
  } catch {
    return undefined;
  }
}
