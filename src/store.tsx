import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Course, CourseData, Question, Records, Result, Route } from './types';

/* ---------------- 路由：#/COMP207/unit/lecture/L02 这样的地址 ---------------- */
export function parseHash(h: string, fallback: string): Route {
  const [course = fallback, view = 'unit', a, b, section, stage] = h.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  switch (view) {
    case 'bank': case 'stats': return { view, course };
    case 'practice': return { view, course, qids: a || undefined };
    case 'mocks': return { view, course, paper: a };
    case 'mock': return { view, course, id: Number(a) };
    case 'edit': return { view, course, layout: a, unit: b };
    case 'qedit': return { view, course, qid: a };
    default: return { view: 'unit', course, layout: a, unit: b, section, stage };
  }
}
export function hashOf(r: Route): string {
  switch (r.view) {
    case 'unit': return `#/${r.course}/unit${r.layout ? `/${r.layout}/${r.unit}` : ''}${r.section ? '/' + encodeURIComponent(r.section) : ''}${r.section && r.stage ? '/' + encodeURIComponent(r.stage) : ''}`;
    case 'mocks': return `#/${r.course}/mocks${r.paper ? '/' + encodeURIComponent(r.paper) : ''}`;
    case 'mock': return `#/${r.course}/mock/${r.id}`;
    case 'edit': return `#/${r.course}/edit/${r.layout}/${r.unit}`;
    case 'qedit': return `#/${r.course}/qedit/${encodeURIComponent(r.qid)}`;
    case 'practice': return `#/${r.course}/practice${r.qids ? '/' + encodeURIComponent(r.qids) : ''}`;
    default: return `#/${r.course}/${r.view}`;
  }
}
export const go = (r: Route) => { location.hash = hashOf(r); };
// 编辑页有没保存的改动时为 true；切换或关闭标签前用来提醒
export const editing = { dirty: false };

/* ---------------- 本机偏好（只影响显示，不影响数据） ---------------- */
export const prefs = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('hub-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('hub-' + k, JSON.stringify(v)); } catch { /* 无痕模式等 */ } },
};

/* ---------------- 刷题会话 ---------------- */
export type Session = {
  course: string; ids: string[]; i: number; label: string; back: Route; backLabel?: string; questionFirst?: boolean | 'set';
  pick: Record<string, number[]>; done: Record<string, Result>; notes: Record<string, string>; shown: Record<string, boolean>;
};

type Ctx = {
  courses: Course[]; data: Record<string, CourseData>; records: Record<string, Records>;
  route: Route; session: Session | null; error: string;
  ensureCourse: (code: string) => Promise<void>;
  reloadCourse: (code: string) => Promise<void>;
  attempt: (course: string, q: Question | string, result: Result, picked?: number[], notes?: string) => Promise<number | undefined>;
  toggleStar: (course: string, qid: string) => void;
  startSession: (course: string, qs: Question[], label: string, back: Route, start?: number, backLabel?: string, questionFirst?: boolean | 'set') => void;
  setSession: (s: Session | null) => void;
  patchQuestion: (course: string, q: Question) => void;
  toast: (t: string) => void;
};
const C = createContext<Ctx>(null!);
export const useHub = () => useContext(C);

