import {NextRequest,NextResponse} from 'next/server';
import {cityBrowserDraftMode} from '@/lib/troo-world/city-preview-mode';
import {verseMemberAccess} from '@/lib/troo-world/verse-member-access';
export const dynamic='force-dynamic';
export const runtime='nodejs';
/** Server-side eligibility recheck for both modes of transport. No identity or database writes. */
export async function GET(request:NextRequest){
 const headers={'Cache-Control':'private, no-store, max-age=0'};
 if(!cityBrowserDraftMode())return NextResponse.json({canOperate:false},{status:404,headers});
 const access=await verseMemberAccess(request);
 return NextResponse.json({canOperate:access.canOperate},{headers});
}
