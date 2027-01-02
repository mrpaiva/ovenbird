import { spawn } from 'node:child_process';
import type { Board, Card, Column, Mark } from '../../src/board/index.ts';
import type { PanelCell, PanelProblem, PanelStep, PanelStop, RunPanel } from '../../src/window/index.ts';
import type { News, Said } from './news.ts';

/** Diz ao Electron qual é o Node da pessoa. Quem a escreve é `start`, por cima de qualquer valor que já exista. */
export const NODE_VARIABLE = 'OVENBIRD_APP_NODE';

/** O quadro inteiro vem numa linha. Passar disto é defeito do leitor, e não um quadro grande. */
const MAX_BYTES = 64 * 1024 * 1024;
/** Do que o leitor escreve de erro, só o fim é guardado: ele fica aberto por horas. */
const MAX_ERROR = 64 * 1024;
const NEWLINE = 0x0a;

const COLUMNS: Record<Column, true> = { queue: true, proof: true, code: true, check: true, you: true, delivered: true };
const ACTS: Record<NonNullable<Card['act']>, true> = { approve: true, answer: true };
const MARKS: Record<Mark, true> = { passed: true, failed: true, unknown: true };
const KINDS: Record<PanelStep['kind'], true> = { person: true, agent: true, script: true };
const STATES: Record<PanelStep['state'], true> = { you: true, now: true, done: true, todo: true };
const CELLS: Record<PanelCell['mark'], true> = { '✓': true, '✕': true, '–': true };
const PATHS: Record<NonNullable<PanelStop['paths']>['chosen'], true> = { short: true, full: true };
/** Uma lista escrita, e não o tipo do motor, que ainda não traz `terminal`. */
const STOP_ACTS: readonly string[] = ['approve', 'answer', 'resume', 'terminal'];

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isText = (value: unknown): value is string => typeof value === 'string';
const isMissingOrText = (value: unknown): boolean => value === undefined || isText(value);
const isMissingOrInteger = (value: unknown): boolean => value === undefined || Number.isInteger(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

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
    && (value.act === undefined || (isText(value.act) && Object.hasOwn(ACTS, value.act)))
    && (value.counted === undefined || value.counted === false);
}

function isProject(value: unknown): boolean {
  return isRecord(value) && isText(value.key) && isText(value.name) && isMissingOrText(value.beside) && Number.isInteger(value.cancelled) && Number.isInteger(value.old);
}

/** Uma conta de vagas: quantas estão ocupadas e quantas existem, em números inteiros. */
function isSlot(value: unknown): boolean {
  return isRecord(value) && Number.isInteger(value.busy) && Number.isInteger(value.total);
}

/** As vagas são o `problem` do `machine.json`, em texto, ou as duas contas, de agente e de prova. Se `problem` existe, ele decide. */
function isSlots(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return 'problem' in value ? isText(value.problem) : isSlot(value.agent) && isSlot(value.proof);
}

/** O gasto de hoje: um número finito e não negativo, e `at_least`, que só vem como `true`. */
function isToday(value: unknown): boolean {
  return isRecord(value) && typeof value.usd === 'number' && Number.isFinite(value.usd) && value.usd >= 0 && (value.at_least === undefined || value.at_least === true);
}

/** O que uma linha do leitor diz: um quadro, ou só que ele está vivo. Nada, se a janela não a entende. */
export function understand(line: string): { board: Board } | 'alive' | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || value.v !== 1 || !isText(value.at)) return undefined;
  if (value.type === 'alive') return 'alive';
  const isBoard = value.type === 'board' && Array.isArray(value.cards) && value.cards.every(isCard) && Array.isArray(value.projects) && value.projects.every(isProject)
    && (value.slots === undefined || isSlots(value.slots)) && (value.today === undefined || isToday(value.today));
  return isBoard ? { board: value as Board } : undefined;
}

/** Um passo: o nome e o tipo e o estado, com valores conhecidos; o tempo e a volta são texto; a posição é um inteiro. */
function isStep(value: unknown): boolean {
  return isRecord(value) && isText(value.name) && isText(value.kind) && Object.hasOwn(KINDS, value.kind) && isText(value.state) && Object.hasOwn(STATES, value.state)
    && isMissingOrText(value.time) && isMissingOrText(value.back) && isMissingOrInteger(value.to);
}

/** Um caso do ticket: as três partes que a janela mostra, todas em texto. */
function isTicketCase(value: unknown): boolean {
  return isRecord(value) && isText(value.id) && isText(value.action) && isText(value.expected);
}

