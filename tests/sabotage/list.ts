export type Edit = { file: string; find: string; put: string };
export type Sabotage = {
  /** Fatia e lugar na revisão: `fluxo-1` é o defeito 1, e `fluxo-t1` vem de "Testes que não protegiam". */
  id: string;
  /** O que o programa passa a fazer de errado. */
  breaks: string;
  edits: Edit[];
  /** O único teste que roda, e que precisa falhar. */
  test: { file: string; name: string };
  /** Quantas vezes tentar, quando a revisão diz que o teste só pega às vezes. */
  times?: number;
  /** Neste caso o programa fica preso, e o que prova a sabotagem é o teste não terminar. */
  hangs?: boolean;
};

/**
 * As alterações descritas no `review.md` da Fluxo e no da Ticket. Uma correção é sabotada desfazendo o que ela fez.
 * As da Prova têm o número da linha de `Must never` da spec, na ordem: `prova-3` tira a proteção da terceira. As que têm `r` desfazem uma correção da revisão dela.
 * As da Entrega, as da Regras e as do Caminho curto (`curto-`) seguem a mesma ordem, cada uma na spec dela.
 * Duas ficaram de fora, porque nenhum teste cai com elas:
 * - o defeito 3 da Fluxo, a cópia lenta: mesmo com a correção desfeita, os 3 mil arquivos do teste cabem em meio segundo;
 * - o `-I` do `git grep`: a revisão da Ticket já diz que tirá-lo não muda o resultado do teste.
 *
 * E uma é mais forte que o defeito: o 5 da Fluxo era um prazo de 5 s para o aviso, e não a falta dele. Com 5 s, o
 * teste quase sempre passa.
 */
