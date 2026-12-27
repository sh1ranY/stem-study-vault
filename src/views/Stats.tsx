import { checkFirst } from '../../shared/quality';
import { objective, rate } from '../scoring';
import { layoutOf } from '../App';
import { go, spread, stateOf, unitQuestions, useHub } from '../store';
import type { Course } from '../types';

const R = { ok: '做对', half: '部分会', no: '做错' } as const;

export function Stats({ course }: { course: Course }) {
  const { data, records, route, startSession } = useHub();
  const d = data[course.code], rec = records[course.code], lay = layoutOf(course, route);
  const qs = d.questions, done = qs.filter((q) => rec?.latest[q.id]);
  const graded = done.filter(q => objective(q.data));
  const current = graded.filter(q => rec?.latest[q.id].r === 'ok').length;
  const first = graded.filter(q => rec?.latest[q.id].first);
  const firstOk = first.filter(q => rec?.latest[q.id].first === 'ok').length;
  const pending = done.filter(q => checkFirst(q.data));
  const review = done.filter(q => rec?.latest[q.id].r !== 'ok' || rec?.latest[q.id].first === 'no' || rec?.latest[q.id].first === 'half')
    .sort((a, b) => rec!.latest[b.id].t - rec!.latest[a.id].t);
  const c = { ok: 0, half: 0, no: 0 };
  done.forEach((q) => c[rec!.latest[q.id].r]++);
  const wrong = qs.filter((q) => ['no', 'half'].includes(stateOf(rec, q.id)));
  const tagW: Record<string, number> = {};
  qs.forEach((q) => { const r = rec?.latest[q.id]; if (r?.w) q.data.tags.forEach((t) => (tagW[t] = (tagW[t] ?? 0) + r.w)); });
  const weak = Object.entries(tagW).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const recent = [...done].sort((a, b) => rec!.latest[b.id].t - rec!.latest[a.id].t).slice(0, 10);
  const back = { view: 'stats' as const, course: course.code };
  const day = 86400000, today = new Date().setHours(0, 0, 0, 0);
  const days = Array.from({ length: 14 }, (_, i) => today - (13 - i) * day);
  const perDay = days.map((t) => done.filter((q) => { const x = rec!.latest[q.id].t; return x >= t && x < t + day; }).length);
  const maxDay = Math.max(1, ...perDay);

  return (
    <section>
      {done.length > 0 && <div className="rev-card">
        <div className="rev-top"><div><div className="rev-label">日常练习 · 仅统计可判分客观题</div><h2>第一次做对了多少？</h2></div>
        </div>
        <div className="rev-breakdown">
          <div><small>首次答对率</small><b>{rate(firstOk,first.length)}</b>答对 {firstOk} / {first.length}</div>
          <div><small>最近答对率</small><b>{rate(current,graded.length)}</b>答对 {current} / {graded.length}</div>
          <div><small>客观题覆盖</small><b>{graded.length} / {qs.filter(q=>objective(q.data)).length}</b>按题号去重</div>
        </div>
        <p className="small muted">已做的开放自评 {done.length-graded.length-pending.length} 题、题设待核对 {pending.length} 题不计入这两项答对率。整卷模考分开统计。</p>
        {review.length>0 && <details className="rev-history"><summary>首答或最近一次未通过（含自评）（{review.length}）</summary>
          {review.map(q => <div key={q.id} className="rev-weak"><b>{!objective(q.data) && (checkFirst(q.data) ? '待核对 · ' : '自评 · ')}{q.data.title}</b><small>{rec.latest[q.id].r === 'ok' ? '已改对' : '待重做'}</small></div>)}
        </details>}
      </div>}
      <div className="tiles">
        <div className="tile"><small>已做</small><b>{done.length}<span className="of"> / {qs.length}</span></b></div>
        <div className="tile"><small>已改对（含自评）</small><b>{review.filter(q=>rec.latest[q.id].r === 'ok').length}</b></div>
        <div className="tile"><small>待复习（错或部分会）</small><b>{wrong.length}</b></div>
        <div className="tile"><small>收藏</small><b>{rec?.stars.size ?? 0}</b></div>
      </div>
      {!done.length && <div className="empty">这门课还没有作答记录。从任意一讲的「本讲题库」或题库的「随机 10 题」开始，这里就会出现各讲进度和易错知识点。</div>}
      {done.length > 0 && (
        <div className="days" aria-label="最近 14 天每天做的题数（按最近一次作答计）">
          {perDay.map((n, i) => <span key={i} title={`${new Date(days[i]).getMonth() + 1}/${new Date(days[i]).getDate()}：${n} 题`}><i style={{ height: `${(n / maxDay) * 100}%` }} /></span>)}
        </div>
      )}
      {wrong.length > 0 && <div className="actions"><button className="primary" onClick={() => startSession(course.code, wrong, '错题重练', back)}>错题重练（{wrong.length}）</button></div>}
      {weak.length > 0 && (
        <>
          <h3 className="sec">易错知识点</h3>
          <div className="weak">{weak.map(([t, w]) => (
            <button key={t} onClick={() => startSession(course.code, spread(qs.filter((q) => q.data.tags.includes(t) && stateOf(rec, q.id) !== 'ok'), 15), '易错知识点 · ' + t, back)}>
              <span>{t}</span><span className="muted">累计错 {w} 次 · 练这个</span>
            </button>
          ))}</div>
        </>
      )}
      <h3 className="sec">各{lay.id === 'lecture' ? '讲' : '周'}进度</h3>
      {lay.units.map((u) => {
        const g = unitQuestions(d, lay.id, u.id), k = { ok: 0, half: 0, no: 0 };
        let n = 0; g.forEach((q) => { const r = rec?.latest[q.id]; if (r) { n++; k[r.r]++; } });
        const t = g.length || 1;
        return (
          <button key={u.id} className="lrow" onClick={() => go({ view: 'unit', course: course.code, layout: lay.id, unit: u.id })}>
            <span className="nm">{u.label} · {u.title}</span>
            <span className="bar2"><i style={{ width: `${(k.ok / t) * 100}%`, background: 'var(--good)' }} /><i style={{ width: `${(k.half / t) * 100}%`, background: 'var(--half)' }} /><i style={{ width: `${(k.no / t) * 100}%`, background: 'var(--bad)' }} /></span>
            <span className="num">{g.length ? `${n}/${g.length}` : '无题'}</span>
          </button>
        );
      })}
      {recent.length > 0 && (
        <>
          <h3 className="sec">最近作答</h3>
          <div className="rows boxed">{recent.map((q) => (
            <button key={q.id} className="row" onClick={() => startSession(course.code, [q], '单题复看', back)}>
              <span className={'st ' + rec!.latest[q.id].r} />
              <span className="r-t"><b>{q.data.title}</b><small>{q.data.lecture}</small></span>
              <span className="r-m">{!objective(q.data) ? checkFirst(q.data) ? '待核对' : '自评' : R[rec!.latest[q.id].r]} · 共做 {rec!.latest[q.id].n} 次</span>
            </button>
          ))}</div>
        </>
      )}
    </section>
  );
}