/** O que o ticket diz: tudo pode faltar, mas o que veio tem o tipo certo. */
function isTicket(value: unknown): boolean {
  return isRecord(value) && isMissingOrInteger(value.version) && isMissingOrText(value.path) && isMissingOrText(value.whole) && isMissingOrText(value.outside)
    && isMissingOrText(value.limits) && isMissingOrText(value.source) && (value.warnings === undefined || isTexts(value.warnings))
    && (value.cases === undefined || (Array.isArray(value.cases) && value.cases.every(isTicketCase)));
}

/** Uma célula da prova: a marca conhecida, e o texto que pode faltar. */
function isCell(value: unknown): boolean {
  return isRecord(value) && isText(value.mark) && Object.hasOwn(CELLS, value.mark) && isMissingOrText(value.text);
}

/** Uma linha da prova: uma célula por nome de coluna, e não mais nem menos. */
function isProofRow(value: unknown, columns: number): boolean {
  return isRecord(value) && isText(value.id) && isMissingOrText(value.expected) && Array.isArray(value.cells) && value.cells.length === columns && value.cells.every(isCell);
}

/** A prova: os nomes das colunas, e as linhas com uma célula para cada um. */
function isProof(value: unknown): boolean {
  if (!isRecord(value) || !isTexts(value.labels) || !Array.isArray(value.rows)) return false;
  const columns = value.labels.length;
  const rows: unknown[] = value.rows;
  return rows.every((row) => isProofRow(row, columns));
}

/** A execução: o cabeçalho e os passos, e o que pode faltar (o resumo, o ticket, a prova e a caixa de aprovação), sempre do tipo certo. `null` não vale em nenhum campo. */
function isRun(value: Record<string, unknown>): boolean {
  return isText(value.at) && isText(value.run) && isText(value.project) && isText(value.title) && Number.isInteger(value.seen) && isTexts(value.chips)
    && Array.isArray(value.steps) && value.steps.every(isStep) && isMissingOrText(value.summary)
    && (value.ticket === undefined || isTicket(value.ticket)) && (value.proof === undefined || isProof(value.proof))
    && isMissingOrText(value.heading) && isMissingOrText(value.intro) && (value.stop === undefined || isStop(value.stop))
    && (value.usage === undefined || isUsage(value.usage));
}

/** Um número que dá para mostrar: de zero para cima. */
function isAmount(value: unknown): boolean {
  return typeof value === 'number' && value >= 0;
}

/** O gasto de uma parada por limite: os minutos e o dinheiro, e o que foi liberado de cada um, que pode faltar. */
function isUsage(value: unknown): boolean {
  return isRecord(value) && isAmount(value.minutes) && isAmount(value.usd) && (value.of_minutes === undefined || isAmount(value.of_minutes))
    && (value.of_usd === undefined || isAmount(value.of_usd)) && (value.at_least === undefined || value.at_least === true);
}

/** Os textos da confirmação de cancelar: o título, a frase, o botão e os itens, que podem faltar. */
function isCancel(value: unknown): boolean {
  return isRecord(value) && isText(value.title) && isText(value.line) && isText(value.button) && (value.points === undefined || isTexts(value.points));
}

/** O que a caixa de retomar diz: o nome do botão e a linha do que ele libera. */
function isResume(value: unknown): boolean {
  return isRecord(value) && isText(value.label) && isText(value.line);
}

/** Uma resposta da caixa: o veredito e o título em texto, e a ajuda em texto ou ausente. */
function isOption(value: unknown): boolean {
  return isRecord(value) && isText(value.verdict) && isText(value.title) && isMissingOrText(value.help);
}

/** O caminho sugerido: o caminho conhecido, `locked` verdadeiro ou falso, a linha em texto e o porquê em texto ou ausente. */
function isPaths(value: unknown): boolean {
  return isRecord(value) && isText(value.chosen) && Object.hasOwn(PATHS, value.chosen) && typeof value.locked === 'boolean' && isText(value.line) && isMissingOrText(value.why);
}

/** A caixa `Sua vez`: o ato conhecido e a pergunta em texto; a espera, as respostas e o que é só de um ato vêm ou não vêm. Só `resume`, que dá nome ao botão, não pode faltar no ato dele. */
function isStop(value: unknown): boolean {
  return isRecord(value) && isText(value.act) && STOP_ACTS.includes(value.act) && isText(value.question) && isMissingOrText(value.since) && isMissingOrText(value.ago)
    && (value.options === undefined || (Array.isArray(value.options) && value.options.every(isOption)))
    && (value.paths === undefined || isPaths(value.paths))
    && (value.errors === undefined || isTexts(value.errors))
    && isMissingOrText(value.why) && isMissingOrText(value.reason) && (value.tried === undefined || isTexts(value.tried)) && isMissingOrText(value.textGoesTo)
    && (value.act === 'resume' ? isResume(value.resume) : value.resume === undefined) && isMissingOrText(value.hint)
    && (value.cancel === undefined || isCancel(value.cancel));
}

