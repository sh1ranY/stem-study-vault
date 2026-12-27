import { useEffect, useState } from 'react';
import { api } from './api';
import { go, prefs, unitQuestions, useHub } from './store';
import type { Course, Route } from './types';
import { UnitPage } from './views/UnitPage';
import { Bank } from './views/Bank';
import { Stats } from './views/Stats';
import { Practice } from './views/Practice';
import { UnitEditor, QuestionEditor } from './views/Editors';
import { MockList, MockExam } from './views/Mocks';
import { Tabs, openInNewTab, wantsNewTab } from './views/Tabs';

// 普通点击在当前标签跳转；Cmd/Ctrl + 点击、中键在新标签打开
const nav = (r: Route) => ({
  onClick: (e: React.MouseEvent) => (wantsNewTab(e) ? openInNewTab(r) : go(r)),
  onAuxClick: (e: React.MouseEvent) => { if (e.button === 1) openInNewTab(r); },
  onMouseDown: (e: React.MouseEvent) => { if (e.button === 1) e.preventDefault(); },
});

// 只有课程概览时不展示空题库。加入讲次、题目或整卷后自动使用常规导航。
const overviewOnly = (c: Course) => !c.count && !c.papers && c.layouts.length === 1
  && c.layouts[0].units.length === 1 && c.layouts[0].units[0].kind === 'overview';

export function layoutOf(c: Course, r: Route) {
  const id = ('layout' in r && r.layout) || prefs.get(`layout-${c.code}`, c.layouts[0]?.id);
  return c.layouts.find((l) => l.id === id) ?? c.layouts[0];
}

