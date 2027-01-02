import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  type AgentOutcome, agentArgs, answerTool, type Finished, hasSession, PROBE_PROMPT, probeArgs, readLines, readOutcome, readStream, type Reviewed, runClaude, writes,
} from './claude.ts';
import { programBox } from './claude-box.ts';
import { serveCommands } from './commands.ts';
import { openExit } from './exit.ts';
import { afterTurn, callUsage, emptyTurn, lastRefusal, leftAfter, type OpencodeOutcome, opencodeArgs, outcomeOnDisk, outputUnread, readPiece, resumeTalk, spentTold, sumUsage, talkId, turnOutcome, type Turn } from './opencode.ts';
import { type CallResult, runOpencode } from './opencode-call.ts';
import { oneLine } from './errors.ts';
import { findingProblem, judgeAgain, judgeFinding, judgeReview } from './findings.ts';
import { type AgentStep, deliverStep, type Flow, isProve, offersShort, own, type Project, proveStep, timeoutSeconds, type ProveStep } from './flow.ts';
import { deliveryLanguage, pickRules, type TreeFile } from './habits.ts';
import { describeShape } from './habits-report.ts';
import type { EventBody, Journal, Pause, Usage } from './journal.ts';
import { openLog } from './log.ts';
import { activeStop, isPlanLimit, isRetry, type PlanStop, quotaStop, type QuotaStop, readPlanFacts, readQuotaFacts } from './plan-limit.ts';
import { findProgram } from './preflight.ts';
import { PROOF_DIR } from './paths.ts';
import { proofProblems, REVIEW_DIR } from './proof.ts';
import type { CaseProgram, Finding, Proof, ReviewResult } from './results.ts';
import { type Briefing, opencodePrompt, writeContinue, writePrompt, writeReturn } from './prompt.ts';
import { alteredFile, type Bench, Cancelled, evidenceName, keepFiles, layFiles, runAnswer } from './prover.ts';
import { chooseTalk, type Piece, talkInQuestion, type Talk } from './planner-talk.ts';
import { takeStepSlot } from './slots.ts';
import { describeOldProof, describeProof, describeResults, failedOutputs, findingPrograms } from './handoff.ts';
import { checkQuotes, readHabits, readTree } from './repository.ts';
import { BrokenRoles, type Instructions, readInstructions } from './roles.ts';
import { type ClaudeRuntime, claudeModels, type OpencodeRuntime } from './programs.ts';
import { balance, grantedLimits, type Role, roleRuntime, rolesInUse, type RuntimePlan } from './runtime.ts';
import { briefOthers, judgePointed, type Pointed } from './others.ts';
import { newRules, returnable } from './rules.ts';
import { commandBox, type Mounted, opencodeBox, writeBoxFiles } from './sandbox.ts';
import { type Action, computeState, FORBIDDEN_NOTES, type RunState, stalledTree, visitsLeft } from './state.ts';
import type { RunDir } from './store.ts';
import { readTicket, type Ticket } from './ticket.ts';
import {
  baseTree, BrokenCopy, changedAlong, changedNames, clean, type Copy, diffSummary, discard, exportTree, freeze, ignoredFiles, isWhole, lockedPaths, onCopy, openStore, readDiff, saveTree, snapshot, treeOf, undoProtected,
} from './worktree.ts';

export type AgentWork = {
  run: RunDir;
  flow: Flow;
  journal: Journal;
  project: Project;
  runtime: RuntimePlan;
  /** A cópia de trabalho. O testador não a recebe: ele não pode ver o que já foi mudado. */
  copy?: Copy;
  ticket: string;
  approved: Ticket & { found: Record<string, string> };
};

/** O papel no caminho, com o programa que o chama. Só quem implementa pode usar o opencode: outro papel com ele é defeito do Ovenbird. */
function chosenRuntime(runtime: RuntimePlan, role: Role, path: RunState['path']): ClaudeRuntime | OpencodeRuntime {
  const chosen = roleRuntime(runtime, role, path)! as ClaudeRuntime | OpencodeRuntime;
  if (chosen.program === 'opencode' && role !== 'implementer') throw new Error(`defeito do Ovenbird: o papel ${role} usa o opencode, e só quem implementa pode usá-lo`);
  return chosen;
}

/**
 * Roda um passo `agent` e grava o resultado. Se foi cancelado, não grava nada e devolve o gasto,
 * para quem encerra a execução.
 */
