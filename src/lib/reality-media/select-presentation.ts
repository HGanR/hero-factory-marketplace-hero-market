export type RealityPresentation = {pathname:string;title:string;service:string;keywords:string;published:boolean;mime:string};
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function selectPresentation(topic:string,entries:RealityPresentation[]):RealityPresentation|null {
 const query=" "+normalize(topic)+" ";
 if(!topic.trim())return null;
 const matches=(s:string)=>{const n=normalize(s);return n.length>=3&&query.includes(" "+n+" ");};
 const ranked=entries.filter(e=>e.published===true&&["video/mp4","image/gif"].includes(e.mime)).map(e=>({e,score:(matches(e.service)?10:0)+(matches(e.title)?5:0)+Math.min(4,e.keywords.split(",").filter(matches).length)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.e.pathname.localeCompare(b.e.pathname));
 return ranked[0]?.e??null;
}
