'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { SKILLS } from '../lib/types';
import type { AgentView, FieldError, QueueRequest, RunSummary, UnassignedReason } from '../lib/types';

const PRIORITY_LABEL: Record<number, string> = { 1: 'P1 · High', 2: 'P2 · Medium', 3: 'P3 · Low' };

function reasonText(reason: UnassignedReason, skill: string): string {
  return reason === 'no_matching_skill'
    ? `no_matching_skill: no agent has the "${skill}" skill`
    : 'no_capacity: skilled agents lack enough capacity';
}

type Banner = { kind: 'ok' | 'err'; text: string; items?: string[] } | null;

export default function Page() {
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [requests, setRequests] = useState<QueueRequest[]>([]);
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [running, setRunning] = useState(false);

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('2');
  const [skill, setSkill] = useState<string>('api');
  const [effort, setEffort] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams();
      if (priorityFilter !== 'all') qs.set('priority', priorityFilter);
      if (assignmentFilter !== 'all') qs.set('assignment', assignmentFilter);
      const [a, r] = await Promise.all([fetch('/api/agents'), fetch(`/api/requests?${qs}`)]);
      if (!a.ok || !r.ok) throw new Error(`Server responded ${a.ok ? r.status : a.status}`);
      setAgents((await a.json()).agents);
      setRequests((await r.json()).requests);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the queue.');
    } finally {
      setLoading(false);
    }
  }, [priorityFilter, assignmentFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function runAssignment() {
    setRunning(true);
    setBanner(null);
    try {
      const res = await fetch('/api/assign', { method: 'POST' });
      if (!res.ok) throw new Error(`Server responded ${res.status}`);
      const s: RunSummary = await res.json();
      setBanner({
        kind: 'ok',
        text:
          s.assignedCount === 0
            ? `No new assignments. ${s.unassignedCount} request(s) remain unassigned.`
            : `Assigned ${s.assignedCount} request(s). ${s.unassignedCount} remain unassigned.`,
        items: s.unassigned.map((u) => {
          const skillName = requests.find((r) => r.id === u.requestId)?.skill ?? '';
          return `${u.requestId}: ${reasonText(u.reason, skillName)}`;
        }),
      });
      await load();
    } catch (e) {
      setBanner({ kind: 'err', text: `Assignment failed. ${e instanceof Error ? e.message : ''}` });
    } finally {
      setRunning(false);
    }
  }

  async function createRequest(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFieldErrors({});
    setBanner(null);
    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, priority: Number(priority), skill, effortPoints: Number(effort) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 400 && Array.isArray(data.details)) {
        const map: Record<string, string> = {};
        for (const d of data.details as FieldError[]) map[d.field] = d.message;
        setFieldErrors(map);
        setBanner({ kind: 'err', text: 'Please fix the highlighted fields.' });
        return;
      }
      if (!res.ok) throw new Error(data.message ?? `Server responded ${res.status}`);
      setBanner({ kind: 'ok', text: `Created ${data.id}. Run assignment to place it.` });
      setTitle('');
      await load();
    } catch (err) {
      setBanner({ kind: 'err', text: `Could not create request. ${err instanceof Error ? err.message : ''}` });
    } finally {
      setSubmitting(false);
    }
  }

  const agentName = (id: string | null) => agents.find((a) => a.id === id)?.name ?? id;

  return (
    <main>
      <div className="topbar">
        <div>
          <h1>Ops Queue</h1>
          <p className="sub">Triage requests and assign them to available agents.</p>
        </div>
        <button onClick={runAssignment} disabled={running}>
          {running ? 'Running…' : 'Run assignment'}
        </button>
      </div>

      <div aria-live="polite">
        {banner && (
          <div className={`banner ${banner.kind}`} role={banner.kind === 'err' ? 'alert' : 'status'}>
            {banner.text}
            {banner.items && banner.items.length > 0 && (
              <ul>
                {banner.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <section className="panel" aria-label="Agents">
        <h2>Agents</h2>
        <div className="agents">
          {agents.map((a) => (
            <div className="agent" key={a.id}>
              <div className="name">
                {a.name} <span className="meta">({a.id})</span>
              </div>
              <div className="meta">{a.skills.join(', ')}</div>
              <div className="bar" aria-hidden>
                <span style={{ width: `${a.capacity ? (a.used / a.capacity) * 100 : 0}%` }} />
              </div>
              <div className="meta">
                {a.used}/{a.capacity} points used · {a.remaining} left
              </div>
            </div>
          ))}
          {agents.length === 0 && !loading && <div className="empty">No agents.</div>}
        </div>
      </section>

      <section className="panel" aria-label="Add request">
        <h2>Add a request</h2>
        <form className="new" onSubmit={createRequest}>
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" aria-invalid={!!fieldErrors.title} />
            {fieldErrors.title && <span className="field-error">{fieldErrors.title}</span>}
          </label>
          <label>
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="1">1 – High</option>
              <option value="2">2 – Medium</option>
              <option value="3">3 – Low</option>
            </select>
            {fieldErrors.priority && <span className="field-error">{fieldErrors.priority}</span>}
          </label>
          <label>
            Skill
            <select value={skill} onChange={(e) => setSkill(e.target.value)}>
              {SKILLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {fieldErrors.skill && <span className="field-error">{fieldErrors.skill}</span>}
          </label>
          <label>
            Effort (1–5)
            <select value={effort} onChange={(e) => setEffort(e.target.value)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {fieldErrors.effortPoints && <span className="field-error">{fieldErrors.effortPoints}</span>}
          </label>
          <div className="submit-cell">
            <button type="submit" disabled={submitting}>
              {submitting ? 'Adding…' : 'Add request'}
            </button>
          </div>
        </form>
      </section>

      <section aria-label="Requests">
        <div className="filters">
          <label>
            Priority
            <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
              <option value="all">All priorities</option>
              <option value="1">1 – High</option>
              <option value="2">2 – Medium</option>
              <option value="3">3 – Low</option>
            </select>
          </label>
          <label>
            Assignment
            <select value={assignmentFilter} onChange={(e) => setAssignmentFilter(e.target.value)}>
              <option value="all">All</option>
              <option value="assigned">Assigned</option>
              <option value="unassigned">Unassigned</option>
            </select>
          </label>
          <span className="count">{loading ? '' : `${requests.length} request(s)`}</span>
        </div>

        {loadError && (
          <div className="banner err" role="alert">
            Could not load the queue: {loadError}{' '}
            <button className="secondary" onClick={load}>
              Retry
            </button>
          </div>
        )}
        {loading && requests.length === 0 && <div className="loading">Loading queue…</div>}
        {!loading && !loadError && requests.length === 0 && <div className="empty">No requests match these filters.</div>}

        <div className="list">
          {requests.map((r) => (
            <article className="card" key={r.id}>
              <span className="id">{r.id}</span>
              <span className="title">{r.title}</span>
              <div className="details">
                <span className={`badge p${r.priority}`}>{PRIORITY_LABEL[r.priority]}</span>
                <span>skill: {r.skill}</span>
                <span>effort: {r.effortPoints}</span>
              </div>
              <div className="status">
                {r.assignedAgentId ? (
                  <span className="chip assigned">Assigned to {agentName(r.assignedAgentId)}</span>
                ) : r.unassignedReason ? (
                  <>
                    <span className="chip unassigned">Unassigned</span>
                    <span className="reason">{reasonText(r.unassignedReason, r.skill)}</span>
                  </>
                ) : (
                  <span className="chip pending">Not assigned yet</span>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
