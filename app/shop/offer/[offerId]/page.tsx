import {connection} from "next/server";
import {notFound} from "next/navigation";
import Header from "../../../../components/layout/Header";
import Footer from "../../../../components/layout/Footer";
import OrdinaryProductDetails from "../../../../components/products/OrdinaryProductDetails";
import {publicPageMetadata} from "../../../../lib/site/seo";
import {readShoppingReleases} from "../../../../lib/products/shopping-release-reader";
// Keep exact offer URLs and decide eligibility before rendering.
export const instant = false;
export async function generateMetadata({params}:{params:Promise<{offerId:string}>}){
 await connection();
 const {offerId}=await params;
 const [offer]=await readShoppingReleases([offerId]);
 if(!offer)return {title:"Product unavailable",robots:{index:false,follow:false}};
 return publicPageMetadata({title:offer.title.slice(0,120),description:("Current "+offer.merchantName+" listing for "+offer.title+". Check availability and retailer terms.").slice(0,165),path:"/products/"+offer.slug,index:false});
}
export default async function OfferDetail({params}:{params:Promise<{offerId:string}>}){
 await connection();
 const {offerId}=await params;
 const [offer]=await readShoppingReleases([offerId]);
 if(!offer)notFound();
 return <main><Header/><OrdinaryProductDetails item={offer}/><Footer/></main>;
}
