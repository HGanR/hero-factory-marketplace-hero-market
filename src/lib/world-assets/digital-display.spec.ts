import test from "node:test";
import assert from "node:assert/strict";
import { digitalDisplaySchema, digitalDisplaysSchema, safeDisplayLink } from "./digital-display";
const display = {
 id:"123e4567-e89b-42d3-a456-426614174000",
 mediaId:"123e4567-e89b-42d3-a456-426614174001",
 surfaceId:"front-wall", position:{x:0,y:0}, width:0.5,height:0.5,rotation:0,
 text:"Visit our gallery",font:"Arial",color:"#ffffff",fontSize:24,alignment:"center",
 href:"https://example.com/gallery",hotspots:[]
};
test("valid gallery display",()=>assert.equal(digitalDisplaySchema.safeParse(display).success,true));
test("reject unsafe URL schemes and credentials",()=>{
 for(const href of ["javascript:alert(1)","data:text/html,hi","http://example.com","//example.com","https://user:pass@example.com"]) assert.equal(safeDisplayLink(href),false);
});
test("reject overflowing displays and hotspots",()=>{
 assert.equal(digitalDisplaySchema.safeParse({...display,position:{x:0.8,y:0}}).success,false);
 assert.equal(digitalDisplaySchema.safeParse({...display,hotspots:[{x:0.9,y:0,width:0.2,height:0.2,href:display.href,label:"Gallery"}]}).success,false);
});
test("reject invalid fonts, colors and excessive display count",()=>{
 assert.equal(digitalDisplaySchema.safeParse({...display,font:"custom"}).success,false);
 assert.equal(digitalDisplaySchema.safeParse({...display,color:"red"}).success,false);
 assert.equal(digitalDisplaysSchema.safeParse(Array.from({length:11},()=>display)).success,false);
});
