import { Hono } from 'hono';
import { login, loginPage, logout, requireLogin } from './auth';
import { gradeBlanks, parseBlankAnswers } from '../shared/blanks';
import type { Blank } from '../shared/blanks';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  LOGIN_PASSWORD: string;   // 加密变量：npx wrangler secret put LOGIN_PASSWORD
  SESSION_SECRET: string;   // 加密变量：签登录 Cookie 用的随机串
  DEV_OPEN?: string;        // 只在本地 .dev.vars 里设为 1，跳过登录
}

type Json = Record<string, unknown>;
const root = new Hono<{ Bindings: Env }>();
const app = new Hono<{ Bindings: Env }>();
const now = () => Date.now();
const parse = <T,>(s: string | null | undefined, d: T): T => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

// 所有请求（页面、图片、PDF、接口）先过登录检查
root.use('*', requireLogin);
root.get('/login', loginPage);
root.post('/api/login', login);
root.post('/api/logout', logout);

/* ---------------- 课程与内容 ---------------- */
app.get('/courses', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.code, c.name, c.term, c.sort, c.layouts,
       (SELECT COUNT(*) FROM questions q WHERE q.course = c.code) AS count,
       (SELECT COUNT(*) FROM papers p WHERE p.course = c.code) AS papers
     FROM courses c ORDER BY c.sort, c.code`).all<Json & { layouts: string }>();
  return c.json(results.map((r) => ({ ...r, layouts: parse(r.layouts, []) })));
});

// 一门课的全部题目和各单元的网课（讲义正文按需单独取）
app.get('/course/:code', async (c) => {
  const code = c.req.param('code');
  const [qs, units] = await Promise.all([
    c.env.DB.prepare('SELECT id, unit_lecture, unit_week, data, updated_at FROM questions WHERE course = ? ORDER BY sort').bind(code).all<Json & { data: string }>(),
    c.env.DB.prepare('SELECT layout, id, videos, refs, updated_at, length(md) AS size FROM units WHERE course = ?').bind(code).all<Json & { videos: string; refs: string | null }>(),
  ]);
  return c.json({
    questions: qs.results.map((q) => ({ ...q, data: parse(q.data, {}) })),
    units: units.results.map((u) => ({ ...u, videos: parse(u.videos, []), refs: parse(u.refs, null) })),
  });
});

const planPointIds = `SELECT json_extract(point.value, '$.id')
  FROM json_each(p.data, '$.groups') AS grp, json_each(grp.value, '$.points') AS point`;

app.get('/unit/:code/:layout/:id', async (c) => {
  const { code, layout, id } = c.req.param();
  const row = await c.env.DB.prepare(`SELECT u.md, u.videos, u.updated_at, p.data AS plan,
      (SELECT json_group_array(r.item_id) FROM unit_plan_progress r
       WHERE r.course = p.course AND r.layout = p.layout AND r.unit_id = p.unit_id
         AND r.completed_at IS NOT NULL AND r.item_id IN (${planPointIds})) AS checked
    FROM units u LEFT JOIN unit_plans p ON p.course = u.course AND p.layout = u.layout AND p.unit_id = u.id
    WHERE u.course = ? AND u.layout = ? AND u.id = ?`)
    .bind(code, layout, id).first<{ md: string; videos: string; updated_at: number; plan: string | null; checked: string }>();
  if (!row) return c.json({ error: '这一讲不存在' }, 404);
  const studyPlan = row.plan ? { ...JSON.parse(row.plan), checked: parse<string[]>(row.checked, []) } : undefined;
  return c.json({ md: row.md, videos: parse(row.videos, []), updated_at: row.updated_at, studyPlan });
});

app.put('/unit/:code/:layout/:id/progress', async (c) => {
  const { code, layout, id } = c.req.param();
  const body = await c.req.json<{ point?: unknown; checked?: unknown }>().catch(() => null);
  if (typeof body?.point !== 'string' || !body.point || typeof body.checked !== 'boolean')
    return c.json({ error: '请指定知识点和勾选状态' }, 400);

  // 只更新本单元当前仍存在的知识点；重复勾选保留第一次完成的时间。
  const row = await c.env.DB.prepare(`INSERT INTO unit_plan_progress (course, layout, unit_id, item_id, completed_at)
    SELECT p.course, p.layout, p.unit_id, ?, ? FROM unit_plans p
    WHERE p.course = ? AND p.layout = ? AND p.unit_id = ? AND ? IN (${planPointIds})
    ON CONFLICT(course, layout, unit_id, item_id) DO UPDATE SET completed_at =
      CASE WHEN excluded.completed_at IS NOT NULL THEN COALESCE(unit_plan_progress.completed_at, excluded.completed_at) END
    RETURNING completed_at IS NOT NULL AS checked`)
    .bind(body.point, body.checked ? now() : null, code, layout, id, body.point).first<{ checked: number }>();
  if (!row) return c.json({ error: '这个知识点不在当前计划内' }, 404);
  return c.json({ checked: Boolean(row.checked) });
});

// 保存讲义；base 是打开编辑时的版本，期间别处改过就拒绝，避免互相覆盖
app.put('/unit/:code/:layout/:id', async (c) => {
  const { code, layout, id } = c.req.param();
  const body = await c.req.json<{ md: string; videos?: unknown; base: number }>();
  const cur = await c.env.DB.prepare('SELECT updated_at, md FROM units WHERE course = ? AND layout = ? AND id = ?').bind(code, layout, id).first<{ updated_at: number; md: string }>();
  if (cur && body.base && cur.updated_at !== body.base) return c.json({ error: '这一讲在别处被改过了', current: cur }, 409);
  const t = now();
  if (cur) {
    await c.env.DB.prepare(`UPDATE units SET md = ?, ${body.videos ? 'videos = ?,' : ''} updated_at = ? WHERE course = ? AND layout = ? AND id = ?`)
      .bind(...[body.md, ...(body.videos ? [JSON.stringify(body.videos)] : []), t, code, layout, id]).run();
  } else {
    await c.env.DB.prepare('INSERT INTO units (course, layout, id, md, videos, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(code, layout, id, body.md, JSON.stringify(body.videos ?? []), t).run();
  }
  return c.json({ updated_at: t });
});

app.put('/question/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ data: Json; base: number; unit_lecture?: string | null; unit_week?: string | null }>();
  const cur = await c.env.DB.prepare('SELECT updated_at, unit_lecture, unit_week FROM questions WHERE id = ?').bind(id).first<{ updated_at: number; unit_lecture: string | null; unit_week: string | null }>();
  if (!cur) return c.json({ error: '没有这道题' }, 404);
  if (body.base && cur.updated_at !== body.base) return c.json({ error: '这道题在别处被改过了', current: cur }, 409);
  const t = now();
  await c.env.DB.prepare('UPDATE questions SET data = ?, unit_lecture = ?, unit_week = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(body.data), body.unit_lecture === undefined ? cur.unit_lecture : body.unit_lecture,
      body.unit_week === undefined ? cur.unit_week : body.unit_week, t, id).run();
  return c.json({ updated_at: t });
});

/* ---------------- 做题记录 ---------------- */
// 每题最近一次结果、做过几次、错过几次
app.get('/records', async (c) => {
  const course = c.req.query('course') ?? '';
  const [att, stars] = await Promise.all([
    c.env.DB.prepare(`SELECT qid, result, created_at FROM attempts WHERE course = ? AND mode != 'mock' ORDER BY created_at, id`).bind(course).all<{ qid: string; result: string; created_at: number }>(),
    c.env.DB.prepare('SELECT qid FROM stars WHERE course = ?').bind(course).all<{ qid: string }>(),
  ]);
  const latest: Record<string, { r: string; n: number; w: number; t: number; first?: string }> = {};
  for (const a of att.results) {
    const o = latest[a.qid] ?? { r: a.result, n: 0, w: 0, t: 0 };
    latest[a.qid] = { first: o.first ?? a.result, r: a.result, n: o.n + 1, w: o.w + (a.result === 'no' ? 1 : 0), t: a.created_at };
  }
  return c.json({ latest, stars: stars.results.map((s) => s.qid) });
});

app.post('/attempt', async (c) => {
  const b = await c.req.json<{ qid: string; course: string; result: string; picked?: number[]; notes?: string }>();
  if (!['ok', 'half', 'no'].includes(b.result)) return c.json({ error: '结果只能是 ok / half / no' }, 400);
  const t = now();
  const write = await c.env.DB.prepare('INSERT INTO attempts (qid, course, result, picked, notes, mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(b.qid, b.course, b.result, b.picked ? JSON.stringify(b.picked) : null, b.notes || null, 'practice', t).run();
  return c.json({ t, id: write.meta.last_row_id });
});

app.put('/star/:qid', async (c) => {
  const { course, on } = await c.req.json<{ course: string; on: boolean }>();
  const qid = c.req.param('qid');
  if (on) await c.env.DB.prepare('INSERT OR IGNORE INTO stars (qid, course, created_at) VALUES (?, ?, ?)').bind(qid, course, now()).run();
  else await c.env.DB.prepare('DELETE FROM stars WHERE qid = ?').bind(qid).run();
  return c.json({ ok: true });
});

/* ---------------- 整卷与计时模考 ---------------- */
type Item = { id: string; options?: string[]; answer?: number[]; blanks?: Blank[]; solution?: string; solutionImages?: string[]; marks?: number };
type Draft = { picked: number[]; notes: string };
const hideAnswers = (items: Item[]) => items.map(({ answer, solution: _s, solutionImages: _si, blanks, ...rest }) => ({
  ...rest, multiple: (answer?.length ?? 0) > 1,
  blanks: blanks?.map(({ answer: _answer, sourceIssue: _sourceIssue, ...blank }) => blank),
}));

function completeAnswer(item: Item, draft?: Draft) {
  if (!draft) return false;
  if (item.blanks?.length) {
    const filled = parseBlankAnswers(draft.notes);
    return item.blanks.every(b => Number.isInteger(filled[b.id]) && filled[b.id] < b.options.length);
  }
  if (item.options?.length) return draft.picked.length > 0;
  return !!draft.notes.trim();
}

app.get('/papers', async (c) => {
  const course = c.req.query('course') ?? '';
  const [papers, mocks] = await Promise.all([
    c.env.DB.prepare(`SELECT id, title, minutes, navigation, note, pdf, json_array_length(items) AS count
      FROM papers WHERE course = ? ORDER BY sort`).bind(course).all<Json & { id: string }>(),
    c.env.DB.prepare('SELECT id, paper_id, started_at, deadline, submitted_at, score FROM mocks WHERE course = ? ORDER BY started_at DESC').bind(course).all<Json & { score: string }>(),
  ]);
  return c.json({ papers: papers.results, mocks: mocks.results.map((m) => ({ ...m, score: parse(m.score, null) })) });
});

app.post('/mock', async (c) => {
  const { paper_id } = await c.req.json<{ paper_id: string }>();
  const p = await c.env.DB.prepare('SELECT course, minutes FROM papers WHERE id = ?').bind(paper_id).first<{ course: string; minutes: number }>();
  if (!p) return c.json({ error: '没有这套卷' }, 404);
  const t = now();
  // A timed-out attempt is resumed once to submit the saved answers.
  const result = await c.env.DB.prepare(`INSERT INTO mocks (paper_id, course, started_at, deadline)
    SELECT ?, ?, ?, ? WHERE NOT EXISTS (
      SELECT 1 FROM mocks WHERE paper_id = ? AND submitted_at IS NULL
    )`).bind(paper_id, p.course, t, p.minutes ? t + p.minutes * 60000 : 0, paper_id).run();
  if (result.meta.changes) return c.json({ id: result.meta.last_row_id });
  const open = await c.env.DB.prepare('SELECT id FROM mocks WHERE paper_id = ? AND submitted_at IS NULL ORDER BY id DESC LIMIT 1')
    .bind(paper_id).first<{ id: number }>();
  if (!open) return c.json({ error: '作答状态已变化，请重新打开试卷' }, 409);
  return c.json({ id: open.id, resumed: true });
});

async function loadMock(db: D1Database, id: string) {
  const m = await db.prepare('SELECT * FROM mocks WHERE id = ?').bind(id).first<Json & { paper_id: string; answers: string; score: string | null; position: number; submitted_at: number | null; deadline: number }>();
  if (!m) return null;
  const p = await db.prepare('SELECT id, title, minutes, navigation, note, pdf, solution_pdf, items FROM papers WHERE id = ?').bind(m.paper_id).first<Json & { items: string }>();
  return { m, p: p!, items: parse<Item[]>(p!.items, []) };
}

// 交卷前不返回答案和解析
app.get('/mock/:id', async (c) => {
  const x = await loadMock(c.env.DB, c.req.param('id'));
  if (!x) return c.json({ error: '没有这场模考' }, 404);
  const done = !!x.m.submitted_at;
  const { items: _i, ...paper } = x.p;
  const forward = !done && paper.navigation === 'forward';
  const current = x.items[x.m.position];
  const answers = parse<Record<string, Draft>>(x.m.answers, {});
  const visible = forward && current ? [current] : x.items;
  return c.json({
    ...x.m, answers: forward ? (current && answers[current.id] ? { [current.id]: answers[current.id] } : {}) : answers,
    score: parse(x.m.score, null), now: now(),
    paper: { ...paper, count: x.items.length, pdf: forward ? null : paper.pdf,
      solution_pdf: done ? paper.solution_pdf : null, items: done ? visible : hideAnswers(visible) },
  });
});

app.put('/mock/:id/answer', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<{ item: string; picked?: number[]; notes?: string; advance?: boolean }>();
  const x = await loadMock(c.env.DB, id);
  if (!x) return c.json({ error: '没有这场模考' }, 404);
  if (x.m.submitted_at) return c.json({ error: '已经交卷了' }, 409);
  if (x.m.deadline && now() >= x.m.deadline) return c.json({ error: '时间到了，只能交卷' }, 409);
  const forward = x.p.navigation === 'forward';
  const item = forward ? x.items[x.m.position] : x.items.find(it => it.id === b.item);
  if (!item || item.id !== b.item) return c.json({ error: '请从当前题继续作答' }, 409);
  const picked = b.picked ?? [];
  if (!Array.isArray(picked) || picked.some(k => !Number.isInteger(k) || k < 0 || k >= (item.options?.length ?? 0))
      || new Set(picked).size !== picked.length || (item.answer?.length === 1 && picked.length > 1)
      || (b.notes != null && typeof b.notes !== 'string')) return c.json({ error: '作答格式无效' }, 400);
  const draft = { picked, notes: b.notes ?? '' };
  if (b.advance && (!forward || x.m.position >= x.items.length - 1 || !completeAnswer(item, draft)))
    return c.json({ error: '请完成当前题后再继续' }, 409);
  // Merge only this key and check the cursor atomically across browser tabs/devices.
  const saved = await c.env.DB.prepare(`UPDATE mocks SET answers = json_patch(answers, ?), position = position + ?
    WHERE id = ? AND submitted_at IS NULL AND position = ? AND (deadline = 0 OR deadline > ?)`)
    .bind(JSON.stringify({ [item.id]: draft }), b.advance ? 1 : 0, id, x.m.position, now()).run();
  if (!saved.meta.changes) return c.json({ error: '作答状态已变化，请重新读取当前题' }, 409);
  return c.json({ ok: true });
});

// 交卷：选择题和下拉填空自动判，开放题用交卷后的自评（submit 里带 self）
app.post('/mock/:id/submit', async (c) => {
  const id = c.req.param('id');
  const x = await loadMock(c.env.DB, id);
  if (!x) return c.json({ error: '没有这场模考' }, 404);
  const body = await c.req.json<{ self?: Record<string, string> }>().catch(() => ({ self: undefined }));
  const answers = parse<Record<string, Draft>>(x.m.answers, {});
  const expired = x.m.deadline > 0 && now() >= x.m.deadline;
  if (!x.m.submitted_at && !expired && x.p.navigation === 'forward' &&
      (x.m.position !== x.items.length - 1 || !x.items.every(it => completeAnswer(it, answers[it.id]))))
    return c.json({ error: '完成全部题目后才能交卷' }, 409);
  if (x.m.submitted_at && !body.self) return c.json(parse(x.m.score, {}));
  const per: Record<string, string> = {};
  let got = 0, total = 0, auto = 0;
  for (const it of x.items) {
    const marks = it.marks ?? 1;
    total += marks;
    const blankResult = it.blanks ? gradeBlanks(it.blanks, parseBlankAnswers(answers[it.id]?.notes)) : null;
    if (blankResult !== null) {
      auto += marks;
      per[it.id] = blankResult;
    } else if (it.options && it.answer?.length) {
      auto += marks;
      const p = [...(answers[it.id]?.picked ?? [])].sort().join();
      per[it.id] = p && p === [...it.answer].sort().join() ? 'ok' : 'no';
    } else per[it.id] = body.self?.[it.id] ?? 'pending';
    if (per[it.id] === 'ok') got += marks; else if (per[it.id] === 'half') got += marks / 2;
  }
  const score = { got, total, auto, per };
  const t = x.m.submitted_at ?? now();
  // 第一次交卷记下所有已判的题；之后补自评时只记之前还没判的
  const before = parse<{ per?: Record<string, string> }>(x.m.score, {}).per ?? {};
  const match = 'id = ? AND answers = ? AND score IS ?';
  const version = [id, x.m.answers, x.m.score] as const;
  const stmts: D1PreparedStatement[] = [];
  for (const [qid, r] of Object.entries(per)) if (r !== 'pending' && (!x.m.submitted_at || before[qid] === 'pending'))
    stmts.push(c.env.DB.prepare(`INSERT INTO attempts (qid, course, result, picked, notes, mode, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM mocks WHERE ${match})`)
      .bind(qid, x.m.course as string, r, JSON.stringify(answers[qid]?.picked ?? []), answers[qid]?.notes || null, 'mock', t, ...version));
  stmts.push(c.env.DB.prepare(`UPDATE mocks SET submitted_at = ?, score = ? WHERE ${match}`).bind(t, JSON.stringify(score), ...version));
  const result = await c.env.DB.batch(stmts);
  if (!result.at(-1)?.meta.changes) return c.json({ error: '作答已在其他页面更新，请重新交卷' }, 409);
  return c.json(score);
});

/* ---------------- 导入与导出（给本地脚本用） ---------------- */
// mode=replace 覆盖同名内容；mode=missing 只补新内容，不动网页上改过的
app.post('/admin/import', async (c) => {
  const mode = c.req.query('mode') === 'replace' ? 'replace' : 'missing';
  const b = await c.req.json<{ course: Json & { code: string; layouts: unknown }; units: Json[]; questions: Json[]; papers: Json[] }>();
  const code = b.course.code, t = now(), db = c.env.DB, verb = mode === 'replace' ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT OR REPLACE INTO courses (code, name, term, sort, layouts) VALUES (?, ?, ?, ?, ?)')
      .bind(code, b.course.name as string, (b.course.term as string) ?? '', (b.course.sort as number) ?? 0, JSON.stringify(b.course.layouts)),
  ];
  for (const u of b.units) stmts.push(db.prepare(`${verb} INTO units (course, layout, id, md, videos, refs, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(code, u.layout as string, u.id as string, u.md as string, JSON.stringify(u.videos ?? []), u.refs ? JSON.stringify(u.refs) : null, t));
  for (const q of b.questions) stmts.push(db.prepare(`${verb} INTO questions (id, course, unit_lecture, unit_week, sort, data, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(q.id as string, code, (q.unit_lecture as string) ?? null, (q.unit_week as string) ?? null, q.sort as number, JSON.stringify(q.data), t));
  for (const p of b.papers) stmts.push(db.prepare('INSERT OR REPLACE INTO papers (id, course, title, minutes, note, pdf, solution_pdf, sort, items, navigation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(p.id as string, code, p.title as string, p.minutes as number, (p.note as string) ?? '', (p.pdf as string) ?? null, (p.solution_pdf as string) ?? null, p.sort as number, JSON.stringify(p.items), p.navigation === 'forward' ? 'forward' : 'free'));
  // D1 每批最多 100 条语句左右，分批写
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return c.json({ course: code, mode, units: b.units.length, questions: b.questions.length, papers: b.papers.length });
});

app.get('/admin/export', async (c) => {
  const code = c.req.query('course') ?? '';
  const [units, qs] = await Promise.all([
    c.env.DB.prepare('SELECT layout, id, md, videos, refs, updated_at FROM units WHERE course = ?').bind(code).all<Json & { videos: string; refs: string | null }>(),
    c.env.DB.prepare('SELECT id, unit_lecture, unit_week, data, updated_at FROM questions WHERE course = ? ORDER BY sort').bind(code).all<Json & { data: string }>(),
  ]);
  return c.json({
    units: units.results.map((u) => ({ ...u, videos: parse(u.videos, []), refs: parse(u.refs, null) })),
    questions: qs.results.map((q) => ({ ...q, data: parse(q.data, {}) })),
  });
});

app.onError((err, c) => c.json({ error: err.message || '服务器出错了' }, 500));

// 接口路由要在全部定义完之后再挂上去
root.route('/api', app);
root.all('/api/*', (c) => c.json({ error: '没有这个接口' }, 404));
root.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));
root.onError((err, c) => c.json({ error: err.message || '服务器出错了' }, 500));

export default root;
