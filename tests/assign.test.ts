import { describe, expect, it } from 'vitest';
import { assignRequests, compareIds, type Outcome } from '../lib/assign';
import type { Agent, QueueRequest } from '../lib/types';

const agent = (id: string, skills: Agent['skills'], capacity: number): Agent => ({
  id,
  name: id,
  skills,
  capacity,
});

let seq = 0;
const req = (over: Partial<QueueRequest> & Pick<QueueRequest, 'id'>): QueueRequest => ({
  title: 'Some request',
  priority: 2,
  skill: 'api',
  effortPoints: 1,
  createdAt: new Date(Date.UTC(2026, 10, 10, 9, seq++)).toISOString(),
  assignedAgentId: null,
  unassignedReason: null,
  ...over,
});

/** Applies outcomes the way the store does, so reruns can be simulated purely. */
function apply(requests: QueueRequest[], outcomes: Outcome[]): QueueRequest[] {
  return requests.map((r) => {
    const o = outcomes.find((x) => x.requestId === r.id);
    return o && r.assignedAgentId === null ? { ...r, assignedAgentId: o.agentId, unassignedReason: o.reason } : r;
  });
}

describe('skill and capacity rules', () => {
  it('records no_matching_skill when no agent has the skill', () => {
    const out = assignRequests([agent('A1', ['api'], 5)], [req({ id: 'R1', skill: 'security' })]);
    expect(out).toEqual([{ requestId: 'R1', agentId: null, reason: 'no_matching_skill' }]);
  });

  it('records no_capacity (not no_matching_skill) when skilled agents are too full', () => {
    const out = assignRequests([agent('A1', ['api'], 2)], [req({ id: 'R1', skill: 'api', effortPoints: 3 })]);
    expect(out).toEqual([{ requestId: 'R1', agentId: null, reason: 'no_capacity' }]);
  });

  it('allows an exact capacity fit', () => {
    const out = assignRequests([agent('A1', ['api'], 3)], [req({ id: 'R1', effortPoints: 3 })]);
    expect(out[0]).toMatchObject({ agentId: 'A1', reason: null });
  });

  it('ignores agents without the skill even when they have more capacity', () => {
    const out = assignRequests(
      [agent('A1', ['ui'], 5), agent('A2', ['api'], 1)],
      [req({ id: 'R1', skill: 'api', effortPoints: 1 })],
    );
    expect(out[0]).toMatchObject({ agentId: 'A2' });
  });
});

describe('agent choice', () => {
  it('prefers the agent with the most capacity remaining after assignment', () => {
    const out = assignRequests(
      [agent('A1', ['api'], 4), agent('A2', ['api'], 5)],
      [req({ id: 'R1', effortPoints: 3 })],
    );
    expect(out[0]).toMatchObject({ agentId: 'A2' }); // 2 left vs 1 left
  });

  it('breaks ties by lowest agent ID, regardless of input order', () => {
    const out = assignRequests(
      [agent('A3', ['api'], 4), agent('A1', ['api'], 4), agent('A2', ['api'], 4)],
      [req({ id: 'R1' })],
    );
    expect(out[0]).toMatchObject({ agentId: 'A1' });
  });

  it('tie-break compares IDs naturally (A2 before A10)', () => {
    const out = assignRequests([agent('A10', ['api'], 4), agent('A2', ['api'], 4)], [req({ id: 'R1' })]);
    expect(out[0]).toMatchObject({ agentId: 'A2' });
  });

  it('recomputes remaining capacity as the run progresses', () => {
    const agents = [agent('A1', ['api'], 3)];
    const out = assignRequests(agents, [
      req({ id: 'R1', priority: 1, effortPoints: 2 }),
      req({ id: 'R2', priority: 2, effortPoints: 2 }),
    ]);
    expect(out).toEqual([
      { requestId: 'R1', agentId: 'A1', reason: null },
      { requestId: 'R2', agentId: null, reason: 'no_capacity' },
    ]);
  });
});

describe('processing order', () => {
  const agents = [agent('A1', ['api'], 2)]; // room for exactly one effort-2 request

  it('serves priority 1 before priority 3 regardless of createdAt', () => {
    const out = assignRequests(agents, [
      req({ id: 'R1', priority: 3, effortPoints: 2, createdAt: '2026-11-10T08:00:00Z' }),
      req({ id: 'R2', priority: 1, effortPoints: 2, createdAt: '2026-11-10T12:00:00Z' }),
    ]);
    expect(out.find((o) => o.agentId)?.requestId).toBe('R2');
  });

  it('uses createdAt within the same priority', () => {
    const out = assignRequests(agents, [
      req({ id: 'R1', effortPoints: 2, createdAt: '2026-11-10T10:00:00Z' }),
      req({ id: 'R2', effortPoints: 2, createdAt: '2026-11-10T09:00:00Z' }),
    ]);
    expect(out.find((o) => o.agentId)?.requestId).toBe('R2');
  });

  it('uses request ID when priority and createdAt are equal (numeric, so R99 < R100)', () => {
    const t = '2026-11-10T09:00:00Z';
    const out = assignRequests(agents, [
      req({ id: 'R100', effortPoints: 2, createdAt: t }),
      req({ id: 'R99', effortPoints: 2, createdAt: t }),
    ]);
    expect(out.find((o) => o.agentId)?.requestId).toBe('R99');
    expect(compareIds('R99', 'R100')).toBeLessThan(0);
  });
});

describe('existing assignments and idempotency', () => {
  it('counts already-assigned effort against capacity and never reassigns', () => {
    const agents = [agent('A1', ['api'], 4), agent('A2', ['api'], 4)];
    const requests = [
      req({ id: 'R1', effortPoints: 4, assignedAgentId: 'A1' }), // A1 is full
      req({ id: 'R2', effortPoints: 2 }),
    ];
    const out = assignRequests(agents, requests);
    expect(out).toEqual([{ requestId: 'R2', agentId: 'A2', reason: null }]); // R1 untouched
  });

  it('a second run with no new requests changes nothing', () => {
    const agents = [agent('A1', ['api', 'ui'], 4), agent('A2', ['api'], 3)];
    const requests = [
      req({ id: 'R1', priority: 1, effortPoints: 3 }),
      req({ id: 'R2', skill: 'security' }),
      req({ id: 'R3', priority: 3, effortPoints: 5 }),
    ];
    const first = apply(requests, assignRequests(agents, requests));
    const second = apply(first, assignRequests(agents, first));
    expect(second).toEqual(first);
    // And the second pass hands out no new assignments.
    expect(assignRequests(agents, first).filter((o) => o.agentId !== null)).toHaveLength(0);
  });

  it('does not mutate its inputs', () => {
    const agents = [agent('A1', ['api'], 4)];
    const requests = [req({ id: 'R1' })];
    const before = JSON.stringify({ agents, requests });
    assignRequests(agents, requests);
    expect(JSON.stringify({ agents, requests })).toBe(before);
  });
});