export function HubProvider({ children }: { children: ReactNode }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [data, setData] = useState<Record<string, CourseData>>({});
  const [records, setRecords] = useState<Record<string, Records>>({});
  const [session, setSessionState] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [toastText, setToast] = useState('');
  const timer = useRef<number>(0);
  const loading = useRef<Record<string, Promise<void>>>({});
  const lastBack = useRef<Route | null>(null);
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash, prefs.get('course', '')));

  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash, prefs.get('course', '')));
    window.addEventListener('hashchange', on);
    api.courses().then(setCourses).catch((e) => setError(e.message));
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => { prefs.set('course', route.course); }, [route.course]);
  useEffect(() => {
    if (route.view === 'unit' || route.view === 'bank' || route.view === 'stats') lastBack.current = route;
  }, [route]);

  const toast = useCallback((t: string) => {
    setToast(t); clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(''), 2200);
  }, []);

  const load = useCallback(async (code: string) => {
    const [d, r] = await Promise.all([api.course(code), api.records(code)]);
    setData((x) => ({ ...x, [code]: d }));
    setRecords((x) => ({ ...x, [code]: r }));
  }, []);
  const ensureCourse = useCallback((code: string) => {
    if (!loading.current[code]) loading.current[code] = load(code).catch((e) => { delete loading.current[code]; setError(e.message); });
    return loading.current[code];
  }, [load]);
  const reloadCourse = useCallback((code: string) => (loading.current[code] = load(code)), [load]);

  const attempt: Ctx['attempt'] = useCallback(async (course, q, result, picked, notes) => {
    const qid = typeof q === 'string' ? q : q.id;
    setRecords((x) => {
      const r = x[course] ?? { latest: {}, stars: new Set<string>() };
      const o = r.latest[qid] ?? { n: 0, w: 0 };
      return { ...x, [course]: { ...r, latest: { ...r.latest, [qid]: { first: r.latest[qid]?.first ?? r.latest[qid]?.r ?? result, r: result, n: o.n + 1, w: o.w + (result === 'no' ? 1 : 0), t: Date.now() } } } };
    });
    try { return (await api.attempt({ qid, course, result, picked, notes })).id; }
    catch (e) {
      toast('这次作答没存上：' + (e as Error).message);
      // Refresh a failed optimistic update so a retry cannot inflate plan progress.
      try { const saved = await api.records(course); setRecords(x => ({ ...x, [course]: saved })); } catch { /* the next visit also reloads records */ }
      return undefined;
    }
  }, [toast]);

  const toggleStar = useCallback((course: string, qid: string) => {
    let on = false;
    setRecords((x) => {
      const r = x[course]; const s = new Set(r.stars); on = !s.has(qid);
      on ? s.add(qid) : s.delete(qid);
      return { ...x, [course]: { ...r, stars: s } };
    });
    queueMicrotask(() => api.star(qid, course, on).catch((e) => toast('收藏没存上：' + e.message)));
  }, [toast]);

  const setSession = useCallback((s: Session | null) => { setSessionState(s); if (s) prefs.set('session', s); }, []);
  const startSession: Ctx['startSession'] = useCallback((course, qs, label, back, start = 0, backLabel, questionFirst) => {
    if (!qs.length) return toast('这里没有题目');
    setSession({ course, ids: qs.map((q) => q.id), i: Math.max(0, start), label, back, backLabel, questionFirst, pick: {}, done: {}, notes: {}, shown: {} });
    go({ view: 'practice', course });
  }, [setSession, toast]);

  // 刷新页面后接着做刚才那组题；讲义里点 #/课程/practice/题号 直接打开指定题
  useEffect(() => {
    if (route.view !== 'practice') return;
    if (route.qids) {
      const d = data[route.course];
      if (!d) return;
      const qs = route.qids.split(',').map((id) => d.by[id.trim()]).filter((q): q is Question => !!q);
      const back = lastBack.current?.course === route.course ? lastBack.current : { view: 'unit' as const, course: route.course };
      if (qs.length) {
        const label = qs.length === 1 ? qs[0].data.title : `精选练习 · ${qs.length} 题`;
        setSession({ course: route.course, ids: qs.map((q) => q.id), i: 0, label, back, pick: {}, done: {}, notes: {}, shown: {} });
      } else toast('没有找到对应的题目');
      const clean: Route = { view: 'practice', course: route.course };
      history.replaceState(history.state, '', hashOf(clean));
      setRoute(clean);
      return;
    }
    if (!session) {
      const s = prefs.get<Session | null>('session', null);
      if (s && s.course === route.course) setSessionState(s);
    }
  }, [route, data, session, setSession, toast]);

  const patchQuestion = useCallback((course: string, q: Question) => {
    setData((x) => {
      const d = x[course]; if (!d) return x;
      return { ...x, [course]: { ...d, questions: d.questions.map((o) => (o.id === q.id ? q : o)), by: { ...d.by, [q.id]: q } } };
    });
  }, []);

  return (
    <C.Provider value={{ courses, data, records, route, session, error, ensureCourse, reloadCourse, attempt, toggleStar, startSession, setSession, patchQuestion, toast }}>
      {children}
      {toastText && <div className="toast" role="status">{toastText}</div>}
    </C.Provider>
  );
}

/* ---------------- 常用计算 ---------------- */
export const stateOf = (rec: Records | undefined, qid: string) => rec?.latest[qid]?.r ?? 'new';
export const isChoice = (q: { options?: string[]; answer?: number[] }) => !!(q.options?.length && q.answer?.length);
// solutionStatus：缺省或 'worked' = 解析完整；'pending' = 还没有解析；其他（conditional / partial-source …）= 解析待核对
export const needsCheck = (x: { solutionStatus?: string }) => !!x.solutionStatus && x.solutionStatus !== 'worked';
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

// 一个单元的题：先按顺序放它引用的原题（期末复习单元用），再放归到这一单元的题
export function unitQuestions(d: CourseData, layout: string, unit: string) {
  const picked = (d.units[`${layout}:${unit}`]?.refs?.items ?? []).map((r) => d.by[r.q]).filter((q): q is Question => !!q);
  const seen = new Set(picked.map((q) => q.id));
  return picked.concat(d.questions.filter((q) => (layout === 'lecture' ? q.unit_lecture : q.unit_week) === unit && !seen.has(q.id)));
}
// 打散并尽量覆盖不同知识点
export function spread<T extends Question>(list: T[], n: number): T[] {
  const by: Record<string, T[]> = {};
  list.forEach((q) => (by[q.data.tags[0] ?? ''] ??= []).push(q));
  Object.values(by).forEach((a) => a.sort(() => Math.random() - 0.5));
  const keys = Object.keys(by).sort(() => Math.random() - 0.5), out: T[] = [];
  while (out.length < n && keys.some((k) => by[k].length)) for (const k of keys) if (by[k].length && out.length < n) out.push(by[k].pop()!);
  return out;
}
