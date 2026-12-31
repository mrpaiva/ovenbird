import { branchName, layCommit } from './delivery.ts';
import { oneLine } from './errors.ts';
import { deliveryLanguage, type Habits, LANGUAGE_NAMES, languageOf, listRules, untyped } from './habits.ts';
import type { Prefixes } from './results.ts';
import type { Language } from './text.ts';
import { partLabels } from './pull-text.ts';
import type { Promised, Ticket } from './ticket.ts';

/** O que a entrega vai ser: só num fluxo que cria uma branch. */
export type Planned = { run: string; kind: Ticket['kind']; promise: Promised; prefixes?: Prefixes };

/** O jeito do repositório e como a entrega vai sair, como o `status --json` os traz. */
export type HabitsInfo = { unreadable: true } | {
  files: string[];
  commits?: { language: Language | null; conventional: boolean };
  branch?: string;
  pull_request?: { language: Language; template: string | null; unused_template?: { file: string; problem: string } };
};

export function plannedBranch({ run, kind, promise, prefixes }: Planned): string {
  const prefix = prefixes?.[kind];
  return branchName(run, promise.title, { ...(prefix === undefined ? {} : { prefix }), ...(promise.branch === undefined ? {} : { name: promise.branch }) });
}

export function toHabitsInfo({ rules, commits, template }: Habits, planned: Planned | undefined): HabitsInfo {
  if (planned === undefined) return { files: rules };
  const unused = template !== undefined && 'problem' in template ? { unused_template: template } : {};
  return {
    files: rules,
    commits: { language: commits.language ?? null, conventional: commits.conventional },
    branch: plannedBranch(planned),
    pull_request: { language: deliveryLanguage(planned.promise, commits), template: template !== undefined && 'text' in template ? template.file : null, ...unused },
  };
}

/** As linhas do `check` e da aprovação. */
export function habitsLines(info: HabitsInfo, repository: string): string[] {
  if ('unreadable' in info) return [`regras do repositório: não deu para ler ${repository}`];
  const { files, commits, branch, pull_request: pull } = info;
  return [
    `regras do repositório: ${listRules(files)}`,
    ...(commits === undefined ? [] : [
      `commits do repositório: ${commits.language === null ? 'não reconheci o idioma' : `em ${LANGUAGE_NAMES[commits.language]}`}, ${commits.conventional ? 'no formato tipo(escopo): assunto' : 'sem um formato comum'}`,
    ]),
    ...(branch === undefined ? [] : [`branch da entrega: ${branch}`]),
    ...(pull === undefined ? [] : [`texto do PR: em ${LANGUAGE_NAMES[pull.language]}, ${pull.template === null ? 'sem modelo' : `no modelo ${oneLine(pull.template)}`}`]),
  ];
}

export function templateWarning({ file, problem }: { file: string; problem: string }): string {
  return `aviso: não usei o modelo de PR ${oneLine(file)}: ${problem}`;
}

/** Em que o que a pessoa escreveu na seção `## Delivery` não parece com o repositório. Só avisa: um costume não é uma regra. */
export function habitWarnings({ commits, template }: Habits, { promise, prefixes }: Planned, written: readonly string[]): string[] {
  const { title, changes, check, branch } = promise;
  const differs = (given: Language | undefined, usual: Language | undefined): boolean => given !== undefined && usual !== undefined && given !== usual;
  const said = languageOf(title);
  const text = languageOf(`${changes}\n${check}`);
  const model = template !== undefined && 'text' in template ? languageOf(template.text) : undefined;
  const name = (language: Language | undefined): string => LANGUAGE_NAMES[language!];
  return [
    ...(commits.conventional && untyped(title) === title ? [`aviso: title não segue o formato dos commits deste repositório, tipo(escopo): assunto, como em "${oneLine(commits.example!)}"`] : []),
    ...(differs(said, commits.language) ? [`aviso: title está em ${name(said)}, e os commits deste repositório são em ${name(commits.language)}`] : []),
    ...(model !== undefined && differs(text, model) ? [`aviso: changes e check estão em ${name(text)}, e o modelo de PR deste repositório é em ${name(model)}`] : []),
    ...(model === undefined && differs(text, commits.language) ? [`aviso: changes e check estão em ${name(text)}, e os commits deste repositório são em ${name(commits.language)}`] : []),
    ...(written.length > 0 && prefixes === undefined && branch === undefined
      ? ['aviso: não achei um costume de nome de branch; se uma regra escrita diz qual é, ponha o nome em "- branch:", em ## Delivery'] : []),
    ...(template !== undefined && 'problem' in template ? [templateWarning(template)] : []),
  ];
}

/** Como a entrega vai sair, para o planejador: uma regra escrita pode pedir outra coisa, e ele é quem as lê. */
export function describeShape({ commits, template }: Habits, planned: Planned): string {
  const { promise, run } = planned;
  const language = deliveryLanguage(promise, commits);
  const model = template !== undefined && 'text' in template ? template.file : undefined;
  return [
    `Título do commit e do PR: ${promise.title}`,
    `Branch: ${plannedBranch(planned)}`,
    `Mensagem do commit:\n${layCommit(promise, run, '<o que faltar provar>', language).trimEnd()}`,
    `Texto do PR: em ${LANGUAGE_NAMES[language]}, ${model === undefined ? 'sem modelo' : `no modelo ${model}`}, com estas partes, nesta ordem, menos as que ficarem vazias: ${partLabels(language, model !== undefined).join('; ')}`,
  ].join('\n\n');
}
