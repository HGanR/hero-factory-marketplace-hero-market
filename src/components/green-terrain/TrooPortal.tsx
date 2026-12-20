"use client";
export default function TrooPortal({message="Initializing Troo Town…",detail="Connecting to the 3D world",progress,overlay=false}:{message?:string;detail?:string;progress?:number;overlay?:boolean}){
 return <main role="status" aria-live="polite" className="troo-transit" style={overlay?{position:"absolute",zIndex:500,pointerEvents:"auto"}:undefined}>
  <div aria-hidden="true" className="troo-ring"/>
  <div aria-hidden="true" className="troo-city-window">
   <div className="troo-city-approach"/>
   <div className="troo-city-atmosphere"/>
  </div>
  <div className="troo-copy"><strong>TROO PORTAL™</strong><p>{message}</p><small>{detail}</small>{progress!==undefined&&<div><progress aria-label="Tracked asset progress" max={100} value={progress}/><p>{progress}%</p></div>}</div>
  <style jsx>{`
   .troo-transit{position:fixed;inset:0;display:grid;place-items:center;overflow:hidden;background:radial-gradient(ellipse,#102b50,#030713 70%);color:#b9f8ff;isolation:isolate}
   .troo-ring{position:absolute;width:min(65vw,65vh);aspect-ratio:1;border-radius:50%;border:2px solid #58eaff;box-shadow:0 0 36px #22b8ff,inset 0 0 36px #22b8ff;animation:transit 2.8s ease-in-out infinite}
   .troo-ring:before,.troo-ring:after{content:"";position:absolute;inset:12%;border:2px dashed #8c8dff;border-radius:50%;animation:spin 12s linear infinite}
   .troo-ring:after{inset:24%;animation-direction:reverse}
   .troo-city-window{
     position:absolute;
     width:min(33vw,33vh);
     aspect-ratio:1;
     border-radius:50%;
     overflow:hidden;
     isolation:isolate;
     pointer-events:none;
     border:1px solid #58eaff88;
     box-shadow:0 0 24px #22b8ff55;
   }
   .troo-city-approach{
     position:absolute;
     inset:0;
     background:url('/images/landing/troo-town-horizon.webp') center 72%/cover no-repeat;
     transform-origin:50% 65%;
     animation:troo-city-flight 18s linear infinite;
     filter:brightness(.9) saturate(1.15);
   }
   .troo-city-atmosphere{
     position:absolute;
     inset:0;
     background:radial-gradient(
       circle,
       transparent 30%,
       #06132b55 70%,
       #07152dcc 100%
     );
   }
   @keyframes troo-city-flight{
     0%{transform:scale(1);opacity:.75}
     10%{opacity:1}
     85%{opacity:1}
     100%{transform:scale(1.8);opacity:.75}
   }
   .troo-copy{text-align:center;z-index:1;letter-spacing:.12em;text-shadow:0 0 12px #22b8ff}
   .troo-copy strong{font-size:clamp(1.2rem,4vw,2.5rem)}
   @keyframes transit{0%,100%{transform:scale(.9);opacity:.7}50%{transform:scale(1.08);opacity:1}}
   @keyframes spin{to{transform:rotate(360deg)}}
   @media(prefers-reduced-motion:reduce){.troo-ring,.troo-ring:before,.troo-ring:after,.troo-city-approach{animation:none}}
  `}</style>
 </main>
}
