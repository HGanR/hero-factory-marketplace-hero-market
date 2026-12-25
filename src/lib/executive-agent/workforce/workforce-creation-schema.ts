import { z } from "zod";

import {
  WorkforceAgentDesignSchema,
} from "./workforce-agent-design";

export const WorkforceAgentCreationPayloadSchema =
  z.object({
    design: WorkforceAgentDesignSchema,
  }).strict();
