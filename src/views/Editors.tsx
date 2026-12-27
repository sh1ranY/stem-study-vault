import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { editing, go, needsCheck, useHub } from '../store';
import type { Course, QData, Question } from '../types';
import { render } from '../markdown';
import { unitCache } from './UnitPage';

function useDebounced<T>(v: T, ms: number) {
  const [x, setX] = useState(v);
  useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
}

// 讲义编辑：左边 Markdown，右边预览；保存时带上打开时的版本号，防止覆盖别处的修改
export function UnitEditor({ course, layoutId, unitId }: { course: Course; layoutId: string; unitId: string }) {
  const { toast } = useHub();
  const lay = course.layouts.find((l) => l.id === layoutId) ?? course.layouts[0];
  const unit = lay.units.find((u) => u.id === unitId) ?? lay.units[0];
  const key = `${course.code}:${lay.id}:${unit.id}`;
  const [base, setBase] = useState(0);
  const [md, setMd] = useState<string | null>(null);
  const [orig, setOrig] = useState('');
  const [saving, setSaving] = useState(false);
  const preview = useDebounced(md ?? '', 250);
  const html = useMemo(() => render(preview), [preview]);

  useEffect(() => {
    api.unit(course.code, lay.id, unit.id).then((r) => { setMd(r.md); setOrig(r.md); setBase(r.updated_at); });
  }, [course.code, lay.id, unit.id]);
  useEffect(() => { editing.dirty = md !== null && md !== orig; return () => { editing.dirty = false; }; }, [md, orig]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (md !== null && md !== orig) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [md, orig]);

  const back = () => go({ view: 'unit', course: course.code, layout: lay.id, unit: unit.id });
  const save = async () => {
    if (md === null) return;
    setSaving(true);
    try {
      const r = await api.saveUnit(course.code, lay.id, unit.id, md, base);
      unitCache.delete(key);
      setBase(r.updated_at); setOrig(md); toast('已保存'); back();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? '这一讲在别的设备上改过了。先复制你的改动，刷新后再合并。' : '没保存成功：' + (e as Error).message);
    } finally { setSaving(false); }
  };

  if (md === null) return <div className="empty">正在载入讲义…</div>;
  return (
    <section>
      <div className="editbar">
        <span>编辑 {course.code} {unit.label} · {unit.title}{md !== orig ? ' · 有未保存的改动' : ''}</span>
        <button onClick={() => { if (md === orig || window.confirm('放弃这次的改动？')) back(); }}>取消</button>
        <button className="primary" disabled={saving || md === orig} onClick={save}>{saving ? '保存中…' : '保存'}</button>
      </div>
      <p className="hint">支持 Markdown、表格、公式（$…$ 和 $$…$$）、提示框（&gt; [!hint]- 标题）。图片和视频链接直接粘贴网址。</p>
      <div className="editor">
        <textarea value={md} onChange={(e) => setMd(e.target.value)} spellCheck={false} aria-label="讲义 Markdown"
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } }} />
        <div className="pv doc" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </section>
  );
}

const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// 单题编辑：题干、选项、答案、解析、标签、归到哪一讲
export function QuestionEditor({ course, qid }: { course: Course; qid: string }) {
  const { data, patchQuestion, toast } = useHub();
  const q = data[course.code].by[qid];
  const [draft, setDraft] = useState<Question | null>(q ? structuredClone(q) : null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { editing.dirty = !!q && !!draft && JSON.stringify(draft) !== JSON.stringify(q); return () => { editing.dirty = false; }; }, [draft, q]);
  if (!q || !draft) return <div className="empty">没有找到这道题。</div>;
  const x = draft.data;
  const set = (p: Partial<QData>) => setDraft({ ...draft, data: { ...x, ...p } });
  const optText = (x.options ?? []).join('\n');
  const ansText = (x.answer ?? []).map((i) => L[i]).join('');
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.saveQuestion(draft);
      patchQuestion(course.code, { ...draft, updated_at: r.updated_at });
      toast('已保存'); history.back();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? '这道题在别处改过了，刷新后再改。' : '没保存成功：' + (e as Error).message);
    } finally { setSaving(false); }
  };
  const lecture = course.layouts.find((l) => l.id === 'lecture'), week = course.layouts.find((l) => l.id === 'week');

  return (
    <section className="qedit">
      <div className="editbar"><span>编辑题目 · {qid}</span><button onClick={() => history.back()}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中…' : '保存'}</button></div>
      <label>标题（目录里显示的短标题）<input value={x.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="two">
        <label>讲次标签<input value={x.lecture} onChange={(e) => set({ lecture: e.target.value })} /></label>
        <label>难度（1–5）<input type="number" min={1} max={5} value={x.difficulty} onChange={(e) => set({ difficulty: Math.min(5, Math.max(1, +e.target.value || 3)) })} /></label>
      </div>
      <div className="two">
        {lecture && <label>出现在哪一讲<select value={draft.unit_lecture ?? ''} onChange={(e) => setDraft({ ...draft, unit_lecture: e.target.value || null })}><option value="">不归入</option>{lecture.units.map((u) => <option key={u.id} value={u.id}>{u.label} · {u.title}</option>)}</select></label>}
        {week && <label>出现在哪一周<select value={draft.unit_week ?? ''} onChange={(e) => setDraft({ ...draft, unit_week: e.target.value || null })}><option value="">不归入</option>{week.units.map((u) => <option key={u.id} value={u.id}>{u.label} · {u.title}</option>)}</select></label>}
      </div>
      <label>知识点（用逗号分隔）<input value={x.tags.join('，')} onChange={(e) => set({ tags: e.target.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean) })} /></label>
      <label>题干（Markdown，英文原题）<textarea rows={8} value={x.prompt} onChange={(e) => set({ prompt: e.target.value })} /></label>
      <label>选项（一行一个；开放题留空）<textarea rows={5} value={optText} onChange={(e) => { const o = e.target.value.split('\n'); set({ options: o.some((s) => s.trim()) ? o : undefined }); }} /></label>
      <label>正确答案（字母，多选写在一起，如 BD）<input value={ansText} onChange={(e) => { const a = [...e.target.value.toUpperCase()].map((c) => L.indexOf(c)).filter((i) => i >= 0); set({ answer: a.length ? a : undefined }); }} /></label>
      <label>解析（Markdown）<textarea rows={8} value={x.solution} onChange={(e) => set({ solution: e.target.value })} /></label>
      <label>来源<input value={x.source ?? ''} onChange={(e) => set({ source: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={needsCheck(x)} onChange={(e) => set({ solutionStatus: e.target.checked ? 'conditional' : undefined })} /> 解析待核对</label>
    </section>
  );
}
