"use client";
import {useEffect,useState} from "react";
import type {ProductKey} from "@/lib/product-entitlements/catalog";
export function useProductEntitlements(){
 const [grants,setGrants]=useState<ProductKey[]>([]);
 useEffect(()=>{let alive=true;let controller:AbortController|undefined;
 const refresh=async()=>{controller?.abort();const c=new AbortController();controller=c;try{const r=await fetch("/api/member/product-entitlements",{cache:"no-store",credentials:"same-origin",signal:c.signal});const d=await r.json();if(alive&&!c.signal.aborted)setGrants(r.ok&&Array.isArray(d.grants)?d.grants:[])}catch{if(alive&&!c.signal.aborted)setGrants([])}};
 const clear=()=>{controller?.abort();setGrants([])};void refresh();const timer=window.setInterval(refresh,15000);window.addEventListener("focus",refresh);window.addEventListener("admin-logout",clear);return()=>{alive=false;controller?.abort();clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("admin-logout",clear)}},[]);
 return (key:ProductKey)=>grants.includes(key);
}
