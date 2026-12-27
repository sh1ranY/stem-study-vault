import { useCallback, useEffect, useRef, useState } from 'react';
import { layoutOf } from '../App';
import { editing, hashOf, parseHash, prefs, useHub, type Session } from '../store';
import type { Course, Route } from '../types';

// 标签页：像 Obsidian 一样同时开几个页面。
// 地址栏的 # 永远是当前标签的页面；每个标签各自记住页面、滚动位置和做到一半的那组题。
type Tab = { id: string; hash: string; scroll: number; session?: Session | null };

const OPEN = 'hub-open-tab';
const newId = () => Math.random().toString(36).slice(2, 9);
const here = () => location.hash || '#/';

// 别处调用：在新标签里打开（默认在后台打开，不切走当前页面）
export function openInNewTab(r: Route, focus = false) {
  window.dispatchEvent(new CustomEvent(OPEN, { detail: { hash: hashOf(r), focus } }));
}
// 侧栏、顶部按钮用：Cmd/Ctrl + 点击、鼠标中键 → 新标签；普通点击 → 当前标签
export function wantsNewTab(e: React.MouseEvent) { return e.metaKey || e.ctrlKey || e.button === 1; }

function titleOf(hash: string, courses: Course[], session: Session | null | undefined): string {
  const r = parseHash(hash, prefs.get('course', ''));
  const c = courses.find((x) => x.code === r.course);
  if (!c) return r.course || '学习台';
  switch (r.view) {
    case 'unit': case 'edit': {
      const lay = layoutOf(c, r);
      const uid = r.unit ?? prefs.get(`unit-${c.code}-${lay.id}`, lay.units[0]?.id);
      const u = lay.units.find((x) => x.id === uid);
      const t = u?.kind === 'overview' ? `${c.code} ${u.label}` : u ? `${u.id} ${u.title}` : c.code;
      return r.view === 'edit' ? `编辑 · ${t}` : t;
    }
    case 'bank': return `${c.code} 题库`;
    case 'stats': return `${c.code} 学习数据`;
    case 'mocks': return `${c.code} 整卷模考`;
    case 'mock': return `${c.code} 模考进行中`;
    case 'practice': return session?.label ? `做题 · ${session.label}` : `${c.code} 做题`;
    case 'qedit': return `编辑题目 · ${r.qid}`;
  }
}

