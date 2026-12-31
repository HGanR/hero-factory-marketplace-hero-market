import {eq} from 'drizzle-orm';
import {mysqlTable,varchar,int,json,timestamp} from 'drizzle-orm/mysql-core';
import {createHash} from 'node:crypto';
import {getDb,withDbTimeout} from '@/lib/db';
import {verseWorldAvailable} from './city-preview-mode';
import {defaultVersePublication,validateVersePublication,nextVersePublication,VersePublicationConflict,type VersePublication} from './verse-publication';
// Same existing JSON snapshot table, separate world key and type. No migration,
// no changes to the GREEN world ID or its GreenLayout validator.
const verseRows=mysqlTable('green_terrain_layouts',{
 worldId:varchar('worldId',{length:64}).primaryKey(),
 revision:int('revision').notNull(),
 layout:json('layout').$type<VersePublication>().notNull(),
 updatedAt:timestamp('updatedAt').defaultNow().onUpdateNow().notNull(),
});
export function versePublicationBucket(env:{VERCEL_ENV?:string;VERCEL_GIT_COMMIT_REF?:string}=process.env){
 if(!verseWorldAvailable(env))throw Error('TROO-VERSE publication unavailable in this environment.');
 if(env.VERCEL_ENV==='production')return 'troo-verse';
 return 'verse-preview-'+createHash('sha256').update(env.VERCEL_GIT_COMMIT_REF!).digest('hex').slice(0,20);
}
function checked(row:{revision:number;layout:unknown}){
 const publication=validateVersePublication(row.layout);
 if(publication.layout.revision!==row.revision)throw Error('Published revision mismatch.');
 return publication;
}
export async function loadVersePublication(){
 const bucket=versePublicationBucket();
 return withDbTimeout((async()=>{
  const db=await getDb();
  const [row]=await db.select().from(verseRows).where(eq(verseRows.worldId,bucket)).limit(1);
  // Never read or seed the original town, or merge production into a preview.
  return row?checked(row):defaultVersePublication();
 })(),5000,'TROO-VERSE published layout');
}
export async function saveVersePublication(value:unknown,expected:number){
 const draft=validateVersePublication(value),bucket=versePublicationBucket(),db=await getDb();
 return db.transaction(async tx=>{
  const [old]=await tx.select().from(verseRows).where(eq(verseRows.worldId,bucket)).limit(1).for('update');
  if(old)checked(old);
  const publication=nextVersePublication(draft,expected,old?.revision??0);
  if(old)await tx.update(verseRows).set({revision:publication.layout.revision,layout:publication,updatedAt:new Date()}).where(eq(verseRows.worldId,bucket));
  else await tx.insert(verseRows).values({worldId:bucket,revision:publication.layout.revision,layout:publication});
  return publication;
 });
}
export {VersePublicationConflict};
