#!/usr/bin/env node
import fs from 'node:fs';
import { tipOf } from './branch.ts';
import { currentCommit, findCase } from './cases.ts';
import { findProject, setup } from './configured.ts';
import { draftTicket, readPrepared } from './drafting.ts';
import { currentCopy, endRun, isHalfAbandoned, keepDelivery } from './ending.ts';
import { BadUsage, oneLine, Refused, shellWord } from './errors.ts';
import { planReopening } from './reprove.ts';
import { ACCEPT, APPROVED_SHORT, declaredVerdicts, type Flow, hasProof, isApproval, isApproving, isTerminal, own, type PersonStep, type Project, proveStep, ticketChanges } from './flow.ts';
import { shortId } from './text.ts';
import { summaryLines, toDeliveryInfo } from './delivery-report.ts';
import { checkDelivered, destinations, publish } from './publishing.ts';
import { dependencyLines } from './after.ts';
import { namesOf, releasedNow } from './dependency.ts';
import { setTimeout as sleep } from 'node:timers/promises';
import { copyFlow, loadFlow, loadNextVersion, loadRequest, suggest } from './intake.ts';
import { compareDelivery } from './adjusted.ts';
import { deliveryWarnings, overlapWarnings } from './overlap.ts';
import { type Compared, type Conversation, type EventBody, Journal } from './journal.ts';
import { launchConductor } from './launch.ts';
import { acquireIdle, acquireLock } from './lock.ts';
import { unproven } from './proof.ts';
import { casesIfThere } from './figures.ts';
import { comparedText, printOverall, printPending, printRun, promiseIfThere, printRuns, printStats, printStreak, printUnreadable, unreadableText } from './report.ts';
import { findItem, fits, isAdjusted, itemText, missingCase, parseReview, type ReviewRequest } from './review.ts';
import { saveRoles } from './roles.ts';
import { requireMachine } from './slots.ts';
import { computeState, isAwaiting, type RunState } from './state.ts';
import { calledAt, isBoxed } from './process.ts';
import { type Facts, type Overall, projectStats, type Stats, sharedStreak, type Unreadable } from './stats.ts';
import { LOCKED } from './short-path.ts';
import { diedAt, draftRun, findRun, lastWrite, listRuns, publishRun, readEvents, readProject, type RunDir, viewRun } from './store.ts';
import { BrokenCopy, freeze, onCopy } from './worktree.ts';
import { copyProblem, isSameTicket, readCopy, readIfThere, saveVersion } from './versions.ts';

const USAGE = `uso:
  ovenbird setup <repositório>
  ovenbird ticket <projeto> <issue> [texto]
  ovenbird check <fluxo.json>
  ovenbird check <projeto> <ticket.md>
  ovenbird run <projeto> <ticket.md>
  ovenbird status [execução] [--json]
  ovenbird pending [--json]
  ovenbird answer <execução> <resposta> [texto] [--seen <n>] [--said <palavras>]
  ovenbird resume <execução> [--now] [--seen <n>] [--said <palavras>]
  ovenbird cancel <execução>
  ovenbird reprove <execução>
  ovenbird review <execução> aceitaria [texto] [--seen <n>] [--said <palavras>]
  ovenbird review <execução> recusaria <motivo> [--seen <n>] [--said <palavras>]
  ovenbird review <execução> defeito <o que aconteceu> [--seen <n>] [--said <palavras>]
  ovenbird review <execução> caso <item> <arquivo> [--seen <n>] [--said <palavras>]
  ovenbird review <execução> sem-caso <item> <motivo> [--seen <n>] [--said <palavras>]
  ovenbird review <execução> engano <número> <motivo> [--seen <n>] [--said <palavras>]
  ovenbird publish <execução> [<dono/repositório>] [--into <branch>]
  ovenbird stats [projeto] [--json]

<projeto> é o nome que o setup deu, ou o caminho de um projeto.json
<issue> é o número dela, dono/repositório#25 ou um arquivo`;

