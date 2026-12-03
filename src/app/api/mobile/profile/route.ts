import { NextRequest, NextResponse } from "next/server";
import { GET as session } from "../session/route";
import { mobileSameOrigin } from "@/lib/mobile/session-policy";
import { getConnection } from "@/lib/db";
import type { RowDataPacket } from "mysql2";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, {status, headers: {"Cache-Control":"no-store","Vary":"Cookie"}});
async function identity(request: NextRequest) {
  const response = await session(request);
  if (!response.ok) return null;
  const {user} = await response.json();
  if (user?.role === "administrator" && typeof user.username === "string" && user.username.length <= 100 && user.username.trim()) return ["administrator", user.username];
  if (Number.isSafeInteger(user?.id) && user.id > 0) return ["member", String(user.id)];
  return null;
}
export async function GET(request: NextRequest) {
  try {
    const owner = await identity(request);
    if (!owner) return reply({error:"Sign in required."},401);
    const db = await getConnection();
    const [rows] = await db.execute<RowDataPacket[]>("SELECT banner_data AS banner, avatar_data AS avatar FROM mobile_profile_appearance WHERE account_type=? AND account_identifier=?",owner);
    return reply({banner:rows[0]?.banner ?? null,avatar:rows[0]?.avatar ?? null});
  } catch { return reply({error:"Profile storage unavailable."},503); }
}
export async function POST(request: NextRequest) {
  if (!mobileSameOrigin(request)) return reply({error:"Same-origin request required."},403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({error:"JSON required."},415);
  try {
    const owner = await identity(request);
    if (!owner) return reply({error:"Sign in required."},401);
    const reader = request.body?.getReader();
    if (!reader) return reply({error:"Missing body."},400);
    let raw = "", size = 0;
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 1100000) return reply({error:"Image too large."},413);
        raw += decoder.decode(chunk.value,{stream:true});
      }
      raw += decoder.decode();
    } finally { await reader.cancel().catch(()=>{}); }
    let input;
    try { input = JSON.parse(raw); } catch { return reply({error:"Invalid JSON."},400); }
    if (!input || !["banner","avatar"].includes(input.kind)) return reply({error:"Invalid image type."},400);
    const data = input.data;
    if (data !== null) {
      if (typeof data !== "string" || data.length > 1000000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) return reply({error:"Compressed JPEG required."},400);
      const bytes = Buffer.from(data.slice(23),"base64");
      if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length-2] !== 255 || bytes[bytes.length-1] !== 217) return reply({error:"Invalid JPEG."},400);
    }
    const column = input.kind === "banner" ? "banner_data" : "avatar_data";
    const db = await getConnection();
    await db.execute("INSERT INTO mobile_profile_appearance (account_type,account_identifier,"+column+") VALUES (?,?,?) ON DUPLICATE KEY UPDATE "+column+"=?", [...owner,data,data]);
    return reply({success:true});
  } catch { return reply({error:"Profile storage unavailable."},503); }
}
