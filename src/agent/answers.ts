/** O ticket como quem o escreve responde. Quem o põe no formato do arquivo é o Ovenbird: nada fora destes campos chega a ele. */
export type Draft = {
  title: string;
  kind: string;
  problem: string;
  criteria: { id: string; text: string }[];
  cases: { id: string; criterion: string; level: string; action: string; expected: string; uses: string[]; fails_before: boolean }[];
  names: { name: string; text: string }[];
  delivery: { title: string; changes: string; check: string };
  scope: { files: string[]; risk: string[]; after: string[] };
};
/** Um conserto errado que passaria em todos os casos. */
export type WrongFix = { fix: string; passes: string };
/** Quantos consertos errados a segunda leitura pode trazer. */
export const MAX_WRONG = 3;

type Given = Record<string, unknown>;
const say = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown): string[] => list(value).map(say).filter((text) => text !== '');
const records = (value: unknown): Given[] => list(value).map(toRecord);
function toRecord(value: unknown): Given {
  return typeof value === 'object' && value !== null ? value as Given : {};
}

/** Lê a resposta sem julgar: o que falta vira um campo vazio, que a conferência do ticket recusa pelo nome. */
export function toDraft(given: Given): Draft {
  const [delivery, scope] = [toRecord(given.delivery), toRecord(given.scope)];
  return {
    title: say(given.title), kind: say(given.kind), problem: say(given.problem),
    criteria: records(given.criteria).map(({ id, text }) => ({ id: say(id), text: say(text) })),
    cases: records(given.cases).map(({ id, criterion, level, action, expected, uses, fails_before: fails }) => ({
      id: say(id), criterion: say(criterion), level: say(level), action: say(action), expected: say(expected), uses: texts(uses), fails_before: fails === true,
    })),
    names: records(given.names).map(({ name, text }) => ({ name: say(name), text: say(text) })),
    delivery: { title: say(delivery.title), changes: say(delivery.changes), check: say(delivery.check) },
    scope: { files: texts(scope.files), risk: texts(scope.risk), after: texts(scope.after) },
  };
}

/** Por que quem escreve acha que nada deve mudar, com o texto que a pessoa lê. A lista é fechada. */
export const ADVICE_REASONS = {
  already_done: 'já está resolvido',
  configuration: 'resolve-se com configuração',
  contradicts: 'contradiz uma regra ou o objetivo escrito do projeto',
} as const;
/** A recomendação de não mudar nada: o motivo, o porquê, e o que foi visto no projeto, um arquivo por item. */
export type Advice = { reason: keyof typeof ADVICE_REASONS; why: string; seen: { at: string; text: string }[] };

/** Toda resposta de quem escreve, lida pelo que ela diz. Um motivo fora da lista, um porquê vazio ou nenhum item completo não valem. */
export function toAdvice(value: unknown): Advice | undefined {
  const { reason, why, seen } = toRecord(value);
  if (typeof reason !== 'string' || !Object.hasOwn(ADVICE_REASONS, reason)) return undefined;
  const items = records(seen).map(({ at, text: seenText }) => ({ at: say(at), text: say(seenText) })).filter(({ at, text: seenText }) => at !== '' && seenText !== '');
  const because = say(why);
  return because === '' || items.length === 0 ? undefined : { reason: reason as Advice['reason'], why: because, seen: items };
}
