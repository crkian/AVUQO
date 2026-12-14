/** Stable bounded groups of three; each XML request performs at most three shelf reads. */
export function departmentSitemapShards(departments:readonly string[]){
 const sorted=[...new Set(departments)].sort();
 return Array.from({length:Math.ceil(sorted.length/3)},(_,i)=>({id:String(i+1),departments:sorted.slice(i*3,i*3+3)}));
}
