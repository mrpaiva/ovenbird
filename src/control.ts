import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { dependencyLines } from './after.ts';
import { namesOf, releasedNow } from './dependency.ts';
import { readPrepared } from './drafting.ts';
import { endRun, isHalfAbandoned, keepDelivery } from './ending.ts';
import { oneLine, Refused } from './errors.ts';
import { findProject } from './configured.ts';
import { type Flow, isTerminal } from './flow.ts';
import { copyFlow, loadRequest, type Request } from './intake.ts';
import { type Conversation, Journal, type Prepared } from './journal.ts';
import { launchConductor } from './launch.ts';
import { acquireIdle, acquireLock } from './lock.ts';
import { overlapWarnings } from './overlap.ts';
import { planReopening } from './reprove.ts';
import { saveRoles } from './roles.ts';
import { requireMachine } from './slots.ts';
import { computeState, isAwaiting, type RunState } from './state.ts';
import { diedAt, draftRun, findRun, lastWrite, publishRun, readEvents, readProject, type RunDir, viewRun } from './store.ts';
import { saveVersion } from './versions.ts';

/** O que `prepareRun` confere e lê: o pedido, o preparo e os avisos que o comando mostra antes de criar a execução. */
export type Ready = { request: Request; prepared?: Prepared; warnings: string[] };

/** Os avisos do pedido, na ordem em que o comando os mostra. */
export function requestWarnings(request: Request, ticketPath: string): string[] {
  return [
    ...(request.warnings ?? []),
    ...dependencyLines(request.after ?? []),
    ...(request.pendingNames ?? []),
    ...overlapWarnings(request, ticketPath),
  ];
}

/** Confere a máquina, lê o pedido e o preparo. Não cria nada: quem chama mostra os avisos e depois chama `startRun`. */
export async function prepareRun(projectPath: string, ticketPath: string): Promise<Ready> {
  requireMachine();
  const request = await loadRequest(findProject(projectPath), ticketPath);
  const prepared = readPrepared(ticketPath);
  return { request, prepared, warnings: requestWarnings(request, ticketPath) };
}

/** Cria a execução, abre o condutor e devolve o identificador. Fecha a trava que pegou, com ou sem erro. */
export function startRun({ request, prepared }: Ready): string {
  const draft = draftRun();
  let started: RunDir;
  let lock: number | undefined;
  try {
    try {
      lock = acquireLock(draft.lock);
      // O arquivo é só deste processo: sem a trava, foi o `flock` que um sinal matou. Começar assim deixaria a execução sem dono.
      if (lock === undefined) throw new Error('não consegui usar o flock: ele foi morto por um sinal; tente de novo');
      if (request.version !== undefined) saveVersion(draft.ticketVersion(1), request.ticket);
      // Antes das cópias: gravar em disco depois delas esperaria também por todos os arquivos copiados.
      new Journal(draft.events).append({
        type: 'run_created',
        project: request.project.name,
        flow: request.flow.flow,
        ...(request.base === undefined ? {} : { base: request.base }),
        ...(request.from === undefined ? {} : { from: request.from }),
        ...(request.prefixes === undefined ? {} : { branches: request.prefixes }),
        ...(request.version === undefined ? {} : { ticket: request.version }),
        ...(prepared === undefined ? {} : { prepared }),
      });
      copyFlow(request, draft.flowDir);
      fs.writeFileSync(draft.project, JSON.stringify(request.project, null, 2) + '\n');
      if (request.runtime !== undefined) fs.writeFileSync(draft.runtime, JSON.stringify(request.runtime, null, 2) + '\n');
      if (request.roleFiles !== undefined) saveRoles(request.roleFiles, draft.roles);
      if (request.version === undefined) fs.writeFileSync(draft.ticket, request.ticket);
      started = publishRun(draft);
    } catch (error) {
      fs.rmSync(draft.dir, { recursive: true, force: true });
      throw error;
    }
    launchConductor(started.dir, lock);
    return started.id;
  } finally {
    if (lock !== undefined) fs.closeSync(lock);
  }
}

/** O `resume` sem `--now`: retoma uma execução failed ou parada num limite. `askedAt` é a hora do pedido, e não a de quando o programa abriu. */
export async function resumeRun(id: string, { seen, conversation, askedAt = Date.now() }: { seen?: string; conversation?: Conversation; askedAt?: number } = {}): Promise<void> {
  requireMachine();
  const { run, state } = readable(id);
  checkSeen(id, state, seen);
  if (isAwaiting(state)) throw new Refused(`a execução ${id} continua sozinha; para seguir sem esperar: ovenbird resume ${id} --now`);
  const paused = state.status === 'waiting' && state.reason !== undefined;
  if (state.status !== 'failed' && !paused) throw new Refused(`só dá para retomar uma execução failed ou parada num limite; ${id} está ${state.status}`);
  if (isHalfAbandoned(run, state)) throw new Refused(`a nova prova da execução ${id} estava sendo abandonada; para terminar: ovenbird cancel ${id}`);
  const died = diedAt(run, state);
  const { lock, journal } = await takeOver(run, state, askedAt);
  let held: number | undefined = lock;
  try {
    journal.append({ type: 'resumed', step: state.current, reason: state.reason ?? '', ...died, ...(conversation === undefined ? {} : { conversation }) });
    // `relaunch` fecha a trava sempre: depois dele, este processo não fecha o descritor de novo.
    held = undefined;
    relaunch(run, lock);
  } finally {
    if (held !== undefined) fs.closeSync(held);
  }
}

