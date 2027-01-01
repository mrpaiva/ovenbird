import fs from 'node:fs';
import path from 'node:path';
import { shellWord } from './errors.ts';
import { namedFiles } from './findings.ts';
import type { Project } from './flow.ts';
import { brokenText, caseLine, checkLines } from './proof.ts';
import type { CaseResult, Finding, Kept, Proof } from './results.ts';
import { evidenceName, readTail } from './prover.ts';
import type { ProofState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Ticket } from './ticket.ts';
import { sha256, shorten } from './text.ts';

/** O que um agente recebe do fim da saída de um programa, em caracteres. */
const MAX_TAIL = 2000;
/** Quanto do programa de um defeito ele recebe. */
const MAX_PROGRAM = 8000;

/** O comando e o esperado de cada caso, para quem planeja, implementa ou revisa poder rodá-lo. */
export function describeProof({ cases }: Proof): string {
  return cases.map(({ case: id, command, expected = '', cannot = '' }) => (command === undefined
    ? `- ${id}: não dá para testar: ${cannot}`
    : `- ${id}: ${JSON.stringify(command)}\n  esperado: ${expected}`)).join('\n');
}

/** Para o testador refazer: o que ele escreveu, o que estava errado e o que cada programa viu. Nada disso vem do código novo. */
export function describeOldProof(run: RunDir, ticket: Ticket, { proof, old }: ProofState): string {
  const parts = [`Prova ${proof.number}. Os arquivos dela já estão em .ovenbird/.\n${describeProof(proof)}`];
  if (proof.problems !== undefined) parts.push(`Não rodou, porque:\n${proof.problems.map((problem) => `- ${problem}`).join('\n')}`);
  for (const result of proof.problems === undefined ? (old?.cases ?? []) : []) {
    parts.push(`${result.case}, no código de partida: ${oldText(ticket, result)}`);
    if (result.outcome === 'failed') parts.push(...tail(result.case, caseLog(run, old?.evidence, ticket, result.case)));
  }
  return parts.join('\n\n');
}

function oldText(ticket: Ticket, result: CaseResult): string {
  const mustFail = ticket.cases.some(({ id, old_code }) => id === result.case && old_code === 'fails');
  if (result.outcome === 'passed') return `respondeu ${shorten(result.observed ?? '')}, que é o esperado${mustFail ? ', e ele precisava falhar' : ''}`;
  if (result.outcome === 'failed' && result.why !== 'different') return brokenText(result);
  return caseLine(result).slice(result.case.length + 2);
}

/** O que a prova mostrou nos dois códigos, para o revisor. */
export function describeResults({ old, now }: ProofState): string {
  const side = (title: string, cases: CaseResult[] = [], more: string[] = []): string =>
    `${title}:\n${[...cases.map((result) => (result.outcome === 'passed' ? `${result.case}: respondeu o esperado` : caseLine(result))), ...more].map((line) => `- ${line}`).join('\n')}`;
  const checks = now?.checks.flatMap((check) => (check.outcome === 'passed' ? [`${check.check}: não piorou`] : checkLines(check)));
  return [side('No código de partida', old?.cases), side('No código novo', now?.cases, checks)].join('\n\n');
}

/** O fim do que imprimiu cada caso e cada teste do projeto que falhou no código novo. */
export function failedOutputs(run: RunDir, ticket: Ticket, project: Project, { now }: ProofState): string {
  if (now === undefined) return '';
  const parts = now.cases.filter(({ outcome }) => outcome === 'failed').flatMap(({ case: id }) => tail(id, caseLog(run, now.evidence, ticket, id)));
  const checks = project.checks ?? [];
  for (const { check } of now.checks.filter(({ outcome }) => outcome === 'failed')) {
    parts.push(...tail(check, logOf(run, now.evidence, evidenceName('check', checks.findIndex(({ name }) => name === check), check))));
  }
  return parts.join('\n\n');
}

/**
 * O programa de cada defeito confirmado, porque a pasta em que ele estava não existe para quem conserta. `files` são os
 * arquivos guardados de uma revisão, com o resumo de cada um: o que mudou desde então não é mostrado.
 */
export function findingPrograms(run: RunDir, findings: readonly Finding[], confirmed: readonly Kept[], files: (number: number) => Record<string, string>): string {
  return findings.filter((finding) => finding.confirmed).flatMap(({ id }) => {
    const { finding, number } = confirmed.find((kept) => kept.finding.id === id)!;
    const sums = files(number);
    const read = (name: string): string => {
      const file = path.join(run.findings(number), name);
      const content = fs.existsSync(file) ? fs.readFileSync(file) : undefined;
      return content === undefined || sha256(content) !== sums[name] ? '(o arquivo guardado não está mais como era)' : [...content.toString('utf8')].slice(0, MAX_PROGRAM).join('');
    };
    const named = namedFiles(finding.command, sums).map((name) => [name, read(name)] as const);
    // O que o programa importa vai junto.
    const helpers = Object.keys(sums).filter((name) => !named.some(([other]) => other === name) && named.some(([, text]) => text.includes(path.basename(name))));
    return [`${id}: ${finding.command.map((arg) => shellWord(arg)).join(' ')}`, ...[...named, ...helpers.map((name) => [name, read(name)] as const)].map(([name, text]) => `.ovenbird/${name}:\n${text}`)];
  }).join('\n\n');
}

function caseLog(run: RunDir, evidence: string | undefined, { cases }: Ticket, id: string): string {
  return logOf(run, evidence, evidenceName('case', cases.findIndex((item) => item.id === id), id));
}

function logOf(run: RunDir, evidence = '', name: string): string {
  return path.join(run.dir, evidence, name, 'output.log');
}

function tail(name: string, log: string): string[] {
  const text = readTail(log, MAX_TAIL).trimEnd();
  return text === '' ? [] : [`${name} imprimiu, no fim:\n${text}`];
}
