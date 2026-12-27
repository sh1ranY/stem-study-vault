import { useEffect, useRef, useState } from 'react';
import type { Route } from '../types';
import { go, hashOf } from '../store';
import { alignSection } from '../alignSection';

type Line = { heading: HTMLElement; name: string; exercise: boolean; minor: boolean; key?: string; parent: string };
type Back = Extract<Route, { view: 'unit' }>;

function scanArticle(plan: boolean) {
  const selector = plan
    ? 'article > .doc :is(h2,h3), .plan-group > summary > h3, .plan-point > summary > h4'
    : '#u-doc :is(h1,h2,h3,h4,h5,h6), #u-bank > summary > h2';
  let parent = '';
  const rows: Line[] = [];
  for (const heading of document.querySelectorAll<HTMLElement>(selector)) {
    const name = heading.textContent?.trim();
    if (!name) continue;
    const exercise = !!heading.closest('.inline-bank, #u-bank');
    const key = heading.closest('.plan-point')?.id.replace(/^plan-point-/, '');
    const minor = !!key || (!exercise && !heading.closest('.plan-group') && (heading.tagName > 'H2' || !!heading.closest('details')));
    if (!minor && !exercise) parent = name;
    rows.push({ heading, name, exercise, minor, key, parent });
  }
  return rows;
}

// 从已经渲染的同一份正文取目录，标题中的行内代码、中文标点和折叠内容都按屏幕上的文字定位。
export function LectureIndex({ back, plan = false }: { back: Back; plan?: boolean }) {
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState('');
  const [exercises, setExercises] = useState(false);
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const check = () => setFloating(window.scrollY > 560);
    check(); window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, []);
  const show = () => {
    setSearch(''); setExercises(false); setLines(scanArticle(plan));
    modal.current?.showModal(); input.current?.focus({ preventScroll: true });
    modal.current?.querySelector('.rev-outline-items')?.scrollTo(0, 0);
  };
  const jump = (row: Line) => {
    modal.current?.close();
    const multi = lines.filter(l => l.name === row.name).length > 1;
    const link = { ...back, section: plan ? row.key : row.name };
    if (link.section && !multi && hashOf(link) !== location.hash) { go(link); return; }
    for (let d = row.heading.parentElement; d; d = d.parentElement) {
      if (d instanceof HTMLDetailsElement) d.open = true;
    }
    alignSection(row.heading);
  };
  const filter = search.trim().toLocaleLowerCase();
  const shown = lines.filter(l => filter ? l.name.toLocaleLowerCase().includes(filter) : l.exercise === exercises);
  const index = <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true"><path d="M6 4h12M6 10h12M6 16h12M1.5 4H2M1.5 10H2M1.5 16H2"/></svg>;
  return <>
    <button className="rev-index-open" onClick={show} aria-haspopup="dialog">{index}本讲目录</button>
    {floating && <button className="rev-index-float" onClick={show} aria-label="打开本讲目录" title="本讲目录">{index}目录</button>}
    <dialog ref={modal} className="rev-outline" aria-label="本讲目录" onClick={e => { if (e.target === e.currentTarget) modal.current?.close(); }}>
      <div>
        <header><b>{back.unit} · 本讲目录</b><button onClick={() => modal.current?.close()} aria-label="关闭目录">关闭</button></header>
        <input ref={input} type="search" aria-label="搜索小节或练习" placeholder={plan ? '搜索知识点' : '搜索本讲标题或随堂题组'} value={search}
          onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && shown.length) { e.preventDefault(); jump(shown[0]); } }}/>
        {!plan && !filter && <div className="rev-switch">{[false, true].map(ex => <button key={String(ex)} aria-pressed={ex === exercises} onClick={() => {
          setExercises(ex); modal.current?.querySelector('.rev-outline-items')?.scrollTo(0,0);
        }}>{ex ? '题组与题库' : '讲义小节'} · {lines.filter(l => l.exercise === ex).length}</button>)}</div>}
        <div className="rev-outline-items">
          {shown.map((l, i) => <button key={i} className={l.minor ? 'sub' : ''} onClick={() => jump(l)}>
            <span>{l.exercise ? '练' : l.minor ? '↳' : '§'}</span><span>{l.name}{filter && l.minor && <small>{l.parent}</small>}</span>
          </button>)}
          {!shown.length && <p className="hint">没有匹配的标题，可换用中文或英文关键词。</p>}
        </div>
      </div>
    </dialog>
  </>;
}
