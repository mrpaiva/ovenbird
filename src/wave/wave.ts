import { scan } from '../repository/index.ts';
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
const APPROVAL = /^\*\*Approved\*\*:\s*\d{4}-\d{2}-\d{2}\s+-\s+user: "[^"]*[^"\s][^"]*"/;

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
 * O que a lista tem de errado como um todo: issue repetida, `after` fora da onda e voltas. Voltas só são procuradas
 * quando não há issue repetida, porque o grafo fica ambíguo.
 */
export function listProblems(issues: readonly WaveIssue[]): string[] {
  const ids = issues.map(({ issue }) => issue);
  const repeated = [...new Set(ids.filter((id) => ids.indexOf(id) !== ids.lastIndexOf(id)))];
  const found = repeated.map((id) => `${id} aparece mais de uma vez em issues`);
  for (const { issue, after = [] } of issues) {
    for (const target of after) if (!ids.includes(target)) found.push(`${issue}: ${target} não está nesta onda`);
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

const approvalOf = (lines: readonly { text: string; code: boolean; level?: number }[]): string | undefined => {
  for (const line of lines) {
    if (line.level === 2) break;
    if (!line.code && line.text.startsWith('**Approved**:')) return line.text;
  }
  return undefined;
};

/** Os erros da spec: não aprovada, ou critério pedido que não está nela, ou que está mais de uma vez. */
export function specProblems({ spec: file, issues: list }: Pick<Wave, 'spec' | 'issues'>, content: string): string[] {
  const { lines } = scan(content.replace(/^\uFEFF/, ''));
  const shown = oneLine(file);
  const errors: string[] = [];
  const approval = approvalOf(lines);
  if (approval === undefined || !APPROVAL.test(approval)) errors.push(`a spec ${shown} não está aprovada`);

  const counts = new Map<string, number>();
  let inside = false;
  for (const line of lines) {
    if (line.level === 1 || line.level === 2) {
      inside = line.level === 2 && line.title === 'Criteria';
      continue;
    }
    if (!inside || line.code) continue;
    const match = /^(\d+)\.\s+\S/.exec(line.text);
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

/** A onda na ordem em que as issues vão andar, com o que cada uma libera, e o aviso do que ainda não foi conferido. */
export function waveLines({ name: label, spec: file, issues: list }: Wave): string[] {
  const done = new Set<string>();
  const waiting = [...list];
  const order: WaveIssue[] = [];
  while (waiting.length > 0) {
    // Um arquivo sem ciclo e com todas as issues de `after` na lista sempre tem uma issue pronta.
    const index = waiting.findIndex(({ after = [] }) => after.every((id) => done.has(id)));
    const [next] = waiting.splice(index, 1);
    done.add(next!.issue);
    order.push(next!);
  }
  const lines = order.map((one, at) => {
    const after = one.after ?? [];
    const head = `${at + 1}. ${one.issue}${after.length === 0 ? '' : `, depois de ${joinItems(after)}`}: `
      + `${one.criteria.length === 1 ? 'critério' : 'critérios'} ${joinItems(one.criteria.map(String))}`;
    const allows = one.allows ?? [];
    return allows.length === 0 ? head : `${head}; libera: ${allows.join(', ')}`;
  });
  return [
    `onda ${oneLine(label)}: ${list.length} ${list.length === 1 ? 'issue' : 'issues'}, da spec ${oneLine(file)}`,
    ...lines,
    'o arquivo, a spec, o fluxo e os tickets estão certos; ainda não foram conferidas as branches e a máquina',
  ];
}
