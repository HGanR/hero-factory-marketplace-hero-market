'use client';

import {useState,type FormEvent} from 'react';
import {Fingerprint,Building2,ShieldCheck,LayoutDashboard,Stamp} from 'lucide-react';

export type VerseEnterprise = {
  name:string;
  clientAccountId:string;
};

type Props = {
  approved:boolean;
  enterprise?:VerseEnterprise|null;
  onEstablish?:(name:string)=>Promise<VerseEnterprise>;
};

export default function VerseEnterpriseHud({
  approved,
  enterprise,
  onEstablish
}:Props){

  const [name,setName]=useState('');
  const [created,setCreated]=useState<VerseEnterprise|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  const existing=enterprise??created;
  const valid=name.trim().length>=2&&name.trim().length<=160;

  async function establish(e:FormEvent<HTMLFormElement>){
    e.preventDefault();

    if(!approved||!valid||busy||existing||!onEstablish)return;

    setBusy(true);
    setError('');

    try{
      const result=await onEstablish(name.trim());
      setCreated(result);
    }catch{
      setError('Enterprise could not be saved. Please try again.');
    }finally{
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="TROO ID enterprise establishment"
      className="mt-3 space-y-4 rounded-2xl border border-violet-400/40 bg-[#10172c]/90 p-4 shadow-[0_0_28px_rgba(139,92,246,.18)] backdrop-blur-xl"
    >
      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-violet-400/40 bg-violet-500/15 p-3">
          <Fingerprint className="h-7 w-7 text-violet-300"/>
        </div>
        <div>
          <p className="text-[10px] font-semibold tracking-widest text-violet-300">
            MEMBER SERVICES
          </p>
          <h3 className="text-2xl font-bold text-cyan-200">
            TROO ID
          </h3>
        </div>
      </div>

      {!approved?(
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3">
          <p className="text-sm font-semibold text-amber-200">
            Approved membership required
          </p>
          <p className="mt-1 text-xs text-slate-300">
            Enterprise establishment is available to active,
            approved members.
          </p>
        </div>
      ):existing?(
        <div className="space-y-3">
          <div className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 p-3">
            <p className="text-xs text-cyan-300">
              YOUR ENTERPRISE
            </p>
            <p className="mt-1 break-words text-lg font-bold text-white">
              {existing.name}
            </p>
          </div>
          <a
            href={'/ai-revenue-os/clients/'+encodeURIComponent(existing.clientAccountId)}
            className="block rounded-xl bg-cyan-300 px-4 py-3 text-center font-bold text-slate-950"
          >
            Open enterprise workspace
          </a>
          <p className="text-xs text-slate-300">
            Your next destination is Seal Maker Studios.
          </p>
        </div>
      ):(
        <form onSubmit={establish} className="space-y-3">
          <div>
            <h4 className="font-semibold text-white">
              Establish your enterprise
            </h4>
            <p className="mt-1 text-sm text-slate-300">
              Begin building your digital empire.
            </p>
          </div>

          <label className="block text-sm font-medium text-slate-200">
            Enterprise name
            <input
              value={name}
              onChange={e=>setName(e.target.value)}
              maxLength={160}
              disabled={busy}
              autoComplete="organization"
              placeholder="Enter your enterprise name"
              className="mt-2 w-full rounded-xl border border-slate-600 bg-slate-950/80 px-3 py-3 text-white outline-none transition focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/20"
            />
          </label>

          <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 shrink-0 text-violet-300"/>
              Establish your digital enterprise
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-300"/>
              Associate with your member profile
            </div>
            <div className="flex items-center gap-2">
              <LayoutDashboard className="h-4 w-4 shrink-0 text-cyan-300"/>
              Create your dedicated client workspace
            </div>
            <div className="flex items-center gap-2">
              <Stamp className="h-4 w-4 shrink-0 text-violet-300"/>
              Prepare for Seal Maker Studios
            </div>
          </div>

          {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}

          <button
            type="submit"
            disabled={!valid||busy||!onEstablish}
            className="w-full rounded-xl border border-violet-300/50 bg-gradient-to-r from-violet-600 to-cyan-600 px-4 py-3 font-bold text-white shadow-lg transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy?'Establishing enterprise…':'Establish my enterprise'}
          </button>

          {!onEstablish&&(
            <p className="text-center text-xs text-amber-200">
              Development preview — persistence not connected.
            </p>
          )}

          <p className="text-xs text-slate-400">
            Creates a digital enterprise workspace, not a government
            business registration.
          </p>
        </form>
      )}
    </section>
  );
}
