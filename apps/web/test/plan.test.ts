import { describe, expect, it } from 'vitest';
import plan from '../../../docs/plan.json';

describe('docs/plan.json', () => {
  it('has valid statuses, phases, tasks, rules, decisions and log', () => {
    const statusIds = plan.statuses.map((s) => s.id);
    expect(statusIds).toEqual(['backlog', 'preparacao', 'andamento', 'concluido']);

    const phaseIds = new Set(plan.phases.map((p) => p.id));
    expect(phaseIds.size).toBe(plan.phases.length);

    const taskIds = new Set<string>();
    for (const task of plan.tasks) {
      expect(taskIds.has(task.id)).toBe(false);
      taskIds.add(task.id);
      expect(phaseIds.has(task.phase)).toBe(true);
      expect(statusIds).toContain(task.status);
    }

    for (const rule of plan.rules) {
      expect(['especificada', 'implementada', 'testada']).toContain(rule.status);
    }

    for (const decision of plan.decisions) {
      expect(['aberta', 'aguardando', 'decidida']).toContain(decision.status);
    }

    expect(plan.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(plan.log.length).toBeGreaterThan(0);
  });
});
