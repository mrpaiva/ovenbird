/** O programa de um caso e o que ele precisa ver, ou por que não dá para testá-lo. */
export type CaseProgram = { case: string; command?: string[]; expected?: string; cannot?: string };

export type Proof = {
  number: number;
  cases: CaseProgram[];
  /** Cada arquivo guardado, a partir de `.ovenbird/`, e o resumo dele. */
  files: Record<string, string>;
  /** O que impede a prova de rodar. Com algo aqui, nenhum programa dela roda. */
  problems?: string[];
};

export type Outcome = 'passed' | 'failed' | 'inconclusive' | 'environment';

export type Why = 'different' | 'silent' | 'timeout' | 'memory' | 'missing_code' | 'screen' | 'cannot' | 'not_started';

export type CaseResult = {
  case: string; outcome: Outcome; why?: Why; expected?: string; observed?: string;
  /** O termo de `missing_code`, o prazo, em segundos, ou a última linha: o que falta para dizer o motivo. */
  detail?: string;
  /** A última linha do que ele imprimiu, se passou do prazo. */
  last?: string;
};

/** `unexplained`: saiu com erro e nenhum teste falhou, quando antes o erro tinha um teste que o explicava. */
export type CheckWhy = 'exit' | 'unexplained' | 'timeout' | 'memory' | 'no_report' | 'not_started';

export type CheckResult = {
  check: string; outcome: Outcome; exit: number | null; why?: CheckWhy; detail?: string;
  /** Só com `junit`: sem ele, `exit` é tudo o que se sabe. */
  junit: boolean;
} & Comparison;

/** Um item de `checks` no código de partida. O relatório dele fica na evidência. */
export type BaselineCheck = { check: string; junit: boolean; exit: number; passed: number; known: string[]; last: string };

export type OldResult = { side: 'old'; proof: number; cases: CaseResult[]; evidence?: string };

export type NewResult = {
  side: 'new'; proof: number; cases: CaseResult[]; checks: CheckResult[]; evidence?: string;
  /** O código novo é igual ao de partida: nada rodou. */
  why?: 'unchanged';
  /** O que foi desfeito na cópia antes da prova, porque é protegido: a pessoa pode tê-lo mudado à mão. */
  undone?: string[];
};

export type Comparison = {
  /** Falham agora mais do que falhavam antes. */
  worse: string[];
  /** Passavam antes, e agora sumiram ou foram pulados. */
  missing: string[];
  /** Já falhavam antes. */
  known: string[];
  /** Tantos falham quanto antes, mas podem não ser os mesmos: um foi consertado, e outro com o mesmo nome quebrou. */
  unclear: string[];
  /** Falhavam antes, e agora sumiram ou foram pulados. Não seguram a entrega, mas a pessoa precisa saber. */
  dropped: string[];
  passed: number;
};

/** Um defeito que o revisor aponta: o programa que o mostra, e o que ele veria se o código estivesse certo. */
export type GivenFinding = { text: string; at: string; criterion?: string; command: string[]; expected: string };

/** Uma linha do que o ticket diz que nunca pode acontecer, segundo o revisor. */
export type Guard = { never: string; code: string; test: string };

/** `id` é o da revisão em que ele nasceu, e continua o mesmo quando ele é rodado de novo. */
export type Finding = GivenFinding & {
  id: string;
  confirmed: boolean;
  /** Por que não bloqueia. Só sem `confirmed`. */
  reason?: string;
  observed?: string;
  /** Por que não há o que ele viu no código novo. */
  why?: 'silent' | 'not_started';
  detail?: string;
};

export type ReviewResult = {
  /** Dá nome à pasta dos programas. Ausente quando só os achados de antes foram rodados. */
  number?: number;
  findings: Finding[];
  notes: string[];
  guards: Guard[];
  files?: Record<string, string>;
  evidence?: string;
  /** Regras do repositório que a mudança não segue, fora as que o plano já trazia assim. */
  rules?: ReviewedRule[];
  /** Arquivos de regra que a mudança altera e que o revisor não pôde ver como eram: a diferença não coube no pedido. */
  unread?: string[];
  /** Alguma delas voltou ao planejador. Acontece uma vez por versão do ticket. */
  returned?: true;
};

/** Um achado confirmado e onde estão os programas dele. */
export type Kept = { finding: Finding; number: number };

/** O começo do nome das branches de cada tipo de ticket, quando o repositório tem esse costume. */
export type Prefixes = Partial<Record<string, string>>;

/** Uma regra do repositório que o planejador diz valer para a mudança. `broken` é o motivo de ela não ser seguida. */
export type PlanRule = { text: string; at: string; broken: string; unfound?: true };

/** Uma que o revisor viu a mudança não seguir. Sem `where`, ela não é sobre o código, e só aparece. */
export type ReviewedRule = { text: string; at: string; where: string; why: string; unfound?: true };

/** O que o modelo pede e ninguém preencheu: `boxes`, as caixas vazias; `empty`, partes sem nada; `left`, partes com instruções. */
export type Pending = { boxes: number; empty: string[]; left: string[] };

/** Os casos e os testes do projeto que terminaram assim. */
export function itemsBy({ cases, checks }: NewResult, wanted: Outcome): string[] {
  return [...cases.filter(({ outcome }) => outcome === wanted).map(({ case: id }) => id), ...checks.filter(({ outcome }) => outcome === wanted).map(({ check }) => check)];
}
