import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { loadCourse } from '../tools/seed.mjs';

for (const code of fs.readdirSync('seed')) {
  const { units, questions, papers } = loadCourse(code);
  const items = [...questions.map((q: any) => ({ id: q.id, ...q.data })), ...papers.flatMap((p: any) => p.items)];

  test(`${code}: answers point at real options`, () => {
    for (const q of items) {
      assert.ok(q.solution, q.id);
      if (q.options) assert.ok(q.answer.length && q.answer.every((k: number) => k in q.options), q.id);
      for (const b of q.blanks ?? []) {
        assert.ok(b.answer in b.options, q.id);
        assert.ok(q.prompt.includes(`{{blank:${b.id}}}`), q.id);
      }
    }
    assert.equal(new Set(items.map((q) => q.id)).size, items.length);
  });

  test(`${code}: practice links in the notes exist`, () => {
    for (const u of units) for (const [, id] of u.md.matchAll(/^> - ([a-z0-9-]+)/gm))
      assert.ok(questions.some((q: any) => q.id === id && q.unit_lecture === u.id), `${u.id}: ${id}`);
  });
}
