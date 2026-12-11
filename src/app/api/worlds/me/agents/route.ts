import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { getAuthedUserId } from "@/lib/api/auth";
import { worlds } from "@/lib/db/schema.worlds";
import { aiAgents, aiAgentBuildingBindings } from "@/lib/db/schema";

const headers = {"Cache-Control":"private, no-store"};
export async function GET() {
  try {
    const userId = await getAuthedUserId();
    if (!userId) return NextResponse.json({error:"Unauthorized"},{status:401,headers});
    const db = await getDb();
    const items = await db.select({
      id:aiAgents.id,name:aiAgents.name,description:aiAgents.description,status:aiAgents.status,
      avatarUrl:aiAgents.avatarImageUrl,worldId:worlds.id,worldName:worlds.name,
      buildingId:aiAgentBuildingBindings.buildingId
    }).from(aiAgentBuildingBindings)
      .innerJoin(worlds,eq(worlds.id,aiAgentBuildingBindings.worldId))
      .innerJoin(aiAgents,eq(aiAgents.id,aiAgentBuildingBindings.agentId))
      .where(and(eq(worlds.ownerId,userId),eq(aiAgentBuildingBindings.userId,userId),eq(aiAgents.userId,userId),ne(worlds.status,"archived")));
    return NextResponse.json({items},{headers});
  } catch {
    return NextResponse.json({error:"Unable to load assigned agents"},{status:500,headers});
  }
}
