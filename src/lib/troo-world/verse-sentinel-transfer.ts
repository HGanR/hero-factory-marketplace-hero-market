// Exit runs seat -> outside; entry is precisely the reverse. Vehicle motion
// is prohibited until the doors have closed. All consumers share this clock.
export const SENTINEL_TRANSFER_SECONDS=3.2;
const smooth=(t:number)=>{const x=Math.max(0,Math.min(1,t));return x*x*(3-2*x);};
export function sentinelTransfer(elapsed:number,entering:boolean){
 const t=Math.max(0,Math.min(SENTINEL_TRANSFER_SECONDS,elapsed));
 const exitTime=entering?SENTINEL_TRANSFER_SECONDS-t:t;
 const door=Math.min(smooth(t/.6),smooth((SENTINEL_TRANSFER_SECONDS-t)/.6));
 // Open door fully before shifting the occupant; hold open until clear.
 const outside=smooth((exitTime-.65)/1.88);
 const turn=smooth((exitTime-.65)/.8);
 const stand=smooth((exitTime-1.12)/1.12);
 const step=Math.sin(Math.PI*smooth((exitTime-1.45)/1.05));
 return {door,outside,turn,stand,step};
}
