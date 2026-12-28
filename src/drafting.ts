import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { measure } from './agent.ts';
import { type AgentOutcome, agentArgs, readOutcome, runClaude, type Worker } from './claude.ts';
import { findProject } from './configured.ts';
import { errorsPrompt, type Issue, readerPrompt, renderTicket, type Talk, writerPrompt, wrongPrompt } from './draft.ts';
import { oneLine, Refused, shellWord } from './errors.ts';
import { approvalStep, type Flow, isRecord, offersShort, type Project } from './flow.ts';
import { habitsLines, toHabitsInfo } from './habits-report.ts';
import { checkTicket, loadProject, suggest } from './intake.ts';
import { findIssue, readIssue } from './issue.ts';
import type { Prepared } from './journal.ts';
import { findProgram } from './preflight.ts';
import { readHabits, readPrefixes } from './repository.ts';
import { readRole } from './roles.ts';
import type { RuntimePlan } from './runtime.ts';
import { programBox, writeBoxFiles } from './sandbox.ts';
import { suggestionLine } from './short-path.ts';
import { runDir, type RunDir } from './store.ts';
import { duration } from './times.ts';
import { discard, exportTree, onCopy, openStore, treeOf } from './worktree.ts';

/** Quantas vezes um ticket que não passa na conferência volta a quem o escreveu. */
const MAX_RETURNS = 2;

type TicketPlan = NonNullable<RuntimePlan['ticket']>;
type Say = (line: string) => void;
/** O que fica ao lado do ticket entre uma chamada e outra: o que já custou, e a conversa com a pessoa. */
type Memo = { prepared: Prepared; talk: Talk };

const money = (usd: number): string => usd.toFixed(2).replace('.', ',');

/** Os arquivos de uma issue, na pasta `tickets` ao lado do projeto. */
function filesOf(dir: string, key: string, copy = 1) {
  const base = path.join(dir, copy === 1 ? key : `${key}-${copy}`);
  return { ticket: `${base}.md`, draft: `${base}.rascunho.md`, memo: `${base}.preparo.json` };
}

