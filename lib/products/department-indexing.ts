export type DepartmentShelf={enabled:boolean;offers:readonly {department:string;productId:string}[]};
export function departmentIndexable(department:string,shelf:DepartmentShelf|null|undefined):boolean{
 return Boolean(department&&shelf?.enabled&&shelf.offers.some(o=>o.department===department&&o.productId.trim()));
}
export async function eligibleDepartmentPaths(departments:readonly string[],read:(department:string)=>Promise<DepartmentShelf>):Promise<string[]>{
 const paths:string[]=[];
 for(let i=0;i<departments.length;i+=3){
  const batch=await Promise.allSettled(departments.slice(i,i+3).map(async department=>({department,shelf:await read(department)})));
  for(const result of batch)if(result.status==="fulfilled"&&departmentIndexable(result.value.department,result.value.shelf))paths.push("/categories/"+result.value.department+"/products");
 }
 return [...new Set(paths)];
}
