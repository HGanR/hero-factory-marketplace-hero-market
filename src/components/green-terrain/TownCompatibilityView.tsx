'use client';
import {useState} from 'react';
import StudioReservations,{useStudioAvailability} from './StudioReservations';
import type {StudioKind} from '@/lib/troo-world/studio-bookings';
import type {TownGraphicsDecision} from '@/lib/troo-world/graphics-safety';

function Booking({studio,onClose}:{studio:StudioKind;onClose:()=>void}){
 const {availability,refresh}=useStudioAvailability(studio);
 return <div style={{position:'fixed',inset:0,background:'#06101eee',zIndex:10}}>
  <StudioReservations studio={studio} availability={availability} refresh={refresh} onClose={onClose}/>
 </div>;
}
const buttonStyle={padding:'12px 18px',borderRadius:8,border:'1px solid #54cbe8',color:'#dff9ff',background:'#173149',cursor:'pointer',fontWeight:600} as const;
export default function TownCompatibilityView({reason,onReset}:{reason:TownGraphicsDecision['reason']|'graphics-failure';onReset?:()=>void}){
 const [studio,setStudio]=useState<StudioKind|null>(null);
 const warning=reason==='affected-browser'?'This browser is on a Mac graphics compatibility path. The 3D engine has not been started.'
 :reason==='interrupted'?'A previous 3D startup did not finish. The 3D engine will not restart automatically.'
 :reason==='graphics-failure'?'The 3D renderer could not continue. The town is available in a lightweight view.'
 :'The 3D engine is turned off in this view.';
 return <main style={{minHeight:'100dvh',boxSizing:'border-box',background:'#0a1324',color:'#ecf8ff',fontFamily:'system-ui,sans-serif',padding:'clamp(20px,6vw,75px)'}}>
  <div style={{maxWidth:900,margin:'auto'}}>
   <nav style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:16,flexWrap:'wrap'}}><strong style={{letterSpacing:3,color:'#83e5fa'}}>TROO TOWN</strong><a href="/dashboard" style={{color:'#bde9ff'}}>Dashboard</a></nav>
   <header style={{padding:'42px 0 24px'}}><h1 style={{fontSize:'clamp(30px,5vw,48px)',margin:0}}>Compatibility view</h1><p role="status" style={{maxWidth:650,lineHeight:1.6,color:'#b7cbe5'}}>{warning}</p><p style={{color:'#b7cbe5'}}>You can reserve a studio session or submit an NFT consultation brief without loading 3D models.</p></header>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(260px,100%),1fr))',gap:18}}>
    <section style={{border:'1px solid #345974',background:'#12243a',borderRadius:14,padding:22}}><h2 style={{marginTop:0}}>Recording studio</h2><p style={{color:'#b7cbe5'}}>Choose a recording session and describe your project.</p><button type="button" style={buttonStyle} onClick={()=>setStudio('recording')}>Reserve a session</button></section>
    <section style={{border:'1px solid #6e518e',background:'#1b223c',borderRadius:14,padding:22}}><h2 style={{marginTop:0}}>NFT studio</h2><p style={{color:'#b7cbe5'}}>Request a consultation for a single item or a collection.</p><button type="button" style={buttonStyle} onClick={()=>setStudio('nft')}>Book NFT consultation</button></section>
   </div>
   <p style={{fontSize:14,color:'#afc6dd',lineHeight:1.5}}>Walk-throughs and interactive equipment require the 3D viewer on a compatible device. This view does not load WebGL, the 3D assets, or an animated loading portal.</p>
   {(reason==='interrupted'||reason==='graphics-failure')&&onReset&&<p><button type="button" style={buttonStyle} onClick={onReset}>Clear the previous startup warning (stay in compatibility view)</button></p>}
   {reason==='requested'&&<a href="/troo-town?graphics=low" style={{color:'#a9eaff'}}>Open lower-graphics 3D on a compatible device</a>}
  </div>
  {studio&&<Booking key={studio} studio={studio} onClose={()=>setStudio(null)}/>}
 </main>;
}
