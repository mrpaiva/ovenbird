#!/usr/bin/env node
import fs from 'node:fs';
import { tipOf } from './branch.ts';
import { currentCommit, findCase } from './cases.ts';
import { findProject, setup } from './configured.ts';
import { draftTicket } from './drafting.ts';
import { currentCopy } from './ending.ts';
import { BadUsage, oneLine, Refused, shellWord } from './errors.ts';
import { ACCEPT, APPROVED_SHORT, declaredVerdicts, type Flow, hasProof, isApproval, isApproving, own, type PersonStep, type Project, proveStep, ticketChanges } from './flow.ts';
import { shortId } from './text.ts';
import { summaryLines, toDeliveryInfo } from './delivery-report.ts';
import { checkDelivered, destinations, publish } from './publishing.ts';
import { loadFlow, loadNextVersion, loadRequest, suggest } from './intake.ts';
import { compareDelivery } from './adjusted.ts';
import { deliveryWarnings } from './overlap.ts';
import type { Compared, Conversation, EventBody } from './journal.ts';
import { cancelRun, checkSeen, checkWritable, describe, existing, prepareRun, readable, relaunch, reproveRun, requestWarnings, resumeNow, resumeRun, startRun, takeOver } from './control.ts';
import { unproven } from './proof.ts';
import { casesIfThere } from './figures.ts';
import { comparedText, printOverall, printPending, printRun, promiseIfThere, printRuns, printStats, printStreak, printUnreadable, unreadableText } from './report.ts';
import { findItem, fits, isAdjusted, itemText, missingCase, parseReview, type ReviewRequest } from './review.ts';
import { requireMachine } from './slots.ts';
import { isAwaiting, type RunState } from './state.ts';
import { calledAt, isBoxed } from './process.ts';
import { type Facts, type Overall, projectStats, type Stats, sharedStreak, type Unreadable } from './stats.ts';
import { LOCKED } from './short-path.ts';
import { listRuns, readProject, type RunDir, viewRun } from './store.ts';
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
  warn({ warnings: requestWarnings(request, ticketPath) });
  for (const line of request.habits ?? []) console.log(line);
  console.log('válido');
}

async function run(projectPath: string, ticketPath: string): Promise<void> {
  // Os avisos saem antes de a execução ser criada, e continuam saindo se a criação falhar.
  const ready = await prepareRun(projectPath, ticketPath);
  warn(ready);
  console.log(startRun(ready));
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
  const { lock, journal } = await takeOver(run, state, calledAt());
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
  const { lock, journal } = await takeOver(run, state, calledAt());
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
  const { lock, journal } = await takeOver(run, state, calledAt());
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
  // `resumeNow` e `resumeRun` conferem a máquina antes de tudo, como antes.
  if (now) {
    const names = await resumeNow(id, { seen });
    console.log(`a execução ${id} vai seguir sem esperar ${names}`);
    warnBoxed();
    return;
  }
  await resumeRun(id, { seen, ...conversation, askedAt: calledAt() });
  console.log(`a execução ${id} foi retomada`);
  warnBoxed();
}

async function cancel(id: string): Promise<void> {
  const { kept } = await cancelRun(id);
  if (kept === undefined) console.log(`a execução ${id} foi cancelada`);
  else console.log(`a nova prova foi abandonada; continua valendo a entrega ${kept}`);
}

async function reprove(id: string): Promise<void> {
  const { name, base } = await reproveRun(id, { askedAt: calledAt() });
  console.log(`a execução ${id} vai ser provada na ${name} de hoje (${shortId(base)})`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  if (error instanceof BadUsage) console.error(USAGE);
  process.exitCode = error instanceof BadUsage ? 2 : 1;
}
