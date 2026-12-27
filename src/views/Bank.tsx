import { scoreNote } from '../scoring';
import { useMemo, useState } from 'react';
import { layoutOf } from '../App';
import { needsCheck, prefs, spread, stateOf, useHub } from '../store';
import type { Course, Question } from '../types';
import { ProgressBar, QRow, summarize } from './parts';

const STATES: [string, string][] = [['all', '全部'], ['new', '未做'], ['no', '做错'], ['half', '部分会'], ['ok', '做对'], ['star', '收藏'], ['check', '解析待核对']];
type F = { q: string; lec: string; tag: string; diff: string; st: string; g: 'unit' | 'tag' };
const lkey = (l: string) => { const m = l.match(/^(Lecture|Week|L)\s?(\d+)/); return m ? (m[1] === 'Week' ? 100 : 0) + +m[2] : 999; };

export function Bank({ course }: { course: Course }) {
  const { data, records, route, startSession } = useHub();
  const d = data[course.code], rec = records[course.code], lay = layoutOf(course, route);
  const [f, setF] = useState<F>(() => ({ q: '', lec: '', tag: '', diff: '', st: 'all', g: 'unit', ...prefs.get(`bank-${course.code}`, {}) }));
  const [open, setOpen] = useState<Record<string, boolean>>(() => prefs.get(`bank-open-${course.code}`, {}));
  const set = (p: Partial<F>) => { const n = { ...f, ...p }; setF(n); prefs.set(`bank-${course.code}`, n); };
  const toggle = (k: string) => { const n = { ...open, [k]: !open[k] }; setOpen(n); prefs.set(`bank-open-${course.code}`, n); };

  const lecs = useMemo(() => [...new Set(d.questions.map((q) => q.data.lecture))].sort((a, b) => lkey(a) - lkey(b)), [d]);
  const tags = useMemo(() => [...new Set(d.questions.flatMap((q) => q.data.tags))].sort((a, b) => a.localeCompare(b, 'zh')), [d]);
  const hay = useMemo(() => new Map(d.questions.map((q) => [q.id, [q.id, q.data.title, q.data.prompt, q.data.source, q.data.lecture, ...q.data.tags, ...(q.data.detailTags ?? [])].join(' ').toLowerCase()])), [d]);

  const list = useMemo(() => {
    const query = f.q.trim().toLowerCase();
    const words = query.split(/\s+/).filter(Boolean);
    const pool = Object.hasOwn(d.by,query) ? [d.by[query]] : d.questions;
    return pool.filter((q) => {
      const x = q.data;
      if (f.lec && x.lecture !== f.lec) return false;
      if (f.tag && !x.tags.includes(f.tag)) return false;
      if (f.diff && x.difficulty !== +f.diff) return false;
      if (f.st === 'star' && !rec?.stars.has(q.id)) return false;
      if (f.st === 'check' && !needsCheck(x)) return false;
      if (['new', 'no', 'half', 'ok'].includes(f.st) && stateOf(rec, q.id) !== f.st) return false;
      return words.every((w) => hay.get(q.id)!.includes(w));
    });
  }, [d, rec, f, hay]);

  const unitName = (q: Question) => {
    const id = lay.id === 'lecture' ? q.unit_lecture : q.unit_week;
    const u = lay.units.find((x) => x.id === id);
    return u ? `${u.label} · ${u.title}` : '未归入单元';
  };
  const groups = useMemo(() => {
    const g = new Map<string, Question[]>();
    list.forEach((q) => (f.g === 'tag' ? q.data.tags : [unitName(q)]).forEach((k) => { if (!g.has(k)) g.set(k, []); g.get(k)!.push(q); }));
    const order = lay.units.map((u) => `${u.label} · ${u.title}`);
    return [...g.entries()].sort(([a, x], [b, y]) => f.g === 'unit' ? (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999) : y.length - x.length);
  }, [list, f.g, lay]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = summarize(list, rec);
  const force = !!f.q.trim() || groups.length === 1;
  const back = { view: 'bank' as const, course: course.code };

  return (
    <section>
      <div className="bar">
        <input type="search" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder={`在 ${course.code} 的 ${d.questions.length} 题里搜：题干、标题、知识点、来源或题号`} aria-label="搜索题目" />
        <button className="primary" onClick={() => startSession(course.code, spread(list, 10), '随机 10 题' + (list.length < d.questions.length ? '（当前筛选内）' : ''), back)}>随机 10 题</button>
      </div>
      <div className="bar">
        <select value={f.lec} onChange={(e) => set({ lec: e.target.value })} aria-label="按讲次筛选"><option value="">全部讲次</option>{lecs.map((l) => <option key={l}>{l}</option>)}</select>
        <select value={f.tag} onChange={(e) => set({ tag: e.target.value })} aria-label="按知识点筛选"><option value="">全部知识点</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>
        <select value={f.diff} onChange={(e) => set({ diff: e.target.value })} aria-label="按难度筛选"><option value="">全部难度</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>难度 {n}</option>)}</select>
      </div>
      <div className="bar">
        <div className="chips">{STATES.map(([k, v]) => <button key={k} className={'chip' + (f.st === k ? ' on' : '')} onClick={() => set({ st: k })}>{v}</button>)}</div>
        <span className="sp" />
        <div className="seg small"><button className={f.g === 'unit' ? 'on' : ''} onClick={() => set({ g: 'unit' })}>按{lay.label.replace('按', '')}</button><button className={f.g === 'tag' ? 'on' : ''} onClick={() => set({ g: 'tag' })}>按知识点</button></div>
      </div>
      <div className="sumline">
        <span>筛出 <b>{list.length}</b> 题</span><span>已做 {s.done}</span><span>{scoreNote(list, rec).replace(/^ · /, '')}</span><span className="sp" />
        {list.length > 0 && <button onClick={() => startSession(course.code, list, '当前筛选的全部题目', back)}>按顺序做这 {list.length} 题</button>}
      </div>
      {!list.length ? <div className="empty">当前筛选没有匹配的题目。换个关键词，或者把状态切回「全部」。</div> : groups.map(([name, g]) => {
        const k = f.g + ':' + name, isOpen = force || !!open[k], gs = summarize(g, rec);
        return (
          <div className="grp-d" key={name}>
            <button className="grp-h" onClick={() => toggle(k)} aria-expanded={isOpen}>
              <span className="g-name">{isOpen ? '▾' : '▸'} {name}</span>
              <span className="g-meta">{g.length} 题 · 已做 {gs.done}{scoreNote(g,rec)}</span>
              <ProgressBar qs={g} rec={rec} />
            </button>
            {isOpen && <div className="rows">{g.map((q, j) => <QRow key={q.id} q={q} rec={rec} extra={f.g === 'tag' ? q.data.lecture.split(' · ')[0] : undefined} onOpen={() => startSession(course.code, g, name, back, j)} />)}</div>}
          </div>
        );
      })}
    </section>
  );
}