const SEEN_COMMANDS = ['answer', 'review', 'resume'];
/** As palavras da pessoa, em caracteres (não em unidades UTF-16): o que passa disso não entra no registro. */
const SAID_LIMIT = 2000;
// A lista sai do próprio USAGE: um comando novo já recusa `--seen` e `--said` no lugar errado, em vez de ignorá-los em silêncio.
const COMMANDS = new Set([...[...USAGE.matchAll(/^ {2}ovenbird ([a-z]+)/gm)].map(([, name]) => name!), 'help', '--help', '-h']);

async function main(args: string[]): Promise<void> {
  const [command, ...given] = args;
  const { seen, said, rest } = takeOptions(command, given);
  switch (command) {
    case 'setup': {
      const { lines, warnings } = setup(exactly(rest, 1)[0]!);
      for (const line of lines) console.log(line);
      warn({ warnings });
      return;
    }
    case 'ticket': {
      if (rest.length > 3) throw new BadUsage('texto com espaços precisa vir entre aspas');
      if (rest.length < 2) throw new BadUsage('faltam o projeto e a issue');
      return draftTicket(rest[0]!, rest[1]!, rest[2], console.log);
    }
    case 'check':
      if (rest.length !== 2) return check(exactly(rest, 1)[0]!);
      return checkRequest(rest[0]!, rest[1]!);
    case 'run': {
      const [project, ticket] = exactly(rest, 2);
      return run(project!, ticket!);
    }
    case 'status':
      return status(rest);
    case 'pending':
      return pending(rest);
    case 'answer': {
      if (rest.length > 3) throw new BadUsage('texto com espaços precisa vir entre aspas');
      if (rest.length < 2) throw new BadUsage('faltam a execução e a resposta');
      return answer(rest[0]!, rest[1]!, rest[2] ?? '', seen, toConversation(said));
    }
    case 'resume': {
      // `--now` vale em qualquer posição: quem quer seguir sem esperar pelas dependências diz isso junto do nome.
      const now = rest.includes('--now');
      return resume(exactly(rest.filter((arg) => arg !== '--now'), 1)[0]!, now, seen, toConversation(said));
    }
    case 'cancel':
      return cancel(exactly(rest, 1)[0]!);
    case 'reprove':
      return reprove(exactly(rest, 1)[0]!);
    case 'review':
      return review(rest[0]!, parseReview(rest.slice(1)), seen, toConversation(said));
    case 'publish':
      return publishDelivery(rest);
    case 'stats':
      return stats(rest);
    case 'help':
    case '--help':
    case '-h':
      console.log(USAGE);
      return;
    default:
      throw new BadUsage(command === undefined ? 'falta o comando' : `comando desconhecido: ${command}`);
  }
}

function exactly(args: string[], count: number): string[] {
  if (args.length !== count) throw new BadUsage(`esperava ${count} argumento(s) e recebi ${args.length}`);
  return args;
}

/**
 * Tira `--seen <n>` (ou `--seen=<n>`, que é recusado) dos argumentos, antes de contar os que sobram. O número fica como
 * texto: um número enorme não é arredondado, e a mensagem mostra o que a pessoa escreveu.
 */
function takeSeen(command: string | undefined, args: string[]): { seen: string | undefined; rest: string[] } {
  const marks = args.flatMap((arg, index) => (arg === '--seen' || arg.startsWith('--seen=') ? [index] : []));
  if (marks.length === 0 || command === undefined || !COMMANDS.has(command)) return { seen: undefined, rest: args };
  const at = marks[0]!;
  // Em `resume`, só `--now` pode vir antes da execução: sem nada antes, o `--seen` está no lugar errado.
  const before = args.slice(0, at).filter((arg) => command !== 'resume' || arg !== '--now');
  if (!SEEN_COMMANDS.includes(command) || before.length === 0) throw new BadUsage('--seen só vale em answer, review e resume, depois da execução');
  if (marks.length > 1) throw new BadUsage('--seen veio mais de uma vez');
  if (args[at] !== '--seen' || !/^[1-9]\d*$/.test(args[at + 1] ?? '')) throw new BadUsage('--seen precisa do número de um evento, como 8');
  return { seen: args[at + 1], rest: args.toSpliced(at, 2) };
}

