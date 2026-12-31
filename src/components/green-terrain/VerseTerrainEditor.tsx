'use client';
import {useEffect,useState} from 'react';
import {VERSE_ASSETS,baseAsset,defaultVerseLayout,findPlacement,layoutKey,parseVerseLayout,readVerseLayout,saveVerseLayout,updatePlacement,validateVerseLayout,type VerseLayout,type Placement} from '../../lib/troo-world/verse-layout';
import VerseLayoutMap from '../city-v2/district/VerseLayoutMap';
import DistrictWalkthrough from '../city-v2/district/DistrictWalkthrough';
const button='rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-slate-100 hover:border-cyan-300 disabled:opacity-40';
const field='mt-1 w-full rounded-lg border border-slate-600 bg-[#081622] px-3 py-2 text-slate-100';
export default function VerseTerrainEditor({userId,canOperate=false,initialAssetId}:{userId:number;canOperate?:boolean;initialAssetId?:string}){
 const key=layoutKey(userId);
 const [saved,setSaved]=useState(defaultVerseLayout),[draft,setDraft]=useState(defaultVerseLayout),[ready,setReady]=useState(false),[id,setId]=useState(()=>initialAssetId&&baseAsset(initialAssetId)?initialAssetId:'airport'),[placing,setPlacing]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[review,setReview]=useState(false);
 const [x,setX]=useState('0'),[z,setZ]=useState('-161'),[rotation,setRotation]=useState<Placement['rotation']>(0);
 const selection=findPlacement(draft,id),dirty=JSON.stringify(saved)!==JSON.stringify(draft);
 function select(next:string,layout:VerseLayout=draft){const p=findPlacement(layout,next);setId(next);setX(String(p.x));setZ(String(p.z));setRotation(p.rotation);setPlacing(false);}
 function load(){try{const next=validateVerseLayout(readVerseLayout(localStorage,key));setSaved(next);setDraft(next);select(id,next);setError('');setNotice('Saved layout loaded.');setReady(true);}catch(e){setError(e instanceof Error?e.message:'Unable to read the saved layout.');setReady(false);}}
 useEffect(()=>{load();},[key]);
 useEffect(()=>{if(!dirty)return;const before=(event:BeforeUnloadEvent)=>{event.preventDefault();};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[dirty]);
 function change(patch:Partial<Omit<Placement,'id'>>){
  try{const next=updatePlacement(draft,id,patch);setDraft(next);select(id,next);setError('');setNotice('Placement updated. Save World Layout to apply it to the city.');}
  catch(e){setError(e instanceof Error?e.message:'Placement rejected.');}
 }
 function save(){try{const next=saveVerseLayout(localStorage,key,draft,saved.revision);setSaved(next);setDraft(next);setError('');setNotice('World layout saved. The city will use revision '+next.revision+' on this browser.');}catch(e){setError(e instanceof Error?e.message:'Save failed.');}}
 function backup(){const url=URL.createObjectURL(new Blob([JSON.stringify(saved,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='troo-verse-layout.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function restore(file:File){try{if(file.size>24000)throw Error('City backup is too large.');const next=parseVerseLayout(await file.text());if(!window.confirm('Replace the unsaved layout with this backup? The saved layout changes only when you save.'))return;const edit={...next,revision:saved.revision};setDraft(edit);select(id,edit);setError('');setNotice('Backup loaded into editor. Save World Layout to apply it.');}catch(e){setError(e instanceof Error?e.message:'Invalid backup.');}}
 function leave(e:React.MouseEvent<HTMLAnchorElement>){if(dirty&&!window.confirm('Leave without saving this world layout?'))e.preventDefault();}
 return <main className="min-h-screen bg-gradient-to-br from-[#081725] to-[#151c31] p-4 text-slate-100 md:p-6">
  <header className="mx-auto mb-5 flex max-w-[1600px] flex-wrap items-center justify-between gap-4"><div><p className="text-sm text-cyan-300">Green Terrain · World Command Center</p><h1 className="text-3xl font-semibold">TROO-VERSE</h1></div><div className="flex flex-wrap gap-2"><a href="/troo-verse" onClick={leave} className={button}>Open saved world</a><button disabled={!ready||!dirty||review} onClick={save} className="rounded-lg bg-amber-300 px-4 py-2 font-semibold text-slate-950 shadow-[0_0_18px_rgba(253,224,71,.32)] disabled:opacity-40">Save World Layout</button></div></header>
  <div className="mx-auto grid max-w-[1600px] items-start gap-4 lg:grid-cols-[310px_minmax(0,1fr)]">
   <aside className="space-y-4 rounded-xl border border-cyan-900 bg-[#112333]/90 p-4 shadow-lg">
    <div className="space-y-2"><h2 className="font-semibold">Worlds</h2><a href="/green-terrain" onClick={leave} className={button+' block'}>TROO Town — Original</a><div className="rounded-lg border border-cyan-300 bg-cyan-950/60 px-3 py-2 font-semibold text-cyan-100">TROO-VERSE · Editing</div></div>
    <div className="space-y-2 border-t border-slate-700 pt-4"><h2 className="font-semibold">Move or add buildings</h2><p className="text-xs text-slate-300">Select an asset, return it to the library or place it on a clear lot. Save World Layout to apply.</p><label className="block text-sm">Select building<select className={field} disabled={!ready||review} value={id} onChange={e=>select(e.target.value)}>{VERSE_ASSETS.map(a=><option key={a.id} value={a.id}>{draft.placements.find(p=>p.id===a.id)?.enabled?'●':'○'} {a.name}</option>)}</select></label>
    <p className="text-sm text-slate-300">{baseAsset(id)?.name} · {selection.enabled?'Placed':'In library'}</p>
    <div className="grid grid-cols-2 gap-2"><label className="text-sm">X (m)<input type="number" step=".5" value={x} className={field} disabled={!ready||review} onChange={e=>setX(e.target.value)}/></label><label className="text-sm">Z (m)<input type="number" step=".5" value={z} className={field} disabled={!ready||review} onChange={e=>setZ(e.target.value)}/></label></div>
    <label className="block text-sm">Rotation<select className={field} disabled={!ready||review} value={rotation} onChange={e=>setRotation(Number(e.target.value) as Placement['rotation'])}>{[0,90,180,270].map(d=><option key={d} value={d}>{d}°</option>)}</select></label>
    <button className={button+' w-full'} disabled={!ready||review||x.trim()===''||z.trim()===''} onClick={()=>change({x:Number(x),z:Number(z),rotation,enabled:true})}>{selection.enabled?'Apply placement':'Place asset'}</button>
    <button className={button+' w-full'} disabled={!ready||review} aria-pressed={placing} onClick={()=>setPlacing(!placing)}>{placing?'Cancel map placement':'Place or move on map'}</button>
    <button className={button+' w-full'} disabled={!ready||review||!selection.enabled} onClick={()=>change({enabled:false})}>Return to library</button>
    </div>
    <div className="space-y-2 border-t border-slate-700 pt-4"><h2 className="font-semibold">Airport departures</h2><a href="/green-terrain" onClick={leave} className={button+" block"}>Manage shared flight destinations</a><p className="text-xs text-slate-300">Use the original airport route editor and save its layout. Both cities read that saved schedule.</p><h2 className="font-semibold">Saved world</h2><p className="text-sm text-slate-300">Revision {saved.revision} · {dirty?'Unsaved changes':'Saved'} · {draft.placements.filter(p=>p.enabled).length} buildings placed</p>
    <button disabled={!ready||review||!dirty} className={button+' w-full'} onClick={()=>{setDraft(saved);select(id,saved);setNotice('Unsaved changes discarded.');setError('');}}>Undo unsaved changes</button><button disabled={!ready||review} className={button+' w-full'} onClick={()=>{if(!dirty||window.confirm('Discard unsaved changes and reload?'))load();}}>Reload saved layout</button>
    <div className="flex flex-wrap gap-2"><button className={button} disabled={!ready} onClick={backup}>Export backup</button><label className={button+' cursor-pointer'}>Import backup<input className="sr-only" type="file" accept=".json,application/json" disabled={!ready||review} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void restore(f);}}/></label></div>
    <a href="/green-terrain/worlds?drafts=1" onClick={leave} className="block text-xs text-cyan-300 hover:underline">Earlier planning drafts / backups</a><p className="text-xs text-amber-100">Preview saves are browser-local. Shared catalog storage is not connected. Export backups before changing preview URLs. Original TROO Town is untouched.</p></div>
   </aside>
   <section className="space-y-4 rounded-xl border border-cyan-900 bg-[#10202d] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold">City layout</h2><p className="text-sm text-slate-300">{placing?'Select a clear location on the map to place '+baseAsset(id)?.name:'Select a building on the map, then move or rotate it using the library controls.'}</p></div><button className={button} disabled={!ready||dirty} onClick={()=>{setReview(!review);setPlacing(false);}}>{review?'Close 3D review':'Review saved city in 3D'}</button></div>
    {error&&<p role="alert" className="rounded-lg border border-red-500/60 bg-red-950/40 p-3 text-red-100">{error}</p>}{notice&&<p role="status" className="text-sm text-cyan-200">{notice}</p>}
    {review?<DistrictWalkthrough key={saved.revision} canDrive={canOperate} storageKey={'troo-verse:meridian:plan:v1:'+userId} layoutStorageKey={key}/>:<VerseLayoutMap layout={draft} selected={id} onSelect={next=>select(next)} onPlace={placing&&ready?p=>change({...p,rotation,enabled:true}):undefined}/>}
    <p className="text-sm text-slate-400">Roads and collisions use the same saved building positions as the playable world. Only the 21 prepared buildings are available in this preview library. Reserved member and landmark lots remain unpopulated. No original property or service data is changed.</p>
   </section>
  </div>
 </main>
}
