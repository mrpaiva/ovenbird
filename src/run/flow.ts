import { oneLine } from '../system/index.ts';

export const TERMINALS = ['delivered', 'cancelled'] as const;
export type Terminal = (typeof TERMINALS)[number];

export type ScriptStep = {
  kind: 'script';
  command: string[];
  timeout_seconds?: number;
  /** Roda sem rede e sem a pasta pessoal, com a cópia de trabalho em `/work`. */
  isolated?: boolean;
  max_visits?: number;
  max_same_failure?: number;
  next: Record<string, string>;
};
/** O próprio Ovenbird roda a prova: no código de partida, `old`, ou no que a mudança entrega, `new`. */
export type ProveStep = {
  kind: 'script';
  prove: Side;
  /** Prazo de cada caso e de cada item de `checks`. */
  timeout_seconds?: number;
  max_visits?: number;
  max_same_failure?: number;
  next: Record<string, string>;
};
/** O próprio Ovenbird entrega o que foi provado, numa branch nova do repositório da pessoa. Roda sem limite de visitas. */
export type DeliverStep = {
  kind: 'script';
  deliver: 'branch';
  max_visits?: undefined;
  max_same_failure?: undefined;
  next: Record<string, string>;
};
export const SIDES = ['old', 'new'] as const;
export type Side = (typeof SIDES)[number];
export type AgentStep = {
  kind: 'agent';
  role: string;
  max_visits?: number;
  max_same_failure?: number;
  next: Record<string, string>;
};
export type PersonStep = {
  kind: 'person';
  question: string;
  /** Este passo aprova o ticket: `approved` libera os outros passos, e chegar aqui pede uma aprovação nova. */
  approves?: 'ticket';
  /**
   * `unproven`: o passo pergunta pelo que ficou sem prova, e `accept` o aceita. `old_base`: pergunta por uma base que mudou, e
   * `as_is` manda entregar na última em que a prova rodou.
   */
  accepts?: 'unproven' | 'old_base';
  next: Record<string, string>;
};
export type Step = ScriptStep | ProveStep | DeliverStep | AgentStep | PersonStep;

export type Flow = { version: 1; flow: string; start: string; steps: Record<string, Step> };
export type Project = {
  version: 1;
  name: string;
  repository: string;
  flow: string;
  /** Arquivo do `RuntimePlan`: programa e modelo de cada papel, e os limites. */
  runtime?: string;
  /** De onde parte a cópia de trabalho. Sem ele, vale `HEAD`. */
  base?: string;
  /** O que o agente não pode mudar, criar nem apagar. */
  protected?: string[];
  /** Pastas prontas, como dependências, que os comandos enxergam dentro da cópia só para leitura. */
  readonly?: Record<string, string>;
  /** Programas fora de `/usr` que os comandos podem usar. */
  tools?: string[];
  /** Os testes que o projeto já tem, que a prova compara com os do código de partida. Só com um fluxo que prova. */
  checks?: ProjectCheck[];
  /** Liga o revisor, quando o fluxo tem um. */
  review?: boolean;
  /** O fluxo que as ondas deste projeto usam: só `wave check` o lê. */
  wave?: { flow: string };
};
/** Com `junit`, o comando grava `/out/junit.xml`, e a comparação é teste a teste. Sem ele, só pelo código de saída. */
export type ProjectCheck = { name: string; command: string[]; junit?: boolean };

/** Os dois vereditos que só o condutor produz, cada um ligado ao limite que o aciona. */
export const LIMITS = { exhausted: 'max_visits', repeated: 'max_same_failure' } as const;

export function isLimitVerdict(verdict: string): verdict is keyof typeof LIMITS {
  return Object.hasOwn(LIMITS, verdict);
}

export function isTerminal(name: string): name is Terminal {
  return (TERMINALS as readonly string[]).includes(name);
}

/** Lê uma chave própria: um passo chamado `constructor` não pode achar nada no protótipo. */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** A resposta com nome fixo que aprova o ticket, no passo de aprovação. */
export const APPROVED = 'approved';
/** A que também o aprova, pelo caminho curto. Só num fluxo que a tem. */
export const APPROVED_SHORT = 'approved_short';

