import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import seed from '../data/seed.json';
import { assignRequests, compareRequests } from './assign';
import type {
  Agent,
  AgentView,
  NewRequestInput,
  Priority,
  QueueRequest,
  RunSummary,
  Skill,
  UnassignedReason,
} from './types';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agents (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  skills    TEXT NOT NULL,            -- JSON array of skill names
  capacity  INTEGER NOT NULL CHECK (capacity >= 0)
);
CREATE TABLE IF NOT EXISTS requests (
  id                 TEXT PRIMARY KEY,
  title              TEXT NOT NULL,
  priority           INTEGER NOT NULL CHECK (priority IN (1, 2, 3)),
  skill              TEXT NOT NULL CHECK (skill IN ('api', 'ui', 'data', 'security')),
  effort_points      INTEGER NOT NULL CHECK (effort_points BETWEEN 1 AND 5),
  created_at         TEXT NOT NULL,
  assigned_agent_id  TEXT REFERENCES agents(id),
  unassigned_reason  TEXT CHECK (unassigned_reason IN ('no_matching_skill', 'no_capacity')),
  CHECK (assigned_agent_id IS NULL OR unassigned_reason IS NULL)
);
`;

interface RequestRow {
  id: string;
  title: string;
  priority: number;
  skill: string;
  effort_points: number;
  created_at: string;
  assigned_agent_id: string | null;
  unassigned_reason: string | null;
}

function toRequest(row: RequestRow): QueueRequest {
  return {
    id: row.id,
    title: row.title,
    priority: row.priority as Priority,
    skill: row.skill as Skill,
    effortPoints: row.effort_points,
    createdAt: row.created_at,
    assignedAgentId: row.assigned_agent_id,
    unassignedReason: row.unassigned_reason as UnassignedReason | null,
  };
}

export interface RequestFilter {
  priority?: Priority;
  assignment?: 'assigned' | 'unassigned';
}

export function createStore(dbPath: string) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);

  // Load seed data only on first run (empty database).
  db.transaction(() => {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM agents').get() as { n: number };
    const { m } = db.prepare('SELECT COUNT(*) AS m FROM requests').get() as { m: number };
    if (n > 0 || m > 0) return;
    const insertAgent = db.prepare('INSERT INTO agents (id, name, skills, capacity) VALUES (?, ?, ?, ?)');
    for (const a of seed.agents) insertAgent.run(a.id, a.name, JSON.stringify(a.skills), a.capacity);
    const insertRequest = db.prepare(
      'INSERT INTO requests (id, title, priority, skill, effort_points, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const r of seed.requests) {
      insertRequest.run(r.id, r.title, r.priority, r.skill, r.effortPoints, new Date(r.createdAt).toISOString());
    }
  })();

  function readAgents(): Agent[] {
    const rows = db.prepare('SELECT id, name, skills, capacity FROM agents ORDER BY id').all() as {
      id: string;
      name: string;
      skills: string;
      capacity: number;
    }[];
    return rows.map((r) => ({ id: r.id, name: r.name, skills: JSON.parse(r.skills) as Skill[], capacity: r.capacity }));
  }

  function readRequests(filter: RequestFilter = {}): QueueRequest[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.priority !== undefined) {
      where.push('priority = ?');
      params.push(filter.priority);
    }
    if (filter.assignment === 'assigned') where.push('assigned_agent_id IS NOT NULL');
    if (filter.assignment === 'unassigned') where.push('assigned_agent_id IS NULL');
    const sql = `SELECT * FROM requests ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
    const rows = db.prepare(sql).all(...params) as RequestRow[];
    return rows.map(toRequest).sort(compareRequests);
  }

  return {
    listAgents(): AgentView[] {
      const usedRows = db
        .prepare(
          'SELECT assigned_agent_id AS id, SUM(effort_points) AS used FROM requests WHERE assigned_agent_id IS NOT NULL GROUP BY assigned_agent_id',
        )
        .all() as { id: string; used: number }[];
      const used = new Map(usedRows.map((r) => [r.id, r.used]));
      return readAgents().map((a) => ({
        ...a,
        used: used.get(a.id) ?? 0,
        remaining: a.capacity - (used.get(a.id) ?? 0),
      }));
    },

    listRequests: readRequests,

    createRequest(input: NewRequestInput): QueueRequest {
      return db.transaction(() => {
        // Next ID = highest existing numeric suffix + 1 (R101..R109 -> R110).
        const ids = db.prepare('SELECT id FROM requests').all() as { id: string }[];
        const max = ids.reduce((acc, { id }) => {
          const m = /^R(\d+)$/.exec(id);
          return m ? Math.max(acc, Number(m[1])) : acc;
        }, 100);
        const id = `R${max + 1}`;
        const createdAt = new Date().toISOString();
        db.prepare(
          'INSERT INTO requests (id, title, priority, skill, effort_points, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(id, input.title, input.priority, input.skill, input.effortPoints, createdAt);
        return {
          id,
          title: input.title,
          priority: input.priority,
          skill: input.skill,
          effortPoints: input.effortPoints,
          createdAt,
          assignedAgentId: null,
          unassignedReason: null,
        };
      })();
    },

    /** Runs the assignment inside one transaction so a run is all-or-nothing. */
    runAssignment(): RunSummary {
      return db.transaction(() => {
        const outcomes = assignRequests(readAgents(), readRequests());
        // The "assigned_agent_id IS NULL" guard means an existing assignment can never be overwritten.
        const update = db.prepare(
          'UPDATE requests SET assigned_agent_id = ?, unassigned_reason = ? WHERE id = ? AND assigned_agent_id IS NULL',
        );
        const summary: RunSummary = {
          assignedCount: 0,
          assigned: [],
          unassignedCount: 0,
          unassignedIds: [],
          unassigned: [],
        };
        for (const o of outcomes) {
          update.run(o.agentId, o.reason, o.requestId);
          if (o.agentId !== null) {
            summary.assigned.push({ requestId: o.requestId, agentId: o.agentId });
          } else {
            summary.unassigned.push({ requestId: o.requestId, reason: o.reason });
          }
        }
        summary.assignedCount = summary.assigned.length;
        summary.unassignedCount = summary.unassigned.length;
        summary.unassignedIds = summary.unassigned.map((u) => u.requestId);
        return summary;
      })();
    },

    close() {
      db.close();
    },
  };
}

export type Store = ReturnType<typeof createStore>;

// One connection per server process (survives Next.js dev hot reloads).
const globalForStore = globalThis as unknown as { __opsStore?: Store };

export function getStore(): Store {
  if (!globalForStore.__opsStore) {
    const file = process.env.OPS_DB_PATH ?? path.join(process.cwd(), 'data', 'ops.db');
    globalForStore.__opsStore = createStore(file);
  }
  return globalForStore.__opsStore;
}
