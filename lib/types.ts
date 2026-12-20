export const SKILLS = ['api', 'ui', 'data', 'security'] as const;
export type Skill = (typeof SKILLS)[number];

export type Priority = 1 | 2 | 3;
export type UnassignedReason = 'no_matching_skill' | 'no_capacity';

export interface Agent {
  id: string;
  name: string;
  skills: Skill[];
  capacity: number;
}

export interface AgentView extends Agent {
  used: number;
  remaining: number;
}

export interface QueueRequest {
  id: string;
  title: string;
  priority: Priority;
  skill: Skill;
  effortPoints: number;
  createdAt: string;
  /** null while the request is unassigned. */
  assignedAgentId: string | null;
  /** null until an assignment run has tried (and failed) to place it. */
  unassignedReason: UnassignedReason | null;
}

export interface NewRequestInput {
  title: string;
  priority: Priority;
  skill: Skill;
  effortPoints: number;
}

export interface FieldError {
  field: string;
  message: string;
}

export interface RunSummary {
  assignedCount: number;
  assigned: { requestId: string; agentId: string }[];
  unassignedCount: number;
  unassignedIds: string[];
  unassigned: { requestId: string; reason: UnassignedReason }[];
}