export async function runAgent(work: AgentWork, state: RunState, step: AgentStep, action: Action & { do: 'run' }): Promise<Usage | undefined> {
  const { run, journal, runtime } = work;
  const worker = step.role as Role;
  const chosen = chosenRuntime(runtime, worker, state.path);
  const { model } = chosen;
  // O Claude Code continua a conversa dele com `--resume`. O opencode lê a saída antiga logo abaixo, em `readOpencodeTalk`.
  const session = action.interrupted && chosen.program === 'claude-code' ? state.session : undefined;
  const counted = session === undefined ? 0 : (state.sessions.get(session) ?? 0);

  let rejected = state.rejected;
  if (session !== undefined) {
    const stream = { ...readStream(run.stream(state.startedSeq!, action.step)), overage: false };
    const answered = readOutcome({ stream, seconds: 0, problem: '' }, worker);
    // Uma resposta recusada também pode ter ficado só no disco. E a recusa anterior já não vale, se o agente voltou a falar.
    if (answered.kind === 'failed' && answered.reason === 'invalid_verdict') rejected ??= answered.detail;
    else if (stream.models.length === 0) rejected ??= state.untold;
    // Um condutor pode ter morrido depois de o programa responder: a resposta já foi paga, e está no disco.
    if (state.unread && answered.kind === 'verdict') {
      const seconds = state.open ? secondsOnDisk(run, state, action.step) : 0;
      const usage = measure({ stream, seconds, problem: '' }, counted);
      // Um trecho já contado não pode somar os ciclos de novo.
      if (usage !== undefined && !state.open) usage.cycles = 0;
      return conclude(work, state, action.step, worker, session, answered, usage, state.tree ?? '', state.startedSeq!);
    }
  }
  // Os trechos anteriores da conversa do opencode: a que continua leva o id deles, e o texto curto. `before` é vazio numa conversa nova.
  let before: Turn[] = [];
  if (chosen.program === 'opencode') {
    const { turns, last } = action.interrupted ? readOpencodeTalk(work, state) : { turns: [], last: [] };
    // `state.unread` cai em qualquer `failed` que não seja da cópia ou da prova, também nos que o condutor grava sem ter lido a
    // saída: por isso a saída conta como não lida enquanto nenhum evento disse o gasto dela.
    const resumed = resumeTalk({ turns, kept: hasOpencodeData(run.opencode), unread: action.interrupted && (state.unread || outputUnread(journal.events, state.startedSeq!)) });
    if (resumed.how === 'answered') {
      const answered = outcomeOnDisk(resumed.turn);
      // A resposta já paga, no disco: o gasto dela é o de suas chamadas, e o tempo é o da última escrita. Lida antes, conta zero.
      if (answered.kind === 'verdict') {
        // O gasto é o das chamadas desta saída; se um evento já o disse, conta zero. `state.open` não serve para isso: uma parada
        // antes de ler a resposta também o fecha, e a resposta ainda não tinha sido paga no total.
        const spent = sumUsage(last.map((turn) => callUsage({ turn, seconds: 0 }, model)));
        const usage: Usage = spentTold(journal.events, state.startedSeq!)
          ? { ...spent, usd: 0, seconds: 0, cycles: 0 }
          : { ...spent, seconds: Number(secondsOnDisk(run, state, action.step).toFixed(1)) };
        return conclude(work, state, action.step, worker, state.session!, answered, usage, state.tree ?? '', state.startedSeq!);
      }
    }
    if (resumed.how === 'go_on') before = turns;
    rejected = lastRefusal(turns, state.rejected ?? (last.some((turn) => turn.spoke) ? undefined : state.untold));
  }

  const altered = state.proof === undefined ? undefined : alteredFile(run.proof(state.proof.proof.number), state.proof.proof.files);
  if (altered !== undefined) {
    recordStop(journal, action.step, { kind: 'failed', reason: 'proof_altered', detail: altered }, undefined);
    return undefined;
  }
  // Decidido no começo da visita: o `resume` da pessoa vale para as duas conferências dela, antes de qualquer `step_started`.
  const retrying = isRetry(work.flow, journal.events);
  // Antes de chamar um modelo, o limite do plano que acabou em outra execução da mesma família e do mesmo login para este,
  // ou, no opencode, a cota gratuita que acabou para este modelo em qualquer execução.
  const elsewhere = chosen.program === 'opencode' ? quotaElsewhere(work, retrying, model) : limitElsewhere(work, retrying)(model);
  if (elsewhere !== undefined) {
    recordStop(journal, action.step, elsewhere, undefined, model);
    return undefined;
  }
  // O que já foi confirmado é visto de novo antes de pagar outra revisão. Numa conversa retomada, isso já aconteceu.
  if (worker === 'reviewer' && session === undefined && state.confirmed.length > 0 && (await recheck(work, state, action)) !== 'fixed') return undefined;
  let instructions: Instructions;
  try {
    instructions = readInstructions(run.roles, worker, state.path === 'short');
  } catch (error) {
    if (!(error instanceof BrokenRoles)) throw error;
    recordStop(journal, action.step, { kind: 'failed', reason: 'roles_broken', detail: error.message.replaceAll('\n', '; ') }, undefined);
    return undefined;
  }
  const left = balance(runtime, state);
  let spentOut = limitReached(runtime, state, left);
  if (spentOut !== undefined) {
    recordStop(journal, action.step, spentOut, undefined);
    return undefined;
  }
  writeBoxFiles(run.box);
  fs.mkdirSync(run.sessions, { recursive: true });
  // A vaga de agente vale do pedido mínimo até o modelo terminar. Ela é devolvida antes de `conclude`, que pode pedir a de prova: quem espera uma vaga não ocupa outra.
  const release = await takeStepSlot(run, journal, action.step, 'agent');
  if (release === undefined) return undefined;
  try {
    // Quem esperou a vaga confere outra vez: o limite, ou a cota do opencode, pode ter acabado na espera.
    const stoppedFor = limitElsewhere(work, retrying);
    const stopped = chosen.program === 'opencode' ? quotaElsewhere(work, retrying, model) : stoppedFor(model);
    if (stopped !== undefined) {
      release();
      recordStop(journal, action.step, stopped, undefined, model);
      return undefined;
    }
    let probes: Usage | undefined;
    // Só os modelos do Claude Code são pedidos antes do primeiro agente, e um que o limite de outra execução ainda barra não é pedido.
    const toProbe = state.probed ? [] : claudeModels(runtime, rolesInUse(work.flow, work.project), offersShort(work.flow)).filter((one) => stoppedFor(one) === undefined);
    if (toProbe.length > 0) {
      const { outcome, usage, model: failed } = await probeModels(work, action.step, state, left, toProbe);
      if (outcome.kind === 'cancelled') return usage;
      if (outcome.kind !== 'verdict') {
        recordStop(journal, action.step, outcome.kind === 'failed' ? { ...outcome, reason: 'agent_unavailable' } : outcome, usage, failed);
        return undefined;
      }
      probes = usage;
      left.usd = Math.max(0, Number((left.usd - usage.usd).toFixed(4)));
      left.seconds = Math.max(0, left.seconds - usage.seconds);
      spentOut = limitReached(runtime, state, left);
      if (spentOut !== undefined) {
        recordStop(journal, action.step, spentOut, usage);
        return undefined;
      }
    }
    // Decidido com a vaga na mão e depois do pedido mínimo: a espera pela vaga conta nos 55 minutos da conversa.
    // Uma conversa do opencode que continua tem trechos antes: ela segue com a chave do passo, e o id do opencode sai deles.
    let talk: Talk = worker === 'planner' ? plannerTalk(work, state)
      : before.length > 0 ? { how: 'go_on', session: state.session!, counted: 0 }
        : session !== undefined && hasSession(run.sessions, session) ? { how: 'go_on', session, counted } : { how: 'new' };
    const returned = talk.how === 'continue' ? listChanged(work.copy!, talk.trees) : undefined;
    if (talk.how === 'continue' && returned === undefined) talk = { how: 'new' };
    // Quem abre outra conversa lê o que mudou até a árvore do começo da visita; se ela não pode mais ser lida, vale a pasta como está agora, e a execução não para.
    const lostTree = talk.how === 'new' && worker === 'planner' && action.interrupted && state.tree !== undefined && !onCopy(() => isWhole(work.copy!, state.tree!));
    // A lista é tirada antes de `prepareFolder`, porque `takeTree` apaga o lugar da prova, e `prepareFolder` o cria de novo: sem ele, a caixa não abre.
    // Uma visita retomada continua com a árvore do começo dela: é contra essa que "não mudou nada" é medido.
    // Uma chamada que travou e tenta de novo parte da `tree` dela, como uma visita retomada; as outras visitas começam da pasta.
    const from = action.interrupted && !lostTree ? state.tree : stalledTree(state, action.step);
    const { tree, mounted } = onCopy(() => prepareFolder(work, state, worker, from, session !== undefined, returned?.tree));
    const socket = path.join(run.box, 'run.sock');
    const exitSocket = path.join(run.box, 'exit.sock');
    const box = chosen.program === 'opencode'
      ? openOpencode(run, mounted, exitSocket, socket)
      : openProgram(work, { work: mounted, ...(writes(worker) ? { writable: true, socket } : {}) });
    if (typeof box === 'string') {
      recordStop(journal, action.step, { kind: 'failed', reason: 'agent_broken', detail: box }, probes);
      return undefined;
    }
    // O id da conversa é do Ovenbird: o opencode nunca o recebe.
    const id = talk.how === 'new' ? randomUUID() : talk.session;
    // Montado uma vez, antes do texto: o lembrete do opencode usa o mesmo, e não lê a cópia de novo (um erro ali perderia o gasto das chamadas).
    const briefing: Briefing | undefined = talk.how === 'go_on' ? undefined : {
      lost: action.interrupted || state.unfinished.has(action.step), worker, ticket: work.ticket, answers: state.answers, checks: work.project.checks ?? [],
      ...(rejected === undefined ? {} : { rejected }),
      ...onCopy(() => ({ ...briefRepository(work, state, worker), ...brief(work, state, worker, action.step, returned?.tree ?? tree), ...(worker === 'reviewer' ? {} : briefOthers(run, work.flow, work.project, state)) })),
    };
    const text = briefing === undefined ? writeContinue(instructions, rejected)
      : returned !== undefined ? writeReturn(instructions, briefing, returned.changed) : writePrompt(instructions, briefing);
    const { seq } = journal.append({
      type: 'step_started', step: action.step, visit: action.visit, interrupted: action.interrupted, session: id,
      ...(tree === undefined ? {} : { tree }), ...withUsage(probes),
    });
    const { readonly = {}, tools = [] } = work.project;
    const commandsAt = {
      socketPath: socket, logPath: run.commandsLog(seq, action.step), lockPath: run.lock,
      box: () => commandBox({ boxDir: run.box, work: mounted, readonly, tools, ...(state.proof === undefined && worker !== 'tester' ? {} : { out: 'empty' as const }) }),
    };
    let usage: Usage | undefined;
    let outcome: OpencodeOutcome | Halted;
    if (chosen.program === 'opencode') {
      const talked = await talkToOpencode({
        run, runtime, state, left, model, instructions, before, briefing, text, box, mounted, socket, exit: exitSocket, seq, step: action.step, commands: commandsAt,
      });
      release();
      usage = talked.usage;
      outcome = talked.outcome;
    } else {
      const commands = writes(worker) ? await serveCommands(commandsAt) : undefined;
      const finished = await runClaude({
        box,
        args: agentArgs({ worker, model, effort: chosen.effort, usd: left.usd, session: id, resume: talk.how !== 'new' }),
        prompt: text,
        streamPath: run.stream(seq, action.step),
        logPath: run.log(seq, action.step),
        lockPath: run.lock,
        cwd: run.dir,
        seconds: left.seconds,
        isCancelled: () => fs.existsSync(run.cancel),
        worker,
        activeAt: commands?.activeAt,
      }).finally(() => commands?.close());
      release();
      usage = measure(finished, talk.how === 'new' ? 0 : talk.counted);
      outcome = readOutcome(finished, worker);
    }
    if (outcome.kind === 'cancelled') return usage;
    if (outcome.kind === 'verdict') return await conclude(work, state, action.step, worker, id, outcome, usage, tree ?? '', seq);
    recordStop(journal, action.step, outcome, usage, model);
    return undefined;
  } finally {
    release();
  }
}

