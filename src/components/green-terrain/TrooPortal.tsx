"use client";
export default function TrooPortal({message="Initializing Troo Town…",detail="Connecting to the 3D world",progress,overlay=false}:{message?:string;detail?:string;progress?:number;overlay?:boolean}){
 return <main role="status" aria-live="polite" className="troo-transit" style={overlay?{position:"absolute",zIndex:500,pointerEvents:"auto"}:undefined}>
  <div aria-hidden="true" className="troo-city-environment"/>
  <div aria-hidden="true" className="troo-vignette"/>
  <div aria-hidden="true" className="troo-travel-rays"/>
  <div aria-hidden="true" className="troo-depth-rings">
   {[0,1,2,3,4].map(i=><div key={i} className="troo-depth-ring" style={{animationDelay:`-${i*1.2}s`}}/>)}
  </div>
  <div aria-hidden="true" className="troo-ring"/>
  <div aria-hidden="true" className="troo-city-window">
   <div className="troo-city-approach"/>
   <div className="troo-city-atmosphere"/>
  </div>
  <div className="troo-copy"><strong>TROO PORTAL™</strong><p>{message}</p><small>{detail}</small>{progress!==undefined&&<div><progress aria-label="Tracked asset progress" max={100} value={progress}/><p>{progress}%</p></div>}</div>
  <style jsx>{`
   .troo-transit{position:fixed;inset:0;display:grid;place-items:center;overflow:hidden;background:radial-gradient(ellipse,#102b50,#030713 70%);color:#b9f8ff;isolation:isolate}
   .troo-city-environment{
     position:absolute;inset:-12%;pointer-events:none;
     background:url('/images/landing/troo-town-horizon.webp') center 66%/cover no-repeat;
     filter:brightness(.57) saturate(1.12);
     transform-origin:50% 52%;
     animation:troo-environment-flight 16s ease-in-out infinite alternate;
   }
   .troo-vignette{
     position:absolute;inset:0;pointer-events:none;
     background:radial-gradient(ellipse at center,#05102640 3%,#08162e22 25%,#050a1b88 70%,#020510ee 100%),
       linear-gradient(135deg,#030b2180,#003e5040 50%,#1b104c55);
   }
   .troo-travel-rays{
     position:absolute;inset:-45%;pointer-events:none;
     background:repeating-conic-gradient(from 12deg at 50% 50%,transparent 0deg 12deg,#40d8ff20 13deg,transparent 14deg 31deg,#a99cff17 32deg,transparent 33deg 46deg);
     mask-image:radial-gradient(circle,transparent 12%,#000 30%,#000 65%,transparent 85%);
     animation:troo-ray-drift 24s linear infinite;
     opacity:.72;
   }
   .troo-depth-rings{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
   .troo-depth-ring{
     position:absolute;width:min(94vw,125vh);aspect-ratio:1;border-radius:50%;
     border:1px solid #8beaff;box-shadow:0 0 24px #13baff,inset 0 0 18px #776cff88;
     opacity:0;animation:troo-depth-travel 6s cubic-bezier(.4,.05,.75,.9) infinite;
   }
   @keyframes troo-environment-flight{from{transform:scale(1)}to{transform:scale(1.28)}}
   @keyframes troo-ray-drift{from{transform:rotate(0) scale(.92)}to{transform:rotate(22deg) scale(1.13)}}
   @keyframes troo-depth-travel{
     0%{transform:scale(.2);opacity:0}
     18%{opacity:.5}
     65%{opacity:.35}
     100%{transform:scale(1.85);opacity:0}
   }
   .troo-ring{position:absolute;width:min(65vw,65vh);aspect-ratio:1;border-radius:50%;border:2px solid #58eaff;box-shadow:0 0 36px #22b8ff,inset 0 0 36px #22b8ff;animation:transit 2.8s ease-in-out infinite}
   .troo-ring:before,.troo-ring:after{content:"";position:absolute;inset:12%;border:2px dashed #8c8dff;border-radius:50%;animation:spin 12s linear infinite}
   .troo-ring:after{inset:24%;animation-direction:reverse}
   .troo-city-window{
     position:absolute;
     width:min(40vw,40vh);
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
   .troo-copy{position:relative;text-align:center;z-index:1;letter-spacing:.08em;text-shadow:0 2px 10px #020616,0 0 12px #22b8ff;max-width:min(90vw,32rem);padding:1rem 1.5rem;border-radius:22px;background:radial-gradient(ellipse,#041021bd,transparent 85%)}
   .troo-copy progress{width:min(52vw,16rem);height:.65rem;accent-color:#45d8ff}
   @media(max-width:600px){.troo-city-window{width:min(78vw,44vh)}.troo-ring{width:min(94vw,65vh)}}
   .troo-copy strong{font-size:clamp(1.2rem,4vw,2.5rem)}
   @keyframes transit{0%,100%{transform:scale(.9);opacity:.7}50%{transform:scale(1.08);opacity:1}}
   @keyframes spin{to{transform:rotate(360deg)}}
   @media(prefers-reduced-motion:reduce){.troo-ring,.troo-ring:before,.troo-ring:after,.troo-city-approach,.troo-city-environment,.troo-travel-rays,.troo-depth-ring{animation:none}.troo-depth-ring{display:none}}
  `}</style>
 </main>
}