export function isApproving(verdict: string): boolean {
  return verdict === APPROVED || verdict === APPROVED_SHORT;
}

/** O fluxo deixa a pessoa escolher o caminho curto? */
export function offersShort(flow: Flow): boolean {
  const approval = approvalStep(flow);
  return approval !== undefined && own(flow.steps[approval]!.next, APPROVED_SHORT) !== undefined;
}

/** A única resposta com nome fixo no passo que pergunta pelo que ficou sem prova. */
export const ACCEPT = 'accept';

/** A única resposta com nome fixo no passo que pergunta pela base que mudou. */
export const AS_IS = 'as_is';

export function isProve(step: Step): step is ProveStep {
  return step.kind === 'script' && 'prove' in step;
}

export function isDeliver(step: Step): step is DeliverStep {
  return step.kind === 'script' && 'deliver' in step;
}

/** O nome do passo que entrega numa branch, se o fluxo tem um. */
export function deliverStep(flow: Flow): string | undefined {
  return Object.keys(flow.steps).find((name) => isDeliver(flow.steps[name]!));
}

/** O nome do passo que roda a prova num dos dois códigos, se o fluxo tem um. */
export function proveStep(flow: Flow, side: Side): string | undefined {
  return Object.keys(flow.steps).find((name) => {
    const step = flow.steps[name]!;
    return isProve(step) && step.prove === side;
  });
}

/** O próprio Ovenbird prova a mudança? Se não, quem julga é um script da pessoa. */
export function hasProof(flow: Flow): boolean {
  return Object.values(flow.steps).some(isProve);
}

/** O passo de aprovação do ticket, se o fluxo tem um. */
export function approvalStep(flow: Flow): string | undefined {
  return Object.keys(flow.steps).find((name) => isApproval(flow.steps[name]!));
}

export function isApproval(step: Step): boolean {
  return step.kind === 'person' && step.approves !== undefined;
}

/** As respostas de um passo que trazem um ticket novo: as que levam à aprovação, qualquer que seja o nome delas. */
export function ticketChanges(flow: Flow, step: Step): string[] {
  const approval = approvalStep(flow);
  if (step.kind !== 'person' || approval === undefined) return [];
  return Object.keys(step.next).filter((verdict) => step.next[verdict] === approval);
}

export const DEFAULT_TIMEOUT_SECONDS = 1800;
export const DEFAULT_PROOF_SECONDS = 600;

export function timeoutSeconds(step: ScriptStep | ProveStep): number {
  return step.timeout_seconds ?? (isProve(step) ? DEFAULT_PROOF_SECONDS : DEFAULT_TIMEOUT_SECONDS);
}

/** O passo trabalha na cópia do projeto, e não só com a entrada que recebe. */
export function usesCopy(step: Step): boolean {
  return step.kind === 'agent' || (step.kind === 'script' && (isProve(step) || isDeliver(step) || step.isolated === true));
}

export function needsCopy(flow: Flow): boolean {
  return Object.values(flow.steps).some(usesCopy);
}

/** Vereditos que o próprio passo pode devolver. */
export function declaredVerdicts(step: Step): string[] {
  return Object.keys(step.next).filter((verdict) => step.kind === 'person' || !isLimitVerdict(verdict));
}

export type Fields = Record<string, unknown>;
export type Check = (value: unknown) => string | undefined;

