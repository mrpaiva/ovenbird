import { oneLine } from './system/index.ts';
import { type Check, checkFields, type Flow, offersShort, own, text } from './flow.ts';
import { type Role, roleRuntime, type RuntimePlan } from './runtime.ts';
import type { PathChoice } from './state.ts';

export type ClaudeRuntime = { program: 'claude-code'; model: string; effort: string };
/** O opencode só escreve o código: planejar, provar e revisar continuam com o Claude Code. */
export type OpencodeRuntime = { program: 'opencode'; model: string };

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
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
export function checkWorker(given: Record<string, unknown>, writesCode: boolean): string[] {
  if (given.program !== 'opencode') return checkFields(given, { program: writesCode ? coder : program, model, effort });
  if (!writesCode) return ['program: o opencode só escreve o código; use "claude-code" neste papel'];
  const errors = checkFields(given, { program: coder, model: () => undefined });
  if (own(given, 'model') !== undefined && !isOpencodeModel(given.model)) {
    errors.push('model: com o opencode, o nome começa por opencode/, como opencode/deepseek-v4.1-flash-free');
  }
  return errors;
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
