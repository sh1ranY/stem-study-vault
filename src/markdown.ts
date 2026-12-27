import { Marked } from 'marked';
import katex from 'katex';

const marked = new Marked({ gfm: true, breaks: false });
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const VIDEO = /youtube\.com|youtu\.be|bilibili\.com|b23\.tv|coursera\.org|panopto\.eu/;

// Obsidian 提示框：> [!type]- 标题（- 默认折叠，+ 默认展开，不写则不能折叠）
function callouts(src: string) {
  const out: string[] = [], ls = src.split('\n');
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/^>\s?\[!(\w+)\]([-+]?)\s*(.*)$/);
    if (!m) { out.push(ls[i]); continue; }
    const body: string[] = [];
    while (i + 1 < ls.length && ls[i + 1].startsWith('>')) body.push(ls[++i].replace(/^>\s?/, ''));
    const [, type, fold, title] = m, t = esc(title || type), b = `<div class="co-b">\n\n${body.join('\n')}\n\n</div>`;
    out.push(fold ? `<details class="co ${type}"${fold === '+' ? ' open' : ''}><summary>${t}</summary>${b}</details>`
      : `<div class="co ${type}"><div class="co-t">${t}</div>${b}</div>`);
  }
  return out.join('\n');
}

// 公式和中文粗体都先在代码之外处理，再交给 marked
function protect(src: string) {
  const math: { tex: string; display: boolean }[] = [];
  const hold = (tex: string, display: boolean) => `@@M${math.push({ tex, display }) - 1}@@`;
  const parts = src.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  const text = parts.map((p, i) => {
    if (i % 2) return p;
    return p
      .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => hold(t, true))
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => hold(t, true))
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => hold(t, false))
      .replace(/(^|[^\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?![\w$])/g, (_, pre, t) => pre + hold(t, false))
      // CommonMark 不认紧挨中文标点的 **，这里直接换成 <strong>
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  }).join('');
  return { text, math };
}

export function render(src: string): string {
  const { text, math } = protect(callouts(src || ''));
  let html = marked.parse(text) as string;
  html = html.replace(/@@M(\d+)@@/g, (_, i) => {
    const m = math[+i];
    try { return katex.renderToString(m.tex, { displayMode: m.display, throwOnError: false, output: 'html' }); }
    catch { return esc(m.tex); }
  });
  html = html.replace(/<table>/g, '<div class="tbl"><table>').replace(/<\/table>/g, '</table></div>');
  // 站内地址（#/课程/…）在当前页打开，浏览器返回键能回来；其他链接开新标签
  html = html.replace(/<a href="([^"]+)"/g, (_, u) => u.startsWith('#') ? `<a href="${u}"` : `<a href="${u}" target="_blank" rel="noopener"${VIDEO.test(u) ? ' class="vlink"' : ''}`);
  return html.replace(/<img /g, '<img loading="lazy" ');
}

// 讲义里的勾选清单（- [ ] / - [x]）。提示框里的 "> - [ ]" 也算，代码块里的不算。
// 顺序与渲染出来的勾选框一一对应，所以点第 n 个框就改第 n 个标记。
const TASK = /^((?:>[ \t]?)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\](?=[ \t])/gm;
function taskMarks(src: string) {
  const out: number[] = [];
  src.split(/(```[\s\S]*?```)/g).reduce((off, part, i) => {
    if (!(i % 2)) for (const m of part.matchAll(TASK)) out.push(off + m.index! + m[1].length + 1);
    return off + part.length;
  }, 0);
  return out; // 每一项是方括号里那个字符的位置
}
export function countTasks(src: string) { return taskMarks(src).length; }
export function toggleTask(src: string, n: number, on: boolean): string | null {
  const at = taskMarks(src)[n];
  return at == null ? null : src.slice(0, at) + (on ? 'x' : ' ') + src.slice(at + 1);
}
// 去掉 marked 给勾选框加的 disabled，讲义页可以直接点
export const enableTasks = (html: string) => html.replace(/<input([^>]*?) disabled=""([^>]*type="checkbox")/g, '<input$1$2');

// 题干、选项这类短文本：同样支持公式
export function renderInline(src: string): string {
  const html = render(src);
  const m = html.match(/^<p>([\s\S]*)<\/p>\s*$/);
  return m && !m[1].includes('<p>') ? m[1] : html;
}

export type PracticeItem = { id: string; hint?: string };
export type DocBlock =
  | { kind: 'md'; md: string; taskOffset: number }
  | { kind: 'practice'; title: string; note?: string; items: PracticeItem[]; section?: string };

// 讲义中的 > [!practice] 题组拆成可交互题库卡片，其余段落保持 Markdown 与勾选框位置一致
export function splitDocBlocks(src: string): DocBlock[] {
  const lines = (src || '').split('\n');
  const out: DocBlock[] = [];
  let buf: string[] = [];
  let taskOffset = 0;
  let fence = '';
  let lastHeading: string | undefined;
  const flush = () => {
    if (!buf.length) return;
    const chunk = buf.join('\n');
    out.push({ kind: 'md', md: chunk, taskOffset });
    taskOffset += countTasks(chunk);
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fm = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fm) {
      if (!fence) fence = fm[1][0];
      else if (line.trimStart().startsWith(fence.repeat(3))) fence = '';
      buf.push(line);
      continue;
    }
    if (!fence) {
      const hm = line.match(/^#{1,4}\s+(.+)$/);
      if (hm) lastHeading = hm[1].replace(/\s+#+\s*$/, '').replace(/[*`]/g, '').trim();
      const pm = line.match(/^>\s?\[!practice\][-+]?\s*(.*)$/i);
      if (pm) {
        const raw = [line];
        const items: PracticeItem[] = [];
        const notes: string[] = [];
        while (i + 1 < lines.length && lines[i + 1].startsWith('>')) {
          const next = lines[++i];
          raw.push(next);
          const body = next.replace(/^>\s?/, '').trim();
          if (!body) continue;
          const qm = body.match(/^[-*+]\s+([a-z0-9]+(?:-[a-z0-9]+)+)(?:\s*[|｜]\s*(.+))?$/i);
          if (qm) items.push({ id: qm[1].toLowerCase(), hint: qm[2]?.trim() });
          else notes.push(body);
        }
        if (items.length) {
          flush();
          taskOffset += countTasks(raw.join('\n'));
          out.push({ kind: 'practice', title: pm[1].trim() || '学完即练', note: notes.join(' ') || undefined, items, section: lastHeading });
          continue;
        }
        buf.push(...raw);
        continue;
      }
    }
    buf.push(line);
  }
  flush();
  return out;
}
