import { hidePath, oneLine, plain } from './errors.ts';
import type { Flow, Project } from './flow.ts';
import type { Finding } from './findings.ts';
import { type Language, untyped } from './habits.ts';
import { checkTexts, type Notice, type ProofInfo, type ReviewerInfo, type ShownCheck } from './proof-report.ts';
import { CUT, normalize, shorten } from './proof.ts';
import { type RuleReport, ruleReportLines } from './rules.ts';
import type { Attention, Decision, Delivery, RunState } from './state.ts';
import type { Case, Promised } from './ticket.ts';

const MAX_SLUG = 40;

/**
 * O nome da branch da entrega: o que o ticket pede, o que o repositório costuma usar, ou `ovenbird/`. O título só ajuda a
 * reconhecê-la. A execução está sempre no nome, que assim nunca é o de outra entrega nem o de outra pessoa.
 */
export function branchName(run: string, title: string, { prefix, name }: { prefix?: string; name?: string } = {}): string {
  if (name !== undefined) return `${name}-${run}`;
  const words = (prefix === undefined ? title : untyped(title)).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  // O corte cai no fim de uma palavra, a menos que a primeira já passe do limite.
  const slug = words.length <= MAX_SLUG ? words : words.slice(0, MAX_SLUG + 1).replace(/-[^-]*$/, '').slice(0, MAX_SLUG);
  if (prefix === undefined) return `ovenbird/${run}${slug === '' ? '' : `-${slug}`}`;
  return `${prefix}/${slug === '' ? '' : `${slug}-`}${run}`;
}

/** O nome que a pessoa usa para uma referência: `main`, ou `upstream/main`. */
export function shortName(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes)\//, '');
}

export const shortId = (commit: string): string => commit.slice(0, 12);

/** Tudo de que o texto da entrega precisa, já sem as pastas da máquina no que não veio do ticket. */
export type Facts = {
  run: string;
  cases: Case[];
  proof: ProofInfo;
  reviewer?: ReviewerInfo;
  /** Por que ninguém revisou, quando foi assim. */
  unreviewed?: string;
  /** Por que caminho a execução foi, num fluxo que oferece o curto. */
  path?: string;
  decisions: Decision[];
  acceptedAt?: string;
  /** Quando a pessoa respondeu ao último defeito confirmado. */
  answeredAt?: string;
  attempts: number;
  /** As regras do repositório que ficaram de fora. */
  rules?: RuleReport;
  /** As partes de cada aviso de `proof.notices`, na mesma ordem. */
  notices?: Notice[];
  usage?: { usd: number; seconds: number; models: string[]; incomplete: boolean };
};

type Known = { run: string; flow: Flow; project: Project; state: RunState; cases: Case[]; proof: ProofInfo; notices?: Notice[]; rules?: RuleReport; reviewer?: ReviewerInfo; path?: string };

/** `hidden` troca cada pasta da máquina pelo nome dela. Um texto pode já ter chegado cortado no meio de uma: o pedaço some. */
export function toFacts({ run, flow, project, state, cases, proof, notices, rules, reviewer, path }: Known, hidden: readonly (readonly [string, string])[]): Facts {
  const seen = reviewer !== undefined && reviewer.state !== 'skipped';
  const hasReviewer = Object.values(flow.steps).some((step) => step.kind === 'agent' && step.role === 'reviewer');
  return hide({
    run, cases, proof, decisions: state.decisions, ...(path === undefined ? {} : { path }),
    ...(seen ? { reviewer } : { unreviewed: !hasReviewer ? 'o fluxo não tem revisor' : project.review !== true ? 'a revisão está desligada no projeto' : 'o caminho até a entrega não passou pelo revisor' }),
    ...(state.proof?.accepted === undefined ? {} : { acceptedAt: state.proof.accepted.at }),
    ...(state.answeredDefect === undefined ? {} : { answeredAt: state.answeredDefect }),
    ...(notices === undefined ? {} : { notices }),
    ...(rules === undefined ? {} : { rules }),
    attempts: state.attempts.length,
    ...(state.usage === undefined ? {} : { usage: { usd: state.usage.usd, seconds: state.usage.seconds, models: state.usage.models, incomplete: state.usage.incomplete } }),
  }, hidden);
}

