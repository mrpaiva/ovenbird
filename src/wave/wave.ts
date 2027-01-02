import { scan, type TemplateLine, visible } from '../repository/index.ts';
import { approvalStep, checkFields, deliverStep, type Flow, isInside, isRecord, joinItems, reach, text, type Check, type Fields, version } from '../run/index.ts';
import { oneLine } from '../system/index.ts';
import type { After } from '../ticket/index.ts';

/** Uma issue da onda, como o arquivo a diz. `after` e `allows` podem faltar. */
export type WaveIssue = { issue: string; criteria: number[]; after?: string[]; allows?: string[]; ticket: string };
/** A onda inteira, já conferida no formato. */
export type Wave = { version: 1; name: string; project: string; spec: string; issues: WaveIssue[] };

/** O que uma issue pode liberar, na ordem do ticket. */
export const ALLOWS = ['dados', 'login ou permissão', 'dinheiro', 'dependência', 'roda sozinho', 'atualização automática', 'regra do repositório'];

const ISSUE = /^#[1-9]\d*$/;
const NAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const APPROVAL = /^\*\*Approved\*\*:\s*(\d{4}-\d{2}-\d{2})\s+-\s+user: "[^"]*[^"\s][^"]*"/;
const CRITERION = /^(\d+)\.\s+\S/;

const name: Check = (v) => (typeof v === 'string' && NAME.test(v) ? undefined : 'só aceita letras minúsculas sem acento, números e hífen');
const spec: Check = (v) => (text(v) === undefined && typeof v === 'string' && !v.includes('\0') && !v.endsWith('/') && isInside(v)
  ? undefined
  : 'precisa ser um caminho relativo dentro do repositório');
const issues: Check = (v) => (Array.isArray(v) && v.length > 0 ? undefined : 'precisa ser uma lista com ao menos uma issue');
const issueId: Check = (v) => (typeof v === 'string' && ISSUE.test(v) ? undefined : 'precisa ser como "#46"');
const criteria: Check = (v) => (Array.isArray(v) && v.length > 0 && v.every((n) => Number.isSafeInteger(n) && n >= 1) && new Set(v).size === v.length
  ? undefined
  : 'precisa ser uma lista de números inteiros a partir de 1, sem repetir');
const afters: Check = (v) => (Array.isArray(v) && v.every((one) => typeof one === 'string' && ISSUE.test(one)) && new Set(v).size === v.length
  ? undefined
  : 'precisa ser uma lista de issues como "#46", sem repetir');
const allowed: Check = (v) => (Array.isArray(v) && v.every((one) => ALLOWS.includes(one)) && new Set(v).size === v.length
  ? undefined
  : `só aceita, sem repetir: ${ALLOWS.join(', ')}`);

const ITEM: Record<string, Check> = { issue: issueId, criteria, ticket: text };
const ITEM_OPTIONAL: Record<string, Check> = { after: afters, allows: allowed };

/** O formato do arquivo: campos, tipos e a forma de cada item. Não olha a lista como um todo nem a spec. */
export function checkFormat(value: unknown): string[] {
  if (!isRecord(value)) return ['a onda precisa ser um objeto JSON'];
  const errors = checkFields(value, { version, name, project: text, spec, issues });
  if (!Array.isArray(value.issues)) return errors;
  value.issues.forEach((item: unknown, index: number) => {
    if (!isRecord(item)) {
      errors.push(`issues: o item ${index + 1}: precisa ser um objeto`);
      return;
    }
    // O erro de cada item começa pela issue, se ela é certa; senão, pela posição dele na lista.
    const prefix = issueId(item.issue) === undefined ? `${String(item.issue)}: ` : `issues: o item ${index + 1}: `;
    errors.push(...checkFields(item as Fields, ITEM, ITEM_OPTIONAL).map((error) => `${prefix}${error}`));
  });
  return errors;
}

/**
 * O que se viu de cada issue de `after` que não está na lista: a issue como o `after` a escreve, o que se vê dela, se a
 * entrega já está na branch de partida, e se deu para conferir. `start` é o nome curto da branch de partida.
 */
export type Outside = { start?: string; items: readonly { on: string; text: string; joined: boolean; known: boolean }[] };

/** As issues de fora da lista cuja entrega já está na branch de partida: elas contam como prontas. */
export function joinedIssues(outside: Outside): Set<string> {
  return new Set(outside.items.filter(({ joined }) => joined).map(({ on }) => on));
}

/**
 * A linha de uma issue de fora da lista, quando ela não conta como pronta. Sem o que se viu, diz só que ela não está na
 * onda; sem dizer se foi entregue, diz o motivo; com o que se viu, diz em que pé ela está na partida.
 */
