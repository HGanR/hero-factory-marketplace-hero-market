'use client';
/** Shared uniform scale control. Each world supplies its validated bounds. */
export default function ModelScaleControl({label,value,resetValue=1,onChange,min=.05,max=20,disabled=false}:{label:string;value:number;resetValue?:number;onChange:(scale:number)=>void;min?:number;max?:number;disabled?:boolean}){
 const change=(value:string)=>{const scale=Number(value);if(Number.isFinite(scale)&&scale>=min&&scale<=max)onChange(scale);};
 return <fieldset disabled={disabled} style={{color:'#e0f4ff',minWidth:0,border:'1px solid #36526b',borderRadius:8,padding:9,marginTop:10}}>
  <legend>{label} size</legend><span>{Math.round(value*100)}%</span>
  <input aria-label={`${label} size slider`} type="range" min={min} max={max} step={.05} value={value} onChange={e=>change(e.target.value)} style={{width:'100%',accentColor:'#65bfff'}}/>
  <label>Scale <input aria-label={`${label} scale`} type="number" min={min} max={max} step={.05} value={value} onChange={e=>change(e.target.value)} style={{width:80,background:'#16364a',color:'#e0f4ff',border:'1px solid #466a80',borderRadius:5,padding:4}}/></label>{' '}
  <button type="button" style={{background:'#16364a',color:'#e0f4ff',border:'1px solid #466a80',borderRadius:5,padding:4}} onClick={()=>onChange(resetValue)}>Reset {label} size</button>
 </fieldset>;
}