export const text: Check = (v) => (typeof v === 'string' && v.trim() !== '' ? undefined : 'precisa ser um texto');
const limit: Check = (v) => (Number.isSafeInteger(v) && (v as number) >= 1 ? undefined : 'precisa ser um inteiro a partir de 1');
export const version: Check = (v) => (v === 1 ? undefined : 'precisa ser 1');
const approves: Check = (v) => (v === 'ticket' ? undefined : 'só pode ser "ticket"');
const accepts: Check = (v) => (v === 'unproven' || v === 'old_base' ? undefined : 'só pode ser "unproven" ou "old_base"');
const branch: Check = (v) => (v === 'branch' ? undefined : 'só pode ser "branch"');
const side: Check = (v) => ((SIDES as readonly unknown[]).includes(v) ? undefined : 'só pode ser "old" ou "new"');
export const record: Check = (v) => (isRecord(v) ? undefined : 'precisa ser um objeto');
const flag: Check = (v) => (typeof v === 'boolean' ? undefined : 'precisa ser true ou false');
const texts: Check = (v) => (Array.isArray(v) && v.every((item) => text(item) === undefined) ? undefined : 'precisa ser uma lista de textos');
const list: Check = (v) => (Array.isArray(v) ? undefined : 'precisa ser uma lista');
const command: Check = (v) =>
  Array.isArray(v) && v.length > 0 && v[0] !== '' && v.every((part) => typeof part === 'string' && !part.includes('\0'))
    ? undefined
    : 'precisa ser uma lista de textos com o programa e seus argumentos';

const optional = { max_visits: limit, max_same_failure: limit };
const KINDS: Record<string, { required: Record<string, Check>; optional: Record<string, Check> }> = {
  script: { required: { command, next: record }, optional: { ...optional, timeout_seconds: limit, isolated: flag } },
  agent: { required: { role: text, next: record }, optional },
  person: { required: { question: text, next: record }, optional: { approves, accepts } },
};
/** Um script com `prove` é do próprio Ovenbird: não traz comando, e roda sempre isolado. */
const PROVE = { required: { prove: side, next: record }, optional: { ...optional, timeout_seconds: limit } };

/** Um script com `deliver` também é do Ovenbird, e só diz para onde ir depois. */
const DELIVER = { required: { deliver: branch, next: record }, optional: {} };

/** Confere um fluxo inteiro e devolve um erro por linha. Lista vazia quer dizer válido. */
export function checkFlow(value: unknown): string[] {
  if (!isRecord(value)) return ['o fluxo precisa ser um objeto JSON'];
  const errors = checkFields(value, { version, flow: text, start: text, steps: record });
  if (!isRecord(value.steps)) return errors;

  for (const [name, step] of Object.entries(value.steps)) {
    errors.push(...checkStep(name, step, value.steps).map((error) => `passo ${oneLine(name)}: ${error}`));
  }
  if (typeof value.start === 'string' && value.start.trim() !== '' && own(value.steps, value.start) === undefined) {
    errors.push(`start: o passo ${oneLine(value.start)} não existe`);
  }
  return [...errors, ...checkApproval(value.start, value.steps), ...checkProof(value.start, value.steps), ...checkDelivery(value.steps), ...checkPaths(value.start, value.steps)];
}

/**
 * Num fluxo com aprovação, nada roda sem ela: é o primeiro passo, só `approved` sai dela para outro passo
 * e só a resposta de uma pessoa volta a ela, porque é na resposta que o ticket novo é lido e conferido.
 */
function checkApproval(start: unknown, steps: Fields): string[] {
  const approvals = Object.entries(steps).filter(([, step]) => isRecord(step) && step.kind === 'person' && Object.hasOwn(step, 'approves'));
  const [first, ...others] = approvals;
  if (first === undefined) return [];
  const name = first[0];
  const next = (first[1] as Fields).next;
  const errors = others.map(([other]) => `passo ${oneLine(other)}: só pode haver um passo de aprovação, e já existe ${oneLine(name)}`);
  if (start !== name) errors.push(`passo ${oneLine(name)}: a aprovação precisa ser o start do fluxo`);
  if (isRecord(next)) {
    if (own(next, APPROVED) === undefined) errors.push(`passo ${oneLine(name)}: falta o destino de ${APPROVED} em next`);
    for (const [verdict, target] of Object.entries(next)) {
      if (verdict === APPROVED_SHORT) {
        if (target !== next[APPROVED]) errors.push(`passo ${oneLine(name)}: next.${APPROVED_SHORT} precisa levar ao mesmo passo que ${APPROVED}`);
        if (!Object.values(steps).some((step) => isRecord(step) && step.kind === 'script' && own(step, 'prove') === 'new')) {
          errors.push(`passo ${oneLine(name)}: ${APPROVED_SHORT} só vale num fluxo com prova: é ela que mostra se a mudança passou do previsto`);
        }
        continue;
      }
      if (verdict === APPROVED && target === name) errors.push(`passo ${oneLine(name)}: next.${APPROVED} volta à própria aprovação`);
      if (verdict !== APPROVED && target !== name && target !== 'cancelled') {
        errors.push(`passo ${oneLine(name)}: next.${oneLine(verdict)} só pode levar a ${oneLine(name)} ou cancelled, porque nada roda sem aprovação`);
      }
    }
  }
  for (const [other, step] of Object.entries(steps)) {
    if (!isRecord(step) || step.kind === 'person' || !isRecord(step.next)) continue;
    for (const [verdict, target] of Object.entries(step.next)) {
      if (target === name) errors.push(`passo ${oneLine(other)}: next.${oneLine(verdict)} leva à aprovação, e só a resposta de uma pessoa pode levar a ela`);
    }
  }
  return errors;
}