/**
 * O que uma linha do leitor do painel diz: a execução ou o `problem`, como `{ run }`, ou só que o leitor está vivo (`alive`). Nada, se a
 * janela não entende a linha. O `problem` não traz `at`; a execução traz.
 */
export function understandRun(line: string): { run: RunPanel | PanelProblem } | 'alive' | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || value.v !== 1) return undefined;
  if (value.type === 'alive') return isText(value.at) ? 'alive' : undefined;
  if (value.type === 'problem') return isText(value.text) && isMissingOrText(value.why) ? { run: value as PanelProblem } : undefined;
  if (value.type === 'run') return isRun(value) ? { run: value as RunPanel } : undefined;
  return undefined;
}

/**
 * Junta os pedaços que chegam e entrega cada linha inteira. Corta nos bytes, e não no texto: um caractere de mais de um byte pode
 * vir dividido em dois pedaços. Uma linha maior que `max` bytes vai para `tooLong`, sem esperar o fim dela.
 */
export function splitLines(max: number, tell: (line: string) => void, tooLong: () => void): (chunk: Buffer) => void {
  let parts: Buffer[] = [];
  let size = 0;
  return (chunk) => {
    for (let from = 0; from < chunk.length;) {
      const end = chunk.indexOf(NEWLINE, from);
      const part = chunk.subarray(from, end === -1 ? undefined : end);
      size += part.length;
      if (size > max) return tooLong();
      parts.push(part);
      if (end === -1) return;
      const line = Buffer.concat(parts).toString('utf8');
      parts = [];
      size = 0;
      tell(line);
      from = end + 1;
    }
  };
}

/** O ambiente do leitor: o da janela, menos o que muda o Node, que poderia carregar outro código ou escrever em arquivos. */
export function readerEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('NODE_')));
}

/**
 * Por que um programa terminou: `who` é quem terminou, e `ended` é o sinal ou o código. Num erro que ninguém tratou, o Node escreve
 * a mensagem no meio, entre o código e a pilha.
 */
export function reason(who: string, ended: string, stderr: string): string {
  const lines = stderr.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^Node\.js v\d/.test(line));
  const said = lines.map((line) => /^(?:Uncaught )?\w*Error(?: \[\w+\])?: (.+)$/.exec(line)?.[1]).find((text) => text !== undefined) ?? lines.at(-1);
  return (said ?? `${who} terminou com ${ended}, sem dizer por quê`).replace(/\.+$/, '');
}

/**
 * Abre um leitor do motor com o Node da pessoa, e conta cada notícia dele, lida por `understand`, até ele terminar. Com
 * `process.execPath` quem o abriria seria o Electron. A entrada dele fica aberta enquanto a janela existe: se a janela morre, ela
 * fecha, e o leitor termina sozinho. O fim dele, ou uma linha que a janela não entende, é contado uma vez, e é a última notícia.
 * Devolve como encerrar o leitor, sem contar mais nada.
 */
function follow<S extends Said>(understand: (line: string) => S | 'alive' | undefined, node: string, args: string[], env: NodeJS.ProcessEnv, tell: (news: News<S>) => void): () => void {
  const child = spawn(node, args, { env: readerEnvironment(env), stdio: 'pipe' });
  let isOver = false;
  let stderr = '';
  const stop = (): void => {
    isOver = true;
    child.stdin.end();
    child.kill();
  };
  const finish = (last: News<S>): void => {
    if (isOver) return;
    stop();
    tell(last);
  };
  const strange = (): void => finish('strange');
  const read = splitLines(MAX_BYTES, (line) => {
    if (isOver) return;
    const said = understand(line);
    if (said === undefined) strange();
    else tell(said);
  }, strange);
  child.stdin.on('error', () => {});
  child.stdout.on('data', (chunk: Buffer) => {
    if (!isOver) read(chunk);
  });
  child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr = (stderr + text).slice(-MAX_ERROR)));
  child.on('error', ({ message }) => finish({ ended: message }));
  child.on('close', (code, signal) => finish({ ended: reason('o leitor', signal ?? `o código ${code}`, stderr) }));
  return stop;
}

/** O leitor do quadro, `src/board-feed.ts`, que fica aberto enquanto a janela existe. */
export const followBoard = (node: string, script: string, env: NodeJS.ProcessEnv, tell: (news: News) => void): (() => void) =>
  follow(understand, node, [script, '--follow'], env, tell);

/** O leitor do painel, `src/run-feed.ts`, que fica aberto enquanto o painel mostra a execução `run`. */
export const followRun = (node: string, script: string, run: string, env: NodeJS.ProcessEnv, tell: (news: News<{ run: RunPanel | PanelProblem }>) => void): (() => void) =>
  follow(understandRun, node, [script, run, '--follow'], env, tell);
