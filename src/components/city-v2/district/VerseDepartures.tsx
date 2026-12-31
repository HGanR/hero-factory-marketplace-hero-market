'use client';
import {useEffect,useState} from 'react';
import {validateDestinations,type AirportDestination} from '../../../lib/troo-world/green-terrain-layout';
import {sharedAirportDestinations} from '../../../lib/troo-world/verse-interactions';
import {fetchTownLayout} from '../../green-terrain/town-layout-request';
/** Read the same saved airport departures shown by TROO Town. No duplicate
 * destination database and no client-side publication or account bypass. */
export default function VerseDepartures({canEdit}:{canEdit:boolean}){
 const [routes,setRoutes]=useState<AirportDestination[]>([]),[status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 useEffect(()=>{const controller=new AbortController();void fetchTownLayout(controller.signal).then(({responseOk,data})=>{
  if(controller.signal.aborted)return;if(!responseOk||!data.ok)throw Error('Airport schedule unavailable');
  setRoutes(validateDestinations(sharedAirportDestinations(data.layout)));setStatus('ready');
 }).catch(()=>{if(!controller.signal.aborted)setStatus('error');});return()=>controller.abort();},[]);
 return <section aria-label="Airport departures" className="space-y-2">
  <div className="flex items-center justify-between"><strong className="text-cyan-200">DEPARTURES</strong><span className="text-xs text-slate-300">Member worlds</span></div>
  {status==='loading'?<p role="status" className="text-sm">Loading airport schedule…</p>:status==='error'?<p role="alert" className="text-amber-200 text-sm">Schedule unavailable. Close and reopen Departures to retry.</p>:routes.length===0?<p className="text-sm text-slate-300">No destinations scheduled yet.</p>:<ul className="max-h-48 space-y-2 overflow-auto">{routes.map(route=><li key={route.id}><a aria-label={'Fly to '+route.name} className="flex items-center justify-between rounded-lg border border-cyan-400/40 bg-cyan-950/60 px-3 py-2 font-semibold hover:bg-cyan-800/70" href={route.url} rel="noopener noreferrer"><span>{route.name}</span><span aria-hidden="true">Board →</span></a></li>)}</ul>}
  {canEdit&&<a className="block text-xs text-cyan-200 underline" href="/green-terrain">Manage shared departures in Green Terrain →</a>}
 </section>;
}
