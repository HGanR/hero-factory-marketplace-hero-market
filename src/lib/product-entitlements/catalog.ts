export const PRODUCTS = [
 {key:"nft-studio",label:"NFT Studio",group:"Studio Access",defaultEnabled:false},
 {key:"sovereign-identification",label:"Sovereign Identification Studio™",group:"Studio Access",defaultEnabled:false},
 {key:"dashboard-tools",label:"All Tools",group:"Dashboard Access",defaultEnabled:true},
 {key:"dashboard-advanced",label:"Advanced Tools",group:"Dashboard Access",defaultEnabled:true},
 {key:"dashboard-mission",label:"Mission Control",group:"Dashboard Access",defaultEnabled:true},
 {key:"dashboard-inbox",label:"Executive Inbox",group:"Dashboard Access",defaultEnabled:true},
] as const;
export type ProductKey = typeof PRODUCTS[number]["key"];
export function isProductKey(value:unknown):value is ProductKey{return PRODUCTS.some(p=>p.key===value);}
export function effectiveGrants(rows:{product_key:string;enabled:number|boolean;expired:number|boolean}[]):ProductKey[]{return PRODUCTS.filter(p=>{const r=rows.find(r=>r.product_key===p.key);return r?Boolean(r.enabled)&&!Boolean(r.expired):p.defaultEnabled}).map(p=>p.key);}
