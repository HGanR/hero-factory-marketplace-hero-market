export const PRODUCTS = [{key:"nft-studio",label:"NFT Studio"},{key:"sovereign-identification",label:"Sovereign Identification Studio™"}] as const;
export type ProductKey = typeof PRODUCTS[number]["key"];
export function isProductKey(value: unknown): value is ProductKey {return PRODUCTS.some(p=>p.key===value);}
