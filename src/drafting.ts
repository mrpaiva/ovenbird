import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { measure } from './agent.ts';
import { dependencyLines, findAfter, namesToCome, pendingNames } from './after.ts';
import { type Advice, toAdvice } from './answers.ts';
import { findNames } from './names.ts';
import { type AgentOutcome, agentArgs, type Finished, readOutcome, runClaude, type Worker } from './claude.ts';
import { programBox } from './claude-box.ts';
import { findProject } from './configured.ts';
import {
  adviceLines, draftProblems, errorsPrompt, fixLines, groundPrompt, isDecided, isGrounded, type Issue, readDecision, readerPrompt, renderTicket, type Talk,
  writerPrompt, wrongPrompt,
} from './draft.ts';
import { oneLine, Refused, shellWord } from './errors.ts';
import { approvalStep, type Flow, isRecord, offersShort, type Project } from './flow.ts';
import { habitsLines, toHabitsInfo } from './habits-report.ts';
import { Blocked, checkTicket, checkUnwritten } from './check.ts';
import { loadProject, suggest } from './intake.ts';
import { findIssue, readIssue } from './issue.ts';
import type { Prefixes } from './results.ts';
import type { Prepared } from './journal.ts';
import { acquireLock } from './lock.ts';
import { limitWarnings } from './plan-limit.ts';
import { findProgram } from './preflight.ts';
import { stateRoot } from './paths.ts';
import { type Progress, startProgress } from './progress.ts';
import { readHabits, readPrefixes } from './repository.ts';
import { readRole } from './roles.ts';
import { limitText, type RuntimePlan } from './runtime.ts';
import { writeBoxFiles } from './sandbox.ts';
import { suggestionLine } from './short-path.ts';
import { runDir, type RunDir } from './store.ts';
import { queueOf, queueText, requireMachine, takeSlot } from './slots.ts';
import { readTicket } from './ticket.ts';
import { duration } from './times.ts';
import { sha256 } from './text.ts';
import { blobAt, discard, exportTree, onCopy, openStore, treeOf } from './worktree.ts';

/** Quantas vezes um ticket que não passa na conferência volta a quem o escreveu. */
const MAX_RETURNS = 2;
/** De quantos em quantos milissegundos a linha da etapa atual é reescrita com o tempo dela. */
const TICK_MS = 1000;

type TicketPlan = NonNullable<RuntimePlan['ticket']>;
/** O que uma pessoa faz para parar: Ctrl+C, fechar o terminal ou encerrar o processo. */
const SIGNALS = ['SIGINT', 'SIGHUP', 'SIGTERM'] as const;
type Say = (line: string) => void;
/** O que fica ao lado do ticket entre uma chamada e outra: o que já custou, e a conversa com a pessoa. */
type Memo = { prepared: Prepared; talk: Talk };

const money = (usd: number): string => usd.toFixed(2).replace('.', ',');

/** Os arquivos de uma issue, na pasta `tickets` ao lado do projeto. */
function filesOf(dir: string, key: string, copy = 1) {
  const base = path.join(dir, copy === 1 ? key : `${key}-${copy}`);
  return { ticket: `${base}.md`, draft: `${base}.rascunho.md`, memo: `${base}.preparo.json` };
}

/**
 * O ticket ou o rascunho que já existe desta issue, também com o número que um arquivo ocupado o fez ganhar. No de outro
 * repositório só vale o nome inteiro: `x-api-2-5` é a issue 5 de `x/api-2`, e não uma cópia da 2 de `x/api`.
 */
function findSaved(dir: string, key: string): { file: string; isDraft: boolean } | undefined {
  if (!fs.existsSync(dir)) return undefined;
  const saved = fs.readdirSync(dir).sort().flatMap((name) => {
    const found = name.startsWith(key) ? (/^(\d+$|arquivo-)/.test(key) ? /^(?:-\d+)?(\.rascunho)?\.md$/ : /^(\.rascunho)?\.md$/).exec(name.slice(key.length)) : null;
    return found === null ? [] : [{ file: path.join(dir, name), isDraft: found[1] !== undefined }];
  });
  return saved.find(({ isDraft }) => !isDraft) ?? saved[0];
}

