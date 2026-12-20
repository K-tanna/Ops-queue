import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createStore, type Store } from '../lib/db';

const open: Store[] = [];
const mem = () => {
  const s = createStore(':memory:');
  open.push(s);
  return s;
};
afterEach(() => {
  while (open.length) {
    try {
      open.pop()!.close();
    } catch {
      /* already closed */
    }
  }
});

describe('seed data and the full assignment run', () => {
  it('loads 3 agents and 9 unassigned requests on first run', () => {
    const s = mem();
    expect(s.listAgents()).toHaveLength(3);
    const reqs = s.listRequests();
    expect(reqs).toHaveLength(9);
    expect(reqs.every((r) => r.assignedAgentId === null && r.unassignedReason === null)).toBe(true);
  });

  it('produces the expected assignments for the seed', () => {
    const s = mem();
    const summary = s.runAssignment();
    const byId = Object.fromEntries(s.listRequests().map((r) => [r.id, r]));

    expect(summary.assignedCount).toBe(6);
    expect(summary.unassignedIds.sort()).toEqual(['R105', 'R106', 'R108']);

    expect(byId.R101.assignedAgentId).toBe('A2');
    expect(byId.R103.assignedAgentId).toBe('A3');
    expect(byId.R102.assignedAgentId).toBe('A1');
    expect(byId.R107.assignedAgentId).toBe('A1');
    expect(byId.R104.assignedAgentId).toBe('A2');
    expect(byId.R109.assignedAgentId).toBe('A2'); // tie A2/A3 -> lowest ID
    expect(byId.R105.unassignedReason).toBe('no_matching_skill');
    expect(byId.R106.unassignedReason).toBe('no_capacity');
    expect(byId.R108.unassignedReason).toBe('no_capacity');

    // No agent is ever over capacity.
    for (const a of s.listAgents()) expect(a.remaining).toBeGreaterThanOrEqual(0);
  });

  it('a second run with no new requests leaves state identical and assigns nothing', () => {
    const s = mem();
    s.runAssignment();
    const snapshot = JSON.stringify({ r: s.listRequests(), a: s.listAgents() });
    const again = s.runAssignment();
    expect(again.assignedCount).toBe(0);
    expect(again.unassignedIds.sort()).toEqual(['R105', 'R106', 'R108']);
    expect(JSON.stringify({ r: s.listRequests(), a: s.listAgents() })).toBe(snapshot);
  });

  it('assigns a new request on a later run without moving existing assignments', () => {
    const s = mem();
    s.runAssignment();
    const before = Object.fromEntries(s.listRequests().map((r) => [r.id, r.assignedAgentId]));
    const created = s.createRequest({ title: 'Late UI task', priority: 1, skill: 'ui', effortPoints: 1 });
    s.runAssignment();
    const after = Object.fromEntries(s.listRequests().map((r) => [r.id, r.assignedAgentId]));
    for (const [id, agent] of Object.entries(before)) {
      if (agent !== null) expect(after[id]).toBe(agent);
    }
    expect(created.id).toBe('R110');
  });
});

describe('requests', () => {
  it('generates unique sequential IDs and server-side createdAt', () => {
    const s = mem();
    const a = s.createRequest({ title: 'First new one', priority: 2, skill: 'api', effortPoints: 1 });
    const b = s.createRequest({ title: 'Second new one', priority: 2, skill: 'api', effortPoints: 1 });
    expect(a.id).not.toBe(b.id);
    expect([a.id, b.id]).toEqual(['R110', 'R111']);
    expect(Number.isNaN(Date.parse(a.createdAt))).toBe(false);
  });

  it('filters by priority and assignment', () => {
    const s = mem();
    s.runAssignment();
    expect(s.listRequests({ priority: 1 }).every((r) => r.priority === 1)).toBe(true);
    expect(s.listRequests({ assignment: 'assigned' })).toHaveLength(6);
    expect(s.listRequests({ assignment: 'unassigned' })).toHaveLength(3);
    expect(s.listRequests({ priority: 1, assignment: 'unassigned' }).map((r) => r.id)).toEqual(['R105']);
  });
});

describe('persistence', () => {
  it('keeps requests and assignments across a restart, and does not re-seed', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opsq-'));
    const file = path.join(dir, 'ops.db');
    try {
      const first = createStore(file);
      first.createRequest({ title: 'Survives restart', priority: 3, skill: 'data', effortPoints: 1 });
      first.runAssignment();
      const snapshot = JSON.stringify(first.listRequests());
      first.close();

      const second = createStore(file); // "restart"
      open.push(second);
      expect(second.listRequests()).toHaveLength(10);
      expect(JSON.stringify(second.listRequests())).toBe(snapshot);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
