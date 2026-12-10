import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "@/lib/db";
import { trustControls, trusts } from "@/lib/db/schema";
import { getAuthedUserId } from "@/lib/api/auth";

const BodySchema = z
  .object({
    source: z.enum(["trust-records", "wizard", "besu"]).optional(),
  })
  .optional();


export async function POST(request: NextRequest) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: z.infer<typeof BodySchema> = undefined;
  try {
    // Body is optional; allow empty POSTs.
    const text = await request.text();
    body = text ? BodySchema.parse(JSON.parse(text)) : undefined;
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid body" }, { status: 400 });
  }

  const trustId = crypto.randomUUID();
  const db = await getDb();

  await db.transaction(async (tx) => {
    await tx.insert(trusts).values({
      id: trustId,
      userId,
      status: "draft",
      source: body?.source ?? null,
    } as any);

    // Always create a trust_controls row so feature flags are trust-scoped and not dependent on globals.
    await tx.insert(trustControls).values({
      id: crypto.randomUUID(),
      trustId,
      securitiesEnabled: false,
      requireCounselApproval: true,
      requireTrusteeApproval: true,
    } as any);
  });

  const rows = await db.select().from(trusts).where(eq(trusts.id, trustId)).limit(1);
  const row = rows[0];

  return NextResponse.json({
    trustId,
    status: row?.status ?? "draft",
    createdAt: row?.createdAt ? new Date(row.createdAt as any).toISOString() : new Date().toISOString(),
    updatedAt: row?.updatedAt ? new Date(row.updatedAt as any).toISOString() : new Date().toISOString(),
  });
}


