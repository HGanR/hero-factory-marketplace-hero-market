import {redirect} from 'next/navigation';
import {cityBrowserDraftMode} from '@/lib/troo-world/city-preview-mode';
export const dynamic='force-dynamic';
/** Preserve existing bookmarks; new independent route enforces the same admin gate. */
export default function DistrictPage(){
 redirect(cityBrowserDraftMode()?'/troo-verse':'/green-terrain/worlds');
}
