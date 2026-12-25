import { NextRequest, NextResponse } from "next/server";
import {
  validateWorkforceCreationConfirmation,
} from "@/lib/executive-agent/workforce/workforce-creation-confirmation";
import {
  readWorkforceConfirmationBody,
} from "@/lib/executive-agent/workforce/workforce-confirmation-body";

import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { getSchemaDb as getDb } from "@/lib/db";
import { executeExecutiveAuthorizedAction } from "@/lib/executive-agent/executive-action-executors";
import { claimPersistedExecutionAuthority } from "@/lib/executive-agent/executive-persisted-authority";
import {
  getExecutiveApprovalById,
  setExecutiveApprovalStatus,
} from "@/lib/executive-agent/executive-agent-approvals-store";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

export async function POST(_req: NextRequest, ctx: RouteCtx) {
  const adminUserId = await getExecutiveAdminUserId(_req);
  if (adminUserId == null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const db = await getDb();
  const row = await getExecutiveApprovalById(db, id, adminUserId);
  if (!row) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  if (row.status !== "pending") {
    return NextResponse.json({ error: "INVALID_STATE", message: "Only pending approvals can be approved." }, { status: 409 });
  }

  if (row.proposedAction === "createWorkforceAgent") {
    const confirmation =
      await readWorkforceConfirmationBody(_req);

    const validated =
      validateWorkforceCreationConfirmation(
        adminUserId,
        row,
        confirmation
      );

    if (!validated.ok) {
      return NextResponse.json(
        {
          error: validated.reason,
          message:
            "Review and confirm the exact pending workforce design.",
        },
        { status: 409 }
      );
    }

    // Deliberate containment: confirmation does not
    // authorize execution until database isolation
    // and remaining runtime boundaries are verified.
    return NextResponse.json(
      {
        error: "WORKFORCE_EXECUTION_DISABLED",
        message:
          "Design confirmation validated. Workforce execution remains disabled.",
      },
      { status: 409 }
    );
  }

  const authority = await claimPersistedExecutionAuthority(
    db, { adminUserId, reviewedApproval: row }
  );

  if (!authority) {
    return NextResponse.json({ error: "INVALID_STATE", message: "This approval was already claimed." }, { status: 409 });
  }

  const exec = await executeExecutiveAuthorizedAction(
    db, { adminUserId, authority }
  );

  await setExecutiveApprovalStatus(db, id, adminUserId, exec.ok ? "executed" : "failed", {
    executedAt: new Date(),
  });

  return NextResponse.json({
    ok: exec.ok,
    message: exec.message,
    status: exec.status,
    data: exec.data,
  });
}