/**
 * Um pedido de cancelamento, ou de seguir sem esperar, que ninguém atendeu não vale para o novo condutor. `now` deixa o pedido de seguir para ele.
 * Sempre fecha a trava: o condutor que ele abre já herdou o descritor e continua com a trava. Se algo lança antes,
 * quem chama fecha a sua cópia; depois, só esta função fecha.
 */
export function relaunch(run: RunDir, lock: number, now = false): void {
  try {
    fs.rmSync(run.cancel, { force: true });
    fs.rmSync(run.now, { force: true });
    if (now) fs.writeFileSync(run.now, '');
    launchConductor(run.dir, lock);
  } finally {
    fs.closeSync(lock);
  }
}

const CANCEL_SECONDS = 5;
const RESUME_NOW_SECONDS = 5;

/**
 * Pede para seguir sem esperar pelas dependências. Se o condutor que espera está vivo, ele vê o pedido e grava o fim da
 * espera; se caiu, este comando abre outro com o pedido na mão. Decide só pelos eventos, e não pelo que o `status` mostra.
 * Devolve o texto das dependências que a execução deixou de esperar.
 */
export async function resumeNow(id: string, { seen: expected }: { seen?: string } = {}): Promise<string> {
  requireMachine();
  const { run, flow } = readable(id);
  const first = computeState(flow, readEvents(run));
  checkSeen(id, first, expected);
  if (first.awaits === undefined || isTerminal(first.status)) throw new Refused(`a execução ${id} não espera outra execução`);
  checkWritable(run);
  const since = first.lastSeq;
  const deadline = performance.now() + RESUME_NOW_SECONDS * 1000;
  let asked = false;
  for (;;) {
    const lock = await acquireIdle(run.lock, 0);
    let held = lock;
    try {
      const journal = new Journal(run.events);
      const seen = computeState(flow, journal.events);
      if (seen.lastSeq !== since) {
        // O condutor que esperava já gravou o fim da espera, e segue sozinho.
        if (seen.awaits === undefined) {
          const over = journal.events.findLast((event) => event.type === 'wait_over');
          return namesOf(over?.on ?? first.awaits.on);
        }
        throw changed(run);
      }
      if (lock !== undefined) {
        const names = namesOf(releasedNow(run, readProject(run), seen));
        // Ninguém mais tem a trava: o condutor caiu. O pedido vai com o condutor que se abre agora.
        // Uma execução que falhou por outro motivo, como a cópia quebrada, guarda esse motivo; só a queda grava `interrupted`.
        if (seen.status === 'failed') journal.append({ type: 'resumed', step: seen.current, reason: seen.reason ?? '' });
        else journal.append({ type: 'resumed', step: seen.current, reason: 'interrupted', died_at: new Date(lastWrite(run)).toISOString() });
        held = undefined;
        relaunch(run, lock, true);
        return names;
      }
    } finally {
      if (held !== undefined) fs.closeSync(held);
    }
    if (performance.now() >= deadline) throw new Refused(`o condutor não atendeu em ${RESUME_NOW_SECONDS} segundos; o pedido continua valendo para ele`);
    if (!asked) {
      fs.writeFileSync(run.now, '');
      asked = true;
    }
    await sleep(100);
  }
}

/** Encerra a execução. Devolve `kept` com a branch da entrega de antes, quando só a nova prova foi abandonada. */
export async function cancelRun(id: string): Promise<{ kept?: string }> {
  const { run, flow, state } = readable(id);
  if (isTerminal(state.status)) throw new Refused(`a execução ${id} já terminou: ${state.status}`);

  const died = diedAt(run, state);
  checkWritable(run);
  // Ter a trava prova que não há condutor nem passo vivo. Enquanto ela tem dono, é ele quem encerra.
  const lock = await acquireIdle(run.lock, CANCEL_SECONDS, () => fs.writeFileSync(run.cancel, ''));
  if (lock === undefined) {
    throw new Refused(`o condutor não atendeu em ${CANCEL_SECONDS} segundos; o pedido continua valendo para ele`);
  }
  try {
    const journal = new Journal(run.events);
    const now = computeState(flow, journal.events);
    // Uma nova prova que o condutor já abandonou: a entrega de antes voltou, e não há o que cancelar.
    if (now.abandoned === true) return { kept: now.delivery!.branch };
    const { status } = now;
    if (status === 'delivered') throw new Refused(`a execução ${id} terminou antes do cancelamento: delivered`);
    if (status !== 'cancelled') endRun(run, flow, journal, 'cancelled', undefined, died);
    const end = computeState(flow, journal.events);
    if (end.abandoned === true) return { kept: end.delivery!.branch };
    if (end.status !== 'cancelled') throw new Refused(`a execução ${id} não foi encerrada: ${oneLine(end.detail ?? describe(end))}`);
    return {};
  } finally {
    fs.closeSync(lock);
  }
}

