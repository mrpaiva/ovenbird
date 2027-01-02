import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { deliveryWarnings, dependencyLines, namesOf, overlapWarnings, planReopening, releasedNow } from '../parallel/index.ts';
import { copyFlow, currentCommit, findCase, findProject, loadNextVersion, loadRequest, readPrepared, type Request, suggest } from '../preparation/index.ts';
import { BrokenCopy, currentCopy, endRun, freeze, isHalfAbandoned, keepDelivery, onCopy, tipOf } from '../repository/index.ts';
import { acquireIdle, acquireLock, launchConductor, oneLine, Refused, shellWord } from '../system/index.ts';
import {
  ACCEPT, APPROVED_SHORT, type Compared, computeState, type Conversation, copyProblem, declaredVerdicts, diedAt, draftRun, type EventBody, findRun,
  type Flow, hasProof, isApproval, isApproving, isAwaiting, isSameTicket, isTerminal, Journal, lastWrite, limitText, own, type PersonStep, type Prepared,
  type Project, proveStep, publishRun, readCopy, readEvents, readIfThere, readProject, requireMachine, type RunDir, type RunState, saveVersion,
  ticketChanges, viewRun,
} from '../run/index.ts';
import { casesIfThere, compareDelivery, findItem, fits, itemText, promiseIfThere, type ReviewRequest } from '../evaluation/index.ts';
import { unproven } from '../proof/index.ts';
import { LOCKED } from '../ticket/index.ts';
import { saveRoles } from '../agent/index.ts';
import { checkDelivered, destinations, publish, summaryLines, toDeliveryInfo } from '../delivery/index.ts';

/** O que `prepareRun` confere e lê: o pedido, o preparo e os avisos que o comando mostra antes de criar a execução, com o limite no fim. */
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
  return {
    request, prepared,
    warnings: [...requestWarnings(request, ticketPath), ...(request.runtime === undefined ? [] : [limitText(request.runtime.limits)])],
  };
}

/**
 * Cria a execução, abre o condutor e devolve o identificador. Fecha a trava que pegou, com ou sem erro.
 * `wave` é a onda e a parte de que a execução é; sem ele, a execução não é de onda nenhuma.
 */
