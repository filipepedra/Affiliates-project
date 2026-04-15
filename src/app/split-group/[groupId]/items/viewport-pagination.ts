export function shouldLoadMoreOnViewport({
  target,
  root,
  rootMarginPx,
}: {
  target: HTMLElement;
  root: Element | Document | null | undefined;
  rootMarginPx: number;
}) {
  const targetRect = target.getBoundingClientRect();
  if (root instanceof Element) {
    const rootRect = root.getBoundingClientRect();
    return (
      targetRect.top <= rootRect.bottom + rootMarginPx &&
      targetRect.bottom >= rootRect.top
    );
  }

  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  return (
    targetRect.top <= viewportHeight + rootMarginPx && targetRect.bottom >= 0
  );
}