/** Num fluxo com `deliver`, só ele chega a `delivered`: por outro caminho, a execução terminaria sem a branch. */
function checkDelivery(given: Fields): string[] {
  const steps = Object.entries(given).filter((entry): entry is [string, Fields] => isRecord(entry[1]));
  const isScript = (step: Fields, field: string): boolean => step.kind === 'script' && Object.hasOwn(step, field);
  const [first, ...others] = steps.filter(([, step]) => isScript(step, 'deliver'));
  const asking = steps.filter(([, step]) => step.kind === 'person' && own(step, 'accepts') === 'old_base');
  if (first === undefined) return asking.map(([name]) => `passo ${oneLine(name)}: "accepts": "old_base" só vale num fluxo com deliver`);
  const [name, { next }] = first;
  const say = (why: string): string => `passo ${oneLine(name)}: ${why}`;
  const errors = others.map(([other]) => `passo ${oneLine(other)}: só pode haver um passo com deliver, e já existe ${oneLine(name)}`);
  if (!steps.some(([, step]) => isScript(step, 'prove'))) errors.push(say('um passo com deliver só vale num fluxo com prova, que tem passos com prove'));
  if (isRecord(next)) {
    if (own(next, 'done') === undefined) errors.push(say('falta o destino de done em next'));
    else if (next.done !== 'delivered') errors.push(say('next.done precisa levar a delivered'));
    for (const verdict of Object.keys(next)) {
      if (!['done', 'base_changed', 'conflict'].includes(verdict)) errors.push(say(`next.${oneLine(verdict)} não é um veredito do passo com deliver`));
    }
    errors.push(...checkMovedBase(name, next, steps, asking));
  }
  for (const [other, step] of steps) {
    if (other === name || !isRecord(step.next)) continue;
    for (const [verdict, target] of Object.entries(step.next)) {
      if (target === 'delivered') errors.push(`passo ${oneLine(other)}: next.${oneLine(verdict)} leva a delivered sem criar a branch; leve a ${oneLine(name)}`);
    }
  }
  return errors;
}

