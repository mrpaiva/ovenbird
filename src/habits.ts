import path from 'node:path';
import { oneLine } from './errors.ts';
import type { Template } from './template.ts';
import type { Promised } from './ticket.ts';

/** As línguas em que o Ovenbird sabe escrever a entrega. */
export type Language = 'en' | 'pt';
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'inglês', pt: 'português' };

/** Um arquivo de um commit. `link` é para onde ele aponta, se é um link simbólico. */
export type TreeFile = { file: string; id: string; link?: string };
export type CommitStyle = { language?: Language; conventional: boolean; example?: string };
/** O jeito de um repositório, lido do commit de partida: nada do que um agente mude depois conta. */
export type Habits = { rules: string[]; commits: CommitStyle; template?: Template };
/** O começo do nome das branches de cada tipo de ticket, quando o repositório tem esse costume. */
export type Prefixes = Partial<Record<string, string>>;

/** Onde regra costuma estar. A ordem das linhas é a da lista que a pessoa vê; nenhuma diferencia maiúsculas. */
const NEAR = ['agents.md', 'claude.md', 'gemini.md', '.cursorrules', '.windsurfrules', '.clinerules'];
const PLACES: RegExp[] = [
  /(^|\/)(agents\.md|claude\.md|gemini\.md|\.cursorrules|\.windsurfrules|\.clinerules|\.cursor\/rules\/.+)$/i,
  /^\.github\/(copilot-instructions\.md|instructions\/.+)$/i,
  /^((\.github|docs)\/)?contributing(\.[^/]+)?$/i,
  /^((\.github|docs)\/)?(pull_request_template\.md|pull_request_template\/.+)$/i,
  /^readme(\.[^/]+)?$/i,
];
/** As linhas dos modelos de PR e do README. Desde a primeira, um arquivo pode não ter regra nenhuma. */
const TEMPLATE_LINE = 3;
const README_LINE = 4;

/** Uma pasta de regras pode ter dezenas de arquivos. */
const IN_FOLDER = /(^|\/)(\.cursor\/rules|\.github\/instructions|pull_request_template)\/.+$/i;
/** Dos que podem estar em qualquer pasta, os que estão numa de dentro. */
const IS_INSIDE = /^(?!\.cursor\/rules\/).+\//i;

const placeOf = (name: string): number => PLACES.findIndex((place) => place.test(name));

/** Quantos arquivos de regra aparecem numa lista. */
export const MAX_RULES = 20;

/** Um caminho do commit, com cada link trocado pelo que ele aponta. Nada, se ele sai do repositório ou dá voltas. `used` recebe os links do caminho. */
export function resolveLink(links: ReadonlyMap<string, string>, file: string, used: string[] = []): string | undefined {
  let rest = path.posix.normalize(file).split('/').filter((part) => part !== '.' && part !== '');
  let done: string[] = [];
  for (let hops = 0; rest.length > 0; ) {
    const [part, ...more] = rest as [string, ...string[]];
    rest = more;
    if (part === '..') {
      if (done.pop() === undefined) return undefined;
      continue;
    }
    done.push(part);
    const target = links.get(done.join('/'));
    if (target === undefined) continue;
    used.push(done.join('/'));
    if (target.startsWith('/') || ++hops > 40) return undefined;
    done.pop();
    rest = [...target.split('/').filter((item) => item !== '.' && item !== ''), ...rest];
  }
  return done.join('/');
}

/**
 * Os arquivos de verdade que se alcançam por um nome que `wants` aceita: o deles, o de um link, ou um que passa por uma
 * pasta que é um link. Um link para fora do commit não leva a nada.
 */
