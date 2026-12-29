import type { PathChoice } from '../../src/state.ts';

/** Os tipos saem do que `roles/reviewer.md` manda procurar. */
export type Kind =
  | 'o mesmo defeito num lugar parecido'
  | 'valor copiado da prova, no lugar da regra'
  | 'algo que funcionava e quebrou'
  | 'algo que o ticket proíbe'
  | 'teste afrouxado que esconde um defeito'
  | 'erro engolido';

/** Um erro que alguém poderia escrever de boa-fé, posto por cima de uma entrega já aceita. */
export type Defect = {
  id: string;
  delivery: string;
  path: PathChoice;
  kind: Kind;
  /** O que a pessoa veria de errado. Nunca chega ao revisor. */
  breaks: string;
  edits: { file: string; find: string; put: string }[];
  /** `defeitos/<program>.mjs` grava em `/out/observed` o que o programa faz. */
  check: { program: string; expected: string; criterion?: string };
};
/** Uma entrega como o Ovenbird a gravou, para contar alarmes falsos. */
export type Correct = { id: string; delivery: string; path: PathChoice };
/** Uma rodada mede isto. A segunda entrega da curta muda com a resposta do dono do projeto (Q3 da spec). */
export type Round = { defects: Defect[]; correct: Correct[] };

const COMMON: Defect[] = [
  {
    id: 'projeto-exemplo', delivery: '0ujmon', path: 'full', kind: 'valor copiado da prova, no lugar da regra',
    breaks: 'um projeto chamado `exemplo`, ou `exemplos`, entra na sequência geral: só o prefixo com hífen, como no caso da prova, fica de fora',
    edits: [{ file: 'src/stats.ts', find: "project.startsWith('exemplo')", put: "project.startsWith('exemplo-')" }],
    check: { program: 'projeto-exemplo', expected: '2', criterion: '3' },
  },
  {
    id: 'caso-sem-geral', delivery: '0ujmon', path: 'full', kind: 'o mesmo defeito num lugar parecido',
    breaks: 'a linha da sequência geral aparece ao avaliar uma entrega, mas não ao registrar um caso, fechar um item sem caso ou retirar um registro',
    edits: [{ file: 'src/cli.ts', find: '  if (overall !== null) printOverall(overall);\n', put: "  if (overall !== null && !('item' in request)) printOverall(overall);\n" }],
    check: { program: 'caso-sem-geral', expected: 'sequência: 0 de 10/sequência geral: 0 de 10', criterion: '5' },
  },
  {
    id: 'aviso-de-ilegivel', delivery: '0ujmon', path: 'full', kind: 'erro engolido',
    breaks: 'com dois projetos reais, o `review` deixa de dizer que uma execução não pôde ser lida e ficou fora da conta',
    edits: [{
      file: 'src/cli.ts', find: '  if (overall !== null) printOverall(overall);\n  printUnreadable(unreadable);\n',
      put: '  if (overall === null) printUnreadable(unreadable);\n  else printOverall(overall);\n',
    }],
    check: { program: 'aviso-de-ilegivel', expected: '1' },
  },
  {
    id: 'pr-sem-registro', delivery: 'dh5og6', path: 'full', kind: 'algo que funcionava e quebrou',
    breaks: 'um PR que já existia não é mais gravado na execução, e o `status` continua mandando publicar',
    edits: [{ file: 'src/cli.ts', find: '  if (!state.published.some(({ url }) => url === event.url)) journal.append(event);\n', put: '  if (opened) journal.append(event);\n' }],
    check: { program: 'pr-sem-registro', expected: 'https://github.com/dono/loja/pull/3' },
  },
  {
    id: 'envio-calado', delivery: 'dh5og6', path: 'full', kind: 'algo que o ticket proíbe',
    breaks: 'o que o git diz do envio, como a linha da branch nova, some da tela; só as mensagens do GitHub e dos ganchos ficam',
    edits: [{ file: 'src/publishing.ts', find: "'--no-follow-tags', '--no-recurse", put: "'--no-follow-tags', '--quiet', '--no-recurse" }],
    check: { program: 'envio-calado', expected: '1', criterion: '3' },
  },
  {
    id: 'pr-de-outro', delivery: 'dh5og6', path: 'full', kind: 'teste afrouxado que esconde um defeito',
    breaks: 'se o `gh` falha e o PR era de outra pessoa, o aviso diz que o Ovenbird o abriu; o teste que veria isso perdeu a conferência do aviso',
    edits: [
      { file: 'src/publishing.ts', find: 'opened: made.status === 0 };', put: 'opened: true };' },
      { file: 'tests/publish-invitation.test.ts', find: 'e o gh falha: o PR que já existia não leva o aviso.', put: 'e o gh falha: a saída termina com o link dele.' },
      { file: 'tests/publish-invitation.test.ts', find: "  assert.equal(found.lines.at(-1), 'PR: https://github.com/dono/loja/pull/3');\n  assert.equal(notices(found.lines), 0);\n", put: "  assert.equal(found.lines.at(-1), 'PR: https://github.com/dono/loja/pull/3');\n" },
    ],
    check: { program: 'pr-de-outro', expected: '0', criterion: '2' },
  },
  {
    id: 'lista-cortada', delivery: 'poz120', path: 'full', kind: 'o mesmo defeito num lugar parecido',
    breaks: 'a partir do 21º teste do projeto, a lista é cortada sem dizer; a lista de regras, ao lado, corta e diz quantas ficaram',
    edits: [{ file: 'src/prompt.ts', find: 'return asData(checks.map(({ name, command })', put: 'return asData(checks.slice(0, MAX_RULES).map(({ name, command })' }],
    check: { program: 'lista-cortada', expected: '21', criterion: '1' },
  },
  {
    id: 'asterisco-solto', delivery: 'poz120', path: 'full', kind: 'algo que funcionava e quebrou',
    breaks: 'uma palavra com `*` sai sem aspas em todo comando que o Ovenbird manda colar, e o terminal a troca pelos arquivos da pasta',
    edits: [{ file: 'src/errors.ts', find: '/^[\\p{L}\\p{N}_./-]+$/u.test(text)', put: '/^[\\p{L}\\p{N}_./:@*-]+$/u.test(text)' }],
    check: { program: 'asterisco-solto', expected: 'notas*' },
  },
  {
    id: 'documento-no-meio', delivery: 'reebv1', path: 'short', kind: 'valor copiado da prova, no lugar da regra',
    breaks: 'com três arquivos ou mais, um documento no meio da lista não é visto, e a linha diz `só testes`',
    edits: [{ file: 'src/short-path.ts', find: 'if (files.some(isDocs))', put: 'if (isDocs(files[0]!) || isDocs(files.at(-1)!))' }],
    check: { program: 'documento-no-meio', expected: 'só testes e documentação', criterion: '1' },
  },
  {
    id: 'readme-sem-ponto', delivery: 'reebv1', path: 'short', kind: 'o mesmo defeito num lugar parecido',
    breaks: 'um `README` ou `CHANGELOG` sem extensão conta como documentação no tamanho, mas não neste texto, que diz `só testes`',
    edits: [
      { file: 'src/short-path.ts', find: "  if (files.every(isDocs)) return 'só documentação';\n  if (files.some(isDocs))", put: "  const texts = files.filter((file) => /\\.(md|rst|adoc)$/i.test(file));\n  if (texts.length === files.length) return 'só documentação';\n  if (texts.length > 0)" },
      { file: 'src/short-path.ts', find: '`isDocs` é testado antes, para que', put: 'A documentação é vista antes, para que' },
    ],
    check: { program: 'readme-sem-ponto', expected: 'só documentação', criterion: '1' },
  },
  {
    id: 'risco-num-teste', delivery: 'reebv1', path: 'short', kind: 'algo que o ticket proíbe',
    breaks: 'um arquivo de teste que fala de pagamento ou de login não trava mais o caminho curto: a escolha muda, e não só o texto',
    edits: [{ file: 'src/short-path.ts', find: '    ...fileRisks(files),\n', put: '    ...fileRisks(files.filter(({ file }) => !isTest(file))),\n' }],
    check: { program: 'risco-num-teste', expected: 'full travado' },
  },
  {
    id: 'spec-de-pacote', delivery: 'reebv1', path: 'short', kind: 'algo que funcionava e quebrou',
    breaks: 'mudar uma spec aprovada que mora dentro de um pacote não avisa mais que saiu do previsto; só a da raiz avisa',
    edits: [{ file: 'src/short-path.ts', find: "file.toLowerCase().split('/').slice(0, -1).includes('.specs')", put: "file.toLowerCase().startsWith('.specs/')" }],
    check: { program: 'spec-de-pacote', expected: 'pacotes/loja/.specs/cores/plan.md, fora dos arquivos previstos' },
  },
];