/** Quando a base anda, a mudança volta à prova no código antigo. O que o Ovenbird não resolve sozinho vai a uma pessoa, e só isso vai a ela. */
function checkMovedBase(name: string, next: Fields, steps: [string, Fields][], asking: [string, Fields][]): string[] {
  const say = (step: string, why: string): string => `passo ${oneLine(step)}: ${why}`;
  const [again, conflict] = [own(next, 'base_changed'), own(next, 'conflict')];
  const errors = asking.slice(1).map(([other]) => say(other, `só pode haver um passo com "accepts": "old_base", e já existe ${oneLine(asking[0]![0])}`));
  if ((again === undefined) !== (conflict === undefined)) errors.push(say(name, 'base_changed e conflict vêm juntos: falta o destino de um deles em next'));
  const old = steps.find(([, step]) => step.kind === 'script' && own(step, 'prove') === 'old')?.[0];
  if (again !== undefined && old !== undefined && again !== old) errors.push(say(name, `next.base_changed precisa levar a ${oneLine(old)}, que roda a prova no código antigo`));
  if (conflict !== undefined && !asking.some(([other]) => other === conflict)) errors.push(say(name, 'next.conflict precisa levar a um passo de pessoa com "accepts": "old_base"'));
  for (const [other, step] of asking) {
    const answers = isRecord(step.next) ? step.next : {};
    if (own(answers, AS_IS) !== name) errors.push(say(other, `next.${AS_IS} precisa levar a ${oneLine(name)}`));
    for (const [from, { next: targets }] of steps) {
      for (const [verdict, target] of isRecord(targets) ? Object.entries(targets) : []) {
        if (target === other && !(from === name && verdict === 'conflict')) errors.push(say(from, `next.${oneLine(verdict)} não pode levar a ${oneLine(other)}: só o conflict de ${oneLine(name)} pergunta pela base`));
      }
    }
  }
  return errors;
}

/** Um caminho que deixaria de valer sem um destes destinos. */
type Edge = (name: string, step: Fields, verdict: string) => boolean;

/**
 * Num fluxo que prova, nenhum caminho entrega sem a prova: quem implementa só começa com uma prova que serve, e só se
 * chega a `delivered` pelo que passou no código novo ou pelo que a pessoa aceitou sem prova.
 */
function checkProof(start: unknown, given: Fields): string[] {
  const steps = Object.entries(given).filter((entry): entry is [string, Fields] => isRecord(entry[1]) && isRecord(entry[1].next));
  const named = (match: (step: Fields) => boolean): string[] => steps.filter(([, step]) => match(step)).map(([name]) => name);
  const testers = named((step) => step.kind === 'agent' && step.role === 'tester');
  const proves = (wanted: Side): string[] => named((step) => step.kind === 'script' && own(step, 'prove') === wanted);
  const [old, now] = [proves('old'), proves('new')];
  const accepting = named((step) => step.kind === 'person' && step.accepts !== undefined && step.accepts !== 'old_base');
  if (testers.length + old.length + now.length + accepting.length === 0) return [];

  const errors: string[] = [];
  for (const [names, what] of [[testers, 'com o papel tester'], [old, 'com "prove": "old"'], [now, 'com "prove": "new"']] as const) {
    if (names.length === 0) errors.push(`o fluxo tem prova, mas falta o passo ${what}`);
    for (const extra of names.slice(1)) errors.push(`passo ${oneLine(extra)}: só pode haver um passo ${what}, e já existe ${oneLine(names[0]!)}`);
  }
  for (const extra of accepting.slice(1)) errors.push(`passo ${oneLine(extra)}: só pode haver um passo com "accepts": "unproven", e já existe ${oneLine(accepting[0]!)}`);
  if (errors.length > 0) return errors;

  const [tester, before, after, asking] = [testers[0]!, old[0]!, now[0]!, accepting[0]];
  const nextOf = (name: string): Fields => (given[name] as { next: Fields }).next;
  const ready = own(nextOf(tester), 'proof_ready');
  if (ready !== undefined && ready !== before) errors.push(`passo ${oneLine(tester)}: next.proof_ready precisa levar a ${oneLine(before)}, que roda a prova no código antigo`);

  const isReady: Edge = (name, _, verdict) => name === before && (verdict === 'ready' || verdict === 'ready_changed');
  const isProven: Edge = (name, _, verdict) => (name === after && verdict === 'passed') || (name === asking && verdict === ACCEPT);
  const without = (cut: Edge, from: string[]): Set<string> => {
    const graph: Graph = new Map(steps.map(([name, step]) => [
      name, exits({ ...step, next: Object.fromEntries(Object.entries(step.next as Fields).filter(([verdict]) => !cut(name, step, verdict))) }, false),
    ]));
    return reach(graph, from);
  };
  const implementers = named((step) => step.kind === 'agent' && step.role === 'implementer');
  const reviewers = named((step) => step.kind === 'agent' && step.role === 'reviewer');
  if (typeof start === 'string') {
    const early = without(isReady, [start]);
    for (const name of [...implementers, after]) {
      if (early.has(name)) errors.push(`passo ${oneLine(name)}: é alcançado sem passar por ready nem ready_changed de ${oneLine(before)}`);
    }
    const unproven = without(isProven, [start]);
    for (const name of reviewers) {
      if (unproven.has(name)) errors.push(`passo ${oneLine(name)}: é alcançado sem passar por passed de ${oneLine(after)} nem por ${ACCEPT}, e não haveria o que revisar`);
    }
    if (unproven.has('delivered')) errors.push(`passo ${oneLine(start)}: chega a delivered sem passar por passed de ${oneLine(after)} nem por ${ACCEPT}`);
  }
  for (const name of implementers) {
    if (without(isProven, [name]).has('delivered')) errors.push(`passo ${oneLine(name)}: chega a delivered sem passar de novo por passed de ${oneLine(after)} nem por ${ACCEPT}`);
  }
  // A prova não viu o defeito, e passaria de novo com ele no código: só outra revisão, ou uma pessoa, encerra o assunto.
  const isAnswered: Edge = (name, step) => step.kind === 'person' || reviewers.includes(name);
  for (const name of reviewers) {
    for (const verdict of ['defect', 'repeated', 'exhausted']) {
      const target = own(nextOf(name), verdict);
      if (typeof target !== 'string' || (target !== 'delivered' && !without(isAnswered, [target]).has('delivered'))) continue;
      errors.push(`passo ${oneLine(name)}: next.${verdict} chega a delivered sem outra revisão nem a resposta de uma pessoa, e o defeito confirmado seria entregue`);
    }
  }
  if (asking === undefined) return errors;
  if (own(nextOf(asking), ACCEPT) === undefined) errors.push(`passo ${oneLine(asking)}: falta o destino de ${ACCEPT} em next`);
  for (const [name, step] of steps) {
    for (const [verdict, target] of Object.entries(step.next as Fields)) {
      if (target !== asking || (name === after && (verdict === 'inconclusive' || verdict === 'environment'))) continue;
      errors.push(`passo ${oneLine(name)}: next.${oneLine(verdict)} não pode levar a ${oneLine(asking)}: só o que ficou sem prova em ${oneLine(after)} pode ser aceito`);
    }
  }
  return errors;
}

