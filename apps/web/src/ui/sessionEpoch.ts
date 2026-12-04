export type SessionEpoch = { owner: string; generation: number };
export function advanceSessionEpoch(current: SessionEpoch, owner: string): SessionEpoch {
  return current.owner === owner ? current : { owner, generation: current.generation + 1 };
}
export function isCurrentEpoch(current: SessionEpoch, captured: SessionEpoch): boolean {
  return current.owner === captured.owner && current.generation === captured.generation;
}
