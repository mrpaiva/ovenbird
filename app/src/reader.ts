import { execFile, type ExecFileException } from 'node:child_process';
import type { Board, Column, Mark } from '../../src/board.ts';
import type { Reading } from './controls.ts';

/** Diz ao Electron qual é o Node da pessoa. Quem a escreve é `start`, por cima de qualquer valor que já exista. */
export const NODE_VARIABLE = 'OVENBIRD_APP_NODE';

/** O quadro inteiro vem numa linha. Passar disto é defeito do leitor, e não um quadro grande. */
const MAX_BYTES = 64 * 1024 * 1024;

const COLUMNS: Record<Column, true> = { queue: true, proof: true, code: true, check: true, you: true, delivered: true };
const MARKS: Record<Mark, true> = { passed: true, failed: true, unknown: true };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isMissingOrText = (value: unknown): boolean => value === undefined || isText(value);

function isCase(value: unknown): boolean {
  return isRecord(value) && isText(value.id) && isText(value.mark) && Object.hasOwn(MARKS, value.mark);
}

function isRow(value: unknown): boolean {
  return isRecord(value) && isText(value.label) && Array.isArray(value.cases) && value.cases.every(isCase);
}

/** A espera de `Sua vez`: a pergunta é texto, e o motivo, a hora e o tempo vêm como texto ou não vêm. */
function isWait(value: unknown): boolean {
  return isRecord(value) && isText(value.question) && isMissingOrText(value.why) && isMissingOrText(value.since) && isMissingOrText(value.ago);
}

function isCard(value: unknown): boolean {
  return isRecord(value) && isText(value.run) && isText(value.project) && isText(value.title) && isText(value.column) && Object.hasOwn(COLUMNS, value.column)
    && isMissingOrText(value.review) && isMissingOrText(value.line) && isMissingOrText(value.back) && isMissingOrText(value.foot)
    && (value.rows === undefined || (Array.isArray(value.rows) && value.rows.every(isRow)))
    && (value.wait === undefined || isWait(value.wait))
    && (value.counted === undefined || value.counted === false);
}

function isProject(value: unknown): boolean {
  return isRecord(value) && isText(value.key) && isText(value.name) && isMissingOrText(value.beside) && Number.isInteger(value.cancelled) && Number.isInteger(value.old);
}

/** O quadro que o leitor escreveu, ou nada se a saída não é exatamente uma linha com ele. */
export function understand(out: string): Board | undefined {
  if (out.indexOf('\n') !== out.length - 1) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(out);
  } catch {
    return undefined;
  }
  const isBoard = isRecord(value) && value.v === 1 && value.type === 'board' && isText(value.at)
    && Array.isArray(value.cards) && value.cards.every(isCard) && Array.isArray(value.projects) && value.projects.every(isProject);
  return isBoard ? value as Board : undefined;
}

/** O ambiente do leitor: o da janela, menos o que muda o Node, que poderia carregar outro código ou escrever em arquivos. */
export function readerEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('NODE_')));
}

/** Por que o leitor falhou. Num erro que ninguém tratou, o Node escreve a mensagem no meio, entre o código e a pilha. */
function reason(error: ExecFileException, stderr: string): string {
  if (typeof error.code === 'string') return error.message;
  const lines = stderr.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^Node\.js v\d/.test(line));
  const said = lines.map((line) => /^(?:Uncaught )?\w*Error(?: \[\w+\])?: (.+)$/.exec(line)?.[1]).find((text) => text !== undefined) ?? lines.at(-1);
  return (said ?? `o leitor terminou com ${error.signal ?? `o código ${error.code}`}, sem dizer por quê`).replace(/\.+$/, '');
}

/**
 * Abre o leitor do quadro, `src/board-feed.ts`, com o Node da pessoa, e conta o que ele respondeu, uma vez. Com `process.execPath`
 * quem o abriria seria o Electron. Devolve como encerrá-lo antes da resposta.
 */
export function readBoard(node: string, script: string, env: NodeJS.ProcessEnv, tell: (reading: Reading) => void): () => void {
  const child = execFile(node, [script], { env: readerEnvironment(env), maxBuffer: MAX_BYTES }, (error, stdout, stderr) => {
    if (error !== null) return tell({ error: reason(error, stderr) });
    const board = understand(stdout);
    tell(board === undefined ? { error: 'a resposta do leitor não foi entendida' } : { board });
  });
  child.stdin?.on('error', () => {}).end();
  return () => void child.kill();
}