export function checkProject(value: unknown): string[] {
  if (!isRecord(value)) return ['o projeto precisa ser um objeto JSON'];
  return [
    ...checkFields(
      value,
      { version, name: text, repository: text, flow: text },
      { runtime: text, base: text, protected: texts, readonly: record, tools: texts, checks: list, review: flag, wave: record },
    ),
    ...(Array.isArray(value.protected) ? value.protected.filter((item) => typeof item === 'string').flatMap(checkPattern) : []),
    ...(isRecord(value.readonly) ? Object.entries(value.readonly).flatMap(([inside, source]) => checkReadonly(inside, source)) : []),
    ...(Array.isArray(value.checks) ? checkChecks(value.checks) : []),
    ...(isRecord(value.wave) ? checkFields(value.wave, { flow: text }).map((error) => `wave: ${error}`) : []),
  ];
}

function checkChecks(items: unknown[]): string[] {
  const names = new Set<unknown>();
  return items.flatMap((item, i) => {
    if (!isRecord(item)) return [`checks: o item ${i + 1} precisa ser um objeto`];
    const errors = checkFields(item, { name: text, command }, { junit: flag });
    if (names.has(item.name)) errors.push('já existe outro item com esse nome');
    names.add(item.name);
    return errors.map((error) => `checks: ${typeof item.name === 'string' ? oneLine(item.name) : `item ${i + 1}`}: ${error}`);
  });
}