/**
 * Tira `--said <palavras>` e `--seen <n>`. `--said` sai primeiro: em `--said --seen 2 foo`, tirar `--seen 2` antes faria de
 * `foo` as palavras. Cada `--said` leva o argumento seguinte, inteiro; se não há um que sirva, a marca fica sem palavras e
 * o argumento seguinte é tratado como qualquer outro. `--seen` é conferido por `takeSeen`, que vem antes das recusas de `--said`.
 */
function takeOptions(command: string | undefined, args: string[]): { seen: string | undefined; said: string | undefined; rest: string[] } {
  if (command === undefined || !COMMANDS.has(command)) return { ...takeSeen(command, args), said: undefined };
  const others: string[] = [];
  const marks: (string | undefined)[] = [];
  let before: string[] | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg !== '--said' && !arg.startsWith('--said=')) {
      others.push(arg);
      continue;
    }
    before ??= [...others];
    const next = args[index + 1];
    if (arg === '--said' && next !== undefined && !opensOption(next)) {
      marks.push(next);
      index++;
    } else {
      marks.push(undefined);
    }
  }
  const { seen, rest } = takeSeen(command, others);
  if (before === undefined) return { seen, said: undefined, rest };
  // Em `resume`, só `--now` pode vir antes da execução, como em `takeSeen`.
  if (!SEEN_COMMANDS.includes(command) || before.filter((arg) => command !== 'resume' || arg !== '--now').length === 0) {
    throw new BadUsage('--said só vale em answer, review e resume, depois da execução');
  }
  if (marks.length > 1) throw new BadUsage('--said veio mais de uma vez');
  const [words] = marks;
  if (words === undefined || words.trim() === '') throw new BadUsage('--said precisa das palavras da pessoa, entre aspas');
  if (seen === undefined) throw new BadUsage('--said só vale junto com --seen');
  // Quem grava o fim da espera é o condutor, e não este comando: por isso as palavras não entram aqui.
  if (command === 'resume' && rest.includes('--now')) throw new BadUsage('--said não vale com --now');
  return { seen, said: words.trim(), rest };
}

/** Um argumento que já é outra opção: `--said` não leva essa como palavras. */
function opensOption(arg: string): boolean {
  return arg === '--now' || arg === '--seen' || arg.startsWith('--seen=') || arg === '--said' || arg.startsWith('--said=');
}

/**
 * As palavras da pessoa, para o evento. O limite é conferido aqui, e não antes: como `main` monta os argumentos dos
 * comandos antes de chamá-los, as recusas de argumentos vêm primeiro, e o limite depois delas e antes da leitura da execução.
 */
function toConversation(said: string | undefined): { conversation?: Conversation } {
  if (said === undefined) return {};
  const count = [...said].length;
  if (count > SAID_LIMIT) throw new Refused(`as palavras passam de ${SAID_LIMIT} caracteres: são ${count}; nada foi gravado`);
  return { conversation: { said } };
}

/**
 * A conferência de `--seen`: vem logo depois da leitura da execução, antes de qualquer outra recusa sobre o estado dela.
 * `takeOver` recusa o que mudar entre a leitura e a trava.
 */
function checkSeen(id: string, { lastSeq }: RunState, seen: string | undefined): void {
  if (seen === undefined || seen === String(lastSeq)) return;
  throw new Refused(`a execução ${id} mudou desde que você a viu: era #${seen} e agora está em #${lastSeq}; nada foi gravado`, `veja de novo: ovenbird status ${id}`);
}

