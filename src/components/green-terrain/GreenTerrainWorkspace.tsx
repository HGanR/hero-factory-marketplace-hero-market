'use client';
import {useState} from 'react';
import GreenTerrainExperience from './GreenTerrainExperience';
import VerseTerrainEditor from './VerseTerrainEditor';

import type {WorkspaceWorld} from './WorldWorkspaceSelector';
export default function GreenTerrainWorkspace({userId,canOperate,initialWorld,initialAssetId}:{userId:number;canOperate:boolean;initialWorld:WorkspaceWorld;initialAssetId?:string}){
 const [world,setWorld]=useState(initialWorld);
 function change(next:WorkspaceWorld){
  if(world===next)return;
  const url=new URL(window.location.href);url.searchParams.delete('building');if(next==='troo-verse')url.searchParams.set('world',next);else url.searchParams.delete('world');
  window.history.replaceState(null,'',url);setWorld(next);
 }
 return world==='troo-verse'?<VerseTerrainEditor userId={userId} canOperate={canOperate} initialAssetId={initialWorld===world?initialAssetId:undefined} onSwitchTown={()=>change('troo-town')}/>:<GreenTerrainExperience verseEditorAvailable onSwitchVerse={()=>change('troo-verse')}/>;
}
