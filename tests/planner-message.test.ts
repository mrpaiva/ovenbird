import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { BOX_LIMITS, type Briefing, writeContinue, writePrompt, writeReturn } from '../src/agent/prompt.ts';
import type { Instructions } from '../src/agent/roles.ts';
import { BrokenCopy, changedAlong, type Store } from '../src/repository/worktree.ts';
import { split } from './agents.ts';
import { ALONE } from './tickets.ts';
import { World } from './world.ts';

/** Uma palavra em cada parte: o teste não depende de `roles/`, que uma edição futura pode mudar. */
const INSTRUCTIONS: Instructions = { role: 'PAPEL', everyone: 'PARA-TODOS', goOn: 'AO-CONTINUAR', refused: 'RECUSADA', lost: 'PERDIDA', revise: 'REVISE', noPlan: 'SEM-PLANO', bigDiff: 'GRANDE' };
const at = '2026-01-01T00:00:00.000Z';

/** Um pedido com todos os campos de `writePrompt`, cada um com uma palavra própria. */
const FULL: Briefing = {
  worker: 'planner', lost: true, rejected: 'RECUSADA-TEXTO', ticket: 'TICKET',
  answers: [{ step: 'ask', verdict: 'continue', text: 'RESPOSTA-1', at }, { step: 'ask', verdict: 'recheck', text: 'RESPOSTA-2', at }],
  found: { nome: 'NOME-ACHADO' }, protects: ['PROTEGIDO'], rules: ['REGRA'], checks: [{ name: 'TESTE', command: ['node', '--test'] }],
  language: 'pt', delivery: 'ENTREGA', planRules: [{ text: 'REGRA-PLANO', at: 'AGENTS.md', broken: '' }],
  ruleDiff: { text: 'REGRA-MUDADA', cut: false }, decisions: [{ step: 'implement', text: 'DECISAO' }], proof: 'PROVA', oldProof: 'PROVA-VELHA',
  results: 'RESULTADO', outputs: 'SAIDA', programs: 'PROGRAMA',
  plan: { revision: 1, reason: '', files: ['src/a.ts'], steps: ['PASSO-VELHO'], avoid: [], reuse: { project: 'nada', platform: 'nada', dependencies: 'nada' } },
  lastWork: { result: { step: 'implement', verdict: 'blocked', summary: 'ULTIMO', data: null }, answers: [] },
  others: [{ run: 'aaaaaa', title: 'OUTRA', state: 'entregue, e ainda não juntada', files: ['o.txt'] }], released: ['bbbbbb'], diff: { text: 'MUDANCA', cut: false },
};
const IMPLEMENTER: Briefing = { worker: 'implementer', lost: false, ticket: 'TICKET', answers: [], rules: [], checks: [], ruleDiff: { text: 'REGRA-MUDADA', cut: true }, diff: { text: 'MUDANCA', cut: true } };
const REVIEWER: Briefing = { worker: 'reviewer', lost: false, ticket: 'TICKET', answers: [], rules: [], checks: [] };

