import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { translate } from '../locales/plugin.ts';

const files = ['src', 'src/views', 'worker'].flatMap((d) => fs.readdirSync(d).filter((f) => /\.tsx?$/.test(f)).map((f) => `${d}/${f}`));

test('every interface string has English text', () => {
  const missing: string[] = [];
  for (const f of files) translate(fs.readFileSync(f, 'utf8'), f, (t) => missing.push(t));
  assert.deepEqual(missing, []);
});

test('counts use the singular for one', () => {
  assert.equal(translate('const a = `${n} 题`;', 'x.ts'), "const a = `${n} question${(n) === 1 ? '' : 's'}`;");
  assert.equal(translate('const a = <i><b>{n}</b> 题</i>;', 'x.tsx'), "const a = <i><b>{n}</b> question{(n) === 1 ? '' : 's'}</i>;");
});

test('code and comments stay as written', () => {
  assert.equal(translate('// 题库\nconst a = 1;', 'x.ts'), '// 题库\nconst a = 1;');
});
