import { scoreNote } from '../scoring';
import { LectureIndex } from './LectureIndex';
import { alignSection } from '../alignSection';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { countTasks, splitDocBlocks, toggleTask, type PracticeItem } from '../markdown';
import { layoutOf } from '../App';
import { go, prefs, spread, stateOf, unitQuestions, useHub } from '../store';
import type { Course, CourseData, Records, Route, UnitContent, VideoGroup } from '../types';
import { StudyPlanView } from './StudyPlan';
import { UnitExcerpt } from './UnitExcerpt';
import { Html, ProgressBar, QRow, summarize } from './parts';

// 讲义正文按需加载，切回来时不重复请求
export const unitCache = new Map<string, UnitContent>();

function Videos({ groups }: { groups: VideoGroup[] }) {
  const [open, setOpen] = useState(() => prefs.get('videos-open', true));
  const n = groups.reduce((a, g) => a + g.links.filter((l) => l.kind === 'video').length, 0);
  return (
    <details className="block" id="u-vid" open={open} onToggle={(e) => { const o = (e.target as HTMLDetailsElement).open; setOpen(o); prefs.set('videos-open', o); }}>
      <summary><h2>本讲网课</h2><span className="cnt">{n} 个视频</span></summary>
      <div className="vids">
        {groups.map((g, i) => {
          const core = g.links.filter((l) => l.role !== 'extra'), extra = g.links.filter((l) => l.role === 'extra');
          return (
            <div className="vid" key={i}>
              <h3>{g.h}</h3>
              {g.t && <p>{g.t}</p>}
              {core.length > 0 && <div className="vlinks">{core.map((l, j) => <VLink key={j} l={l} />)}</div>}
              {extra.length > 0 && (
                <details className="more"><summary>展开 {extra.length} 个视频</summary><div className="vlinks">{extra.map((l, j) => <VLink key={j} l={l} />)}</div></details>
              )}
              {g.p && <p className="pp">看完练：{g.p}</p>}
            </div>
          );
        })}
      </div>
    </details>
  );
}
function VLink({ l }: { l: VideoGroup['links'][number] }) {
  return (
    <a className={'vl ' + l.kind} href={l.url} target="_blank" rel="noopener">
      <span className="t">{l.title}</span>{l.seg && <span className="seg2">{l.seg}</span>}<span className="site">{l.site}</span>
    </a>
  );
}

function InlinePractice({ title, note, items, course, unitLabel, d, rec, back, startSession }: {
  title: string; note?: string; items: PracticeItem[]; course: string; unitLabel: string;
  d: CourseData; rec?: Records; back: Route; startSession: ReturnType<typeof useHub>['startSession'];
}) {
  const qs = items.map((it) => d.by[it.id]).filter((q): q is NonNullable<typeof q> => !!q);
  if (!qs.length) return null;
  const hints = new Map(items.map((it) => [it.id, it.hint]));
  const { done, notOk } = summarize(qs, rec);
  const label = `${unitLabel} · ${title}`;
  return (
    <div className="inline-bank" role="region" aria-label={title}>
      <div className="inline-bank-h">
        <div className="inline-bank-t">
          <h4>{title}</h4>
          <span className="cnt">{qs.length} 题 · 已做 {done}{scoreNote(qs,rec)}</span>
        </div>
        <div className="inline-bank-acts">
          {done > 0 && notOk > 0 && notOk < qs.length && (
            <button onClick={() => startSession(course, qs.filter((q) => stateOf(rec, q.id) !== 'ok'), label + ' · 没做对的', back)}>
              重做未对（{notOk}）
            </button>
          )}
          <button className="primary" onClick={() => startSession(course, qs, label, back)}>
            {qs.length === 1 ? '点开做这题' : `按顺序做这 ${qs.length} 题`}
          </button>
        </div>
      </div>
      <ProgressBar qs={qs} rec={rec} />
      {note && <p className="inline-bank-note">{note}</p>}
      <div className="rows">
        {qs.map((q, j) => (
          <QRow key={q.id} q={q} rec={rec} extra={hints.get(q.id)} onOpen={() => startSession(course, qs, label, back, j)} />
        ))}
      </div>
    </div>
  );
}