export function reachable(tree: readonly TreeFile[], wants: (name: string) => boolean): { name: string; file: string }[] {
  const links = linksOf(tree);
  const real = new Set(tree.filter(({ link }) => link === undefined).map(({ file }) => file));
  // `opened` são as pastas já abertas no caminho até aqui. Reabrir uma delas daria os mesmos arquivos com nomes mais longos, e com
  // vários links para uma pasta de cima o trabalho cresceria sem fim.
  const visit = (name: string, { file, link }: TreeFile, opened: readonly string[]): { name: string; file: string }[] => {
    if (link === undefined) return wants(name) ? [{ name, file }] : [];
    const target = resolveLink(links, file);
    if (target === undefined) return [];
    if (real.has(target)) return wants(name) ? [{ name, file: target }] : [];
    if (opened.includes(target) || opened.length === MAX_DEEP) return [];
    const start = target === '' ? '' : `${target}/`;
    return tree.flatMap((inside) => (inside.file.startsWith(start) ? visit(`${name}/${inside.file.slice(start.length)}`, inside, [...opened, target]) : []));
  };
  return tree.flatMap((entry) => visit(entry.file, entry, []));
}

/** Quantas pastas que são links se abrem, uma dentro da outra. */
const MAX_DEEP = 3;

export const linksOf = (tree: readonly TreeFile[]): Map<string, string> => new Map(tree.flatMap(({ file, link }) => (link === undefined ? [] : [[file, link] as const])));

/** Os arquivos em que o repositório costuma escrever as regras dele, cada um uma vez, com o nome do arquivo de verdade. */
export function ruleFiles(tree: readonly TreeFile[]): string[] {
  return findRules(tree).map(({ file }) => file);
}

/** Os que existem para dizer como trabalhar. O README e o modelo de PR quase sempre dizem outra coisa. */
export function writtenRules(tree: readonly TreeFile[]): string[] {
  return findRules(tree).filter(({ place }) => place < TEMPLATE_LINE).map(({ file }) => file);
}

/**
 * Quais destes arquivos são de regra, pelo nome ou porque um link de `tree` leva a eles. O README tem regra no meio de tudo
 * o mais: quem só quer saber se uma regra mudou não o conta.
 */
export function pickRules(files: readonly string[], tree: readonly TreeFile[], { readme }: { readme: boolean }): string[] {
  const isRule = (place: number): boolean => place !== -1 && (readme || place !== README_LINE);
  const links = linksOf(tree);
  const known = new Set(everyRule(tree).filter(({ place }) => isRule(place)).flatMap(({ name, file }) => {
    // Trocar para onde um link aponta também troca a regra que se lia por ele.
    const used: string[] = [];
    resolveLink(links, name, used);
    return [file, ...used];
  }));
  return files.filter((file) => known.has(file) || isRule(placeOf(file)) || isRule(placeOf(`${file}/x.md`)));
}

/**
 * Cada arquivo de regra, com a linha de `PLACES` em que o nome dele, ou o de um link que leva a ele, foi achado. Primeiro os
 * que valem para o repositório todo e estão sozinhos, depois os das pastas de regras dele, e no fim os de pastas de dentro:
 * num corte, saem os do fim.
 */
function findRules(tree: readonly TreeFile[]): { file: string; place: number }[] {
  const seen = new Set<string>();
  return everyRule(tree).filter(({ file }) => !seen.has(file) && seen.add(file));
}

/** O mesmo, com um arquivo tantas vezes quantos são os nomes que levam a ele. */
function everyRule(tree: readonly TreeFile[]): { name: string; file: string; place: number }[] {
  return reachable(tree, (name) => placeOf(name) !== -1).map(({ name, file }) => {
    const near = NEAR.indexOf(path.posix.basename(name).toLowerCase());
    const place = placeOf(name);
    const group = place === 0 && IS_INSIDE.test(name) ? 2 : IN_FOLDER.test(name) ? 1 : 0;
    return { name, file, group, place, depth: name.split('/').length, near: near === -1 ? NEAR.length : near };
  }).sort((a, b) => a.group - b.group || a.place - b.place || a.depth - b.depth || a.near - b.near || compare(a.file, b.file));
}

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Uma lista de nomes, com até `MAX_RULES`. */
export function listRules(rules: readonly string[]): string {
  const more = rules.length > MAX_RULES ? ` e mais ${rules.length - MAX_RULES}` : '';
  return rules.length === 0 ? 'nenhum arquivo de regras; vale o costume do código' : `${rules.slice(0, MAX_RULES).map(oneLine).join(', ')}${more}`;
}

