'use client';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { CityLayout } from '@/lib/troo-world/city-catalog';
import CityMap from './CityMap';
const ModelPreview = dynamic(()=>import('./CityModelPreview'),{ssr:false,loading:()=> <p>Loading optional 3D review…</p>});
export default function PublishedCityPreview({ name, layout, revision }:{name:string;layout:CityLayout;revision:number}){
 const [three,setThree]=useState(false);
 return <main className="min-h-screen bg-[#081523] p-6 text-slate-100"><div className="mx-auto max-w-3xl space-y-4">
   <h1 className="text-3xl font-semibold">{name}</h1><p className="text-sm text-cyan-200">Isolated published layout preview · Revision {revision}</p>
   <p className="text-sm text-slate-300">This is a city planning review. Walking, driving and rigged-human gameplay are not yet enabled.</p>
   <CityMap layout={layout}/>
   <button className="rounded border border-cyan-600 px-4 py-2" onClick={()=>setThree(v=>!v)}>{three?'Close 3D review':'Open optional 3D review'}</button>
   {three&&<ModelPreview layout={layout}/>}
 </div></main>;
}