function warn({ warnings = [] }: { warnings?: string[] }): void {
  for (const line of warnings) console.error(line);
}

const BOX_WARNING = 'aviso: este comando roda numa caixa que encerra tudo ao fechar; uma execução continuada daqui para no meio. Rode num terminal comum';

/** Uma vez, na saída de erro, quando o comando roda numa caixa. Só `pending`, `answer` e `resume` aceitos o dão. */
function warnBoxed(boxed = isBoxed()): void {
  if (boxed) console.error(BOX_WARNING);
}

function check(flowPath: string): void {
  loadFlow(flowPath);
  console.log('válido');
}

async function checkRequest(projectPath: string, ticketPath: string): Promise<void> {
  const request = await loadRequest(findProject(projectPath), ticketPath);
  warn(request);
  warn({ warnings: dependencyLines(request.after ?? []) });
  warn({ warnings: request.pendingNames ?? [] });
  warn({ warnings: overlapWarnings(request, ticketPath) });
  for (const line of request.habits ?? []) console.log(line);
  console.log('válido');
}

async function run(projectPath: string, ticketPath: string): Promise<void> {
  requireMachine();
  const request = await loadRequest(findProject(projectPath), ticketPath);
  const prepared = readPrepared(ticketPath);
  warn(request);
  warn({ warnings: dependencyLines(request.after ?? []) });
  warn({ warnings: request.pendingNames ?? [] });
  warn({ warnings: overlapWarnings(request, ticketPath) });
  const draft = draftRun();
  let started: RunDir;
  let lock: number | undefined;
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
  console.log(started.id);
}

function status(args: string[]): void {
  const [id, json] = oneAndJson(args);
  if (id === undefined) {
    printRuns(listRuns().map(viewRun), json);
    return;
  }
  printRun(viewRun(existing(id)), json);
}

/** Só lê: o que espera a pessoa, de todos os projetos. */
function pending(args: string[]): void {
  const [one, json] = oneAndJson(args);
  if (one !== undefined) throw new BadUsage(`argumento inesperado: ${one}`);
  const boxed = isBoxed();
  printPending(listRuns().map(viewRun), json, boxed);
  warnBoxed(boxed);
}

/** Um argumento opcional e a opção `--json`, em qualquer ordem. */
function oneAndJson(args: string[]): [string | undefined, boolean] {
  const [one, ...extra] = args.filter((arg) => arg !== '--json');
  if (extra.length > 0 || one?.startsWith('-')) throw new BadUsage(`argumento inesperado: ${extra[0] ?? one}`);
  return [one, args.includes('--json')];
}

async function review(id: string, request: ReviewRequest, seen: string | undefined, conversation: { conversation?: Conversation }): Promise<void> {
  const { run, state } = readable(id);
  checkSeen(id, state, seen);
  if (state.status !== 'delivered') throw new Refused(`só dá para avaliar uma entrega; a execução ${id} está ${describe(state)}`);
  // Só um aceite novo é comparado: com um registro contra a entrega, o aceite nem entra.
  // A comparação grava objetos do git na pasta da execução, antes da trava: por isso a conferência vem antes dela.
  const compares = request.verb === 'aceitaria' && state.review.items.length === 0;
  if (compares) checkWritable(run);
  const compared = compares ? compareDelivery(run, readProject(run), state) : undefined;
  if (!fits(id, state.review, request, compared)) {
    console.log('nada mudou');
    return;
  }
  const { body, say } = toRecord(run, state, request, compared);
  const { lock, journal } = await takeOver(run, state);
  // Um só lugar para as seis formas: as palavras entram no evento e em nenhum outro arquivo.
  const { seq } = journal.append({ ...body, ...conversation });
  // Ler as outras execuções demora, e quem vier depois não precisa esperar por isso.
  fs.closeSync(lock);
  for (const line of say(seq)) console.log(line);
  const repository = readProject(run).repository;
  const { projects, unreadable, overall } = readStats();
  const mine = projects.find((one) => one.project === state.project && one.repository === repository);
  if (mine !== undefined) printStreak(mine);
  if (overall !== null) printOverall(overall);
  printUnreadable(unreadable);
}

