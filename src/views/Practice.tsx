import { objective } from '../scoring';
import { go, isChoice, needsCheck, useHub } from '../store';
import type { Course, QData, Result } from '../types';
import { esc } from '../markdown';
import { Html } from './parts';
import { FillBlanks } from './FillBlanks';
import { gradeBlanks, parseBlankAnswers } from '../../shared/blanks';

const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const VERDICT: Record<Result, string> = { ok: '答对了', no: '答错了', half: '标记为部分会' };

export function copyForClaude(course: string, q: QData, id: string, mine: string, toast: (t: string) => void) {
  const opts = q.options ? '\n\n' + q.options.map((o, j) => `${L[j]}. ${o}`).join('\n') : '';
  const blanks = q.blanks ? '\n\n' + q.blanks.map((b, j) => `[${j + 1}] ${b.options.join('; ')}`).join('\n') : '';
  const prompt = q.prompt.replace(/\{\{blank:([a-zA-Z0-9_-]+)\}\}/g, (_, bid) => `[${(q.blanks?.findIndex((b) => b.id === bid) ?? -1) + 1}]`);
  const text = `${course} ${q.lecture}：${q.title}（${id}）\n\n${prompt}${opts}${blanks}\n\n我的答案：${mine}\n请用中文讲清楚这道题，保留英文术语。`;
  const fallback = () => {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制，粘贴给 Claude 即可'); } catch { toast('复制失败，请手动选择文字'); }
    ta.remove();
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast('已复制，粘贴给 Claude 即可'), fallback); else fallback();
}

export function Images({ list, alt }: { list?: string[]; alt: string }) {
  return <>{(list ?? []).map((s) => <img key={s} className="qimg" src={s} alt={alt} loading="lazy" />)}</>;
}

