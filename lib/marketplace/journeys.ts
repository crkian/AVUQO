import {type BrowseDepartment,BROWSE_DEPARTMENTS,departmentHref} from "../categories/browse-tree.ts";
import {PARTNERS} from "../partners/advertiser-directory.ts";
export type SiteDestination={label:string;href:string;kind:"Page"|"Department"|"Retailer";keywords:string};
const page=(label:string,href:string,keywords=""):SiteDestination=>({label,href,kind:"Page",keywords});
const aliases:Record<string,string>={home:"washing machine washer dryer fridge freezer dishwasher cooker oven furniture sofa kitchen appliances",tech:"phones mobile smartphone laptop computer tv television headphones camera electronics",motoring:"car tyres tires wheels vehicle","garden-outdoors":"garden gardening lawn mower patio outdoor furniture","diy-building":"DIY tools drill hardware power tools building","grocery-food":"food supermarket groceries weekly shop","sports-fitness":"golf fitness exercise sports","baby-nursery":"baby pram pushchair cot",gifts:"chocolate presents gifts hampers",pets:"dog cat pet feeder fountain"};
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const includesWords=(hay:string,q:string)=>normalize(q).split(" ").every(w=>normalize(hay).includes(w));
export function filterDepartments(query:string){return BROWSE_DEPARTMENTS.filter(d=>includesWords([d.name,d.slug,d.intro,...d.topics,aliases[d.slug]??""].join(" "),query));}
export const DEPARTMENT_SHOP_LINKS:SiteDestination[]=BROWSE_DEPARTMENTS.map(d=>({label:d.name,href:`/categories/${d.slug}/products`,kind:"Department",keywords:[d.slug,d.name,...d.topics,aliases[d.slug]??""].join(" ")}));
const pages:SiteDestination[]=[
 page("Shop all products","/shop","shopping products prices offers"),page("Everyday retail offers","/shop/retail","current item prices browse shop"),page("All categories","/categories","departments directory browse"),page("Retailers and services","/partners","retail park shops brands stores merchants"),page("Full catalogue","/catalogue"),page("Product guides","/products","research reviews product comparison"),page("Marketplace","/marketplace"),page("Compare products","/marketplace/compare","compare prices"),page("Who's Who","/whos-who","makers brands"),page("Discover","/discover"),page("Shopping ideas","/shopping"),page("Search","/search"),page("Website directory","/explore-avuqo","site map sitemap help find navigation"),
 page("Deals & Sales","/sales","deals discounts bargains"),page("Live offers","/live"),page("Black Friday","/black-friday"),page("Christmas","/christmas"),page("Easter","/easter"),page("Valentine's","/valentines"),page("Groceries","/groceries","supermarkets food basket"),page("Tools & DIY","/tools","drill hardware"),page("Shop tyres","/tyres/shop","tyres tires wheels"),page("Tyres overview","/tyres","tyres tires motoring"),page("Find tyre variants","/tyres/find","tyre technical finder"),page("Tyre comparison","/tyres/compare"),page("Tyre sizes","/tyres/sizes"),page("Tyre manufacturers","/tyres/brands"),
 page("Mobile & phones","/mobile","mobile phones smartphone sim"),page("Broadband","/broadband","internet fibre wifi"),page("Contract comparison","/compare"),page("Insurance","/insurance"),page("Services","/services"),page("Home & Living","/home"),page("Technology","/tech","electronics"),page("Fashion","/fashion"),page("Beauty","/beauty"),page("Gifts","/gifts"),page("Toys","/toys"),page("Pets","/pets"),page("Crafts & Hobbies","/crafts"),page("Chocolate & Gifts","/chocolate-gifts"),page("Mechanical keyboards","/keyboards"),page("Motoring","/motoring"),page("Travel","/travel"),page("Experiences","/experiences"),
 page("My account","/account"),page("Wishlist","/wishlist","favourites favorites"),page("Saved items","/saved"),page("Watches","/watches","watchlist price alerts"),page("Comparison basket","/basket"),page("Shared lists","/lists","shopping lists"),page("Sign in","/login","login register"),page("About AVUQO","/about"),page("Contact","/contact","help support"),page("Trust & independence","/trust"),page("AVUQO Score","/score"),page("Reality Check","/reality-check"),page("Editorial policy","/editorial-policy"),page("Affiliate disclosure","/affiliate-disclosure"),page("Accessibility","/accessibility"),page("Privacy centre","/privacy-centre"),page("Privacy notice","/privacy"),page("Terms of use","/terms"),page("Cookies","/cookies"),page("Cookie preferences","/cookie-preferences"),page("Advertise & partner","/advertise")
];
export const SITE_DESTINATIONS:SiteDestination[]=[...pages,...DEPARTMENT_SHOP_LINKS,...BROWSE_DEPARTMENTS.filter(d=>!d.landing).map(d=>page(d.name+" guide",departmentHref(d),d.topics.join(" "))),...PARTNERS.map(p=>({label:p.name,href:"/partners/"+p.slug,kind:"Retailer" as const,keywords:[p.name,p.categoryLabel,...p.topics].join(" ")})),{label:"eBay UK",href:"/partners/ebay-uk",kind:"Retailer",keywords:"ebay marketplace second hand"}];
export function findDestinations(query:string):SiteDestination[]{
 const size=query.trim().match(/^(\d{3})\s*\/\s*(\d{2})\s*[rR]?\s*(\d{2})$/);
 if(size){const [,w,p,r]=size;if(+w>=125&&+w<=385&&+p>=20&&+p<=95&&+r>=10&&+r<=26)return [page(`Shop tyres ${w}/${p} R${r}`,`/tyres/shop?width=${w}&profile=${p}&rim=${r}`)];}
 const q=normalize(query);if(!q)return [];
 return SITE_DESTINATIONS.map(item=>({item,score:normalize(item.label)===q?100:normalize(item.label).includes(q)?60:includesWords(item.label+" "+item.keywords,q)?20:0})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,12).map(x=>x.item);
}
export function locationTrail(path:string):{label:string;href:string}[]{
 if(path==="/"||/^\/(control-centre|preview)(?:\/|$)/.test(path)||/^\/(catalogue|partners(?:\/[^/]+)?|categories\/[^/]+(?:\/products)?|shop(?:\/retail)?|tools(?:\/[^/]+)?|tyres\/(?:shop(?:\/[^/]+)?|sizes|brands(?:\/[^/]+)?|categories\/[^/]+|products\/[^/]+))$/.test(path))return [];
 const exact=SITE_DESTINATIONS.find(d=>d.href===path);
 const parent=path.startsWith("/tyres/")?"/tyres":path.startsWith("/marketplace/")?"/marketplace":/^\/products\/[^/]+$/.test(path)?"/products":/^\/shop\/offer\/[^/]+$/.test(path)?"/shop":/^\/(live|deal)\/[^/]+$/.test(path)?"/live":/^\/lists\/[^/]+$/.test(path)?"/lists":undefined;
 if(!exact&&!parent)return [];
 const trail=[{label:"Home",href:"/"}];const p=SITE_DESTINATIONS.find(d=>d.href===parent);if(p)trail.push({label:p.label,href:p.href});
 trail.push({label:exact?.label??(parent==="/products"||parent==="/shop"?"Product details":parent==="/lists"?"Shopping list":"Offer details"),href:path});return trail;
}