/** O evento a gravar, e o que dizer depois, com o número que ele ganhou. */
function toRecord(run: RunDir, { review, base }: RunState, request: ReviewRequest, compared?: Compared): { body: EventBody; say: (seq: number) => string[] } {
  const saved = (seq: number): string => `avaliação gravada: ${request.verb} (#${seq})`;
  switch (request.verb) {
    case 'aceitaria':
      // Repetir sem texto mantém o texto do aceite anterior.
      return {
        body: { type: 'reviewed', result: 'accepted', text: request.text || (review.accepted?.text ?? ''), ...(compared === undefined ? {} : { compared }) },
        say: (seq) => [
          isAdjusted(compared) ? `avaliação gravada: aceitaria, com ajuste (#${seq})` : saved(seq),
          ...(compared === undefined ? [] : [comparedText(compared)]),
        ],
      };
    case 'recusaria':
    case 'defeito': {
      const commit = currentCommit(readProject(run));
      const result = request.verb === 'recusaria' ? 'refused' : 'defect';
      return {
        body: { type: 'reviewed', result, text: request.text, ...(commit === undefined ? {} : { commit }) },
        say: (seq) => [saved(seq), missingCase(run.id, seq)],
      };
    }
    case 'caso': {
      const item = findItem(run.id, review.items, request.item);
      const delivered = { ...(base === undefined ? {} : { start: base }), ...(fs.existsSync(run.changes) ? { patch: run.changes } : {}) };
      const { file, commit, warnings } = findCase(request.file, readProject(run), item, delivered);
      return { body: { type: 'case_recorded', item: item.seq, file, commit }, say: () => [`caso de #${item.seq}: ${oneLine(file)}`, ...warnings] };
    }
    case 'sem-caso':
      return { body: { type: 'case_recorded', item: request.item, none: request.text }, say: () => [`#${request.item} fica sem caso: ${oneLine(request.text)}`] };
    case 'engano': {
      const { accepted, items } = review;
      const gone = accepted?.seq === request.item ? `#${accepted.seq} (aceite): ${oneLine(accepted.text)}`.replace(/: $/, '') : itemText(findItem(run.id, items, request.item));
      return { body: { type: 'review_withdrawn', review: request.item, text: request.text }, say: () => [`retirado: ${gone}`] };
    }
  }
}

/** Sem o destino, só mostra o que iria e para onde. Com ele, envia: é o único comando que fala com a rede. */
async function publishDelivery(args: string[]): Promise<void> {
  const { id, slug, into } = publishArgs(args);
  const { run, flow, state } = readable(id);
  const delivery = checkDelivered(run, state);
  const project = readProject(run);
  const shipment = { run, project, state, delivery };
  if (slug === undefined) {
    const lines = destinations(shipment, into);
    describeShipment(run, flow, project, state);
    for (const { url } of state.published) console.log(`PR: ${url}`);
    for (const line of lines) console.log(line);
    return;
  }
  const { lock, journal } = await takeOver(run, state);
  describeShipment(run, flow, project, state);
  const { event, opened } = publish(shipment, slug, into, console.log);
  if (!state.published.some(({ url }) => url === event.url)) journal.append(event);
  fs.closeSync(lock);
  // O convite do GitHub apareceu neste envio ou no de uma chamada anterior, e este aviso fica colado ao link.
  if (opened) console.error('o PR já foi aberto pelo Ovenbird; ignore o convite do GitHub para abrir outro');
  console.log(`PR: ${event.url}`);
}