export function UnitPage({ course }: { course: Course }) {
  const { data, records, route, startSession, toast } = useHub();
  const lay = layoutOf(course, route);
  const uid = (route.view === 'unit' && route.unit) || prefs.get(`unit-${course.code}-${lay.id}`, lay.units[0]?.id);
  const unit = lay.units.find((u) => u.id === uid) ?? lay.units[0];
  const d = data[course.code], rec = records[course.code];
  const key = `${course.code}:${lay.id}:${unit.id}`;
  const [text, setText] = useState<UnitContent | undefined>(() => {
    const hit = unitCache.get(key);
    return hit?.studyPlan ? undefined : hit;
  });
  const [err, setErr] = useState('');

  useEffect(() => {
    prefs.set(`unit-${course.code}-${lay.id}`, unit.id); prefs.set(`layout-${course.code}`, lay.id);
    const row = d.units[`${lay.id}:${unit.id}`];
    const hit = unitCache.get(key);
    if (hit && !hit.studyPlan && (!row || hit.updated_at >= row.updated_at)) { setText(hit); return; }
    let active = true;
    setText(undefined); setErr('');
    api.unit(course.code, lay.id, unit.id).then((r) => {
      if (active) { unitCache.set(key, r); setText(r); }
    }).catch((e) => { if (active) setErr(e.message); });
    return () => { active = false; };
  }, [key, course.code, lay.id, unit.id, d.units]);

  const section = route.view === 'unit' ? route.section : undefined;
  const stage = route.view === 'unit' ? route.stage : undefined;
  useEffect(() => {
    if (!section || !text || text.studyPlan || stage === 'excerpt') return;
    // 首次定位不等动画帧，后台标签可能暂停 requestAnimationFrame。
    const headings = Array.from(document.querySelectorAll<HTMLElement>('#u-doc :is(h1,h2,h3,h4,h5,h6), #u-bank > summary > h2'));
    const heading = headings.find((h) => h.textContent?.trim() === section) ?? headings.find((h) => h.textContent?.includes(section));
    if (!heading) { toast('已打开对应讲义，当前版本未找到该小节'); return; }
    for (let element = heading.parentElement; element; element = element.parentElement) {
      if (element instanceof HTMLDetailsElement) element.open = true;
    }
    return alignSection(heading);
  }, [section, stage, !!text, text?.studyPlan, toast]);

  // 讲义里的勾选框：点一下就改 Markdown 里对应的 [ ] / [x] 并保存；保存失败把框恢复原样
  const [busy, setBusy] = useState(false);
  const onTask = async (n: number, on: boolean, box: HTMLInputElement) => {
    const undo = () => { box.checked = !on; };
    if (!text || busy) return undo();
    const shown = document.getElementById('u-doc')?.querySelectorAll('.doc input[type="checkbox"]').length;
    const md = shown === countTasks(text.md) ? toggleTask(text.md, n, on) : null;
    if (md == null) { undo(); return toast('这个勾选框对不上讲义原文，请点「编辑讲义」手动改。'); }
    setBusy(true);
    try {
      const r = await api.saveUnit(course.code, lay.id, unit.id, md, text.updated_at);
      const saved = { ...text, md, updated_at: r.updated_at };
      unitCache.set(key, saved); setText(saved);
    } catch (e) {
      undo();
      if (e instanceof ApiError && e.status === 409) {
        toast('这一讲在别处改过了，已重新载入，请再勾一次。');
        api.unit(course.code, lay.id, unit.id).then((r) => { unitCache.set(key, r); setText(r); });
      } else toast('没保存成功：' + (e as Error).message);
    } finally { setBusy(false); }
  };

  const qs = unitQuestions(d, lay.id, unit.id);
  const { done, notOk } = summarize(qs, rec);
  // 期末复习单元引用别处的原题：题库区换成它自己的名字，按分组加小标题，题前标编号
  const refs = d.units[`${lay.id}:${unit.id}`]?.refs;
  const bankName = refs?.title ?? '本讲题库';
  const refOf = new Map((refs?.items ?? []).map((r) => [r.q, r]));
  const groupOf = (id: string) => (refs ? (refOf.has(id) ? refOf.get(id)!.group : '归到这一单元的题') : undefined);
  const groupCount = new Map<string, { n: number; done: number }>();
  qs.forEach((q) => {
    const g = groupOf(q.id); if (g === undefined) return;
    const c = groupCount.get(g) ?? { n: 0, done: 0 }; c.n++; if (rec?.latest[q.id]) c.done++; groupCount.set(g, c);
  });
  const videos = d.units[`${lay.id}:${unit.id}`]?.videos ?? [];
  const i = lay.units.indexOf(unit), prev = lay.units[i - 1], next = lay.units[i + 1];
  const back = { view: 'unit' as const, course: course.code, layout: lay.id, unit: unit.id };
  const label = `${unit.label} · ${unit.title}`;
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  const docBlocks = useMemo(() => (text?.md ? splitDocBlocks(text.md) : []), [text?.md]);
  const overview = unit.kind === 'overview';
  const showBank = !overview || qs.length > 0;

  if (stage === 'excerpt' && section) return <article>
    <div className="uhead"><span className="uid">{course.code} · {unit.label} · 讲义节选</span></div>
    {err ? <div className="empty">{err}</div> : !text ? <div className="empty">正在载入讲义节选…</div> :
      <UnitExcerpt md={text.md} heading={section} />}
  </article>;

  return (
    <article>
      <div className="uhead"><span className="uid">{course.code} · {unit.label}</span><h1>{unit.title}</h1></div>
      {text?.studyPlan ? <>
        <nav className="umeta"><LectureIndex plan back={back}/></nav>
        {text.md.trim() && <Html md={text.md} />}
        <StudyPlanView plan={text.studyPlan} course={course.code} layout={lay.id} unit={unit.id} section={section} stage={stage} />
      </> : <>
      <nav className="umeta" aria-label="本页内容">
        {text && <LectureIndex back={back}/>}
        {videos.length > 0 && <button onClick={() => jump('u-vid')}>本讲网课</button>}
        {overview ? Array.from(text?.md.matchAll(/^## (.+)$/gm) ?? [], ([, heading], index) =>
          <button key={index} onClick={() => go({ ...back, section: heading })}>{heading}</button>
        ) : <button onClick={() => jump('u-doc')}>讲义</button>}
        {showBank && <button onClick={() => jump('u-bank')}>{bankName} · {qs.length} 题</button>}
        <button onClick={() => go({ view: 'edit', course: course.code, layout: lay.id, unit: unit.id })}>{overview ? '编辑概览' : '编辑讲义'}</button>
      </nav>
      {videos.length > 0 && <Videos groups={videos} />}
      <section id="u-doc">
        {err ? <div className="empty">{err}</div> : !text ? <div className="empty">正在载入讲义…</div>
          : text.md.trim() ? docBlocks.map((b, idx) => b.kind === 'md'
            ? <Html key={idx} md={b.md} tasks={(n, on, box) => onTask(b.taskOffset + n, on, box)} />
            : <InlinePractice key={idx} title={b.title} note={b.note} items={b.items} course={course.code}
                unitLabel={unit.label} d={d} rec={rec} startSession={startSession}
                back={b.section ? { ...back, section: b.section } : back} />)
          : <div className="empty">这一讲还没有讲义。点上面的「编辑讲义」开始写。</div>}
      </section>
      {showBank && <details className="block" id="u-bank" open>
        <summary><h2>{bankName}</h2><span className="cnt">{qs.length} 题 · 已做 {done}{scoreNote(qs,rec)}</span></summary>
        <div className="ubank">
          {qs.length ? (
            <>
              <ProgressBar qs={qs} rec={rec} />
              <div className="actions">
                <button className="primary" onClick={() => startSession(course.code, qs, label, back)}>按顺序做这 {qs.length} 题</button>
                {notOk > 0 && notOk < qs.length && <button onClick={() => startSession(course.code, qs.filter((q) => stateOf(rec, q.id) !== 'ok'), label + ' · 没做对的', back)}>只做没做对的（{notOk}）</button>}
                <button onClick={() => startSession(course.code, spread(qs, 5), label + ' · 随机 5 题', back)}>随机 5 题</button>
              </div>
              <div className="rows">{qs.map((q, j) => {
                const g = groupOf(q.id), head = g !== undefined && (j === 0 || groupOf(qs[j - 1].id) !== g) ? groupCount.get(g) : undefined;
                return (
                  <Fragment key={q.id}>
                    {head && <div className="rgrp">{g}<span>已做 {head.done}/{head.n}</span></div>}
                    <QRow q={q} rec={rec} mark={refOf.get(q.id)?.label} onOpen={() => startSession(course.code, qs, label, back, j)} />
                  </Fragment>
                );
              })}</div>
            </>
          ) : <div className="empty">题库里还没有归到这一讲的题。</div>}
        </div>
      </details>}
      </>}
      <div className="pager">
        {prev ? <button onClick={() => go({ view: 'unit', course: course.code, layout: lay.id, unit: prev.id })}>← {prev.label} {prev.title}</button> : <span />}
        {next && <button onClick={() => go({ view: 'unit', course: course.code, layout: lay.id, unit: next.id })}>{next.label} {next.title} →</button>}
      </div>
    </article>
  );
}
