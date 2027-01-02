import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isConducted, isHeldUnseen, oneLine, stateRoot } from '../system/index.ts';
import type { Flow, Project } from './flow.ts';
import { parseJournal, type RunEvent, UnreadableJournal } from './journal.ts';
import type { RuntimePlan } from './runtime.ts';
import { computeState, isAwaiting, type RunState } from './state.ts';
import { readIfThere } from './versions.ts';

const ID = /^[a-z0-9]{6}$/;

/** A pasta de uma execução e onde fica cada coisa dentro dela. */
export type RunDir = ReturnType<typeof runDir>;

export function runDir(dir: string) {
  const log = (seq: number, step: string, ending = 'log'): string =>
    path.join(dir, 'logs', `${seq}-${step.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 60)}.${ending}`);
  return {
    id: path.basename(dir),
    dir,
    flowDir: path.join(dir, 'flow'),
    project: path.join(dir, 'project.json'),
    ticket: path.join(dir, 'ticket.md'),
    /** A versão 1 é o próprio `ticket.md`, como em toda execução; as seguintes têm arquivo próprio. */
    ticketVersion: (version: number) => path.join(dir, version === 1 ? 'ticket.md' : `ticket-${version}.md`),
    events: path.join(dir, 'events.jsonl'),
    lock: path.join(dir, 'lock'),
    /** Pedido de cancelamento: existe quando alguém pediu e o condutor precisa atender. */
    cancel: path.join(dir, 'cancel'),
    /** Pedido para seguir sem esperar pelas dependências: quem atende é o condutor que espera, ou o próximo que o abrir. */
    now: path.join(dir, 'now'),
    logs: path.join(dir, 'logs'),
    log,
    /** Tudo o que o programa do agente disse, um JSON por linha. */
    stream: (seq: number, step: string) => log(seq, step, 'jsonl'),
    commandsLog: (seq: number, step: string) => log(seq, step, 'commands.log'),
    probe: (model: string, ending: string) => path.join(dir, 'logs', `probe-${model.replace(/[^\w.-]/g, '_')}.${ending}`),
    runtime: path.join(dir, 'runtime.json'),
    /** As instruções dos papéis, como estavam no `run`. */
    roles: path.join(dir, 'roles'),
    /** Uma cópia de trabalho para cada versão do ticket. */
    copy: (version: number) => path.join(dir, `worktree-${version}`),
    /** Objetos do git que nascem na execução, para nenhum entrar no repositório da pessoa. */
    objects: path.join(dir, 'objects'),
    /** As conversas dos agentes, no formato do Claude Code. */
    sessions: path.join(dir, 'sessions'),
    /** As conversas do opencode, só desta execução: a pasta de dados que a caixa dele monta. */
    opencode: path.join(dir, 'opencode'),
    box: path.join(dir, 'box'),
    /** O que a mudança leva, escrito para um script isolado julgar. Some quando ele termina. */
    deliverable: path.join(dir, 'deliverable'),
    /** O que um programa da prova grava: aparece em `/out`. Some quando ele termina. */
    out: path.join(dir, 'out'),
    /** Onde o testador e o revisor trabalham. Some no fim da visita, menos o que a prova e a revisão guardam. */
    desk: path.join(dir, 'desk'),
    /** Os programas de cada prova, que ninguém mais muda. */
    proof: (number: number) => path.join(dir, `proof-${number}`),
    /** As entregas que já foram reabertas, com a de número `number`: a `entrega.md`, o `pr.md` e o `changes.patch` dela. */
    deliveries: (number: number) => path.join(dir, 'deliveries', String(number)),
    /** Os programas de cada revisão. */
    findings: (number: number) => path.join(dir, `review-${number}`),
    /** A prova e os achados juntos, como o revisor os deixou. */
    stage: path.join(dir, 'stage'),
    /** O que cada programa respondeu e imprimiu. */
    evidence: (seq: number, ...parts: string[]) => path.join(dir, 'evidence', String(seq), ...parts),
    /** O que o agente deixou de proibido, anotado antes de ser desfeito: uma queda no meio não apaga a prova. */
    forbidden: path.join(dir, 'forbidden.json'),
    changes: path.join(dir, 'changes.patch'),
    /** O texto que acompanha a entrega numa branch. */
    delivery: path.join(dir, 'entrega.md'),
    /** O corpo do PR, que a pessoa pode mudar antes de publicar. */
    pull: path.join(dir, 'pr.md'),
    /** A mudança que tinha passado na prova, antes de uma regra do repositório a levar de volta ao planejador. */
    proven: path.join(dir, 'provada.patch'),
    /** O trabalho feito para uma versão do ticket que foi trocada. */
    oldChanges: (version: number) => path.join(dir, `changes-${version}.patch`),
    /** O código escrito antes de uma espera que um agente apontou, comparado com a base antiga; `wait` é o número da espera na execução. */
    waitChanges: (version: number, wait: number) => path.join(dir, `changes-${version}-espera-${wait}.patch`),
  };
}

