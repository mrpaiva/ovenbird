import fs from 'node:fs';
import path from 'node:path';
import { appendEvent, draftDir, publishDir, requireMachine, syncDir } from '../run/index.ts';
import { dropBranch, findCommonDir, oneWaveAtATime, shortName, startBranch, tipOf } from '../repository/index.ts';
import { acquireLock, oneLine, Refused } from '../system/index.ts';
import { checkWave, type CheckedWave, takenName } from './check.ts';
import type { StartedIssue, WaveEvent } from './events.ts';
import { openStart } from './state.ts';
import { listWaves, readWave, wavesRoot } from './status.ts';
import type { WaveIssue } from './wave.ts';

/**
 * Uma onda aberta. `lock` é a trava dela, já presa: quem chama a fecha ou a passa adiante. `warnings` são os avisos de
 * `wave check`, e depois os das ondas que não puderam ser lidas, por identificador.
 */
export type OpenedWave = { id: string; name: string; branch: string; issues: number; warnings: string[]; dir: string; lock: number };

/**
 * Abre uma onda a partir de um arquivo que `wave check` aceita: copia a lista, a spec e os tickets conferidos para
 * `waves/<id>/`, cria a branch `onda/<nome>` no commit de partida e grava `wave_started`. Recusa, sem deixar pasta nem
 * branch, o que `wave check` recusa e o que só a abertura recusa. Só uma abertura de cada vez por repositório.
 */
export async function openWave(file: string): Promise<OpenedWave> {
  requireMachine();
  const { warnings, checked } = await checkWave(file);
  const { wave, project, commit } = checked;
  const from = checked.from;
  if (from === undefined) throw new Refused(`a onda precisa partir de uma branch, e ${oneLine(project.base ?? 'HEAD')} não é uma`);
  const commonDir = findCommonDir(project.repository);
  return oneWaveAtATime(commonDir, () => {
    refuseIfChanged(project.repository, wave.name, from, commit);
    const unreadable = refuseIfOpen(project.repository, commonDir);
    return create(checked, from, [...warnings, ...unreadable]);
  });
}

/**
 * Recusa se a branch da onda já existe, ou a de partida não está mais no commit conferido. Com o mesmo texto que `wave check`
 * dá para a branch que ocupa o nome.
 */
function refuseIfChanged(repository: string, name: string, from: string, commit: string): void {
  const taken = takenName(repository, name);
  if (taken.length > 0) throw new Refused(...taken);
  if (tipOf(repository, from) !== commit) {
    throw new Refused(`a branch ${oneLine(shortName(from))} mudou enquanto a onda era aberta; tente de novo`);
  }
}

/**
 * Recusa se outra onda ainda está aberta no mesmo repositório. Uma onda que não se lê não diz de que repositório é, e vira
 * um aviso. Devolve esses avisos, por identificador.
 */
function refuseIfOpen(repository: string, commonDir: string): string[] {
  const warnings: string[] = [];
  for (const id of listWaves()) {
    let open: ReturnType<typeof openStart>;
    try {
      open = openStart(readWave(id));
    } catch (error) {
      warnings.push(`não consegui ler a onda ${id}, e não sei se ela ainda está aberta: ${oneLine((error as Error).message)}`);
      continue;
    }
    if (open === undefined || !sameRepository(open.repository, repository, commonDir)) continue;
    throw new Refused(`a onda ${oneLine(open.name)} (${id}) ainda está aberta em ${oneLine(open.repository)}; só pode haver uma por vez`);
  }
  return warnings;
}

/**
 * É a mesma pasta do git. Se o repositório que a onda gravou não existe mais, vale o caminho gravado, sem o git.
 */
function sameRepository(recorded: string, repository: string, commonDir: string): boolean {
  try {
    return fs.realpathSync(findCommonDir(recorded)) === fs.realpathSync(commonDir);
  } catch {
    return path.resolve(recorded) === path.resolve(repository);
  }
}

/**
 * Monta a pasta da onda fora da lista, grava a cópia e o começo, cria a branch e só então dá o nome à pasta. Uma falha depois
 * da cópia desfaz o que foi feito: a pasta some, e a branch também se ainda está no commit de partida.
 */
