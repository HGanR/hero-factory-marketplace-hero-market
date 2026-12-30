'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { CITY_ASSETS, CITY_ASSET_KEYS } from '@/lib/troo-world/city-assets';
import { ORIGINAL_CITY, MAX_PLACEMENTS, type CityCatalog, type CityCommand, type CityLayout } from '@/lib/troo-world/city-catalog';
import CityMap from './CityMap';
import {DISTRICT_SELECTION_KEY,previewPath,previewWorld,type PreviewWorld} from '@/lib/troo-world/district-plan';
import { CITY_LOCAL_KEY, readLocalCatalog, saveLocalCommand, importLocalCatalog } from '@/lib/troo-world/city-local-drafts';

const CityModelPreview = dynamic(() => import('./CityModelPreview'), { ssr:false, loading:()=> <p className="p-4">Loading optional 3D preview…</p> });
const ENDPOINT = '/api/admin/troo-world/city-worlds';
const button = 'rounded-lg border border-cyan-700/60 px-3 py-2 text-sm font-medium hover:bg-cyan-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed';
const field = 'min-w-0 w-full rounded-lg border border-slate-600 bg-[#111e2a] px-3 py-2 text-slate-100';
const panel = 'rounded-2xl border border-cyan-800/40 bg-[#101f2dcc] p-4 shadow-lg';
type Result = { ok?: boolean; catalog?: CityCatalog; previewActivation?: boolean; error?: string };
export default function CityWorldManager({ browserDraftMode = false }: { browserDraftMode?: boolean }) {
  const [chosenPreview,setChosenPreview]=useState<PreviewWorld>('troo-town');
  useEffect(()=>{if(browserDraftMode){try{setChosenPreview(previewWorld(window.localStorage.getItem(DISTRICT_SELECTION_KEY)));}catch{/* default to original */}}},[browserDraftMode]);
  function choosePreview(world:PreviewWorld){if(!browserDraftMode)return;setChosenPreview(world);try{window.localStorage.setItem(DISTRICT_SELECTION_KEY,world);}catch{/* session-only choice */}}
  const [catalog,setCatalog] = useState<CityCatalog>();
  const [previewActivation,setPreviewActivation] = useState(false);
  const [selected,setSelected] = useState('');
  const [draft,setDraft] = useState<CityLayout>();
  const [placement,setPlacement] = useState('');
  const [title,setTitle] = useState(browserDraftMode ? 'TROO City V2' : '');
  const [asset,setAsset] = useState<string>(CITY_ASSETS[0]?.key ?? '');
  const [busy,setBusy] = useState(true);
  const [status,setStatus] = useState('');
  const [error,setError] = useState('');
  const [show3d,setShow3d] = useState(false);
  const city = catalog?.cities.find(c => c.id === selected);
  const dirty = Boolean(city && draft && JSON.stringify(draft) !== JSON.stringify(city.draft));
  const chosen = draft?.placements.find(p => p.id === placement);

  const adopt = useCallback((data:Result, nextId?:string) => {
    if (!data.catalog) throw new Error('Invalid server response.');
    setCatalog(data.catalog);setPreviewActivation(Boolean(data.previewActivation));
    const next = data.catalog.cities.find(c => c.id === nextId) ?? data.catalog.cities[0];
    setSelected(next?.id ?? '');
    setDraft(next ? structuredClone(next.draft) : undefined);setPlacement('');setShow3d(false);
  },[]);
  const reload = useCallback(async (id?:string) => {
    setBusy(true);setError('');
    try {
      if (browserDraftMode) {
        adopt({ catalog: readLocalCatalog(window.localStorage, CITY_ASSET_KEYS), previewActivation: false }, id);
        setStatus('Browser drafts loaded.');
        return;
      }
      const response = await fetch(ENDPOINT,{cache:'no-store',credentials:'same-origin'});
      const data:Result = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Unable to load City V2.');
      adopt(data,id);setStatus('City catalog loaded.');
    } catch (e) {setError(e instanceof Error ? e.message : 'Unable to load City V2.');}
    finally {setBusy(false);}
  },[adopt,browserDraftMode]);
  useEffect(()=>{void reload();},[reload]);
  useEffect(()=>{if(!dirty)return;const before=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[dirty]);

  async function send(command: CityCommand) {
    if (!catalog || busy) return;
    setBusy(true);setError('');setStatus('');
    try {
      if (browserDraftMode) {
        const commit = () => saveLocalCommand(window.localStorage, CITY_ASSET_KEYS, catalog.revision, command, () => 'c-' + crypto.randomUUID().replaceAll('-',''));
        const next = navigator.locks ? await navigator.locks.request(CITY_LOCAL_KEY, commit) : commit();
        const nextId = command.action === 'create' ? next.cities.find(c=>!catalog.cities.some(old=>old.id===c.id))?.id : selected;
        adopt({catalog:next,previewActivation:false}, nextId);
        if (command.action === 'create') setTitle('');
        setStatus(command.action === 'create' ? 'Private browser draft created.' : 'Draft saved in this browser.');
        return;
      }
      const response = await fetch(ENDPOINT,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({ expectedRevision:catalog.revision, command })});
      const data:Result = await response.json();
      if (!response.ok || !data.ok || !data.catalog) throw new Error(data.error || 'City operation failed.');
      const nextId = command.action === 'create' ? data.catalog.cities.find(c=>!catalog.cities.some(old=>old.id===c.id))?.id : selected;
      adopt(data,nextId);
      if (command.action === 'create') setTitle('');
      setStatus(command.action==='activate' ? 'Active preview changed. Original city data was not modified.' : command.action==='publish' ? 'Saved revision published for preview.' : command.action==='create' ? 'Independent draft created.' : 'Draft saved.');
    } catch(e){setError(e instanceof Error ? e.message : 'City operation failed.');}
    finally {setBusy(false);}
  }
  function exportDrafts() {
    if (!catalog || !browserDraftMode) return;
    try {
      const saved = readLocalCatalog(window.localStorage, CITY_ASSET_KEYS);
      const url = URL.createObjectURL(new Blob([JSON.stringify(saved,null,2)],{type:'application/json'}));
      const link = document.createElement('a');
      link.href = url; link.download = 'troo-city-v2-browser-drafts.json'; link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus('Saved drafts exported.');
    } catch { setError('Could not export saved browser drafts.'); }
  }
  async function importDrafts(file:File) {
    if (!browserDraftMode || busy || dirty || catalog?.revision !== 0) return;
    setBusy(true);setError('');setStatus('');
    try {
      if (file.size > 512_000) throw new Error('City backup is too large.');
      const raw = await file.text();
      const commit = () => importLocalCatalog(window.localStorage, CITY_ASSET_KEYS, raw);
      const restored = navigator.locks ? await navigator.locks.request(CITY_LOCAL_KEY, commit) : commit();
      adopt({catalog:restored,previewActivation:false});
      setStatus('Saved browser drafts restored.');
    } catch (e) {setError(e instanceof Error ? e.message : 'Could not import city drafts.');}
    finally {setBusy(false);}
  }
  function selectCity(id:string) {
    if (dirty && !window.confirm('Discard unsaved changes to this draft?')) return;
    const next = catalog?.cities.find(c=>c.id===id);
    setSelected(next?.id ?? '');setDraft(next?structuredClone(next.draft):undefined);setPlacement('');setShow3d(false);
  }
  function add() {
    if(!draft || draft.placements.length>=MAX_PLACEMENTS) return;
    const item=CITY_ASSETS.find(a=>a.key===asset);if(!item)return;
    const id='p-'+crypto.randomUUID().replaceAll('-','');
    const slot=draft.placements.length;
    setDraft({...draft,placements:[...draft.placements,{id,assetKey:asset,x:-90+slot%10*20,z:-90+Math.floor(slot/10)*20,yaw:0,scale:item.defaultScale}]});setPlacement(id);
  }
  function edit(key:'x'|'z'|'yaw'|'scale', value:number) {
    if (!draft || !chosen || !Number.isFinite(value)) return;
    setDraft({...draft,placements:draft.placements.map(p=>p.id===chosen.id?{...p,[key]:value}:p)});
  }
  return <main className="min-h-screen bg-gradient-to-br from-[#07121f] via-[#101c2a] to-[#171330] px-4 py-6 text-slate-100 md:px-8">
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><a href="/green-terrain" className="text-sm text-cyan-300 hover:underline">← Green Terrain</a><h1 className="mt-2 text-2xl font-semibold">World Manager</h1><p className="text-sm text-slate-300">Independent City V2 drafts · Original TROO Town preserved</p></div>
        <div className="flex gap-2">{browserDraftMode && <button className={button} disabled={busy||dirty||!catalog} onClick={exportDrafts}>Export saved drafts</button>}
        {browserDraftMode && catalog?.revision===0 && <label className={`${button} cursor-pointer`}>Import backup<input type="file" accept=".json,application/json" className="sr-only" disabled={busy||dirty} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void importDrafts(file);}}/></label>}
        <button className={button} disabled={busy} onClick={()=>{if(!dirty||window.confirm('Discard unsaved changes?'))void reload(selected);}}>Reload catalog</button></div>
      </header>
      <div className={panel}><div className="flex items-center gap-3 flex-wrap"><span className="text-cyan-300">Active preview:</span><strong>{catalog?catalog.activeId===ORIGINAL_CITY?'TROO Town — Original':catalog.cities.find(c=>c.id===catalog.activeId)?.name:busy?'Loading…':'Unavailable'}</strong>{previewActivation && <a href="/troo-town" target="_blank" rel="noreferrer" className={button}>Open active preview</a>}</div><p className="mt-2 text-xs text-slate-300">Production activation is locked until the new playable city passes review. 3D models are loaded only on request.</p></div>
      {browserDraftMode && <div className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-4 text-amber-100"><strong>Browser-only planning</strong><p className="mt-1 text-sm">Dedicated shared storage is not connected. Create, save and review private drafts on this browser. Export a backup before clearing browser data or changing preview URLs; import it into an empty catalog. Shared publication and public switching are disabled; the original town remains active. The preview selector below only changes which world you open on this browser.</p></div>}
      {browserDraftMode && <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-cyan-400/50 bg-[#122b38] p-4"><div><h2 className="font-semibold text-cyan-100">Choose your preview world</h2><div className="mt-2 flex flex-wrap gap-2">{([['troo-town','TROO Town'],['troo-verse','TROO-VERSE']] as const).map(([id,name])=><button key={id} aria-pressed={chosenPreview===id} className={`${button} ${chosenPreview===id?'border-cyan-300 bg-cyan-950 text-cyan-100':''}`} onClick={()=>choosePreview(id)}>{name}</button>)}</div><p className="mt-2 text-xs text-slate-300">Browser-only selection · Public world remains unchanged.</p></div><a href={previewPath(chosenPreview)} className="rounded-lg bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Open {chosenPreview==='troo-verse'?'TROO-VERSE':'TROO Town'}</a></section>}
      {error && <p role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 p-3 text-rose-100">{error}</p>}
      {status && <p role="status" className="text-sm text-emerald-200">{status}</p>}
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className={panel}>
          <h2 className="font-medium">Worlds</h2>
          <div className="mt-3 rounded-lg border border-slate-600 p-3"><strong>TROO Town — Original</strong><p className="text-xs text-slate-300">Protected legacy layout</p>
            {catalog?.activeId!==ORIGINAL_CITY && catalog && <button disabled={busy||dirty||!previewActivation} className={`${button} mt-2 w-full`} onClick={()=>void send({action:'activate',id:ORIGINAL_CITY})}>Restore original preview</button>}
          </div>
          <div className="mt-2 space-y-2">{catalog?.cities.map(c=><button key={c.id} type="button" disabled={busy} onClick={()=>selectCity(c.id)} className={`w-full rounded-lg border p-3 text-left ${selected===c.id?'border-cyan-300 bg-cyan-950/60':'border-slate-700 hover:border-cyan-600'}`}><strong className="block">{c.name}</strong><span className="text-xs text-slate-300">{catalog.activeId===c.id?'Active preview':c.published?'Published preview':browserDraftMode?'Browser draft':'Private draft'} · {c.draft.placements.length} assets</span></button>)}</div>
          <form className="mt-5 space-y-2" onSubmit={e=>{e.preventDefault();if(!dirty)void send({action:'create',name:title});}}>
            <label className="block text-sm" htmlFor="city-name">New city name</label><input id="city-name" maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} className={field} required/>
            <button type="submit" className={`${button} w-full bg-cyan-950/60`} disabled={busy||dirty||!catalog||!title.trim()}>Create private world</button>
          </form>
        </aside>
        <section className={`${panel} space-y-4`}>{city&&draft?<>
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold">{city.name}</h2><p className="text-xs text-slate-300">Draft revision {city.draftRevision} · {dirty?'Unsaved changes':'Saved'} · Rigged human avatars required</p></div><button className={button} disabled={busy||!dirty} onClick={()=>void send({action:'save',id:city.id,layout:draft})}>Save draft</button></div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="space-y-3">
              <CityMap layout={draft} selected={placement} onSelect={setPlacement}/>
              <button className={button} onClick={()=>setShow3d(v=>!v)}>{show3d?'Close 3D review':'Open optional 3D review'}</button>
              {show3d&&<><p className="text-xs text-slate-300">If this device has experienced GPU hangs, use the map instead. 3D review is not the walking simulator.</p><CityModelPreview layout={draft}/></>}
            </div>
            <div className="space-y-3">
              <label className="block text-sm">Shared asset library<select className={field} value={asset} onChange={e=>setAsset(e.target.value)}>{CITY_ASSETS.map(a=><option key={a.key} value={a.key}>{a.name}</option>)}</select></label>
              <button className={button} disabled={busy||draft.placements.length>=MAX_PLACEMENTS} onClick={add}>Add model</button>
              <label className="block text-sm">Placed models<select className={field} value={placement} onChange={e=>setPlacement(e.target.value)}><option value="">Select placement</option>{draft.placements.map((p,i)=><option key={p.id} value={p.id}>{i+1}. {CITY_ASSETS.find(a=>a.key===p.assetKey)?.name}</option>)}</select></label>
              {chosen&&<div className="grid grid-cols-2 gap-2">{(['x','z','yaw','scale'] as const).map(k=><label className="text-xs" key={k}>{k==='yaw'?'Rotation (°)':k.toUpperCase()}<input className={field} type="number" min={k==='scale'?.05:k==='yaw'?-180:-150} max={k==='scale'?10:k==='yaw'?180:150} step={k==='scale'?.05:1} value={chosen[k]} disabled={busy} onChange={e=>{if(e.target.value!=='')edit(k,Number(e.target.value))}}/></label>)}<button className={`${button} col-span-2`} disabled={busy} onClick={()=>{setDraft({...draft,placements:draft.placements.filter(p=>p.id!==chosen.id)});setPlacement('');}}>Remove placement</button></div>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-slate-700 pt-4">
            {!browserDraftMode && <button className={button} disabled={busy||dirty||!draft.placements.length||catalog?.activeId===city.id||!previewActivation} onClick={()=>void send({action:'publish',id:city.id})}>Publish saved preview</button>}
            {!browserDraftMode && <button className={`${button} border-amber-500 text-amber-200`} disabled={busy||dirty||!previewActivation||!city.published||catalog?.activeId===city.id} onClick={()=>{if(window.confirm('Activate this published city in this isolated preview only?'))void send({action:'activate',id:city.id});}}>Activate preview</button>}
          </div>
          <p className="text-xs text-slate-400">{browserDraftMode?'Saved in this browser only. Export saved drafts to keep a backup.':'Published snapshots are independent of drafts. The active snapshot cannot be replaced without switching back first.'}</p>
        </>:<p className="text-slate-300">{busy?'Loading city catalog…':'Create or select a private city to plan its layout.'}</p>}</section>
      </div>
    </div>
  </main>;
}