/**
 * Quem pergunta se um modelo pode começar agora, pelas outras execuções do mesmo login. Com `retrying`, o `resume` da pessoa
 * tenta mesmo assim, e nada é lido. As execuções são lidas quando esta função é chamada, depois da vaga, se houve espera.
 */
function limitElsewhere({ run, runtime }: AgentWork, retrying: boolean): (model: string) => Halted | undefined {
  if (retrying) return () => undefined;
  const facts = readPlanFacts(runtime.login!);
  const now = new Date();
  return (model) => {
    const stop = activeStop(facts, model, now, run.id);
    return stop === undefined ? undefined : haltedBy(stop, 'o limite de uso do plano acabou');
  };
}

/**
 * Quem pergunta se a cota gratuita do opencode ainda barra `model`, nas outras execuções, de qualquer login. Com `retrying`,
 * o `resume` da pessoa tenta mesmo assim, e nada é lido.
 */
function quotaElsewhere({ run }: AgentWork, retrying: boolean, model: string): Halted | undefined {
  if (retrying) return undefined;
  const stop = quotaStop(readQuotaFacts(), model, new Date(), run.id);
  return stop === undefined ? undefined : haltedBy(stop, 'a cota gratuita do opencode acabou');
}

/** A pausa que uma parada de outra execução causa nesta: o motivo, a hora da volta, se houver, e a execução de onde veio. */
function haltedBy(stop: PlanStop | QuotaStop, what: string): Halted {
  return {
    kind: 'paused', reason: stop.reason, detail: `${what} na execução ${stop.run}`,
    ...(stop.resets_at === undefined ? {} : { resets_at: stop.resets_at }), from_run: stop.run,
  };
}

type Folder = {
  /** A árvore do começo da visita. O testador não tem uma: ele não mexe na cópia de trabalho. */
  tree?: string;
  mounted: Mounted;
};

/**
 * Decide se o planejador continua a conversa da última resposta dele, ou abre outra. Lê do disco o trecho de cada visita
 * dela. Um trecho que falta vira `undefined`: `readStream` devolveria um resumo vazio, que pareceria um modelo mudo.
 */
function plannerTalk({ run, journal }: AgentWork, state: RunState): Talk {
  const session = talkInQuestion(state);
  if (session === undefined) return { how: 'new' };
  const starts = state.talks.get(session) ?? [];
  const pieces = starts.map(({ seq }): Piece | undefined => {
    // O passo vem do `step_started` daquele trecho, e não do passo atual: um fluxo pode ter dois passos de planejador.
    const started = journal.events.find((event) => event.seq === seq);
    if (started?.type !== 'step_started') return undefined;
    const file = run.stream(seq, started.step);
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat === undefined ? undefined : { stream: readStream(file), wroteAt: stat.mtimeMs };
  });
  const talk = chooseTalk({ state, now: Date.now(), saved: hasSession(run.sessions, session), pieces });
  // Sem a árvore de um trecho, não há contra o que medir o que mudou: a lista ficaria pela metade.
  if (talk.how === 'continue' && starts.some(({ tree }) => tree === undefined)) return { how: 'new' };
  return talk;
}

/**
 * A lista do que mudou desde as árvores dos trechos, com a pasta como está agora. `undefined` se a pasta não pode ser lida:
 * quem chama abre outra conversa.
 */
function listChanged(copy: Copy, trees: readonly string[]): { tree: string; changed: string[] } | undefined {
  try {
    return onCopy(() => {
      const tree = takeTree(copy);
      return { tree, changed: changedAlong(copy, [...trees, tree]) };
    });
  } catch (error) {
    if (error instanceof BrokenCopy) return undefined;
    throw error;
  }
}