function outsideLine(issue: string, target: string, { start, items }: Outside): string | undefined {
  const seen = items.find(({ on }) => on === target);
  if (seen === undefined) return `${issue}: ${target} não está nesta onda`;
  if (seen.joined) return undefined;
  if (!seen.known) return `${issue}: ${target} não está nesta onda, e não deu para conferir se já foi entregue: ${seen.text.replace(/^não deu para conferir: /, '')}`;
  return `${issue}: ${target} não está nesta onda nem na ${start ?? 'branch de partida'}: ${seen.text}`;
}

/**
 * O que a lista tem de errado como um todo: issue repetida, `after` fora da onda e voltas. Voltas só são procuradas
 * quando não há issue repetida, porque o grafo fica ambíguo. `outside` diz o que se viu das issues de fora da lista.
 */
export function listProblems(issues: readonly WaveIssue[], outside: Outside = { items: [] }): string[] {
  const ids = issues.map(({ issue }) => issue);
  const repeated = [...new Set(ids.filter((id) => ids.indexOf(id) !== ids.lastIndexOf(id)))];
  const found = repeated.map((id) => `${id} aparece mais de uma vez em issues`);
  for (const { issue, after = [] } of issues) {
    for (const target of after) {
      if (ids.includes(target)) continue;
      const line = outsideLine(issue, target, outside);
      if (line !== undefined) found.push(line);
    }
  }
  if (repeated.length === 0) found.push(...loopLines(issues));
  return [...new Set(found)];
}

/** O que cada issue da onda espera: a ligação de `after` de cada uma. */
function graphOf(issues: readonly WaveIssue[]): Map<string, string[]> {
  return new Map(issues.map(({ issue, after = [] }): [string, string[]] => [issue, after]));
}

/**
 * Os erros do `after` de um ticket, sem a issue, que quem chama põe. Só vale o que a onda já garante, direta ou
 * indiretamente. Com issue repetida na lista, a comparação não é feita: só sai o item vazio, se houver.
 */
export function afterProblems(issues: readonly WaveIssue[], issue: string, after: After | undefined): string[] {
  if (after === undefined) return [];
  const found = after.items.includes('')
    ? [`ticket: linha ${after.line}: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem ""`]
    : [];
  const ids = issues.map(({ issue: id }) => id);
  if (new Set(ids).size !== ids.length) return found;
  const graph = graphOf(issues);
  const awaited = reach(graph, graph.get(issue) ?? []);
  for (const item of after.items) {
    if (item !== '' && !awaited.has(item)) found.push(`o ticket depende de ${oneLine(item)}, que não está em after na onda`);
  }
  return found;
}

/** Uma linha por grupo de issues que esperam umas pelas outras. Quem só espera por um grupo, ou está entre dois, não aparece. */
function loopLines(issues: readonly WaveIssue[]): string[] {
  const graph = graphOf(issues);
  const ids = issues.map(({ issue }) => issue);
  const reached = new Map(ids.map((id): [string, Set<string>] => [id, reach(graph, graph.get(id) ?? [])]));
  const placed = new Set<string>();
  const lines: string[] = [];
  for (const id of ids) {
    if (placed.has(id) || !reached.get(id)!.has(id)) continue;
    const group = ids.filter((other) => reached.get(id)!.has(other) && reached.get(other)!.has(id));
    for (const other of group) placed.add(other);
    if (group.length === 1) lines.push(`${id} espera por ela mesma`);
    else lines.push(`${joinItems(group)} esperam ${group.length === 2 ? 'uma pela outra' : 'umas pelas outras'}`);
  }
  return lines;
}

/** Uma data que existe no calendário: 30 de fevereiro, ou o mês 13, não existem. `Date` leva o 30 de fevereiro para março, e a volta ao texto pega isso. */
function isDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

/**
 * Se a linha `at` já começa dentro de um comentário HTML. A marca `comment` de uma linha não basta: `scan` a põe antes de
 * saber se o comentário fecha no parágrafo, e ela é falsa com texto depois do `-->` e dentro de um bloco HTML como `<div>`.
 * Por isso o `scan` lê o que vem antes, e depois cada linha do parágrafo, até ver se o comentário fecha ou se era texto.
 */
function startsHidden(lines: readonly TemplateLine[], at: number): boolean {
  const before = lines.slice(0, at).map(({ text }) => text);
  if (!before.some((text) => text.includes('<!--'))) return false;
  if (scan(before.join('\n')).open === 'um comentário') return true;
  for (const { text } of lines.slice(at)) {
    const { lines: read, open } = scan([...before, text.replaceAll('-->', 'x')].join('\n'));
    if (open === 'um comentário' || !read.at(-1)!.comment) return false;
    if (text.includes('-->')) return true;
    before.push(text);
  }
  return false;
}

/**
 * A linha de aprovação como a página a mostra. Um `<!--` entre crases, ou que não fecha no parágrafo, é texto: vira `xxxx`
 * só para `visible` não o apagar. `alone` deixa na linha só aquela marca sem fecho, e o `scan` diz se ela abre um comentário.
 */
