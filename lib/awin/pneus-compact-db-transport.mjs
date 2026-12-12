/** Server-only adapter. The caller provides the existing service-role client.
 * No direct table reads, generic SQL, public access or retention operations.
 */
export function createPneusCompactDbTransport(db){
 if(!db||typeof db.rpc!=="function")throw Error("invalid_compact_db_client");
 async function call(operation,m,extra={}){
  const {data,error}=await db.rpc("pneus_compact_private_write",{
   p_operation:operation,p_digest:m.digest,p_version:m.version,...extra
  });
  if(error)throw Error("compact_db_"+operation+"_failed");
  return data;
 }
 return {
  async begin(m){
   const result=await call("begin",m,{p_expected_rows:m.expected_rows,p_expected_excluded:m.expected_excluded,p_observed:m.observed_at});
   if(typeof result!=="boolean")throw Error("invalid_compact_db_begin");
   return result;
  },
  checkpoint:m=>call("checkpoint",m),
  append:(m,sequence,rows)=>call("append",m,{p_sequence:sequence,p_rows:rows}),
  seal:m=>call("seal",m)
 };
}
