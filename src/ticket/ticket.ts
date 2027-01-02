import { mentions, oneLine } from '../system/index.ts';
import { scan } from '../repository/index.ts';

export type Criterion = { id: string; text: string };
export type Case = {
  id: string;
  criterion: string;
  level: string;
  action: string;
  expected: string;
  /** Nomes internos de que o caso depende. Vazio quando ele só usa o que é público. */
  uses: string[];
  old_code?: 'fails';
};
export type DefinedName = { name: string; text: string };
export type Ticket = { kind: string; criteria: Criterion[]; cases: Case[]; names: DefinedName[] };

/** Os riscos que levam sempre ao caminho completo, como o ticket os escreve e como a tela os diz. */
export const RISK_NAMES = { login: 'login', permission: 'permissão', money: 'dinheiro', data: 'dados', dependency: 'dependência nova' } as const;
export type Risk = keyof typeof RISK_NAMES;
/** Os arquivos que a mudança deve tocar, e o que há de risco nela. Só é conferido num fluxo que oferece o caminho curto; os arquivos servem também para avisar de outra execução que mexe neles. */
export type Scope = { files: string[]; risk: Risk[] };
/** De que outra issue ou execução o ticket depende, com `- after:` em `## Scope`. `line` é a linha do campo, para o erro. */
export type After = { line: number; items: string[] };

/** O que a pessoa promete a quem vai ler a entrega. Só é lido num fluxo que entrega numa branch. */
export type Promised = { title: string; changes: string; check: string;
  /** O nome da branch, quando a pessoa o escolhe. A execução vai no fim dele. */
  branch?: string;
};
/** Uma pasta da máquina que não pode aparecer num texto que vai ser publicado, e como dizer qual é. */
export type Hidden = { path: string; what: string };

const KINDS = ['feature', 'defect'];
const SECTIONS = ['criteria', 'cases', 'names'] as const;
type Section = (typeof SECTIONS)[number];
type Line = { number: number; text: string; fenced?: true; heading?: { level: number; text: string } };

/**
 * Lê um ticket no formato do `plan.md` do TLC, com `**Kind**`, `## Cases` e `## Names`.
 * Dentro das três seções, uma linha que não foi entendida é um erro, e nunca é ignorada:
 * um critério perdido em silêncio chegaria à aprovação sem prova.
 */
export function readTicket(text: string, hidden: readonly Hidden[] = []): { ticket: Ticket; errors: string[]; promise: Promised; promiseErrors: string[]; scope?: Scope; after?: After; afterErrors: string[]; scopeErrors: string[]; problem?: string; outside?: string; others: string[]; sections: string[] } {
  const errors: string[] = [];
  const lines = readLines(text, errors);
  const sections = splitSections(lines, errors);
  const kind = readKind(lines, errors);
  if (!lines.some(({ heading }) => heading?.level === 1 && heading.text !== '')) {
    errors.unshift('falta o título: uma linha que começa com "# "');
  }

  const criteria = readCriteria(sections.criteria ?? [], errors);
  const cases = readCases(sections.cases ?? [], criteria, errors);
  const names = readNames(sections.names ?? [], errors);
  if (criteria.length > 0 && cases.length > 0) errors.push(...checkCoverage(kind, criteria, cases));
  for (const [section, found] of [['criteria', criteria.length], ['cases', cases.length]] as const) {
    if (sections[section] === undefined) errors.push(`falta a seção ${title(section)}`);
    else if (found === 0) errors.push(`a seção ${title(section)} está vazia`);
  }
  // À parte, porque num fluxo sem entrega a seção é texto livre.
  const promiseErrors: string[] = [];
  const promise = readPromise(lines, hidden, promiseErrors);
  const scopeErrors: string[] = [];
  const { scope, after, afterErrors } = readScope(lines, scopeErrors);
  return { ticket: { kind, criteria, cases, names }, errors, promise, promiseErrors, ...(scope === undefined ? {} : { scope }), ...(after === undefined ? {} : { after }), afterErrors, scopeErrors, ...readRest(lines) };
}

/** As seções que têm um lugar próprio na aprovação. */
const SHOWN = ['problem', 'delivery', 'scope', ...SECTIONS];
/** Os nomes, em minúsculas, das seções de nível 2 do que fica de fora. */
export const OUTSIDE: readonly string[] = ['out of scope', 'fora do escopo'];

