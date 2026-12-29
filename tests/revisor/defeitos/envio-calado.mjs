import { publish, record } from '../publicar.mjs';

const { lines } = await publish();
record(String(lines.filter((line) => line.includes('[new branch]')).length));
