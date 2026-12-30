import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { oneLine, Refused } from './errors.ts';
import { checkFields, isRecord, version } from './flow.ts';
import type { Journal, Slot } from './journal.ts';
import { acquireLock, isLocked } from './lock.ts';
import { runsRoot, type RunDir } from './store.ts';

/** Os totais que valem sem `machine.json`: 3 passos de agente e 2 de prova ao mesmo tempo. */
export const DEFAULT_TOTALS: Record<Slot, number> = { agent: 3, proof: 2 };
export type Totals = Record<Slot, number>;
export type Machine = { totals: Totals } | { problem: string };
/** Quem espera numa vaga: a posição na fila, quantas vagas estão ocupadas e o total. `problem` é o que impede a conta. */
export type Queue = { slot: Slot; position: number; busy: number; total: number } | { slot: Slot; problem: string };

const ENTRY = /^\d{9}-/;
const OK = (): undefined => undefined;

/** Lê `machine.json` sem guardar nada: quem confere a vez vê a troca de totais em até 2 s. */
export function parseMachine(text: string): { totals: Totals } | { problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { problem: `não é um JSON válido: ${(error as Error).message}` };
  }
  if (!isRecord(value)) return { problem: 'precisa ser um objeto JSON' };
  const errors = checkFields(value, { version }, { slots: (v) => (isRecord(v) ? undefined : 'precisa ser um objeto') });
  const slots = value.slots;
  if (isRecord(slots)) {
    errors.push(...checkFields(slots, {}, { agent: OK, proof: OK }).map((error) => `slots: ${error}`));
    for (const slot of ['agent', 'proof'] as const) {
      const total = slots[slot];
      if (total === undefined) continue;
      if (!Number.isInteger(total) || (total as number) < 1 || (total as number) > 10) {
        errors.push(`slots.${slot} precisa ser um inteiro de 1 a 10, e é ${JSON.stringify(total)}`);
      }
    }
  }
  if (errors.length > 0) return { problem: errors.join('; ') };
  const given = (isRecord(slots) ? slots : {}) as Partial<Totals>;
  return { totals: { agent: given.agent ?? DEFAULT_TOTALS.agent, proof: given.proof ?? DEFAULT_TOTALS.proof } };
}

export function machinePath(): string {
  return path.join(os.homedir(), '.config', 'ovenbird', 'machine.json');
}

/** Lê `machine.json` a cada chamada. Sem o arquivo, valem os padrões; com ele inválido, o problema traz o caminho na frente. */
export function readMachine(): Machine {
  const file = machinePath();
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { totals: { ...DEFAULT_TOTALS } };
    return { problem: oneLine(`${file}: não consegui ler: ${(error as Error).message}`) };
  }
  const parsed = parseMachine(text);
  if ('problem' in parsed) return { problem: oneLine(`${file}: ${parsed.problem}`) };
  return parsed;
}

/** `run`, `answer` e `resume` recusam com `machine.json` inválido, antes de gravar ou gastar nada. */
export function requireMachine(): { totals: Totals } {
  const machine = readMachine();
  if ('problem' in machine) throw new Refused(machine.problem);
  return machine;
}

function slotsRoot(): string {
  return path.join(path.dirname(runsRoot()), 'slots');
}

function slotDir(slot: Slot): string {
  return path.join(slotsRoot(), slot);
}