/**
 * A pasta de cada papel. O planejador e o implementador usam a cópia de trabalho, com a prova só para leitura. O testador
 * e o revisor ganham uma escrita do git: a dele, do commit de partida; a do revisor, do que a mudança entrega. Uma visita
 * retomada continua na pasta como estava. `from` é a árvore de onde a visita parte, quando não é a da pasta agora: a de uma
 * visita retomada, ou a de uma chamada que travou e tenta de novo. `taken` é a árvore que a lista de quem volta já tirou da pasta agora.
 */
function prepareFolder(work: AgentWork, state: RunState, worker: Role, from: string | undefined, talked: boolean, taken?: string): Folder {
  const { run, project, copy } = work;
  const proof = state.proof?.proof;
  const kept = talked && fs.existsSync(run.desk);
  if (worker === 'tester') {
    if (!kept) {
      exportTree(openStore(run, project), treeOf(project.repository, state.base!), run.desk);
      fs.mkdirSync(path.join(run.desk, PROOF_DIR));
      if (proof !== undefined) layFiles(run.proof(proof.number), proof.files, path.join(run.desk, PROOF_DIR));
    }
    return { mounted: { dir: run.desk, locked: [] } };
  }
  const visited = from;
  if (worker === 'reviewer') {
    const tree = visited ?? freeze(copy!);
    if (!kept) {
      exportTree(copy!, tree, run.desk);
      fs.mkdirSync(path.join(run.desk, REVIEW_DIR), { recursive: true });
      layFiles(run.proof(proof!.number), proof!.files, path.join(run.desk, PROOF_DIR));
    }
    return { tree, mounted: { dir: run.desk, locked: [] } };
  }
  const tree = visited ?? taken ?? takeTree(copy!);
  if (proof !== undefined) {
    // O `bwrap` não consegue criar o lugar da prova numa cópia que é só para leitura.
    const place = path.join(copy!.dir, PROOF_DIR);
    if (fs.lstatSync(place, { throwIfNoEntry: false })?.isDirectory() !== true) fs.rmSync(place, { force: true });
    fs.mkdirSync(place, { recursive: true });
  }
  return {
    tree,
    mounted: { dir: copy!.dir, locked: worker === 'implementer' ? lockedPaths(copy!) : [], ...(proof === undefined ? {} : { proof: run.proof(proof.number) }) },
  };
}

function takeTree(copy: Copy): string {
  clean(copy);
  return snapshot(copy);
}

/** O jeito do repositório, que é igual para todos os papéis. Só quem planeja lê a forma da entrega: é ele que diz que regra ela não segue. */
function briefRepository({ run, flow, project, ticket: text, approved }: AgentWork, state: RunState, worker: Role): Pick<Briefing, 'rules' | 'language' | 'delivery'> {
  const habits = readHabits(project.repository, state.base!);
  if (deliverStep(flow) === undefined) return { rules: habits.rules };
  const { promise } = readTicket(text);
  const planned = { run: run.id, kind: approved.kind, promise, ...(state.prefixes === undefined ? {} : { prefixes: state.prefixes }) };
  return { rules: habits.rules, language: deliveryLanguage(promise, habits.commits), ...(worker === 'planner' ? { delivery: describeShape(habits, planned) } : {}) };
}

/** O que cada papel recebe além do ticket e das respostas da pessoa. O que falta aqui é o que ele não pode saber. */
function brief(work: AgentWork, state: RunState, worker: Role, step: string, tree: string | undefined): Partial<Briefing> {
  const { run, project, copy, approved, flow } = work;
  const { proof, plan, lastWork, decisions } = state;
  if (worker === 'tester') {
    return {
      found: approved.found,
      // A dúvida que ele mesmo levantou: sem ela, a resposta da pessoa não diz a que responde.
      ...(lastWork?.result.step === step ? { lastWork } : {}),
      ...(proof === undefined ? {} : { oldProof: describeOldProof(run, approved, proof) }),
    };
  }
  const ruleDiff = tree === baseTree(copy!) ? undefined : diffRules(copy!, tree!, readTree(project.repository, state.base!));
  const changedRules = ruleDiff === undefined ? {} : { ruleDiff: { text: ruleDiff.text, cut: ruleDiff.cut } };
  if (worker === 'reviewer') return { ...changedRules, planRules: plan?.rules ?? [], diff: describeDiff(copy!, tree!), proof: describeProof(proof!.proof), results: describeResults(proof!) };
  // O que a prova mostrou no código antigo, quem planeja não precisa resolver.
  const review = lastWork !== undefined && isReview(flow, lastWork.result.step) ? (lastWork.result.data as { review?: ReviewResult }).review : undefined;
  const useful = lastWork !== undefined && lastWork.result.step !== proveStep(flow, 'old') ? lastWork : undefined;
  return {
    found: approved.found, protects: project.protected ?? [], decisions, ...changedRules,
    ...(plan === undefined ? {} : { plan }),
    ...(useful === undefined ? {} : { lastWork: useful }),
    ...(proof === undefined ? {} : { proof: describeProof(proof.proof) }),
    ...(proof !== undefined && useful?.result.step === proveStep(flow, 'new') ? { outputs: failedOutputs(run, approved, project, proof) } : {}),
    ...(review === undefined ? {} : { programs: findingPrograms(run, review.findings, state.confirmed, (number) => fileList(work, number)) }),
    ...(worker === 'planner' && tree !== baseTree(copy!) ? { diff: describeDiff(copy!, tree!) } : {}),
  };
}

/** Os programas da revisão rodam com o prazo da prova. */
function openBench({ run, project, flow, copy }: AgentWork): Bench {
  return { run, project, store: copy!, seconds: timeoutSeconds(own(flow.steps, proveStep(flow, 'new')!) as ProveStep) };
}

/**
 * Roda de novo os defeitos já confirmados. Se algum continua lá, responde por conta própria: nenhum modelo precisa
 * dizer outra vez o que o Ovenbird consegue ver.
 */
async function recheck(work: AgentWork, state: RunState, action: Action & { do: 'run' }): Promise<'fixed' | 'stopped'> {
  // A vaga de prova é pedida antes de `step_started`, e devolvida antes de `runAgent` pedir a de agente.
  const release = await takeStepSlot(work.run, work.journal, action.step, 'proof');
  if (release === undefined) return 'stopped';
  try {
    return await rechecking(work, state, action);
  } finally {
    release();
  }
}

