import fs from 'node:fs';
import path from 'node:path';
import { isId, UnreadableJournal } from '../run/index.ts';
import { isConducted, isHeldUnseen, oneLine, Refused, stateRoot } from '../system/index.ts';
import { parseWave, type WaveEvent } from './events.ts';
import { computeWave, currentWave, listLine, statusLines, type WaveState } from './state.ts';

/** Uma onda lida, ou o motivo de não poder ser lida. */
type View = { id: string; state: WaveState } | { id: string; problem: string };

/** Os eventos de uma onda, como estão no disco agora. Só lê. */
function readEvents(file: string): Buffer {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new UnreadableJournal('events.jsonl não existe');
    throw new UnreadableJournal(`não consegui abrir events.jsonl: ${String(code)}`);
  }
}

/** A pasta das ondas, dentro do estado do Ovenbird. */
export function wavesRoot(): string {
  return path.join(stateRoot(), 'waves');
}

/** Os identificadores das ondas que têm pasta, em ordem. Sem a pasta, nenhum. Só lê. */
export function listWaves(): string[] {
  const root = wavesRoot();
  return fs.existsSync(root) ? fs.readdirSync(root).filter((name) => isId(name)).sort() : [];
}

/** Os eventos de uma onda, como estão no disco agora, já lidos. Uma onda que não se lê dá erro, com o motivo. */
export function readWave(id: string): WaveEvent[] {
  return parseWave(readEvents(path.join(wavesRoot(), id, 'events.jsonl')));
}

/** Uma onda, do jeito que `currentWave` a vê. Um erro dela não esconde as outras. */
function viewWave(root: string, id: string): View {
  const dir = path.join(root, id);
  const lock = path.join(dir, 'lock');
  try {
    const read = (): WaveState => computeWave(parseWave(readEvents(path.join(dir, 'events.jsonl'))));
    return { id, state: currentWave(() => isConducted(lock), read, () => isHeldUnseen(lock)) };
  } catch (error) {
    return { id, problem: oneLine((error as Error).message) };
  }
}

/** Das mais novas para as mais antigas, e no empate, pelo identificador. */
function newestFirst(a: { id: string; state: WaveState }, b: { id: string; state: WaveState }): number {
  if (a.state.startedAt !== b.state.startedAt) return a.state.startedAt > b.state.startedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * `ovenbird wave status [onda]`: sem argumento, uma linha por onda; com o identificador ou o nome de uma, o detalhe dela.
 * Só lê: nunca cria nem muda nada em `waves/`.
 */
export function waveStatus(wanted?: string): string[] {
  const root = wavesRoot();
  const views = listWaves().map((id) => viewWave(root, id));
  const readable = views.filter((view): view is Extract<View, { state: WaveState }> => 'state' in view).sort(newestFirst);
  const unreadable = views.filter((view): view is Extract<View, { problem: string }> => 'problem' in view);

  if (wanted === undefined) {
    if (views.length === 0) return ['nenhuma onda'];
    return [
      ...readable.map(({ id, state }) => listLine(id, state)),
      ...unreadable.map(({ id, problem }) => `${id}  não consegui ler: ${problem}`),
    ];
  }

  // O identificador vale primeiro, mesmo que outra onda tenha esse nome.
  const byId = views.find((view) => view.id === wanted);
  if (byId !== undefined) {
    if ('problem' in byId) throw new Refused(`a onda ${byId.id} não pode ser lida: ${byId.problem}`);
    return statusLines(byId.id, byId.state);
  }
  const named = readable.filter(({ state }) => state.name === wanted);
  if (named.length === 0) throw new Refused(`não há uma onda ${oneLine(wanted)}`);
  if (named.length > 1) {
    throw new Refused(`há mais de uma onda com o nome ${oneLine(wanted)}: ${named.map(({ id }) => id).join(', ')}; use o identificador`);
  }
  return statusLines(named[0]!.id, named[0]!.state);
}
