/** Conservative product-level classification. Structured source category wins;
 * title is a fallback, and ambiguous evidence is explicitly reviewable.
 * No service, tyre quote or publication permission is inferred. */
import {isIndustrialPpe} from "../awin/tooled-up-taxonomy.mjs";
const RULES: readonly [string,string,RegExp][]=[
 ["tech","Televisions",/\b(?:smart tvs?|oled tvs?|qled tvs?|televisions?)\b/i],
 ["tech","Gaming & accessories",/\b(?:games consoles?|gaming headsets?|gaming controllers?|gamepads?)\b/i],
 ["fashion","Jewellery",/\b(?:necklaces?|bracelets?|earrings?|pendant necklaces?)\b/i],
 ["garden-outdoors","Garden equipment",/\b(?:greenhouses?|garden hoses?|watering cans?|compost bins?|bird feeders?)\b/i],
 ["baby-nursery","Baby clothing",/\b(?:baby bodysuits?|baby sleepsuits?|baby rompers?)\b/i],
 ["home","Furniture",/\b(?:coffee tables?|console tables?|bedside tables?|dining chairs?|ottomans?|recliners?|tv stands?|display cabinets?)\b/i],
 ["home","Lighting",/\b(?:pendant lights?|floor lamps?|table lamps?|ceiling lights?|wall lights?|chandeliers?)\b/i],
 ["home","Kitchenware",/\b(?:cookware|saucepans?|frying pans?|dinnerware|cutlery|bakeware)\b/i],
 ["home","Bedding & textiles",/\b(?:duvets?|pillowcases?|bed sheets?|bed linen|curtains?|cushion covers?)\b/i],
 ["home","Storage & organisation",/\b(?:storage baskets?|shoe racks?|storage boxes?|clothes rails?)\b/i],
 ["home","Furniture",/\b(?:sofas?|armchairs?|wardrobes?|bookcases?|sideboards?|dining tables?|chests of drawers|bed frames?|mattresses)\b/i],
 ["home","Domestic appliances",/\b(?:washing machines?|dishwashers?|tumble dryers?|fridge freezers?|microwaves?|air fryers?|kettles?|toasters?)\b/i],
 ["tech","Photography & video",/\b(?:digital cameras?|camera lenses|tripods?|camcorders?|action cameras?)\b/i],
 ["tech","Audio & Hi-Fi",/\b(?:soundbars?|bluetooth speakers?|amplifiers?|turntables?|hi.fi)\b/i],
 ["crafts","Craft supplies & materials",/\b(?:crochet hooks?|knitting needles?|embroidery hoops?|watercolour paints?|polymer clay|resin moulds?)\b/i],
 ["pets","Pet accessories",/\b(?:aquarium filters?|cat trees?|scratching posts?|dog leads?|dog harnesses?|pet carriers?)\b/i],
 ["sports-fitness","Sports equipment",/\b(?:tennis rackets?|cricket bats?|golf clubs?|exercise bikes?|treadmills?|kettlebells?)\b/i],
 ["office-stationery","Office supplies",/\b(?:desk organisers?|document folders?|label makers?|laminators?|printer paper)\b/i],
 ["fashion","Bags & accessories",/\b(?:handbags?|rucksacks?|wallets?|purses?|sunglasses)\b/i],
 ["beauty","Haircare & styling",/\b(?:hair dryers?|hair straighteners?|curling irons?|shampoo|conditioner)\b/i],
 ["baby-nursery","Baby essentials",/\b(?:pushchairs?|prams?|baby monitors?|changing mats?|nappy bags?)\b/i],
 ["health-wellbeing","Personal care equipment",/\b(?:electric toothbrushes?|blood pressure monitors?|contact lens cases?)\b/i],
 ["pets","Pet feeding & care",/\b(?:pet|cat|dog|kitten|puppy)\s*(?:care|food|feeder|fountain|litter|collar|bed|filter|feeding|hydration)\b|\bpet supplies\b/i],
 ["crafts","Craft supplies & kits",/\b(?:diamond painting|crystal art|papercraft|craft kits?|craft supplies|scrapbooking|embroidery|cross stitch|sewing kits?)\b/i],
 ["toys-games","Toys & games",/\b(?:toys?|board games?|jigsaw puzzles?|playsets?|play sets?|building blocks|action figures|construction toys)\b/i],
 ["gifts","Chocolate & gifts",/\b(?:chocolate|confectionery|gift hampers?|gift boxes?)\b/i],
 ["tech","Phones & wearables",/\b(?:smartphones?|mobile phones?|sim.free phones?|iphone|smartwatch|handsets?)\b/i],
 ["tech","Computers & accessories",/\b(?:laptops?|tablets?|keyboards?|monitors?|computers?|headphones?|earbuds?)\b/i],
 ["garden-outdoors","Garden equipment",/\b(?:garden|lawn|mowers?|hedge trimmers?|watering|outdoor furniture)\b/i],
 ["motoring","Vehicle accessories",/\b(?:automotive|motoring|car accessories|car care|vehicle parts|garage equipment)\b/i],
 ["fashion","Clothing & footwear",/\b(?:clothing|footwear|workwear|jackets?|trousers?|boots?|shoes?|apparel|jeans|skirts?|t[ -]shirts?|hoodies?|sweatshirts?|cardigans?|blouses?|dresses|evening dress|summer dress|maxi dress|midi dress)\b/i],
 ["diy-building","Protective equipment",/\b(?:ppe|personal protective equipment|safety (?:footwear|trainers?|boots?|shoes?|gloves?|helmets?|goggles?|jackets?|clothing)|(?:industrial|protective|cut[ -]resistant|cut[ -]level[ -]?\d+|fully dipped) gloves?|cut[ -]level[ -]?\d+\b.{0,35}\bgloves?|hi[ -]?vis(?:ibility)?|high[ -]visibility)\b/i],
 ["diy-building","Tools & equipment",/\b(?:power tools?|hand tools?|drills?|saws?|hardware|fixings|workshop|diy|welding)\b/i],
 ["home","Home & living",/\b(?:furniture|kitchen|bedding|home decor|lighting|vacuum|laundry|household)\b/i],
 ["office-stationery","Stationery",/\b(?:stationery|notebooks?|envelopes|filing supplies|highlighters)\b/i],
 ["beauty","Beauty & grooming",/\b(?:skincare|makeup|cosmetics|perfume|haircare)\b/i],
 ["sports-fitness","Sports equipment",/\b(?:sports equipment|fitness equipment|dumbbells|badminton|cycling equipment)\b/i],
 ["baby-nursery","Baby essentials",/\b(?:baby bottles|baby feeding|baby carriers|baby cots|nursery)\b/i],
 ["books-media","Books & media",/\b(?:audiobooks?|children.s books|books and media|blu.ray)\b/i],
 ["musical-instruments","Musical instruments",/\b(?:guitars?|digital pianos?|musical instruments|drum kits)\b/i]
];
export function classifyRetailProduct(input:{category?:string|null;path?:string|null;title?:string|null}){
 for(const [basis,value] of [["source_category",[input.category,input.path].filter(Boolean).join(" ")],["title",input.title??""]] as const){
  const matches=RULES.filter(([, , pattern])=>pattern.test(value));
  if(isIndustrialPpe(value)&&matches.every(([d])=>d==="fashion"||d==="diy-building"))return {department:"diy-building",subcategory:"Protective equipment",basis,status:"classified"} as const;
  const departments=[...new Set(matches.map(([department])=>department))];
  if(departments.length>1)return {department:null,subcategory:null,basis:"ambiguous",status:"needs_review"} as const;
  if(departments.length===1)return {department:departments[0],subcategory:matches[0][1],basis,status:"classified"} as const;
 }
 return {department:null,subcategory:null,basis:"unknown",status:"needs_review"} as const;
}

/** Only known department/subcategory pairs are exposed as navigation labels. */
export function knownRetailSubcategory(department:string,label:unknown):string{
 return typeof label==="string"&&RULES.some(([d,s])=>d===department&&s===label)?label:"";
}

/** Stable product-type options from the classification vocabulary, not stock counts. */
export function retailSubcategories(department:string):string[]{
 return [...new Set(RULES.filter(([d])=>d===department).map(([,s])=>s))].sort((a,b)=>a.localeCompare(b));
}
