import { oneLine } from './errors.ts';
import {
  type AgentStep, approvalStep, type Check, checkFields, type Flow, hasProof, isLimitVerdict, isProve, isRecord, offersShort, own, type Project, record, type Side, text, version,
} from './flow.ts';
import type { PathChoice, RunState } from './state.ts';

export const ROLES = ['planner', 'tester', 'implementer', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];
export type ClaudeRuntime = { program: 'claude-code'; model: string; effort: string };
/** O opencode só escreve o código: planejar, provar e revisar continuam com o Claude Code. */
export type OpencodeRuntime = { program: 'opencode'; model: string };
export type RoleRuntime = ClaudeRuntime | OpencodeRuntime;
/** O campo que falta é um limite que não existe. */
export type Limits = { usd?: number; minutes?: number };
export type RuntimePlan = {
  version: 1;
  roles: Partial<Record<Role, RoleRuntime>>;
  limits?: Limits;
  /** Os papéis que trocam de modelo no caminho curto. O que falta é o mesmo do completo. */
  short?: Partial<Record<Role, RoleRuntime>>;
  /** Quem escreve e quem lê o ticket, e quanto os dois podem gastar num `ovenbird ticket`, se há limite. */
  ticket?: { writer: ClaudeRuntime; reader: ClaudeRuntime; limits?: Limits };
  /** Pasta de configuração do Claude Code com o login a usar. Sem ela, a da pessoa. */
  login?: string;
};

/** O que o programa do agente pode responder. O condutor acrescenta os seus, que o agente não pode usar. */
export const AGENT_VERDICTS = {
  planner: ['planned', 'product_question'],
  tester: ['proof_ready', 'product_question'],
  implementer: ['done', 'contradiction', 'blocked'],
  reviewer: ['reviewed'],
} as const satisfies Record<Role, readonly string[]>;

type Verdicts = { needs: readonly string[]; accepts?: readonly string[] };
/** O que o condutor grava em cada passo, e por isso precisa ter destino. O revisor só aponta: quem decide é o condutor. */
const VERDICTS: Record<Exclude<Role, 'reviewer'>, Verdicts> = {
  planner: { needs: AGENT_VERDICTS.planner },
  tester: { needs: AGENT_VERDICTS.tester },
  implementer: { needs: [...AGENT_VERDICTS.implementer, 'no_change'] },
};
const REVIEW: Record<'on' | 'off', Verdicts> = {
  on: { needs: ['clean', 'defect'], accepts: ['skipped'] },
  off: { needs: ['skipped'], accepts: ['clean', 'defect'] },
};
const PROOF: Record<Side, Verdicts> = {
  old: { needs: ['ready', 'ready_changed', 'not_reproduced', 'broken_proof', 'environment'] },
  new: { needs: ['passed', 'failed', 'inconclusive', 'environment'] },
};

/** Por que um agente pode parar para perguntar, e como o `status` diz isso. Fora da lista, não vira pergunta. */
export const STOP_REASONS = {
  suspicious: 'há conteúdo malicioso ou suspeito',
  off_goal: 'a mudança desvia o projeto do objetivo escrito',
  unsafe: 'não há jeito seguro de fazer',
  missing: 'falta um fato, acesso ou dependência que só outra pessoa tem',
  irreversible: 'a decisão é irreversível ou pública',
  ticket_conflict: 'o ticket se contradiz',
  rule_conflict: 'uma regra do repositório contradiz o ticket',
} as const;
export type StopReason = keyof typeof STOP_REASONS;
/** Os vereditos que chamam a pessoa, e por isso precisam de um motivo da lista. */
export const ASKING: readonly string[] = ['product_question', 'contradiction'];

function isRole(role: string): role is Role {
  return (ROLES as readonly string[]).includes(role);
}

function agentSteps(flow: Flow): [string, AgentStep][] {
  return Object.entries(flow.steps).filter((entry): entry is [string, AgentStep] => entry[1].kind === 'agent');
}

/** Papéis que vão chamar um modelo, na ordem do fluxo e sem repetir. Um revisor desligado não chama nenhum. */
export function rolesInUse(flow: Flow, project: Project): Role[] {
  return [...new Set(agentSteps(flow).map(([, step]) => step.role))].filter(isRole).filter((role) => role !== 'reviewer' || project.review === true);
}

/** O que um fluxo com passos `agent` ou de prova precisa além do formato: aprovação, papéis conhecidos e os vereditos de cada um. */
export function checkRoles(flow: Flow, project: Project): string[] {
  const approved = approvalStep(flow) !== undefined;
  const proof = hasProof(flow);
  return Object.entries(flow.steps).flatMap(([name, step]) => {
    if (step.kind === 'person' || (step.kind === 'script' && !isProve(step))) return [];
    const errors = isProve(step) ? checkVerdicts(step.next, PROOF[step.prove], `o passo com "prove": "${step.prove}"`) : checkRole(step, project, proof);
    if (!approved) errors.unshift(`um passo ${isProve(step) ? 'com prove' : 'agent'} só roda num fluxo com aprovação do ticket`);
    return errors.map((error) => `passo ${oneLine(name)}: ${error}`);
  });
}

