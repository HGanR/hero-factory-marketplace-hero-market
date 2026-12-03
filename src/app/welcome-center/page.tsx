"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
const RealityChatBot = dynamic(() => import("@/components/landing/RealityChatBot"), { ssr: false });
export default function WelcomeCenterPage() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [openRequest, setOpenRequest] = useState(0);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("chat") === "1") setOpenRequest(n => n + 1); }, []);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && event.origin === window.location.origin && event.data?.type === "welcome-center:chat") setOpenRequest(n => n + 1);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  return <main className="fixed inset-0 z-40 bg-slate-950 text-white">
    <iframe ref={frame} title="TROO-TOWN Welcome Center" src="/welcome-center/scene.html" sandbox="allow-scripts allow-same-origin" className="h-full w-full border-0" />
    <nav className="absolute left-3 top-10 flex flex-wrap gap-2">
      <Link href="/?auth=register#hero-auth" className="rounded-full bg-amber-300 px-4 py-2 text-sm font-semibold text-slate-950">Register</Link>
      <Link href="/?auth=login#hero-auth" className="hidden md:inline-flex rounded-full bg-slate-950/90 px-4 py-2 text-sm text-amber-200">Login</Link>
      <Link href="/" className="rounded-full bg-slate-950/90 px-4 py-2 text-sm text-white">Explore Website</Link>
      <button className="hidden md:inline-flex rounded-full bg-slate-950/90 px-4 py-2 text-sm text-amber-200" onClick={() => setOpenRequest(n => n + 1)}>Chat with Reality</button>
    </nav>
    <div className="welcome-reality"><RealityChatBot openRequest={openRequest} /></div><style jsx global>{`@media(max-width:767px){.welcome-reality .group .w-32.h-32{width:96px;height:96px}.welcome-reality .group .fixed{max-width:100vw}}`}</style>
  </main>;
}
