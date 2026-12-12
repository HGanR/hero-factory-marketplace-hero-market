import { NextRequest } from "next/server";
import { memberProductAccess } from "@/lib/product-entitlements/server";
import { sovereignIdSource } from "@/lib/nft-studio/sovereign-id-source";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
 const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
 if (!await memberProductAccess(request.cookies.get("auth-token")?.value, "sovereign-identification")) return new Response("Unauthorized",{status:403,headers});
 const bridge = "<script>\n(()=>{const parentOrigin=__PARENT_ORIGIN__;\nwindow.addEventListener('message',e=>{\n if(e.source!==window.parent||e.origin!==parentOrigin||window.parent===window)return;\n const m=e.data;if(!m||m.channel!=='sovereign-draft-v1'||typeof m.id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(m.id))return;\n const send=(payload)=>window.parent.postMessage({channel:'sovereign-draft-v1',id:m.id,...payload},parentOrigin);\n try{\n if(m.action==='export')send({ok:true,snapshot:window.exportSovereignDraft()});\n else if(m.action==='restore'){window.restoreSovereignDraft(m.snapshot);send({ok:true});}\n }catch{send({ok:false,error:'Draft operation failed'});}\n});\n})();\n</script>".replace("__PARENT_ORIGIN__", JSON.stringify(request.nextUrl.origin).replace(/</g,"\\u003c"));
 const html = sovereignIdSource.replace("</body>", bridge + "</body>");
 return new Response(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'","Referrer-Policy":"no-referrer"}});
}
