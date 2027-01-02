import { type Check, isRecord, parseLines, text } from '../run/index.ts';
import type { WaveIssue } from './wave.ts';

type Base = { v: 1; seq: number; at: string };
/** Uma issue como o `wave_started` a copia: a do arquivo da onda, sem o caminho do ticket. */
export type StartedIssue = Omit<WaveIssue, 'ticket'>;
/** Os eventos de uma onda. A parte é o número da issue, como texto e sem `#`: `"46"`. */
export type WaveEvent = Base & (
  | { type: 'wave_started'; name: string; project: string; repository: string; spec: string; base: string; from: string; branch: string; issues: StartedIssue[] }
  | { type: 'run_started'; part: string; run: string }
  | { type: 'part_joined'; part: string; run: string; commit: string }
  | { type: 'part_aside'; part: string; reason: string }
  | { type: 'wave_ended'; state: 'finished' | 'cancelled' }
);

const ISSUE = /^#[1-9]\d*$/;

const isIssueText = (value: unknown): boolean => typeof value === 'string' && ISSUE.test(value);
const isIssueList = (value: unknown): boolean => Array.isArray(value) && value.every(isIssueText);
const isTextList = (value: unknown): boolean => Array.isArray(value) && value.every((one) => typeof one === 'string');
const isCriteria = (value: unknown): boolean => Array.isArray(value)
  && value.every((one) => Number.isSafeInteger(one) && (one as number) >= 1);

/** Uma issue do `wave_started`: a forma que o arquivo da onda já tem, sem `ticket`. */
const isStarted = (item: unknown): boolean => isRecord(item)
  && isIssueText(item.issue)
  && isCriteria(item.criteria)
  && (item.after === undefined || isIssueList(item.after))
  && (item.allows === undefined || isTextList(item.allows));

const issues: Check = (v) => (Array.isArray(v) && v.length > 0 && v.every(isStarted)
  ? undefined
  : 'precisa ser uma lista com ao menos uma issue, com issue, criteria e os campos opcionais de cada uma');

const ended: Check = (v) => (v === 'finished' || v === 'cancelled' ? undefined : 'só pode ser "finished" ou "cancelled"');

/** Os campos de cada tipo, e como cada um é conferido. Campo a mais é aceito, como no registro de uma execução. */
const FIELDS: Record<WaveEvent['type'], Record<string, Check>> = {
  wave_started: { name: text, project: text, repository: text, spec: text, base: text, from: text, branch: text, issues },
  run_started: { part: text, run: text },
  part_joined: { part: text, run: text, commit: text },
  part_aside: { part: text, reason: text },
  wave_ended: { state: ended },
};

/** Um evento é inteiro quando cada campo do tipo passa na conferência; campo que falta conta como errado. */
function isWhole(event: Record<string, unknown>): boolean {
  const fields = FIELDS[event.type as WaveEvent['type']];
  return Object.entries(fields).every(([field, check]) => check(event[field]) === undefined);
}

/** Lê o `events.jsonl` de uma onda. A última linha cortada sai; o resto, se não é um evento conhecido, é recusado. */
export function parseWave(content: Buffer): WaveEvent[] {
  return parseLines<WaveEvent>(content, Object.keys(FIELDS), isWhole).events;
}