function entriesOf(slot: Slot): string[] {
  try {
    return fs.readdirSync(slotDir(slot)).filter((name) => ENTRY.test(name)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Uma vaga é um arquivo travado pelo processo que a tem: o nome traz a ordem de chegada e a execução. */
type Entry = { name: string; file: string; fd: number | undefined };

/** Cria a entrada da vez. `undefined` só se um sinal matou o `flock` que a travaria: aí o arquivo é apagado. */
function enter(slot: Slot, id: string): Entry | undefined {
  const last = entriesOf(slot).at(-1);
  const name = `${String((last === undefined ? 0 : Number(last.slice(0, 9))) + 1).padStart(9, '0')}-${id}`;
  const file = path.join(slotDir(slot), name);
  const fd = acquireLock(file);
  if (fd === undefined) {
    fs.rmSync(file, { force: true });
    return undefined;
  }
  return { name, file, fd };
}

/** Solta a vaga: apaga o arquivo antes de fechar o descritor. Chamar de novo não faz nada. */
function drop(entry: Entry): void {
  if (entry.fd === undefined) return;
  fs.rmSync(entry.file, { force: true });
  fs.closeSync(entry.fd);
  entry.fd = undefined;
}

/**
 * Conta as entradas vivas antes de `name`, e para ao chegar ao `total`. Uma entrada sem dono é apagada.
 * Só roda com `slots/lock` na mão, para ninguém criar ou apagar entrada ao mesmo tempo.
 */
function countAhead(slot: Slot, name: string, total: number): number {
  let alive = 0;
  for (const entry of entriesOf(slot)) {
    if (entry === name) return alive;
    if (alive >= total) return alive;
    const file = path.join(slotDir(slot), entry);
    const fd = acquireLock(file);
    if (fd === undefined) {
      alive++;
      continue;
    }
    fs.rmSync(file, { force: true });
    fs.closeSync(fd);
  }
  return alive;
}

/**
 * Espera a vez de um passo numa vaga. Devolve a função que a solta, ou `undefined` se foi cancelada antes.
 * `notice` avisa `queued` na primeira espera e `slot_granted` quando a vaga é dada depois dela.
 * Quem espera não ocupa outra vaga: a entrada é apagada assim que a espera é cancelada.
 */
export async function takeSlot(
  { id, isCancelled }: { id: string; isCancelled: () => boolean },
  slot: Slot,
  notice: (type: 'queued' | 'slot_granted') => void,
): Promise<(() => void) | undefined> {
  fs.mkdirSync(slotDir(slot), { recursive: true, mode: 0o700 });
  const lock = path.join(slotsRoot(), 'lock');
  let entry: Entry | undefined;
  let waited = false;
  try {
    for (;;) {
      if (isCancelled()) {
        if (entry !== undefined) drop(entry);
        return undefined;
      }
      const fd = acquireLock(lock);
      if (fd === undefined) {
        await sleep(50);
        continue;
      }
      let turn = false;
      try {
        entry ??= enter(slot, id);
        if (entry !== undefined) {
          const machine = readMachine();
          turn = 'totals' in machine && countAhead(slot, entry.name, machine.totals[slot]) < machine.totals[slot];
        }
      } finally {
        fs.closeSync(fd);
      }
      // O Node só entrega um sinal quando o laço de eventos roda: sem esta pausa, um Ctrl+C dado durante o flock ainda abriria o modelo.
      await sleep(10);
      if (isCancelled() || entry === undefined) continue;
      if (turn) {
        if (waited) notice('slot_granted');
        const granted = entry;
        return () => drop(granted);
      }
      if (!waited) {
        notice('queued');
        waited = true;
      }
      await sleep(300);
    }
  } catch (error) {
    if (entry !== undefined) drop(entry);
    throw error;
  }
}

/** Pede a vaga de um passo da execução e grava a espera no diário. Devolve a função que a solta, ou `undefined` se cancelada. */
export function takeStepSlot(run: RunDir, journal: Journal, step: string, slot: Slot): Promise<(() => void) | undefined> {
  return takeSlot({ id: run.id, isCancelled: () => fs.existsSync(run.cancel) }, slot, (type) => journal.append({ type, step, slot }));
}

/** A conta da posição: `ahead` são as vivas antes da própria, `alive` todas as vivas, e a vaga conta até `total`. */
export function placeOf(ahead: number, alive: number, total: number): { position: number; busy: number } {
  return { position: Math.max(1, ahead + 1 - total), busy: Math.min(total, alive) };
}

/** O que a linha `esperando:` diz: a vaga, a posição e as ocupadas; ou o que impede a conta. Serve ao `status` e ao `ticket`. */
export function queueText(queue: Queue): string {
  if ('problem' in queue) return oneLine(queue.problem);
  const slot = queue.slot === 'agent' ? 'vaga de agente' : 'vaga de prova';
  return `${slot}, ${queue.position}ª na fila (${queue.busy} de ${queue.total} ocupadas)`;
}

/** Quem espera numa vaga, para o `status`: só lê, sem apagar nada e sem tentar a trava. */
export function queueOf(slot: Slot, id: string): Queue | undefined {
  const names = entriesOf(slot);
  const index = names.findLastIndex((name) => name.slice(10) === id);
  if (index < 0) return undefined;
  const machine = readMachine();
  if ('problem' in machine) return { slot, problem: machine.problem };
  const live = (name: string): boolean => isLocked(path.join(slotDir(slot), name));
  const ahead = names.slice(0, index).filter(live).length;
  const alive = names.filter((name, i) => i === index || live(name)).length;
  return { slot, ...placeOf(ahead, alive, machine.totals[slot]), total: machine.totals[slot] };
}

/**
 * Se uma entrada tem dono. Uma que sumiu depois da lista não tem dono. Uma que existe e não abre é erro, e não livre: `isLocked`
 * devolve falso quando não consegue abrir o arquivo, e aí a conta mostraria um número errado.
 */
function hasOwner(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.R_OK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  return isLocked(file);
}

/**
 * Quantas entradas com dono há em cada tipo, sem o teto do `total`: quem aplica o teto é `board`. Só lê: não apaga entrada sem
 * dono e não tenta a trava, como `queueOf`. Um erro de leitura sai como erro.
 */
export function aliveSlots(): Record<Slot, number> {
  const count = (slot: Slot): number => entriesOf(slot).filter((name) => hasOwner(path.join(slotDir(slot), name))).length;
  return { agent: count('agent'), proof: count('proof') };
}