/** Só `*`, `**` e `?` são especiais. O que outra ferramenta entenderia de outro jeito é recusado, para nada ficar sem proteção. */
function checkPattern(pattern: string): string[] {
  const problem = /[{}[\]]/.test(pattern)
    ? 'não aceita { } nem [ ]; escreva um padrão para cada caso, ou ? no lugar de um caractere'
    : pattern.startsWith('!')
      ? 'não aceita exceção com !'
      : isInside(pattern)
        ? undefined
        : 'precisa ser um caminho relativo dentro do repositório';
  return problem === undefined ? [] : [`protected: ${oneLine(pattern)} ${problem}`];
}

function checkReadonly(inside: string, source: unknown): string[] {
  if (!isInside(inside)) return [`readonly: ${oneLine(inside)} precisa ser um caminho relativo dentro do repositório`];
  return text(source) === undefined ? [] : [`readonly: ${oneLine(inside)} precisa apontar para uma pasta ou um arquivo`];
}

export function isInside(file: string): boolean {
  const parts = file.replace(/\/$/, '').split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..') && parts[0] !== '.git';
}

function checkStep(name: string, step: unknown, steps: Fields): string[] {
  const errors: string[] = [];
  if (isTerminal(name)) errors.push('esse nome é reservado para um fim do fluxo');
  if (name.trim() === '') errors.push('o passo precisa de um nome');
  if (!isRecord(step)) return [...errors, 'precisa ser um objeto'];
  const delivers = step.kind === 'script' && Object.hasOwn(step, 'deliver');
  const proves = !delivers && step.kind === 'script' && Object.hasOwn(step, 'prove');
  const kind = delivers ? DELIVER : proves ? PROVE : typeof step.kind === 'string' ? own(KINDS, step.kind) : undefined;
  if (kind === undefined) return [...errors, 'kind precisa ser script, agent ou person'];

  const extra = proves
    ? ['command', 'isolated'].filter((field) => Object.hasOwn(step, field))
    : delivers ? Object.keys(step).filter((field) => !['kind', 'deliver', 'next'].includes(field)) : [];
  for (const field of extra) {
    errors.push(proves ? `um passo com prove não aceita ${field}: quem roda a prova é o Ovenbird` : `um passo com deliver não aceita ${oneLine(field)}: quem entrega é o Ovenbird, e ele só precisa de next`);
  }
  const known = extra.length === 0 ? step : Object.fromEntries(Object.entries(step).filter(([field]) => !extra.includes(field)));
  errors.push(...checkFields(known, { kind: () => undefined, ...kind.required }, kind.optional));
  if (!isRecord(step.next)) return errors;
  if (declaredVerdicts(step as Step).length === 0) errors.push('next está vazio: falta ao menos um veredito');
  for (const [verdict, target] of Object.entries(step.next)) {
    if (typeof target !== 'string') errors.push(`next.${oneLine(verdict)} precisa ser o nome de um passo`);
    else if (!isTerminal(target) && own(steps, target) === undefined) {
      errors.push(`next.${oneLine(verdict)} leva a ${oneLine(target)}, que não existe`);
    }
  }
  if (step.kind !== 'person') {
    for (const [verdict, field] of Object.entries(LIMITS)) {
      if (step[field] !== undefined && own(step.next, verdict) === undefined) {
        errors.push(`tem ${field}, mas falta o destino de ${verdict} em next`);
      }
    }
  }
  return errors;
}

export function checkFields(value: Fields, required: Record<string, Check>, extra: Record<string, Check> = {}): string[] {
  const errors: string[] = [];
  for (const field of Object.keys(value)) {
    if (own(required, field) ?? own(extra, field)) continue;
    const hint = field === 'model' ? '; o modelo de cada papel fica no RuntimePlan' : '';
    errors.push(`campo desconhecido: ${oneLine(field)}${hint}`);
  }
  for (const [field, check] of Object.entries({ ...required, ...extra })) {
    if (own(value, field) === undefined) {
      if (own(required, field)) errors.push(`falta o campo ${field}`);
      continue;
    }
    const problem = check(value[field]);
    if (problem) errors.push(`${field} ${problem}`);
  }
  return errors;
}

type Graph = Map<string, string[]>;

