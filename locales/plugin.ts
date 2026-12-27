import path from 'node:path';
import ts from 'typescript';
import type { Plugin } from 'vite';
import en from './en.json' with { type: 'json' };

// 界面原文是中文。构建英文版时按语法树替换字符串，代码和注释不受影响。
// 词表的键是去掉首尾空白的原文；写成「文件名:原文」时只在那个文件里生效。
// 译文里的 {s} 按前面那个数字决定单复数，例如 1 question、2 questions。
const words = en as Record<string, string>;
const han = /\p{Script=Han}/u;
const keys = Object.keys(words).filter((k) => !/^\w+:/.test(k)).sort((a, b) => b.length - a.length);

// 紧挨在这段文字前面的表达式，例如 `${n} 题` 或 <b>{n}</b> 题 里的 n
function countBefore(n: ts.Node): ts.Expression | undefined {
  if (ts.isTemplateSpan(n.parent)) return n.parent.expression;
  if (!ts.isJsxText(n)) return;
  const all = n.parent.getChildren().find((c) => c.kind === ts.SyntaxKind.SyntaxList && c.getChildren().includes(n))?.getChildren() ?? [];
  let before: ts.Node | undefined = all[all.indexOf(n) - 1];
  if (before && ts.isJsxElement(before)) before = before.children.find(ts.isJsxExpression);
  return before && ts.isJsxExpression(before) ? before.expression : undefined;
}

export function translate(code: string, id: string, missing: (text: string) => void = () => {}) {
  const name = path.basename(id).replace(/\.tsx?$/, '');
  const src = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, id.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits: [number, number, string][] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) {
      const raw = n.getText(src), text = raw.replace(/^[`'"}]|(?:\$\{|[`'"])$/g, '').replace(/^(?:\\n|\s)+|(?:\\n|\s)+$/g, '');
      if (han.test(text)) {
        let hit: string | undefined = words[`${name}:${text}`] ?? words[text];
        if (hit?.includes('{s}')) {
          const count = countBefore(n)?.getText(src);
          hit = hit.replace('{s}', !count ? 's' : ts.isJsxText(n) ? `{(${count}) === 1 ? '' : 's'}` : `\${(${count}) === 1 ? '' : 's'}`);
        }
        // 登录页是一整段 HTML，逐条替换其中的文字
        const next = hit !== undefined ? raw.replace(text, () => hit!) : text.includes('<') ? keys.reduce((s, k) => s.replaceAll(k, words[k]), raw) : raw;
        if (han.test(next)) missing(`${name}: ${text.slice(0, 60)}`);
        edits.push([n.getStart(src), n.getEnd(), ts.isStringLiteral(n) && next !== raw ? (ts.isJsxAttribute(n.parent) ? JSON.stringify(hit) : JSON.stringify(raw.slice(1, -1).replace(text, () => hit!))) : next]);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return edits.reverse().reduce((s, [a, b, t]) => s.slice(0, a) + t + s.slice(b), code);
}

export const english = (): Plugin => ({
  name: 'hub-english',
  enforce: 'pre',
  transform(code, id) {
    if (!/\/(src|worker)\/.*\.tsx?$/.test(id) || !han.test(code)) return;
    return { code: translate(code, id, (t) => this.warn(`No English text for ${t}`)), map: null };
  },
});
