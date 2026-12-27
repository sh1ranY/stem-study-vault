// Load the courses in seed/ into the running app.
//   npm run seed                 add new content, keep edits made in the browser
//   npm run seed -- --replace    overwrite lectures and questions with the files in seed/
//   npm run seed -- COMP207      load one course
// Each course folder holds course.json, one Markdown file per lecture, questions.json and papers.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'seed');
const args = process.argv.slice(2);
const mode = args.includes('--replace') ? 'replace' : 'missing';
const only = args.filter((a) => !a.startsWith('--'));
const base = process.env.STUDY_HUB_URL || 'http://localhost:5173';
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function loadCourse(code) {
  const at = (f) => path.join(dir, code, f);
  const units = fs.readdirSync(path.join(dir, code)).filter((f) => /^L\d+\.md$/.test(f)).sort().map((f) => {
    const [, title, md] = fs.readFileSync(at(f), 'utf8').match(/^# (.+)\n+([\s\S]*)$/);
    return { layout: 'lecture', id: f.replace('.md', ''), title, md };
  });
  const questions = read(at('questions.json')).map(({ id, unit, ...data }, sort) =>
    ({ id, sort, unit_lecture: unit, data: { ...data, lecture: `${unit} · ${units.find((u) => u.id === unit)?.title}` } }));
  const unknown = questions.filter((q) => !units.some((u) => u.id === q.unit_lecture));
  if (unknown.length) throw new Error(`${code}: no lecture for ${unknown.map((q) => q.id).join(', ')}`);
  const layouts = [{ id: 'lecture', label: 'lecture', units: units.map(({ id, title }) => ({ id, label: id, title })) }];
  return { course: { ...read(at('course.json')), layouts }, units, questions, papers: read(at('papers.json')).map((p, sort) => ({ ...p, sort })) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const code of fs.readdirSync(dir).sort()) {
    if (only.length && !only.includes(code)) continue;
    const res = await fetch(`${base}/api/admin/import?mode=${mode}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(loadCourse(code)) });
    const text = await res.text();
    if (!res.ok) { console.error(`${code}: failed (${res.status}) ${text.slice(0, 300)}`); process.exitCode = 1; continue; }
    const j = JSON.parse(text);
    console.log(`${code}: ${j.units} lectures, ${j.questions} questions, ${j.papers} mock exam(s) loaded into ${base}`);
  }
}