function describeShipment(run: RunDir, flow: Flow, project: Project, state: RunState): void {
  console.log(`branch: ${state.delivery!.branch}`);
  const promise = promiseIfThere(run, state);
  if (promise !== undefined) console.log(`título: ${oneLine(promise.title)}`);
  for (const line of summaryLines(toDeliveryInfo(run, flow, project, state, casesIfThere(run, state))!)) console.log(line);
  for (const line of deliveryWarnings(run.id, project.repository, state)) console.log(line);
}

function publishArgs(args: string[]): { id: string; slug?: string; into?: string } {
  const at = args.indexOf('--into');
  const into = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && (into === undefined || into.startsWith('-') || into === '')) throw new BadUsage('--into precisa do nome de uma branch');
  const [id, slug, ...extra] = at === -1 ? args : args.toSpliced(at, 2);
  if (id === undefined) throw new BadUsage('falta a execução');
  if (extra.length > 0 || slug?.startsWith('-')) throw new BadUsage(`argumento inesperado: ${extra[0] ?? slug}`);
  if (slug !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new BadUsage(`o destino é <dono/repositório>, e veio ${oneLine(slug)}`);
  return { id, ...(slug === undefined ? {} : { slug }), ...(into === undefined ? {} : { into }) };
}

function stats(args: string[]): void {
  const [name, json] = oneAndJson(args);
  const { projects, unreadable, overall } = readStats();
  const chosen = projects.filter(({ project }) => name === undefined || project === name);
  if (name !== undefined && chosen.length === 0) {
    const names = [...new Set(projects.map(({ project }) => oneLine(project)))];
    throw new Refused(`nenhuma execução do projeto ${oneLine(name)}`, `projetos: ${names.join(', ') || 'nenhum'}`, ...unreadable.map(unreadableText));
  }
  // No texto, a linha geral só aparece sem nome de projeto; o JSON a traz sempre.
  printStats(projects, chosen, json || name === undefined ? overall : null, unreadable, json);
}

function readStats(): { projects: Stats[]; unreadable: Unreadable[]; overall: Overall | null } {
  const facts: Facts[] = [];
  const unreadable: Unreadable[] = [];
  for (const run of listRuns()) {
    const { state, problem = '' } = viewRun(run);
    if (state === undefined) unreadable.push({ run: run.id, problem });
    else facts.push({ id: run.id, repository: readProject(run).repository, state });
  }
  return { projects: projectStats(facts), unreadable, overall: sharedStreak(facts) };
}