/**
 * O texto de `## Problem` e o de `## Out of scope` ou `## Fora do escopo` (`outside`, quando a seção existe e tem texto), o nome de
 * cada seção, em minúsculas, e as que nada aqui lê: elas vão aos agentes do mesmo jeito.
 */
function readRest(lines: Line[]): { problem?: string; outside?: string; others: string[]; sections: string[] } {
  const starts = lines.flatMap(({ heading }, i) => (heading !== undefined && heading.level <= 2 ? [{ i, ...heading }] : []));
  const isProblem = ({ level, text }: { level: number; text: string }): boolean => level === 2 && text.toLowerCase() === 'problem';
  const isOutside = ({ level, text }: { level: number; text: string }): boolean => level === 2 && OUTSIDE.includes(oneLine(text).toLowerCase());
  const problem = starts.flatMap((start, at) => (isProblem(start) ? [lines.slice(start.i + 1, starts[at + 1]?.i).map(({ text }) => text).join('\n').trim()] : [])).filter((text) => text !== '').join('\n\n');
  // Sem as linhas vazias das pontas; o recuo da primeira linha é do texto e fica.
  const outside = starts.flatMap((start, at) => {
    if (!isOutside(start)) return [];
    const body = lines.slice(start.i + 1, starts[at + 1]?.i);
    const first = body.findIndex(({ text }) => text.trim() !== '');
    const last = body.findLastIndex(({ text }) => text.trim() !== '');
    return first === -1 ? [] : [body.slice(first, last + 1).map(({ text }) => text).join('\n')];
  }).join('\n\n');
  const title = starts.findIndex(({ level }) => level === 1);
  const others = starts.filter(({ level, text }, at) => at !== title && !(level === 2 && SHOWN.includes(text.toLowerCase()))).map(({ level, text }) => `${'#'.repeat(level)} ${oneLine(text)}`.trim());
  return { ...(problem === '' ? {} : { problem }), ...(outside === '' ? {} : { outside }), others, sections: starts.filter(({ level }) => level === 2).map(({ text }) => text.toLowerCase()) };
}

/** O que só aparece olhando o ticket inteiro: critério sem prova, caso sem critério e defeito que não se mostra. */
function checkCoverage(kind: string, criteria: Criterion[], cases: Case[]): string[] {
  const errors: string[] = [];
  for (const { id } of criteria) {
    if (!cases.some(({ criterion }) => criterion === id)) errors.push(`critério ${id}: nenhum caso o prova`);
  }
  if (kind === 'defect' && !cases.some(({ old_code }) => old_code === 'fails')) {
    errors.push('um defeito precisa de ao menos um caso com "old_code: fails", que falhe no código antigo');
  }
  return errors;
}

function title(section: Section): string {
  return `## ${section[0]!.toUpperCase()}${section.slice(1)}`;
}

