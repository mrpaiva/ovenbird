// Abre a janela pelo mesmo caminho do `npm start`, com o Electron e a entrada que o teste escolher.
// Fica aqui, e não numa variável do `npm start`, para que nada de fora troque o Electron da pessoa.
import { open } from '../src/start.ts';

const [electron, entry] = process.argv.slice(2);
process.exitCode = await open(electron!, entry!);
