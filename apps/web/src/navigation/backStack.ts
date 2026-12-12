import { isFullscreenRoute, type AppRoute } from '../routes';

export type BackStackAction = { action: 'push' | 'replace' | 'back' | 'noop'; steps: number };

/**
 * Native back-stack rule for hash history: a route already in the stack is reached by popping, so
 * the search runs first and a fullscreen route only pushes when it is new. A route that keeps the
 * bottom bar is a peer view, so switching between them never builds a stack.
 */
export function planNavigation(
  stack: readonly AppRoute[],
  next: AppRoute,
  newDetail = false,
): BackStackAction {
  if (newDetail) return { action: 'push', steps: 1 };
  const top = stack[stack.length - 1];
  if (top === next) return { action: 'noop', steps: 0 };
  for (let index = stack.length - 2; index >= 0; index -= 1) {
    if (stack[index] === next) return { action: 'back', steps: stack.length - 1 - index };
  }
  if (isFullscreenRoute(next)) return { action: 'push', steps: 1 };
  return { action: 'replace', steps: 0 };
}

export function applyNavigationPlan(
  stack: readonly AppRoute[],
  plan: BackStackAction,
  next: AppRoute,
): readonly AppRoute[] {
  switch (plan.action) {
    case 'noop':
      return stack;
    case 'push':
      return [...stack, next];
    case 'replace':
      return [...stack.slice(0, -1), next];
    case 'back':
      return stack.slice(0, stack.length - plan.steps);
  }
}

/** Realigns the tracked stack after a history move the app did not plan (browser back, deep link). */
export function syncBackStack(stack: readonly AppRoute[], current: AppRoute): readonly AppRoute[] {
  const index = stack.lastIndexOf(current);
  return index >= 0 ? stack.slice(0, index + 1) : [...stack, current];
}
