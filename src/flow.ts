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

export function isTerminal(name: string): name is Terminal {
  return (TERMINALS as readonly string[]).includes(name);
}

/** Lê uma chave própria: um passo chamado `constructor` não pode achar nada no protótipo. */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
