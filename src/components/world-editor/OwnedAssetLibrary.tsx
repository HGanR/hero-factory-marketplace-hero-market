"use client";

import { useState, useEffect } from "react";
import { FREE_INFRASTRUCTURE_ASSETS } from "@/lib/world-assets/free-infrastructure";
import { useAccount } from "wagmi";
import { purchaseWithWallet, recoverPurchase } from "@/lib/world-checkout/client";

export interface OwnedAsset {
  id: string;
  slug: string;
  name: string;
  category: string;
  modelUrl?: string;
  previewImageUrl?: string;
}

function TownPlacement({asset}:{asset:OwnedAsset}) {
 const [status,setStatus]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [ready,setReady]=useState(false);
 useEffect(()=>{let active=true;fetch("/api/world-assets/property-placement-request?assetId="+encodeURIComponent(asset.id),{cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||"Status unavailable");if(active){setStatus(d.status);setReady(true)}}).catch(e=>{if(active)setNotice(e.message)});return()=>{active=false}},[asset.id]);
 async function submit(){
  if(busy||!ready||status)return;
  if(!window.confirm("Authorize administrator review and placement of "+asset.name+" in public TROO-TOWN? Visitors may view and retrieve the model if published. This does not transfer ownership or charge a fee."))return;
  setBusy(true);setNotice("");
  try{
   const url="/api/world-assets/property-draft";
   const existing=await fetch(url+"?assetId="+encodeURIComponent(asset.id),{cache:"no-store"});
   const draft=await existing.json();if(!existing.ok)throw Error(draft.error||"Property unavailable");
   if(!draft.draft){
    const saved=await fetch(url,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({assetId:asset.id,sign:asset.name.slice(0,80),wall:"#a1a1aa",trim:"#243342"})});
    const d=await saved.json();if(!saved.ok||!d.success)throw Error(d.error||"Property save failed");
   }
   const response=await fetch("/api/world-assets/property-placement-request",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({assetId:asset.id})});
   const d=await response.json();if(!response.ok||!d.success)throw Error(d.error||"Request failed");setStatus(d.status);
  }catch(e){setNotice(e instanceof Error?e.message:"Request failed")}finally{setBusy(false)}
 }
 return <div style={{padding:"4px 8px",fontSize:11,color:"#a0d4ff"}}>
 {status?<p role="status">TROO-TOWN request: {status}</p>:<button type="button" disabled={!ready||busy} onClick={()=>void submit()} style={{width:"100%",padding:8,border:"1px solid #38a4d5",borderRadius:6,color:"#a0d4ff",background:"rgba(34,211,238,0.2)"}}>{busy?"Submitting…":"Request TROO-TOWN Placement"}</button>}
 {notice&&<p role="status">{notice}</p>}
 </div>;
}

interface CatalogAsset {
  id: string;
  slug: string;
  name: string;
  category: string;
  tokenPrice: number;
  modelUrl?: string;
  previewImageUrl?: string;
}

interface OwnedAssetLibraryProps {
  assets: OwnedAsset[];
  selectedAssetId: string | null;
  onSelectAsset: (assetId: string | null) => void;
  loading?: boolean;
  onAssetPurchased?: () => void;
  /** When true, renders without absolute positioning (for nav dropdown) */
  embedded?: boolean;
  checkoutAssetId?: string;
  showFreeInfrastructure?: boolean;
}

