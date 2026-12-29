// A branch já tinha sido enviada, no commit da entrega, e só o PR faltava: as duas últimas linhas da saída.
import { publish, record } from './publicar.mjs';

const { lines } = await publish({ sent: true });
record(...lines.slice(-2));
