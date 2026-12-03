export type ThemeOrigin = { x: number; y: number };
type ThemeClick = Pick<MouseEvent, "clientX" | "clientY" | "detail" | "currentTarget">;

export function themeOrigin(event?: ThemeClick): ThemeOrigin {
  if (event?.detail) return { x: event.clientX, y: event.clientY };
  const bounds = event?.currentTarget instanceof Element ? event.currentTarget.getBoundingClientRect() : null;
  return bounds ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
    : { x: innerWidth / 2, y: innerHeight / 2 };
}

let sequence = 0;
let active: ViewTransition | undefined;

// Keep persistence independent of animation support, and discard superseded snapshots.
export async function transitionTheme(apply: () => void, origin: ThemeOrigin, animate = true): Promise<void> {
  const token = ++sequence;
  active?.skipTransition();
  let applied = false;
  const update = () => {
    if (!applied && token === sequence) { applied = true; apply(); }
  };
  if (!animate || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) {
    document.documentElement.classList.remove("appearance-changing");
    update();
    return;
  }
  document.documentElement.classList.add("appearance-changing");
  try {
    const transition = document.startViewTransition(update);
    active = transition;
    // A skipped snapshot must not leave an unhandled callback rejection.
    void transition.updateCallbackDone.catch(() => {});
    await transition.ready;
    if (token !== sequence) return;
    const radius = Math.hypot(Math.max(origin.x, innerWidth - origin.x), Math.max(origin.y, innerHeight - origin.y));
    await document.documentElement.animate({
      clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`],
    }, { duration: 450, easing: "ease-out", pseudoElement: "::view-transition-new(root)" }).finished;
    await transition.finished;
  } catch {
    update();
  } finally {
    if (token === sequence) {
      active = undefined;
      document.documentElement.classList.remove("appearance-changing");
    }
  }
}
