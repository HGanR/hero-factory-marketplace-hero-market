import { NextRequest } from "next/server";
import { memberProductAccess } from "@/lib/product-entitlements/server";
import { sovereignIdSource } from "@/lib/nft-studio/sovereign-id-source";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
 const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
 if (!await memberProductAccess(request.cookies.get("auth-token")?.value, "sovereign-identification")) return new Response("Unauthorized",{status:403,headers});
 return new Response(sovereignIdSource,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'","Referrer-Policy":"no-referrer"}});
}
