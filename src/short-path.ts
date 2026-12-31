import { type Attention, type PathChoice, type RunState } from './state.ts';
import { oneLine } from './errors.ts';
import { pathWords, readAttention, type Changed } from './attention.ts';
import { joinSome } from './text.ts';
import { RISK_NAMES, type Scope } from './ticket.ts';

/** O que ainda é um ticket pequeno, e a mudança que cabe nele. Os testes e a documentação não contam. */
const MAX_FILES = 3;
const MAX_CASES = 5;
const MAX_LINES = 200;

/** `tax` e `taxes`, `currency` e `currencies`, `price` e `prices`, `permissao` e `permissoes`. */
const toPlural = (word: string): string => (/ao$/.test(word) ? `${word.slice(0, -2)}oes` : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : /(s|x|z|r|ch|sh)$/.test(word) ? `${word}es` : `${word}s`);
const plural = (words: string): Set<string> => new Set(words.split(/\s+/).filter((word) => word !== '').flatMap((word) => [word, `${word}s`, toPlural(word)]));
/**
 * Palavras inteiras, sem acento, que falam de um risco num caminho ou no texto do ticket. Um alarme falso só leva ao caminho
 * completo; o que elas marcam em repositórios de verdade está em `docs/criterios-caminho-curto.md`.
 */
const WORDS: Record<'login' | 'permission' | 'money' | 'data', Set<string>> = {
  login: plural('login logout signin signout signup auth oauth authentication autenticacao password passwd senha credential credencial credenciais jwt'),
  permission: plural('permission permissao role rbac acl authorization autorizacao admin administrator administrador policy guard'),
  money: plural(`money dinheiro price pricing preco payment pagamento checkout billing charge cobranca invoice fatura faturamento boleto pix refund reembolso estorno
    currency moeda tax imposto discount desconto coupon cupom cupons salary salario payroll wallet carteira cart carrinho stripe paypal frete`),
  data: plural('schema migration migracao migrate prisma sql database db backup'),
};
const MONEY_SIGN = /R\$|US\$|€|£/;

/** Arquivos que dizem de que o projeto depende. */
const DEPENDENCY = [
  /^(package(-lock)?|npm-shrinkwrap|composer|deno)\.json$/, /^(composer|yarn|poetry|uv|cargo|gemfile|pipfile|deno|bun|packages)\.lock(\.json)?$/, /^pnpm-lock\.yaml$/, /^bun\.lockb$/, /^go\.(mod|sum)$/,
  /^requirements.*\.(txt|in)$/, /^(pyproject|cargo)\.toml$/, /^(gemfile|pipfile)$/, /^pom\.xml$/, /^build\.gradle(\.kts)?$/, /\.(cs|fs|vb)proj$/, /^directory\.packages\.props$/, /^packages\.config$/,
];

/** Um arquivo de teste, pela pasta ou pelo nome. */
export function isTest(file: string): boolean {
  const parts = file.split('/');
  const name = parts.pop()!;
  return parts.some((dir) => /^(tests?|__tests__|specs?|e2e)$/i.test(dir) || /\.Tests?$/.test(dir)) || /[._-](test|spec)s?\.[^.]+$/i.test(name) || /^test_.+\.py$/.test(name) || /Tests?\.[a-z]+$/.test(name);
}

/** O README, o histórico de versões e o que mora na pasta da documentação. Outro texto conta como código: pode ser a instrução de um agente. */
export function isDocs(file: string): boolean {
  const dirs = file.split('/');
  const name = dirs.pop()!;
  return /^(readme|changelog)(\.(md|rst|adoc))?$/i.test(name) || (/\.(md|rst|adoc)$/i.test(name) && dirs.some((dir) => /^(docs?|\.specs)$/i.test(dir)));
}

/** O que conta no tamanho de um ticket e de uma mudança. */
const isCounted = (file: string): boolean => !isTest(file) && !isDocs(file);
/** Uma spec aprovada não muda sem aviso, nem no curto. */
const isSpec = (file: string): boolean => file.toLowerCase().split('/').slice(0, -1).includes('.specs');

export function isDependency(file: string): boolean {
  const name = file.split('/').at(-1)!.toLowerCase();
  return DEPENDENCY.some((pattern) => pattern.test(name));
}

/** De que risco um texto fala, com a palavra que o diz. */
export function risksIn(text: string): string[] {
  const words = pathWords(text);
  return Object.entries(WORDS).flatMap(([risk, known]) => {
    const word = words.find((one) => known.has(one)) ?? (risk === 'money' ? MONEY_SIGN.exec(text)?.[0] : undefined);
    return word === undefined ? [] : [`${RISK_NAMES[risk as keyof typeof WORDS]} (${word})`];
  });
}

