import {defaultVerseLayout,validateVerseLayout,type VerseLayout} from './verse-layout';
import {defaultNames,validateNames,type BuildingNames} from './district-plan';
export type VersePublication={version:1;layout:VerseLayout;names:BuildingNames};
export function defaultVersePublication():VersePublication{return {version:1,layout:defaultVerseLayout(),names:defaultNames()};}
export function validateVersePublication(value:unknown):VersePublication{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid published world.');
 const v=value as Partial<VersePublication>;
 if(v.version!==1||Object.keys(v).some(k=>!['version','layout','names'].includes(k)))throw Error('Invalid published world version.');
 return {version:1,layout:validateVerseLayout(v.layout),names:validateNames(v.names)};
}
export class VersePublicationConflict extends Error {}
export function nextVersePublication(value:unknown,expected:number,current:number):VersePublication{
 if(!Number.isSafeInteger(expected)||expected<0||expected>=2147483647||current!==expected)throw new VersePublicationConflict('The world changed. Reload the published layout before saving.');
 const valid=validateVersePublication(value);
 if(valid.layout.revision!==expected)throw new VersePublicationConflict('The draft revision does not match the published revision.');
 return {...valid,layout:{...valid.layout,revision:expected+1}};
}
