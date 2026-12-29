// O publish abre o PR: as duas últimas linhas da saída.
import { publish, record } from './publicar.mjs';

const { lines } = await publish();
record(...lines.slice(-2));