function readMemo(file: string): Memo {
  if (!fs.existsSync(file)) return { prepared: { seconds: 0, usd: 0 }, talk: [] };
  try {
    const { prepared, talk } = JSON.parse(fs.readFileSync(file, 'utf8')) as Memo;
    const isAmount = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const isText = (value: unknown): boolean => value === undefined || typeof value === 'string';
    if (!isAmount(prepared.seconds) || !isAmount(prepared.usd) || !talk.every((turn) => isRecord(turn) && isText(turn.question) && isText(turn.answer))) throw new Error('formato');
    return { prepared: { seconds: prepared.seconds, usd: prepared.usd }, talk };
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
  readonly #plan: TicketPlan;
  readonly #login: string;
  readonly #started = performance.now();
  readonly #counted = new Map<string, number>();
  #calls = 0;
  #isCancelled = false;

  constructor(run: RunDir, project: Project, base: string, plan: TicketPlan, login: string) {
    this.run = run;
    this.#plan = plan;
    this.#login = login;
    for (const dir of [run.logs, run.sessions]) fs.mkdirSync(dir, { recursive: true });
    writeBoxFiles(run.box);
    onCopy(() => exportTree(openStore(run, project), treeOf(project.repository, base), run.desk));
    // O `bwrap` cobre este nome, e não consegue criá-lo numa pasta que é só para leitura.
    fs.writeFileSync(path.join(run.desk, '.git'), '');
    process.once('SIGINT', () => (this.#isCancelled = true));
  }

  /** Segundos desde o começo, e não só os dos modelos: é o que a pessoa espera. */
  seconds(): number {
    return (performance.now() - this.#started) / 1000;
  }

  async ask(worker: 'writer' | 'reader', prompt: string, session: string, resume: boolean): Promise<AgentOutcome> {
    const { limits, [worker]: { model, effort } } = this.#plan;
    const left = { usd: Number((limits.usd - this.spent.usd).toFixed(4)), seconds: limits.minutes * 60 - this.seconds() };
    if (left.usd <= 0) return { kind: 'paused', reason: 'cost_limit', detail: 'o gasto chegou ao teto' };
    if (left.seconds <= 0) return { kind: 'paused', reason: 'time_limit', detail: 'o tempo chegou ao teto' };
    const program = findProgram();
    if (program === undefined) return { kind: 'failed', reason: 'agent_broken', detail: 'o programa claude não está mais no PATH' };
    const { run } = this;
    const seq = ++this.#calls;
    const finished = await runClaude({
      box: programBox({ boxDir: run.box, program, login: this.#login, sessions: run.sessions, work: { dir: run.desk, locked: [] } }),
      args: agentArgs({ worker: worker satisfies Worker, model, effort, usd: left.usd, session, resume }), prompt, worker,
      streamPath: run.stream(seq, worker), logPath: run.log(seq, worker), lockPath: run.lock, cwd: run.dir, seconds: left.seconds, isCancelled: () => this.#isCancelled,
    });
    const usage = measure(finished, this.#counted.get(session) ?? 0);
    if (usage === undefined) this.spent.isWhole = false;
    else {
      this.#counted.set(session, usage.session_usd ?? 0);
      this.spent.usd += usage.usd;
    }
    return readOutcome(finished, worker);
  }
}

/** Por que a conversa parou sem um ticket. */
type Halt = { problem: string };
type Written = { text: string; changed: string[] } | { text: string; errors: string[] } | { question: string } | Halt;

const explain = (outcome: AgentOutcome): string => (outcome.kind === 'cancelled' ? 'você interrompeu' : outcome.kind === 'verdict' ? '' : oneLine(outcome.detail));

/** Uma conversa com quem escreve: um ticket que não passa volta a ele, até o limite, que vale para a conversa inteira. */
class Writer {
  readonly #desk: Desk;
  readonly #check: (text: string) => Promise<string[]>;
  readonly #session = randomUUID();
  #returns = 0;
  #isOpen = false;

  constructor(desk: Desk, check: (text: string) => Promise<string[]>) {
    this.#desk = desk;
    this.#check = check;
  }

  async write(prompt: string): Promise<Written> {
    let last: { text: string; errors: string[] } | undefined;
    for (let next = prompt; ;) {
      const outcome = await this.#desk.ask('writer', next, this.#session, this.#isOpen);
      this.#isOpen = true;
      if (outcome.kind !== 'verdict') return last === undefined ? { problem: explain(outcome) } : { ...last, errors: [...last.errors, `parou antes de corrigir: ${explain(outcome)}`] };
      if (outcome.question !== undefined) return { question: outcome.question };
      const text = renderTicket(outcome.draft!);
      const errors = await this.#check(text);
      if (errors.length === 0) return { text, changed: outcome.changed! };
      last = { text, errors };
      if (this.#returns++ >= MAX_RETURNS) return last;
      next = errorsPrompt(errors, text);
    }
  }
}

/** Da issue ao ticket conferido. É o único comando que gasta antes da aprovação, e nunca começa uma execução. */
export async function draftTicket(given: string, issueGiven: string, text: string | undefined, say: Say): Promise<void> {
  const projectPath = findProject(given);
  const { project, flow, work: { base, runtime } } = await loadProject(projectPath);
  if (approvalStep(flow) === undefined || base === undefined || runtime === undefined) throw new Refused('para escrever um ticket, o fluxo precisa ter aprovação do ticket e um passo agent');
  const { ticket: plan, login } = runtime;
  if (plan === undefined) throw new Refused(`falta o campo ticket em ${project.runtime}: quem escreve (writer), quem lê (reader) e o teto (limits)`);

  const ref = findIssue(issueGiven, project.repository);
  const dir = path.join(path.dirname(path.resolve(projectPath)), 'tickets');
  const files = filesOf(dir, ref.key);
  const command = (word: string): string => `ovenbird ticket ${shellWord(given)} ${shellWord(issueGiven)} ${word}`;
  if (fs.existsSync(files.ticket)) throw new Refused(`já há um ticket desta issue: ${files.ticket}`, `para começar por ele: ovenbird run ${shellWord(given)} ${shellWord(files.ticket)}`, 'para escrever outro, tire esse arquivo do lugar');
  if (fs.existsSync(files.draft)) throw new Refused(`já há um rascunho desta issue: ${files.draft}`, 'corrija e use esse arquivo, ou tire-o do lugar para escrever outro');
  const memo = readMemo(files.memo);
  const pending = memo.talk.at(-1);
  const isPending = pending?.question !== undefined && pending.answer === undefined;
  if (text !== undefined && text.trim() === '') throw new Refused('a resposta está vazia');
  if (isPending && text === undefined) throw new Refused(`falta responder: ${oneLine(pending.question!)}`, `para responder: ${command('"<resposta>"')}`);
  if (isPending) pending.answer = text!;
  else if (text !== undefined) memo.talk.push({ answer: text });

  const issue = readIssue(ref, project.repository);
  if (issue.closed) say(`aviso: a ${issue.name} está fechada`);
  if (issue.dropped > 0) say(`aviso: a ${issue.name} é grande demais, e os ${issue.dropped} comentários mais antigos ficaram de fora`);
  say(`teto: US$ ${money(plan.limits.usd)} e ${plan.limits.minutes} min`);

  const root = path.join(os.homedir(), '.local', 'state', 'ovenbird', 'tickets');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { recursive: true });
  const run = runDir(fs.mkdtempSync(path.join(root, `${ref.key}-`)));
  const desk = new Desk(run, project, base, plan, login!);
  let result: Result;
  try {
    result = await converse(desk, { project, flow, base, issue, talk: memo.talk });
  } finally {
    // As conversas ficam, como as de uma execução. A cópia do projeto não.
    for (const extra of [run.desk, run.objects, run.box]) discard(extra);
    memo.prepared = { seconds: Math.round(memo.prepared.seconds + desk.seconds()), usd: Number((memo.prepared.usd + desk.spent.usd).toFixed(4)) };
    saveMemo(files.memo, memo);
  }
  const cost = `preparo: ${desk.spent.isWhole ? '' : 'ao menos '}US$ ${money(desk.spent.usd)} em ${duration(desk.seconds())}`;
  if ('question' in result) {
    saveMemo(files.memo, { ...memo, talk: [...memo.talk, { question: result.question }] });
    say(cost);
    throw new Refused(`dúvida: ${oneLine(result.question)}`, 'nenhum ticket foi gravado', `para responder: ${command('"<resposta>"')}`);
  }
  if ('problem' in result) {
    say(cost);
    throw new Refused(`nenhum ticket foi gravado: ${result.problem}`, `a conversa está em ${run.dir}`);
  }
  if ('errors' in result) {
    const saved = saveNew(dir, ref.key, result.text, memo, 'draft');
    say(cost);
    throw new Refused(...result.errors, `o ticket não passou na conferência, e ficou em ${saved}`, `corrija o arquivo e confira: ovenbird check ${shellWord(given)} ${shellWord(saved)}`);
  }
  for (const line of result.notes) say(line);
  const saved = saveNew(dir, ref.key, result.text, memo, 'ticket');
  if (saved !== files.ticket) say(`aviso: ${files.ticket} apareceu enquanto este ticket era escrito, e não foi tocado`);
  say(`ticket gravado em ${saved}`);
  if (offersShort(flow)) say(suggestionLine(suggest(project.repository, base, result.text)));
  say(cost);
  say(`para começar: ovenbird run ${shellWord(given)} ${shellWord(saved)}`);
}

type Result = { text: string; notes: string[] } | { text: string; errors: string[] } | { question: string } | Halt;
type Subject = { project: Project; flow: Flow; base: string; issue: Issue; talk: Talk };

async function converse(desk: Desk, { project, flow, base, issue, talk }: Subject): Promise<Result> {
  const { repository } = project;
  const prefixes = readPrefixes(repository, base);
  const check = async (text: string): Promise<string[]> => {
    try {
      await checkTicket(text, 1, repository, flow, base, prefixes, true);
      return [];
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return error.message.split('\n');
    }
  };
  const writer = new Writer(desk, check);
  const habits = habitsLines(toHabitsInfo(readHabits(repository, base), undefined), repository);
  const first = await writer.write(writerPrompt(readRole('writer'), { issue, talk, habits, protects: project.protected ?? [] }));
  if (!('changed' in first)) return first;

  // Daqui em diante há um ticket que vale, e nada do que falhe o perde.
  const unfinished = (why: string): Result => ({ text: first.text, notes: [`aviso: a segunda leitura não terminou: ${why}`] });
  const read = await desk.ask('reader', readerPrompt(readRole('reader'), issue, talk, first.text), randomUUID(), false);
  if (read.kind !== 'verdict') return unfinished(explain(read));
  const wrong = read.wrong!;
  if (wrong.length === 0) return { text: first.text, notes: ['a segunda leitura não achou um conserto errado que passe em todos os casos'] };
  const second = await writer.write(wrongPrompt(wrong));
  if ('question' in second) return second;
  const isKept = !('changed' in second);
  const changes = isKept ? [] : second.changed;
  const isSame = !isKept && second.text === first.text;
  const notes = [
    `a segunda leitura achou ${wrong.length === 1 ? 'um conserto errado que passaria' : `${wrong.length} consertos errados que passariam`} em todos os casos:`,
    ...wrong.flatMap(({ fix, passes }, i) => [
      `${i + 1}. ${oneLine(fix)}`, `   passaria porque: ${oneLine(passes)}`,
      `   o que mudou: ${isKept || isSame ? 'nada' : oneLine(changes[i] ?? '') || 'quem escreveu não disse'}${isSame && (changes[i] ?? '') !== '' ? `; quem escreveu diz: ${oneLine(changes[i]!)}` : ''}`,
    ]),
  ];
  if (!isKept) return { text: second.text, notes };
  const why = 'problem' in second ? second.problem : `o ticket corrigido não passou na conferência (${second.errors.map(oneLine).join('; ')})`;
  return { text: first.text, notes: [...notes, `aviso: a segunda leitura não terminou: ${why}; ficou o ticket de antes dela`] };
}

/** Grava sem nunca tocar num arquivo que já existe: se o nome foi ocupado, tenta o seguinte. */
function saveNew(dir: string, key: string, text: string, memo: Memo, kind: 'ticket' | 'draft'): string {
  for (let copy = 1; ; copy++) {
    const files = filesOf(dir, key, copy);
    try {
      fs.writeFileSync(files[kind], text, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    if (copy > 1) saveMemo(files.memo, memo);
    return files[kind];
  }
}