async function rechecking(work: AgentWork, state: RunState, { step, visit, interrupted }: Action & { do: 'run' }): Promise<'fixed' | 'stopped'> {
  const { run, journal, copy } = work;
  const tree = onCopy(() => freeze(copy!));
  const { seq } = journal.append({ type: 'step_started', step, visit, interrupted, tree });
  const findings: Finding[] = [];
  try {
    for (const [i, { finding, number }] of state.confirmed.entries()) {
      const stage = layStage(work, state, number, fileList(work, number));
      if (typeof stage === 'object') {
        recordStop(journal, step, { kind: 'failed', reason: 'proof_altered', detail: stage.altered }, undefined);
        return 'stopped';
      }
      const evidence = run.evidence(seq, evidenceName('finding', i, finding.id));
      findings.push(judgeAgain(finding, await runAnswer(openBench(work), { command: finding.command, tree, proof: stage, evidence })));
    }
  } catch (error) {
    if (error instanceof Cancelled) return 'stopped';
    throw error;
  } finally {
    discard(run.stage);
  }
  const { verdict, ...rest } = judgeReview(findings);
  if (verdict === 'clean') return 'fixed';
  // O que só um modelo pode dizer continua sendo o da última revisão.
  const { notes = [], guards = [], rules, unread, returned } = (state.results.get(step)?.data as { review?: ReviewResult } | undefined)?.review ?? {};
  const review: ReviewResult = { ...(rules === undefined ? {} : { rules }), ...(unread === undefined ? {} : { unread }), ...(returned === undefined ? {} : { returned }), findings, notes, guards, evidence: path.relative(run.dir, run.evidence(seq)) };
  journal.append({ type: 'step_finished', step, verdict, ...rest, data: { review } });
  return 'stopped';
}

/** Só o condutor grava um `review` de verdade: um script da pessoa pode devolver um campo com esse nome. */
function isReview(flow: Flow, name: string): boolean {
  const step = own(flow.steps, name);
  return step?.kind === 'agent' && step.role === 'reviewer';
}

/** Os arquivos de uma revisão, como o evento dela os gravou. */
function fileList({ journal, flow }: AgentWork, number: number): Record<string, string> {
  for (const event of journal.events) {
    const review = event.type === 'step_finished' && isReview(flow, event.step) ? (event.data as { review?: ReviewResult } | undefined)?.review : undefined;
    if (review?.number === number) return review.files ?? {};
  }
  return {};
}

/** Junta a prova e os programas de uma revisão numa pasta, depois de conferir os dois. */
function layStage({ run }: AgentWork, { proof }: RunState, number: number, files: Record<string, string>): string | { altered: string } {
  const { number: current, files: proofFiles } = proof!.proof;
  const altered = alteredFile(run.proof(current), proofFiles) ?? alteredFile(run.findings(number), files);
  if (altered !== undefined) return { altered };
  discard(run.stage);
  fs.mkdirSync(run.stage);
  layFiles(run.proof(current), proofFiles, run.stage);
  layFiles(run.findings(number), files, run.stage);
  return run.stage;
}

/** Guarda os programas do revisor e roda cada um nos dois códigos: só o que o Ovenbird vê bloqueia. */
async function checkFindings(work: AgentWork, state: RunState, { findings, notes, guards, rules: given }: Reviewed, tree: string, seq: number, step: string, usage: Usage | undefined): Promise<{ verdict: string; summary: string; failure?: string; review: ReviewResult }> {
  const { run, journal, approved, project, copy } = work;
  const number = state.reviews + 1;
  const { files, problems } = onCopy(() => keepFiles(run.desk, 'review', run.findings(number)));
  const criteria = approved.criteria.map(({ id }) => id);
  const checks = findings.map((given) => findingProblem(given, criteria, files));
  // Só os achados que rodam programas pedem a vaga de prova. Sem nenhum, não há o que ocupar.
  const release = checks.some((problem) => problem === undefined) ? await takeStepSlot(run, journal, step, 'proof') : (): void => {};
  if (release === undefined) throw new Cancelled();
  const checked: Finding[] = [];
  try {
    const stage = layStage(work, state, number, files);
    if (typeof stage === 'object') throw new AlteredProof(stage.altered);
    const before = treeOf(project.repository, state.base!);
    for (const [i, given] of findings.entries()) {
      const id = `r${number}-${i + 1}`;
      const problem = checks[i];
      if (problem !== undefined) {
        checked.push({ ...given, id, confirmed: false, reason: problem });
        continue;
      }
      const evidence = (side: string): string => run.evidence(seq, evidenceName('finding', i, `${id}-${side}`));
      const now = await runAnswer(openBench(work), { command: given.command, tree, proof: stage, evidence: evidence('new') });
      const old = await runAnswer(openBench(work), { command: given.command, tree: before, proof: stage, evidence: evidence('old') });
      checked.push(judgeFinding(given, id, now, old));
    }
  } finally {
    discard(run.stage);
    release();
  }
  const lost = problems.map((problem) => `o Ovenbird não guardou tudo o que o revisor deixou: ${problem}`);
  const start = onCopy(() => readTree(project.repository, state.base!));
  const rules = newRules(onCopy(() => checkQuotes(project.repository, state.base!, given, start)), state.plan?.rules ?? []);
  const diff = onCopy(() => diffRules(copy!, tree, start));
  const returned = hasRoom(work, step, usage) ? returnable(rules) : [];
  // Sem defeito, a mudança estava pronta: o ajuste não pode levá-la embora.
  if (returned.length > 0 && !checked.some(({ confirmed }) => confirmed)) onCopy(() => saveTree(run, project, state.base!, state.proof!.now!.tree, run.proven));
  return {
    ...judgeReview(checked, returned), review: {
      number, findings: checked, notes: [...notes, ...lost], guards, files, evidence: path.relative(run.dir, run.evidence(seq)),
      ...(rules.length === 0 ? {} : { rules }), ...(diff?.cut === true ? { unread: diff.files } : {}), ...(returned.length === 0 ? {} : { returned: true as const }),
    },
  };
}

/** Quantas visitas cada papel precisa ter para uma regra voltar: o implementador pode errar uma vez no ajuste. */
const VISITS_TO_RETURN: Partial<Record<string, number>> = { planner: 1, implementer: 2, reviewer: 1 };

/**
 * Uma regra não seguida pode voltar ao planejador? Uma vez por versão do ticket, e só com sobra para o caminho inteiro: ela
 * nunca pode fazer uma mudança provada terminar no limite. `usage` é o gasto desta revisão, que nenhum evento contou ainda.
 */
function hasRoom({ flow, journal, runtime }: AgentWork, reviewing: string, usage: Usage | undefined): boolean {
  const state = computeState(flow, journal.events);
  // O que a pessoa aceitou sem prova valeu para este código, e mudar o código jogaria o aceite fora.
  if (state.returned === true || state.proof?.accepted !== undefined) return false;
  const back = own(flow.steps, own(flow.steps, reviewing)!.next.defect ?? '');
  if (back?.kind !== 'agent' || back.role !== 'planner') return false;
  const hasVisits = Object.entries(flow.steps).every(([name, step]) => {
    const needed = step.kind === 'agent' ? VISITS_TO_RETURN[step.role] : isProve(step) && step.prove === 'new' ? 1 : undefined;
    return needed === undefined || visitsLeft(flow, state, name) >= needed;
  });
  const { usd = Infinity, minutes = Infinity } = grantedLimits(runtime, state);
  const left = balance(runtime, state);
  return hasVisits && left.usd - (usage?.usd ?? 0) >= usd / 2 && left.seconds - (usage?.seconds ?? 0) >= minutes * 30;
}