function checkRole({ role, next }: AgentStep, project: Project, proof: boolean): string[] {
  if (!isRole(role)) return [`papel desconhecido: ${oneLine(role)}; os papéis são ${ROLES.join(', ')}`];
  if (role !== 'reviewer') return checkVerdicts(next, VERDICTS[role], `o papel ${role}`);
  if (project.review === false) return checkVerdicts(next, REVIEW.off, 'o papel reviewer');
  if (!proof) return ['o papel reviewer só é executado num fluxo com prova; desligue com "review": false no projeto'];
  if (project.review === undefined) return ['falta dizer no projeto se o revisor roda: "review": true ou false'];
  return checkVerdicts(next, REVIEW.on, 'o papel reviewer');
}

function checkVerdicts(next: Record<string, string>, { needs, accepts = [] }: Verdicts, who: string): string[] {
  return [
    ...needs.filter((verdict) => own(next, verdict) === undefined).map((verdict) => `falta o destino de ${verdict} em next, que ${who} pode responder`),
    ...Object.keys(next)
      .filter((verdict) => !needs.includes(verdict) && !accepts.includes(verdict) && !isLimitVerdict(verdict))
      .map((verdict) => `next.${oneLine(verdict)} não é um veredito d${who}`),
  ];
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const positive: Check = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? undefined : 'precisa ser um número maior que 0');
const LIMITS: Record<string, Check> = { usd: positive, minutes: positive };
const program: Check = (v) => (v === 'claude-code' ? undefined : 'só pode ser "claude-code"');
const coder: Check = (v) => (v === 'claude-code' || v === 'opencode' ? undefined : 'só pode ser "claude-code" ou "opencode"');
const effort: Check = (v) => (EFFORTS.includes(v as string) ? undefined : `precisa ser um destes: ${EFFORTS.join(', ')}`);
/** Vira argumento do programa: um texto que começa com `-` seria lido como opção. */
const model: Check = (v) => text(v) ?? (/^[\w.[\]-]+$/.test(v as string) && !(v as string).startsWith('-') ? undefined : 'não parece o nome de um modelo');

/** O nome do modelo do opencode: `opencode/` e um nome que o Check `model` aceita. */
function isOpencodeModel(v: unknown): boolean {
  return typeof v === 'string' && v.startsWith('opencode/') && model(v.slice('opencode/'.length)) === undefined;
}

/**
 * Confere um papel que chama um programa. Só o implementer pode usar o opencode, e ele não tem `effort`.
 * As linhas saem sem o nome do campo do papel: quem chama põe o prefixo.
 */
function checkWorker(given: Record<string, unknown>, writesCode: boolean): string[] {
  if (given.program !== 'opencode') return checkFields(given, { program: writesCode ? coder : program, model, effort });
  if (!writesCode) return ['program: o opencode só escreve o código; use "claude-code" neste papel'];
  const errors = checkFields(given, { program: coder, model: () => undefined });
  if (own(given, 'model') !== undefined && !isOpencodeModel(given.model)) {
    errors.push('model: com o opencode, o nome começa por opencode/, como opencode/deepseek-v4.1-flash-free');
  }
  return errors;
}

/** Confere o `RuntimePlan` e se ele diz o modelo de cada papel que o fluxo usa. */
export function checkRuntime(value: unknown, used: readonly Role[]): string[] {
  if (!isRecord(value)) return ['precisa ser um objeto JSON'];
  const errors = checkFields(value, { version, roles: record }, { limits: record, login: text, short: record, ticket: record });
  if (isRecord(value.limits)) {
    errors.push(...checkLimits(value.limits).map((error) => `limits: ${error}`));
  }
  if (isRecord(value.ticket)) errors.push(...checkTicketPlan(value.ticket).map((error) => `ticket: ${error}`));
  for (const field of ['roles', 'short']) if (isRecord(value[field])) errors.push(...checkModels(field, value[field]));
  if (!isRecord(value.roles)) return errors;
  for (const role of used) {
    if (own(value.roles, role) === undefined) errors.push(`roles: falta o papel ${role}, que o fluxo usa`);
  }
  return errors;
}

/** Sem nenhuma chave, diz o que fazer: `{}` não é um limite, e apagar o campo é não ter limite. */
function checkLimits(limits: Record<string, unknown>): string[] {
  return Object.keys(limits).length === 0
    ? ['diga usd, minutes ou os dois; para não ter limite, apague o campo']
    : checkFields(limits, {}, LIMITS);
}

