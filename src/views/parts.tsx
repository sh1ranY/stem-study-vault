import { useMemo } from 'react';
import { isChoice, stateOf } from '../store';
import type { Question, Records } from '../types';
import { enableTasks, render, renderInline } from '../markdown';

// tasks：讲义页传入，勾选框可点；参数是第几个框、勾上还是取消、这个框本身
type TaskFn = (n: number, on: boolean, box: HTMLInputElement) => void;
export function Html({ md, inline, className, tasks }: { md: string; inline?: boolean; className?: string; tasks?: TaskFn }) {
  const live = !!tasks;
  const html = useMemo(() => { const h = inline ? renderInline(md) : render(md); return live ? enableTasks(h) : h; }, [md, inline, live]);
  const onClick = tasks && ((e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement) || box.type !== 'checkbox') return;
    tasks([...e.currentTarget.querySelectorAll('input[type="checkbox"]')].indexOf(box), box.checked, box);
  });
  return <div className={className ?? 'doc'} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function ProgressBar({ qs, rec }: { qs: Question[]; rec?: Records }) {
  const c = { ok: 0, half: 0, no: 0 };
  qs.forEach((q) => { const s = stateOf(rec, q.id); if (s in c) c[s as keyof typeof c]++; });
  const n = qs.length || 1;
  return (
    <span className="g-bar" aria-label={`做对 ${c.ok}，部分会 ${c.half}，做错 ${c.no}，共 ${qs.length}`}>
      <i className="ok" style={{ width: `${(c.ok / n) * 100}%` }} /><i className="half" style={{ width: `${(c.half / n) * 100}%` }} /><i className="no" style={{ width: `${(c.no / n) * 100}%` }} />
    </span>
  );
}

// mark：引用列表里的编号（如 ①05），显示在标题前
export function QRow({ q, rec, onOpen, extra, mark }: { q: Question; rec?: Records; onOpen: () => void; extra?: string; mark?: string }) {
  const d = q.data;
  return (
    <button className="row" onClick={onOpen}>
      <span className={'st ' + stateOf(rec, q.id)} />
      <span className="r-t"><b>{mark && <span className="mk">{mark}</span>}{d.title}</b><small>{d.tags.join(' · ')}{extra ? ' · ' + extra : ''}</small></span>
      <span className="r-m">
        {rec?.stars.has(q.id) && <span className="star" aria-label="已收藏">★</span>}
        {d.images?.length ? <span>图</span> : null}
        <span>{d.blanks?.length ? '填空' : isChoice(d) ? (d.answer!.length > 1 ? '多选' : '选择') : '开放'}</span>
        <span className="dots" aria-label={`难度 ${d.difficulty}`}>{'●'.repeat(d.difficulty)}</span>
      </span>
    </button>
  );
}

export function summarize(qs: Question[], rec?: Records) {
  const done = qs.filter((q) => rec?.latest[q.id]).length;
  const ok = qs.filter((q) => stateOf(rec, q.id) === 'ok').length;
  return { done, ok, notOk: qs.length - ok };
}
