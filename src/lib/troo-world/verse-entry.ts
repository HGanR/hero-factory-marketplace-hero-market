/** Device-local startup guard. A failed or interrupted 3D launch never retries automatically. */
export const VERSE_ENTRY_KEY='troo-verse:entry-risk:v1';
type EntryStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;

export function beginVerseEntry(storage:EntryStorage|undefined,automatic:boolean):boolean{
 // If the risk marker cannot be saved, require a deliberate visitor action.
 if(!storage)return !automatic;
 try{
  if(automatic&&storage.getItem(VERSE_ENTRY_KEY)!==null)return false;
  storage.setItem(VERSE_ENTRY_KEY,'pending');
  return true;
 }catch{return !automatic;}
}

export function finishVerseEntry(storage:EntryStorage|undefined):void{
 try{storage?.removeItem(VERSE_ENTRY_KEY);}catch{}
}

export function rememberVerseEntryFailure(storage:EntryStorage|undefined):void{
 try{storage?.setItem(VERSE_ENTRY_KEY,'failed');}catch{}
}