/** O que a mudança fez nos arquivos de regra. Nada, se não mexeu em nenhum. */
function diffRules(copy: Copy, tree: string, start: readonly TreeFile[]): { files: string[]; text: string; cut: boolean } | undefined {
  const files = pickRules(changedNames(copy, tree), start, { readme: true });
  if (files.length === 0) return undefined;
  const text = readDiff(copy, tree, MAX_DIFF_BYTES, files);
  return { files, text: text ?? files.map((file) => `- ${file}`).join('\n'), cut: text === undefined };
}

/** A prova guardada mudou entre a conferência e o uso. */
class AlteredProof extends Error {}

/** A caixa do programa, ou por que ela não pode ser montada: o programa ou a pasta do login podem ter sumido desde o `run`. */
function openProgram({ run, runtime }: AgentWork, extra: Partial<Parameters<typeof programBox>[0]> = {}): string[] | string {
  const program = findProgram();
  if (program === undefined) return 'o programa claude não está mais no PATH';
  try {
    return programBox({ boxDir: run.box, program, login: runtime.login!, sessions: run.sessions, ...extra });
  } catch (error) {
    return `não consegui ler a pasta do login: ${(error as Error).message}`;
  }
}

/**
 * A caixa do opencode, ou por que ela não pode ser montada. A pasta `opencode/` da execução é a conversa dele, e a caixa a
 * monta; o socket da saída e o de comandos são do lado de fora, e quem os abre é `callOpencode`.
 */
function openOpencode(run: RunDir, mounted: Mounted, exit: string, socket: string): string[] | string {
  const program = findProgram('opencode');
  if (program === undefined) return 'o programa opencode não está mais no PATH';
  fs.mkdirSync(run.opencode, { recursive: true });
  return opencodeBox({ boxDir: run.box, program, data: run.opencode, exit, socket, work: mounted });
}

/** As opções do atendimento da ferramenta de comando, que o opencode e o Claude Code dividem. */
type CommandsAt = Omit<Parameters<typeof serveCommands>[0], 'answer'>;

/**
 * Uma chamada do opencode: abre o registro, o socket da saída e o da ferramenta de comando, roda o programa e fecha tudo
 * na ordem inversa. O registro fecha por último, depois da saída, para nada escrever num descritor já fechado. O
 * silêncio conta o último byte do provedor e o último comando do agente: comando rodando não é silêncio.
 */
async function callOpencode({ run, box, model, prompt, seconds, seq, step, exit: exitSocket, commands: at, session, reminder }: {
  run: RunDir; box: string[]; model: string; prompt: string; seconds: number; seq: number; step: string; exit: string; commands: CommandsAt;
  session?: string; reminder?: number;
}): Promise<CallResult> {
  const log = openLog(run.log(seq, step));
  try {
    const exit = await openExit({ socketPath: exitSocket, log });
    try {
      const commands = await serveCommands({ ...at, answer: answerTool('implementer') });
      try {
        return await runOpencode({
          box, args: opencodeArgs({ model, session }), prompt, streamPath: run.stream(seq, step), logPath: run.log(seq, step), lockPath: run.lock,
          cwd: run.dir, seconds, isCancelled: () => fs.existsSync(run.cancel), listed: commands.listed,
          heardAt: () => Math.max(exit.heardAt(), commands.activeAt()), session, reminder,
        });
      } finally {
        await commands.close();
      }
    } finally {
      await exit.close();
    }
  } finally {
    log.close();
  }
}

/**
 * A visita do opencode: chama o programa, e se ele termina sem uma resposta válida, continua a mesma conversa com um
 * lembrete, até `afterTurn` encerrar. Uma chamada com lembrete leva `--session` com o id da conversa; sem id, abre outra
 * com o texto inteiro e o aviso de que a conversa se perdeu. `before` são os trechos das aberturas anteriores de uma
 * visita que continua: só dão o id, e o gasto delas já foi contado. O gasto é a soma das chamadas desta abertura, e cada
 * uma só tem o tempo que sobrou depois das anteriores.
 */
async function talkToOpencode({ run, runtime, state, left, model, instructions, before, briefing, text, box, mounted, socket, exit, seq, step, commands }: {
  run: RunDir; runtime: RuntimePlan; state: RunState; left: { usd: number; seconds: number }; model: string; instructions: Instructions;
  before: Turn[]; briefing: Briefing | undefined; text: string; box: string[]; mounted: Mounted; socket: string; exit: string; seq: number; step: string; commands: CommandsAt;
}): Promise<{ usage: Usage; outcome: OpencodeOutcome | Halted }> {
  const turns: Turn[] = [];
  const spent: Usage[] = [];
  let current = box;
  let prompt = text;
  let seconds = left.seconds;
  let reminders = 0;
  let session: string | undefined = talkId(before);
  for (;;) {
    const called = await callOpencode({
      run, box: current, model, prompt: opencodePrompt(prompt), seconds, seq, step, exit, commands,
      ...(session === undefined ? {} : { session }),
      ...(reminders === 0 ? {} : { reminder: reminders }),
    });
    turns.push(called.turn);
    spent.push(callUsage(called, model));
    const usage = sumUsage(spent);
    const decided = afterTurn(turnOutcome({ ...called, model, run: run.id }), reminders);
    if ('end' in decided) return { usage, outcome: decided.end };
    // Um cancelamento pedido entre duas chamadas vale sem abrir o programa outra vez.
    if (fs.existsSync(run.cancel)) return { usage, outcome: { kind: 'cancelled' } };
    const rest = leftAfter(left, usage);
    const spentOut = limitReached(runtime, state, rest);
    if (spentOut !== undefined) return { usage, outcome: spentOut };
    seconds = rest.seconds;
    // A caixa é montada de novo: o agente pode ter trocado uma pasta por um link na chamada anterior, e a caixa que já abriu não confere isso.
    const reopened = openOpencode(run, mounted, exit, socket);
    if (typeof reopened === 'string') return { usage, outcome: { kind: 'failed', reason: 'agent_broken', detail: reopened } };
    current = reopened;
    reminders += 1;
    session = talkId([...before, ...turns]);
    prompt = session === undefined
      ? writePrompt(instructions, { ...briefing!, lost: true, rejected: decided.remind })
      : writeContinue(instructions, decided.remind);
  }
}

/**
 * Os trechos que o disco guarda da conversa do opencode: um por saída, de cada `step_started` com a chave do passo, do mais
 * velho ao mais novo. Uma saída que falta conta como vazia. `last` são os trechos da última saída, a da visita que parou.
 */
