/** Conservative exact-variant identity for reviewed tyre evidence.
 * A matching identifier is not permission to publish or proof of fitment.
 * Unknown fields never become negative flags or empty OE markings.
 */
export type ExactTyreEvidence={
 brand:string;model:string;width:number;profile:number;rim:number;
 load:string;speed:string;season:"summer"|"winter"|"all-season";
 construction:string;xl:boolean;runFlat:boolean;
 oe:readonly string[];suffix:string;
 verified:boolean;
};
const normalized=(v:unknown)=>typeof v==="string"?v.trim().normalize("NFC").toUpperCase().replace(/\s+/g," "):"";
const integer=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max;
const validLoad=(v:string)=>/^[0-9]{2,3}(?:\/[0-9]{2,3})?$/.test(v)&&v.split("/").every(n=>Number(n)>=50&&Number(n)<=130);
const speeds=new Set(["A1","A2","A3","A4","A5","A6","A7","A8","B","C","D","E","F","G","J","K","L","M","N","P","Q","R","S","T","U","H","V","W","Y","(Y)"]);
export function exactTyreIdentity(e:ExactTyreEvidence):string|null{
 if(!e||e.verified!==true)return null;
 const brand=normalized(e.brand),model=normalized(e.model),load=normalized(e.load),speed=normalized(e.speed),construction=normalized(e.construction);
 if(!brand||!model||!integer(e.width,125,385)||!integer(e.profile,20,95)||!integer(e.rim,10,26)||
 !validLoad(load)||!speeds.has(speed)||!["summer","winter","all-season"].includes(e.season)||
 !construction||typeof e.xl!=="boolean"||typeof e.runFlat!=="boolean"||!Array.isArray(e.oe)||
 e.oe.some(v=>!normalized(v))||typeof e.suffix!=="string")return null;
 return JSON.stringify(["tyre-exact-v1",brand,model,e.width,e.profile,e.rim,load,speed,e.season,construction,e.xl,e.runFlat,[...new Set(e.oe.map(normalized))].sort(),normalized(e.suffix)]);
}
export function compareExactTyreIdentity(a:ExactTyreEvidence,b:ExactTyreEvidence):"exact_candidate"|"different_variant"|"needs_review"{
 const left=exactTyreIdentity(a),right=exactTyreIdentity(b);
 return !left||!right?"needs_review":left===right?"exact_candidate":"different_variant";
}
