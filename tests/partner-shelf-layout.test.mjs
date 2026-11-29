import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const css=readFileSync("app/partners/studios.module.css","utf8");
const component=readFileSync("components/partners/PartnerStudioExperience.tsx","utf8");
const page=readFileSync("app/partners/[slug]/page.tsx","utf8");
const shelf=component.slice(component.indexOf("export function PartnerStudioProducts"),component.indexOf("export function PartnerStudioInvitation"));
const lastRule=selector=>[...css.matchAll(new RegExp(selector+"\\{([^{}]*)\\}","g"))].at(-1)?.[1]??"";
test("shared shelf uses independent clipped image box and normal flow product text",()=>{
 const media=[...css.matchAll(/\.productImage\{([^{}]*)\}/g)].findLast(m=>m[1].includes("isolation:isolate"))?.[1]??"";
 assert.match(media,/position:relative/);assert.match(media,/overflow:hidden/);assert.match(media,/flex:0 0 auto/);
 assert.match(lastRule("\\.productImage>img"),/position:absolute;inset:0/);
 assert.match(lastRule("\\.productImage>img"),/object-fit:contain/);
 assert.match(lastRule("\\.productImage>img"),/max-height:100%/);
 assert.match(css,/\.productBody\{position:relative;min-width:0;display:flex/);
 assert.doesNotMatch(css,/\.productCard:first-child/);
});
test("shared shelf responsive columns and visible accessible action",()=>{
 for(const n of [2,3,4])assert.match(css,new RegExp("grid-template-columns:repeat\\("+n+",minmax\\(0,1fr\\)\\)"));
 assert.match(css,/@media\(max-width:390px\)\{\.productGrid\{grid-template-columns:minmax\(0,1fr\)/);
 assert.match(lastRule("\\.productArrow"),/min-height:44px/);
 assert.match(shelf,/>View product /);
 assert.doesNotMatch(shelf,/SOURCE-ELIGIBLE ITEM|THE CURRENT SPOTLIGHT/);
});
test("shared partner template retains exact admitted products, empty status and source links",()=>{
 assert.match(page,/verifiedOffersForAdvertiser/);
 assert.match(page,/ordinaryShoppingPage/);
 assert.match(page,/<PartnerStudioProducts partner=\{partner\}/);
 assert.match(shelf,/if\(products\.length===0\)/);
 assert.match(shelf,/href=\{productHref\(p\)\}/);
 assert.match(shelf,/\/shop\/retail\?merchant=/);
 assert.match(shelf,/Images are shown only where existing source rights permit/);
});