/** O que há de risco em cada arquivo: a marca de `Leia com atenção`, as palavras no caminho e as dependências. */
function fileRisks(changes: readonly Changed[]): string[] {
  const marks = readAttention(changes);
  return changes.flatMap(({ file }) => {
    const words = risksIn(file);
    // A marca diz menos que a palavra quando as duas falam de login.
    const why = [
      ...(words.length === 0 ? [] : [`fala de ${words.join(' e de ')}`]),
      ...marks.filter((mark: Attention) => mark.file === file && !(mark.why === 'login ou permissão' && words.length > 0)).map((mark) => mark.why),
      ...(isDependency(file) ? ['diz de que o projeto depende'] : []),
    ];
    return why.length === 0 ? [] : [`${oneLine(file)} ${why.map((text) => (text.startsWith('fala') || text.startsWith('diz') ? text : `mexe em: ${text}`)).join(', ')}`];
  });
}

export type Suggestion = {
  path: PathChoice;
  /** O curto não vale, mesmo que a pessoa queira. */
  locked: boolean;
  /** Por que o completo. No curto, o que o ticket tem. */
  reasons: string[];
};
export type Asked = { scope: Scope | undefined; cases: number; title: string; criteria: readonly string[]; changes: string };

const some = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** O que vai no lugar do número quando nenhum arquivo previsto conta. `isDocs` é testado antes, para que `tests/README.md` valha como documentação. */
function sizeText(files: readonly string[]): string {
  const count = files.filter(isCounted).length;
  if (count > 0) return some(count, 'arquivo previsto', 'arquivos previstos');
  if (files.every(isDocs)) return 'só documentação';
  if (files.some(isDocs)) return 'só testes e documentação';
  return 'só testes';
}

/** Que caminho o ticket pede. `files` são os arquivos previstos, com o que há neles no commit de partida. */
export function suggestPath({ scope, cases, title, criteria, changes }: Asked, files: readonly Changed[]): Suggestion {
  if (scope === undefined) return { path: 'full', locked: true, reasons: ['o ticket não tem a seção ## Scope, com os arquivos previstos'] };
  const spoken = risksIn([title, ...criteria, changes].join('\n'));
  const risky = [
    ...(scope.risk.length === 0 ? [] : [`o ticket declara risco de ${scope.risk.map((risk) => RISK_NAMES[risk]).join(', ')}`]),
    ...fileRisks(files),
    ...(spoken.length === 0 ? [] : [`o ticket fala de ${spoken.join(' e de ')}`]),
  ];
  if (risky.length > 0) return { path: 'full', locked: true, reasons: risky };
  const count = scope.files.filter(isCounted).length;
  const big = [
    ...(count > MAX_FILES ? [`são ${count} arquivos previstos, fora testes e documentação, e o curto é para até ${MAX_FILES}`] : []),
    ...(cases > MAX_CASES ? [`são ${cases} casos, e o curto é para até ${MAX_CASES}`] : []),
  ];
  if (big.length > 0) return { path: 'full', locked: false, reasons: big };
  return { path: 'short', locked: false, reasons: [sizeText(scope.files), some(cases, 'caso', 'casos'), 'nenhum risco'] };
}

export const LOCKED = 'o curto não vale para este ticket';

export function suggestionLine({ path, locked, reasons }: Suggestion): string {
  if (path === 'short') return `caminho sugerido: curto (${reasons.join(', ')})`;
  return `caminho sugerido: completo, porque ${joinSome(reasons)}${locked ? `; ${LOCKED}` : ''}`;
}

export type Widened = { widened: string[]; risks: string[] };

/** A mudança passou do que o ticket previa? `lines` são as que entraram e saíram de cada arquivo. */
export function judgeChange({ files }: Scope, changes: readonly (Changed & { lines: number })[]): Widened {
  const risks = fileRisks(changes);
  const extra = changes.filter(({ file }) => (isCounted(file) || isSpec(file)) && !files.includes(file)).map(({ file }) => oneLine(file));
  const lines = changes.filter(({ file }) => isCounted(file)).reduce((sum, change) => sum + change.lines, 0);
  return {
    widened: [
      ...risks,
      ...(extra.length === 0 ? [] : [`${joinSome(extra)}, fora dos arquivos previstos`]),
      ...(lines > MAX_LINES ? [`são ${lines} linhas mudadas fora dos testes e da documentação, e o curto é para até ${MAX_LINES}`] : []),
    ],
    risks,
  };
}

/** Por onde a execução vai, para o `status` e o texto da entrega. Nada, num fluxo que não oferece o curto. */
export function pathText({ path, widened, proof }: Pick<RunState, 'path' | 'widened' | 'proof'>): string | undefined {
  if (path === undefined) return undefined;
  if (path === 'short') return 'curto';
  if (widened === undefined) return 'completo';
  const redo = widened.risky ? `; a prova ${proof === undefined ? 'vai ser' : 'foi'} refeita` : '';
  return `completo desde ${oneLine(widened.step)}: ${widened.reasons.join('; ')}${redo}`;
}
