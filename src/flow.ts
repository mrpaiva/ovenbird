import { oneLine } from './errors.ts';

export const TERMINALS = ['delivered', 'cancelled'] as const;
export type Terminal = (typeof TERMINALS)[number];

export type ScriptStep = {
  kind: 'script';
  command: string[];
  timeout_seconds?: number;
  max_visits?: number;
  max_same_failure?: number;
  next: Record<string, string>;
};
export type AgentStep = {
  kind: 'agent';
  role: string;
  max_visits?: number;
  max_same_failure?: number;
  next: Record<string, string>;
};
export type PersonStep = { kind: 'person'; question: string; next: Record<string, string> };
export type Step = ScriptStep | AgentStep | PersonStep;

export type Flow = { version: 1; flow: string; start: string; steps: Record<string, Step> };
export type Project = { version: 1; name: string; repository: string; flow: string };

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

export const DEFAULT_TIMEOUT_SECONDS = 1800;

export function timeoutSeconds(step: ScriptStep): number {
  return step.timeout_seconds ?? DEFAULT_TIMEOUT_SECONDS;
}

/** Vereditos que o próprio passo pode devolver. */
export function declaredVerdicts(step: Step): string[] {
  return Object.keys(step.next).filter((verdict) => step.kind === 'person' || !isLimitVerdict(verdict));
}

type Fields = Record<string, unknown>;
type Check = (value: unknown) => string | undefined;

const text: Check = (v) => (typeof v === 'string' && v.trim() !== '' ? undefined : 'precisa ser um texto');
const limit: Check = (v) => (Number.isSafeInteger(v) && (v as number) >= 1 ? undefined : 'precisa ser um inteiro a partir de 1');
const version: Check = (v) => (v === 1 ? undefined : 'precisa ser 1');
const record: Check = (v) => (isRecord(v) ? undefined : 'precisa ser um objeto');
const command: Check = (v) =>
  Array.isArray(v) && v.length > 0 && v[0] !== '' && v.every((part) => typeof part === 'string' && !part.includes('\0'))
    ? undefined
    : 'precisa ser uma lista de textos com o programa e seus argumentos';

const optional = { max_visits: limit, max_same_failure: limit };
const KINDS: Record<string, { required: Record<string, Check>; optional: Record<string, Check> }> = {
  script: { required: { command, next: record }, optional: { ...optional, timeout_seconds: limit } },
  agent: { required: { role: text, next: record }, optional },
  person: { required: { question: text, next: record }, optional: {} },
};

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
  return [...errors, ...checkPaths(value.start, value.steps)];
}

export function checkProject(value: unknown): string[] {
  if (!isRecord(value)) return ['o projeto precisa ser um objeto JSON'];
  return checkFields(value, { version, name: text, repository: text, flow: text });
}

function checkStep(name: string, step: unknown, steps: Fields): string[] {
  const errors: string[] = [];
  if (isTerminal(name)) errors.push('esse nome é reservado para um fim do fluxo');
  if (name.trim() === '') errors.push('o passo precisa de um nome');
  if (!isRecord(step)) return [...errors, 'precisa ser um objeto'];
  const kind = typeof step.kind === 'string' ? own(KINDS, step.kind) : undefined;
  if (kind === undefined) return [...errors, 'kind precisa ser script, agent ou person'];

  errors.push(...checkFields(step, { kind: () => undefined, ...kind.required }, kind.optional));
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

function checkFields(value: Fields, required: Record<string, Check>, extra: Record<string, Check> = {}): string[] {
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

  const reported = new Set<string>();
  for (const name of spent.keys()) {
    if (reported.has(name)) continue;
    const cycle = shortestCycle(spent, name);
    if (cycle === undefined || cycle.some((step) => reported.has(step))) continue;
    for (const step of cycle) reported.add(step);
    errors.push(`passo ${oneLine(name)}: repetição sem limite em ${[...cycle, name].map(oneLine).join(' → ')}`);
  }
  return errors;
}

/**
 * Destinos possíveis de um passo. Com os limites esgotados, um passo com `max_visits` não roda mais
 * e só tem a saída `exhausted`. Uma saída de limite sem o limite nunca acontece.
 */
function exits(step: unknown, limitsSpent: boolean): string[] {
  if (!isRecord(step) || !isRecord(step.next)) return [];
  const targets = Object.entries(step.next).filter(([verdict]) => {
    if (step.kind === 'person') return true;
    if (limitsSpent && step.max_visits !== undefined) return verdict === 'exhausted';
    return !isLimitVerdict(verdict) || step[LIMITS[verdict]] !== undefined;
  });
  return targets.map(([, target]) => target).filter((target) => typeof target === 'string');
}

function reach(graph: Graph, from: string[]): Set<string> {
  const seen = new Set(from);
  for (const name of seen) for (const target of graph.get(name) ?? []) seen.add(target);
  return seen;
}

function shortestCycle(graph: Graph, start: string): string[] | undefined {
  const cameFrom = new Map<string, string>();
  const queue = [start];
  for (const name of queue) {
    for (const target of graph.get(name) ?? []) {
      if (target === start) {
        const path = [name];
        while (path[0] !== start) path.unshift(cameFrom.get(path[0]!)!);
        return path;
      }
      if (cameFrom.has(target)) continue;
      cameFrom.set(target, name);
      queue.push(target);
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
