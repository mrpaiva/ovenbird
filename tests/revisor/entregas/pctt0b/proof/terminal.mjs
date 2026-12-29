// Saída de terminal que guarda o que recebe, e relógio de mentira.
export function fake(extra = { isTTY: true }) {
  const seen = { text: '', writes: 0, ms: 1_000_000 };
  seen.out = { ...extra, write(chunk) { seen.writes++; seen.text += chunk; return true; } };
  seen.now = () => seen.ms;
  seen.shown = () => seen.text.replaceAll('\r\x1b[K', '^').replaceAll('\n', '|');
  return seen;
}