function readMemo(file: string): Memo {
  if (!fs.existsSync(file)) return { prepared: { seconds: 0, usd: 0 }, talk: [] };
  try {
    const { prepared, talk } = JSON.parse(fs.readFileSync(file, 'utf8')) as { prepared: Memo['prepared']; talk: Record<string, unknown>[] };
    const isAmount = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const isText = (value: unknown): boolean => value === undefined || typeof value === 'string';
    const isTurn = (turn: unknown): boolean => isRecord(turn) && isText(turn.question) && isText(turn.answer) && (turn.advice === undefined || toAdvice(turn.advice) !== undefined);
    if (!isAmount(prepared.seconds) || !isAmount(prepared.usd) || !talk.every(isTurn)) throw new Error('formato');
    // Uma recomendação guardada vale só o que `toAdvice` lê dela, como a que acabou de chegar.
    return {
      prepared: { seconds: prepared.seconds, usd: prepared.usd },
      talk: talk.map((turn) => (turn.advice === undefined ? turn : { ...turn, advice: toAdvice(turn.advice)! }) as Memo['talk'][number]),
    };
  } catch {
    throw new Refused(`não entendi o que o preparo do ticket guardou em ${file}; tire esse arquivo do lugar para seguir sem ele`);
  }
}

/** O arquivo só muda de uma vez: uma queda no meio deixa o de antes. */
function saveMemo(file: string, memo: Memo): void {
  fs.writeFileSync(`${file}.novo`, `${JSON.stringify(memo, null, 2)}\n`);
  fs.renameSync(`${file}.novo`, file);
}

/** O que o preparo deste ticket custou, se foi o `ovenbird ticket` que o escreveu. */
export function readPrepared(ticketPath: string): Prepared | undefined {
  const file = ticketPath.replace(/(\.rascunho)?\.md$/, '.preparo.json');
  return file === ticketPath || !fs.existsSync(file) ? undefined : readMemo(file).prepared;
}

/** Quem conversa com os modelos, dentro de um teto só para os dois. */
class Desk {
  readonly run: RunDir;
  readonly spent = { usd: 0, isWhole: true };
  /** Chamado no fim de cada conversa. */
  onSpent: () => void = () => {};
  readonly #plan: TicketPlan;
  readonly #login: string;
  readonly #started = performance.now();
  /** Milissegundos na fila de vagas: ficam fora do tempo do preparo, do teto e da linha `preparo:`. */
  #queued = 0;
  /** O nome da etapa aberta, para reabri-la quando a vaga chega. */
  #stageName = '';
  readonly #counted = new Map<string, number>();
  #calls = 0;
  #isCancelled = false;
  readonly #progress: Progress;
  readonly #say: Say;
  /** A pessoa já mandou escrever: quem escreve não recomenda mais que nada mude. */
  readonly #decided: boolean;
  readonly #stop = (): void => {
    if (this.#isCancelled) return;
    this.#isCancelled = true;
    // O terminal pode ter fechado, e o que falta dizer não pode impedir de gravar.
    process.stdout.on('error', () => {});
    process.stderr.on('error', () => {});
    // A linha da etapa termina antes de qualquer coisa que a interrupção diga.
    this.#progress.end();
  };