export function runsRoot(): string {
  return path.join(stateRoot(), 'runs');
}

/** O identificador de uma execução tem a mesma forma que o de uma onda: seis letras minúsculas ou números. */
export function isId(name: string): boolean {
  return ID.test(name);
}

export function findRun(id: string): RunDir | undefined {
  if (!isId(id)) return undefined;
  const dir = path.join(runsRoot(), id);
  return fs.existsSync(dir) ? runDir(dir) : undefined;
}

export function listRuns(): RunDir[] {
  const root = runsRoot();
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((name) => isId(name)).map((name) => runDir(path.join(root, name)));
}

/** Monta uma pasta fora da lista, com o nome `.new-`, dentro de `root`. Ela só aparece em `publishDir`. */
export function draftDir(root: string): string {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  return fs.mkdtempSync(path.join(root, '.new-'));
}

/** Dá à pasta montada um nome de seis letras ou números, dentro de `root`, e devolve o caminho dela. Sorteia outro se o nome já existe. */
export function publishDir(draft: string, root: string): string {
  for (;;) {
    const id = Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[randomInt(36)]).join('');
    const dir = path.join(root, id);
    try {
      fs.renameSync(draft, dir);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOTEMPTY' || code === 'EEXIST') continue;
      throw error;
    }
    return dir;
  }
}

