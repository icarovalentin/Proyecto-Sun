import { describe, expect, it } from 'vitest';
import { applyNavigationPlan, planNavigation, syncBackStack } from '../src/navigation/backStack';
import type { AppRoute } from '../src/routes';

it('plans onboarding account navigation when Array.at is unavailable', () => {
  const stack: AppRoute[] = ['calendario'];
  Object.defineProperty(stack, 'at', { value: undefined });
  expect(planNavigation(stack, 'entrar')).toEqual({ action: 'push', steps: 1 });
});

const walk = (stack: readonly AppRoute[], moves: AppRoute[]) => {
  let current = stack;
  const plans: string[] = [];
  for (const next of moves) {
    const plan = planNavigation(current, next);
    plans.push(plan.action === 'back' ? `back:${plan.steps}` : plan.action);
    current = applyNavigationPlan(current, plan, next);
  }
  return { plans, stack: current };
};

describe('native back stack (§ tabs are peers, details push)', () => {
  it('switching between the five tabs never builds a stack', () => {
    const { plans, stack } = walk(['calendario'], ['perfil', 'finanzas', 'resumen', 'equipos']);
    expect(plans).toEqual(['replace', 'replace', 'replace', 'replace']);
    expect(stack).toEqual(['equipos']);
  });

  it('re-entering the same route does not add history', () => {
    expect(planNavigation(['calendario'], 'calendario')).toEqual({ action: 'noop', steps: 0 });
    expect(applyNavigationPlan(['calendario'], { action: 'noop', steps: 0 }, 'calendario')).toEqual(
      ['calendario'],
    );
  });

  it('a detail route pushes, so one back step returns to its tab', () => {
    const { plans, stack } = walk(['calendario'], ['registro']);
    expect(plans).toEqual(['push']);
    expect(stack).toEqual(['calendario', 'registro']);
  });

  it('returning to a tab pops only the details above it', () => {
    const { plans, stack } = walk(['calendario', 'registro', 'guardia'], ['calendario']);
    expect(plans).toEqual(['back:2']);
    expect(stack).toEqual(['calendario']);
  });

  it('going back to a tab further down the stack walks the whole chain', () => {
    const { plans, stack } = walk(['finanzas', 'lote', 'calendario', 'guardia'], ['finanzas']);
    expect(plans).toEqual(['back:3']);
    expect(stack).toEqual(['finanzas']);
  });

  it('a tab that is not in the stack replaces the top entry', () => {
    const { plans, stack } = walk(['calendario', 'registro'], ['resumen']);
    expect(plans).toEqual(['replace']);
    expect(stack).toEqual(['calendario', 'resumen']);
  });

  it('realigns the stack after an unplanned history move', () => {
    expect(syncBackStack(['calendario', 'registro', 'guardia'], 'registro')).toEqual([
      'calendario',
      'registro',
    ]);
    expect(syncBackStack(['calendario', 'registro'], 'ajustes')).toEqual([
      'calendario',
      'registro',
      'ajustes',
    ]);
    expect(syncBackStack([], 'perfil')).toEqual(['perfil']);
  });

  it('papelera returns to ajustes by popping, not by pushing it again', () => {
    const stack: readonly AppRoute[] = ['perfil', 'ajustes', 'papelera'];
    const plan = planNavigation(stack, 'ajustes');
    expect(plan).toEqual({ action: 'back', steps: 1 });
    expect(applyNavigationPlan(stack, plan, 'ajustes')).toEqual(['perfil', 'ajustes']);
  });

  it('copia returns to ajustes by popping, not by pushing it again', () => {
    const stack: readonly AppRoute[] = ['perfil', 'ajustes', 'copia'];
    const plan = planNavigation(stack, 'ajustes');
    expect(plan).toEqual({ action: 'back', steps: 1 });
    expect(applyNavigationPlan(stack, plan, 'ajustes')).toEqual(['perfil', 'ajustes']);
  });

  it('borrar-cuenta returns to ajustes by popping, not by pushing it again', () => {
    const stack: readonly AppRoute[] = ['perfil', 'ajustes', 'borrar-cuenta'];
    const plan = planNavigation(stack, 'ajustes');
    expect(plan).toEqual({ action: 'back', steps: 1 });
    expect(applyNavigationPlan(stack, plan, 'ajustes')).toEqual(['perfil', 'ajustes']);
  });

  it('confirmar returns to entrar by popping, not by pushing it again', () => {
    const stack: readonly AppRoute[] = ['perfil', 'entrar', 'confirmar'];
    const plan = planNavigation(stack, 'entrar');
    expect(plan).toEqual({ action: 'back', steps: 1 });
    expect(applyNavigationPlan(stack, plan, 'entrar')).toEqual(['perfil', 'entrar']);
  });

  it('a new detail still pushes even when its parent tab is already stacked', () => {
    expect(planNavigation(['perfil', 'ajustes'], 'papelera')).toEqual({ action: 'push', steps: 1 });
    expect(planNavigation(['calendario'], 'registro')).toEqual({ action: 'push', steps: 1 });
  });

  it('back steps stay inside the tracked stack', () => {
    const stack: readonly AppRoute[] = ['calendario', 'registro'];
    const plan = planNavigation(stack, 'calendario');
    expect(plan.steps).toBeLessThan(stack.length);
    expect(applyNavigationPlan(stack, plan, 'calendario')).toEqual(['calendario']);
  });
  it('keeps lote in history when opening a different guardia', () => {
    const stack: readonly AppRoute[] = ['calendario', 'guardia', 'lote'];
    const openB = planNavigation(stack, 'guardia', true);
    expect(openB).toEqual({ action: 'push', steps: 1 });
    const withB = applyNavigationPlan(stack, openB, 'guardia');
    expect(withB).toEqual(['calendario', 'guardia', 'lote', 'guardia']);
    const backToLote = planNavigation(withB, 'lote');
    expect(backToLote).toEqual({ action: 'back', steps: 1 });
    expect(applyNavigationPlan(withB, backToLote, 'lote')).toEqual(stack);
  });
});
