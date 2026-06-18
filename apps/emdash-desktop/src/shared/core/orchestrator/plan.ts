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
  /** Ids of steps that must complete before this one starts (enables fan-out + chaining). */
  dependsOn: z.array(z.string()).optional(),
  /** Child task spawned for this step; set once dispatched. */
  childTaskId: z.string().optional(),
  status: orchestratorStepStatusSchema,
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
