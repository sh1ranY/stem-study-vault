import { alignSection } from '../alignSection';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { go, isChoice, pct, useHub } from '../store';
import type { Course, Mock, MockSummary, Paper } from '../types';
import { Html } from './parts';
import { Images } from './Practice';
import { FillBlanks } from './FillBlanks';
import { parseBlankAnswers } from '../../shared/blanks';

const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const fmt = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function MockList({ course }: { course: Course }) {
  const { route, toast } = useHub();
  const paperId = route.view === 'mocks' ? route.paper : undefined;
  const [d, setD] = useState<{ papers: Paper[]; mocks: MockSummary[] } | null>(null);
  useEffect(() => {
    let active = true;
    api.papers(course.code).then(d => { if (active) setD(d); }).catch(e => { if (active) toast(e.message); });
    return () => { active = false; };
  }, [course.code, toast]);
  useEffect(() => {
    if (!d || !paperId) return;
    const el = document.getElementById('paper-' + paperId);
    if (el) return alignSection(el, 'center');
  }, [d, paperId]);
  if (!d) return <div className="empty">正在载入试卷…</div>;
  const start = async (p: Paper) => { const r = await api.startMock(p.id); go({ view: 'mock', course: course.code, id: r.id }); };
  return (
    <section>
      <p className="hint">作答进度会自动保存，换设备也能继续。限时卷到时交卷，每题的解析在交卷后开放。</p>
      <div className="papers">
        {d.papers.map((p) => {
          const open = d.mocks.find((m) => m.paper_id === p.id && !m.submitted_at);
          const past = d.mocks.filter((m) => m.paper_id === p.id && m.submitted_at);
          return (
            <div className={p.id === paperId ? "paper plan-paper-focus" : "paper"} id={'paper-' + p.id} key={p.id}>
              <div className="p-h"><h3>{p.title}</h3><span className="muted">{p.count} 题 · {p.minutes ? `${p.minutes} 分钟` : '不限时'}{p.navigation === 'forward' && ' · 单向作答'}</span></div>
              {p.note && <p className="muted small">{p.note}</p>}
              <div className="actions">
                <button className="primary" onClick={() => start(p)}>{open ? '继续作答' : p.minutes ? '开始计时' : '开始练习'}</button>
                {p.pdf && p.navigation !== 'forward' && <a className="btn" href={p.pdf} target="_blank" rel="noopener">原卷 PDF</a>}
              </div>
              {past.length > 0 && <div className="past">{past.map((m) => (
                <button key={m.id} className="row" onClick={() => go({ view: 'mock', course: course.code, id: m.id })}>
                  <span className="st ok" /><span className="r-t"><b>{when(m.submitted_at!)} 交卷</b><small>用时 {fmt(m.submitted_at! - m.started_at)}</small></span>
                  <span className="r-m">{(m.score ? `${m.score.got} / ${m.score.total}（${pct(m.score.got, m.score.total)}%）` : '')}</span>
                </button>
              ))}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function MockExam({ course, id }: { course: Course; id: number }) {
  const { toast, reloadCourse } = useHub();
  const [m, setM] = useState<Mock | null>(null);
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [self, setSelf] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const advanceBusy = useRef(false);
  const skew = useRef(0);
  const saveT = useRef<Record<string, number>>({});
  const pending = useRef<Record<string, { picked: number[]; notes: string }>>({});
  const saving = useRef<Promise<void>>(Promise.resolve());
  const submitBusy = useRef(false);
  const deadline = useRef(0);

  const load = useCallback(() => api.mock(id).then((x) => { skew.current = x.now - Date.now(); deadline.current = x.deadline; setM(x); setSelf(Object.fromEntries(Object.entries(x.score?.per ?? {}).filter(([, v]) => v !== 'pending'))); }).catch((e) => toast(e.message)), [id, toast]);
  useEffect(() => { load(); }, [load]);
  const saveAnswer = useCallback((qid: string) => {
    clearTimeout(saveT.current[qid]);
    const answer = pending.current[qid];
    if (!answer) return saving.current;
    const task = saving.current.then(async () => {
      if (pending.current[qid] !== answer) return;
      await api.answerMock(id, qid, answer.picked, answer.notes);
      if (pending.current[qid] === answer) delete pending.current[qid];
    });
    // Serialize writes: the server stores all answers in one JSON object.
    saving.current = task.catch(() => {});
    return task;
  }, [id]);
  const submit = useCallback(async (s?: Record<string, string>) => {
    if (submitBusy.current) return;
    submitBusy.current = true; setSubmitting(true);
    try {
      Object.values(saveT.current).forEach(clearTimeout);
      await saving.current;
      try {
        for (const qid of Object.keys(pending.current)) await saveAnswer(qid);
      } catch (e) {
        if (!deadline.current || Date.now() + skew.current < deadline.current) throw e;
        toast('部分答案未存上，将按已保存的答案交卷。');
      }
      await api.submitMock(id, s); await load(); reloadCourse(course.code); setConfirm(false); window.scrollTo(0, 0);
    } catch (e) { toast((e as Error).message); }
    finally { submitBusy.current = false; setSubmitting(false); }
  }, [id, load, toast, reloadCourse, course.code, saveAnswer]);

  const live = !!m && !m.submitted_at;
  useEffect(() => {
    if (!live || !m?.deadline) return;
    const tick = () => { const l = m!.deadline - (Date.now() + skew.current); setLeft(l); if (l <= 0) submit(); };
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, [live, m, submit]);

  if (!m) return <div className="empty">正在载入…</div>;
  const items = m.paper.items;
  const forward = live && m.paper.navigation === 'forward';
  const index = forward ? m.position : i;
  const it = items[forward ? 0 : i];
  if (!it) return <div className="empty">这套卷暂时没有可显示的题目。</div>;
  const busy = submitting || advancing;
  const ans = m.answers[it.id] ?? {};
  const answered = (k: string) => {
    const a = m.answers[k], item = items.find((x) => x.id === k);
    if (item?.blanks?.length) {
      const values = parseBlankAnswers(a?.notes);
      return item.blanks.every((b) => values[b.id] !== undefined && values[b.id] < b.options.length);
    }
    return !!(a && ((a.picked && a.picked.length) || (a.notes && a.notes.trim())));
  };
  const setAns = (picked: number[], notes: string) => {
    if (submitBusy.current || advanceBusy.current) return;
    setM({ ...m, answers: { ...m.answers, [it.id]: { picked, notes } } });
    pending.current[it.id] = { picked, notes };
    clearTimeout(saveT.current[it.id]);
    saveT.current[it.id] = window.setTimeout(() => saveAnswer(it.id).catch((e) => toast('答案没存上：' + e.message)), 400);
  };
  const advance = async () => {
    if (advanceBusy.current || submitBusy.current) return;
    advanceBusy.current = true; setAdvancing(true);
    clearTimeout(saveT.current[it.id]);
    try {
      await saving.current;
      await api.answerMock(id, it.id, ans.picked ?? [], ans.notes ?? '', true);
      delete pending.current[it.id];
      await load(); window.scrollTo(0, 0);
    } catch (e) {
      toast((e as Error).message);
      // A second device may already have locked this answer.
      await load();
    } finally { advanceBusy.current = false; setAdvancing(false); }
  };
  const choice = isChoice(it) || !!it.options?.length, multi = it.multiple || (it.answer?.length ?? 0) > 1;
  const fill = !!it.blanks?.length;
  const per = m.score?.per ?? {};

  return (
    <section>
      <div className="mockbar">
        <button className="icon" onClick={() => go({ view: 'mocks', course: course.code })}>← 整卷列表</button>
        <b>{m.paper.title}</b>
        <span className="sp" />
        {live ? (m.deadline ? <span className={'timer' + (left < 5 * 60000 ? ' warn' : '')} aria-live="polite">剩余 {fmt(left)}</span> : <span className="muted">不限时</span>)
          : <span className="score">{m.score?.got} / {m.score?.total} 分{m.score && m.score.total ? `（${pct(m.score.got, m.score.total)}%）` : ''}</span>}
        {live && !forward && <button className="primary" disabled={busy} onClick={() => setConfirm(true)}>{submitting ? '正在交卷…' : '交卷'}</button>}
        {m.paper.pdf && <a className="btn" href={m.paper.pdf} target="_blank" rel="noopener">原卷</a>}
        {!live && m.paper.solution_pdf && <a className="btn" href={m.paper.solution_pdf} target="_blank" rel="noopener">答案 PDF</a>}
      </div>
      {confirm && (
        <div className="confirm" role="alertdialog" aria-label="确认交卷">
          <p>{forward ? '已完成全部题目。' : `还有 ${items.filter((x) => !answered(x.id)).length} 题没作答。`}交卷后即可查看得分和逐题解析。</p>
          <div className="actions"><button disabled={submitting} onClick={() => setConfirm(false)}>继续作答</button><button className="primary" disabled={submitting} onClick={() => submit()}>确认交卷</button></div>
        </div>
      )}
      {forward ? <p className="hint" aria-live="polite">第 {index + 1} / {m.paper.count} 题 · 确认后本题答案将锁定。</p> : <div className="qnav" aria-label="题号">
        {items.map((x, j) => {
          const r = per[x.id];
          const c = live ? (answered(x.id) ? 'done' : '') : r === 'ok' ? 'ok' : r === 'no' ? 'no' : r === 'half' ? 'half' : 'pend';
          return <button key={x.id} className={'qn ' + c + (j === i ? ' cur' : '')} onClick={() => setI(j)}>{x.label?.replace(/^Q/, '') ?? j + 1}</button>;
        })}
      </div>}
      <div className="qcard">
        <div className="qmeta"><span className="tag">{it.label ?? `第 ${index + 1} 题`}</span>{it.marks ? <span className="tag">{it.marks} 分</span> : null}{it.tags?.map((t) => <span className="tag" key={t}>{t}</span>)}</div>
        {fill ? <FillBlanks prompt={it.prompt} blanks={it.blanks!} notes={ans.notes} disabled={!live || busy} showFeedback={!live}
          onChange={(notes) => setAns([], notes)} /> : <Html md={it.prompt} />}
        <Images list={it.images} alt="题图" />
        {choice ? (
          <div className="opts">{it.options!.map((o, j) => {
            const picked = (ans.picked ?? []).includes(j);
            let c = picked ? 'sel' : '';
            if (!live && it.answer ) c = it.answer.includes(j) ? 'right' : picked ? 'wrong' : '';
            return <button key={j} className={'opt ' + c} disabled={!live || busy} onClick={() => setAns(multi ? (picked ? (ans.picked ?? []).filter((k) => k !== j) : [...(ans.picked ?? []), j]) : [j], ans.notes ?? '')}><span className="k">{L[j]}</span><Html md={o} inline className="ot" /></button>;
          })}</div>
        ) : !fill && (
          <textarea className="notes tall" value={ans.notes ?? ''} disabled={!live || busy} onChange={(e) => setAns([], e.target.value)} placeholder="写下答案和关键步骤（会自动保存）" aria-label="我的作答" />
        )}
        {!live && (
          <div className="sol">
            {it.options && it.answer && <p><b>你的答案</b>　{ans.picked?.map(k => L[k]).join('、') || '未作答'}　 <b>正确答案</b>　{it.answer.map(k => L[k]).join('、')}</p>}
            <div className="lbl">解析</div>
            {it.solution ? <Html md={it.solution} /> : <p className="muted">这题没有逐题解析，对照答案 PDF。</p>}
            <Images list={it.solutionImages} alt="解析图" />
            {!(it.options && it.answer) && !it.blanks?.some((b) => Number.isInteger(b.answer)) && (
              <div className="self">
                <span className="muted">自评：</span>
                {(['ok', 'half', 'no'] as const).map((r) => <button key={r} className={r + (self[it.id] === r ? ' on' : '')} onClick={() => setSelf({ ...self, [it.id]: r })}>{{ ok: '做对', half: '部分对', no: '没做对' }[r]}</button>)}
              </div>
            )}
          </div>
        )}
        <div className="actions">
          <span className="sp" />
          {forward && (index < m.paper.count - 1 ? <button className="primary" disabled={busy || !answered(it.id)} onClick={advance}>{advancing ? '正在保存…' : '确认答案并进入下一题'}</button> : <button className="primary" disabled={busy || !answered(it.id)} onClick={() => setConfirm(true)}>完成并交卷</button>)}
          {!forward && i > 0 && <button onClick={() => setI(i - 1)}>上一题</button>}
          {!forward && i < items.length - 1 && <button className="primary" onClick={() => { setI(i + 1); window.scrollTo(0, 0); }}>下一题</button>}
        </div>
      </div>
      {!live && Object.values(per).some((v) => v === 'pending') && (
        <div className="next"><p>开放题自评完了，点这里把它们计入成绩和学习数据。</p><button className="primary" onClick={() => submit(self)}>更新成绩</button></div>
      )}
    </section>
  );
}
