import { joinItems, readSettled, UnreadableJournal } from '../run/index.ts';
import { shortName } from '../repository/index.ts';
import { oneLine } from '../system/index.ts';
import type { WaveEvent } from './events.ts';

/** Uma issue da onda e em que pé ela está. `run` é a última execução que começou (ou a que entrou); `reason`, o motivo de ficar de lado. */
export type WavePart = {
  issue: string;
  after: string[];
  status: 'waiting' | 'running' | 'joined' | 'aside' | 'blocked';
  run?: string;
  reason?: string;
};
/** A onda inteira, só dos eventos. `lastSeq` é o número do último evento, e é o que o laço de leitura compara. */
export type WaveState = {
  name: string;
  project: string;
  branch: string;
  from: string;
  startedAt: string;
  lastSeq: number;
  status: 'running' | 'finished' | 'cancelled' | 'failed';
  reason?: 'interrupted';
  parts: WavePart[];
};

type Status = WavePart['status'];

/**
 * O estado da onda a partir dos eventos, sem ler nada. Um evento errado é recusado com a linha dele. O último evento de
 * cada parte diz em que pé ela está; uma parte espera, sem ter começado, quando alguma das de `after` está de lado ou bloqueada.
 */
export function computeWave(events: readonly WaveEvent[]): WaveState {
  const [start] = events;
  if (start === undefined) throw new UnreadableJournal('events.jsonl não tem nenhum evento');
  if (start.type !== 'wave_started') throw new UnreadableJournal('linha 1 de events.jsonl não é o começo de uma onda');
  const issues = start.issues.map(({ issue, after = [] }) => ({ issue, after }));
  const parts = new Map<string, WavePart>(issues.map(({ issue, after }): [string, WavePart] => [issue, { issue, after, status: 'waiting' }]));
  const lastRun = new Map<string, string>();
  let end: 'finished' | 'cancelled' | undefined;

  for (const event of events.slice(1)) {
    const line = `linha ${event.seq} de events.jsonl`;
    if (end !== undefined) throw new UnreadableJournal(`${line} vem depois do fim da onda`);
    if (event.type === 'wave_started') throw new UnreadableJournal(`${line} começa a onda de novo`);
    if (event.type === 'wave_ended') {
      end = event.state;
      continue;
    }
    const key = `#${event.part}`;
    const part = parts.get(key);
    if (part === undefined) throw new UnreadableJournal(`${line} cita a parte ${oneLine(event.part)}, que não está na onda`);
    const put = (status: Status, run?: string, reason?: string): void => {
      parts.set(key, {
        issue: key,
        after: part.after,
        status,
        ...(run === undefined ? {} : { run }),
        ...(reason === undefined ? {} : { reason }),
      });
    };
    if (event.type === 'run_started') {
      lastRun.set(key, event.run);
      put('running', event.run);
    } else if (event.type === 'part_joined') {
      put('joined', event.run);
    } else {
      put('aside', lastRun.get(key), event.reason);
    }
  }

  // Uma parte que espera, e cuja dependência ficou de lado ou bloqueada, também fica bloqueada. Repetir até nada mudar cobre a cadeia em qualquer ordem.
  for (let changed = true; changed;) {
    changed = false;
    for (const part of parts.values()) {
      if (part.status !== 'waiting') continue;
      const stuck = part.after.some((id) => {
        const other = parts.get(id);
        return other !== undefined && (other.status === 'aside' || other.status === 'blocked');
      });
      if (!stuck) continue;
      parts.set(part.issue, { ...part, status: 'blocked' });
      changed = true;
    }
  }

  const last = events.at(-1)!;
  return {
    name: start.name,
    project: start.project,
    branch: start.branch,
    from: start.from,
    startedAt: start.at,
    lastSeq: last.seq,
    status: end ?? 'running',
    parts: issues.map(({ issue }) => parts.get(issue)!),
  };
}

/**
 * A onda que está aberta: o nome e o repositório que o `wave_started` gravou, quando ela ainda não teve `wave_ended`. Uma onda
 * que ninguém conduz continua aberta: pode ser retomada. Erra como `computeWave` erra, com um registro que não se lê.
 */
export function openStart(events: readonly WaveEvent[]): { name: string; repository: string } | undefined {
  const state = computeWave(events);
  const [start] = events;
  if (state.status !== 'running' || start?.type !== 'wave_started') return undefined;
  return { name: start.name, repository: start.repository };
}

/** Uma onda que anda sem ninguém a conduzir foi interrompida. Só vale depois de `readSettled` confirmar que nada mudou. */
export function currentWave(isConducted: () => boolean, read: () => WaveState, isHeld: () => boolean = () => false): WaveState {
  return readSettled(isConducted, read, (state) => state.status === 'running', (state): WaveState => ({
    ...state, status: 'failed', reason: 'interrupted',
  }), isHeld);
}

/** O estado como se escreve: `failed (interrupted)` quando a onda foi interrompida. */
function stateText({ status, reason }: WaveState): string {
  return reason === 'interrupted' ? 'failed (interrupted)' : status;
}

/** A onda em detalhe: o cabeçalho e uma linha por issue, na ordem do arquivo. */
export function statusLines(id: string, state: WaveState): string[] {
  const head = [
    `onda ${oneLine(state.name)} (${id}): ${stateText(state)}`,
    `projeto ${oneLine(state.project)}, na branch ${oneLine(state.branch)}, a partir de ${oneLine(shortName(state.from))}`,
  ];
  const rows = state.parts.map((part, index) => {
    const after = part.after.length === 0 ? '' : `, depois de ${joinItems(part.after)}`;
    return `${index + 1}. ${part.issue}${after}: ${partText(part)}`;
  });
  return [...head, ...rows];
}

function partText({ status, run, reason }: WavePart): string {
  switch (status) {
    case 'running':
      return `running, na execução ${oneLine(run!)}`;
    case 'joined':
      return `joined, pela execução ${oneLine(run!)}`;
    case 'aside':
      return `aside${run === undefined ? '' : `, pela execução ${oneLine(run)}`}: ${oneLine(reason!)}`;
    default:
      return status;
  }
}

/** Uma linha da lista de ondas: o identificador, o nome, o estado e quantas issues já entraram na branch. */
export function listLine(id: string, state: WaveState): string {
  const joined = state.parts.filter(({ status }) => status === 'joined').length;
  const total = state.parts.length;
  return `${id}  ${oneLine(state.name)}  ${stateText(state)}  ${joined} de ${total} ${total === 1 ? 'issue' : 'issues'} na branch`;
}