function create(checked: CheckedWave, from: string, warnings: string[]): OpenedWave {
  const { wave, projectPath, project, commit, spec, tickets } = checked;
  const branch = `onda/${wave.name}`;
  const root = wavesRoot();
  const draft = draftDir(root);
  let lock: number | undefined;
  let published: string | undefined;
  let branched = false;
  try {
    lock = acquireLock(path.join(draft, 'lock'));
    if (lock === undefined) throw new Error('não consegui usar o flock: ele foi morto por um sinal; tente de novo');
    // O que se copia é o que foi conferido: o `Buffer` da spec e o texto de cada ticket, e não outra leitura do disco.
    fs.writeFileSync(path.join(draft, 'spec.md'), spec, { flush: true });
    fs.mkdirSync(path.join(draft, 'tickets'));
    for (const item of wave.issues) fs.writeFileSync(path.join(draft, ticketFile(item)), tickets.get(item.issue)!, { flush: true });
    const waveJson = { ...wave, project: projectPath, issues: wave.issues.map((item) => ({ ...item, ticket: ticketFile(item) })) };
    fs.writeFileSync(path.join(draft, 'wave.json'), JSON.stringify(waveJson, null, 2) + '\n', { flush: true });
    const started: WaveEvent = {
      v: 1,
      seq: 1,
      at: new Date().toISOString(),
      type: 'wave_started',
      name: wave.name,
      project: project.name,
      repository: project.repository,
      spec: wave.spec,
      base: commit,
      from,
      branch,
      issues: wave.issues.map(startedIssue),
    };
    appendEvent(path.join(draft, 'events.jsonl'), started);
    syncDir(path.join(draft, 'tickets'));
    syncDir(draft);
    // A branch é a última coisa antes de a pasta aparecer: uma queda antes deixa a branch sem onda, que `wave check` aponta.
    refuseIfChanged(project.repository, wave.name, from, commit);
    try {
      startBranch(project.repository, branch, commit, 'ovenbird: onda');
    } catch (error) {
      // Se outra coisa ocupou o nome ou mudou a partida, essa é a recusa que vale; senão, o erro do git.
      refuseIfChanged(project.repository, wave.name, from, commit);
      throw error;
    }
    branched = true;
    published = publishDir(draft, root);
    syncDir(root);
    return { id: path.basename(published), name: wave.name, branch, issues: wave.issues.length, warnings, dir: published, lock };
  } catch (error) {
    undo({ draft, published, branched, repository: project.repository, branch, commit, lock });
    throw error;
  }
}

/**
 * Desfaz uma abertura que falhou depois da cópia. Cada passo é protegido, para nunca trocar o erro original. Se a pasta já
 * tem nome e não volta ao rascunho, a branch fica: uma onda nunca fica sem branch.
 */
function undo({ draft, published, branched, repository, branch, commit, lock }: {
  draft: string; published?: string; branched: boolean; repository: string; branch: string; commit: string; lock?: number;
}): void {
  let named = published;
  if (published !== undefined) {
    try {
      fs.renameSync(published, draft);
      named = undefined;
    } catch {
      // A pasta continua com o nome, e a branch fica com ela.
    }
  }
  if (named === undefined) {
    if (branched) {
      try {
        dropBranch(repository, branch, commit);
      } catch {
        // A branch já não está no commit de partida: fica como está.
      }
    }
    try {
      fs.rmSync(draft, { recursive: true, force: true });
    } catch {
      // O rascunho que sobrou não aparece em `waves/`.
    }
  }
  if (lock !== undefined) {
    try {
      fs.closeSync(lock);
    } catch {
      // A trava já estava solta.
    }
  }
}

/** O arquivo do ticket de uma issue dentro da pasta da onda: `tickets/46.md`. */
function ticketFile(item: WaveIssue): string {
  return `tickets/${item.issue.slice(1)}.md`;
}

/** Uma issue como o `wave_started` a copia: a forma do arquivo, sem o caminho do ticket. */
function startedIssue({ issue, criteria, after, allows }: WaveIssue): StartedIssue {
  return { issue, criteria, ...(after === undefined ? {} : { after }), ...(allows === undefined ? {} : { allows }) };
}
