import type { Agent, QueueRequest, UnassignedReason } from './types';

export type Outcome =
  | { requestId: string; agentId: string; reason: null }
  | { requestId: string; agentId: null; reason: UnassignedReason };

/**
 * Compare IDs "naturally": R99 < R100. Falls back to plain string comparison
 * when an ID is not <prefix><digits>.
 */
export function compareIds(a: string, b: string): number {
  const ma = /^(\D*)(\d+)$/.exec(a);
  const mb = /^(\D*)(\d+)$/.exec(b);
  if (ma && mb) {
    if (ma[1] !== mb[1]) return ma[1] < mb[1] ? -1 : 1;
    const diff = Number(ma[2]) - Number(mb[2]);
    if (diff !== 0) return diff;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** priority asc, then createdAt asc, then ID asc. */
export function compareRequests(a: QueueRequest, b: QueueRequest): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return ta - tb;
  return compareIds(a.id, b.id);
}

/**
 * Pure assignment pass. Never mutates its inputs and never touches requests
 * that already have an agent; it only returns outcomes for unassigned ones.
 *
 * Remaining capacity starts at `capacity - effort of everything already
 * assigned to that agent` (all requests, not just this run).
 */
export function assignRequests(agents: Agent[], requests: QueueRequest[]): Outcome[] {
  const remaining = new Map<string, number>(agents.map((a) => [a.id, a.capacity]));
  for (const r of requests) {
    if (r.assignedAgentId !== null && remaining.has(r.assignedAgentId)) {
      remaining.set(r.assignedAgentId, remaining.get(r.assignedAgentId)! - r.effortPoints);
    }
  }

  const pending = requests.filter((r) => r.assignedAgentId === null).sort(compareRequests);
  const outcomes: Outcome[] = [];

  for (const req of pending) {
    const skilled = agents.filter((a) => a.skills.includes(req.skill));
    if (skilled.length === 0) {
      outcomes.push({ requestId: req.id, agentId: null, reason: 'no_matching_skill' });
      continue;
    }

    const eligible = skilled.filter((a) => remaining.get(a.id)! >= req.effortPoints);
    if (eligible.length === 0) {
      outcomes.push({ requestId: req.id, agentId: null, reason: 'no_capacity' });
      continue;
    }

    // Most capacity left after taking the request; ties -> lowest agent ID.
    const best = eligible.reduce((winner, candidate) => {
      const w = remaining.get(winner.id)!;
      const c = remaining.get(candidate.id)!;
      if (c !== w) return c > w ? candidate : winner;
      return compareIds(candidate.id, winner.id) < 0 ? candidate : winner;
    });

    remaining.set(best.id, remaining.get(best.id)! - req.effortPoints);
    outcomes.push({ requestId: req.id, agentId: best.id, reason: null });
  }

  return outcomes;
}
