#!/usr/bin/env node
// Um `gh` de mentira, que guarda tudo em `gh.json`, na pasta pessoal do teste, e nunca usa a rede.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const file = process.env.HOME + '/gh.json';
const db = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
const save = () => fs.writeFileSync(file, JSON.stringify(db));
const fail = (text) => {
  console.error(text);
  process.exit(1);
};
db.calls.push(args);
save();

const what = args.slice(0, 2).join(' ');
if (what === 'auth status') process.exit(db.login ? 0 : 1);
if (what === 'repo view') {
  if (!(args[2] in db.repos)) fail('Could not resolve to a Repository');
  console.log(db.repos[args[2]]);
} else if (what === 'pr list') {
  // Como o de verdade: a cópia de outra pessoa com uma branch do mesmo nome também aparece.
  console.log(JSON.stringify(db.pulls.filter((pull) => pull.repo === option('--repo') && pull.head === option('--head')).reverse()));
} else if (what === 'pr create') {
  if (db.broken) fail('HTTP 502: Bad Gateway');
  const repo = option('--repo');
  const heads = spawnSync('git', ['-C', `${process.env.HOME}/github/${repo}.git`, 'for-each-ref', '--format=%(refname:short)'], { encoding: 'utf8' }).stdout.split('\n');
  for (const name of [option('--head'), option('--base')]) if (!heads.includes(name)) fail(`Head sha can't be blank: ${name}`);
  const url = `https://github.com/${repo}/pull/${db.pulls.length + 7}`;
  db.pulls.push({ repo, head: option('--head'), baseRefName: option('--base'), title: option('--title'), body: fs.readFileSync(option('--body-file'), 'utf8'), url, isCrossRepository: false });
  save();
  console.log(url);
} else fail(`o gh de mentira não conhece: ${args.join(' ')}`);