export function Tabs() {
  const { courses, route, session, setSession } = useHub();
  const [tabs, setTabs] = useState<Tab[]>(() => {
    const saved = prefs.get<Tab[]>('tabs', []);
    return saved.length ? saved : [{ id: newId(), hash: here(), scroll: 0 }];
  });
  const [active, setActive] = useState<string>(() => {
    const a = prefs.get<string>('tab-active', '');
    return tabs.some((t) => t.id === a) ? a : tabs[0].id;
  });
  const [list, setList] = useState(false);
  const pendingScroll = useRef<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  // 打开网站时，地址栏里的页面就是当前标签的页面
  const cur = tabs.find((t) => t.id === active) ?? tabs[0];
  useEffect(() => {
    if (cur.hash !== here()) setTabs((ts) => ts.map((t) => (t.id === cur.id ? { ...t, hash: here() } : t)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 在当前标签里跳转：更新这个标签记住的页面
  useEffect(() => {
    const h = here();
    setTabs((ts) => ts.map((t) => (t.id === active && t.hash !== h ? { ...t, hash: h } : t)));
  }, [route, active]);

  // 切回某个标签后恢复它的滚动位置（页面内容可能还在载入，多试几次）
  useEffect(() => {
    const y = pendingScroll.current;
    if (y == null) return;
    pendingScroll.current = null;
    let n = 0;
    const tick = () => { window.scrollTo(0, y); if (Math.abs(window.scrollY - y) > 2 && n++ < 30) setTimeout(tick, 60); };
    setTimeout(tick, 30);
  }, [route, active]);

  useEffect(() => { prefs.set('tabs', tabs); prefs.set('tab-active', active); }, [tabs, active]);
  // 标签栏只横向滚动，否则会把刚定位好的小节带回页首。
  useEffect(() => {
    const strip = bar.current, tab = strip?.querySelector<HTMLElement>('.tab.on');
    if (!strip || !tab) return;
    const a = strip.getBoundingClientRect(), b = tab.getBoundingClientRect();
    strip.scrollLeft += b.left < a.left ? b.left - a.left : b.right > a.right ? b.right - a.right : 0;
  }, [active]);

  const leaveOk = () => !editing.dirty || confirm('这个编辑页有没保存的改动，离开会丢掉。继续吗？');

  // 离开当前标签前，把它的滚动位置和做题进度存进标签
  const stash = useCallback((ts: Tab[]) => ts.map((t) => (t.id === active ? { ...t, hash: here(), scroll: window.scrollY, session } : t)), [active, session]);

  const activate = (id: string, ts: Tab[] = tabs) => {
    const target = ts.find((t) => t.id === id);
    if (!target) return;
    setList(false);
    if (id === active && ts === tabs) return;
    const dest = parseHash(target.hash, prefs.get('course', ''));
    pendingScroll.current = dest.view === 'unit' && dest.section && target.scroll === 0 ? null : target.scroll;
    setActive(id);
    setSession(target.session ?? null);
    if (target.hash !== here()) location.replace(target.hash); // replace：切标签不占浏览器的"后退"
    else { const y = target.scroll; setTimeout(() => window.scrollTo(0, y), 30); }
  };

  const switchTo = (id: string) => {
    if (id === active || !leaveOk()) return setList(false);
    const ts = stash(tabs);
    setTabs(ts);
    activate(id, ts);
  };

  // 连续在后台打开几个，按打开顺序排在当前标签后面（和浏览器一样）
  const opener = useRef<{ from: string; last: string } | null>(null);
  const open = useCallback((hash: string, focus: boolean) => {
    if (focus && !leaveOk()) return;
    const t: Tab = { id: newId(), hash, scroll: 0 };
    const after = !focus && opener.current?.from === active ? opener.current.last : active;
    opener.current = focus ? null : { from: active, last: t.id };
    setTabs((old) => {
      const ts = focus ? stash(old) : old;
      let i = ts.findIndex((x) => x.id === after);
      if (i < 0) i = ts.findIndex((x) => x.id === active);
      return [...ts.slice(0, i + 1), t, ...ts.slice(i + 1)];
    });
    if (focus) {
      const dest = parseHash(hash, prefs.get('course', ''));
      pendingScroll.current = dest.view === 'unit' && dest.section ? null : 0;
      setActive(t.id);
      setSession(null);
      if (hash !== here()) location.replace(hash);
    }
  }, [active, stash, setSession]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ hash: string; focus: boolean }>).detail; open(d.hash, d.focus); };
    window.addEventListener(OPEN, on);
    return () => window.removeEventListener(OPEN, on);
  }, [open]);

  const close = (id: string) => {
    if (tabs.length === 1) return;
    if (id === active && !leaveOk()) return;
    const i = tabs.findIndex((t) => t.id === id);
    const ts = tabs.filter((t) => t.id !== id);
    setTabs(ts);
    if (id === active) activate(ts[Math.min(i, ts.length - 1)].id, ts);
  };

  const label = (t: Tab) => titleOf(t.id === active ? here() : t.hash, courses, t.id === active ? session : t.session);

  return (
    <div className="tabs-wrap">
      <div className="tabs" role="tablist" ref={bar}>
        {tabs.map((t) => (
          <div key={t.id} role="tab" aria-selected={t.id === active} className={'tab' + (t.id === active ? ' on' : '')} title={label(t)}
            onClick={() => switchTo(t.id)}
            onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
            onAuxClick={(e) => { if (e.button === 1) close(t.id); }}>
            <span className="t">{label(t)}</span>
            {tabs.length > 1 && <button className="x" aria-label="关闭标签" onClick={(e) => { e.stopPropagation(); close(t.id); }}>×</button>}
          </div>
        ))}
      </div>
      <button className="tab-btn" aria-label="新标签（复制当前页面）" title="新标签（复制当前页面）" onClick={() => open(here(), true)}>＋</button>
      <div className="tab-list">
        <button className="tab-btn" aria-label="全部标签" aria-expanded={list} onClick={() => setList(!list)}>⌄</button>
        {list && (
          <div className="tab-menu" role="menu">
            {tabs.map((t) => (
              <button key={t.id} role="menuitem" className={t.id === active ? 'on' : ''} onClick={() => switchTo(t.id)}>{label(t)}</button>
            ))}
            <p className="hint">Cmd/Ctrl + 点击目录或顶部按钮：在新标签打开；中键点标签：关闭。</p>
          </div>
        )}
      </div>
    </div>
  );
}
