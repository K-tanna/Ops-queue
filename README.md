# QuickOps Ops Queue

A small request triage and assignment app: add requests, see their state, and run a deterministic assignment.
Next.js 14 (App Router) + TypeScript, SQLite via `better-sqlite3`, tests with Vitest.

## Setup and run

Requires Node 18+.

```bash
npm install
npm run dev          # http://localhost:3000  (dev)
# or
npm run build && npm start
npm test             # 40 tests
```

The database is created at `data/ops.db` on first run and seeded from `data/seed.json`.
Set `OPS_DB_PATH` to use a different file. To reset, stop the server and delete `data/ops.db*`.

## Screenshot

![Ops Queue screenshot](docs/screenshot.jpg)

## API

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/agents` | Agents with `used` and `remaining` capacity |
| GET | `/api/requests?priority=1\|2\|3&assignment=assigned\|unassigned` | Requests with `assignedAgentId` / `unassignedReason`; filters optional |
| POST | `/api/requests` | Create a request: `{ title, priority, skill, effortPoints }`. `201` on success |
| POST | `/api/assign` | Run assignment. Returns `{ assignedCount, assigned[], unassignedCount, unassignedIds[], unassigned[{requestId, reason}] }` |

Errors: malformed JSON -> `400 invalid_json`; bad fields -> `400 validation_failed` with per-field `details`;
bad query filter -> `400 invalid_query`. Wrong HTTP method -> `405`.

## Design Notes

**Data model.** Two tables. `agents(id, name, skills JSON, capacity)` and
`requests(id, title, priority, skill, effort_points, created_at, assigned_agent_id, unassigned_reason)`.
An assignment is just `assigned_agent_id` on the request, so "remaining capacity" is always derived
(`capacity - SUM(effort of requests assigned to the agent)`) and can never drift out of sync. CHECK constraints
mirror the validation rules, and a CHECK ensures a request cannot be both assigned and have an unassigned reason.

**Algorithm** (`lib/assign.ts`, a pure function with no I/O). Take only unassigned requests, sort by
priority, then createdAt, then ID (IDs compared numerically, so R99 < R100). For each request: if no agent has
the skill -> `no_matching_skill`; otherwise keep agents whose remaining capacity >= effort, and if none ->
`no_capacity`; otherwise pick the agent with the most capacity left after assignment, ties to the lowest agent ID.
Remaining capacity is updated as the run progresses. The DB layer writes the result in one transaction, and the
UPDATE is guarded with `assigned_agent_id IS NULL`, so an existing assignment can never be overwritten.

**Idempotency.** Assigned requests are never reprocessed, and unassigned ones are recomputed from the same inputs,
so a second run with no new requests yields identical state and `assignedCount: 0`.

**Assumptions.**
- Capacity is a fixed budget per agent. Effort of already-assigned requests (from earlier runs too) is subtracted.
- Unassigned requests are retried on every run, and their reason is refreshed. A request that has never been through
  a run shows as "Not assigned yet" (no reason stored), not as an error.
- A new higher-priority request can take capacity before older, lower-priority *unassigned* requests are retried,
  but it never displaces an existing assignment.
- Request IDs are `R<n>`, with n = highest existing number + 1. `createdAt` is set by the server.
- `seed.json` was reconstructed from the table on page 3 of the brief.

**One improvement with more time.** Use optimistic concurrency / a run log: record each assignment run (timestamp,
counts, reasons) so the UI can show history, and add an API-level integration test that boots the route handlers
against a temp database (currently API behavior is covered by the store/validation tests plus a manual smoke test).

## Use of AI tools

This solution was Not built with the help of generative AI

## Time spent and incomplete items

- Time spent: 3 hours
- Screenshot of the queue: added at `docs/screenshot.jpg`