async function answer(id: string, verdict: string, text: string, seen: string | undefined, conversation: { conversation?: Conversation }): Promise<void> {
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
  const { lock, journal } = await takeOver(run, state);
  if (isApproval(step) && isApproving(verdict)) checkApprovable(run, flow, state);
  if (isApproval(step) && verdict === APPROVED_SHORT) checkShort(run, state);
  if (hasProof(flow) && state.copied && !isApproval(step) && next === undefined && step.next[verdict] !== 'cancelled') checkByHand(run, state);
  const accepted = step.accepts === 'unproven' && verdict === ACCEPT ? checkAccept(run, flow, state, step) : {};
  // Com a trava presa e antes do evento: uma versão citada está sempre em disco, e ninguém mais escreve nela.
  if (next !== undefined) saveVersion(run.ticketVersion(next.version.version), next.text);
  journal.append({
    type: 'answered', step: state.current, verdict, text, ...(next === undefined ? {} : { ticket: next.version, ...(next.base === undefined ? {} : { base: next.base }) }), ...accepted, ...conversation,
  });
  relaunch(run, lock);
  console.log(`resposta gravada; a execução ${id} continua`);
  warnBoxed();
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

async function resume(id: string, now: boolean, seen: string | undefined, conversation: { conversation?: Conversation }): Promise<void> {
  requireMachine();
  if (now) return resumeNow(id, seen);
  const { run, state } = readable(id);
  checkSeen(id, state, seen);
  if (isAwaiting(state)) throw new Refused(`a execução ${id} continua sozinha; para seguir sem esperar: ovenbird resume ${id} --now`);
  const paused = state.status === 'waiting' && state.reason !== undefined;
  if (state.status !== 'failed' && !paused) throw new Refused(`só dá para retomar uma execução failed ou parada num limite; ${id} está ${state.status}`);
  if (isHalfAbandoned(run, state)) throw new Refused(`a nova prova da execução ${id} estava sendo abandonada; para terminar: ovenbird cancel ${id}`);
  const died = diedAt(run, state);
  const { lock, journal } = await takeOver(run, state);
  journal.append({ type: 'resumed', step: state.current, reason: state.reason ?? '', ...died, ...conversation });
  relaunch(run, lock);
  console.log(`a execução ${id} foi retomada`);
  warnBoxed();
}

/** Um pedido de cancelamento, ou de seguir sem esperar, que ninguém atendeu não vale para o novo condutor. `now` deixa o pedido de seguir para ele. */
function relaunch(run: RunDir, lock: number, now = false): void {
  fs.rmSync(run.cancel, { force: true });
  fs.rmSync(run.now, { force: true });
  if (now) fs.writeFileSync(run.now, '');
  launchConductor(run.dir, lock);
}

const CANCEL_SECONDS = 5;
const RESUME_NOW_SECONDS = 5;

/**
 * Pede para seguir sem esperar pelas dependências. Se o condutor que espera está vivo, ele vê o pedido e grava o fim da
 * espera; se caiu, este comando abre outro com o pedido na mão. Decide só pelos eventos, e não pelo que o `status` mostra.
 */
async function resumeNow(id: string, expected: string | undefined): Promise<void> {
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
    const journal = new Journal(run.events);
    const seen = computeState(flow, journal.events);
    if (seen.lastSeq !== since) {
      if (lock !== undefined) fs.closeSync(lock);
      // O condutor que esperava já gravou o fim da espera, e segue sozinho.
      if (seen.awaits === undefined) {
        const over = journal.events.findLast((event) => event.type === 'wait_over');
        console.log(`a execução ${id} vai seguir sem esperar ${namesOf(over?.on ?? first.awaits.on)}`);
        warnBoxed();
        return;
      }
      throw changed(run);
    }
    if (lock !== undefined) {
      const names = namesOf(releasedNow(run, readProject(run), seen));
      // Ninguém mais tem a trava: o condutor caiu. O pedido vai com o condutor que se abre agora.
      // Uma execução que falhou por outro motivo, como a cópia quebrada, guarda esse motivo; só a queda grava `interrupted`.
      if (seen.status === 'failed') journal.append({ type: 'resumed', step: seen.current, reason: seen.reason ?? '' });
      else journal.append({ type: 'resumed', step: seen.current, reason: 'interrupted', died_at: new Date(lastWrite(run)).toISOString() });
      relaunch(run, lock, true);
      console.log(`a execução ${id} vai seguir sem esperar ${names}`);
      warnBoxed();
      return;
    }
    if (performance.now() >= deadline) throw new Refused(`o condutor não atendeu em ${RESUME_NOW_SECONDS} segundos; o pedido continua valendo para ele`);
    if (!asked) {
      fs.writeFileSync(run.now, '');
      asked = true;
    }
    await sleep(100);
  }
}

