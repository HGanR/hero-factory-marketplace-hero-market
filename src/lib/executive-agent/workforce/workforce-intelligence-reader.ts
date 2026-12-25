import "server-only";

import {
  collectWorkforceIntelligence,
} from "./workforce-intelligence";

import {
  readExecutiveWorkforceRegistry,
} from "./workforce-reader";

import {
  readExecutiveTownAssignments,
} from "./workforce-town-assignment-reader";

export async function readExecutiveWorkforceIntelligence(
  ownerUserId: number
) {
  return collectWorkforceIntelligence(ownerUserId, {
    environment: process.env.VERCEL_ENV,
    readWorkforce: readExecutiveWorkforceRegistry,
    readTown: readExecutiveTownAssignments,
  });
}

export type ExecutiveWorkforceIntelligence =
  Awaited<ReturnType<
    typeof readExecutiveWorkforceIntelligence
  >>;