export function Practice({ course }: { course: Course }) {
  const { session: s, setSession, data, records, attempt, toggleStar, toast } = useHub();
  const d = data[course.code], rec = records[course.code];
  if (!s || s.course !== course.code) return <div className="empty">没有正在做的题。去「讲次」或「题库」挑一组开始吧。</div>;
  const backName = s.backLabel ?? (s.back.view === 'unit' ? '回到这一讲' : s.back.view === 'stats' ? '回到学习数据' : '回到题库');
  const upd = (p: Partial<typeof s>) => setSession({ ...s, ...p });
  const n = s.ids.length;
  const advance = () => { upd({ i: s.i + 1 }); window.scrollTo(0, 0); };

  if (s.i >= n) {
    const graded = s.ids.filter(id => d.by[id] && objective(d.by[id].data));
    const scored = graded.filter(id => s.done[id]);
    const got = scored.filter(id => s.done[id] === 'ok').length;
    const rs = s.ids.map((id) => s.done[id]);
    const ok = rs.filter((r) => r === 'ok').length, half = rs.filter((r) => r === 'half').length, no = rs.filter((r) => r === 'no').length;
    return (
      <div className="summary">
        <p className="muted">{s.label}</p>
        <>
          <div className="big">{scored.length ? got + ' / ' + scored.length : '暂无有效分数'}</div>
          <p>已答客观题答对 {got} · 未全对 {scored.length-got} · 客观题跳过 {graded.length-scored.length}</p>
          <p className="muted">本组完成 {ok+half+no} / {n} 题，自评和待核对题不计入客观分数。</p>
        </>
        <div className="actions center">
          {no + half > 0 && <button onClick={() => setSession({ ...s, ids: s.ids.filter((id) => s.done[id] !== 'ok'), i: 0, label: s.label + ' · 重做', pick: {}, done: {}, notes: {}, shown: {} })}>重做这组没做对的</button>}
          <button className="primary" onClick={() => go(s.back)}>{backName}</button>
        </div>
      </div>
    );
  }

  const q = d.by[s.ids[s.i]];
  // 从期末复习单元进来时，显示这道题在复习列表里的编号（如 ①05）和那一页给这道题写的提示
  const ref = q && s.back.view === 'unit' && s.back.layout && s.back.unit
    ? d.units[`${s.back.layout}:${s.back.unit}`]?.refs?.items.find((r) => r.q === q.id) : undefined;
  const mark = ref?.label;
  if (!q) return <div className="empty">这道题找不到了，可能已被删除。<button onClick={() => upd({ i: s.i + 1 })}>跳过</button></div>;
  const x = q.data, choice = isChoice(x), multi = choice && x.answer!.length > 1;
  const flagged = needsCheck(x);
  const fill = !!x.blanks?.length, auto = choice || !!x.blanks?.some((b) => Number.isInteger(b.answer));
  const blankAnswers = parseBlankAnswers(s.notes[q.id]);
  const done = s.done[q.id], pick = s.pick[q.id] ?? [], showSol = !!s.shown[q.id] || (!!done && !s.questionFirst);
  const showDetails = !s.questionFirst || showSol;

  const grade = (r: Result) => {
    if (done) return;
    upd({ done: { ...s.done, [q.id]: r } });
    void attempt(course.code, q, r, choice ? pick : undefined, s.notes[q.id]);
  };
  const check = () => {
    if (fill) {
      const scored = x.blanks!.filter((b) => Number.isInteger(b.answer));
      if (scored.some((b) => blankAnswers[b.id] === undefined)) return toast('请先完成所有可判分的空');
      const result = gradeBlanks(x.blanks!, blankAnswers);
      if (result) grade(result);
      return;
    }
    if (!pick.length) return toast('先选一个答案');
    grade([...pick].sort().join() === [...x.answer!].sort().join() ? 'ok' : 'no');
  };
  const choose = (j: number) => {
    if (done) return;
    upd({ pick: { ...s.pick, [q.id]: multi ? (pick.includes(j) ? pick.filter((k) => k !== j) : [...pick, j]) : [j] } });
  };
  const mine = fill ? x.blanks!.map((b, j) => `[${j + 1}] ${b.options[blankAnswers[b.id]] ?? '未选择'}`).join('; ') : choice ? (pick.length ? pick.map((i) => L[i]).join('') : '还没选') + (done ? `（${flagged ? '参考答案' : '正确答案'} ${x.answer!.map((i) => L[i]).join('')}）` : '') : s.notes[q.id] || '还没写';

  return (
    <section>
      <div className="qhead"><span className="lbl">{s.label} · 第 {s.i + 1} / {n} 题{mark ? ` · ${mark}` : ''}</span><button className="icon" onClick={() => go(s.back)}>{backName}</button></div>
      <div className="prog"><i style={{ width: `${(s.i / n) * 100}%` }} /></div>
      <div className="qcard">
        <div className="qmeta">
          <span className="tag">{x.lecture.split(' · ')[0]}</span>
          {showDetails && x.tags.map((t) => <span className="tag" key={t}>{t}</span>)}
          <span className="tag">{fill ? '下拉填空' : choice ? (multi ? '多选' : '单选') : '开放题'}</span>
          <span className="tag">难度 {x.difficulty}</span>
          {needsCheck(x) && <span className="tag warn">{x.solutionStatus === 'pending' ? '待补解析' : '解析待核对'}</span>}
        </div>
        <h2 className="qtitle">{showDetails ? x.title : s.questionFirst === 'set' ? `练习题 ${s.i + 1}` : s.label}</h2>
        {ref?.note && <Html md={ref.note} className="doc refnote" />}
        {fill ? <FillBlanks prompt={x.prompt} blanks={x.blanks!} notes={s.notes[q.id]} disabled={!!done} showFeedback={showSol}
          onChange={(notes) => upd({ notes: { ...s.notes, [q.id]: notes } })} /> : <Html md={x.prompt} />}
        <Images list={x.images} alt="题图" />
        {choice ? (
          <div className="opts" role={multi ? 'group' : 'radiogroup'}>
            {x.options!.map((o, j) => {
              let c = '';
              if (done && showDetails && !flagged) { if (x.answer!.includes(j)) c = 'right'; else if (pick.includes(j)) c = 'wrong'; } else if (pick.includes(j)) c = 'sel';
              return <button key={j} className={'opt ' + c} disabled={!!done} onClick={() => choose(j)} aria-pressed={pick.includes(j)}><span className="k">{L[j]}</span><Html md={o} inline className="ot" /></button>;
            })}
          </div>
        ) : !fill && (
          <textarea className="notes" disabled={!!done} value={s.notes[q.id] ?? ''} onChange={(e) => upd({ notes: { ...s.notes, [q.id]: e.target.value } })} placeholder="先写下你的思路或答案（可选），再看解析" aria-label="我的作答" />
        )}
        <div className="actions">
          {done ? <span className={'verdict ' + done}>{flagged ? '已记录，题目待核对' : !auto ? '已记录自评' : VERDICT[done]}{!flagged && done === 'no' && choice && showDetails ? `，正确答案是 ${x.answer!.map((i) => L[i]).join('')}` : ''}</span>
            : auto ? <><span className="verdict" /><button className="primary" onClick={check}>提交</button></>
            : !showSol ? <><span className="verdict" /><button className="primary" onClick={() => upd({ shown: { ...s.shown, [q.id]: true } })}>看解析</button></>
            : <span className="verdict muted">对照解析，你做得怎么样？</span>}
        </div>
        {(s.questionFirst === true || (s.questionFirst === 'set' && done && !showSol)) && <div className="actions discovery-actions">
          {s.questionFirst === true && s.back.view === 'unit' && <button onClick={() => {
            if (s.back.view === 'unit') go({ ...s.back, stage: 'help' });
          }}>我卡住了，找原因</button>}
          {done && !showSol && <button onClick={() => upd({ shown: { ...s.shown, [q.id]: true } })}>查看本题答案与解析</button>}
          {done && s.questionFirst === true && <button className="primary" onClick={() => go(s.back)}>回到本知识点</button>}
        </div>}
        {!auto && showSol && !done && (
          <div className="self"><button className="ok" onClick={() => grade('ok')}>会了</button><button className="half" onClick={() => grade('half')}>部分会</button><button className="no" onClick={() => grade('no')}>不会</button></div>
        )}
        {showSol && flagged && <p className="rev-alert">这道题的条件或题源尚待核对，解析仅供参考，不计入客观题答对率。</p>}
        {showSol && <div className="sol"><div className="lbl">解析</div><Html md={x.solution} /><Images list={x.solutionImages} alt="解析图" /></div>}
        <div className="actions">
          <button className={'star-b' + (rec?.stars.has(q.id) ? ' on' : '')} onClick={() => toggleStar(course.code, q.id)}>{rec?.stars.has(q.id) ? '已收藏' : '收藏'}</button>
          {showDetails && <>
            <button onClick={() => copyForClaude(course.code, x, q.id, mine, toast)}>复制给 Claude</button>
            <button onClick={() => go({ view: 'qedit', course: course.code, qid: q.id })}>编辑这道题</button>
          </>}
          <span className="sp" />
          {s.i > 0 && <button onClick={() => upd({ i: s.i - 1 })}>上一题</button>}
          {(s.questionFirst !== true || s.i < n - 1) && <button className={done ? 'primary' : ''} onClick={advance}>{s.i === n - 1 ? '看结果' : done ? '下一题' : '跳过'}</button>}
        </div>
        <div className="src">{showDetails && <>来源：{x.source} · </>} <span dangerouslySetInnerHTML={{ __html: esc(q.id) }} /></div>
      </div>
    </section>
  );
}