  constructor(run: RunDir, project: Project, base: string, plan: TicketPlan, login: string, progress: Progress, decided: boolean, say: Say) {
    this.run = run;
    this.#plan = plan;
    this.#login = login;
    this.#progress = progress;
    this.#say = say;
    this.#decided = decided;
    for (const dir of [run.logs, run.sessions]) fs.mkdirSync(dir, { recursive: true });
    writeBoxFiles(run.box);
    onCopy(() => exportTree(openStore(run, project), treeOf(project.repository, base), run.desk));
    // O `bwrap` cobre este nome, e não consegue criá-lo numa pasta que é só para leitura.
    fs.writeFileSync(path.join(run.desk, '.git'), '');
    // Fechar o terminal manda o mesmo sinal mais de uma vez, e o segundo não pode matar antes de gravar.
    for (const signal of SIGNALS) process.on(signal, this.#stop);
  }

  /** Segundos desde o começo, e não só os dos modelos: é o que a pessoa espera. A fila de vagas fica de fora. */
  seconds(): number {
    return (performance.now() - this.#started - this.#queued) / 1000;
  }

  /** Abre a etapa no andamento, se a pessoa não interrompeu; depois de uma interrupção, nenhuma etapa nova aparece. */
  stage(name: string): void {
    this.#stageName = name;
    if (!this.#isCancelled) this.#progress.stage(name);
  }

  async ask(worker: 'writer' | 'reader', prompt: string, session: string, resume: boolean): Promise<AgentOutcome> {
    const { [worker]: { model, effort } } = this.#plan;
    // O limite que não existe é `Infinity`, só aqui dentro: nunca vai para um JSON.
    const limits = { usd: Infinity, minutes: Infinity, ...this.#plan.limits };
    const left = { usd: Number((limits.usd - this.spent.usd).toFixed(4)), seconds: limits.minutes * 60 - this.seconds() };
    if (left.usd <= 0) return { kind: 'paused', reason: 'cost_limit', detail: 'o gasto chegou ao teto' };
    if (left.seconds <= 0) return { kind: 'paused', reason: 'time_limit', detail: 'o tempo chegou ao teto' };
    const program = findProgram();
    if (program === undefined) return { kind: 'failed', reason: 'agent_broken', detail: 'o programa claude não está mais no PATH' };
    const { run } = this;
    const seq = ++this.#calls;
    // Uma vaga de agente vale para esta chamada de modelo. Quem espera mostra a posição uma vez, e a etapa volta quando a vaga chega.
    const since = performance.now();
    let waited = false;
    const release = await takeSlot({ id: run.id, isCancelled: () => this.#isCancelled }, 'agent', (type) => {
      if (type === 'queued') {
        waited = true;
        this.#progress.end();
        const queue = queueOf('agent', run.id);
        if (queue !== undefined) this.#say(`esperando: ${queueText(queue)}`);
      } else this.stage(this.#stageName);
    }).finally(() => {
      if (waited) this.#queued += performance.now() - since;
    });
    if (release === undefined) return { kind: 'cancelled' };
    // A vaga volta também se montar a caixa ou os argumentos lançarem: nenhuma saída pode segurá-la.
    let finished: Finished;
    try {
      finished = await runClaude({
        box: programBox({ boxDir: run.box, program, login: this.#login, sessions: run.sessions, work: { dir: run.desk, locked: [] } }),
        args: agentArgs({ worker: worker satisfies Worker, model, effort, usd: left.usd, session, resume, decided: this.#decided }), prompt, worker,
        streamPath: run.stream(seq, worker), logPath: run.log(seq, worker), lockPath: run.lock, cwd: run.dir, seconds: left.seconds, isCancelled: () => this.#isCancelled,
        activeAt: undefined,
      });
    } finally {
      release();
    }
    const usage = measure(finished, this.#counted.get(session) ?? 0);
    if (usage === undefined) this.spent.isWhole = false;
    else {
      this.#counted.set(session, usage.session_usd ?? 0);
      this.spent.usd += usage.usd;
    }
    this.onSpent();
    return readOutcome(finished, worker, this.#decided);
  }
}

/** Por que a conversa parou sem um ticket. */
type Halt = { problem: string };
type Written = { text: string; changed: string[] } | { text: string; errors: string[] } | { question: string } | { advice: Advice } | Halt;

const explain = (outcome: AgentOutcome): string => (outcome.kind === 'cancelled' ? 'você interrompeu' : outcome.kind === 'verdict' ? '' : oneLine(outcome.detail));

/** O que falta no ticket. `isFinal`: nada que se escreva nele resolve. */
type Check = (text: string) => Promise<{ errors: string[]; isFinal: boolean }>;

/** Uma conversa com quem escreve: um ticket que não passa volta a ele, até o limite, que vale para a conversa inteira. */
class Writer {
  readonly #desk: Desk;
  readonly #check: Check;
  readonly #isFile: (file: string) => boolean;
  readonly #session = randomUUID();
  #returns = 0;
  #isOpen = false;

  constructor(desk: Desk, check: Check, isFile: (file: string) => boolean) {
    this.#desk = desk;
    this.#check = check;
    this.#isFile = isFile;
  }

  async write(prompt: string): Promise<Written> {
    let last: { text: string; errors: string[] } | undefined;
    // Parar com o que já há: um ticket com erros ganha a linha de por que a conversa parou.
    const halt = (why: string): Written => (last === undefined ? { problem: why } : { ...last, errors: [...last.errors, `parou antes de corrigir: ${why}`] });
    for (let next = prompt; ;) {
      this.#desk.stage(this.#isOpen ? 'corrigindo o ticket' : 'escrevendo o ticket');
      const outcome = await this.#desk.ask('writer', next, this.#session, this.#isOpen);
      this.#isOpen = true;
      if (outcome.kind !== 'verdict') return halt(explain(outcome));
      if (outcome.question !== undefined) return { question: outcome.question };
      if (outcome.advice !== undefined) {
        if (isGrounded(outcome.advice, this.#isFile)) return { advice: outcome.advice };
        // Sem nenhum arquivo do projeto, a recomendação volta a quem escreveu, dentro das mesmas voltas dos tickets.
        if (this.#returns++ >= MAX_RETURNS) return halt('a recomendação de não mudar nada não aponta nenhum arquivo do projeto');
        next = groundPrompt(outcome.advice);
        continue;
      }
      const text = renderTicket(outcome.draft!);
      this.#desk.stage('conferindo o ticket');
      const { errors: found, isFinal } = await this.#check(text);
      const errors = [...found, ...draftProblems(outcome.draft!).map((problem) => `ticket: ${problem}`)];
      if (errors.length === 0) return { text, changed: outcome.changed! };
      last = { text, errors };
      if (isFinal || this.#returns++ >= MAX_RETURNS) return last;
      next = errorsPrompt(errors, text);
    }
  }
}

/** Da issue ao ticket conferido. É o único comando que gasta antes da aprovação, e nunca começa uma execução. */
export async function draftTicket(given: string, issueGiven: string, text: string | undefined, say: Say): Promise<void> {
  requireMachine();
  const projectPath = findProject(given);
  const { project, flow, work: { base, runtime, from } } = await loadProject(projectPath);
  if (approvalStep(flow) === undefined || base === undefined || runtime === undefined) throw new Refused('para escrever um ticket, o fluxo precisa ter aprovação do ticket e um passo agent');
  const { ticket: plan, login } = runtime;
  if (plan === undefined) throw new Refused(`falta o campo ticket em ${project.runtime}: quem escreve (writer) e quem lê (reader)`);

  const ref = findIssue(issueGiven, project.repository);
  // O nome do arquivo do ticket: dele sai o número da issue, que `after` não pode apontar.
  const source = `${ref.key}.md`;
  const dir = path.join(path.dirname(path.resolve(projectPath)), 'tickets');
  const files = filesOf(dir, ref.key);
  const command = (word: string): string => `ovenbird ticket ${shellWord(given)} ${shellWord(issueGiven)} ${word}`;
  /** O resto da tela de uma recomendação. Quem já concordou só vê como mandar escrever. */
  const adviceRest = (advice: Advice, agreed: boolean): string[] => [
    ...adviceLines(advice), 'nenhum ticket foi gravado',
    ...(agreed ? [] : [`para concordar: ${command('concordo')}`]),
    `para escrever mesmo assim: ${command('escreva')}, ou ${command('"escreva: <motivo>"')}`,
  ];
  // Dois ao mesmo tempo gastariam os dois, e um gravaria a conversa por cima do outro. A trava cai quando este processo termina.
  const locks = path.join(stateRoot(), 'locks');
  fs.mkdirSync(locks, { recursive: true, mode: 0o700 });
  if (acquireLock(path.join(locks, `ticket-${sha256(files.ticket).slice(0, 16)}`)) === undefined) throw new Refused('outro ovenbird ticket já está escrevendo o ticket desta issue; espere ele terminar');
  const saved = findSaved(dir, ref.key);
  if (saved !== undefined) {
    throw saved.isDraft
      ? new Refused(`já há um rascunho desta issue: ${saved.file}`, 'corrija e use esse arquivo, ou tire-o do lugar para escrever outro')
      : new Refused(`já há um ticket desta issue: ${saved.file}`, `para começar por ele: ovenbird run ${shellWord(given)} ${shellWord(saved.file)}`, 'para escrever outro, tire esse arquivo do lugar');
  }
  const memo = readMemo(files.memo);
  const pending = memo.talk.at(-1);
  // Uma recomendação que não foi decidida: a resposta a ela vem antes de qualquer outra coisa.
  if (pending?.advice !== undefined && readDecision(pending.answer) !== 'write') {
    const decision = readDecision(text);
    const agreed = readDecision(pending.answer) === 'agreed';
    if (decision === undefined) {
      const first = agreed ? 'você concordou em não fazer esta mudança:' : text === undefined ? 'falta decidir:' : `não entendi a resposta: ${oneLine(text)}`.trimEnd();
      throw new Refused(first, ...adviceRest(pending.advice, agreed));
    }
    pending.answer = text!;
    if (decision === 'agreed') {
      saveMemo(files.memo, memo);
      say('anotado: a mudança não será feita, e a issue continua como está');
      return;
    }
    // Escreva: a resposta já está guardada, e o resto segue como se ela não tivesse vindo como texto.
    text = undefined;
  }
  const prefixes = readPrefixes(project.repository, base);
  checkUnwritten(project.repository, flow, prefixes);
  const isPending = pending?.question !== undefined && pending.answer === undefined;
  if (text !== undefined && text.trim() === '') throw new Refused('a resposta está vazia');
  if (isPending && text === undefined) throw new Refused(`falta responder: ${oneLine(pending.question!)}`, `para responder: ${command('"<resposta>"')}`);
  if (isPending) pending.answer = text!;
  else if (text !== undefined) memo.talk.push({ answer: text });

  // Num terminal, a etapa atual aparece na saída de erro; fora dele, nada do andamento é escrito.
  if (process.stderr.isTTY) process.stderr.on('error', () => {}); // Um terminal que fecha não pode derrubar o processo antes de gravar.
  const progress = startProgress(process.stderr, () => performance.now());
  setInterval(() => progress.tick(), TICK_MS).unref();
  let issue: Issue;
  progress.stage('lendo a issue');
  try {
    issue = readIssue(ref, project.repository);
  } finally {
    progress.end();
  }
  if (issue.closed) say(`aviso: a ${issue.name} está fechada`);
  if (issue.dropped > 0) say(`aviso: a ${issue.name} é grande demais, e os ${issue.dropped} comentários mais antigos ficaram de fora`);
  // Antes de tentar: se o limite do plano acabou numa execução vizinha, a pessoa fica sabendo. Depois do aviso, tenta como antes.
  for (const line of limitWarnings(login!, [plan.writer.model, plan.reader.model], new Date())) say(line);
  say(limitText(plan.limits));

  const root = path.join(stateRoot(), 'tickets');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { recursive: true });
  const run = runDir(fs.mkdtempSync(path.join(root, `${ref.key}-`)));
  const desk = new Desk(run, project, base, plan, login!, progress, isDecided(memo.talk), say);
  const before = memo.prepared;
  // Antes da primeira chamada e depois de cada uma: uma queda não perde a resposta da pessoa nem o que já foi pago.
  const keep = (): void => {
    memo.prepared = { seconds: Math.round(before.seconds + desk.seconds()), usd: Number((before.usd + desk.spent.usd).toFixed(4)) };
    saveMemo(files.memo, memo);
  };
  keep();
  desk.onSpent = keep;
  let result: Result;
  try {
    result = await converse(desk, { project, flow, base, from, prefixes, source, issue, talk: memo.talk });
  } finally {
    // A linha da etapa termina antes de qualquer aviso, recusa ou ticket que sai depois.
    progress.end();
    // As conversas ficam, como as de uma execução. A cópia do projeto não.
    for (const extra of [run.desk, run.objects, run.box]) discard(extra);
    keep();
  }
  const cost = `preparo: ${desk.spent.isWhole ? '' : 'ao menos '}US$ ${money(desk.spent.usd)} em ${duration(desk.seconds())}`;
  if ('question' in result) {
    saveMemo(files.memo, { ...memo, talk: [...memo.talk, { question: result.question }] });
    say(cost);
    throw new Refused(`dúvida: ${oneLine(result.question)}`, 'nenhum ticket foi gravado', `para responder: ${command('"<resposta>"')}`);
  }
  if ('advice' in result) {
    saveMemo(files.memo, { ...memo, talk: [...memo.talk, { advice: result.advice }] });
    say(cost);
    throw new Refused(...adviceRest(result.advice, false));
  }
  if ('problem' in result) {
    say(cost);
    throw new Refused(`nenhum ticket foi gravado: ${result.problem}`, `a conversa está em ${run.dir}`);
  }
  if ('errors' in result) {
    const kept = saveNew(dir, ref.key, result.text, 'draft');
    say(cost);
    throw new Refused(...result.errors, `o ticket não passou na conferência, e ficou em ${kept}`, `corrija o arquivo e confira: ovenbird check ${shellWord(given)} ${shellWord(kept)}`);
  }
  const file = saveNew(dir, ref.key, result.text, 'ticket');
  for (const line of result.notes) say(line);
  if (file !== files.ticket) say(`aviso: ${files.ticket} apareceu enquanto este ticket era escrito, e não foi tocado`);
  say(`ticket gravado em ${file}`);
  const { ticket: drafted, after: draftedAfter } = readTicket(result.text);
  const dependency = findAfter(draftedAfter, { project, base, from, source });
  for (const line of dependencyLines(dependency.dependencies)) say(line);
  // O nome que a dependência ainda vai criar não é achado agora: a linha diz quando ele é conferido.
  if (dependency.waits.length > 0) {
    const found = await findNames(project.repository, namesToCome(drafted, {}), base);
    for (const line of pendingNames(drafted, found, dependency)) say(line);
  }
  if (offersShort(flow)) say(suggestionLine(suggest(project.repository, base, result.text)));
  say(cost);
  say(`para começar: ovenbird run ${shellWord(given)} ${shellWord(file)}`);
}

type Result = { text: string; notes: string[] } | { text: string; errors: string[] } | { question: string } | { advice: Advice } | Halt;
/** O que a conferência precisa do ticket: o projeto, o fluxo, a branch de partida, e o nome do arquivo do ticket (`source`). */
export type Checked = { project: Project; flow: Flow; base: string; from: string | undefined; prefixes: Prefixes | undefined; source: string };
type Subject = Checked & { issue: Issue; talk: Talk };

/** O que falta no ticket, pelas regras do `check` e as de `after`. As dependências que não dá para saber se foram juntadas também voltam, e não são finais. */
export async function draftErrors(text: string, { project, flow, base, from, prefixes, source }: Checked): Promise<{ errors: string[]; isFinal: boolean }> {
  const { after } = readTicket(text);
  const { errors: wrong, unknown, waits } = findAfter(after, { project, base, from, source });
  try {
    await checkTicket(text, 1, project.repository, flow, base, prefixes, true, wrong, waits.length > 0);
    return { errors: unknown, isFinal: false };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { errors: [...error.message.split('\n'), ...unknown], isFinal: error instanceof Blocked };
  }
}

async function converse(desk: Desk, { project, flow, base, from, prefixes, source, issue, talk }: Subject): Promise<Result> {
  const { repository } = project;
  const check: Check = (text) => draftErrors(text, { project, flow, base, from, prefixes, source });
  // Um caminho que sai do projeto, ou que o git não aceita, vale como um arquivo que não existe.
  const isFile = (file: string): boolean => {
    try {
      return blobAt(repository, base, file) !== undefined;
    } catch {
      return false;
    }
  };
  const writer = new Writer(desk, check, isFile);
  const habits = habitsLines(toHabitsInfo(readHabits(repository, base), undefined), repository);
  const first = await writer.write(writerPrompt(readRole('writer'), { issue, talk, habits, protects: project.protected ?? [] }));
  if (!('changed' in first)) return first;

  // Daqui em diante há um ticket que vale, e nada do que falhe o perde.
  const unfinished = (why: string): Result => ({ text: first.text, notes: [`aviso: a segunda leitura não terminou: ${why}`] });
  desk.stage('segunda leitura');
  const read = await desk.ask('reader', readerPrompt(readRole('reader'), issue, talk, first.text), randomUUID(), false);
  if (read.kind !== 'verdict') return unfinished(explain(read));
  const wrong = read.wrong!;
  if (wrong.length === 0) return { text: first.text, notes: ['a segunda leitura não achou um conserto errado que passe em todos os casos'] };
  const second = await writer.write(wrongPrompt(wrong));
  // Uma dúvida ou uma recomendação que nasce na segunda leitura não grava ticket, como a de antes dela.
  if ('question' in second || 'advice' in second) return second;
  const isKept = !('changed' in second);
  const changes = isKept ? [] : second.changed;
  const isSame = !isKept && second.text === first.text;
  const notes = [
    `a segunda leitura achou ${wrong.length === 1 ? 'um conserto errado que passaria' : `${wrong.length} consertos errados que passariam`} em todos os casos:`,
    ...fixLines(wrong.map(({ fix, passes }, i) => ({
      fix, passes, changed: `${isKept || isSame ? 'nada' : oneLine(changes[i] ?? '') || 'quem escreveu não disse'}${isSame && (changes[i] ?? '') !== '' ? `; quem escreveu diz: ${oneLine(changes[i]!)}` : ''}`,
    }))),
  ];
  if (!isKept) return { text: second.text, notes };
  const why = 'problem' in second ? second.problem : `o ticket corrigido não passou na conferência (${second.errors.map(oneLine).join('; ')})`;
  return { text: first.text, notes: [...notes, `aviso: a segunda leitura não terminou: ${why}; ficou o ticket de antes dela`] };
}

/** Grava sem nunca tocar num arquivo que já existe: se o nome foi ocupado, tenta o seguinte. */
function saveNew(dir: string, key: string, text: string, kind: 'ticket' | 'draft'): string {
  for (let copy = 1; ; copy++) {
    const files = filesOf(dir, key, copy);
    try {
      fs.writeFileSync(files[kind], text, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    // O arquivo que ocupou o nome é da pessoa, e o preparo não é dele.
    if (copy > 1) fs.renameSync(filesOf(dir, key).memo, files.memo);
    return files[kind];
  }
}
