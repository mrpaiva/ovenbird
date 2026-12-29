// Tudo o que o gancho da pessoa e o GitHub dizem no envio, na ordem em que aparece.
import { publish, record } from './publicar.mjs';

const { lines } = await publish({ prePush: 'gancho: testes passaram', invited: 'Dono/Loja', more: ['GitHub found 2 vulnerabilities'] });
// As linhas `remote:` sem nada são os espaços em volta do convite.
record(...lines.filter((line) => /^(gancho:|remote:) ?\S/.test(line)));