/** Erros que só aparecem olhando os caminhos: passo solto, caminho sem fim e repetição sem limite. */
function checkPaths(start: unknown, steps: Fields): string[] {
  const all: Graph = new Map();
  const spent: Graph = new Map();
  for (const [name, step] of Object.entries(steps)) {
    all.set(name, exits(step, false));
    spent.set(name, isRecord(step) && step.kind === 'person' ? [] : exits(step, true));
  }
  const errors: string[] = [];

  if (typeof start === 'string' && all.has(start)) {
    const reached = reach(all, [start]);
    for (const name of all.keys()) {
      if (!reached.has(name)) errors.push(`passo ${oneLine(name)}: não pode ser alcançado a partir de ${oneLine(start)}`);
    }
  }

  // Um destino que não existe já é um erro próprio; não vira também "sem fim".
  const backwards: Graph = new Map();
  const ends = new Set<string>();
  for (const [name, targets] of all) {
    for (const target of targets) {
      if (!all.has(target)) ends.add(target);
      backwards.set(target, [...(backwards.get(target) ?? []), name]);
    }
  }
  const finishing = reach(backwards, [...ends]);
  for (const [name, targets] of all) {
    if (targets.length > 0 && !finishing.has(name)) {
      errors.push(`passo ${oneLine(name)}: nenhum caminho dele chega a delivered ou cancelled`);
    }
  }

  for (const cycle of cycles(spent)) {
    errors.push(`passo ${oneLine(cycle[0]!)}: repetição sem limite em ${[...cycle, cycle[0]!].map(oneLine).join(' → ')}`);
  }
  return errors;
}

/**
 * Destinos possíveis de um passo. Com os limites esgotados, um passo com `max_visits` não roda mais
 * e só tem a saída `exhausted`. Uma saída de limite sem o limite nunca acontece. O passo de entrega encerra ele mesmo a
 * volta por `base_changed`: na terceira vez, chama a pessoa.
 */
function exits(step: unknown, limitsSpent: boolean): string[] {
  if (!isRecord(step) || !isRecord(step.next)) return [];
  const targets = Object.entries(step.next).filter(([verdict]) => {
    if (step.kind === 'person') return true;
    if (limitsSpent && step.max_visits !== undefined) return verdict === 'exhausted';
    if (limitsSpent && step.kind === 'script' && Object.hasOwn(step, 'deliver')) return verdict !== 'base_changed';
    return !isLimitVerdict(verdict) || step[LIMITS[verdict]] !== undefined;
  });
  return targets.map(([, target]) => target).filter((target) => typeof target === 'string');
}

export function reach(graph: Graph, from: string[]): Set<string> {
  const seen = new Set(from);
  for (const name of seen) for (const target of graph.get(name) ?? []) seen.add(target);
  return seen;
}

/**
 * Os ciclos do grafo, sem repetir. Podem ser muitos quando se cruzam, então para cada ligação vale o
 * ciclo mais curto que passa por ela: toda ligação que faz parte de uma repetição aparece em algum.
 */
function cycles(graph: Graph): string[][] {
  const order = [...graph.keys()];
  const found = new Map<string, string[]>();
  for (const [from, targets] of graph) {
    for (const to of targets) {
      const path = shortestPath(graph, to, from);
      if (path === undefined) continue;
      const first = path.reduce((a, b) => (order.indexOf(b) < order.indexOf(a) ? b : a));
      const cycle = [...path.slice(path.indexOf(first)), ...path.slice(0, path.indexOf(first))];
      found.set(JSON.stringify(cycle), cycle);
    }
  }
  return [...found.values()];
}

function shortestPath(graph: Graph, from: string, to: string): string[] | undefined {
  const cameFrom = new Map<string, string | undefined>([[from, undefined]]);
  for (const name of cameFrom.keys()) {
    if (name === to) {
      const path: string[] = [];
      for (let step: string | undefined = to; step !== undefined; step = cameFrom.get(step)) path.unshift(step);
      return path;
    }
    for (const target of graph.get(name) ?? []) if (!cameFrom.has(target)) cameFrom.set(target, name);
  }
  return undefined;
}

export function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