/** Separa as linhas e acha os títulos. O que parece título dentro de um bloco de código não é um. */
function readLines(text: string, errors: string[]): Line[] {
  let fence: { mark: string; number: number } | undefined;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((line, index): Line => {
    const number = index + 1;
    const mark = /^ {0,3}(`{3,}(?!.*`)|~{3,})/.exec(line)?.[1];
    if (fence !== undefined) {
      const closes = mark?.startsWith(fence.mark) && line.trim() === mark;
      if (closes) fence = undefined;
      return { number, text: line, fenced: true };
    }
    if (mark !== undefined) {
      fence = { mark, number };
      return { number, text: line, fenced: true };
    }
    // Um título recuado é parte do item em que está: se fechasse a seção, o que vem depois sumiria.
    const heading = /^(#{1,6})(?:\s+(.*))?$/.exec(line);
    if (heading === null) return { number, text: line };
    const content = (heading[2] ?? '').replace(/\s+#+\s*$/, '').trim();
    return { number, text: line, heading: { level: heading[1]!.length, text: content } };
  });
  if (fence !== undefined) errors.push(`linha ${fence.number}: o bloco de código aberto aqui não foi fechado`);
  return lines;
}

function splitSections(lines: Line[], errors: string[]): Partial<Record<Section, Line[]>> {
  const found: Partial<Record<Section, Line[]>> = {};
  let current: Line[] | undefined;
  for (const line of lines) {
    if (line.heading === undefined || line.heading.level > 2) {
      if (current !== undefined) current.push(line);
      else if (!line.fenced) checkLost(line, errors);
      continue;
    }
    current = undefined;
    const name = line.heading.text.toLowerCase() as Section;
    if (line.heading.level !== 2 || !SECTIONS.includes(name)) continue;
    if (found[name] !== undefined) errors.push(`linha ${line.number}: a seção ${title(name)} aparece duas vezes`);
    current = [];
    found[name] ??= current;
  }
  return found;
}

/** Um caso ou critério escrito depois de um título errado, como `## case-2`, ficaria fora da conferência. */
function checkLost({ number, text }: Line, errors: string[]): void {
  if (/^-\s+criterion:/.test(text)) errors.push(`linha ${number}: um caso fora de ## Cases: ${oneLine(text).slice(0, 80)}`);
  else if (NUMBERED.test(text) && /\bSHALL\b/.test(text)) {
    errors.push(`linha ${number}: um critério fora de ## Criteria: ${oneLine(text).slice(0, 80)}`);
  }
}

function readKind(lines: Line[], errors: string[]): string {
  const firstSection = lines.findIndex(({ heading }) => heading?.level === 2);
  const header = firstSection === -1 ? lines : lines.slice(0, firstSection);
  const found = header.flatMap(({ number, text, fenced }) => {
    const value = fenced ? undefined : /^\*\*Kind\*\*:(.*)$/.exec(text)?.[1];
    return value === undefined ? [] : [{ number, value: value.trim() }];
  });
  const [first, second] = found;
  if (first === undefined) {
    errors.push('falta a linha **Kind**: feature, ou **Kind**: defect, antes da primeira seção');
    return '';
  }
  if (second !== undefined) errors.push(`linha ${second.number}: **Kind** aparece duas vezes`);
  if (!KINDS.includes(first.value)) {
    errors.push(`linha ${first.number}: **Kind** precisa ser feature ou defect, e está "${oneLine(first.value)}"`);
  }
  return first.value;
}

/** Junta a primeira linha de um item com as recuadas que o continuam, sem o recuo que elas têm em comum. */
function joinItem(first: string, rest: string[]): string {
  const indents = rest.filter((line) => line.trim() !== '').map((line) => /^\s*/.exec(line)![0].length);
  const indent = Math.min(...indents);
  return [first, ...rest.map((line) => line.slice(indent))].join('\n').trim();
}

const NUMBERED = /^(\d+[a-z]?)\.\s+(\S.*)$/;

function readCriteria(lines: Line[], errors: string[]): Criterion[] {
  const items: { id: string; first: string; rest: string[] }[] = [];
  let open: { rest: string[] } | undefined;
  let glued = false;
  for (const { number, text, heading } of lines) {
    const refuse = (why: string): void => void errors.push(`linha ${number}: ${why}: ${oneLine(text).slice(0, 80)}`);
    if (text.trim() === '') {
      open?.rest.push('');
      glued = false;
      continue;
    }
    const numbered = NUMBERED.exec(text);
    if (numbered !== null) {
      const id = numbered[1]!;
      if (items.some((item) => item.id === id)) refuse(`o critério ${id} aparece duas vezes`);
      const item = { id, first: numbered[2]!, rest: [] };
      items.push(item);
      open = item;
      glued = true;
      continue;
    }
    if (/^\s/.test(text) && heading === undefined) {
      if (/^\s+\d+[a-z]?[.)](\s|$)/i.test(text)) refuse('um critério não pode vir recuado');
      else if (open !== undefined) {
        open.rest.push(text);
        glued = true;
      } else if (looksLikeItem(text)) refuse('não é um critério nem a continuação de um');
      continue;
    }
    if (heading === undefined && glued) refuse('parece continuar o critério de cima: recue a linha, ou separe com uma linha em branco');
    else if (looksLikeItem(text)) refuse('parece um critério, mas não segue o formato "<número>. <texto>"');
    open = undefined;
    glued = false;
  }
  return items.map(({ id, first, rest }) => ({ id, text: joinItem(first, rest) }));
}

/** Vale também o número que vem depois de negrito, citação, tabela ou caractere invisível. */
function looksLikeItem(line: string): boolean {
  return /^\s*(\d|[-*+](\s|$))/.test(line) || /^[\s>*_|\p{Cf}]+\d+[a-z]?[.)]/iu.test(line) || /\bSHALL\b/.test(line);
}