export const SABOTAGES: Sabotage[] = [
  {
    id: 'fluxo-1a',
    breaks: 'a retomada não olha se um processo do passo antigo ainda está vivo',
    edits: [{ file: 'src/lock.ts', find: 'if (fd !== undefined && !lastStepAlive(path)) return fd;', put: 'if (fd !== undefined) return fd;' }],
    test: { file: 'tests/s5-resume.test.ts', name: '26: com a trava livre e um processo do passo antigo ainda morrendo, resume sai com 1' },
  },
  {
    id: 'fluxo-1b',
    breaks: 'o condutor não anota qual é o processo 1 do passo',
    edits: [{ file: 'src/sandbox.ts', find: '    recordStep(lockPath, ...[...open].flatMap(({ init }) => init ?? []));\n', put: '' }],
    test: { file: 'tests/s5-resume.test.ts', name: '26: o condutor anota o processo 1 do passo antes de o script começar' },
  },
  {
    id: 'fluxo-2a',
    breaks: 'quando o bwrap de fora morre na preparação, ninguém encerra o que sobrou',
    edits: [{ file: 'src/sandbox.ts', find: '      else killOrphans(lockPath, [...open].filter((other) => other !== box).flatMap(({ child, init }) => [child.pid ?? 0, init?.pid ?? 0]));\n', put: '' }],
    test: { file: 'tests/crash-window.test.ts', name: '28: se só o bwrap de fora morre na preparação, o passo falha em vez de rodar para sempre' },
  },
  {
    id: 'fluxo-2b',
    breaks: 'um bwrap parado com a trava faz a execução parecer viva',
    edits: [{ file: 'src/lock.ts', find: 'return isLocked(path) && orphans(path).length === 0;', put: 'return isLocked(path);' }],
    test: { file: 'tests/crash-window.test.ts', name: '24, 26, 29: vigia e condutor mortos na preparação do bwrap aparecem como interrupted, e resume funciona' },
  },
  {
    id: 'fluxo-2c',
    breaks: 'cancel não encerra o bwrap que ficou parado com a trava',
    edits: [{ file: 'src/lock.ts', find: '    killOrphans(path);\n    const fd', put: '    const fd' }],
    test: { file: 'tests/crash-window.test.ts', name: '24, 26, 29: vigia e condutor mortos na preparação do bwrap aparecem como interrupted, e cancel funciona' },
  },
  {
    id: 'fluxo-4',
    breaks: 'toda morte do condutor avisa que a execução foi interrompida',
    edits: [{ file: 'src/after-crash.ts', find: 'view.flow && view.state && reasonToNotify(view.flow, view.state);', put: "view.flow && view.state && reasonToNotify(view.flow, { ...view.state, status: 'failed', reason: 'interrupted' });" }],
    test: { file: 'tests/s4-person.test.ts', name: '23: condutor morto enquanto avisa não vira um aviso falso de queda' },
  },
  {
    id: 'fluxo-5',
    breaks: 'um aviso travado não tem prazo para terminar',
    edits: [{ file: 'src/notify.ts', find: 'timeout: 2000, ', put: '' }],
    test: { file: 'tests/s5-cancel.test.ts', name: '29: com o aviso travado depois de uma queda, cancel ainda deixa zero processos em 5 s' },
  },
  {
    id: 'fluxo-6',
    breaks: 'check mostra só um dos ciclos que dividem um passo',
    edits: [{ file: 'src/flow.ts', find: 'for (const cycle of cycles(spent)) {', put: 'for (const cycle of cycles(spent).slice(0, 1)) {' }],
    test: { file: 'tests/flow.test.ts', name: '9: ciclos que dividem um passo aparecem cada um na sua linha' },
  },
  {
    id: 'fluxo-7',
    breaks: 'uma resposta chamada antes de a pergunta existir vale para ela',
    edits: [{ file: 'src/cli.ts', find: '  if (calledAt() < stoppedAt && stoppedAt <= Date.now()) throw changed(run);\n', put: '' }],
    test: { file: 'tests/s4-person.test.ts', name: '22: resposta chamada antes de a pergunta existir não vale para ela, por mais que demore a começar' },
  },
  {
    id: 'fluxo-t1',
    breaks: 'o passo seguinte começa sem esperar a morte do processo 1',
    edits: [{ file: 'src/sandbox.ts', find: '      if (box.init !== undefined) await waitUntilDead(box.init);\n', put: '' }],
    test: { file: 'tests/s1-run.test.ts', name: '6: processo do passo preso gravando em disco demora a morrer, e o passo seguinte espera' },
    times: 12,
  },
  {
    id: 'fluxo-t2',
    breaks: 'o condutor não aplica o prazo padrão',
    edits: [{ file: 'src/conductor.ts', find: 'timeoutSeconds: timeoutSeconds(step),', put: 'timeoutSeconds: step.timeout_seconds ?? Infinity,' }],
    test: { file: 'tests/s5-cancel.test.ts', name: '28: o condutor aplica o prazo de 1800 segundos quando o fluxo não traz o campo' },
  },
  {
    id: 'fluxo-t3',
    breaks: 'answers traz só a última resposta',
    edits: [{ file: 'src/state.ts', find: 'state.answers.push({ step, verdict, text, at });', put: 'state.answers = [{ step, verdict, text, at }];' }],
    test: { file: 'tests/s4-person.test.ts', name: '21: cada passo recebe todas as respostas, em ordem' },
  },
  {
    id: 'fluxo-t4',
    breaks: 'status tenta pegar a trava',
    edits: [{ file: 'src/lock.ts', find: 'return isLocked(path) && orphans(path).length === 0;', put: 'const fd = acquireLock(path);\n  if (fd !== undefined) fs.closeSync(fd);\n  return fd === undefined && orphans(path).length === 0;' }],
    test: { file: 'tests/s1-run.test.ts', name: '8, 30: status nunca tenta pegar a trava' },
  },
  {
    id: 'fluxo-t5',
    breaks: 'status diz que a execução foi interrompida sem ler uma segunda vez',
    edits: [{ file: 'src/store.ts', find: 'if (state.lastSeq === lastSeq) return', put: 'return' }],
    test: { file: 'tests/state.test.ts', name: '30: só é interrupted quando nada mudou entre duas leituras' },
  },
  {
    id: 'fluxo-t6',
    breaks: 'cancel grava outro fim numa execução que terminou enquanto ele esperava',
    edits: [{ file: 'src/cli.ts', find: "  if (status === 'delivered') throw new Refused(`a execução ${id} terminou antes do cancelamento: delivered`);\n", put: '' }],
    test: { file: 'tests/s5-cancel.test.ts', name: '29: se a execução termina enquanto cancel espera, ele sai com 1 e não grava outro fim' },
  },
  {
    id: 'fluxo-t7',
    breaks: 'uma execução cancelada também avisa',
    edits: [{ file: 'src/notify.ts', find: "    case 'delivered':\n", put: "    case 'cancelled':\n    case 'delivered':\n" }],
    test: { file: 'tests/s4-person.test.ts', name: '21: resposta que leva a cancelled encerra a execução' },
  },
  {
    id: 'ticket-1a',
    breaks: 'um título recuado dentro de um critério fecha a seção',
    edits: [{ file: 'src/ticket.ts', find: 'const heading = /^(#{1,6})', put: 'const heading = /^ {0,3}(#{1,6})' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T10: título recuado é parte do item, e o que vem depois dele não some' },
  },
  {
    id: 'ticket-1b',
    breaks: 'um caso ou critério fora da seção dele some sem erro',
    edits: [{ file: 'src/ticket.ts', find: '      else if (!line.fenced) checkLost(line, errors);\n', put: '' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T10: caso ou critério que ficou fora da seção, por um título errado, é recusado' },
  },
  {
    id: 'ticket-2',
    breaks: 'uma linha colada à continuação de um critério some sem erro',
    edits: [{ file: 'src/ticket.ts', find: '        open.rest.push(text);\n        glued = true;\n', put: '        open.rest.push(text);\n' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T10: em Criteria, linha colada à continuação depois de um branco é recusado com o número da linha' },
  },
  {
    id: 'ticket-3',
    breaks: 'uma cópia do ticket que não dá para ler esconde a pergunta',
    // São duas proteções para o mesmo caso: tirar uma só não muda nada.
    edits: [
      { file: 'src/store.ts', find: '  } catch {\n    return undefined;\n  }\n}\n\nexport function ticketTitle', put: '  } catch (error) {\n    throw error;\n  }\n}\n\nexport function ticketTitle' },
      { file: 'src/versions.ts', find: '    if (!fs.statSync(file).isFile()) return undefined;\n', put: '' },
    ],
    test: { file: 'tests/t1-approval.test.ts', name: 'T5: com a cópia trocada por uma pasta, approved é recusado, status avisa e cancel funciona' },
  },
  {
    id: 'ticket-4',
    breaks: 'o mesmo caminho escrito de dois jeitos só é achado em um deles',
    edits: [{ file: 'src/names.ts', find: 'for (const name of paths.get(file) ?? []) found', put: 'for (const name of (paths.get(file) ?? []).slice(-1)) found' }],
    test: { file: 'tests/t3-names.test.ts', name: 'T16: o mesmo caminho escrito de dois jeitos, e nomes que parecem caminho de fora, padrão ou opção' },
  },
  {
    id: 'ticket-5',
    breaks: 'um nome que parece um caminho de fora do repositório vai para a busca de caminhos',
    edits: [{ file: 'src/names.ts', find: '[...paths.keys()].filter((file) => !/^(\\.|\\.\\.|\\/.*|\\.\\.\\/.*)$/s.test(file));', put: '[...paths.keys()];' }],
    test: { file: 'tests/t3-names.test.ts', name: 'T16: o mesmo caminho escrito de dois jeitos, e nomes que parecem caminho de fora, padrão ou opção' },
  },
  {
    id: 'ticket-6',
    breaks: 'forma é achado dentro de formação',
    edits: [{ file: 'src/names.ts', find: 'if (!hasWord(text, name)) continue;', put: 'if (!text.includes(name)) continue;' }],
    test: { file: 'tests/t3-names.test.ts', name: 'T16: parte de uma palavra acentuada não é a palavra' },
  },
  {
    id: 'ticket-7',
    breaks: 'um termo vago em itálico passa como esperado válido',
    edits: [{ file: 'src/ticket.ts', find: '(?<![\\\\p{L}\\\\p{N}])${term.replace(\' \', \'\\\\s+\')}(?![\\\\p{L}\\\\p{N}])', put: '(?<![\\\\p{L}\\\\p{N}_])${term.replace(\' \', \'\\\\s+\')}(?![\\\\p{L}\\\\p{N}_])' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T12: ênfase do Markdown não esconde o termo vago' },
  },
  {
    id: 'ticket-8',
    breaks: 'um ticket fora de UTF-8 vai para a aprovação',
    edits: [{ file: 'src/intake.ts', find: '  if (!isUtf8(fs.readFileSync(file))) throw new Refused(`o ticket não está em UTF-8: ${file}`);\n', put: '' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T13: ticket que não é arquivo comum, ou não está em UTF-8, é recusado' },
  },
  {
    id: 'ticket-9',
    breaks: 'o comando sugerido não funciona quando a resposta tem espaço no nome',
    edits: [{ file: 'src/report.ts', find: '${shellWord(verdict)}', put: '${oneLine(verdict)}' }],
    test: { file: 'tests/t5-status.test.ts', name: 'T27: resposta com espaço no nome sai entre aspas, e o comando mostrado funciona' },
  },
  {
    id: 'ticket-10',
    breaks: 'status perde o recuo feito com tabulação',
    edits: [{ file: 'src/report.ts', find: "/^\\s*/.exec(line)![0].replaceAll('\\t', '    ').length", put: '/^ */.exec(line)![0].length' }],
    test: { file: 'tests/t5-status.test.ts', name: 'T2: status mantém o recuo com tabulação e mostra os caracteres que invertem o texto' },
  },
  {
    id: 'ticket-11a',
    breaks: 'um cano no lugar do original prende o status',
    edits: [{ file: 'src/versions.ts', find: '    if (!fs.statSync(file).isFile()) return undefined;\n', put: '' }],
    test: { file: 'tests/t5-status.test.ts', name: 'T25: um cano no lugar do original não prende o status' },
    hangs: true,
  },
  {
    id: 'ticket-11b',
    breaks: 'uma pasta ou um cano é aceito como ticket',
    edits: [{ file: 'src/intake.ts', find: "  if (fs.statSync(file, { throwIfNoEntry: false })?.isFile() === false) throw new Refused(`o ticket precisa ser um arquivo comum: ${file}`);\n", put: '' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T13: ticket que não é arquivo comum, ou não está em UTF-8, é recusado' },
  },
  {
    id: 'ticket-12',
    breaks: 'um Kind dentro de um bloco de código vale como o verdadeiro',
    edits: [{ file: 'src/ticket.ts', find: 'const value = fenced ? undefined : ', put: 'const value = ' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T9: Kind só vale uma vez, antes da primeira seção e fora de bloco de código' },
  },
  {
    id: 'ticket-d1',
    breaks: 'um critério com o número em negrito passa como contexto',
    edits: [{ file: 'src/ticket.ts', find: ' || /^[\\s>*_|\\p{Cf}]+\\d+[a-z]?[.)]/iu.test(line)', put: '' }],
    test: { file: 'tests/t2-check.test.ts', name: 'T10: em Criteria, número em negrito é recusado com o número da linha' },
  },
  {
    id: 'ticket-d2',
    breaks: 'com a cópia estragada, a resposta que cancela vira ticket_altered',
    edits: [{ file: 'src/conductor.ts', find: "if (given.problem !== undefined && current !== 'cancelled') {", put: 'if (given.problem !== undefined) {' }],
    test: { file: 'tests/t1-approval.test.ts', name: 'T5: com a cópia apagada, approved é recusado, status avisa e cancel funciona' },
  },
  {
    id: 'ticket-d3',
    breaks: 'os caracteres que invertem a direção do texto chegam ao terminal',
    edits: [{ file: 'src/errors.ts', find: '\\u202a-\\u202e', put: '' }],
    test: { file: 'tests/t5-status.test.ts', name: 'T2: status mantém o recuo com tabulação e mostra os caracteres que invertem o texto' },
  },
  {
    id: 'prova-1a',
    breaks: 'um caso que não rodou esconde um que falhou',
    edits: [{ file: 'src/proof.ts', find: "(['failed', 'environment', 'inconclusive'] as const)", put: "(['environment', 'inconclusive', 'failed'] as const)" }],
    test: { file: 'tests/proof.test.ts', name: 'P4, P17: falha vence tudo, depois a máquina, depois o que não rodou; só tudo certo é passed' },
  },
  {
    id: 'prova-1b',
    breaks: 'o check aceita um fluxo que entrega sem passar pela prova',
    edits: [{ file: 'src/flow.ts', find: "if (without(isProven, [name]).has('delivered'))", put: "if (without(isProven, [name]).has('nunca'))" }],
    test: { file: 'tests/p2-check.test.ts', name: 'P6: outro implementador depois da prova é recusado, com o passo' },
  },
  {
    id: 'prova-1c',
    breaks: 'a pessoa aceita sem prova um código que não é o que ela viu',
    edits: [{ file: 'src/cli.ts', find: 'if (tree !== now.tree) {', put: "if (tree === '') {" }],
    test: { file: 'tests/p6-accept.test.ts', name: 'P28: mudou o código à mão enquanto esperava: accept é recusado, e recheck prova e entrega o que a pessoa fez' },
  },
  {
    id: 'prova-1d',
    breaks: 'uma falha do código novo pode ser aceita sem prova',
    edits: [{ file: 'src/flow.ts', find: "(verdict === 'inconclusive' || verdict === 'environment')", put: "verdict !== 'passed'" }],
    test: { file: 'tests/p2-check.test.ts', name: 'P6: falha que pode ser aceita é recusado, com o passo' },
  },
  {
    id: 'prova-2a',
    breaks: 'quem implementa consegue mudar a prova',
    edits: [{ file: 'src/sandbox.ts', find: "['--ro-bind', proof, `${WORK}/${PROOF_DIR}`]", put: "['--bind', proof, `${WORK}/${PROOF_DIR}`]" }],
    test: { file: 'tests/p3-apart.test.ts', name: 'P10: quem planeja e quem implementa leem e rodam a prova, e não conseguem mudá-la' },
  },
  {
    id: 'prova-2b',
    breaks: 'um arquivo da prova trocado roda como se fosse o original',
    edits: [{ file: 'src/prover.ts', find: '    if (sha256(fs.readFileSync(file)) !== sum) return `mudou ${file}`;\n', put: '' }],
    test: { file: 'tests/p3-apart.test.ts', name: 'P12: um arquivo da prova que mudou para a execução antes de rodar qualquer caso, e resume continua depois de restaurado' },
  },
  {
    id: 'prova-3',
    breaks: 'o testador recebe o que o código novo respondeu',
    edits: [{ file: 'src/agent.ts', find: '...(lastWork?.result.step === step ? { lastWork } : {}),', put: '...(lastWork === undefined ? {} : { lastWork }),' }],
    test: { file: 'tests/p3-apart.test.ts', name: 'P11: o testador que refaz a prova só vê o commit de partida, a prova dele e o que ela viu no código antigo' },
  },
  {
    id: 'prova-4a',
    breaks: 'um nome que não existe conta como o defeito',
    edits: [{ file: 'src/proof.ts', find: "const term = side === 'old' ? missingCode(observed, about) : undefined;", put: 'const term = undefined as string | undefined;' }],
    test: { file: 'tests/p4-routes.test.ts', name: 'P15: um import quebrado e um nome que não existe voltam ao testador, com o motivo e o fim da saída; na segunda, a pessoa é chamada' },
  },
  {
    id: 'prova-4b',
    breaks: 'um programa que não respondeu conta como o defeito',
    edits: [{ file: 'src/proof.ts', find: "const broken = tried.filter(({ why }) => why !== 'different');", put: "const broken = tried.filter(({ why }) => why === 'missing_code');" }],
    test: { file: 'tests/proof.test.ts', name: 'P3, P15, P16: no código antigo, o defeito precisa aparecer em todos os que deviam mostrá-lo' },
  },
  {
    id: 'prova-5',
    breaks: 'ninguém avisa que a prova espera outra coisa que não o que o ticket diz',
    edits: [{ file: 'src/proof-report.ts', find: 'given !== undefined && !matchesTicket(expected, given)', put: "given === ''" }],
    test: { file: 'tests/p1-proof.test.ts', name: 'P2: o status avisa quando o valor entre crases do ticket não é o que a prova espera, e quando não há nenhum' },
  },
  {
    id: 'prova-6',
    breaks: 'o que o programa imprime vira a resposta dele',
    edits: [{ file: 'src/prover.ts', find: "const observed = shown.answer?.toString('utf8') ?? '';", put: 'const observed = shown.last;' }],
    test: { file: 'tests/p3-apart.test.ts', name: 'P13: o resultado sai do que o programa gravou, e nunca do que ele imprimiu; a caixa não tem rede nem login' },
  },
  {
    id: 'prova-7',
    breaks: 'um código diferente do que foi provado é entregue',
    edits: [{ file: 'src/worktree.ts', find: '  if (proven !== undefined && tree !== proven) throw new ChangedAfterProof();\n', put: '' }],
    test: { file: 'tests/p6-accept.test.ts', name: 'P28: uma mudança depois da prova para no fim, e resume prova de novo' },
  },
  {
    id: 'prova-8a',
    breaks: 'um teste do projeto que sumiu passa em silêncio',
    edits: [{ file: 'src/proof.ts', find: 'found.missing.length + found.unclear.length > 0', put: 'found.unclear.length > 0' }],
    test: { file: 'tests/p5-checks.test.ts', name: 'P22: um teste que sumiu: inconclusive' },
  },
  {
    id: 'prova-8b',
    breaks: 'um teste que piorou não conta',
    edits: [{ file: 'src/junit.ts', find: 'const worse = failed > oldFailed;', put: 'const worse = failed > oldFailed && oldPassed === 0;' }],
    test: { file: 'tests/p5-checks.test.ts', name: 'P22: um teste que passava e agora falha: failed' },
  },
  {
    id: 'prova-9a',
    breaks: 'uma opinião do revisor sobre algo que já era assim segura a entrega',
    edits: [{ file: 'src/findings.ts', find: "return note('o código antigo já não respondia o esperado, e nenhum critério do ticket fala disso');", put: 'return confirmed();' }],
    test: { file: 'tests/p8-review.test.ts', name: 'P33: cada achado roda nos dois códigos, e só o confirmado bloqueia' },
  },
  {
    id: 'prova-9b',
    breaks: 'o mesmo achado com outra hora na resposta nunca chega à pessoa',
    edits: [{ file: 'src/findings.ts', find: 'const ids = confirmed.map(({ id }) => id).sort();', put: 'const ids = confirmed.map(({ id, observed }) => [id, observed]);' }],
    test: { file: 'tests/p8-review.test.ts', name: 'P34, P35: o mesmo achado pela segunda vez chama a pessoa sem pagar o modelo, qualquer que seja a resposta, e ela pode entregar assim' },
  },
  {
    id: 'prova-10',
    breaks: 'o que está em .ovenbird entra na mudança',
    edits: [{ file: 'src/worktree.ts', find: '  if (copy.proves) removeInside(copy, PROOF_DIR);\n', put: '' }],
    test: { file: 'tests/p6-accept.test.ts', name: 'P10: o que aparecer em .ovenbird na cópia nunca vira mudança' },
  },
  {
    id: 'prova-11',
    breaks: 'um link deixado em /out é tratado como arquivo',
    edits: [{ file: 'src/prover.ts', find: '  if (!stat.isFile()) return `${name} não é um arquivo comum`;\n', put: '' }],
    test: { file: 'tests/p3-apart.test.ts', name: 'P14: um link em /out/observed conta como não ter respondido, e o resultado diz' },
  },
  {
    id: 'prova-12a',
    breaks: 'um relatório que os testes do projeto não gravam só aparece depois de pagar um modelo',
    edits: [{ file: 'src/prover.ts', find: 'if (check.junit === true && report === undefined) return broken(', put: 'if (check.junit === true && exit < 0) return broken(' }],
    test: { file: 'tests/p5-checks.test.ts', name: 'P23: um item que não grava o relatório que promete para antes de qualquer modelo, e resume roda de novo' },
  },
  {
    id: 'prova-12b',
    breaks: 'a revisão que já estava no disco é paga de novo',
    edits: [{ file: 'src/agent.ts', find: "if (state.unread && answered.kind === 'verdict') {", put: "if (state.unread && worker !== 'reviewer' && answered.kind === 'verdict') {" }],
    test: { file: 'tests/p6-accept.test.ts', name: 'P29: morto com a resposta do reviewer já no disco, resume a usa sem chamar o modelo' },
  },
  {
    id: 'prova-r1',
    breaks: 'dois testes com o mesmo nome contam como um só',
    edits: [{ file: 'src/junit.ts', find: 'else outcomes.push(outcome);', put: 'else outcomes[0] = outcome;' }],
    test: { file: 'tests/p10-review.test.ts', name: 'P22: vários com o mesmo nome, outro quebra onde já falhava um: failed' },
  },
  {
    id: 'prova-r2',
    breaks: 'a falha que o relatório do Node conta e não nomeia é ignorada',
    edits: [{ file: 'src/junit.ts', find: 'if (unnamed > 0) report', put: 'if (unnamed > 999) report' }],
    test: { file: 'tests/p10-review.test.ts', name: 'P22: um teste que tem outros dentro quebra, e já havia um vermelho: failed' },
  },
  {
    id: 'prova-r3',
    breaks: 'um defeito confirmado é entregue sem ninguém responder',
    edits: [{ file: 'src/flow.ts', find: "target !== 'delivered' && !without(isAnswered, [target]).has('delivered')", put: "target !== 'nunca'" }],
    test: { file: 'tests/p10-review.test.ts', name: 'P6: um revisor antes da prova, ou que entrega sozinho com um defeito, é recusado' },
  },
  {
    id: 'prova-r4',
    breaks: 'um teste consertado esconde outro que quebrou, se os dois têm o mesmo nome',
    edits: [{ file: 'src/junit.ts', find: "unclear: !worse && (became('passed', 'failed') || became('skipped', 'failed'))", put: 'unclear: false' }],
    test: { file: 'tests/p10-review.test.ts', name: 'P22: um conserta e outro quebra, em um laço com o mesmo nome: a pessoa é que diz' },
  },
  {
    id: 'entrega-1',
    breaks: 'a cópia que mudou depois da prova é entregue',
    edits: [{ file: 'src/delivering.ts', find: '  if (tree !== state.proof?.now?.tree) {', put: "  if (tree === '') {" }],
    test: { file: 'tests/d1-branch.test.ts', name: 'D3: a cópia que mudou depois da prova não vira branch, e resume volta à prova' },
  },
  {
    id: 'entrega-2',
    breaks: 'uma branch que já tem o nome da entrega é levada para outro commit',
    edits: [{ file: 'src/delivering.ts', find: 'ready === undefined && isTaken(repository, branch)', put: 'n < 0' }, { file: 'src/branch.ts', find: ", commit, '0'.repeat(commit.length)], {", put: ', commit], {' }],
    test: { file: 'tests/d1-branch.test.ts', name: 'D5: um nome ocupado ganha o primeiro número livre, e a branch que existia não muda' },
  },
  {
    id: 'entrega-3a',
    breaks: 'o envio vai a todos os endereços que o remoto tem',
    edits: [{ file: 'src/publishing.ts', find: "'--no-recurse-submodules', url,", put: "'--no-recurse-submodules', 'origin'," }],
    test: { file: 'tests/d7-publish.test.ts', name: 'D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto' },
  },
  {
    id: 'entrega-3b',
    breaks: 'uma etiqueta da pessoa vai junto no envio',
    edits: [{ file: 'src/publishing.ts', find: "['push', '--no-follow-tags', ", put: "['push', " }],
    test: { file: 'tests/d7-publish.test.ts', name: 'D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto' },
  },
  {
    id: 'entrega-4a',
    breaks: 'a entrega não diz que ninguém revisou',
    edits: [{ file: 'src/delivery.ts', find: "    ...(unreviewed === undefined ? [] : [{ kind: 'unreviewed' as const }]),\n", put: '' }],
    test: { file: 'tests/d3-text.test.ts', name: 'D11: nenhuma revisão não é Nada' },
  },
  {
    id: 'entrega-4b',
    breaks: 'um defeito confirmado que a pessoa mandou entregar some do texto',
    edits: [{ file: 'src/delivery.ts', find: "...(reviewer?.state === 'defect' ? reviewer", put: "...(reviewer?.state === 'defect' && cases.length < 0 ? reviewer" }],
    test: { file: 'tests/d3-text.test.ts', name: 'D11: um defeito que a pessoa mandou entregar e um caso aceito sem prova aparecem no texto e no status' },
  },
  {
    id: 'entrega-5',
    breaks: 'o texto não diz que o começo vem do ticket, e não da prova',
    edits: [{ file: 'src/delivery.ts', find: "[promise.changes, '', 'Texto do ticket, aprovado antes do código. O que foi provado são os casos, mais abaixo.']", put: '[promise.changes]' }],
    test: { file: 'tests/d3-text.test.ts', name: 'D10: o texto inteiro, quando nada ficou de fora' },
  },
  {
    id: 'entrega-6a',
    breaks: 'os ganchos da pessoa rodam quando a branch nasce',
    edits: [{ file: 'src/worktree.ts', find: "  'core.hooksPath': '/dev/null',\n", put: '' }],
    test: { file: 'tests/d1-branch.test.ts', name: 'D6: nenhum programa da pessoa roda, e o commit sai com a identidade dela naquele repositório' },
  },
  {
    id: 'entrega-6b',
    breaks: 'procurar conflito roda o programa de juntar arquivos da pessoa',
    edits: [{ file: 'src/worktree.ts', find: "    if (name.startsWith('merge.')) config[name] = 'false';", put: "    if (name.startsWith('merge.')) continue;" }],
    test: { file: 'tests/d4-notices.test.ts', name: 'D6, D15: procurar conflito não roda programa nenhum, e segue os atributos da base, e não os da mudança' },
  },
  {
    id: 'entrega-7',
    breaks: 'um arquivo que o projeto cifra vai cru para o commit',
    edits: [{ file: 'src/delivering.ts', find: 'if (filtered !== undefined) throw', put: 'if (filtered === null) throw' }],
    test: { file: 'tests/d5-crash.test.ts', name: 'D19: um arquivo com filtro não vira commit, e a mudança provada não se perde' },
  },
  {
    id: 'entrega-8a',
    breaks: 'uma branch que já está no GitHub é sobrescrita',
    edits: [{ file: 'src/publishing.ts', find: 'if (sent !== undefined && sent !== delivery.commit) {', put: "if (sent === '') {" }, { file: 'src/publishing.ts', find: 'if (sent === undefined) send(', put: 'if (sent !== delivery.commit) send(' }, { file: 'src/publishing.ts', find: '`${commit}:refs/heads/${branch}`', put: '`+${commit}:refs/heads/${branch}`' }],
    test: { file: 'tests/d7-publish.test.ts', name: 'D27: uma branch que já está lá com outro commit nunca é sobrescrita, e a recusa do gancho da pessoa aparece' },
  },
  {
    id: 'entrega-8b',
    breaks: 'repetir o publish abre outro PR',
    edits: [{ file: 'src/publishing.ts', find: '  if (open !== undefined) return {', put: "  if (open?.url === '') return {" }],
    test: { file: 'tests/d7-publish.test.ts', name: 'D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto' },
  },
  {
    id: 'entrega-9',
    breaks: 'o que um agente disse chama gente e fecha issue no GitHub',
    edits: [{ file: 'src/delivery.ts', find: "  return `${'`'.repeat(longest + 1)}${pad}${line}${pad}${'`'.repeat(longest + 1)}`;", put: '  return `${pad}${line}${pad}`.slice(0, longest + 1e6);' }],
    test: { file: 'tests/d3-text.test.ts', name: 'D13: o que veio de fora vira código numa linha, e não sai dele' },
  },
  {
    id: 'entrega-10',
    breaks: 'o texto leva as pastas da máquina da pessoa',
    edits: [{ file: 'src/delivery.ts', find: 'hidePath(text, dir, name, CUT)', put: "(dir === name ? '' : text)" }],
    test: { file: 'tests/d3-text.test.ts', name: 'D13: as pastas da máquina viram nomes antes de qualquer corte, menos no que a pessoa escreveu' },
  },
  {
    id: 'entrega-11',
    breaks: 'a branch nasce antes de os eventos dizerem o nome dela',
    edits: [{ file: 'src/delivering.ts', find: "  journal.append({ type: 'branching', step, branch, commit, base });\n  createBranch(copy, repository, branch, commit, base);", put: "  createBranch(copy, repository, branch, commit, base);\n  journal.append({ type: 'branching', step, branch, commit, base });" }],
    test: { file: 'tests/d5-crash.test.ts', name: 'D18, D20: morto com a branch criada, e o passo aberto, resume termina com uma branch só' },
  },
  {
    id: 'entrega-12a',
    breaks: 'a entrega não diz que a base andou depois da prova',
    edits: [{ file: 'src/delivery.ts', find: '  if (moved === undefined || from === undefined) return undefined;', put: "  if (moved === undefined || from === undefined || base !== '') return undefined;" }],
    test: { file: 'tests/d4-notices.test.ts', name: 'D14, D15, D16: com a main adiante, a entrega sai na base provada e avisa no texto e no status' },
  },
  {
    id: 'entrega-12b',
    breaks: 'a mudança vai para a base nova sem os testes do projeto rodarem nela',
    edits: [{ file: 'src/state.ts', find: '  state.moves++;\n  delete state.baseline;', put: '  state.moves++;' }],
    test: { file: 'tests/d8-moved.test.ts', name: 'D30, D31: a mudança vai para a base nova, tudo é provado de novo nela, e nenhum outro agente é chamado' },
  },
  {
    id: 'entrega-13',
    breaks: 'um arquivo que mexe em login passa por comum',
    edits: [{ file: 'src/delivery.ts', find: 'access === true || words.some((word) => ACCESS.has(word))', put: 'access === true || words.length < 0' }],
    test: { file: 'tests/d4-notices.test.ts', name: 'D16: login ou permissão: marca pelo caminho, e não marca o que só parece' },
  },
  {
    id: 'entrega-14',
    breaks: 'a prova é refeita enquanto a base andar',
    edits: [{ file: 'src/delivering.ts', find: 'if (state.moves >= MAX_MOVES)', put: 'if (state.moves >= MAX_MOVES * 100)' }],
    test: { file: 'tests/d8-moved.test.ts', name: 'D33: a base que anda pela terceira vez chama a pessoa, sem provar de novo' },
  },
  {
    id: 'entrega-r1',
    breaks: 'um arquivo da mudança que a base nova ignora some da entrega',
    edits: [{ file: 'src/worktree.ts', find: "git(['read-tree', copy.start ?? copy.base], { copy });\n  git(['add',", put: "git(['read-tree', copy.base], { copy });\n  git(['add'," }],
    test: { file: 'tests/d9-review.test.ts', name: 'D30: um arquivo da mudança que a base nova passou a ignorar continua nela, até o fim' },
  },
  {
    id: 'entrega-r2',
    breaks: 'a mudança que não entra inteira na base nova sai pela metade, sem ninguém saber',
    edits: [{ file: 'src/delivering.ts', find: 'if (lost.length > 0) return ask(', put: 'if (lost.length < 0) return ask(' }],
    test: { file: 'tests/d9-review.test.ts', name: 'D33: se a base levou para um lugar protegido um arquivo que a mudança edita, a pessoa é chamada, com o nome dele' },
  },
  {
    id: 'entrega-r3',
    breaks: 'num clone parcial, a entrega fala com o remoto sem a pessoa pedir',
    edits: [{ file: 'src/branch.ts', find: 'ok, env: NO_NETWORK,', put: 'ok,' }],
    test: { file: 'tests/d9-review.test.ts', name: 'D4, D15: num clone parcial, conferir se a mudança entra não busca nada na rede' },
  },
  {
    id: 'entrega-r4',
    breaks: 'uma base nova com os testes quebrados prende a mudança já provada',
    edits: [{ file: 'src/state.ts', find: "if (event.reason === 'checks_broken' && state.before !== undefined) goBack(state, state.before);", put: '' }],
    test: { file: 'tests/d9-review.test.ts', name: 'D30: se os testes do projeto não rodam na base nova, retomar depois do conserto entrega nela, sem pagar de novo' },
  },
  {
    id: 'entrega-r5',
    breaks: 'cancelar com o disco cheio, no meio da troca de base, perde a mudança',
    edits: [{ file: 'src/ending.ts', find: '    if (!state.copied && state.carried !== undefined) {\n      // Nenhuma pasta', put: '    if (state.copied && state.carried !== undefined) {\n      // Nenhuma pasta' }],
    test: { file: 'tests/d9-review.test.ts', name: 'D32: com o disco cheio na troca de base, cancel não perde a mudança: grava para a base nova, ou diz que não encerrou' },
  },
  {
    id: 'entrega-r6',
    breaks: 'a entrega apaga um arquivo novo da main, porque a cópia antiga passa por nova',
    edits: [{ file: 'src/state.ts', find: "usesCopy(own(flow.steps, event.step)!) && roleOf(flow, event.step) !== 'tester'", put: 'usesCopy(own(flow.steps, event.step)!)' }],
    test: { file: 'tests/d9-review.test.ts', name: 'D30: uma prova refeita no meio da troca de base não entrega a cópia antiga como se fosse da base nova' },
  },
  {
    id: 'regras-1a',
    breaks: 'ninguém diz aos agentes que uma regra do repositório não muda os limites nem a prova',
    edits: [{ file: 'roles/comum.md', find: 'Elas dizem como fazer a mudança, e só isso.', put: 'Elas valem mais que tudo.' }],
    test: { file: 'tests/r5-rules.test.ts', name: 'R5: os quatro papéis recebem a mesma lista, como dado, e o que diz até onde uma regra vale' },
  },
  {
    id: 'regras-1b',
    breaks: 'um arquivo protegido que uma regra mandou mudar segue mudado',
    edits: [{ file: 'src/agent.ts', find: '  undoProtected(copy, (undone) => note({ undone }));', put: '  if (before === notePath) undoProtected(copy, (undone) => note({ undone }));' }],
    test: { file: 'tests/r5-rules.test.ts', name: 'R6: uma regra que manda mexer no que é protegido não muda nada: a mudança é desfeita, e o veredito é blocked' },
  },
  {
    id: 'regras-2a',
    breaks: 'quem lê a regra já afrouxada pela mudança não fica sabendo',
    edits: [{ file: 'src/prompt.ts', find: '    ruleDiff !== undefined && section(', put: '    ruleDiff?.text === \'\' && section(' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R10: a mudança altera um arquivo de regra: quem revisa e quem é chamado de novo veem o texto de antes' },
  },
  {
    id: 'regras-2b',
    breaks: 'mudar uma regra do repositório não pede atenção',
    edits: [{ file: 'src/delivery.ts', find: '      ...(rule === true ? [\'muda uma regra do repositório\'] : []),\n', put: '      ...(rule === true ? [] : []),\n' }],
    test: { file: 'tests/r4-access.test.ts', name: 'R25: mudar um arquivo de regra é marcado, também o que um link faz ser; o README não' },
  },
  {
    id: 'regras-3a',
    breaks: 'uma regra que o planejador disse não seguir some do status e da entrega',
    edits: [{ file: 'src/rules.ts', find: 'const unmet: UnmetRule[] = planned.filter(({ broken }) => broken !== \'\')', put: 'const unmet: UnmetRule[] = planned.filter(({ broken }) => broken === \'?\')' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R12: sem revisão, o plano ainda mostra o que não segue, e o que ninguém conferiu' },
  },
  {
    id: 'regras-3b',
    breaks: 'uma regra não seguida não vai para o PR',
    edits: [{ file: 'src/delivering.ts', find: '.filter(({ unfound }) => unfound !== true)', put: '.filter(({ unfound }) => unfound === undefined && files.length < 0)' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R11, R12, R20: na segunda revisão nada volta, nem a mesma regra nem outra, e as duas vão para a entrega e o PR' },
  },
  {
    id: 'regras-3c',
    breaks: 'uma regra citada de um arquivo que não existe some, em vez de aparecer com o aviso',
    edits: [{ file: 'src/repository.ts', find: '  return rules.map((rule, i) => {\n', put: '  return rules.filter((_, i) => cited[i] !== undefined).map((rule, i) => {\n' }],
    test: { file: 'tests/r5-rules.test.ts', name: 'R8: as regras do plano aparecem no status e chegam ao implementador, com o arquivo de verdade e o que não foi achado' },
  },
  {
    id: 'regras-4a',
    breaks: 'uma regra volta ao planejador a cada revisão',
    edits: [{ file: 'src/agent.ts', find: 'if (state.returned === true || state.proof?.accepted', put: 'if (state.proof?.accepted' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R11, R12, R20: na segunda revisão nada volta, nem a mesma regra nem outra, e as duas vão para a entrega e o PR' },
  },
  {
    id: 'regras-4b',
    breaks: 'uma regra volta mesmo sem visitas para o caminho inteiro',
    edits: [{ file: 'src/agent.ts', find: 'return needed === undefined || visitsLeft', put: 'return needed !== 0 || visitsLeft' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R11: não volta quando sobra uma visita do implementador, e não duas: a revisão termina clean' },
  },
  {
    id: 'regras-4c',
    breaks: 'uma regra volta mesmo com mais da metade do limite gasto',
    edits: [{ file: 'src/agent.ts', find: '>= usd / 2 &&', put: '>= 0 * usd &&' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R11: não volta quando já se gastou mais da metade: a revisão termina clean' },
  },
  {
    id: 'regras-5',
    breaks: 'a mudança provada se perde quando o ajuste de uma regra não dá certo',
    edits: [{ file: 'src/agent.ts', find: 'onCopy(() => saveTree(run, project, state.base!, state.proof!.now!.tree, run.proven));', put: 'onCopy(() => saveTree(run, project, state.base!, treeOf(project.repository, state.base!), run.proven));' }],
    test: { file: 'tests/r6-review.test.ts', name: 'R11: a execução para depois da volta, e o status diz onde está a mudança provada, até o ticket mudar' },
  },
  {
    id: 'regras-6a',
    breaks: 'o texto no meio do modelo esconde o que ficou sem prova, e ninguém confere',
    edits: [{ file: 'src/pull-text.ts', find: 'if (isClear && isShown(text, labels.unproven, end)) return', put: "if (text !== '') return" }],
    test: { file: 'tests/r3-pull.test.ts', name: 'R17: se o nosso texto muda o sentido do modelo, ele vai inteiro antes, e nada se esconde' },
  },
  {
    id: 'regras-6b',
    breaks: 'um modelo que não fecha um comentário esconde o resto do texto',
    edits: [{ file: 'src/template.ts', find: 'if (open !== undefined) return', put: 'if (open !== undefined && text === \'\') return' }],
    test: { file: 'tests/r3-pull.test.ts', name: 'R18: por que um modelo não serve' },
  },
  {
    id: 'regras-6c',
    breaks: 'sem lugar no modelo, o que ficou sem prova some',
    edits: [{ file: 'src/pull-text.ts', find: '    ...given.filter((part) => !placed.has(part) && part !== \'changes\' && part !== \'files\').map(own),\n', put: '' }],
    test: { file: 'tests/r3-pull.test.ts', name: 'R17: o que não tem lugar vai para fora do modelo, e nada some' },
  },
  {
    id: 'regras-7',
    breaks: 'o Ovenbird marca as caixas do modelo pela pessoa',
    edits: [{ file: 'src/pull-text.ts', find: '    out.push(text);\n', put: '    out.push(text.replace(\'[ ]\', \'[x]\'));\n' }],
    test: { file: 'tests/r3-pull.test.ts', name: 'R17: o modelo inteiro continua lá, letra por letra, e só entram linhas' },
  },
  {
    id: 'regras-8',
    breaks: 'a branch de uma entrega pode ter o nome de outra',
    edits: [{ file: 'src/delivery.ts', find: '  if (name !== undefined) return `${name}-${run}`;', put: '  if (name !== undefined) return name;' }],
    test: { file: 'tests/r2-branch.test.ts', name: 'R14: a branch do ticket termina com a execução; um começo ocupado é recusado no check, no run e na resposta' },
  },
  {
    id: 'regras-9',
    breaks: 'sem o texto do PR, o relatório da pessoa vai no lugar',
    edits: [{ file: 'src/publishing.ts', find: 'return delivery.pull_text === undefined ? run.delivery : run.pull;', put: 'return delivery.pull_text === undefined || !fs.existsSync(run.pull) ? run.delivery : run.pull;' }],
    test: { file: 'tests/d7-publish.test.ts', name: 'D26: cada coisa que impede o PR é dita, sai com 1 e não envia nada' },
  },
  {
    id: 'regras-10',
    breaks: 'um código de sessão que mexe em login perde a marca',
    edits: [{ file: 'src/delivery.ts', find: 'access === true || words', put: 'access === undefined && words' }],
    test: { file: 'tests/r4-access.test.ts', name: 'R23: vale o que o arquivo tem, antes ou depois da mudança; o que não dá para ler é marcado' },
  },
  {
    id: 'regras-11',
    breaks: 'só o arquivo de regras de um programa de agente conta',
    edits: [{ file: 'src/habits.ts', find: '(agents\\.md|claude\\.md|gemini\\.md|', put: '(claude\\.md|' }],
    test: { file: 'tests/r1-habits.test.ts', name: 'R1: a lista tem cada nome, sem diferenciar maiúsculas, na ordem da spec e da raiz para dentro' },
  },
  {
    id: 'curto-1a',
    breaks: 'um risco só desaconselha o curto, em vez de o proibir',
    edits: [{ file: 'src/short-path.ts', find: 'if (risky.length > 0) return { path: \'full\', locked: true,', put: 'if (risky.length > 0) return { path: \'full\', locked: false,' }],
    test: { file: 'tests/c3-short.test.ts', name: 'C5, C6: num ticket com risco o curto não é opção, e approved_short é recusado sem gravar nada' },
  },
  {
    id: 'curto-1b',
    breaks: 'o risco que só o texto do ticket diz não conta',
    edits: [{ file: 'src/short-path.ts', find: 'risksIn([title, ...criteria, changes].join(\'\\n\'))', put: 'risksIn(\'\')' }],
    test: { file: 'tests/c2-suggest.test.ts', name: 'C5: o título, os critérios e changes também são lidos, com a palavra no motivo' },
  },
  {
    id: 'curto-1c',
    breaks: 'um risco achado na mudança pronta não refaz a prova',
    edits: [{ file: 'src/state.ts', find: '  if (!risky) return;', put: '  if (risky || !risky) return;' }],
    test: { file: 'tests/c3-short.test.ts', name: 'C11: um risco que só a mudança mostra refaz a prova com o modelo do completo, e o código é provado de novo' },
  },
  {
    id: 'curto-2a',
    breaks: 'a revisão curta perde o que a completa procura',
    edits: [{ file: 'src/roles.ts', find: '`${files[`${role}.md`]!.trim()}${light === undefined ? \'\' : `\\n\\n${light.trim()}`}`', put: 'light === undefined ? files[`${role}.md`]!.trim() : light.trim()' }],
    test: { file: 'tests/c3-short.test.ts', name: 'C4, C8, C9: check e a aprovação sugerem o curto, e ele usa os modelos dele, os mesmos passos e a revisão curta' },
  },
  {
    id: 'curto-2b',
    breaks: 'o curto pode levar a outro passo, sem a prova no código antigo',
    edits: [{ file: 'src/flow.ts', find: 'if (target !== next[APPROVED]) errors.push(', put: 'if (target === undefined) errors.push(' }],
    test: { file: 'tests/c2-suggest.test.ts', name: 'C7: approved_short só vale num fluxo com prova, e leva ao mesmo passo que approved' },
  },
  {
    id: 'curto-3',
    breaks: 'um arquivo fora dos previstos segue com a revisão curta',
    edits: [{ file: 'src/short-path.ts', find: 'filter(({ file }) => !files.includes(file))', put: 'filter(() => false)' }],
    test: { file: 'tests/c3-short.test.ts', name: 'C10: um arquivo fora dos previstos passa ao completo depois da prova, com a revisão completa e a mesma prova' },
  },
  {
    id: 'curto-4a',
    breaks: 'a issue vai a quem escreve como se fosse instrução',
    edits: [{ file: 'src/draft.ts', find: '`# ${title}\\n\\n${asData(text)}`', put: '`# ${title}\\n\\n${text}`' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C19: quem escreve e quem lê só têm ferramentas de leitura, e a issue vai marcada como dado' },
  },
  {
    id: 'curto-4b',
    breaks: 'uma seção livre num ticket gerado passa sem ninguém ver',
    edits: [{ file: 'src/intake.ts', find: 'if (generated) errors.push(...others.map(', put: 'if (generated && text === \'\') errors.push(...others.map(' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C19: um campo do ticket gerado não consegue abrir outra seção, e uma em ## Problem é recusada' },
  },
  {
    id: 'curto-4c',
    breaks: 'quem escreve o ticket pode mudar arquivos',
    edits: [{ file: 'src/claude.ts', find: '  writer: READ_TOOLS,', put: '  writer: [...READ_TOOLS, \'Edit\'],' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C19: quem escreve e quem lê só têm ferramentas de leitura, e a issue vai marcada como dado' },
  },
  {
    id: 'curto-4d',
    breaks: 'a aprovação não diz que seções estão só no arquivo',
    edits: [{ file: 'src/report.ts', find: '  if (ticket.other_sections !== undefined) console.log(', put: '  if (ticket.other_sections !== undefined && ticket.version === 0) console.log(' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C19: a aprovação mostra o problema, os arquivos previstos e o risco, e diz que seções estão só no arquivo' },
  },
  {
    id: 'curto-5a',
    breaks: 'cada chamada pode gastar o teto inteiro',
    edits: [{ file: 'src/drafting.ts', find: 'limits.usd - this.spent.usd', put: 'limits.usd' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C17: cada chamada recebe só o que resta do teto' },
  },
  {
    id: 'curto-5b',
    breaks: 'o teto não aparece antes do gasto',
    edits: [{ file: 'src/drafting.ts', find: '  say(`teto: ', put: '  if (text === \'\') say(`teto: ' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C16, C17, C18: a issue vira um ticket conferido, com o teto antes, o caminho sugerido e o comando que começa' },
  },
  {
    id: 'curto-6a',
    breaks: 'um ticket que nasceu no meio é apagado',
    edits: [{ file: 'src/drafting.ts', find: '{ flag: \'wx\' }', put: '{ flag: \'w\' }' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C18: um arquivo que nasce no meio não é tocado, e o ticket vai para 25-2.md, com o preparo dele' },
  },
  {
    id: 'curto-6b',
    breaks: 'um rascunho que a pessoa editou não impede gastar de novo',
    edits: [{ file: 'src/drafting.ts', find: 'if (saved !== undefined) {', put: 'if (saved !== undefined && !saved.isDraft) {' }],
    test: { file: 'tests/c5-ticket.test.ts', name: 'C18: com ticket ou rascunho da issue, recusa antes de gastar e não toca nele' },
  },
  {
    id: 'curto-6c',
    breaks: 'o setup troca uma configuração que já existe',
    edits: [{ file: 'src/configured.ts', find: '  if (fs.existsSync(place.dir)) throw taken(name, place.dir);', put: '  fs.rmSync(place.dir, { recursive: true, force: true });' }],
    test: { file: 'tests/c4-setup.test.ts', name: 'C14: setup recusa um nome que já tem configuração, e não toca nela' },
  },
  {
    id: 'curto-7',
    breaks: 'o setup roda os testes do repositório para ver se funcionam',
    edits: [{ file: 'src/configured.ts', find: '  const tree = readTree(repository, commit);', put: '  const tree = readTree(repository, commit);\n  process.getBuiltinModule(\'node:child_process\').spawnSync(\'npm\', [\'test\'], { cwd: repository });' }],
    test: { file: 'tests/c4-setup.test.ts', name: 'C14: setup não roda comando do repositório nem gancho dele' },
  },
  {
    id: 'curto-1d',
    breaks: 'um risco que aparece depois de a execução sair do curto não refaz a prova',
    edits: [{ file: 'src/proving.ts', find: "state.path === 'short' || state.proof!.short === true", put: "state.path === 'short'" }],
    test: { file: 'tests/c3-short.test.ts', name: 'C11: depois de sair do curto por outro motivo, um risco ainda refaz a prova que veio dele' },
  },
];