export function startRun({ request, prepared }: Ready, { wave }: { wave?: RunState['wave'] } = {}): string {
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
        ...(wave === undefined ? {} : { wave }),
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
/** `wave` é o identificador da onda que move a execução; sem ele, é a pessoa, e uma execução de onda é recusada. */
export async function resumeRun(id: string, { seen, conversation, askedAt = Date.now(), wave }: { seen?: string; conversation?: Conversation; askedAt?: number; wave?: string } = {}): Promise<void> {
  refuseWaveRun(id, wave);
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
 * Responde a uma execução parada numa pergunta. Não imprime nada: quem mostra a frase de sucesso é o comando.
 * `askedAt` é a hora do pedido, como em `resumeRun`; sem ele, vale a hora da chamada. Sempre fecha a trava que pegou.
 * `wave` é o identificador da onda que move a execução: a resposta grava `by: 'wave'`. Sem ele, é a pessoa.
 */
export async function answerRun(id: string, verdict: string, { text = '', seen, conversation, askedAt = Date.now(), wave }: { text?: string; seen?: string; conversation?: Conversation; askedAt?: number; wave?: string } = {}): Promise<void> {
  refuseWaveRun(id, wave);
  requireMachine();
  const { run, flow, state } = readable(id);
  checkSeen(id, state, seen);
  if (isAwaiting(state)) throw new Refused(`a execução ${id} espera outra execução, e não uma resposta`, `para seguir sem esperar: ovenbird resume ${id} --now`);
  if (state.status !== 'waiting') throw new Refused(`a execução ${id} não espera resposta: está ${describe(state)}`);
  if (state.reason !== undefined) {
    throw new Refused(`a execução ${id} parou num limite, e não numa pergunta: está ${describe(state)}`, `para continuar: ovenbird resume ${id}`);
  }
  const step = own(flow.steps, state.current) as PersonStep;
  const options = declaredVerdicts(step);
  if (!options.includes(verdict)) {
    throw new Refused(`"${oneLine(verdict)}" não é uma resposta possível`, `respostas possíveis: ${options.map(oneLine).join(', ')}`);
  }
  if (hasProof(flow)) checkRedo(id, flow, state, step, verdict, text);
  const next = ticketChanges(flow, step).includes(verdict) ? await nextTicket(run, flow, state, text) : undefined;
  const { lock, journal } = await takeOver(run, state, askedAt);
  let held: number | undefined = lock;
  try {
    if (isApproval(step) && isApproving(verdict)) checkApprovable(run, flow, state);
    if (isApproval(step) && verdict === APPROVED_SHORT) checkShort(run, state);
    if (hasProof(flow) && state.copied && !isApproval(step) && next === undefined && step.next[verdict] !== 'cancelled') checkByHand(run, state);
    const accepted = step.accepts === 'unproven' && verdict === ACCEPT ? checkAccept(run, flow, state, step) : {};
    // Com a trava presa e antes do evento: uma versão citada está sempre em disco, e ninguém mais escreve nela.
    if (next !== undefined) saveVersion(run.ticketVersion(next.version.version), next.text);
    journal.append({
      type: 'answered', step: state.current, verdict, text, ...(next === undefined ? {} : { ticket: next.version, ...(next.base === undefined ? {} : { base: next.base }) }), ...accepted,
      ...(wave === undefined ? {} : { by: 'wave' as const }), ...(conversation === undefined ? {} : { conversation }),
    });
    // `relaunch` fecha a trava sempre: depois dele, este processo não fecha o descritor de novo.
    held = undefined;
    relaunch(run, lock);
  } finally {
    if (held !== undefined) fs.closeSync(held);
  }
}

/** Quem escreve a prova não vê o código novo nem o que ele respondeu. Se ela serviu no antigo, só a pessoa sabe o que há de errado. */
function checkRedo(id: string, flow: Flow, { proof, lastWork }: RunState, { next, approves }: PersonStep, verdict: string, text: string): void {
  // Aprovar também leva ao testador, mas para uma prova nova.
  if (approves !== undefined) return;
  const target = own(flow.steps, next[verdict]!);
  if (target?.kind !== 'agent' || target.role !== 'tester' || text.trim() !== '') return;
  const served = proof?.old?.verdict === 'ready' || proof?.old?.verdict === 'ready_changed';
  if (!served || lastWork?.result.step === next[verdict]) return;
  throw new Refused(
    'diga o que está errado na prova: ela serviu no código antigo, e quem a escreve não vê o código novo nem o que ele respondeu',
    `por exemplo: ovenbird answer ${id} ${shellWord(verdict)} 'o caso espera o frete sem desconto'`,
  );
}

/** Enquanto a execução espera, a pessoa pode mexer na cópia. O que é protegido seria desfeito adiante, sem ela saber. */
function checkByHand(run: RunDir, state: RunState): void {
  // Diz o que achou, tenha ou não conseguido desfazer. Uma cópia que não dá para ler não impede a resposta: quem precisa dela para com o motivo.
  const undo = (): { names: string[]; isDone: boolean } => {
    const names: string[] = [];
    try {
      onCopy(() => freeze(currentCopy(run, state, readProject(run)), (found) => names.push(...found)));
      return { names, isDone: true };
    } catch (error) {
      if (!(error instanceof BrokenCopy)) throw error;
      return { names, isDone: false };
    }
  };
  const { names, isDone } = undo();
  // Só se fala do que foi mesmo desfeito: senão, a recusa se repetiria para sempre.
  const again = isDone ? undefined : undo();
  const undone = again === undefined ? names : again.isDone ? [...new Set([...names, ...again.names])] : names.filter((name) => !again.names.includes(name));
  if (undone.length > 0) throw new Refused(`isto não pode mudar nesta execução, e foi desfeito na cópia: ${undone.map(oneLine).join(', ')}`, 'confira, e responda de novo');
}

/** O aceite vale para o que a pergunta mostrou: tudo o que ficou sem prova, neste código. */
function checkAccept(run: RunDir, flow: Flow, state: RunState, { next }: PersonStep): { unproven: string[]; unproven_checks?: string[] } {
  const now = state.proof!.now!;
  let tree: string;
  try {
    tree = onCopy(() => freeze(currentCopy(run, state, readProject(run))));
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    throw new Refused(`não consegui conferir a cópia de trabalho: ${error.message}`);
  }
  if (tree !== now.tree) {
    const again = Object.keys(next).find((verdict) => next[verdict] === proveStep(flow, 'new'));
    throw new Refused(
      'o código mudou depois da prova, então o que você aceitaria não é o que ela mostrou',
      ...(again === undefined ? [] : [`para provar de novo: ovenbird answer ${run.id} ${shellWord(again)}`]),
    );
  }
  const { cases, checks } = unproven(now);
  return { unproven: cases, ...(checks.length === 0 ? {} : { unproven_checks: checks }) };
}

async function nextTicket(run: RunDir, flow: Flow, { ticket, base, prefixes, from, released }: RunState, text: string): Promise<Awaited<ReturnType<typeof loadNextVersion>> & { base?: string }> {
  if (ticket === undefined) throw new Refused(`a execução ${run.id} não tem um ticket a mudar`);
  if (text.trim() !== '') {
    throw new Refused(`esta resposta não aceita texto, porque ele não passaria pela aprovação; escreva no ticket: ${ticket.source}`);
  }
  // A espera acabou numa base em que o ticket não passa: o conserto pode ser um commit de depois dela.
  const today = ticket.errors === undefined || from === undefined ? undefined : tipOf(readProject(run).repository, from);
  const next = await loadNextVersion(run, flow, ticket, today ?? base, prefixes, from, released);
  return today === undefined ? next : { ...next, base: today };
}

/** Só se aprova a versão que está guardada, do jeito que foi conferida, e se ela é a que está no arquivo da pessoa. */
function checkApprovable(run: RunDir, flow: Flow, { ticket, current }: RunState): void {
  if (ticket === undefined) throw new Refused(`a execução ${run.id} não tem um ticket a aprovar`);
  if (ticket.errors !== undefined) {
    // Depois de uma espera, a base de hoje pode não aceitar o ticket: aprovar só vale com um ticket que passa.
    const [change] = ticketChanges(flow, own(flow.steps, current)!);
    throw new Refused(
      'o ticket não passa mais na conferência com a base de hoje',
      ...ticket.errors.map(oneLine),
      ...(change === undefined ? [] : [`para mudar o ticket: ovenbird answer ${run.id} ${shellWord(change)}`]),
    );
  }
  const copy = readCopy(run, ticket);
  const problem = copyProblem(run, ticket, copy);
  if (problem !== undefined) throw new Refused(`${problem}; restaure a cópia ou cancele a execução`);
  let original: string | undefined;
  try {
    original = readIfThere(ticket.source);
  } catch (error) {
    throw new Refused(`não consegui comparar com o original do ticket: ${(error as Error).message}`);
  }
  if (original === undefined || isSameTicket(original, ticket, copy)) return;
  const [change] = ticketChanges(flow, own(flow.steps, current)!);
  throw new Refused(
    `o ticket mudou depois da versão ${ticket.version}, que está em aprovação: ${ticket.source}`,
    change === undefined
      ? 'restaure o arquivo para aprovar essa versão, ou cancele a execução'
      : `para carregar o texto novo: ovenbird answer ${run.id} ${shellWord(change)}`,
  );
}

/** O curto só vale se nada no ticket, nem nos arquivos que ele prevê, mostra um risco. */
function checkShort(run: RunDir, { ticket, base }: RunState): void {
  const copy = readCopy(run, ticket!);
  if (copy.state !== 'ok') return;
  const { locked, reasons } = suggest(readProject(run).repository, base!, copy.text);
  if (locked) throw new Refused(LOCKED, ...reasons, `para seguir pelo completo: ovenbird answer ${run.id} approved`);
}

/**
 * Um pedido de cancelamento, ou de seguir sem esperar, que ninguém atendeu não vale para o novo condutor. `now` deixa o pedido de seguir para ele.
 * Sempre fecha a trava, também quando lança: quem chama não a fecha de novo. O condutor que se abre já herdou o descritor e continua com ela.
 */
function relaunch(run: RunDir, lock: number, now = false): void {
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
  refuseWaveRun(id);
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

/**
 * Encerra a execução. Devolve `kept` com a branch da entrega de antes, quando só a nova prova foi abandonada.
 * Com `seen`, só encerra a execução parada no evento que a pessoa viu: recusa um condutor vivo e nunca deixa o pedido de
 * cancelamento. `askedAt` é a hora do pedido, como em `resumeRun`. A trava é sempre fechada.
 * `wave` é o identificador da onda que move a execução; sem ele, é a pessoa.
 */
export async function cancelRun(id: string, { seen, askedAt = Date.now(), wave }: { seen?: string; askedAt?: number; wave?: string } = {}): Promise<{ kept?: string }> {
  refuseWaveRun(id, wave);
  const { run, flow, state } = readable(id);
  checkSeen(id, state, seen);
  if (isTerminal(state.status)) throw new Refused(`a execução ${id} já terminou: ${state.status}`);

  const died = diedAt(run, state);
  let lock: number | undefined;
  if (seen === undefined) {
    checkWritable(run);
    // Ter a trava prova que não há condutor nem passo vivo. Enquanto ela tem dono, é ele quem encerra.
    lock = await acquireIdle(run.lock, CANCEL_SECONDS, () => fs.writeFileSync(run.cancel, ''));
    if (lock === undefined) {
      throw new Refused(`o condutor não atendeu em ${CANCEL_SECONDS} segundos; o pedido continua valendo para ele`);
    }
  } else {
    // Com `seen`, quem toma a trava recusa o condutor vivo e o que mudou; o pedido de cancelamento nunca é deixado.
    ({ lock } = await takeOver(run, state, askedAt));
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
  refuseWaveRun(id);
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

/** O que `reviewRun` gravou e devolve para o comando mostrar. Um campo que não cabe nesta avaliação fica de fora. */
export type Reviewed = {
  seq: number;
  compared?: Compared;
  found?: { file: string; warnings: string[] };
  withdrawn?: string;
};

/**
 * Avalia uma entrega. Não imprime nada: quem mostra as frases é o comando. Devolve `undefined` quando nada mudaria,
 * e sem gravar. `askedAt` é a hora do pedido, como em `answerRun`. Sempre fecha a trava que pegou, com ou sem erro.
 */
export async function reviewRun(id: string, request: ReviewRequest, { seen, conversation, askedAt = Date.now() }: { seen?: string; conversation?: Conversation; askedAt?: number } = {}): Promise<Reviewed | undefined> {
  checkReviewText(request);
  const { run, state } = readable(id);
  checkSeen(id, state, seen);
  if (state.status !== 'delivered') throw new Refused(`só dá para avaliar uma entrega; a execução ${id} está ${describe(state)}`);
  // Só um aceite novo é comparado: com um registro contra a entrega, o aceite nem entra.
  // A comparação grava objetos do git na pasta da execução, antes da trava: por isso a conferência vem antes dela.
  const compares = request.verb === 'aceitaria' && state.review.items.length === 0;
  if (compares) checkWritable(run);
  const compared = compares ? compareDelivery(run, readProject(run), state) : undefined;
  if (!fits(id, state.review, request, compared)) return undefined;
  const { body, result } = toRecord(run, state, request, compared);
  const { lock, journal } = await takeOver(run, state, askedAt);
  try {
    // Um só lugar para as seis formas: as palavras entram no evento e em nenhum outro arquivo.
    const { seq } = journal.append({ ...body, ...(conversation === undefined ? {} : { conversation }) });
    return { seq, ...result };
  } finally {
    // Ler as outras execuções demora, e quem vier depois não precisa esperar por isso.
    fs.closeSync(lock);
  }
}

/** O comando já recusa isso em `parseReview`, e quem chama `reviewRun` direto não passa por ele. Não apara o texto. */
function checkReviewText(request: ReviewRequest): void {
  switch (request.verb) {
    case 'recusaria':
    case 'sem-caso':
    case 'engano':
      if (request.text.trim() === '') throw new Refused('falta o motivo');
      return;
    case 'defeito':
      if (request.text.trim() === '') throw new Refused('falta dizer o que aconteceu');
      return;
    case 'aceitaria':
    case 'caso':
      return;
  }
}

/** O evento a gravar, e os dados que `reviewRun` devolve, sem o número que ele ganha. */
function toRecord(run: RunDir, { review, base }: RunState, request: ReviewRequest, compared?: Compared): { body: EventBody; result: Omit<Reviewed, 'seq'> } {
  switch (request.verb) {
    case 'aceitaria':
      // Repetir sem texto mantém o texto do aceite anterior.
      return {
        body: { type: 'reviewed', result: 'accepted', text: request.text || (review.accepted?.text ?? ''), ...(compared === undefined ? {} : { compared }) },
        result: compared === undefined ? {} : { compared },
      };
    case 'recusaria':
    case 'defeito': {
      const commit = currentCommit(readProject(run));
      const result = request.verb === 'recusaria' ? 'refused' : 'defect';
      return {
        body: { type: 'reviewed', result, text: request.text, ...(commit === undefined ? {} : { commit }) },
        result: {},
      };
    }
    case 'caso': {
      const item = findItem(run.id, review.items, request.item);
      const delivered = { ...(base === undefined ? {} : { start: base }), ...(fs.existsSync(run.changes) ? { patch: run.changes } : {}) };
      const { file, commit, warnings } = findCase(request.file, readProject(run), item, delivered);
      return { body: { type: 'case_recorded', item: item.seq, file, commit }, result: { found: { file, warnings } } };
    }
    case 'sem-caso':
      return { body: { type: 'case_recorded', item: request.item, none: request.text }, result: {} };
    case 'engano': {
      const { accepted, items } = review;
      const gone = accepted?.seq === request.item ? `#${accepted.seq} (aceite): ${oneLine(accepted.text)}`.replace(/: $/, '') : itemText(findItem(run.id, items, request.item));
      return { body: { type: 'review_withdrawn', review: request.item, text: request.text }, result: { withdrawn: gone } };
    }
  }
}

/** O que `publishDelivery` mostraria, e para onde: as linhas do comando, sem enviar nem gravar nada. */
export function previewPublish(id: string, { into }: { into?: string } = {}): string[] {
  refuseWaveRun(id);
  const { run, flow, state } = readable(id);
  const delivery = checkDelivered(run, state);
  const project = readProject(run);
  const where = destinations({ run, project, state, delivery }, into);
  const lines: string[] = [];
  describeShipment(run, flow, project, state, (line) => lines.push(line));
  return [...lines, ...state.published.map(({ url }) => `PR: ${url}`), ...where];
}

/**
 * Envia a branch, abre o PR e grava o evento. Não imprime nada: cada linha vai a `say` na hora em que acontece, e as que vêm
 * antes do envio chegam mesmo se ele falha. `askedAt` é a hora do pedido, como em `reviewRun`. A trava é sempre fechada.
 * Durante o envio, o `git` e os ganchos da pessoa escrevem no erro do programa, como no comando.
 */
export async function publishDelivery(id: string, slug: string, { into, say = () => {}, askedAt = Date.now() }: { into?: string; say?: (line: string) => void; askedAt?: number } = {}): Promise<{ url: string; opened: boolean }> {
  refuseWaveRun(id);
  const { run, flow, state } = readable(id);
  const delivery = checkDelivered(run, state);
  const project = readProject(run);
  const shipment = { run, project, state, delivery };
  const { lock, journal } = await takeOver(run, state, askedAt);
  try {
    describeShipment(run, flow, project, state, say);
    const { event, opened } = publish(shipment, slug, into, say);
    if (!state.published.some(({ url }) => url === event.url)) journal.append(event);
    return { url: event.url, opened };
  } finally {
    fs.closeSync(lock);
  }
}

/** As linhas que descrevem o envio, na ordem em que o comando as mostra. */
function describeShipment(run: RunDir, flow: Flow, project: Project, state: RunState, say: (line: string) => void): void {
  say(`branch: ${state.delivery!.branch}`);
  const promise = promiseIfThere(run, state);
  if (promise !== undefined) say(`título: ${oneLine(promise.title)}`);
  for (const line of summaryLines(toDeliveryInfo(run, flow, project, state, casesIfThere(run, state))!)) say(line);
  for (const line of deliveryWarnings(run.id, project.repository, state)) say(line);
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
function checkWritable(run: RunDir): void {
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
async function takeOver(run: RunDir, seen: RunState, askedAt: number): Promise<{ lock: number; journal: Journal }> {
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
 * É a primeira recusa de quem move uma execução, antes da máquina, de `--seen` e do estado. Uma execução que não existe ou não
 * pode ser lida passa por aqui sem erro, para a ordem dos erros continuar a de hoje.
 * Com o identificador da onda certa, ela deixa passar; com identificador numa execução que não é de onda, recusa. Compara
 * com `undefined`, e não por verdadeiro ou falso: o texto vazio é um identificador.
 */
function refuseWaveRun(id: string, wave?: string): void {
  const run = findRun(id);
  const state = run === undefined ? undefined : viewRun(run).state;
  if (state === undefined) return;
  if (state.wave === undefined) {
    if (wave !== undefined) throw new Refused(`a execução ${id} não é de uma onda`);
    return;
  }
  if (wave === undefined || wave !== state.wave.id) throw new Refused(`esta execução é da onda ${oneLine(state.wave.name)}; use ovenbird wave`);
}

/**
 * A conferência de `--seen`: vem logo depois da leitura da execução, antes de qualquer outra recusa sobre o estado dela.
 * `takeOver` recusa o que mudar entre a leitura e a trava.
 */
function checkSeen(id: string, { lastSeq }: RunState, seen: string | undefined): void {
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

function describe(state: RunState): string {
  return state.reason === undefined ? state.status : `${state.status} (${state.reason})`;
}

export function existing(id: string): RunDir {
  const found = findRun(id);
  if (found === undefined) throw new Refused(`a execução ${id} não existe`);
  return found;
}