const FIELDS = ['criterion', 'level', 'action', 'expected', 'uses', 'old_code'];
const REQUIRED = FIELDS.filter((field) => field !== 'old_code');
const LEVELS = ['command', 'api', 'screen'];
const FIELD_LINE = /^-\s+([A-Za-z_]+):(?:\s+(.*))?$/;

type RawField = { number: number; first: string; rest: string[] };
type RawCase = { id: string; number: number; fields: Map<string, RawField> };

function readCases(lines: Line[], criteria: Criterion[], errors: string[]): Case[] {
  const raw: RawCase[] = [];
  let field: RawField | undefined;
  for (const { number, text, heading } of lines) {
    const refuse = (why: string): void => void errors.push(`linha ${number}: ${why}: ${oneLine(text).slice(0, 80)}`);
    const current = raw.at(-1);
    if (text.trim() === '') {
      field?.rest.push('');
      continue;
    }
    if (heading !== undefined) {
      field = undefined;
      if (heading.level !== 3 || !/^\S+$/.test(heading.text)) {
        refuse('um caso começa com "### <identificador>", sem espaços');
        // O que vem depois é deste caso, e não do anterior.
        raw.push({ id: heading.text, number, fields: new Map() });
        continue;
      }
      if (raw.some(({ id }) => id === heading.text)) refuse(`o caso ${heading.text} aparece duas vezes`);
      raw.push({ id: heading.text, number, fields: new Map() });
      continue;
    }
    if (/^\s/.test(text)) {
      if (FIELDS.some((name) => new RegExp(`^\\s+[-*+]\\s+${name}:`).test(text))) refuse('um campo não pode vir recuado');
      else if (/^\s+###\s/.test(text)) refuse('um caso não pode vir recuado');
      else if (field !== undefined) field.rest.push(text);
      else refuse('linha recuada sem um campo acima');
      continue;
    }
    const match = FIELD_LINE.exec(text);
    if (match === null || current === undefined) {
      field = undefined;
      refuse(current === undefined ? 'linha antes do primeiro caso' : `caso ${oneLine(current.id)}: não segue o formato "- <campo>: <valor>"`);
      continue;
    }
    const name = match[1]!;
    field = { number, first: match[2] ?? '', rest: [] };
    if (!FIELDS.includes(name)) refuse(`caso ${current.id}: campo desconhecido ${name}`);
    else if (current.fields.has(name)) refuse(`caso ${current.id}: o campo ${name} aparece duas vezes`);
    else current.fields.set(name, field);
  }
  return raw.map((item) => toCase(item, criteria, errors));
}

function toCase({ id, number, fields }: RawCase, criteria: Criterion[], errors: string[]): Case {
  const value = (name: string): string => {
    const field = fields.get(name);
    return field === undefined ? '' : joinItem(field.first, field.rest);
  };
  const refuse = (name: string, why: string): void => {
    errors.push(`linha ${fields.get(name)?.number ?? number}: caso ${oneLine(id)}: ${why}`);
  };
  for (const name of FIELDS) {
    if (!fields.has(name)) {
      if (REQUIRED.includes(name)) refuse(name, `falta o campo ${name}`);
    } else if (value(name) === '') refuse(name, `o campo ${name} está vazio`);
  }
  const criterion = value('criterion');
  if (/[\s,;]/.test(criterion)) refuse('criterion', `criterion precisa ser um só número, e está "${oneLine(criterion)}"`);
  else if (criterion !== '' && !criteria.some((item) => item.id === criterion)) {
    refuse('criterion', `criterion aponta para o critério ${oneLine(criterion)}, que não existe`);
  }
  const vague = findVague(value('expected'));
  if (vague !== undefined) refuse('expected', `expected diz "${vague}", que não dá para observar; diga o que precisa aparecer`);
  const level = value('level');
  if (level !== '' && !LEVELS.includes(level)) {
    refuse('level', `level precisa ser ${LEVELS.join(', ')}, e está "${oneLine(level)}"`);
  }
  const oldCode = value('old_code');
  if (oldCode !== '' && oldCode !== 'fails') refuse('old_code', `old_code só pode ser fails, e está "${oneLine(oldCode)}"`);
  return {
    id,
    criterion,
    level,
    action: value('action'),
    expected: value('expected'),
    uses: readUses(value('uses'), (why) => refuse('uses', why)),
    ...(oldCode === 'fails' ? { old_code: 'fails' as const } : {}),
  };
}

const VAGUE = [
  'corretamente', 'como esperado', 'conforme esperado', 'adequadamente', 'normalmente', 'correctly', 'as expected', 'properly',
].map((term) => new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(' ', '\\s+')}(?![\\p{L}\\p{N}])`, 'iu'));

/** Termo que não diz o que observar. Entre crases ele é um texto literal, que dá para conferir. */
function findVague(expected: string): string | undefined {
  const prose = expected.replace(/(`+)[^`]+\1/g, '``');
  for (const term of VAGUE) {
    const found = term.exec(prose)?.[0];
    if (found !== undefined) return oneLine(found);
  }
  return undefined;
}

function readUses(value: string, refuse: (why: string) => void): string[] {
  if (value === '') return [];
  const names = value.split(',').map(bareName);
  if (names.length === 1 && names[0] === 'none') return [];
  for (const name of names) {
    if (name === '') refuse('uses tem um nome vazio');
    else if (name === 'none') refuse('uses é none ou uma lista de nomes, não os dois');
    else if (/[\s\p{Cc}]/u.test(name)) refuse(`uses: "${oneLine(name)}" não é um nome; separe os nomes com vírgula`);
  }
  return [...new Set(names)];
}

/** O nome pode vir entre crases, como se escreve código em Markdown. */
function bareName(text: string): string {
  return text.trim().replace(/^`(.*)`$/s, '$1').trim();
}

function readNames(lines: Line[], errors: string[]): DefinedName[] {
  const names: { name: string; first: string; rest: string[] }[] = [];
  let open: { rest: string[] } | undefined;
  for (const { number, text, heading } of lines) {
    const refuse = (why: string): void => void errors.push(`linha ${number}: ${why}: ${oneLine(text).slice(0, 80)}`);
    if (text.trim() === '') {
      open?.rest.push('');
      continue;
    }
    if (/^\s/.test(text) && heading === undefined && open !== undefined) {
      if (/^\s+[-*+]\s+\S+:\s/.test(text)) refuse('um nome não pode vir recuado');
      else open.rest.push(text);
      continue;
    }
    const match = /^-\s+(`[^`\s]+`|[^`\s]+?):\s+(\S.*)$/.exec(text);
    if (match === null) {
      open = undefined;
      refuse('em ## Names, cada linha é "- <nome>: <o que é>"');
      continue;
    }
    const item = { name: bareName(match[1]!), first: match[2]!, rest: [] };
    if (names.some(({ name }) => name === item.name)) refuse(`o nome ${item.name} aparece duas vezes`);
    names.push(item);
    open = item;
  }
  return names.map(({ name, first, rest }) => ({ name, text: joinItem(first, rest) }));
}

/** Quantas letras cabem em cada campo da entrega. */
const PROMISE_LIMITS = { title: 100, changes: 1000, check: 2000, branch: 100 } as const;
type PromiseField = keyof typeof PROMISE_LIMITS;
const PROMISE = '## Delivery';

/** Uma seção com um campo por linha, `- <campo>: <valor>`, em que a continuação de cada um vem recuada. `at` é a linha do título, ou nada, sem a seção. */
function readFields<Name extends string>(lines: Line[], title: string, names: readonly Name[], errors: string[]): { at?: number; fields: Map<Name, RawField> } {
  const starts = lines.flatMap(({ heading }, i) => (heading?.level === 2 && `## ${heading.text}`.toLowerCase() === title.toLowerCase() ? [i] : []));
  if (starts[1] !== undefined) errors.push(`linha ${lines[starts[1]]!.number}: a seção ${title} aparece duas vezes`);
  const fields = new Map<Name, RawField>();
  let field: RawField | undefined;
  for (const { number, text, heading } of starts[0] === undefined ? [] : lines.slice(starts[0] + 1)) {
    if (heading !== undefined && heading.level <= 2) break;
    const refuse = (why: string): void => void errors.push(`linha ${number}: ${title}: ${why}: ${oneLine(text).slice(0, 80)}`);
    if (text.trim() === '') {
      field?.rest.push('');
      continue;
    }
    if (/^\s/.test(text)) {
      if (new RegExp(`^\\s+[-*+]\\s+(${names.join('|')}):`).test(text)) refuse('um campo não pode vir recuado');
      else if (field === undefined) refuse('linha recuada sem um campo acima');
      else field.rest.push(text);
      continue;
    }
    const [, name = '', first = ''] = FIELD_LINE.exec(text) ?? [];
    field = undefined;
    if (name === '') refuse('não é "- <campo>: <valor>" nem a continuação de um campo, que vem recuada');
    else {
      // O que continua um campo errado é parte dele, e não outro erro.
      field = { number, first, rest: [] };
      const known = names.find((other) => other === name);
      if (known === undefined) refuse(`campo desconhecido ${name}`);
      else if (fields.has(known)) refuse(`o campo ${name} aparece duas vezes`);
      else fields.set(known, field);
    }
  }
  return { ...(starts[0] === undefined ? {} : { at: lines[starts[0]]!.number }), fields };
}

function readPromise(lines: Line[], hidden: readonly Hidden[], errors: string[]): Promised {
  const names = Object.keys(PROMISE_LIMITS) as PromiseField[];
  const read: string[] = [];
  const { at, fields } = readFields(lines, PROMISE, names, read);
  if (at === undefined) errors.push(`falta a seção ${PROMISE}, com ${names.filter((name) => name !== 'branch').map((name) => `"- ${name}: ..."`).join(', ')}: é o que vai na branch e no PR`);
  errors.push(...read);
  const value = (name: PromiseField): string => {
    const given = fields.get(name);
    if (given === undefined) {
      if (at !== undefined) errors.push(`linha ${at}: ${PROMISE}: falta o campo ${name}`);
      return '';
    }
    const text = joinItem(given.first, given.rest);
    errors.push(...promiseProblems(name, text, hidden).map((problem) => `linha ${given.number}: ${PROMISE}: ${problem}`));
    return text;
  };
  const branch = fields.has('branch') ? { branch: value('branch') } : {};
  return { title: value('title'), changes: value('changes'), check: value('check'), ...branch };
}

export const SCOPE = '## Scope';

/**
 * Os arquivos previstos, o risco e de que o ticket depende. Uma linha que não foi entendida é um erro: um risco perdido levaria ao caminho curto.
 * `after` é lido mesmo sem `files` ou `risk`; a forma de cada item é conferida em `src/parallel/after.ts`.
 */
function readScope(lines: Line[], errors: string[]): { scope?: Scope; after?: After; afterErrors: string[] } {
  const { at, fields } = readFields(lines, SCOPE, ['files', 'risk', 'after'], errors);
  const given = fields.get('after');
  const after = given === undefined ? undefined : { line: given.number, items: [...new Set(joinItem(given.first, given.rest).split(',').map(bareName))] };
  const afterErrors = strayAfter(lines, after?.line);
  // Num fluxo que confere o resto da seção, a mesma linha já pode ter outro erro: um basta.
  errors.push(...afterErrors.filter((error) => !errors.some((other) => other.split(':')[0] === error.split(':')[0])));
  const withAfter = after === undefined ? {} : { after };
  if (at === undefined) return { ...withAfter, afterErrors };
  const list = (name: 'files' | 'risk'): string[] => {
    const given = fields.get(name);
    const items = given === undefined ? [] : joinItem(given.first, given.rest).split(',').map(bareName);
    if (given === undefined) errors.push(`linha ${at}: ${SCOPE}: falta o campo ${name}`);
    else if (items.includes('')) errors.push(`linha ${given.number}: ${SCOPE}: ${items.length === 1 ? `o campo ${name} está vazio` : `${name} tem um item vazio`}`);
    return items.filter((item) => item !== '');
  };
  const refuse = (name: 'files' | 'risk', why: string): void => void errors.push(`linha ${fields.get(name)!.number}: ${SCOPE}: ${why}`);
  const files = list('files');
  for (const file of files) {
    if (/[\p{Cc}*?]/u.test(file) || file.split('/').some((part) => part === '' || part === '.' || part === '..')) {
      refuse('files', `"${oneLine(file)}" não é o caminho de um arquivo a partir da raiz do repositório`);
    }
  }
  const risk = list('risk');
  const known = Object.keys(RISK_NAMES);
  if (risk.length > 1 && risk.includes('none')) refuse('risk', 'risk é none ou uma lista de riscos, não os dois');
  for (const item of risk) if (item !== 'none' && !known.includes(item)) refuse('risk', `risk precisa ser none, ou uma lista com ${known.join(', ')}, e tem "${oneLine(item)}"`);
  const scope = { files: [...new Set(files)], risk: [...new Set(risk.filter((item): item is Risk => known.includes(item)))] };
  return { scope, ...withAfter, afterErrors };
}

/** `after` escrito de um jeito que a leitura não pega: sem o traço, com ênfase, numerado, com maiúscula, ou num item sem os dois-pontos antes de uma issue. */
const LOOKS_AFTER = [/^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ x]\]\s+)?[*_`]*after[*_`]*\s*:/i, /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ x]\]\s+)?[*_`]*after[*_`]*(?:\s*=|\s+[^\s:]*#\d)/i];
/** Uma linha sem recuo só com mais issues, separadas por vírgula, com ou sem o traço de lista. */
const LOOSE_ISSUE = /^(?:[-*+]\s+)?(?:`?(?:[\w.-]+\/[\w.-]+)?#\d+`?\s*(?:,\s*|$))+$/;

/** Um `after` que a leitura não pega, como repetido, recuado, com maiúscula ou numa segunda `## Scope`, ou mais uma issue solta logo abaixo dele: ele sumiria sem aviso. */
function strayAfter(lines: Line[], line: number | undefined): string[] {
  const errors: string[] = [];
  let inScope = false;
  /** Entre o `after` lido e esta linha só há a continuação dele, linhas vazias e outras issues soltas. */
  let open = false;
  for (const { number, text, fenced, heading } of lines) {
    if (heading !== undefined && heading.level <= 2) inScope = heading.level === 2 && heading.text.toLowerCase() === SCOPE.slice(3).toLowerCase();
    if (number === line) {
      open = true;
      continue;
    }
    const refuse = (why: string): void => void errors.push(`linha ${number}: ${SCOPE}: ${why}: ${oneLine(text).slice(0, 80)}`);
    if (!inScope || fenced) open = false;
    else if (LOOKS_AFTER.some((form) => form.test(text))) refuse('after aparece uma vez só, sem recuo, como "- after: #25"');
    else if (open && LOOSE_ISSUE.test(text)) refuse('a continuação de after vem recuada');
    else if (text.trim() !== '' && !/^\s/.test(text)) open = false;
  }
  return errors;
}

/** Um nome que o git aceita e que não precisa de aspas em nenhum comando. */
function isBranch(text: string): boolean {
  if (!/^[A-Za-z0-9._/-]+$/.test(text) || text.length > PROMISE_LIMITS.branch || text === 'HEAD') return false;
  return !/^(-|refs\/|\/)|\/$|\.$|\/\/|\.\.|(^|\/)\.|\.lock(\/|$)/.test(text);
}

function promiseProblems(name: PromiseField, text: string, hidden: readonly Hidden[]): string[] {
  if (text === '') return [`o campo ${name} está vazio`];
  if (name === 'branch') return isBranch(text) ? [] : [`branch só aceita até 100 letras sem acento, números, ponto, traço, sublinhado e barra, sem começar por traço nem por refs/, num nome que o git aceite: ${oneLine(text)}`];
  const problems: string[] = [];
  const limit = PROMISE_LIMITS[name];
  if (name === 'title' && text.includes('\n')) problems.push('title precisa caber numa linha');
  if ([...text].length > limit) problems.push(`${name} passa de ${limit} letras`);
  const vague = name === 'title' ? undefined : findVague(text);
  if (vague !== undefined) problems.push(`${name} diz "${vague}", que não dá para observar; diga o que aparece`);
  const { open } = scan(text);
  if (text.lastIndexOf('<!--') > text.lastIndexOf('-->')) problems.push(`${name} abre um comentário com "<!--" e não o fecha, e no GitHub ele esconderia o resto do texto`);
  else if (name !== 'title' && open !== undefined) problems.push(`${name} abre ${open} e não o fecha, e no GitHub ele esconderia o resto do texto`);
  for (const { path, what } of hidden) {
    if (mentions(text, path)) problems.push(`${name} traz ${what}, e este texto pode ser publicado; use um caminho a partir do projeto: ${path}`);
  }
  return problems;
}