/**
 * Refaz a prova de uma entrega na base de hoje. A entrega de antes fica no repositório, e volta se a nova prova for
 * cancelada. Só confere com a trava na mão: a conta escreve nos objetos da execução, que outro condutor pode estar usando.
 * Devolve o nome da base e o commit dela, que o comando mostra.
 */
export async function reproveRun(id: string, { askedAt = Date.now() }: { askedAt?: number } = {}): Promise<{ name: string; base: string }> {
  requireMachine();
  const { run, flow, state } = readable(id);
  if (state.status !== 'delivered') throw new Refused(`só dá para refazer a prova de uma entrega; a execução ${id} está ${describe(state)}`);
  const { lock, journal } = await takeOver(run, state, askedAt);
  let held: number | undefined = lock;
  try {
    const { step, base, tree, name } = planReopening(run, flow, readProject(run), state);
    keepDelivery(run, state.earlier.length + 1);
    journal.append({ type: 'reopened', step, base, tree });
    // `relaunch` fecha a trava sempre: depois dele, este processo não fecha o descritor de novo.
    held = undefined;
    relaunch(run, lock);
    return { name, base };
  } finally {
    if (held !== undefined) fs.closeSync(held);
  }
}

const UNWRITABLE: Record<string, string> = {
  EACCES: 'sem permissão de escrita',
  EPERM: 'sem permissão de escrita',
  EROFS: 'o disco é só de leitura',
};

/**
 * Confere que a pasta, a trava e o registro aceitam escrita. Só confere: não cria nem muda arquivo. Vem antes de
 * qualquer gravação e antes de `acquireIdle`, que encerra processos largados.
 */
export function checkWritable(run: RunDir): void {
  for (const file of [run.dir, run.lock, run.events]) {
    try {
      fs.accessSync(file, fs.constants.W_OK);
    } catch (error) {
      const { code = '' } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') continue;
      throw new Refused(`não consigo gravar na pasta da execução ${run.id}: ${UNWRITABLE[code] ?? code}; rode num terminal comum`);
    }
  }
}

/**
 * Pega a trava de uma execução parada. A decisão foi tomada sobre `seen`; se algo aconteceu desde então,
 * recusa, para uma resposta atrasada não cair na pergunta seguinte. `askedAt` é a hora do pedido.
 * Se lança depois de pegar a trava, fecha a trava antes.
 */
export async function takeOver(run: RunDir, seen: RunState, askedAt: number): Promise<{ lock: number; journal: Journal }> {
  // Chamado antes de a execução parar neste ponto, o comando era para uma parada anterior, que outro já resolveu.
  // Um evento no futuro só quer dizer que o relógio da máquina foi atrasado.
  const stoppedAt = Date.parse(seen.writtenAt);
  if (askedAt < stoppedAt && stoppedAt <= Date.now()) throw changed(run);
  checkWritable(run);
  // Um condutor que acabou de parar pode levar um instante para soltar a trava.
  const lock = await acquireIdle(run.lock, 1);
  if (lock === undefined) throw new Refused(`a execução ${run.id} já tem um condutor ou passo vivo`);
  try {
    const journal = new Journal(run.events);
    if (journal.events.length !== seen.lastSeq) throw changed(run);
    return { lock, journal };
  } catch (error) {
    fs.closeSync(lock);
    throw error;
  }
}

/**
 * A conferência de `--seen`: vem logo depois da leitura da execução, antes de qualquer outra recusa sobre o estado dela.
 * `takeOver` recusa o que mudar entre a leitura e a trava.
 */
export function checkSeen(id: string, { lastSeq }: RunState, seen: string | undefined): void {
  if (seen === undefined || seen === String(lastSeq)) return;
  throw new Refused(`a execução ${id} mudou desde que você a viu: era #${seen} e agora está em #${lastSeq}; nada foi gravado`, `veja de novo: ovenbird status ${id}`);
}

function changed(run: RunDir): Refused {
  return new Refused(`a execução ${run.id} mudou agora há pouco; veja o status`);
}

export function readable(id: string): { run: RunDir; flow: Flow; state: RunState } {
  const { run, flow, state, problem } = viewRun(existing(id));
  if (flow === undefined || state === undefined) throw new Refused(`não consigo ler a execução ${id}: ${problem}`);
  return { run, flow, state };
}

export function describe(state: RunState): string {
  return state.reason === undefined ? state.status : `${state.status} (${state.reason})`;
}

export function existing(id: string): RunDir {
  const found = findRun(id);
  if (found === undefined) throw new Refused(`a execução ${id} não existe`);
  return found;
}