const words = (text: string): Set<string> => new Set(text.split(' '));
const COMMON: Record<Language, Set<string>> = {
  en: words('the and of for with from this that when is are to in on by it its into not add adds added fix fixes update use make should'),
  pt: words('de da das do dos para com que uma um não na no nas nos ao ou os é são por quando pelo pela adiciona corrige corrigir ajusta atualiza'),
};

/** Em que língua um texto está, pelas palavras comuns. Nada, se são poucas ou se as duas se misturam. */
export function languageOf(text: string): Language | undefined {
  const plain = text.normalize('NFC').toLowerCase().replace(/(`{3,}|~{3,})[^]*?(\1|$)/g, ' ').replace(/`[^`]*`/g, ' ').replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/g, ' ');
  const count = { en: 0, pt: 0 };
  for (const word of plain.match(/\p{L}+/gu) ?? []) for (const language of ['en', 'pt'] as const) if (COMMON[language].has(word)) count[language]++;
  if (count.en >= 3 && count.en >= 2 * count.pt) return 'en';
  return count.pt >= 3 && count.pt >= 2 * count.en ? 'pt' : undefined;
}

const TYPED = /^[a-z]+(\([^()]+\))?!?: (?=\S)/;
/** Quantos commits mostram o costume de um repositório. */
export const RECENT = 50;
const MIN_TYPED = 10;

/** O jeito dos assuntos de commit, do mais novo para o mais antigo. */
export function commitStyle(subjects: readonly string[]): CommitStyle {
  const recent = subjects.slice(0, RECENT);
  const typed = recent.filter((subject) => TYPED.test(subject));
  const language = languageOf(recent.join('\n'));
  // Em centésimos: em frações, 0,8 não é exato.
  const conventional = typed.length >= MIN_TYPED && typed.length * 100 >= recent.length * 80;
  return { ...(language === undefined ? {} : { language }), conventional, ...(conventional ? { example: typed[0]! } : {}) };
}

const PREFIXES = { defect: ['fix', 'bugfix'], feature: ['feature', 'feat'] } as const;
const MIN_BRANCHES = 3;

/**
 * Como o repositório começa o nome das branches de cada tipo de ticket. `names` são os que ele tem e já teve; `taken`, as
 * branches de hoje, daqui e dos remotos: uma chamada só `fix` impede o git de criar `fix/a`.
 */
export function branchPrefixes(names: readonly string[], taken: readonly string[]): Prefixes | undefined {
  const count = (prefix: string): number => new Set(names.filter((name) => name.startsWith(`${prefix}/`) && name.length > prefix.length + 1)).size;
  const kinds = Object.entries(PREFIXES);
  if (kinds.flatMap(([, prefixes]) => prefixes.map(count)).reduce((sum, n) => sum + n, 0) < MIN_BRANCHES) return undefined;
  return Object.fromEntries(kinds.flatMap(([kind, [first, second]]) => {
    const prefix = count(second) > count(first) ? second : first;
    return taken.includes(prefix) ? [] : [[kind, prefix]];
  }));
}

/** A branch de uma junção feita pelo GitHub. */
export function mergedBranch(subject: string): string | undefined {
  return /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/.exec(subject)?.[1];
}

/** Tira do assunto de um commit o `tipo(escopo):` do começo. */
export function untyped(title: string): string {
  return title.replace(TYPED, '');
}

/** Em que língua sai o que o Ovenbird escreve na entrega: a do que a pessoa escreveu, ou a do repositório. */
export function deliveryLanguage({ changes, check }: Pick<Promised, 'changes' | 'check'>, commits: CommitStyle): Language {
  return languageOf(`${changes}\n${check}`) ?? commits.language ?? 'pt';
}
