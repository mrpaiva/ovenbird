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

/**
 * Pede ao programa que o processo 1 do isolamento abriu que encerre por conta própria.
 * O sinal vai a ele: o processo 1 o ignoraria, e o `bwrap` de fora morreria levando tudo.
 */
export function interruptChildren(init: ProcessId): void {
  if (!isAlive(init)) return;
  for (const entry of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entry) || readStat(Number(entry))?.parent !== init.pid) continue;
    try {
      process.kill(Number(entry), 'SIGINT');
    } catch {
      // Terminou entre a conferência e o sinal.
    }
  }
}

/** O processo e todos os que nasceram dele. Quem perde o pai dentro de um isolamento passa a ser filho do processo 1 dele. */
export function familyOf(init: ProcessId): number[] {
  if (!isAlive(init)) return [];
  const children = new Map<number, number[]>();
  for (const entry of fs.readdirSync('/proc')) {
    const parent = /^\d+$/.test(entry) ? readStat(Number(entry))?.parent : undefined;
    if (parent !== undefined) children.set(parent, [...(children.get(parent) ?? []), Number(entry)]);
  }
  const family = [init.pid];
  // A lista cresce durante a volta: cada um traz os filhos dele.
  for (const pid of family) family.push(...(children.get(pid) ?? []));
  return family;
}

// O nascimento do processo vem cortado para baixo em até 10 ms, e `Date.now()` em até 1 ms. O resto é folga:
// a hora de `/proc/uptime`, também cortada, pode adiantar a conta em 10 ms, e um comando chamado 50 ms antes
// do evento tem de continuar recusado, por isso o valor fica bem abaixo de 40.
const ROUNDING_MS = 20;

/**
 * Hora mais tarde em que este programa pode ter sido chamado, mesmo que a máquina ocupada o tenha feito demorar a começar.
 * Nunca antes da hora real, e até uns 30 ms depois dela.
 */
export function calledAt(): number {
  const uptime = Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
  // O kernel conta o nascimento do processo em centésimos de segundo desde que a máquina ligou.
  return Date.now() - (uptime - Number(readStat(process.pid)!.born) / 100) * 1000 + ROUNDING_MS;
}

/**
 * Se este programa roda numa caixa que encerra tudo ao fechar: o processo 1 é o `bwrap`, ou o ambiente traz `SANDBOX_RUNTIME=1`.
 * São dois sinais porque no sandbox do Claude Code o processo 1 aparece com outro nome, e quem o denuncia é a variável.
 * Sem como saber, é `false`.
 */
export function isBoxed(comm = '/proc/1/comm', env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SANDBOX_RUNTIME === '1') return true;
  try {
    return fs.readFileSync(comm, 'utf8').trim() === 'bwrap';
  } catch {
    return false;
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

function readStat(pid: number): { state: string; parent: number; born: string } | undefined {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { state: fields[0]!, parent: Number(fields[1]), born: fields[19]! };
  } catch {
    return undefined;
  }
}

/** O sinal de que um arquivo aberto não passa aos programas que este abre, como o Linux o mostra em `/proc`. */
const CLOSE_ON_EXEC = 0o2000000;

/**
 * Fecha o que quem abriu este programa deixou passar sem querer, além da entrada, da saída e do erro. O Electron deixa passar os canais
 * internos da janela, e por aqui eles chegariam ao condutor e ao agente, que os segurariam depois de ela morrer. O que o Node deste
 * programa abriu traz `CLOSE_ON_EXEC`, e fica. Chame no começo do programa, antes de abrir outro.
 */
export function closeInherited(): void {
  for (const entry of fs.readdirSync('/proc/self/fdinfo')) {
    const fd = Number(entry);
    if (fd <= 2) continue;
    try {
      const flags = /^flags:\s*([0-7]+)/m.exec(fs.readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))?.[1];
      if (flags !== undefined && (Number.parseInt(flags, 8) & CLOSE_ON_EXEC) === 0) fs.closeSync(fd);
    } catch {
      // É o da própria leitura da pasta, que já fechou.
    }
  }
}