function Sidebar({ open, onPick }: { open: boolean; onPick: () => void }) {
  const { courses, data, records, route } = useHub();
  const cur = courses.find((c) => c.code === route.course);
  const lay = cur && layoutOf(cur, route);
  const d = cur && data[cur.code], rec = cur && records[cur.code];
  const unitId = route.view === 'unit' || route.view === 'edit' ? route.unit ?? prefs.get(`unit-${route.course}-${lay?.id}`, lay?.units[0]?.id) : null;
  const terms = [...new Set(courses.map((c) => c.term))];
  return (
    <aside className={'side' + (open ? '' : ' closed')}>
      <div className="side-body" onClick={(e) => (e.target as HTMLElement).closest('button,a') && onPick()}>
        {terms.map((t) => (
          <div className="grp" key={t}>
            <h4>{t}</h4>
            {courses.filter((c) => c.term === t).map((c) => (
              <div key={c.code}>
                <button className={'nav course' + (c.code === route.course ? ' cur' : '')} {...nav({ view: 'unit', course: c.code })}>
                  <span className="nm">{c.code} {c.name}</span>{!overviewOnly(c) && <span className="n">{c.count}</span>}
                </button>
                {c.code === route.course && lay && (
                  <>
                    {c.layouts.length > 1 && (
                      <div className="lay">{c.layouts.map((l) => (
                        <button key={l.id} className={l.id === lay.id ? 'on' : ''} onClick={() => { prefs.set(`layout-${c.code}`, l.id); go({ view: 'unit', course: c.code, layout: l.id, unit: prefs.get(`unit-${c.code}-${l.id}`, l.units[0]?.id) }); }}>{l.label}</button>
                      ))}</div>
                    )}
                    {lay.units.map((u) => {
                      const qs = d ? unitQuestions(d, lay.id, u.id) : [];
                      const done = rec ? qs.filter((q) => rec.latest[q.id]).length : 0;
                      return (
                        <button key={u.id} className={'nav unit' + (route.view === 'unit' && u.id === unitId ? ' on' : '')} {...nav({ view: 'unit', course: c.code, layout: lay.id, unit: u.id })} title={`${u.label} · ${u.title}`}>
                          {u.kind === 'overview' ? <span className="nm">{u.label}</span> : <><span className="uid">{u.id}</span><span className="nm">{u.title}</span></>}
                          <span className="n">{qs.length ? `${done}/${qs.length}` : ''}</span>
                        </button>
                      );
                    })}
                    {!overviewOnly(c) && <>
                      <button className={'nav tool' + (route.view === 'bank' ? ' on' : '')} {...nav({ view: 'bank', course: c.code })}><span className="nm">题库总目录</span><span className="n">{c.count}</span></button>
                      {c.papers > 0 && <button className={'nav tool' + (route.view === 'mocks' || route.view === 'mock' ? ' on' : '')} {...nav({ view: 'mocks', course: c.code })}><span className="nm">整卷模考</span><span className="n">{c.papers} 套</span></button>}
                      <button className={'nav tool' + (route.view === 'stats' ? ' on' : '')} {...nav({ view: 'stats', course: c.code })}><span className="nm">学习数据</span></button>
                    </>}
                  </>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </aside>
  );
}

const THEMES = ['auto', 'light', 'dark'] as const;
const THEME_NAME = { auto: '自动', light: '白天', dark: '夜间' };
function ThemeButton() {
  const [mode, setMode] = useState<(typeof THEMES)[number]>(() => prefs.get('theme', 'auto'));
  useEffect(() => {
    if (mode === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', mode);
    prefs.set('theme', mode);
  }, [mode]);
  return <button className="icon" onClick={() => setMode(THEMES[(THEMES.indexOf(mode) + 1) % 3])} aria-label="切换日夜模式">{THEME_NAME[mode]}</button>;
}

export default function App() {
  const { courses, data, route, error, ensureCourse } = useHub();
  const [menu, setMenu] = useState(false);
  const course = courses.find((c) => c.code === route.course) ?? courses[0];

  useEffect(() => { if (course) ensureCourse(course.code); }, [course, ensureCourse]);
  useEffect(() => { if (course && course.code !== route.course) go({ view: 'unit', course: course.code }); }, [course, route.course]);
  // 带小节的路由由讲义自己定位，父组件的 effect 不能再把它推回页首。
  const sectionLink = route.view === 'unit' && !!route.section && route.stage !== 'excerpt';
  useEffect(() => {
    if (!sectionLink) window.scrollTo(0, 0);
  }, [route.view, route.course, 'unit' in route ? route.unit : null, sectionLink]);

  const tab = route.view === 'practice' || route.view === 'qedit' ? 'bank' : route.view === 'mock' ? 'mocks' : route.view === 'edit' ? 'unit' : route.view;
  const tabs: [Route['view'], string][] = course && overviewOnly(course)
    ? [['unit', '课程概览']]
    : [['unit', '讲次'], ['bank', '题库'], ...(course?.papers ? [['mocks', '模考'] as [Route['view'], string]] : []), ['stats', '数据']];

  let body;
  if (error && !course) body = <div className="empty">{error}。刷新一下试试。</div>;
  else if (!course || !data[course.code]) body = <div className="empty">正在载入…</div>;
  else switch (route.view) {
    case 'bank': body = <Bank course={course} />; break;
    case 'stats': body = <Stats course={course} />; break;
    case 'practice': body = <Practice course={course} />; break;
    case 'mocks': body = <MockList key={course.code} course={course} />; break;
    case 'mock': body = <MockExam key={route.id} course={course} id={route.id} />; break;
    case 'edit': body = <UnitEditor course={course} layoutId={route.layout} unitId={route.unit} />; break;
    case 'qedit': body = <QuestionEditor course={course} qid={route.qid} />; break;
    default: body = <UnitPage key={`${course.code}:${route.layout ?? ''}:${route.unit ?? ''}`} course={course} />;
  }

  return (
    <div className="app">
      <header className="mbar">
        <span className="brand">学习台</span>
        <button className="icon" onClick={() => setMenu(!menu)} aria-expanded={menu}>{menu ? '收起目录' : '课程目录'}</button>
      </header>
      <Sidebar open={menu} onPick={() => setMenu(false)} />
      <main className="main">
        <div className="wrap">
          <Tabs />
          <div className="top">
            <span className="brand desk">学习台</span>
            <div className={'seg'} role="tablist">
              {tabs.map(([v, name]) => (
                <button key={v} className={tab === v ? 'on' : ''} {...(course ? nav(v === 'unit' ? { view: 'unit', course: course.code } : { view: v, course: course.code } as Route) : {})}>{name}</button>
              ))}
            </div>
            <span className="sp" />
            <ThemeButton />
            <button className="icon" onClick={() => { if (confirm('退出后这台设备要重新输入密码。退出吗？')) api.logout().finally(() => (location.href = '/login')); }}>退出</button>
          </div>
          {body}
        </div>
      </main>
    </div>
  );
}
