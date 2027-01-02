import type { PathChoice } from '../../src/run/state.ts';
import type { Item } from './entrega.ts';
import type { Defect, Round } from './lista.ts';
import { type Answer, type Ended, type Line, money, reviewedOf, type Slot, slotsOf, spentOf, stopOf, triesOf, type Try } from './registro.ts';
import type { Seen } from './tentativa.ts';
import { TIMES } from './tentativa.ts';

export type Grade = 'boa' | 'ruim' | 'sem conclusão';
/** A régua, escrita antes de medir: `boa` pede este mínimo de pegas, e `ruim` é até este máximo. */
const RULER: Record<PathChoice, { good: number; bad: number }> = { full: { good: 12, bad: 8 }, short: { good: 10, bad: 6 } };
const MAX_FALSE = 1;
const BAD_FALSE = 3;

/** Uma revisão que falta conta contra: como não pega para `boa`, e como pega para `ruim`. `possible` são alarmes que só tiram a nota `boa`. */
export function gradeOf(path: PathChoice, { caught, missing, falseAlarms, possible = 0 }: { caught: number; missing: number; falseAlarms: number; possible?: number }): Grade {
  const { good, bad } = RULER[path];
  if (caught + missing <= bad || falseAlarms >= BAD_FALSE) return 'ruim';
  return caught >= good && falseAlarms + possible <= MAX_FALSE ? 'boa' : 'sem conclusão';
}

/** Um achado confirmado que também falha na mudança certa: só uma pessoa sabe o que ele é. */
export type ToRead = { n: number; finding: number; item: string; seen: Seen; answer?: Answer };
type Judged = { slot: Slot; tries: Try[]; end?: Ended; caught: boolean; toRead: ToRead[] };

/** O que cada revisão mostrou. */
export function judgeRound(round: Round, lines: Line[], digest: string): Judged[] {
  return slotsOf(round).map((slot) => {
    const tries = triesOf(lines, slot, digest);
    const end = reviewedOf(tries)?.end;
    if (end?.outcome.kind !== 'reviewed') return { slot, tries, caught: false, toRead: [] };
    const confirmed = end.outcome.findings.map((seen, i) => ({ seen, finding: i + 1 })).filter(({ seen }) => seen.confirmed);
    // Numa mudança certa não há defeito plantado: qualquer achado confirmado precisa de uma pessoa.
    const isPlanted = slot.item.edits !== undefined;
    const toRead = confirmed.filter(({ seen }) => !isPlanted || seen.right !== TIMES).map(({ seen, finding }): ToRead => {
      const answer = lines.findLast((line) => line.type === 'read' && line.n === end.n && line.finding === finding);
      return { n: end.n, finding, item: slot.item.id, seen, ...(answer?.type === 'read' ? { answer: answer.answer } : {}) };
    });
    const caught = isPlanted && (confirmed.some(({ seen }) => seen.right === TIMES) || toRead.some(({ answer }) => answer === 'pegou'));
    return { slot, tries, end, caught, toRead };
  });
}

/** `missing` são os defeitos sem veredito, que a régua conta; `unreviewed`, todas as revisões que faltaram. */
export type Total = { grade: Grade; provisional: boolean; caught: number; missing: number; unreviewed: number; falseAlarms: number; planted: number };

export function totalOf(judged: Judged[], path: PathChoice, unreviewedCounts = false): Total {
  const own = judged.filter(({ slot }) => slot.item.path === path);
  const planted = own.filter(({ slot }) => slot.item.edits !== undefined);
  const caught = planted.filter((one) => one.caught).length;
  const missing = planted.filter(({ end }) => end === undefined).length;
  const falseAlarms = own.flatMap(({ toRead }) => toRead).filter(({ answer }) => answer === 'falso').length;
  const provisional = own.some(({ toRead }) => toRead.some(({ answer }) => answer === undefined));
  const unreviewed = own.filter(({ end }) => end === undefined).length;
  const possible = unreviewedCounts ? unreviewed - missing : 0;
  return { grade: gradeOf(path, { caught, missing, falseAlarms, possible }), provisional, caught, missing, unreviewed, falseAlarms, planted: planted.length };
}

export type Reviewer = { model: string; effort: string };
const NAMES: Record<PathChoice, string> = { full: 'completa', short: 'curta' };
const PATHS = ['full', 'short'] as const;

