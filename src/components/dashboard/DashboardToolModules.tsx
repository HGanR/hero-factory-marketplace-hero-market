"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Box, Building2, Globe, Layers, ShieldCheck, Stamp, Barcode, Copyright, Rocket, Landmark, BrainCircuit, Workflow, ChartNoAxesCombined, Calendar, User, Activity, Users, Map, Coins, Shirt, Code, MapPin, QrCode, Infinity as InfinityIcon, Settings, ArrowLeftRight } from "lucide-react";
import { HolographicCard, HOLO_TILE_SM } from "./HolographicCard";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

type ToolLink = { href: string; label: string };
type ToolSection = { title: string; links: ToolLink[] };

/** Build / Worlds / … / Trade — all tools except Developer + footer. */
export const DASHBOARD_TOOL_MAIN_SECTIONS: ToolSection[] = [
  {
    title: "Build",
    links: [
      { href: "/site-builder", label: "Site Builder" },
      { href: "/property-twin", label: "Property Twin" },
      { href: "/entity-maps", label: "Entity Mapping" },
      { href: "/trust-records?tab=settings", label: "Trust Records" },
      { href: "/seal-maker", label: "Seal Maker" },
      { href: "/barcode-registry", label: "Barcode Registry & Certificates" },
      { href: "/trademark-prep", label: "Trademark Prep" },
      { href: "/copyright-steps", label: "Copyright Steps" },
    ],
  },
  {
    title: "Worlds",
    links: [
      { href: "/troo-town", label: "Troo Town" },
      { href: "/worlds", label: "World Explorer" },
      { href: "/star-fleet", label: "Star Fleet" },
    ],
  },
  {
    title: "Financial",
    links: [{ href: "/financial-readiness", label: "Financial Readiness Center" }],
  },
  {
    title: "Operate",
    links: [
      { href: "/app/agents", label: "AI Agency" },
      { href: "/ret", label: "RET" },
      { href: "/workflows", label: "Workflows" },
      { href: "/accounting", label: "Accounting" },
      { href: "/grant-writing", label: "Grant Writing" },
      { href: "/meet", label: "Meetings" },
      { href: "/avatars", label: "Avatar" },
      { href: "/wreck-room", label: "Wreck Room" },
      { href: "/platform/events", label: "Platform Activity" },
    ],
  },
  {
    title: "Community",
    links: [
      { href: "/community", label: "Community" },
      { href: "/mission-path", label: "Mission Path" },
      { href: "/ai-revenue-os", label: "Road Map" },
    ],
  },
  {
    title: "Trade",
    links: [
      { href: "/dashboard/market", label: "Crypto Market" },
      { href: "/nft-marketplace", label: "NFT Market" },
      { href: "/apps", label: "App Marketplace" },
      { href: "/merch-creation", label: "Merch Creation" },
      { href: "/securities", label: "Certified Securities" },
      { href: "/ai-revenue-os", label: "AI Revenue OS" },
    ],
  },
];

/** Developer / platform and legacy quick links */
export const DASHBOARD_TOOL_ADVANCED_SECTION: ToolSection = {
  title: "Developer",
  links: [
    { href: "/developers", label: "Developer Portal" },
    { href: "/platform-map", label: "Platform Map" },
  ],
};

export const DASHBOARD_FOOTER_LINKS: ToolLink[] = [
  { href: "/trust", label: "Digital Asset Trust" },
  { href: "/qr-maker", label: "QR Gen" },
  { href: "/otoco-mirror", label: "Otoco" },
];

const icons = { "Site Builder":Box,"Property Twin":Building2,"Entity Mapping":Workflow,"Trust Records":ShieldCheck,"Seal Maker":Stamp,"Barcode Registry & Certificates":Barcode,"Trademark Prep":Copyright,"Copyright Steps":Copyright,"Troo Town":Building2,"World Explorer":Globe,"Star Fleet":Rocket,"Financial Readiness Center":Landmark,"AI Agency":BrainCircuit,"RET":Box,"Workflows":Workflow,"Accounting":ChartNoAxesCombined,"Grant Writing":Landmark,"Meetings":Calendar,"Avatar":User,"Wreck Room":Settings,"Platform Activity":Activity,"Community":Users,"Mission Path":Layers,"Road Map":Map,"Crypto Market":Coins,"NFT Market":Box,"App Marketplace":Box,"Merch Creation":Shirt,"Certified Securities":ShieldCheck,"AI Revenue OS":BrainCircuit,"Developer Portal":Code,"Platform Map":MapPin,"Digital Asset Trust":Layers,"QR Gen":QrCode,"Otoco":InfinityIcon };
const sectionIcons = {Build:Layers,Worlds:Globe,Financial:Landmark,Operate:Settings,Community:Users,Trade:ArrowLeftRight,Advanced:Code};
function ModuleLink({ href, label }: ToolLink) {
 const Icon=icons[label as keyof typeof icons] || Box;
  return (
    <Link
      href={href}
      className={`${HOLO_TILE_SM} flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium text-slate-100 hover:text-white transition-colors`}
    >
      <Icon className="w-5 h-5 shrink-0 text-cyan-100"/><span className="flex-1">{label}</span><ChevronRight className="w-4 h-4 shrink-0 text-cyan-300"/>
    </Link>
  );
}

function CollapsibleToolsPanel({
  title,
  openLabel,
  defaultOpen = true,
  children,
  id,
}: {
  title: string;
  openLabel: string;
  defaultOpen?: boolean;
  children: ReactNode;
  id: string;
}) {
  return (
    <Collapsible id={id} defaultOpen={defaultOpen} className="rounded-xl border border-white/10 bg-black/20">
      <CollapsibleTrigger
        className="group flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-cyan-100 hover:bg-white/5
          data-[state=open]:bg-white/[0.04] focus:outline-none focus:ring-2 focus:ring-cyan-400/40 rounded-xl"
      >
        {title}
        <span className="text-xs text-slate-500 font-normal">{openLabel}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-white/10 px-4 py-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function DashboardToolModules({allTools=true,advanced=true}:{allTools?:boolean;advanced?:boolean}={}) {
  if(!allTools&&!advanced)return null;
  return (
    <HolographicCard accent="cyan">
      <div className="p-3">
        <h2 className="text-lg font-semibold text-cyan-100 mb-2 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-cyan-400/70" />
          Platform tools
        </h2>
        <p className="text-sm text-slate-400 mb-6">Your connected platform services.</p>

        <div className="hf-tool-grid">
          {[...(allTools?DASHBOARD_TOOL_MAIN_SECTIONS:[]),...(advanced?[{title:"Advanced",links:[...DASHBOARD_TOOL_ADVANCED_SECTION.links,...DASHBOARD_FOOTER_LINKS]}]:[])].map(section=>{const Icon=sectionIcons[section.title as keyof typeof sectionIcons]||Box;return <div key={section.title} data-section={section.title} className="hf-tool-column"><h3 className="flex items-center gap-2 text-sm font-bold uppercase text-cyan-100 mb-3"><Icon className="w-6 h-6"/>{section.title}</h3><div className="flex flex-col gap-1">{section.links.map(link=><ModuleLink key={link.href} {...link}/>)}</div></div>})}
        </div>
      </div>
    </HolographicCard>
  );
}