// Gerados com o código de antes da mudança: o texto que `writePrompt` e `writeContinue` devolvem não pode mudar.
const PLANNER_TEXT = [
  'PAPEL',
  '',
  'A caixa dos comandos não tem internet, não deixa abrir outra caixa e não guarda /tmp nem /out de um comando para o outro: o que um comando grava ali só se lê nele mesmo.',
  '',
  'PARA-TODOS',
  '',
  'PERDIDA',
  '',
  'RECUSADA',
  '',
  '```dado',
  'RECUSADA-TEXTO',
  '```',
  '',
  '# Arquivos protegidos',
  '',
  '- `PROTEGIDO`',
  '',
  '# Regras do repositório',
  '',
  '```dado',
  '- REGRA',
  '```',
  '',
  '# Testes do projeto que rodam na caixa',
  '',
  '```dado',
  '- TESTE: node --test',
  '```',
  '',
  '# Regras que a mudança altera',
  '',
  'A mudança altera estas regras. Vale o texto de antes, que está nas linhas com -',
  '',
  '```dado',
  'REGRA-MUDADA',
  '```',
  '',
  '# Regras do plano',
  '',
  '```dado',
  '- REGRA-PLANO (AGENTS.md)',
  '```',
  '',
  '# Ticket aprovado',
  '',
  '```dado',
  'TICKET',
  '```',
  '',
  '# Como a entrega vai sair',
  '',
  '```dado',
  'ENTREGA',
  '```',
  '',
  '# Língua do PR',
  '',
  'Escreva em português o que vai para o PR: o motivo de uma regra não seguida, o texto de um defeito e o porquê de um caso que não pode ser testado. O resto da resposta, como uma pergunta à pessoa, é em português.',
  '',
  '# Onde estão os nomes citados nos casos',
  '',
  '```dado',
  '- `nome`: NOME-ACHADO',
  '```',
  '',
  '# Outras execuções do repositório',
  '',
  'Estas outras execuções deste repositório ainda vão trazer uma mudança. Se falta algo de que o seu trabalho precisa, que não está na sua pasta e que uma delas vai entregar, não escreva isso no lugar dela: pare com a pergunta do seu papel (`product_question` ou, para quem implementa, `contradiction`), com `missing` em `stop.reason`, e aponte a execução em `stop.waits_for`, com o nome dela em `run` e o que falta em `why`. O Ovenbird confere e, se der, espera por ela. Peça só nesse caso: mexer nos mesmos arquivos não é motivo.',
  '',
  '```dado',
  '- aaaaaa: OUTRA; entregue, e ainda não juntada; arquivos: o.txt',
  '```',
  '',
  '# Execuções que a pessoa mandou não esperar',
  '',
  'A pessoa mandou seguir sem esperar por estas. Siga sem elas, com o que está na sua pasta, e não as aponte em `stop.waits_for`.',
  '',
  '```dado',
  '- bbbbbb',
  '```',
  '',
  '# Respostas da pessoa, da mais antiga para a mais nova',
  '',
  '```dado',
  '- em ask: continue, com o texto: RESPOSTA-1',
  '- em ask: recheck, com o texto: RESPOSTA-2',
  '```',
  '',
  '# Decisões que os agentes já tomaram',
  '',
  '```dado',
  '- em implement: DECISAO',
  '```',
  '',
  '# Plano anterior, a revisar',
  '',
  '```dado',
  'Revisão 1',
  '',
  'Arquivos:',
  '- src/a.ts',
  '',
  'Passos:',
  '1. PASSO-VELHO',
  '',
  'Já existe pronto:',
  '- no projeto: nada',
  '- na linguagem: nada',
  '- nas dependências: nada',
  '```',
  '',
  'REVISE',
  '',
  '# O que aconteceu por último',
  '',
  '```dado',
  'O passo implement respondeu blocked.',
  '',
  'ULTIMO',
  '```',
  '',
  '# Prova anterior, e o que ela mostrou no código de partida',
  '',
  '```dado',
  'PROVA-VELHA',
  '```',
  '',
  '# O fim do que cada item que falhou imprimiu',
  '',
  '```dado',
  'SAIDA',
  '```',
  '',
  '# Os programas que mostram os defeitos da revisão, que não estão na sua pasta',
  '',
  '```dado',
  'PROGRAMA',
  '```',
  '',
  '# A prova, em `.ovenbird/`: o comando de cada caso e o que ele precisa mostrar',
  '',
  '```dado',
  'PROVA',
  '```',
  '',
  '# O que a prova mostrou no código de partida e no novo',
  '',
  '```dado',
  'RESULTADO',
  '```',
  '',
  '# O que já mudou na pasta de trabalho',
  '',
  '```dado',
  'MUDANCA',
  '```',
  '',
].join('\n');
const IMPLEMENTER_TEXT = [
  'PAPEL',
  '',
  'A caixa dos comandos não tem internet, não deixa abrir outra caixa e não guarda /tmp nem /out de um comando para o outro: o que um comando grava ali só se lê nele mesmo.',
  '',
  'PARA-TODOS',
  '',
  '# Regras do repositório',
  '',
  'nenhum arquivo de regras; siga o costume do código em volta',
  '',
  '# Testes do projeto que rodam na caixa',
  '',
  'nenhum configurado',
  '',
  '# Regras que a mudança altera',
  '',
  'A mudança altera estas regras. Vale o texto de antes, que está nas linhas com -. A diferença é grande demais, e aqui vão só os nomes',
  '',
  '```dado',
  'REGRA-MUDADA',
  '```',
  '',
  '# Ticket aprovado',
  '',
  '```dado',
  'TICKET',
  '```',
  '',
  '# Plano',
  '',
  'SEM-PLANO',
  '',
  '# O que já mudou na pasta de trabalho',
  '',
  'GRANDE',
  '',
  '```dado',
  'MUDANCA',
  '```',
  '',
].join('\n');
const REVIEWER_TEXT = [
  'PAPEL',
  '',
  'A caixa dos comandos não tem internet, não deixa abrir outra caixa e não guarda /tmp nem /out de um comando para o outro: o que um comando grava ali só se lê nele mesmo.',
  '',
  'PARA-TODOS',
  '',
  '# Regras do repositório',
  '',
  'nenhum arquivo de regras; siga o costume do código em volta',
  '',
  '# Testes do projeto que rodam na caixa',
  '',
  'nenhum configurado',
  '',
  '# Ticket aprovado',
  '',
  '```dado',
  'TICKET',
  '```',
  '',
].join('\n');
const CONTINUE_TEXT = [
  'AO-CONTINUAR',
  '',
].join('\n');
const REFUSED_TEXT = [
  'RECUSADA',
  '',
  '```dado',
  'RECUSADA-TEXTO',
  '```',
  '',
].join('\n');

