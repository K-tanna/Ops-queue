import { SKILLS, type FieldError, type NewRequestInput, type Priority, type Skill } from './types';

export type ValidationResult =
  | { ok: true; value: NewRequestInput }
  | { ok: false; errors: FieldError[] };

export function validateNewRequest(input: unknown): ValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: [{ field: 'body', message: 'Body must be a JSON object.' }] };
  }
  const body = input as Record<string, unknown>;
  const errors: FieldError[] = [];

  let title = '';
  if (typeof body.title !== 'string') {
    errors.push({ field: 'title', message: 'Title is required and must be a string.' });
  } else {
    title = body.title.trim();
    if (title.length < 3 || title.length > 120) {
      errors.push({ field: 'title', message: 'Title must be 3-120 characters.' });
    }
  }

  const priority = body.priority;
  if (priority !== 1 && priority !== 2 && priority !== 3) {
    errors.push({ field: 'priority', message: 'Priority must be the number 1, 2 or 3.' });
  }

  const skill = body.skill;
  if (typeof skill !== 'string' || !(SKILLS as readonly string[]).includes(skill)) {
    errors.push({ field: 'skill', message: `Skill must be one of: ${SKILLS.join(', ')}.` });
  }

  const effort = body.effortPoints;
  if (typeof effort !== 'number' || !Number.isInteger(effort) || effort < 1 || effort > 5) {
    errors.push({ field: 'effortPoints', message: 'Effort points must be a whole number from 1 to 5.' });
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      priority: priority as Priority,
      skill: skill as Skill,
      effortPoints: effort as number,
    },
  };
}
