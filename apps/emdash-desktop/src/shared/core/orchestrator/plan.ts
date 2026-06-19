import z from 'zod';
import { AGENT_PROVIDER_IDS } from '@shared/core/agents/agent-provider-registry';
import { defineVersionedSchema } from '@shared/lib/versioned-schema/versioned-schema';

const providerIdSchema = z.enum(AGENT_PROVIDER_IDS);

export const orchestratorStepStatusSchema = z.enum([
  'pending',
  'running',
  'completed',
  'failed',
  'skipped',
]);
export type OrchestratorStepStatus = z.infer<typeof orchestratorStepStatusSchema>;

/** One sub-task in an orchestrator plan: what to do, by whom, and its state. */
export const orchestratorStepSchema = z.object({
  id: z.string(),
  title: z.string(),
  prompt: z.string(),
  provider: providerIdSchema,
  /** Model id (e.g. 'opus'); undefined = the agent's own default. */
  model: z.string().optional(),
  /** Permission mode (e.g. 'plan'); undefined = the agent's own default (Agent mode). */
  permissionMode: z.string().optional(),
  /** Ids of steps that must complete before this one starts (enables fan-out + chaining). */
  dependsOn: z.array(z.string()).optional(),
  /** Shared pipeline workspace task this step runs in; set once dispatched. */
  childTaskId: z.string().optional(),
  /** Conversation spawned for this step inside the shared workspace; set once dispatched. */
  childConversationId: z.string().optional(),
  status: orchestratorStepStatusSchema,
  /** Human-readable reason a step failed; set when status becomes 'failed'. */
  error: z.string().optional(),
});
export type OrchestratorStep = z.infer<typeof orchestratorStepSchema>;

const planV1Schema = z.object({
  version: z.literal('1'),
  /** The natural-language mission the plan was generated from. */
  mission: z.string(),
  /** Lifecycle of the plan as a whole. */
  status: z.enum(['draft', 'awaiting-approval', 'running', 'done', 'failed', 'cancelled']),
  steps: z.array(orchestratorStepSchema),
});

/**
 * Versioned schema for an orchestrator plan, stored as JSON on the orchestrator
 * task's config (no SQL migration needed). See ADR 0003.
 */
export const orchestratorPlan = defineVersionedSchema().initial('1', planV1Schema).build();

export const orchestratorPlanSchema = orchestratorPlan.schema;
export type OrchestratorPlan = typeof orchestratorPlan.Type;

/** Steps whose dependencies are all completed and are ready to be dispatched. */
export function readySteps(plan: OrchestratorPlan): OrchestratorStep[] {
  const completed = new Set(plan.steps.filter((s) => s.status === 'completed').map((s) => s.id));
  return plan.steps.filter(
    (s) => s.status === 'pending' && (s.dependsOn ?? []).every((dep) => completed.has(dep))
  );
}

/** A step before it enters a plan: no runtime state (status/childTaskId) yet. */
export type DraftStep = Omit<OrchestratorStep, 'status' | 'childTaskId'>;

/**
 * Build a fresh plan from a mission and its draft steps. Every step starts
 * `pending` and the plan starts `awaiting-approval` — nothing is dispatched until
 * the user approves (CLAUDE.md §7, ADR 0003 §3). Callers should run
 * `validatePlanDependencies` before approval to reject cyclic/unknown references.
 */
export function buildInitialPlan(mission: string, steps: DraftStep[]): OrchestratorPlan {
  return {
    version: '1',
    mission,
    status: 'awaiting-approval',
    steps: steps.map((s) => ({ ...s, status: 'pending' as const })),
  };
}

/** A structural problem in a plan's step graph that would block or break execution. */
export type PlanDependencyError =
  | { type: 'duplicate-step-id'; stepId: string }
  | { type: 'unknown-dependency'; stepId: string; dependsOn: string }
  | { type: 'self-dependency'; stepId: string }
  | { type: 'cycle'; stepIds: string[] };

/**
 * Validate a plan's dependency graph so the fan-out can never deadlock. Detects
 * duplicate step ids, references to non-existent steps, self-dependencies, and
 * cycles (via Kahn's algorithm — any step that never reaches in-degree 0 is in a
 * cycle). Returns an empty array when the plan is structurally sound.
 */
export function validatePlanDependencies(plan: OrchestratorPlan): PlanDependencyError[] {
  const errors: PlanDependencyError[] = [];

  // Duplicate ids — a malformed plan; later checks assume ids are unique.
  const seen = new Set<string>();
  for (const step of plan.steps) {
    if (seen.has(step.id)) errors.push({ type: 'duplicate-step-id', stepId: step.id });
    seen.add(step.id);
  }

  const ids = new Set(plan.steps.map((s) => s.id));

  // Unknown + self dependencies. Edges that fail these are excluded from cycle
  // detection below so a single bad ref doesn't masquerade as a cycle.
  const indegree = new Map<string, number>(plan.steps.map((s) => [s.id, 0]));
  const dependents = new Map<string, string[]>(plan.steps.map((s) => [s.id, []]));
  for (const step of plan.steps) {
    for (const dep of step.dependsOn ?? []) {
      if (dep === step.id) {
        errors.push({ type: 'self-dependency', stepId: step.id });
        continue;
      }
      if (!ids.has(dep)) {
        errors.push({ type: 'unknown-dependency', stepId: step.id, dependsOn: dep });
        continue;
      }
      // Edge dep -> step: step depends on dep, so dep must run first.
      indegree.set(step.id, (indegree.get(step.id) ?? 0) + 1);
      dependents.get(dep)!.push(step.id);
    }
  }

  // Kahn's algorithm: peel off zero-in-degree nodes. Anything left has a cycle.
  const queue = plan.steps.filter((s) => (indegree.get(s.id) ?? 0) === 0).map((s) => s.id);
  let processed = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    processed += 1;
    for (const next of dependents.get(id) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }
  if (processed < plan.steps.length) {
    const stuck = plan.steps.filter((s) => (indegree.get(s.id) ?? 0) > 0).map((s) => s.id);
    errors.push({ type: 'cycle', stepIds: stuck });
  }

  return errors;
}