/** Garante que a pasta, e o que ela tem de nome, sobrevive a uma queda de energia. */
export function syncDir(dir: string): void {
  const fd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Monta a pasta fora da lista. Ela só aparece para o `status` em `publishRun`, já com a trava presa. */
export function draftRun(): RunDir {
  const run = runDir(draftDir(runsRoot()));
  fs.mkdirSync(run.logs);
  return run;
}

export function publishRun(draft: RunDir): RunDir {
  return runDir(publishDir(draft.dir, runsRoot()));
}

/** Garante que a pasta da execução, com este nome, sobrevive a uma queda de energia. */
export function syncRun(run: RunDir): void {
  for (const dir of [run.dir, path.dirname(run.dir)]) syncDir(dir);
}

export function readProject(run: RunDir): Project {
  return JSON.parse(fs.readFileSync(run.project, 'utf8')) as Project;
}

/** Os projetos de exemplo, pelo nome, ficam fora da sequência geral. */
export function isExample(project: string): boolean {
  return project === 'demo' || project.startsWith('exemplo');
}

export function readRuntime(run: RunDir): RuntimePlan {
  return JSON.parse(fs.readFileSync(run.runtime, 'utf8')) as RuntimePlan;
}

export function readFlow(run: RunDir): Flow {
  const file = path.join(run.flowDir, path.basename(readProject(run).flow));
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Flow;
}

/** Título da versão atual do ticket. Sem a cópia dela, vale o da primeira: serve para reconhecer a execução. */
export function currentTitle(run: RunDir, { ticket }: RunState): string {
  if (ticket === undefined) return ticketTitle(fs.readFileSync(run.ticket, 'utf8'));
  return titleIfThere(run.ticketVersion(ticket.version)) ?? titleIfThere(run.ticket) ?? '(ticket sem cópia)';
}

/** Um título que não dá para ler não pode impedir de ver nem de cancelar a execução. */
function titleIfThere(file: string): string | undefined {
  try {
    const text = readIfThere(file);
    return text === undefined ? undefined : ticketTitle(text);
  } catch {
    return undefined;
  }
}

export function ticketTitle(ticket: string): string {
  const lines = ticket.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const line = lines.find((l) => /^#+\s+\S/.test(l)) ?? lines[0] ?? '';
  return oneLine(line.replace(/^#+\s+/, '')).slice(0, 200);
}

export type RunView = {
  run: RunDir;
  title: string;
  flow?: Flow;
  /** Ausente quando os arquivos da execução não podem ser lidos. */
  state?: RunState;
  problem?: string;
  /** Só com problem: o que impede a leitura é um evento de tipo que este motor não conhece. */
  isUnknownEvent?: true;
};

/** Estado atual da execução, só com leitura. */
export function viewRun(run: RunDir): RunView {
  let title = '';
  try {
    title = titleIfThere(run.ticket) ?? '';
    const flow = readFlow(run);
    const state = currentState(() => isConducted(run.lock), () => readState(run, flow), () => isHeldUnseen(run.lock));
    return { run, title: currentTitle(run, state), flow, state };
  } catch (error) {
    // Uma execução com arquivos estragados não pode esconder as outras do `status`.
    return { run, title, problem: (error as Error).message, ...(error instanceof UnreadableJournal && error.isUnknownEvent ? { isUnknownEvent: true as const } : {}) };
  }
}

/**
 * O que foi lido de cada `events.jsonl`, na memória de quem liga `keepEvents` (só o leitor aberto). Nunca vai para o disco.
 * Sem isso, cada leitura abre o arquivo de novo.
 */
type Kept = { ino: bigint; size: bigint; mtimeNs: bigint; events: RunEvent[] | UnreadableJournal };
let kept: Map<string, Kept> | undefined;

/** Liga a leitura guardada, ou a deixa só com as execuções de `runs`: o que era de quem saiu da lista é esquecido. */
export function keepEvents(runs: readonly RunDir[]): void {
  const files = new Set(runs.map(({ events }) => events));
  kept = new Map([...(kept ?? [])].filter(([file]) => files.has(file)));
}

export function readEvents(run: RunDir): RunEvent[] {
  if (kept === undefined) return parseJournal(fs.readFileSync(run.events)).events;
  // O inode, o tamanho e a data são vistos antes de abrir. Um evento que entra entre ver e ler faz a leitura seguinte reler, e
  // nunca some. A data de criação e o `ctime` não entram.
  const now = fs.statSync(run.events, { bigint: true, throwIfNoEntry: false });
  const last = kept.get(run.events);
  if (now !== undefined && last !== undefined && last.ino === now.ino && last.size === now.size && last.mtimeNs === now.mtimeNs) {
    if (last.events instanceof UnreadableJournal) throw last.events;
    return last.events;
  }
  // Um erro ao abrir não é guardado: o arquivo é tentado de novo na leitura seguinte.
  kept.delete(run.events);
  const content = fs.readFileSync(run.events);
  let events: RunEvent[] | UnreadableJournal;
  try {
    events = parseJournal(content).events;
  } catch (error) {
    if (!(error instanceof UnreadableJournal)) throw error;
    events = error;
  }
  if (now !== undefined) kept.set(run.events, { ino: now.ino, size: now.size, mtimeNs: now.mtimeNs, events });
  if (events instanceof UnreadableJournal) throw events;
  return events;
}

function readState(run: RunDir, flow: Flow): RunState {
  return computeState(flow, readEvents(run));
}

/** Quando a execução gravou algo pela última vez: um evento, o que um agente disse, ou a resposta de um programa da prova. */
export function lastWrite(run: RunDir): number {
  const files = [run.logs, path.join(run.dir, 'evidence')].flatMap((dir) => (
    fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((name) => path.join(dir, name)) : []
  ));
  return Math.max(...[run.events, ...files].map((file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0));
}

/** Quem só espera não escreve nada: sem esta marca, uma queda faria a espera inteira parecer posterior a ela. */
export function markAlive(run: RunDir): void {
  const now = new Date();
  fs.utimesSync(run.events, now, now);
}

/** Só numa execução que o condutor largou no meio: a hora que o evento de quem a retoma ou cancela guarda. */
export function diedAt(run: RunDir, { reason }: RunState): { died_at?: string } {
  return reason === 'interrupted' ? { died_at: new Date(lastWrite(run)).toISOString() } : {};
}

/** Estado atual de uma execução: o laço de `readSettled`, com a execução que espera, parou ou terminou já de volta. */
export function currentState(isConducted: () => boolean, read: () => RunState, isHeld: () => boolean = () => false): RunState {
  return readSettled(isConducted, read, (state) => state.status === 'running' || isAwaiting(state), (state): RunState => ({
    ...state, status: 'failed', reason: 'interrupted', detail: 'o condutor morreu',
  }), isHeld);
}

/**
 * Uma execução `running` sem condutor foi interrompida. Como a leitura dos eventos e a da trava
 * são dois instantes, só vale quando nada mudou entre duas leituras seguidas. No leitor aberto, o inode, o tamanho e a data
 * iguais bastam como segunda leitura.
 * Antes de reler, `isHeld` testa a trava de verdade, para quando `/proc/locks` não mostra o dono (dentro de uma caixa):
 * presa, há condutor que daqui não se vê; solta, os eventos são lidos de novo, porque ele pode ter gravado o fim e saído.
 * `isMoving` diz quando o estado ainda anda; o que não anda volta logo, sem testar a trava. É o laço de `currentState`, que
 * serve também a uma onda: `interrupt` diz como fica o estado que não mudou entre duas leituras.
 */
export function readSettled<S extends { lastSeq: number }>(
  isConducted: () => boolean,
  read: () => S,
  isMoving: (state: S) => boolean,
  interrupt: (state: S) => S,
  isHeld: () => boolean = () => false,
): S {
  let lastSeq = -1;
  for (;;) {
    const conducted = isConducted();
    const state = read();
    if (!isMoving(state) || conducted) return state;
    if (state.lastSeq === lastSeq) return interrupt(state);
    if (isHeld()) return state;
    lastSeq = state.lastSeq;
  }
}
