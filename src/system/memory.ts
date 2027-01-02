// Quanta memória uma caixa usa, e quanto ela pode usar. Só lê `/proc`: não pede senha de administrador nem outro programa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { familyOf, type ProcessId } from './process.ts';

const MB = 1024 * 1024;

/** Uma caixa de comando ou de teste usa até um quarto da memória do computador: sobra para as outras e para o resto. */
export function memoryLimit(): number {
  return os.totalmem() / 4;
}

/** O motivo que o agente e a pessoa leem. */
export function overText(limit: number): string {
  return `passou de ${Math.floor(limit / MB)} MB de memória`;
}

/**
 * A caixa com este processo 1 passou do limite? A primeira conta é barata e pode contar duas vezes o que um processo divide com
 * os filhos. Só quando ela passa é feita a segunda, que divide essas páginas entre eles.
 */
export function isOver(init: ProcessId, limit: number): boolean {
  const pids = familyOf(init);
  const files = tmpfsBytes(init.pid);
  const sum = (read: (pid: number) => number): number => pids.reduce((total, pid) => total + read(pid), files);
  return sum(residentBytes) > limit && sum(sharedOutBytes) > limit;
}

/** A soma dos campos, que o kernel escreve em kB. `undefined` se o processo terminou ou não pode ser lido. */
function readFields(file: string, names: readonly string[]): number | undefined {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return names.reduce((total, name) => total + Number(new RegExp(`^${name}:\\s+(\\d+) kB$`, 'm').exec(text)?.[1] ?? 0), 0) * 1024;
  } catch {
    return undefined;
  }
}

/** O que é só do processo, na memória ou no disco de troca. Os arquivos abertos não contam: o kernel os solta quando falta memória. */
function residentBytes(pid: number): number {
  return readFields(`/proc/${pid}/status`, ['RssAnon', 'VmSwap']) ?? 0;
}

function sharedOutBytes(pid: number): number {
  return readFields(`/proc/${pid}/smaps_rollup`, ['Pss_Anon', 'SwapPss']) ?? residentBytes(pid);
}

type Mount = { device: string; place: string; type: string };

function readMounts(pid: number | 'self'): Mount[] {
  try {
    return fs.readFileSync(`/proc/${pid}/mountinfo`, 'utf8').split('\n').filter((line) => line !== '').map((line) => {
      const [before = '', after = ''] = line.split(' - ');
      const fields = before.split(' ');
      return { device: fields[2]!, place: fields[4]!, type: after.split(' ')[0]! };
    });
  } catch {
    return [];
  }
}

/** O dispositivo de uma pasta, como o `mountinfo` o escreve. */
function deviceOf(dir: string): string {
  const { dev } = fs.statSync(dir);
  return `${(dev >> 8) & 0xfff}:${(dev & 0xff) | ((dev >> 12) & 0xfff00)}`;
}

/** Os arquivos das pastas que a caixa criou na memória, como `/tmp`. As que já existiam fora dela não são dela. */
function tmpfsBytes(pid: number): number {
  const outside = new Set(readMounts('self').map(({ device }) => device));
  const own = new Map(readMounts(pid).filter(({ device, type }) => type === 'tmpfs' && !outside.has(device)).map(({ device, place }) => [device, place]));
  let total = 0;
  for (const [device, place] of own) {
    try {
      const inside = path.join(`/proc/${pid}/root`, place);
      // Outra pasta pode estar montada por cima: a conta seria a do disco dela.
      if (deviceOf(inside) !== device) continue;
      const { blocks, bfree, bsize } = fs.statfsSync(inside);
      total += (blocks - bfree) * bsize;
    } catch {
      // A caixa terminou durante a leitura.
    }
  }
  return total;
}
