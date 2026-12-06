import test from "node:test";
import assert from "node:assert/strict";
import {createCompactPayloadPool} from "../lib/feed-imports/compact-payload.mjs";
import {splitGeneralAwin,restoreGeneralAwin,splitSourceIngestion,restoreSourceIngestion} from "../lib/feed-imports/compact-adapters.mjs";

const awin={merchant_id:"496",merchant_product_id:"sku-1",title:"Synthetic drill",price:"25.00",currency:"GBP",status:"review",reasons:[],metadata:{feed_id:"123",permission_status:"unverified",source_description_rights_confirmed:false,source_image_rights_confirmed:false,source_description:"Synthetic product description",source_catalogue_fields:{colour:"blue",delivery_cost:"5.00",sale_price:"25.00"},availability:"in_stock",availability_source:"feed",source_updated_at:"2026-12-01",unknown:{retained:true}}};
test("Awin adapter separates volatile nested fields and restores exact private records",()=>{
 const a=splitGeneralAwin(awin,"496","123");
 const changed=structuredClone(awin);
 changed.price="24.00";changed.metadata.source_updated_at="2026-12-02";changed.metadata.source_catalogue_fields.sale_price="24.00";
 const b=splitGeneralAwin(changed,"496","123");
 assert.deepEqual(a.content,b.content);
 assert.notDeepEqual(a.observation,b.observation);
 assert.notDeepEqual(a.receipt,b.receipt);
 assert.deepEqual(restoreGeneralAwin(a),awin);
 assert.deepEqual(restoreGeneralAwin(b),changed);
 assert.throws(()=>splitGeneralAwin(awin,"497","123"),/compact_awin_scope/);
 assert.throws(()=>splitGeneralAwin(awin,"496","124"),/compact_awin_scope/);
 assert.throws(()=>splitGeneralAwin({...awin,status:"published"},"496","123"),/compact_awin_private_gate/);
});
const contract={raw:{observationFields:["price","stock"],receiptFields:["updated"]},normalized:{observationFields:["price_pence","availability"],receiptFields:["observed_at"]}};
const ingestion={id:"row-1",source_id:"source-a",source_record_id:"sku-1",run_id:"run-1",status:"processed",received_at:"2026-12-01",raw_data:{title:"Drill",price:"25.00",stock:1,updated:"2026-12-01",unknown:{value:1}},normalized_data:{title:"Drill",price_pence:2500,availability:"in_stock",observed_at:"2026-12-01"}};
test("general ingestion keeps original IDs, raw and normalized evidence and distinct price observations",()=>{
 const pool=createCompactPayloadPool("source-a","v1");
 const changed=structuredClone(ingestion);
 changed.id="row-2";changed.run_id="run-2";changed.raw_data.price="24.00";changed.normalized_data.price_pence=2400;
 const a=splitSourceIngestion(ingestion,"source-a",contract),b=splitSourceIngestion(changed,"source-a",contract);
 assert.equal(pool.put("content",a.content),pool.put("content",b.content));
 assert.notEqual(pool.put("observation",a.observation),pool.put("observation",b.observation));
 assert.deepEqual(restoreSourceIngestion(a),ingestion);
 assert.deepEqual(restoreSourceIngestion(b),changed);
 assert.throws(()=>splitSourceIngestion(ingestion,"source-b",contract),/compact_ingestion_scope/);
 assert.throws(()=>splitSourceIngestion(ingestion,"source-a",{...contract,raw:{observationFields:["price"],receiptFields:["price"]}}),/compact_ingestion_contract/);
});
