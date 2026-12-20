import { describe, expect, it } from 'vitest';
import { validateNewRequest } from '../lib/validate';

const valid = { title: 'Fix the login bug', priority: 1, skill: 'api', effortPoints: 3 };

describe('validateNewRequest', () => {
  it('accepts a valid request and trims the title', () => {
    const r = validateNewRequest({ ...valid, title: '  Fix the login bug  ' });
    expect(r).toEqual({ ok: true, value: valid });
  });

  it.each([null, 'text', 42, [], undefined])('rejects a non-object body: %j', (body) => {
    expect(validateNewRequest(body).ok).toBe(false);
  });

  it('enforces title length 3-120 (after trimming)', () => {
    expect(validateNewRequest({ ...valid, title: 'ab' }).ok).toBe(false);
    expect(validateNewRequest({ ...valid, title: '  ab  ' }).ok).toBe(false);
    expect(validateNewRequest({ ...valid, title: 'abc' }).ok).toBe(true);
    expect(validateNewRequest({ ...valid, title: 'x'.repeat(120) }).ok).toBe(true);
    expect(validateNewRequest({ ...valid, title: 'x'.repeat(121) }).ok).toBe(false);
    expect(validateNewRequest({ ...valid, title: 123 }).ok).toBe(false);
  });

  it.each([0, 4, 1.5, '1', null])('rejects priority %j', (priority) => {
    expect(validateNewRequest({ ...valid, priority }).ok).toBe(false);
  });

  it('rejects unknown skills', () => {
    expect(validateNewRequest({ ...valid, skill: 'devops' }).ok).toBe(false);
    expect(validateNewRequest({ ...valid, skill: undefined }).ok).toBe(false);
  });

  it.each([0, 6, 2.5, '3', -1])('rejects effortPoints %j', (effortPoints) => {
    expect(validateNewRequest({ ...valid, effortPoints }).ok).toBe(false);
  });

  it('reports every bad field at once', () => {
    const r = validateNewRequest({ title: '', priority: 9, skill: 'x', effortPoints: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field).sort()).toEqual(['effortPoints', 'priority', 'skill', 'title']);
  });
});