function shownApproval(lines: readonly TemplateLine[], at: number): string {
  let shown = lines[at]!.text;
  for (let start = shown.indexOf('<!--'); start !== -1; start = shown.indexOf('<!--', start)) {
    const after = shown.slice(start + 4);
    const end = after.indexOf('-->');
    const alone = `${shown.slice(0, start)}<!--${after.replaceAll('-->', 'x').replaceAll('<!--', 'x')}`;
    const isComment = scan(alone).lines[0]!.open && (end !== -1 || startsHidden(lines, at + 1));
    if (isComment && end === -1) break;
    if (!isComment) shown = `${shown.slice(0, start)}xxxx${after}`;
    start += isComment ? 4 + end + 3 : 4;
  }
  return visible(shown);
}

/** A linha de aprovação que vale: a primeira que começa por `**Approved**:` antes do primeiro título de nível 2, e que não está escondida. */
const approvalOf = (lines: readonly TemplateLine[]): string | undefined => {
  for (const [at, line] of lines.entries()) {
    if (line.level === 2) break;
    if (!line.code && line.text.startsWith('**Approved**:') && !startsHidden(lines, at)) return shownApproval(lines, at);
  }
  return undefined;
};

/** Os erros da spec: não aprovada, ou critério pedido que não está nela, ou que está mais de uma vez. */
export function specProblems({ spec: file, issues: list }: Pick<Wave, 'spec' | 'issues'>, content: string): string[] {
  const { lines } = scan(content.replace(/^\uFEFF/, ''));
  const shown = oneLine(file);
  const errors: string[] = [];
  const approval = approvalOf(lines);
  const dated = approval === undefined ? null : APPROVAL.exec(approval);
  if (dated === null || !isDay(dated[1]!)) errors.push(`a spec ${shown} não está aprovada`);

  const counts = new Map<string, number>();
  let inside = false;
  for (const [at, line] of lines.entries()) {
    if (line.level === 1 || line.level === 2) {
      inside = line.level === 2 && line.title === 'Criteria';
      continue;
    }
    if (!inside || line.code) continue;
    if (!CRITERION.test(line.text) || startsHidden(lines, at)) continue;
    const match = CRITERION.exec(visible(line.text));
    if (match !== null) counts.set(match[1]!, (counts.get(match[1]!) ?? 0) + 1);
  }
  if (counts.size === 0) return [...new Set([...errors, `a spec ${shown} não tem critérios numerados em ## Criteria`])];

  for (const { issue, criteria: wanted } of list) {
    for (const number of wanted) {
      const seen = counts.get(String(number)) ?? 0;
      if (seen === 0) errors.push(`${issue}: a spec ${shown} não tem o critério ${number}`);
      else if (seen > 1) errors.push(`${issue}: o critério ${number} aparece mais de uma vez na spec ${shown}`);
    }
  }
  return [...new Set(errors)];
}

/** Os dois passos que a onda exige do fluxo dela: um que aprova o ticket e um que entrega numa branch. O prefixo `fluxo da onda: ` é de quem chama. */
export function flowProblems(flow: Flow): string[] {
  return [
    ...(approvalStep(flow) === undefined ? ['precisa de um passo que aprova o ticket'] : []),
    ...(deliverStep(flow) === undefined ? ['precisa de um passo que entrega numa branch'] : []),
  ];
}

/**
 * A onda na ordem em que as issues vão andar, com o que cada uma libera, e o aviso do que ainda não foi conferido. Uma issue
 * de fora já entregue na partida conta como pronta, e sai na linha com ` (já na <partida>)`.
 */
export function waveLines({ name: label, spec: file, issues: list }: Wave, outside: Outside = { items: [] }): string[] {
  const done = joinedIssues(outside);
  const start = outside.start ?? 'branch de partida';
  const waiting = [...list];
  const order: WaveIssue[] = [];
  while (waiting.length > 0) {
    // Um arquivo sem ciclo e com todas as issues de `after` na lista ou já juntadas sempre tem uma issue pronta.
    const index = waiting.findIndex(({ after = [] }) => after.every((id) => done.has(id)));
    const [next] = waiting.splice(index, 1);
    done.add(next!.issue);
    order.push(next!);
  }
  const lines = order.map((one, at) => {
    const after = (one.after ?? []).map((id) => (outside.items.some(({ on, joined }) => joined && on === id) ? `${id} (já na ${start})` : id));
    const head = `${at + 1}. ${one.issue}${after.length === 0 ? '' : `, depois de ${joinItems(after)}`}: `
      + `${one.criteria.length === 1 ? 'critério' : 'critérios'} ${joinItems(one.criteria.map(String))}`;
    const allows = one.allows ?? [];
    return allows.length === 0 ? head : `${head}; libera: ${allows.join(', ')}`;
  });
  return [
    `onda ${oneLine(label)}: ${list.length} ${list.length === 1 ? 'issue' : 'issues'}, da spec ${oneLine(file)}`,
    ...lines,
    'válido; a máquina e o login só são conferidos ao começar',
  ];
}