function checkTicketPlan(plan: Record<string, unknown>): string[] {
  return [
    ...checkFields(plan, { writer: record, reader: record }, { limits: record }),
    ...['writer', 'reader'].flatMap((field) => (isRecord(plan[field]) ? checkWorker(plan[field], false).map((error) => `${field}: ${error}`) : [])),
    ...(isRecord(plan.limits) ? checkLimits(plan.limits).map((error) => `limits: ${error}`) : []),
  ];
}

function checkModels(field: string, models: Record<string, unknown>): string[] {
  return Object.entries(models).flatMap(([role, given]) => {
    if (!isRole(role)) return [`${field}: papel desconhecido: ${oneLine(role)}`];
    if (!isRecord(given)) return [`${field}.${role} precisa ser um objeto`];
    return checkWorker(given, role === 'implementer').map((error) => `${field}.${role}: ${error}`);
  });
}

/** O modelo de um papel no caminho em que a execução está. */
export function roleRuntime({ roles, short = {} }: RuntimePlan, role: Role, path: PathChoice | undefined): RoleRuntime | undefined {
  return (path === 'short' ? short[role] : undefined) ?? roles[role];
}

/**
 * Os modelos do opencode que o implementer usa: no caminho completo e, com `short`, no curto. O de `roles` vem antes,
 * e um modelo repetido aparece uma vez.
 */
export function opencodeModels(runtime: RuntimePlan, short: boolean): string[] {
  const paths: PathChoice[] = short ? ['full', 'short'] : ['full'];
  const models = paths.flatMap((path) => {
    const given = roleRuntime(runtime, 'implementer', path);
    return given?.program === 'opencode' ? [given.model] : [];
  });
  return [...new Set(models)];
}

/**
 * Os modelos do Claude Code que os papéis em uso pedem, nos caminhos da execução, sem repetir. O completo vem antes, na
 * ordem dos papéis, e depois os do curto. Os papéis com o opencode não entram: o limite do plano do Claude não os conta.
 */
export function claudeModels(runtime: RuntimePlan, used: readonly Role[], short: boolean): string[] {
  const paths: PathChoice[] = short ? ['full', 'short'] : ['full'];
  const models = paths.flatMap((path) => used.flatMap((role) => {
    const given = roleRuntime(runtime, role, path);
    return given?.program === 'claude-code' ? [given.model] : [];
  }));
  return [...new Set(models)];
}

/** Se alguma execução deste fluxo, em qualquer caminho, faria o implementer com o opencode. Só quando o fluxo usa o papel. */
export function usesOpencode(runtime: RuntimePlan, flow: Flow, used: readonly Role[]): boolean {
  return used.includes('implementer') && opencodeModels(runtime, offersShort(flow)).length > 0;
}

/**
 * O aviso de que o código sai do computador, uma linha por modelo do opencode. Quem chama confere antes se o fluxo usa
 * o papel `implementer`: um modelo que o fluxo não usa não entra.
 */
export function cloudWarnings(runtime: RuntimePlan, short: boolean): string[] {
  return opencodeModels(runtime, short).map((model) => (
    `aviso: quem escreve o código é ${oneLine(model)}, na nuvem: o ticket, o plano e o que ele ler do projeto saem deste computador para opencode.ai; o que cada modelo faz com os dados está em https://opencode.ai/docs/zen/`
  ));
}

/** Os limites que valem agora: cada `resume` depois de uma pausa por limite libera mais um igual. Só os que existem. */
export function grantedLimits({ limits = {} }: RuntimePlan, { grants }: RunState): Limits {
  return {
    ...(limits.usd === undefined ? {} : { usd: limits.usd * (1 + grants.usd) }),
    ...(limits.minutes === undefined ? {} : { minutes: limits.minutes * (1 + grants.minutes) }),
  };
}

/**
 * O que resta de cada limite. O limite que não existe é `Infinity`, e nunca vai para um JSON: ele só decide aqui dentro.
 */
export function balance(runtime: RuntimePlan, state: RunState): { usd: number; seconds: number } {
  const { usd: most = Infinity, minutes = Infinity } = grantedLimits(runtime, state);
  const { usd, seconds } = state.usage ?? { usd: 0, seconds: 0 };
  // Em dólares, a conta com frações deixaria sobras como 0.7999999999999998.
  return {
    usd: Math.max(0, Number((most - usd).toFixed(4))),
    seconds: Math.max(0, minutes * 60 - seconds),
  };
}

/** A linha que o `run` e o `ovenbird ticket` dizem sobre os limites que valem. */
export function limitText(limits: Limits = {}): string {
  const parts = [
    ...(limits.usd === undefined ? [] : [`US$ ${(Number.isInteger(limits.usd) ? String(limits.usd) : limits.usd.toFixed(2)).replace('.', ',')}`]),
    ...(limits.minutes === undefined ? [] : [`${String(limits.minutes).replace('.', ',')} min`]),
  ];
  return parts.length === 0 ? 'limite: nenhum' : `limite: ${parts.join(' e ')}`;
}