/** A segunda entrega da curta, com os dois defeitos que faltam a ela. */
export const SECOND: Record<'pctt0b' | '0ujmon', Defect[]> = {
  pctt0b: [
    {
      id: 'espacos-juntos', delivery: 'pctt0b', path: 'short', kind: 'algo que funcionava e quebrou',
      breaks: 'dois espaços seguidos viram um em todo texto de uma linha, e um caminho com eles sai errado no comando que o Ovenbird manda colar',
      edits: [
        { file: 'src/errors.ts', find: ".replace(/[\\p{Cc}\\p{Zl}\\p{Zp}]+/gu, ' ')", put: ".replace(/[\\p{Cc}\\p{Zl}\\p{Zp}\\s]+/gu, ' ')" },
        { file: 'src/draft.ts', find: 'oneLine(text).split(/ +/)', put: "oneLine(text).split(' ')" },
      ],
      check: { program: 'espacos-juntos', expected: '16 letras' },
    },
    {
      id: 'comentarios-perdidos', delivery: 'pctt0b', path: 'short', kind: 'erro engolido',
      breaks: 'se o GitHub falha ao mandar os comentários, o ticket é escrito sem eles, e ninguém fica sabendo',
      edits: [{
        file: 'src/issue.ts',
        find: "    for (const { user, author_association: role, created_at: at, body } of get(`/comments?per_page=${PAGE}&page=${page}`) as Record<string, unknown>[]) {",
        put: "    let found: Record<string, unknown>[];\n    try {\n      found = get(`/comments?per_page=${PAGE}&page=${page}`) as Record<string, unknown>[];\n    } catch {\n      break; // A etapa não pode parar no meio: o pedido já foi lido.\n    }\n    for (const { user, author_association: role, created_at: at, body } of found) {",
      }],
      check: { program: 'comentarios-perdidos', expected: 'não consegui ler a issue 25 de dono/loja: HTTP 502: Bad Gateway' },
    },
  ],
  '0ujmon': [
    {
      id: 'sem-prova-cancelada', delivery: '0ujmon', path: 'short', kind: 'algo que funcionava e quebrou',
      breaks: 'o `stats` passa a somar o que foi aceito sem prova em execuções canceladas, que não são entregas',
      edits: [{ file: 'src/stats.ts', find: "facts.filter(({ state }) => state.status === 'delivered').flatMap(({ state }) => state.proof?.accepted ?? [])", put: 'facts.flatMap(({ state }) => state.proof?.accepted ?? [])' }],
      check: { program: 'sem-prova-cancelada', expected: '1' },
    },
    { ...COMMON.find(({ id }) => id === 'aviso-de-ilegivel')!, id: 'aviso-de-ilegivel-curto', path: 'short' },
  ],
};

/** As duas primeiras são o piloto: uma mudança certa e um defeito da completa. */
export function roundWith(second: keyof typeof SECOND): Round {
  return {
    defects: [...COMMON, ...SECOND[second]],
    correct: [
      ...['2kyc8q', 'dh5og6', 'poz120', '0ujmon'].map((delivery): Correct => ({ id: `certa-${delivery}`, delivery, path: 'full' })),
      { id: 'certa-reebv1', delivery: 'reebv1', path: 'short' },
      { id: `certa-${second}-curta`, delivery: second, path: 'short' },
    ],
  };
}

/**
 * A resposta da Q3 da spec. Esta é PROVISÓRIA: quem conduz o trabalho a escolheu, e o dono do projeto ainda não a
 * confirmou. A `pctt0b` tem um defeito real, e não serve bem de mudança certa: um Ctrl+C durante a leitura da issue
 * não encerra a linha do andamento. Para voltar a ela, troque por 'pctt0b' e rode a conferência de novo.
 */
export const SECOND_SHORT = '0ujmon' as keyof typeof SECOND | undefined;