test('issue 30, critério 3: writePrompt e writeContinue devolvem o mesmo texto de antes', () => {
  assert.equal(writePrompt(INSTRUCTIONS, FULL), PLANNER_TEXT);
  assert.equal(writePrompt(INSTRUCTIONS, IMPLEMENTER), IMPLEMENTER_TEXT);
  assert.equal(writePrompt(INSTRUCTIONS, REVIEWER), REVIEWER_TEXT);
  assert.equal(writeContinue(INSTRUCTIONS, undefined), CONTINUE_TEXT);
  assert.equal(writeContinue(INSTRUCTIONS, 'RECUSADA-TEXTO'), REFUSED_TEXT);
});

const FENCE = '```';
const MISSING = 'd'.repeat(40);
/** O começo da mensagem de quem volta a planejar, por extenso. */
const RETURNING_TEXT = 'Você volta a planejar, na mesma conversa. O ticket, os limites e as regras que recebeu continuam valendo.\n\nOs arquivos abaixo mudaram desde que esta conversa começou. O que você leu deles pode estar velho: leia de novo o que for usar, e não planeje de memória. Arquivos que o git ignora não aparecem na lista: leia de novo também esses.';
const LIST_TITLE = '# Arquivos que mudaram desde o começo desta conversa';
const MINIMAL: Briefing = { worker: 'planner', lost: false, ticket: 'TICKET', answers: [], rules: [], checks: [] };