async function cancel(id: string): Promise<void> {
  const { run, flow, state } = readable(id);
  if (isTerminal(state.status)) throw new Refused(`a execução ${id} já terminou: ${state.status}`);

  const died = diedAt(run, state);
  checkWritable(run);
  // Ter a trava prova que não há condutor nem passo vivo. Enquanto ela tem dono, é ele quem encerra.
  const lock = await acquireIdle(run.lock, CANCEL_SECONDS, () => fs.writeFileSync(run.cancel, ''));
  if (lock === undefined) {
    throw new Refused(`o condutor não atendeu em ${CANCEL_SECONDS} segundos; o pedido continua valendo para ele`);
  }
  const journal = new Journal(run.events);
  const now = computeState(flow, journal.events);
  // Uma nova prova que o condutor já abandonou: a entrega de antes voltou, e não há o que cancelar.
  if (now.abandoned === true) return keptDelivery(now);
  const { status } = now;
  if (status === 'delivered') throw new Refused(`a execução ${id} terminou antes do cancelamento: delivered`);
  if (status !== 'cancelled') endRun(run, flow, journal, 'cancelled', undefined, died);
  const end = computeState(flow, journal.events);
  if (end.abandoned === true) return keptDelivery(end);
  if (end.status !== 'cancelled') throw new Refused(`a execução ${id} não foi encerrada: ${oneLine(end.detail ?? describe(end))}`);
  console.log(`a execução ${id} foi cancelada`);
}

/** O que `cancel` diz quando a nova prova foi abandonada: a entrega de antes continua valendo. */
function keptDelivery({ delivery }: RunState): void {
  console.log(`a nova prova foi abandonada; continua valendo a entrega ${delivery!.branch}`);
}

/**
 * Refaz a prova de uma entrega na base de hoje. A entrega de antes fica no repositório, e volta se a nova prova for
 * cancelada. Só confere com a trava na mão: a conta escreve nos objetos da execução, que outro condutor pode estar usando.
 */
async function reprove(id: string): Promise<void> {
  requireMachine();
  const { run, flow, state } = readable(id);
  if (state.status !== 'delivered') throw new Refused(`só dá para refazer a prova de uma entrega; a execução ${id} está ${describe(state)}`);
  const { lock, journal } = await takeOver(run, state);
  const { step, base, tree, name } = planReopening(run, flow, readProject(run), state);
  keepDelivery(run, state.earlier.length + 1);
  journal.append({ type: 'reopened', step, base, tree });
  relaunch(run, lock);
  console.log(`a execução ${id} vai ser provada na ${name} de hoje (${shortId(base)})`);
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
 * recusa, para uma resposta atrasada não cair na pergunta seguinte.
 */
async function takeOver(run: RunDir, seen: RunState): Promise<{ lock: number; journal: Journal }> {
  // Chamado antes de a execução parar neste ponto, o comando era para uma parada anterior, que outro já resolveu.
  // Um evento no futuro só quer dizer que o relógio da máquina foi atrasado.
  const stoppedAt = Date.parse(seen.writtenAt);
  if (calledAt() < stoppedAt && stoppedAt <= Date.now()) throw changed(run);
  checkWritable(run);
  // Um condutor que acabou de parar pode levar um instante para soltar a trava.
  const lock = await acquireIdle(run.lock, 1);
  if (lock === undefined) throw new Refused(`a execução ${run.id} já tem um condutor ou passo vivo`);
  const journal = new Journal(run.events);
  if (journal.events.length !== seen.lastSeq) throw changed(run);
  return { lock, journal };
}

function changed(run: RunDir): Refused {
  return new Refused(`a execução ${run.id} mudou agora há pouco; veja o status`);
}

function readable(id: string): { run: RunDir; flow: Flow; state: RunState } {
  const { run, flow, state, problem } = viewRun(existing(id));
  if (flow === undefined || state === undefined) throw new Refused(`não consigo ler a execução ${id}: ${problem}`);
  return { run, flow, state };
}

function describe(state: RunState): string {
  return state.reason === undefined ? state.status : `${state.status} (${state.reason})`;
}

function existing(id: string): RunDir {
  const found = findRun(id);
  if (found === undefined) throw new Refused(`a execução ${id} não existe`);
  return found;
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  if (error instanceof BadUsage) console.error(USAGE);
  process.exitCode = error instanceof BadUsage ? 2 : 1;
}
