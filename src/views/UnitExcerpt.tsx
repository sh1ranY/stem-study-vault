import { useMemo } from 'react';
import { render, splitDocBlocks } from '../markdown';

export function UnitExcerpt({ md, heading }: { md: string; heading: string }) {
  const html = useMemo(() => {
    const template = document.createElement('template');
    template.innerHTML = splitDocBlocks(md).map(b => b.kind === 'md' ? render(b.md) : '').join('');
    const content = template.content;
    const headings = [...content.querySelectorAll('h1,h2,h3,h4,h5,h6')];
    const start = headings.find((h) => h.textContent?.trim() === heading) ??
      headings.find((h) => h.textContent?.includes(heading));
    if (!start) return null;
    const level = Number(start.tagName.slice(1));
    const end = headings.slice(headings.indexOf(start) + 1).find((h) => Number(h.tagName.slice(1)) <= level);
    const range = document.createRange();
    range.setStartBefore(start);
    if (end) range.setEndBefore(end); else range.setEnd(content, content.childNodes.length);
    const container = document.createElement('div');
    container.append(range.cloneContents());
    return container.innerHTML;
  }, [md, heading]);
  return html ? <div className="doc unit-excerpt" dangerouslySetInnerHTML={{ __html: html }} /> :
    <p className="empty">这份讲义中找不到「{heading}」。请回到复习计划选择其他材料。</p>;
}