/** Um repositório de verdade no `World`: cada árvore é o que está na pasta quando `tree` a grava. */
function repository(t: TestContext) {
  const world = new World(t);
  const dir = world.path('repo');
  const git = (...args: string[]): string => {
    const result = spawnSync('git', [...ALONE, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, env: world.env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q');
  const objects = world.path('objects');
  fs.mkdirSync(objects);
  const copy: Store & { dir: string } = { dir, gitDir: path.join(dir, '.git'), commonDir: path.join(dir, '.git'), objects };
  const tree = (files: Record<string, string>): string => {
    for (const entry of fs.readdirSync(dir)) if (entry !== '.git') fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    git('add', '--all');
    return git('write-tree');
  };
  return { copy, tree };
}

/** Uma seção inteira, do título até a próxima: um título, ou o texto de revisar, que não tem título. */
function sectionOf(text: string, title: string): string {
  const start = text.indexOf(`# ${title}\n\n`);
  assert.notEqual(start, -1, `falta a seção ${title}`);
  const ends = [text.indexOf('\n\n# ', start), text.indexOf(`\n\n${INSTRUCTIONS.revise}\n\n`, start)].filter((at) => at !== -1);
  return text.slice(start, ends.length === 0 ? undefined : Math.min(...ends));
}

test('issue 30, critério 2: changedAlong junta o que muda entre cada árvore e a seguinte, sem repetir e em ordem', (t) => {
  const { copy, tree } = repository(t);
  const first = tree({ 'src/a.ts': '1', 'src/b.ts': '1', 'src/c.ts': '1', 'src/e.ts': '1' });
  const second = tree({ 'src/a.ts': '2', 'src/b.ts': '1', 'src/c.ts': '1', 'src/e.ts': '1' });
  const third = tree({ 'src/a.ts': '1', 'src/b.ts': '2', 'src/d.ts': '1', 'src/e.ts': '1' });
  assert.deepEqual(changedAlong(copy, [first, second, third]), ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']);
  assert.deepEqual(changedAlong(copy, [first, first]), []);
});

test('issue 30, critério 2: um arquivo que mudou e voltou ao que era continua na lista', (t) => {
  const { copy, tree } = repository(t);
  const one = tree({ 'a.ts': '1' });
  const two = tree({ 'a.ts': '2' });
  assert.deepEqual(changedAlong(copy, [one, two, one]), ['a.ts']);
});

test('issue 30, critério 2: o que mudou só entre as duas primeiras aparece junto com o que mudou só entre as duas últimas', (t) => {
  const { copy, tree } = repository(t);
  const a = tree({ 'x.ts': '1', 'y.ts': '1' });
  const b = tree({ 'x.ts': '2', 'y.ts': '1' });
  const c = tree({ 'x.ts': '2', 'y.ts': '2' });
  assert.deepEqual(changedAlong(copy, [a, b, c]), ['x.ts', 'y.ts']);
  assert.deepEqual(changedAlong(copy, [a, b]), ['x.ts']);
});

test('issue 30, critério 2: um arquivo renomeado sem mudar o conteúdo aparece com os dois nomes', (t) => {
  const { copy, tree } = repository(t);
  const before = tree({ 'old.txt': 'x', 'same.txt': 'y' });
  const after = tree({ 'new.txt': 'x', 'same.txt': 'y' });
  assert.deepEqual(changedAlong(copy, [before, after]), ['new.txt', 'old.txt']);
});

test('issue 30, critério 2: um nome com acento sai legível', (t) => {
  const { copy, tree } = repository(t);
  assert.deepEqual(changedAlong(copy, [tree({}), tree({ 'café.txt': '1' })]), ['café.txt']);
});

test('issue 30, critério 2: árvores iguais e lista vazia dão []', (t) => {
  const { copy, tree } = repository(t);
  const one = tree({ 'a.ts': '1' });
  assert.deepEqual(changedAlong(copy, [one, one]), []);
  assert.deepEqual(changedAlong(copy, []), []);
});

test('issue 30, critério 2: uma árvore que não pode ser lida dá BrokenCopy no começo, no meio, no fim e sozinha', (t) => {
  const { copy, tree } = repository(t);
  const good = tree({ 'a.ts': '1' });
  const other = tree({ 'a.ts': '2' });
  assert.throws(() => changedAlong(copy, [MISSING, good]), BrokenCopy);
  assert.throws(() => changedAlong(copy, [good, MISSING, other]), BrokenCopy);
  assert.throws(() => changedAlong(copy, [good, other, MISSING]), BrokenCopy);
  assert.throws(() => changedAlong(copy, [MISSING]), BrokenCopy);
});

test('issue 30, critério 2: a mensagem começa com o texto, o título e a lista dentro da cerca', () => {
  assert.equal(writeReturn(INSTRUCTIONS, MINIMAL, ['src/a.ts', 'src/b.ts']), `${RETURNING_TEXT}\n\n${LIST_TITLE}\n\n${FENCE}dado\n- src/a.ts\n- src/b.ts\n${FENCE}\n`);
});

test('issue 30, critério 2: sem arquivo que mudou, a lista diz nenhum', () => {
  assert.equal(writeReturn(INSTRUCTIONS, MINIMAL, []), `${RETURNING_TEXT}\n\n${LIST_TITLE}\n\nnenhum\n`);
});

test('issue 30, critério 2: um nome com quebra de linha e com crases fica numa linha só, dentro da cerca', () => {
  const { inside } = split(writeReturn(INSTRUCTIONS, MINIMAL, ['src/a\nb```c.ts']));
  assert.equal(inside, '- src/a b```c.ts\n');
});

// Gerado com o código de depois da mudança, e conferido à mão: ordem, títulos e cercas.
const RETURN_FULL_TEXT = [
  'Você volta a planejar, na mesma conversa. O ticket, os limites e as regras que recebeu continuam valendo.',
  '',
  'Os arquivos abaixo mudaram desde que esta conversa começou. O que você leu deles pode estar velho: leia de novo o que for usar, e não planeje de memória. Arquivos que o git ignora não aparecem na lista: leia de novo também esses.',
  '',
  '# Arquivos que mudaram desde o começo desta conversa',
  '',
  '```dado',
  '- src/a.ts',
  '```',
  '',
  '# Regras que a mudança altera',
  '',
  'A mudança altera estas regras. Vale o texto de antes, que está nas linhas com -',
  '',
  '```dado',
  'REGRA-MUDADA',
  '```',
  '',
  '# Outras execuções do repositório',
  '',
  'Estas outras execuções deste repositório ainda vão trazer uma mudança. Se falta algo de que o seu trabalho precisa, que não está na sua pasta e que uma delas vai entregar, não escreva isso no lugar dela: pare com a pergunta do seu papel (`product_question` ou, para quem implementa, `contradiction`), com `missing` em `stop.reason`, e aponte a execução em `stop.waits_for`, com o nome dela em `run` e o que falta em `why`. O Ovenbird confere e, se der, espera por ela. Peça só nesse caso: mexer nos mesmos arquivos não é motivo.',
  '',
  '```dado',
  '- aaaaaa: OUTRA; entregue, e ainda não juntada; arquivos: o.txt',
  '```',
  '',
  '# Execuções que a pessoa mandou não esperar',
  '',
  'A pessoa mandou seguir sem esperar por estas. Siga sem elas, com o que está na sua pasta, e não as aponte em `stop.waits_for`.',
  '',
  '```dado',
  '- bbbbbb',
  '```',
  '',
  '# Respostas da pessoa, da mais antiga para a mais nova',
  '',
  '```dado',
  '- em ask: continue, com o texto: RESPOSTA-1',
  '- em ask: recheck, com o texto: RESPOSTA-2',
  '```',
  '',
  '# Decisões que os agentes já tomaram',
  '',
  '```dado',
  '- em implement: DECISAO',
  '```',
  '',
  'REVISE',
  '',
  '# O que aconteceu por último',
  '',
  '```dado',
  'O passo implement respondeu blocked.',
  '',
  'ULTIMO',
  '```',
  '',
  '# O fim do que cada item que falhou imprimiu',
  '',
  '```dado',
  'SAIDA',
  '```',
  '',
  '# Os programas que mostram os defeitos da revisão, que não estão na sua pasta',
  '',
  '```dado',
  'PROGRAMA',
  '```',
  '',
  '# A prova, em `.ovenbird/`: o comando de cada caso e o que ele precisa mostrar',
  '',
  '```dado',
  'PROVA',
  '```',
  '',
  '# O que já mudou na pasta de trabalho',
  '',
  '```dado',
  'MUDANCA',
  '```',
  '',
].join('\n');

test('issue 30, critério 3: com o pedido completo, a mensagem inteira é a que está guardada', () => {
  assert.equal(writeReturn(INSTRUCTIONS, FULL, ['src/a.ts']), RETURN_FULL_TEXT);
});

test('issue 30, critério 3: cada seção que vai tem o mesmo título, a mesma cerca e o mesmo texto que em writePrompt', () => {
  const prompt = writePrompt(INSTRUCTIONS, FULL);
  const text = writeReturn(INSTRUCTIONS, FULL, ['src/a.ts']);
  for (const title of ['Regras que a mudança altera', 'Outras execuções do repositório', 'Execuções que a pessoa mandou não esperar', 'Respostas da pessoa, da mais antiga para a mais nova', 'Decisões que os agentes já tomaram', 'O que aconteceu por último', 'O fim do que cada item que falhou imprimiu', 'Os programas que mostram os defeitos da revisão, que não estão na sua pasta', 'A prova, em `.ovenbird/`: o comando de cada caso e o que ele precisa mostrar', 'O que já mudou na pasta de trabalho']) {
    assert.equal(sectionOf(text, title), sectionOf(prompt, title), title);
  }
});

test('issue 30, critério 3: o que já está com o planejador não aparece na mensagem', () => {
  const text = writeReturn(INSTRUCTIONS, FULL, ['src/a.ts']);
  for (const gone of [INSTRUCTIONS.role, BOX_LIMITS, INSTRUCTIONS.everyone, INSTRUCTIONS.lost, 'RECUSADA', 'PROTEGIDO', 'REGRA\n', 'TESTE', 'TICKET', 'NOME-ACHADO', 'ENTREGA', '# Língua do PR', 'REGRA-PLANO', 'PROVA-VELHA', 'RESULTADO', 'Plano anterior', 'PASSO-VELHO']) {
    assert.equal(text.includes(gone), false, gone);
  }
});

test('issue 30, critério 3: sem plano, o texto de revisar não aparece; com plano, aparece sem o plano', () => {
  const text = writeReturn(INSTRUCTIONS, FULL, ['src/a.ts']);
  assert.equal(text.includes('\n\nREVISE\n\n'), true);
  assert.equal(writeReturn(INSTRUCTIONS, { ...FULL, plan: undefined }, ['src/a.ts']).includes('REVISE'), false);
  assert.equal(text.includes('PASSO-VELHO'), false);
});

test('issue 30, critério 3: uma resposta antiga de instrução vai mesmo fora de lastWork, e as respostas saem da mais antiga para a mais nova', () => {
  const text = writeReturn(INSTRUCTIONS, { ...MINIMAL, answers: [{ step: 'ask', verdict: 'recheck', text: 'RESPOSTA-ANTIGA', at }, { step: 'ask', verdict: 'continue', text: 'RESPOSTA-NOVA', at }] }, ['src/a.ts']);
  assert.notEqual(text.indexOf('RESPOSTA-ANTIGA'), -1);
  assert.ok(text.indexOf('RESPOSTA-ANTIGA') < text.indexOf('RESPOSTA-NOVA'));
});

test('issue 30, critério 3: a regra apontada pelo revisor, no resumo do último passo, sai em O que aconteceu por último', () => {
  const text = writeReturn(INSTRUCTIONS, { ...MINIMAL, lastWork: { result: { step: 'review', verdict: 'blocked', summary: 'REGRA-APONTADA: não seguida em src/x.ts', data: null }, answers: [] } }, ['src/a.ts']);
  assert.equal(sectionOf(text, 'O que aconteceu por último').includes('REGRA-APONTADA'), true);
});

test('issue 30, critério 3: com a mudança grande demais, vai o texto que diz isso e só a lista', () => {
  const text = writeReturn(INSTRUCTIONS, { ...MINIMAL, diff: { text: 'MUDANCA', cut: true } }, ['src/a.ts']);
  assert.equal(sectionOf(text, 'O que já mudou na pasta de trabalho'), `# O que já mudou na pasta de trabalho\n\nGRANDE\n\n${FENCE}dado\nMUDANCA\n${FENCE}\n`);
});

test('issue 30, critério 2: a lista sai em ordem alfabética mesmo quando o primeiro par muda o último nome', (t) => {
  const { copy, tree } = repository(t);
  const one = tree({ 'a.ts': '1', 'z.ts': '1' });
  const two = tree({ 'a.ts': '1', 'z.ts': '2' });
  const three = tree({ 'a.ts': '2', 'z.ts': '2' });
  assert.deepEqual(changedAlong(copy, [one, two, three]), ['a.ts', 'z.ts']);
});

test('issue 30, critério 3: com regras mudadas demais para caber, a mensagem diz que vão só os nomes', () => {
  const text = writeReturn(INSTRUCTIONS, { ...MINIMAL, ruleDiff: { text: '- AGENTS.md', cut: true } }, []);
  assert.match(sectionOf(text, 'Regras que a mudança altera'), /A diferença é grande demais, e aqui vão só os nomes\n\n```dado\n- AGENTS\.md\n```/);
});

test('issue 30, critério 3: o que já foi tentado e o que a pessoa respondeu depois do último passo saem em O que aconteceu por último', () => {
  const lastWork: Briefing['lastWork'] = { ...FULL.lastWork!, answers: [{ step: 'ask', verdict: 'continue', text: 'RESPOSTA-DEPOIS', at }], halt: { tried: ['JA-TENTADO'] } };
  const part = sectionOf(writeReturn(INSTRUCTIONS, { ...FULL, lastWork }, []), 'O que aconteceu por último');
  assert.match(part, /O que já foi tentado:\n- JA-TENTADO/);
  assert.match(part, /RESPOSTA-DEPOIS/);
});

test('issue 30, critério 3: um plano pronto não é o que aconteceu por último, e aprovar sem texto não é resposta', () => {
  const quiet: Briefing = { ...MINIMAL, answers: [{ step: 'approve', verdict: 'approved', text: '', at }], lastWork: { result: { step: 'plan', verdict: 'planned', summary: 'PLANEJOU', data: null }, answers: [] } };
  for (const text of [writePrompt(INSTRUCTIONS, quiet), writeReturn(INSTRUCTIONS, quiet, [])]) assert.doesNotMatch(text, /PLANEJOU|Respostas da pessoa/);
});
