"use client";
import { memberInfrastructure } from "@/lib/world-assets/member-infrastructure";

import { useState, useEffect } from "react";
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
}

export function OwnedAssetLibrary({
  assets,
  selectedAssetId,
  onSelectAsset,
  loading,
  onAssetPurchased,
  embedded,
  checkoutAssetId,
}: OwnedAssetLibraryProps) {
  const [showCatalog, setShowCatalog] = useState(!!checkoutAssetId);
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
    ? { width: 280, fontFamily: "system-ui, sans-serif" }
    : {
        position: "absolute",
        top: 60,
        left: 12,
        width: 200,
        maxHeight: "calc(100vh - 140px)",
        background: "rgba(10,20,40,0.92)",
        backdropFilter: "blur(10px)",
        border: "1px solid rgba(42,111,189,0.5)",
        borderRadius: 12,
        padding: 12,
        overflowY: "auto",
        zIndex: 10,
        fontFamily: "system-ui, sans-serif",
      };

  return (
    <div style={wrapperStyle}>
      {!embedded && (
        <div style={{ fontWeight: 700, color: "#e0f4ff", marginBottom: 8, fontSize: 13 }}>
          📦 World Construction Library
        </div>
      )}
      {loading ? (
        <div style={{ color: "rgba(224,244,255,0.6)", fontSize: 12 }}>Loading...</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            onClick={() => setShowCatalog(!showCatalog)}
            style={{
              padding: "6px 10px",
              background: showCatalog ? "rgba(16,185,129,0.3)" : "rgba(42,111,189,0.2)",
              border: `1px solid ${showCatalog ? "#10b981" : "rgba(42,111,189,0.5)"}`,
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
                    onClick={() => setCatalogCategory(cat)}
                    style={{
                      padding: "2px 6px",
                      fontSize: 10,
                      background: catalogCategory === cat ? "rgba(42,111,189,0.6)" : "rgba(20,40,80,0.5)",
                      border: "1px solid rgba(42,111,189,0.4)",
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
                        background: "rgba(20,40,80,0.5)",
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
            onClick={() => onSelectAsset(null)}
            style={{
              padding: "6px 10px",
              background: selectedAssetId ? "rgba(42,111,189,0.2)" : "rgba(42,111,189,0.5)",
              border: "1px solid rgba(42,111,189,0.5)",
              borderRadius: 6,
              color: "#a0d4ff",
              fontSize: 11,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            None (deselect)
          </button>
          {!checkoutAssetId && assets.some(a=>memberInfrastructure(a.id)) && <div style={{color:"#6ee7b7",fontSize:12,fontWeight:700}}>Included infrastructure · reusable</div>}
          {!checkoutAssetId && [...assets.filter(a=>memberInfrastructure(a.id)), ...assets.filter(a=>!memberInfrastructure(a.id))].map((a,index) => (
            <div key={a.id}>
            {!memberInfrastructure(a.id) && (index===0 || memberInfrastructure(assets.filter(x=>memberInfrastructure(x.id))[index-1]?.id ?? "")) && <div style={{color:"#a0d4ff",fontSize:12,margin:"8px 0"}}>Owned commercial assets</div>}
            <button
              key={a.id}
              onClick={() => onSelectAsset(a.id)}
              style={{
                padding: "8px 10px",
                background: selectedAssetId === a.id ? "rgba(42,111,189,0.5)" : "rgba(20,40,80,0.6)",
                border: `1px solid ${selectedAssetId === a.id ? "#5a9fd4" : "rgba(42,111,189,0.3)"}`,
                borderRadius: 8,
                color: "#e0f4ff",
                fontSize: 12,
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                width: "100%",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                style={{
                  width: 24,
                  height: 24,
                  background: "#2a6fbd",
                  borderRadius: 4,
                  flexShrink: 0,
                }}
              />
              <span style={{ fontWeight: 600 }}>{a.name}</span>
            </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