export function OwnedAssetLibrary({
  assets,
  selectedAssetId,
  onSelectAsset,
  loading,
  onAssetPurchased,
  embedded,
  checkoutAssetId,
  showFreeInfrastructure = false,
}: OwnedAssetLibraryProps) {
  const [showCatalog, setShowCatalog] = useState(!!checkoutAssetId);
  const [showInfrastructure, setShowInfrastructure] = useState(false);
  const [infrastructureSearch, setInfrastructureSearch] = useState("");
  const [infrastructureGroup, setInfrastructureGroup] = useState("all");

  const infrastructureGroups = [
    "all",
    ...new Set(FREE_INFRASTRUCTURE_ASSETS.map(a => a.group))
  ];

  const filteredInfrastructure = FREE_INFRASTRUCTURE_ASSETS.filter(a =>
    (infrastructureGroup === "all" || a.group === infrastructureGroup) &&
    `${a.name} ${a.description} ${a.group}`.toLowerCase()
      .includes(infrastructureSearch.trim().toLowerCase())
  );
  const [catalog, setCatalog] = useState<CatalogAsset[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [catalogIndex, setCatalogIndex] = useState(0);
  const [purchasing, setPurchasing] = useState<string | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const { isConnected, address, connector } = useAccount();
  const [purchaseStatus, setPurchaseStatus] = useState("");

  const [catalogCategory, setCatalogCategory] = useState<string>("all");

  useEffect(() => {
    if (!showCatalog) return;
    setCatalogLoading(true);
    const url = catalogCategory === "all"
      ? "/api/world-assets"
      : `/api/world-assets?category=${encodeURIComponent(catalogCategory)}`;
    let active = true;
    setCatalogError("");
    setCatalogIndex(0);
    fetch(url, { cache: "no-store" })
      .then((res) => { if (!res.ok) throw new Error("Catalog unavailable"); return res.json(); })
      .then((data) => { if (active) setCatalog((data.assets ?? []).filter((a:CatalogAsset)=>!checkoutAssetId||a.id===checkoutAssetId)); })
      .catch(() => { if (active) { setCatalog([]); setCatalogError("Unable to load catalog. Close and reopen to retry."); } })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [showCatalog, catalogCategory, checkoutAssetId]);

  const ownedIds = new Set(assets.map((a) => a.id));

  async function handlePurchase(assetId: string, tokenPrice: number) {
    if (purchasing) return;
    setPurchaseError(null);
    setPurchasing(assetId);
    try {
      let json;
      if (tokenPrice > 0) {
        if (!isConnected || !address || !connector) throw new Error("Connect your Polygon wallet first.");
        json = await purchaseWithWallet(assetId, connector, address, setPurchaseStatus);
      } else {
        const res = await fetch(`/api/world-assets/${encodeURIComponent(assetId)}/purchase`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          credentials: "same-origin", body: "{}",
        });
        json = await res.json();
        if (!res.ok) throw new Error(json.error || "Purchase failed");
      }
      if (json.success) {
        onAssetPurchased?.();
        setShowCatalog(false);
      } else {
        setPurchaseError(json.error || "Purchase failed");
      }
    } catch (err) {
      setPurchaseError(err instanceof Error ? err.message : "Purchase failed");
    } finally {
      setPurchasing(null);
    }
  }

  const wrapperStyle: React.CSSProperties = embedded
    ? { width: "min(280px, calc(100vw - 48px))", fontFamily: "system-ui, sans-serif" }
    : {
        position: "absolute",
        top: 60,
        left: 12,
        width: 200,
        maxHeight: "calc(100vh - 140px)",
        background: "linear-gradient(145deg,#102d40ee,#030812f5)",
        boxShadow: "0 0 24px #0891b233",
        backdropFilter: "blur(10px)",
        border: "1px solid rgba(34,211,238,0.5)",
        borderRadius: 12,
        padding: 12,
        overflowY: "auto",
        zIndex: 10,
        fontFamily: "system-ui, sans-serif",
      };

  return (
    <div className="owned-asset-library" style={wrapperStyle}>
      <style>{`.owned-asset-library button{transition:box-shadow .18s,border-color .18s}.owned-asset-library button:not(:disabled):hover{box-shadow:0 0 12px #22d3ee55}.owned-asset-library button:focus-visible{outline:2px solid #67e8f9;outline-offset:2px}.owned-asset-library button:disabled{opacity:.6}`}</style>
      {!embedded && (
        <div style={{ fontWeight: 700, color: "#e0f4ff", marginBottom: 8, fontSize: 13 }}>
          📦 Owned Assets
        </div>
      )}
      {loading ? (
        <div style={{ color: "rgba(224,244,255,0.6)", fontSize: 12 }}>Loading...</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            aria-expanded={showCatalog}
            onClick={() => setShowCatalog(!showCatalog)}
            style={{
              padding: "6px 10px",
              background: showCatalog ? "rgba(16,185,129,0.3)" : "rgba(34,211,238,0.2)",
              border: `1px solid ${showCatalog ? "#10b981" : "rgba(34,211,238,0.5)"}`,
              borderRadius: 6,
              color: showCatalog ? "#6ee7b7" : "#a0d4ff",
              fontSize: 11,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            {showCatalog ? "▼ Hide catalog" : "Browse & buy assets"}
          </button>
          {purchaseStatus && <p role="status" style={{color:"#a0d4ff",fontSize:12}}>{purchaseStatus}</p>}
          {purchaseError && (
            <div style={{ color: "#f87171", fontSize: 11, marginBottom: 4 }}>{purchaseError}</div>
          )}
          {showCatalog && (
            <div style={{ marginBottom: 6 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
                {["all", "building", "venue", "meeting_node", "props"].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={catalogCategory === cat}
                    onClick={() => setCatalogCategory(cat)}
                    style={{
                      padding: "2px 6px",
                      fontSize: 10,
                      background: catalogCategory === cat ? "rgba(34,211,238,0.6)" : "rgba(3,12,26,0.5)",
                      border: "1px solid rgba(34,211,238,0.4)",
                      borderRadius: 4,
                      color: "#a0d4ff",
                      cursor: "pointer",
                    }}
                  >
                    {cat === "all" ? "All" : cat.replace("_", " ")}
                  </button>
                ))}
              </div>
              {catalog.some((a) => a.tokenPrice > 0) && !isConnected && (
                <div style={{ color: "#fbbf24", fontSize: 11, marginBottom: 4 }}>
                  Use Connect Wallet to buy with TROO.
                </div>
              )}
              {catalogLoading ? (
                <div style={{ color: "rgba(224,244,255,0.5)", fontSize: 11 }}>Loading...</div>
              ) : catalogError ? (
                <div role="alert" style={{color:"#f87171"}}>{catalogError}</div>
              ) : catalog.length === 0 ? (
                <div style={{ color: "rgba(224,244,255,0.5)", fontSize: 11 }}>No assets in catalog</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 320, overflowY: "auto" }}>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}><button type="button" aria-label="Previous asset" onClick={()=>setCatalogIndex(i=>(i+catalog.length-1)%catalog.length)}>‹</button><span style={{color:"#a0d4ff"}}>{catalogIndex+1} / {catalog.length}</span><button type="button" aria-label="Next asset" onClick={()=>setCatalogIndex(i=>(i+1)%catalog.length)}>›</button></div>
                  {catalog.slice(catalogIndex,catalogIndex+1).map((a) => (
                    <div
                      key={a.id}
                      style={{
                        padding: "6px 8px",
                        background: "rgba(3,12,26,0.5)",
                        borderRadius: 6,
                        fontSize: 11,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <div style={{minWidth:0,flex:1}}>{a.previewImageUrl && <img src={a.previewImageUrl} alt={a.name} loading="lazy" style={{width:"100%",height:90,objectFit:"contain",borderRadius:6}}/>}<div style={{color:"#e0f4ff"}}>{a.name}</div><div style={{color:"#fbbf24"}}>{a.tokenPrice} TROO</div></div>
                      {a.tokenPrice > 0 && address && <button disabled={!!purchasing} onClick={async()=>{
                        const hash=window.prompt("Recover an existing payment: full Polygon transaction hash. No new payment will be sent.");
                        if(!hash)return;setPurchasing(a.id);setPurchaseError(null);
                        try{await recoverPurchase(a.id,address,hash);onAssetPurchased?.();setShowCatalog(false);setPurchaseStatus("Purchase recovered.");}
                        catch(error){setPurchaseError(error instanceof Error?error.message:"Recovery failed");}
                        finally{setPurchasing(null);}
                      }}>Recover payment</button>}
                      {ownedIds.has(a.id) ? (
                        <span style={{ color: "#10b981", fontSize: 10 }}>Owned</span>
                      ) : (
                        <button
                          onClick={() => handlePurchase(a.id, a.tokenPrice)}
                          disabled={purchasing === a.id || (a.tokenPrice > 0 && !isConnected)}
                          style={{
                            padding: "2px 8px",
                            background: "rgba(16,185,129,0.4)",
                            border: "1px solid #10b981",
                            borderRadius: 4,
                            color: "#6ee7b7",
                            fontSize: 10,
                            cursor: purchasing === a.id ? "wait" : "pointer",
                          }}
                        >
                          {purchasing === a.id ? "..." : a.tokenPrice > 0 ? `Buy (${a.tokenPrice} TROO)` : "Get free"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            aria-pressed={!selectedAssetId}
            onClick={() => onSelectAsset(null)}
            style={{
              padding: "6px 10px",
              background: selectedAssetId ? "rgba(34,211,238,0.2)" : "rgba(34,211,238,0.5)",
              border: "1px solid rgba(34,211,238,0.5)",
              borderRadius: 6,
              color: "#a0d4ff",
              fontSize: 11,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            None (deselect)
          </button>
          {showFreeInfrastructure && !checkoutAssetId && (
            <section style={{
              border: "1px solid #22d3ee66",
              borderRadius: 10,
              padding: 8,
              background: "rgba(3,12,26,0.4)"
            }}>
              <button
                type="button"
                aria-expanded={showInfrastructure}
                onClick={() => setShowInfrastructure(v => !v)}
                style={{
                  width: "100%",
                  padding: 8,
                  border: "1px solid #22d3ee88",
                  borderRadius: 6,
                  background: "rgba(34,211,238,0.12)",
                  color: "#a5f3fc",
                  textAlign: "left",
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                {showInfrastructure ? "▼" : "▶"} Free Infrastructure
              </button>
              {showInfrastructure && (
                <div className="world-studio-infrastructure-library">
                  <p>Included with your world. No purchase required.</p>

                  <input
                    type="search"
                    aria-label="Search infrastructure"
                    placeholder="Search infrastructure..."
                    value={infrastructureSearch}
                    onChange={e => setInfrastructureSearch(e.target.value)}
                  />

                  <select
                    aria-label="Infrastructure category"
                    value={infrastructureGroup}
                    onChange={e => setInfrastructureGroup(e.target.value)}
                  >
                    {infrastructureGroups.map(group => (
                      <option key={group} value={group}>
                        {group === "all" ? "All infrastructure" : group}
                      </option>
                    ))}
                  </select>

                  <div className="world-studio-infrastructure-grid">
                    {filteredInfrastructure.map(asset => (
                      <button
                        type="button"
                        key={asset.id}
                        className="world-studio-infrastructure-card"
                        aria-pressed={selectedAssetId === asset.id}
                        onClick={() => onSelectAsset(asset.id)}
                        title={asset.description}
                      >
                        <span
                          className="world-studio-asset-symbol"
                          aria-hidden="true"
                        >
                          {{
                            street: "═",
                            sidewalk: "▤",
                            parkinglot: "P",
                            lightpost: "✦",
                            bench: "▰",
                            lake: "≋",
                            pond: "◉",
                            bridge: "⌒",
                            foundation: "▱"
                          }[asset.type]}
                        </span>

                        <strong>{asset.name}</strong>

                        <span className="world-studio-asset-group">
                          {asset.group}
                        </span>

                        <span className="world-studio-asset-free">
                          FREE
                        </span>

                        <span className="world-studio-asset-action">
                          {selectedAssetId === asset.id
                            ? "Click terrain"
                            : "+ Select"}
                        </span>
                      </button>
                    ))}
                  </div>

                  {!filteredInfrastructure.length && (
                    <p role="status">No matching infrastructure assets.</p>
                  )}
                </div>
              )}
            </section>
          )}
          {!checkoutAssetId && assets.map((a) => (
            <div key={a.id} className="world-studio-owned-card">
            <button
              aria-pressed={selectedAssetId === a.id}
              onClick={() => onSelectAsset(a.id)}
              style={{
                padding: "8px 10px",
                background: selectedAssetId === a.id ? "rgba(34,211,238,0.5)" : "rgba(3,12,26,0.6)",
                border: `1px solid ${selectedAssetId === a.id ? "#67e8f9" : "rgba(34,211,238,0.3)"}`,
                borderRadius: 8,
                color: "#e0f4ff",
                fontSize: 12,
                cursor: "pointer",
                textAlign: "left",
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              {a.previewImageUrl ? <img src={a.previewImageUrl} alt="" loading="lazy" style={{width:48,height:48,objectFit:"contain",border:"1px solid #22d3ee66",borderRadius:8,background:"#030812",flexShrink:0}} /> : <span
                style={{
                  width: 24,
                  height: 24,
                  background: "radial-gradient(ellipse at center,#22d3ee,#164e63)",
                  boxShadow: "0 0 8px #22d3ee55",
                  borderRadius: 4,
                  flexShrink: 0,
                }}
              />}
              <span style={{ fontWeight: 600, overflowWrap:"anywhere" }}>{a.name}</span>
            </button>
            {a.category==="building" && /^[0-9a-f-]{36}$/i.test(a.id) && <TownPlacement asset={a}/>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