function hide<T>(value: T, hidden: readonly (readonly [string, string])[]): T {
  if (typeof value === 'string') return hidden.reduce<string>((text, [dir, name]) => hidePath(text, dir, name, CUT), plain(value)) as T;
  if (Array.isArray(value)) return value.map((item) => hide(item, hidden)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hide(item, hidden)])) as T;
}

const MAX_VALUE = 200;
const MAX_ITEMS = 20;
const MAX_NAMES = 5;

/**
 * Um valor que a pessoa não escreveu, como código e numa linha. Dentro dele o GitHub não avisa ninguém, não fecha issue e
 * não lê marcação, e a cerca tem uma crase a mais do que as que ele traz, para ele não sair dela.
 */
export function code(text: string, limit = MAX_VALUE): string {
  const line = shorten(text, limit) || '(vazio)';
  const longest = Math.max(0, ...[...line.matchAll(/`+/g)].map(([run]) => run.length));
  const pad = line.startsWith('`') || line.endsWith('`') ? ' ' : '';
  return `${'`'.repeat(longest + 1)}${pad}${line}${pad}${'`'.repeat(longest + 1)}`;
}

/** Os primeiros nomes de uma lista, e quantos ficaram. */
export function joinSome(items: readonly string[], language: Language = 'pt'): string {
  const left = items.length - MAX_NAMES;
  return `${items.slice(0, MAX_NAMES).join(', ')}${left <= 0 ? '' : language === 'en' ? ` and ${left} more` : ` e mais ${left}`}`;
}

export const names = (items: readonly string[], language: Language = 'pt'): string => joinSome(items.map((item) => code(item)), language);
const day = (at: string): string => new Date(at).toLocaleDateString('pt-BR');
export const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** O que o caso faz, como o ticket diz. */
export const actionOf = (cases: readonly Case[], id: string): string => cases.find((item) => item.id === id)?.action ?? id;

function seenText({ why, observed = '' }: Finding): string {
  return why === 'silent' ? 'não respondeu' : why === 'not_started' ? 'a máquina não conseguiu rodar de novo' : `veio ${code(normalize(observed))}`;
}

/** Quantas coisas ficaram sem prova, e em quantos comandos de teste do projeto só o código de saída foi comparado. */
export type OpenCount = { items: number; exit_only: number; checks: number };

export function countOpen(facts: Facts): OpenCount {
  const { checks = [] } = facts.proof;
  return { items: findOpen(facts).length, exit_only: checks.filter(({ junit }) => !junit).length, checks: checks.length };
}

/** Uma coisa que ficou sem prova. */
export type OpenItem =
  | { kind: 'defect'; finding: Finding }
  | { kind: 'case'; result: NonNullable<ProofInfo['cases']>[number] }
  | { kind: 'check' | 'dropped'; check: ShownCheck }
  | { kind: 'unreviewed' | 'outdated' | 'no_checks' | 'late' }
  /** `notice` traz as partes do aviso, para quem o escreve noutra língua. */
  | { kind: 'notice'; text: string; notice?: Notice };

/** O que ficou sem prova, o mais grave antes. Vazio só quando nenhum aviso do `status` existe. */
export function findOpen({ proof, reviewer, unreviewed, notices }: Facts): OpenItem[] {
  const { cases = [], checks = [], late } = proof;
  return [
    ...(reviewer?.state === 'defect' ? reviewer.findings.filter(({ confirmed }) => confirmed).map((finding) => ({ kind: 'defect' as const, finding })) : []),
    ...cases.filter(({ outcome }) => outcome !== 'passed').map((result) => ({ kind: 'case' as const, result })),
    ...checks.flatMap((check) => [
      ...(check.outcome === 'passed' ? [] : [{ kind: 'check' as const, check }]),
      ...(check.dropped.length === 0 ? [] : [{ kind: 'dropped' as const, check }]),
    ]),
    ...(unreviewed === undefined ? [] : [{ kind: 'unreviewed' as const }]),
    ...(reviewer?.outdated === true ? [{ kind: 'outdated' as const }] : []),
    ...(checks.length === 0 ? [{ kind: 'no_checks' as const }] : []),
    ...(late === true ? [{ kind: 'late' as const }] : []),
    ...proof.notices.map((text, i) => ({ kind: 'notice' as const, text, ...(notices?.[i] === undefined ? {} : { notice: notices[i] }) })),
  ];
}

/** O mesmo, uma linha para cada coisa. */
export function openItems(facts: Facts): string[] {
  return findOpen(facts).map((item) => openLine(item, facts));
}

export const acceptedText = ({ acceptedAt }: Facts): string => (acceptedAt === undefined ? '' : `; aceito assim em ${day(acceptedAt)}`);

export function openLine(item: OpenItem, facts: Facts): string {
  const { cases, unreviewed, answeredAt } = facts;
  const accepted = acceptedText(facts);
  switch (item.kind) {
    case 'defect':
      return `defeito conhecido, entregue assim mesmo${answeredAt === undefined ? '' : ` em ${day(answeredAt)}`}: ${code(item.finding.text)}, disse o revisor; esperado ${code(normalize(item.finding.expected))}, ${seenText(item.finding)}`;
    case 'case': {
      const { case: id, outcome, why, detail = '' } = item.result;
      const reason = outcome === 'environment' ? 'a máquina não conseguiu rodar' : why === 'screen' ? 'ninguém executa um caso de tela ainda' : `${code(detail)}, disse quem escreveu a prova`;
      return `${code(actionOf(cases, id))}: ${reason}${accepted}`;
    }
    case 'check':
      return `testes do projeto, ${code(item.check.check)}: ${checkText(item.check)}${accepted}`;
    case 'dropped':
      return `testes do projeto, ${code(item.check.check)}: ${count(item.check.dropped.length, 'que já falhava sumiu ou foi pulado', 'que já falhavam sumiram ou foram pulados')}: ${names(item.check.dropped)}`;
    case 'unreviewed':
      return `ninguém revisou esta mudança: ${unreviewed}`;
    case 'outdated':
      return 'a revisão viu um código que mudou depois dela';
    case 'no_checks':
      return 'nenhum teste do projeto rodou: não há nenhum configurado';
    case 'late':
      return 'a prova foi escrita depois do código';
    case 'notice':
      return code(item.text, Infinity);
  }
}

/** O que o `status` diz do item, sem o aceite, que tem data, e sem os que sumiram, que têm linha própria. */
function checkText(check: ShownCheck): string {
  const { accepted: _, ...rest } = check;
  return code(checkTexts({ ...rest, dropped: [] }).join('; '), Infinity);
}

/** O que falta provar, numa linha. `where` diz onde estão os itens. */
export function openSummary({ items, exit_only: only, checks }: OpenCount, where = '', language: Language = 'pt'): string {
  if (language === 'en') {
    if (items > 0) return `${count(items, 'item', 'items')}, in the delivery text${where}`;
    return only === 0 ? 'nothing' : `nothing; in ${only} of ${count(checks, 'project test command', 'project test commands')}, only the exit code was compared`;
  }
  if (items > 0) return `${count(items, 'item', 'itens')}, no texto da entrega${where}`;
  return only === 0 ? 'nada' : `nada; em ${only} de ${count(checks, 'comando', 'comandos')} de teste do projeto, só o código de saída foi comparado`;
}

/** Só o que está no ticket e contas: a mensagem de um commit não tem como mostrar um texto sem que ele valha. */
export function commitMessage(promise: Promised, facts: Facts, language: Language = 'pt'): string {
  return layCommit(promise, facts.run, openSummary(countOpen(facts), language === 'en' ? ` of run ${facts.run}` : ` ${facts.run}`, language), language);
}

/** A forma da mensagem. `open` diz o que falta provar, e antes da prova ninguém sabe. */
export function layCommit({ title, changes, check }: Promised, run: string, open: string, language: Language): string {
  const [how, missing] = language === 'en' ? ['How to check', 'Not proven'] : ['Como conferir', 'Sem prova'];
  return `${title}\n\n${changes}\n\n${how}:\n${check}\n\n${missing}: ${open}\n\nOvenbird-Run: ${run}\n`;
}

/** Diz que nada ficou de fora, e o que isso não cobre. */
export function nothingText({ cases, proof: { checks = [] } }: Facts): string {
  const bare = checks.filter(({ junit }) => !junit).map(({ check }) => check);
  const blind = 'mas só o código de saída foi comparado, e um teste apagado ou pulado não aparece';
  const tests = bare.length === 0 ? 'nenhum teste do projeto piorou'
    : bare.length === checks.length ? `os testes do projeto saíram sem erro, ${blind}`
    : `nenhum teste dos itens com relatório piorou; ${names(bare)} ${bare.length === 1 ? 'saiu' : 'saíram'} sem erro, ${blind}`;
  return `Nada: ${cases.length === 1 ? 'o caso do ticket passou' : `os ${cases.length} casos do ticket passaram`}, e ${tests}.`;
}

type Quote = (text: string) => string;

/** O aviso de que a branch de partida andou. Nada, se ela está onde estava. `quote` escreve um nome. */
export function movedText({ from, base, moved }: Delivery, quote: Quote = oneLine, language: Language = 'pt'): string | undefined {
  if (moved === undefined || from === undefined) return undefined;
  const { how, commits = 0, conflicts } = moved;
  const branch = quote(shortName(from));
  const start = quote(shortId(base));
  if (language === 'en') {
    if (how === 'gone') return `${branch}, where this run started, no longer exists`;
    const fits = conflicts === undefined ? 'it was not possible to check for conflicts'
      : conflicts.length === 0 ? 'it merges cleanly'
      : `there are conflicts in ${conflictText(conflicts, quote, language)}`;
    if (how === 'rewritten') return `${branch} was rewritten since ${start}, and the proof did not see what changed; ${fits}`;
    return `${branch} moved ${count(commits, 'commit', 'commits')} since ${start}, and the proof did not see ${commits === 1 ? 'it' : 'them'}; ${fits}`;
  }
  if (how === 'gone') return `a ${branch}, de onde a execução partiu, não existe mais`;
  const fits = conflicts === undefined ? 'não deu para conferir se há conflito'
    : conflicts.length === 0 ? 'a mudança entra sem conflito'
    : `há conflito em ${conflictText(conflicts, quote)}`;
  if (how === 'rewritten') return `a ${branch} foi reescrita desde ${start}, e a prova não viu o que mudou; ${fits}`;
  return `a ${branch} andou ${count(commits, 'commit', 'commits')} desde ${start}, e a prova não ${commits === 1 ? 'o viu' : 'os viu'}; ${fits}`;
}

export function conflictText(files: readonly string[], quote: Quote = oneLine, language: Language = 'pt'): string {
  return joinSome(files.map((file) => quote(shorten(file, MAX_VALUE))), language);
}

/**
 * Um arquivo que a mudança cria, altera ou apaga. `erases`: uma linha nova dele fala em apagar dados; `access`: ele tem
 * `session` ou `token` no nome e trata de quem entra, antes ou depois da mudança; `rule`: ele diz como trabalhar no projeto.
 */
export type Changed = { file: string; erases: boolean; state?: 'new' | 'deleted'; access?: true; rule?: true };

/** Palavras que apagam dados. O git procura com a primeira forma, e cada linha nova é conferida com a segunda. */
const ERASES = [['drop', 'table'], ['drop', 'column'], ['truncate', 'table'], ['delete', 'from'], ['droptable'], ['dropcolumn']];
export const ERASES_POSIX = ERASES.map((words) => words.map((word) => [...word].map((letter) => `[${letter}${letter.toUpperCase()}]`).join('')).join('[[:space:]]+')).join('|');
export const ERASES_LINE = new RegExp(ERASES.map((words) => words.join('\\s+')).join('|'), 'i');

const plural = (words: readonly string[]): string[] => words.flatMap((word) => [word, `${word}s`]);
const ACCESS = new Set([...plural(['auth', 'oauth', 'login', 'password', 'senha', 'permission', 'permissao']), 'permissoes']);
/** Palavras que também falam de outras coisas, como a sessão de um terminal ou a cor de um tema. */
const UNSURE = new Set(plural(['session', 'token']));
/** Um sinal de que o arquivo trata de quem entra, em qualquer lugar do texto. */
const SIGNS = /cookie|jwt|jws|bearer|passwor|passwd|senha|credential|credencia|oauth|csrf|authenticat|authoriz|autentica|autoriza|secret/i;
const GAP = '[^a-z0-9]{0,2}';
/** Os que só valem como palavras inteiras, num texto já separado em partes. */
const SIGN_WORDS = new RegExp(`(?<![a-z0-9])(?:auth|sign${GAP}in|sign${GAP}out|log${GAP}out|current${GAP}user|belongs${GAP}to${GAP}user|user${GAP}id|session${GAP}key|(?:access|refresh|bootstrap|api|admin|personal)${GAP}(?:access${GAP})?tokens?)(?![a-z0-9])`);

/** O nome não basta para dizer se este arquivo é de login: é preciso olhar o que há nele. */
export function isUnsure(file: string): boolean {
  const words = pathWords(file);
  return words.some((word) => UNSURE.has(word)) && !words.some((word) => ACCESS.has(word)) && !/\.(md|txt|rst|adoc)$/i.test(file);
}

/** Um caminho ou um conteúdo que fala de quem entra. `signInWithGoogle` é lido como `sign in with google`. */
export function speaksOfAccess(text: string): boolean {
  const apart = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  // `IAuthService` só vira `i auth service` se a sigla do começo também se separa.
  return SIGNS.test(text) || [apart, apart.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')].some((words) => SIGN_WORDS.test(words.toLowerCase()));
}

const UPDATER = new Set(['updater', 'autoupdate', 'autoupdater']);
const RUNS_ALONE = new Set(['.github', '.husky', '.vscode', '.claude']);

/** O que pede cuidado numa mudança, pelos nomes. Só acrescenta aviso: a falta de marca não quer dizer que não há risco. */
export function readAttention(changes: readonly Changed[]): Attention[] {
  return changes.flatMap(({ file, erases, access, rule }) => {
    const parts = file.toLowerCase().split('/');
    const name = parts.at(-1)!;
    const dirs = parts.slice(0, -1);
    const words = pathWords(file);
    const why = [
      ...(erases || name.endsWith('.sql') || dirs.some((dir) => dir === 'migration' || dir === 'migrations') ? ['dados'] : []),
      ...(access === true || words.some((word) => ACCESS.has(word)) ? ['login ou permissão'] : []),
      ...(words.some((word) => UPDATER.has(word)) || name.startsWith('electron-builder.') ? ['atualização automática'] : []),
      ...(dirs.some((dir) => RUNS_ALONE.has(dir)) || name.startsWith('.gitlab-ci') || name.startsWith('azure-pipelines') ? ['roda sozinho no CI ou na máquina de quem baixa'] : []),
      ...(rule === true ? ['muda uma regra do repositório'] : []),
    ];
    return why.map((reason) => ({ file, why: reason }));
  });
}

/** `src/AuthToken.cs` tem `auth`, `token` e também `authtoken`, sem acento e sem maiúscula. */
export function pathWords(file: string): string[] {
  const plain = file.normalize('NFD').replace(/\p{M}/gu, '');
  return (plain.match(/[A-Za-z0-9]+/g) ?? []).flatMap((piece) => [piece, ...(piece.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [])]).map((word) => word.toLowerCase());
}

/** O texto que acompanha a entrega. As três primeiras partes sempre existem; as outras, só quando há o que dizer. */
export function deliveryText(promise: Promised, facts: Facts, delivery: Delivery): string {
  const open = openItems(facts);
  const moved = movedText(delivery, code);
  const sections: [string, string[]][] = [
    ['O que mudou para quem usa', [promise.changes, '', 'Texto do ticket, aprovado antes do código. O que foi provado são os casos, mais abaixo.']],
    ['Como conferir à mão', [promise.check]],
    ['O que ficou sem prova', open.length === 0 ? [nothingText(facts)] : list(open)],
    ['Leia com atenção', [...list(delivery.attention.map(({ file, why }) => `${code(file)}: ${why}`)), ...(moved === undefined ? [] : [`- ${moved}`])]],
    ['O que foi provado', list(provenItems(facts))],
    ['O que ficou em aberto, e por quê', list(leftItems(facts))],
    ['Como foi feito', list(workItems(facts, delivery))],
  ];
  return [`# ${promise.title}`, ...sections.filter(([, lines]) => lines.length > 0).map(([title, lines]) => `## ${title}\n\n${lines.join('\n')}`)].join('\n\n') + '\n';
}

function list(items: readonly string[]): string[] {
  return [...items.slice(0, MAX_ITEMS).map((item) => `- ${item}`), ...(items.length > MAX_ITEMS ? [`- e mais ${items.length - MAX_ITEMS}`] : [])];
}

function provenItems({ cases, proof: { cases: results = [], checks = [] }, reviewer }: Facts): string[] {
  const found = reviewer?.findings.filter(({ confirmed }) => confirmed).length ?? 0;
  return [
    ...results.filter(({ outcome }) => outcome === 'passed').map(({ case: id, expected = '', before }) => {
      const was = before?.outcome === 'passed' ? 'já passava' : before?.why === 'different' ? `veio ${code(normalize(before.observed ?? ''))}` : 'não respondia';
      const criterion = cases.find((item) => item.id === id)?.criterion ?? '?';
      return `${code(actionOf(cases, id))} (${oneLine(id)}, critério ${oneLine(criterion)}): esperado ${code(normalize(expected))}; antes ${was}, agora passa`;
    }),
    ...checks.filter(({ outcome }) => outcome === 'passed').map((check) => `testes do projeto, ${code(check.check)}: ${checkText(check)}`),
    ...(reviewer === undefined ? [] : [`revisão: ${found === 0 ? 'nenhum defeito confirmado' : count(found, 'defeito confirmado', 'defeitos confirmados')}`]),
  ];
}

function leftItems({ reviewer, decisions, rules }: Facts): string[] {
  const { findings = [], notes = [], guards = [] } = reviewer ?? {};
  return [
    ...(rules === undefined ? [] : ruleReportLines(rules, code)),
    ...findings.filter(({ confirmed }) => !confirmed).map(({ text, reason = '' }) => `${code(text)}, disse o revisor; não segurou a entrega: ${code(reason)}`),
    ...notes.map((note) => `${code(note)}, disse o revisor; não segurou a entrega: era só uma observação`),
    ...guards.filter(({ code: where }) => where.trim() === '').map(({ never }) => `${code(never)}: nada no código a protege, disse o revisor`),
    ...decisions.map(({ step, text }) => `${code(text)}, escolha de ${code(step)}, que se desfaz com facilidade`),
  ];
}

function workItems({ run, attempts, usage, path }: Facts, { from, base }: Delivery): string[] {
  const decimal = (value: number, digits: number): string => value.toFixed(digits).replace('.', ',');
  const spent = usage === undefined ? '' : `, ${decimal(usage.seconds / 60, 1)} min de agentes, ${usage.incomplete ? 'ao menos ' : ''}US$ ${decimal(usage.usd, 2)} estimados a preço de API`;
  return [
    `partiu de ${from === undefined ? 'um commit sem branch' : code(shortName(from))} (${code(shortId(base))}), execução ${code(run)}`,
    `${count(attempts, 'tentativa', 'tentativas')}${spent}`,
    ...(path === undefined ? [] : [`caminho ${path}`]),
    ...(usage === undefined || usage.models.length === 0 ? [] : [`modelos: ${usage.models.map((model) => code(model)).join(', ')}`]),
  ];
}
