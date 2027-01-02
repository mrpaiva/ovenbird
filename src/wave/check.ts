import path from 'node:path';
import { blobAt, readBlobs } from '../repository/index.ts';
import { findConfigured, findProject, findStart, parse, readProjectFile, readText } from '../preparation/index.ts';
import { oneLine, Refused, shortId } from '../system/index.ts';
import { checkFormat, listProblems, specProblems, waveLines, type Wave } from './wave.ts';

/** Confere o arquivo da onda e a spec dela, e devolve as linhas que mostram a ordem. Lê o disco e o git, e não grava nada. */
export function checkWave(file: string): string[] {
  const value = parse(readText(file, 'a onda'), `a onda ${file}`);
  const format = checkFormat(value);
  if (format.length > 0) throw new Refused(...format);
  const wave = value as Wave;
  const problems = [...listProblems(wave.issues), ...readSource(file, wave)];
  if (problems.length > 0) throw new Refused(...problems);
  return waveLines(wave);
}

/** Os erros do projeto e da spec. Se o projeto não serve, a spec não é lida. */
function readSource(file: string, wave: Wave): string[] {
  let commit: string;
  let repository: string;
  try {
    // Um nome configurado vale primeiro, mesmo que termine em .json, como em findProject. O caminho parte da pasta do arquivo da onda, e não da atual.
    const isPath = wave.project.includes('/') || wave.project.endsWith('.json');
    const found = isPath ? findProject(wave.project) : findConfigured(wave.project);
    const project = readProjectFile(path.resolve(path.dirname(path.resolve(file)), found));
    commit = findStart(project);
    repository = project.repository;
  } catch (error) {
    if (error instanceof Refused) return [error.message];
    throw error;
  }
  const blob = blobAt(repository, commit, wave.spec);
  if (blob === undefined) return [`a spec ${oneLine(wave.spec)} não existe no commit ${shortId(commit)} de ${oneLine(repository)}`];
  return specProblems(wave, readBlobs(repository, [blob]).get(blob)!.toString('utf8'));
}