function readOpencodeTalk({ run, journal }: AgentWork, state: RunState): { turns: Turn[]; last: Turn[] } {
  const turns: Turn[] = [];
  let last: Turn[] = [];
  for (const event of journal.events) {
    if (event.type !== 'step_started' || state.session === undefined || event.session !== state.session) continue;
    const from = turns.length;
    turns.push(emptyTurn(talkId(turns)));
    const file = run.stream(event.seq, event.step);
    if (fs.existsSync(file)) readLines(file, turns, readPiece);
    last = turns.slice(from);
  }
  return { turns, last };
}

/**
 * Se a pasta `opencode/` da execução tem algo. Uma pasta que não se pode ler conta como vazia: a caixa a escreve e pode
 * tirar a permissão, e isso não pode derrubar o condutor. O opencode cria em silêncio uma conversa vazia se o id não existe.
 */
function hasOpencodeData(dir: string): boolean {
  try {
    return fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

/** Os segundos da visita, da abertura do passo até a última escrita da saída. Quem chama decide se a visita conta. */
function secondsOnDisk(run: RunDir, state: RunState, step: string): number {
  const file = fs.statSync(run.stream(state.startedSeq!, step));
  return Math.max(0, (file.mtimeMs - Date.parse(state.startedAt!)) / 1000);
}

/** Sem saldo, o passo nem começa: a visita e a conversa ficam para depois do `resume`. */
function limitReached(runtime: RuntimePlan, state: RunState, left: { usd: number; seconds: number }): Halted | undefined {
  const { usd, minutes } = grantedLimits(runtime, state);
  if (left.usd <= 0) {
    return { kind: 'paused', reason: 'cost_limit', detail: `os agentes já gastaram o limite de US$ ${usd}` };
  }
  if (left.seconds <= 0) {
    return { kind: 'paused', reason: 'time_limit', detail: `os agentes já usaram o limite de ${minutes} minutos` };
  }
  return undefined;
}

type Halted = { kind: 'paused'; reason: Pause; detail: string; resets_at?: string; model?: string; from_run?: string } | { kind: 'failed'; reason: string; detail: string };

/**
 * `model` é o modelo que ia ser chamado: só o gravam as pausas de limite do plano, que as outras execuções leem, e a da
 * cota gratuita, que diz qual modelo parou.
 */
function recordStop(journal: Journal, step: string, { kind, ...rest }: Halted, usage: Usage | undefined, model?: string): void {
  const named = kind === 'paused' && (isPlanLimit(rest.reason) || rest.reason === 'free_limit') && model !== undefined ? { model } : {};
  journal.append({ type: kind, step, ...rest, ...named, ...withUsage(usage) } as EventBody);
}

/**
 * Antes do primeiro agente, pergunta a cada modelo do fluxo se ele responde: um nome errado no implementador
 * precisa aparecer antes de o planejador gastar. Para no primeiro que não responde.
 */
async function probeModels(
  work: AgentWork, step: string, state: RunState, left: { usd: number; seconds: number }, models: readonly string[],
): Promise<{ outcome: AgentOutcome; usage: Usage; model?: string }> {
  const { run, journal, runtime } = work;
  const total: Usage = { usd: 0, seconds: 0, models: [] };
  let outcome: AgentOutcome = { kind: 'verdict', verdict: 'available', summary: '' };
  // Quem chama já tirou os modelos que o limite de outra execução impede, e não há lista vazia aqui.
  journal.append({ type: 'probing', step, models: [...models] });
  for (const model of models) {
    const rest = { usd: Number((left.usd - total.usd).toFixed(4)), seconds: left.seconds - total.seconds };
    const spentOut = limitReached(runtime, state, rest);
    if (spentOut !== undefined) return { outcome: spentOut as AgentOutcome, usage: total };
    const box = openProgram(work);
    if (typeof box === 'string') return { outcome: { kind: 'failed', reason: 'agent_broken', detail: box }, usage: total };
    const finished = await runClaude({
      box,
      args: probeArgs(model, rest.usd),
      prompt: PROBE_PROMPT,
      streamPath: run.probe(model, 'jsonl'),
      logPath: run.probe(model, 'log'),
      lockPath: run.lock,
      cwd: run.dir,
      seconds: rest.seconds,
      isCancelled: () => fs.existsSync(run.cancel),
      activeAt: undefined,
    });
    const usage = measure(finished, 0);
    if (usage === undefined) total.incomplete = true;
    total.usd = Number((total.usd + (usage?.usd ?? 0)).toFixed(6));
    total.seconds = Number((total.seconds + finished.seconds).toFixed(1));
    total.models.push(...finished.stream.models);
    outcome = readOutcome(finished);
    if (outcome.kind === 'verdict') continue;
    if (outcome.kind === 'failed') outcome = { ...outcome, detail: `o modelo ${model} não respondeu ao pedido mínimo: ${outcome.detail}` };
    return { outcome, usage: total, model };
  }
  return { outcome, usage: total };
}

const MAX_LISTED = 20;

/** Confere o que ficou na cópia, porque o relato do agente não prova nada. Desfaz o proibido e, se houve algum, o veredito vira `blocked`. */
function inspect(copy: Copy, notePath: string, session: string, outcome: AgentOutcome & { kind: 'verdict' }, before: string): AgentOutcome & { kind: 'verdict' } {
  const found = readNote(notePath, session);
  const note = (more: Partial<Forbidden>): void => {
    for (const key of ['planted', 'undone'] as const) found[key] = [...new Set([...found[key], ...(more[key] ?? [])])].sort();
    writeNote(notePath, found);
  };
  clean(copy, (planted) => note({ planted }));
  undoProtected(copy, (undone) => note({ undone }));
  const { planted, undone } = found;
  const ignored = ignoredFiles(copy);
  const notes = [outcome.summary];
  if (undone.length > 0) notes.push(`${FORBIDDEN_NOTES.undone}: ${undone.map(oneLine).join(', ')}`);
  if (planted.length > 0) notes.push(`${FORBIDDEN_NOTES.planted}: ${planted.map(oneLine).join(', ')}`);
  if (ignored.length > 0) {
    const more = ignored.length > MAX_LISTED ? ` e mais ${ignored.length - MAX_LISTED}` : '';
    notes.push(`o git ignora estes arquivos, que ficam fora da mudança: ${ignored.slice(0, MAX_LISTED).map(oneLine).join(', ')}${more}`);
  }
  const summary = notes.filter((note) => note !== '').join('\n');
  if (undone.length === 0 && planted.length === 0) {
    // "Terminei" sem ter mudado nada desde o começo da visita não é ter terminado.
    const idle = outcome.verdict === 'done' && snapshot(copy) === before;
    return { ...outcome, summary, ...(idle ? { verdict: 'no_change' } : {}) };
  }
  const { decisions } = outcome;
  return {
    kind: 'verdict', verdict: 'blocked', failure: undone.length > 0 ? 'protected_files' : 'nested_git', summary,
    ...(decisions === undefined ? {} : { decisions }),
  };
}

/** O que uma conversa deixou de proibido na cópia. */
type Forbidden = { session: string; planted: string[]; undone: string[] };

function readNote(file: string, session: string): Forbidden {
  const note = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Forbidden) : undefined;
  return note?.session === session ? note : { session, planted: [], undone: [] };
}

/** Grava inteira ou não grava: uma nota pela metade impediria a conferência de recomeçar. */
function writeNote(file: string, note: Forbidden): void {
  const draft = `${file}.new`;
  fs.writeFileSync(draft, JSON.stringify(note), { flush: true });
  fs.renameSync(draft, file);
}

/** Passando disso, o planejador recebe só a lista do que mudou. */
export const MAX_DIFF_BYTES = 100 * 1024;

function describeDiff(copy: Copy, tree: string): { text: string; cut: boolean } {
  const text = readDiff(copy, tree, MAX_DIFF_BYTES);
  return text === undefined ? { text: diffSummary(copy, tree), cut: true } : { text, cut: false };
}

/**
 * Grava o veredito de uma visita, depois de conferir o que o agente deixou. `tree` é a árvore do começo dela, e `seq`, o
 * evento que a começou. Se a pessoa cancelou no meio da conferência, não grava nada e devolve o gasto. Uma pergunta que
 * aponta outra execução vira `waiting_on`, se dá para esperar por ela; senão, segue à pessoa com o motivo no resumo.
 */
async function conclude(
  work: AgentWork, state: RunState, step: string, worker: Role, session: string, answered: AgentOutcome & { kind: 'verdict' }, usage: Usage | undefined, tree: string, seq: number,
): Promise<Usage | undefined> {
  const { run, journal, copy, approved, project } = work;
  let checked: AgentOutcome & { kind: 'verdict' } = answered;
  let kept: { proof?: Proof; review?: ReviewResult; changed?: true } = {};
  let pointedAt: Pointed | undefined;
  try {
    if (worker === 'implementer') {
      checked = onCopy(() => inspect(copy!, run.forbidden, session, answered, tree));
      if (copy!.proves && onCopy(() => snapshot(copy!)) !== tree) kept = { changed: true };
    }
    if (answered.plan !== undefined) checked = { ...answered, plan: { ...answered.plan, rules: onCopy(() => checkQuotes(project.repository, state.base!, answered.plan!.rules ?? [])) } };
    if (answered.cases !== undefined) kept = { proof: onCopy(() => keepProof(run, state, answered.cases!, approved, project)) };
    if (answered.review !== undefined) {
      const { review, ...judged } = await checkFindings(work, state, answered.review, tree, seq, step, usage);
      checked = { kind: 'verdict', ...judged };
      kept = { review };
    }
    // Só a conferência que passou conta: uma resposta que o protegido barrou não aponta nada.
    const pointing = checked.waits;
    if (pointing !== undefined) pointedAt = onCopy(() => judgePointed(pointing.run, run, work.flow, project, state));
  } catch (error) {
    if (error instanceof Cancelled) return usage;
    const reason = error instanceof AlteredProof ? 'proof_altered' : 'copy_broken';
    if (reason === 'copy_broken' && !(error instanceof BrokenCopy)) throw error;
    recordStop(journal, step, { kind: 'failed', reason, detail: (error as Error).message }, usage);
    return undefined;
  }
  const { verdict, summary, failure, plan, stop, decisions, waits } = checked;
  if (plan !== undefined && state.plan !== undefined && plan.reason.trim() === '') {
    recordStop(journal, step, { kind: 'failed', reason: 'invalid_verdict', detail: 'o plano revisado não diz por que mudou (reason)' }, usage);
    return undefined;
  }
  // A espera que o agente apontou: o evento leva o gasto da visita, e a conversa não vira `step_finished`.
  if (waits !== undefined && pointedAt === 'wait' && worker !== 'reviewer') {
    journal.append({
      type: 'waiting_on', step, by: worker, reason: waits.why, on: [{ run: waits.run }],
      usage: usage ?? { usd: 0, seconds: 0, models: [], incomplete: true },
      ...(kept.changed === undefined ? {} : { changed: kept.changed }),
      ...(decisions === undefined ? {} : { decisions }),
    });
    // Depois do evento, como a pasta do testador se solta nas outras saídas.
    if (worker === 'tester') discard(run.desk);
    return undefined;
  }
  // Sem espera, a pergunta segue à pessoa, e a linha do resumo diz por que não deu para esperar.
  const refused = waits !== undefined && typeof pointedAt === 'object' ? `o agente quis esperar ${waits.run}, e não dá: ${pointedAt.why}` : undefined;
  const said = refused === undefined ? summary : summary === '' ? refused : `${summary}\n${refused}`;
  const data = {
    ...(plan === undefined ? {} : { plan: { revision: (state.plan?.revision ?? 0) + 1, ...plan } }),
    ...(stop === undefined ? {} : { stop }),
    ...(decisions === undefined ? {} : { decisions }),
    ...kept,
  };
  journal.append({
    type: 'step_finished', step, verdict, summary: said,
    ...(failure === undefined ? {} : { failure }),
    ...(Object.keys(data).length === 0 ? {} : { data }),
    ...withUsage(usage),
  });
  // Depois do evento: numa queda antes dele, a resposta seria lida de novo, e precisa da pasta como estava.
  if (worker === 'tester' || worker === 'reviewer') discard(run.desk);
  return undefined;
}

/** Guarda os programas do testador. O que está errado neles fica anotado, e a prova volta a ele sem rodar nada. */
function keepProof(run: RunDir, state: RunState, cases: CaseProgram[], approved: Ticket, project: Project): Proof {
  const number = state.proofs + 1;
  const { files, modes, problems } = keepFiles(run.desk, '', run.proof(number));
  const all = [...problems, ...proofProblems(cases, approved.cases, modes, Object.keys(project.readonly ?? {}))];
  return { number, cases, files, ...(all.length === 0 ? {} : { problems: all }) };
}

function withUsage(usage: Usage | undefined): { usage?: Usage } {
  return usage === undefined ? {} : { usage };
}

/** O gasto deste trecho, ou `undefined` se o programa morreu sem dizer. `counted` é o que já foi somado desta conversa. */
export function measure({ stream, seconds }: Finished, counted: number): Usage | undefined {
  const total = stream.result?.total_cost_usd;
  if (total === undefined) return undefined;
  // Depois de uma morte à força o programa recomeça a conta do zero, e o total fica menor que o já contado.
  const usd = total >= counted ? total - counted : total;
  return { usd: Number(usd.toFixed(6)), seconds: Number(seconds.toFixed(1)), models: stream.models, session_usd: total, cycles: stream.cycles };
}
