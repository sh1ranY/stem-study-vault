// 刷新时浏览器还会恢复滚动位置，字体和插图也会使标题移动。
// 只在初次排版期间校正。用户一旦开始阅读或操作，立即交还滚动控制。
export function alignSection(target: HTMLElement, block: ScrollLogicalPosition = 'start') {
  const controller = new AbortController();
  const { signal } = controller;
  const align = () => {
    if (!signal.aborted && target.isConnected) target.scrollIntoView({ block });
  };
  const observer = new ResizeObserver(align);
  const stop = () => {
    controller.abort();
    observer.disconnect();
    window.clearTimeout(timer);
  };
  const timer = window.setTimeout(stop, 4000);
  for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    window.addEventListener(event, stop, { passive: true, capture: true, signal });
  }
  window.addEventListener('pageshow', align, { signal });
  document.addEventListener('visibilitychange', align, { signal });
  observer.observe(target.closest('article') ?? target);
  align();
  void document.fonts.ready.then(align);
  return stop;
}