export type MarketplaceJourney="explore"|"shop"|"compare"|"whos-who";
export const MARKETPLACE_JOURNEYS=[
 {id:"explore",name:"Explore",href:"/marketplace",description:"Twenty-five departments and hundreds of curated topics. Find your way without needing a deal."},
 {id:"shop",name:"Shop",href:"/shop",description:"Browse products only when their retailer offers are authorised and current."},
 {id:"compare",name:"Compare",href:"/marketplace/compare",description:"See what is genuinely comparable, including delivery, fitting, contract terms and missing costs."},
 {id:"whos-who",name:"Who's Who",href:"/whos-who",description:"Explore the brands, retailers and specialists behind the categories, with commercial relationships clearly distinguished."}
] as const;

export function marketplaceDepartmentBySlug(slug:string):BrowseDepartment|undefined {
 return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)?BROWSE_DEPARTMENTS.find(d=>d.slug===slug):undefined;
}
export function departmentJourneys(department:BrowseDepartment){
 const is=(...names:string[])=>names.includes(department.slug);
 const compare=is("grocery-food")?"/groceries":
  is("motoring")?"/tyres":
  is("connectivity-utilities")?"/compare":
  is("insurance-finance")?"/insurance":
  is("travel","experiences")?"/travel":"/products";
 return {
  explore:departmentHref(department),
  shop:is("diy-building","garden-outdoors")?"/tools":
   is("motoring")?"/tyres/shop":"/categories/"+department.slug+"/products",
  compare,
  whosWho:"/whos-who"
 };
}
export function summarizeMarketCategories(){
 return {departments:BROWSE_DEPARTMENTS.length,topics:BROWSE_DEPARTMENTS.reduce((n,d)=>n+d.topics.length,0)};
}