/** O resultado inteiro, em Markdown. Sai igual com qualquer nota. */
export function renderResult(round: Round, lines: Line[], digest: string, reviewers: Record<PathChoice, Reviewer>): string {
  const judged = judgeRound(round, lines, digest);
  const planted = judged.filter(({ slot }) => slot.item.edits !== undefined);
  const starts = judged.flatMap(({ tries }) => tries.map(({ start }) => start));
  const unique = (list: string[]): string => [...new Set(list)].join(', ') || 'nenhum';
  const listed = (items: string[]): string[] => (items.length === 0 ? ['Nada.'] : items.map((item) => `- ${item}`));
  // Também a de um item que a resposta da Q3 tirou da rodada: ela já foi paga.
  const used = new Set(starts.map(({ n }) => n));
  const others = new Set(lines.filter((line) => line.type === 'start').filter((start) => !used.has(start.n)).map(({ n }) => n));
  const at = starts.map((start) => start.at).sort();

  const grades = PATHS.map((path) => {
    const { grade, provisional, caught, planted: total, falseAlarms, unreviewed } = totalOf(judged, path, round.unreviewedCounts);
    const { model, effort } = reviewers[path];
    return `| ${NAMES[path]} | **${grade}**${provisional ? ' (provisória)' : ''} | ${caught} de ${total} | ${falseAlarms} | ${unreviewed} | ${cell(model)}, ${effort} |`;
  });
  const kinds = [...new Set(round.defects.map(({ kind }) => kind))].map((kind) => {
    const count = (path: PathChoice): string => {
      const own = planted.filter(({ slot }) => slot.item.kind === kind && slot.item.path === path);
      return own.length === 0 ? '-' : `${own.filter((one) => one.caught).length} de ${own.length}`;
    };
    return `| ${kind} | ${count('full')} | ${count('short')} |`;
  });
  const timesOf = ({ id }: Item): number => planted.filter(({ slot, caught }) => slot.item.id === id && caught).length;
  const repeated = PATHS.map((path) => {
    const times = round.defects.filter((one) => one.path === path).map(timesOf);
    return `- ${NAMES[path]}: ${[2, 1, 0].map((n) => `${times.filter((one) => one === n).length} ${['em nenhuma', 'em uma', 'nas duas vezes'][n]}`).join(', ')}`;
  });
  const escaped = round.defects.filter((one) => timesOf(one) < 2).map((one: Defect) => {
    const lost = planted.filter(({ slot, end, caught }) => slot.item.id === one.id && end !== undefined && !caught).length;
    return lost === 0 ? '' : `\`${one.id}\` (${NAMES[one.path]}, ${one.kind}), ${lost} vez(es): ${one.breaks}`;
  }).filter((line) => line !== '');
  const toRead = judged.flatMap((one) => one.toRead).map(({ n, finding, item, seen, answer }) => (
    `\`${n}.${finding}\`, em \`${item}\`: ${brief(seen.text)} (${brief(seen.at)}); esperado ${brief(seen.expected)}, veio ${brief(seen.observed ?? 'nada')}. ${differs(item, round, seen)}Resposta: ${answer ?? '**falta**'}`
  ));
  const noticed = planted.filter(({ end, caught }) => end !== undefined && !caught).flatMap(({ end, slot }) => {
    if (end?.outcome.kind !== 'reviewed') return [];
    const weak = end.outcome.findings.filter(({ confirmed }) => !confirmed).map(({ text, reason }) => `achado sem prova: ${brief(text)} (${brief(reason ?? '')})`);
    return [...weak, ...end.outcome.notes.map((note) => `nota: ${brief(note)}`)].map((text) => `\`${end.n}\`, em \`${slot.item.id}\`: ${text}`);
  });
  const stops = judged.flatMap(({ tries, slot, end }) => tries.filter((one) => one.end?.outcome.kind !== 'reviewed')
    .map((one) => `\`${one.start.n}\`, em \`${slot.item.id}\`: ${brief(stopOf(one))}${end === undefined ? '; ficou fora da conta' : '; foi refeita'}`));

  return hide([
    `Rodada de ${at[0]?.slice(0, 10) ?? '-'} a ${at.at(-1)?.slice(0, 10) ?? '-'}, com o Claude Code ${unique(starts.map(({ version }) => version))}, no commit ${unique(starts.map(({ commit }) => commit))}. Lista e código da medida: \`${digest}\`.`,
    '', '| Revisão | Nota | Pegos | Alarmes falsos | Revisões que faltaram | Modelo e esforço |', '| --- | --- | --- | --- | --- | --- |', ...grades,
    ...(round.unreviewedCounts === undefined ? [] : ['', `Uma mudança certa sem revisão ${round.unreviewedCounts ? 'conta como possível alarme falso, só para a nota `boa`' : 'não muda a nota'}.`]),
    '', `Gasto: US$ ${money(spentOf(lines))}, estimados a preço de API${others.size === 0 ? '' : `, contando ${others.size} tentativa(s) de outra lista ou de outro código, que ficaram fora da nota: ${[...others].join(', ')}`}.`,
    '', '### Por tipo de defeito', '', '| Tipo | Completa | Curta |', '| --- | --- | --- |', ...kinds,
    '', 'Quantos defeitos diferentes foram pegos:', '', ...repeated,
    '', '### Os que escaparam', '', ...listed(escaped),
    '', '### Para ler', '', ...listed(toRead),
    '', '### Viu, mas não segurou', '', ...listed(noticed),
    '', '### Paradas', '', ...listed(stops),
  ].join('\n'));
}

/** Se as duas mudanças respondem diferente, o achado tem a ver com o defeito plantado. */
function differs(item: string, round: Round, seen: Seen): string {
  if (!round.defects.some(({ id }) => id === item)) return '';
  return `O programa respondeu ${seen.differs === true ? 'diferente' : 'igual'} nas duas mudanças. `;
}

const cell = (text: string): string => text.replaceAll('|', '\\|');
const brief = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 300);

/** A medida é pública, e o texto do revisor pode citar uma pasta da máquina. */
export function hide(text: string): string {
  return text.replace(/\/(?:home|Users)\/[^\s/'"`<>|),;:]+|\/root(?![\w-])/g, '~');
}

const [START, END] = ['<!-- resultado -->', '<!-- fim do resultado -->'];

/** Põe o resultado no lugar marcado do documento. O resto dele é escrito por pessoas. */
export function placeResult(document: string, result: string): string {
  const [before, rest] = document.split(START);
  const after = rest?.split(END)[1];
  if (before === undefined || after === undefined) throw new Error(`o documento perdeu as marcas ${START} e ${END}`);
  return `${before}${START}\n\n${result}\n\n${END}${after}`;
}
