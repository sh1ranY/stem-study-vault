import type { Course, CourseData, Mock, MockSummary, Paper, Question, Records, Result, Score, UnitContent, UnitRow } from './types';

export class ApiError extends Error { constructor(msg: string, public status: number, public body?: unknown) { super(msg); } }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api' + path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers || {}) } });
  if (res.status === 401) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.hash); throw new ApiError('需要登录', 401); }
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(body?.error || `请求失败（${res.status}）`, res.status, body);
  return body as T;
}
const put = (body: unknown) => ({ method: 'PUT', body: JSON.stringify(body) });
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

// Reopening a plan should include any checkbox saves still in flight from the previous visit.
const planWrites = new Map<string, Set<Promise<{ checked: boolean }>>>();

export const api = {
  courses: () => req<Course[]>('/courses'),
  logout: () => req('/logout', { method: 'POST' }),
  async course(code: string): Promise<CourseData> {
    const r = await req<{ questions: Question[]; units: UnitRow[] }>(`/course/${code}`);
    const by: Record<string, Question> = {};
    r.questions.forEach((q) => (by[q.id] = q));
    const units: Record<string, UnitRow> = {};
    r.units.forEach((u) => (units[u.layout + ':' + u.id] = u));
    return { questions: r.questions, by, units };
  },
  async unit(code: string, layout: string, id: string) {
    const path = `/unit/${code}/${layout}/${id}`;
    const pending = planWrites.get(path);
    if (pending) await Promise.allSettled(pending);
    return req<UnitContent>(path);
  },
  async planProgress(code: string, layout: string, id: string, point: string, checked: boolean) {
    const path = `/unit/${code}/${layout}/${id}`;
    const pending = planWrites.get(path) ?? new Set();
    const save = req<{ checked: boolean }>(path + '/progress', put({ point, checked }));
    planWrites.set(path, pending);
    pending.add(save);
    try { return await save; }
    finally { pending.delete(save); if (!pending.size) planWrites.delete(path); }
  },
  saveUnit: (code: string, layout: string, id: string, md: string, base: number) => req<{ updated_at: number }>(`/unit/${code}/${layout}/${id}`, put({ md, base })),
  saveQuestion: (q: Question) => req<{ updated_at: number }>(`/question/${q.id}`, put({ data: q.data, unit_lecture: q.unit_lecture, unit_week: q.unit_week, base: q.updated_at })),
  async records(code: string): Promise<Records> {
    const r = await req<{ latest: Records['latest']; stars: string[] }>(`/records?course=${code}`);
    return { latest: r.latest, stars: new Set(r.stars) };
  },
  attempt: (b: { qid: string; course: string; result: Result; picked?: number[]; notes?: string }) => req<{ t: number; id: number }>('/attempt', post(b)),
  star: (qid: string, course: string, on: boolean) => req(`/star/${qid}`, put({ course, on })),
  papers: (code: string) => req<{ papers: Paper[]; mocks: MockSummary[] }>(`/papers?course=${code}`),
  startMock: (paper_id: string) => req<{ id: number; resumed?: boolean }>('/mock', post({ paper_id })),
  mock: (id: number) => req<Mock>(`/mock/${id}`),
  answerMock: (id: number, item: string, picked: number[], notes: string, advance = false) => req(`/mock/${id}/answer`, put({ item, picked, notes, advance })),
  submitMock: (id: number, self?: Record<string, string>) => req<Score>(`/mock/${id}/submit`, post({ self })),
};
