/** Deterministic retail taxonomy for Tooled Up's physical-goods master feed.
 * Unknown/ambiguous categories remain in tools; no specialist services or
 * fitted quotes are inferred by name. Original merchant category stays in raw
 * provenance and can support later subcategory drill-down.
 */
export function isIndustrialPpe(input){
 return /\b(?:ppe|personal protective equipment|safety (?:footwear|trainers?|boots?|shoes?|gloves?|helmets?|goggles?|jackets?|clothing)|(?:industrial|protective|cut[ -]resistant|cut[ -]level[ -]?\d+|fully dipped) gloves?|cut[ -]level[ -]?\d+\b.{0,35}\bgloves?|hi[ -]?vis(?:ibility)?|high[ -]visibility)\b/i.test(String(input??''));
}
export function classifyTooledUpCategory(input){
 const v=String(input??'').trim().toLowerCase();
 if(isIndustrialPpe(v))return 'tools';
 if(/footwear|shoe|boot|clothing|trouser|tops|outerwear|hi.vis|high.visibility|workwear|glove|sock|apparel|jacket|men.s|women.s/.test(v))return 'fashion';
 if(/garden|lawn|mower|hedge|plant|watering|outdoor|pressure washer/.test(v))return 'garden';
 if(/vehicle|motor|auto care|car care|garage|automotive|servicing|battery charger/.test(v))return 'motoring';
 if(/household|home security|vacuum|lighting|kitchen|heating|cleaning|bathroom|electrical fittings/.test(v))return 'home';
 if(/paint|decorat|woodwork|hardware|diy|hand tool|power tool|tool|workshop|weld|drill|saw|blade|cutting/.test(v))return 'tools';
 return 'tools';
}
