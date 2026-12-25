import { assertGovernedCreationIdentity } from "./workforce-creation-identity";
import { z } from "zod";
import {
  buildWorkforceAgentDraft,
} from "./workforce-agent-design";

import {
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-creation-schema";

export {
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-creation-schema";



const IdentitySchema = z.object({
  agentId: z.string().uuid().refine(value => {
    try {
      assertGovernedCreationIdentity(value);
      return true;
    } catch {
      return false;
    }
  }, "Invalid governed workforce identity."),
  adminUserId: z.number().int().positive()
    .max(Number.MAX_SAFE_INTEGER),
}).strict();

export function buildWorkforceAgentInsert(
  identity: unknown,
  raw: unknown
) {
  const scope = IdentitySchema.parse(identity);

  const payload =
    WorkforceAgentCreationPayloadSchema.parse(raw);

  const draft = buildWorkforceAgentDraft(payload.design);

  return {
    id: scope.agentId,
    userId: scope.adminUserId,
    name: draft.name,
    description: draft.description,
    systemPrompt: draft.systemPrompt,
    agentRuntimeType: draft.agentRuntimeType,
    status: "draft" as const,
    toolsJson: JSON.stringify({
      permissions: [],
      knowledgeSources: [],
      workforceGovernance: {
        version: draft.version,
        role: draft.role,
        activationRequiresSeparateApproval: true,
        buildingAssignmentRequiresSeparateApproval: true,
        operationalAuthority: false,
      },
    }),
  };
}
