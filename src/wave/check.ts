import path from 'node:path';
import { blobAt, readBlobs } from '../repository/index.ts';
import { checkRoot, findConfigured, findProject, findStart, loadFlow, parse, readProjectFile, readText } from '../preparation/index.ts';
import type { Project } from '../run/index.ts';
import { oneLine, Refused, shortId } from '../system/index.ts';
import { checkFormat, flowProblems, listProblems, specProblems, waveLines, type Wave } from './wave.ts';

/** Confere o arquivo da onda, o projeto, o fluxo da onda e a spec, e devolve as linhas que mostram a ordem. Lê o disco e o git, e não grava nada. */
export function checkWave(file: string): string[] {
  const value = parse(readText(file, 'a onda'), `a onda ${file}`);
  const format = checkFormat(value);
  if (format.length > 0) throw new Refused(...format);
  const wave = value as Wave;
  const problems = [...listProblems(wave.issues), ...readSource(file, wave)];
  if (problems.length > 0) throw new Refused(...problems);
  return waveLines(wave);
}

/**
 * Os erros do projeto, do fluxo da onda e da spec, nessa ordem. Com o projeto errado, nem o fluxo nem a spec são lidos;
 * com o fluxo errado, a spec ainda é.
 */
function readSource(file: string, wave: Wave): string[] {
  let commit: string;
  let project: Project;
  let projectPath: string;
  try {
    // Um nome configurado vale primeiro, mesmo que termine em .json, como em findProject. O caminho parte da pasta do arquivo da onda, e não da atual.
    const isPath = wave.project.includes('/') || wave.project.endsWith('.json');
    const found = isPath ? findProject(wave.project) : findConfigured(wave.project);
    projectPath = path.resolve(path.dirname(path.resolve(file)), found);
    project = readProjectFile(projectPath);
    commit = findStart(project);
  } catch (error) {
    if (error instanceof Refused) return [error.message];
    throw error;
  }
  const root = checkRoot(project.repository);
  if (root.length > 0) return root;
  return [...readWaveFlow(project, projectPath), ...readSpec(project.repository, commit, wave)];
}

/** O fluxo da onda: a falta dele no projeto, ou o que o arquivo tem de errado, cada linha com o prefixo que diz de onde vem. */
function readWaveFlow(project: Project, projectPath: string): string[] {
  if (project.wave === undefined) return [`falta o fluxo da onda em ${oneLine(projectPath)}`];
  let problems: string[];
  try {
    problems = flowProblems(loadFlow(project.wave.flow).flow);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    problems = error.message.split('\n');
  }
  return problems.map((problem) => `fluxo da onda: ${problem}`);
}

/** A spec no commit de partida do projeto, conferida contra a lista da onda. */
function readSpec(repository: string, commit: string, wave: Wave): string[] {
  const blob = blobAt(repository, commit, wave.spec);
  if (blob === undefined) return [`a spec ${oneLine(wave.spec)} não existe no commit ${shortId(commit)} de ${oneLine(repository)}`];
  return specProblems(wave, readBlobs(repository, [blob]).get(blob)!.toString('utf8'));
}
