/**
 * Only known, categorical server responses are persisted. Never persist
 * arbitrary provider error text, URLs, signed object keys, rows or credentials.
 */
const SUCCESS_CODES=new Set([
 "private_review","already_staged","disabled",
 "private_snapshot_stored_verified","snapshot_already_present_verified",
 "private_validation_recorded","already_validated","no_recent_private_snapshot",
 "tooled_up_exact_cohort_checked","no_exact_current_matches",
 "no_stocked_candidates_in_cohort","fresh_authenticated_feed_observation_required",
 "full_stream_validation_failed","snapshot_read_unavailable",
 "snapshot_stream_or_schema_unavailable","private_batch_recheck_failed",
 "tyre_live_source_cohort_checked",
 "snapshot_ready","existing_snapshot","already_claimed_or_not_ready",
 "retail_capacity_preflight_passed","private_rotation_checked","private_rotation_resumable","private_import_resumable","no_current_supported_retail_feeds",
 "already_running","pneus_new_capture_paused","pneus_compact_resumable","pneus_compact_sealed","pneus_compact_paused"
]);
const PORTFOLIO_ERRORS=new Set([
 "private_batch_rejected","feed_preflight_failed","feed_format_unsupported",
 "awin_product_download_failed","feed_inventory_binding_missing",
 "exact_live_recheck_failed","awin_feed_credentials_unavailable",
 "accepted_membership_missing","compressed_feed_invalid_or_oversized","import_validation_or_provider_failure"
]);
const FAILURES:Record<string,string>={
 "Awin feed credentials not configured":"credentials",
 "Awin credentials unavailable":"credentials",
 "Feed inventory fetch failed":"inventory_fetch",
 "Selected active feed missing or ambiguous":"feed_selection",
 "Feed format not supported by pilot":"feed_format",
 "Awin product download failed":"product_download",
 "Feed preflight failed; nothing imported":"feed_validation",
 "Unsupported or oversized compressed feed":"compressed_size",
 "Joined advertiser verification failed":"membership",
 "All Awin private imports require the publication source to remain paused":"source_gate",
 "Private import stopped by global ingestion controls":"stop_gate",
 "Private import stopped before database writes":"stop_gate",
 "Private import paused by global controls":"stop_gate",
 "Private import stopped before completion":"stop_gate",
 "Unique owner attribution unavailable":"owner_attribution",
 "Private batch rejected":"batch_rejected",
 "Private import finish failed":"finish_failed",
 "Bounded Awin snapshot download failed; no upload attempted":"snapshot_download",
 "Joined advertiser must remain paused":"source_gate",
 "Awin source controls changed; upload refused":"stop_gate",
 "Private upload/read-back not verified; no import or validation started":"snapshot_verify",
 "Private snapshot controls prohibit validation":"stop_gate",
 "Private snapshot inventory unavailable":"snapshot_list",
 "Private validation blocked by source/stop controls":"stop_gate",
 "Private validation register unavailable":"validation_register",
 "Snapshot failed private integrity/format validation; nothing recorded":"validation_failed"
};
/** All recorded details must come from a literal allowlist, never upstream text.
 * The 80-character DB constraint permits these stable, namespaced codes. */
const SAFE_COHORT_FAILURES=new Set([
 "validation_not_available","full_stream_validation_failed",
 "fresh_authenticated_feed_observation_required",
 "snapshot_read_unavailable","storage_origin_invalid",
 "snapshot_stream_or_schema_unavailable","private_batch_recheck_failed",
 "existing_import_unavailable","cohort_recheck_write_failed",
 "tooled_up_source_or_control_blocked","no_exact_current_matches",
 "accepted_tyre_feed_not_found","authenticated_feed_unavailable","feed_too_large",
 "empty_feed","invalid_feed_schema","invalid_feed_row","bad_feed_row_count",
 "private_batch_unavailable","source_control_blocked","credentials_unavailable",
 "tyre_feed_recheck_failed","tyre_live_source_cohort_incomplete",
 "tyre_source_controls_failed","tyre_inventory_failed","tyre_download_failed",
 "tyre_decode_failed","tyre_parse_failed","tyre_receipt_failed",
 "tyre_batch_failed","tyre_unexpected_failed",
 "tyre_csv_field_limit","tyre_csv_column_limit",
 "tyre_csv_unterminated_quote","tyre_csv_quoted_field_format"
]);
const PNEUS_DIAGNOSTIC_STAGES=new Set(["source_gate","job_lookup","resume_snapshot","credentials","capture_snapshot","compact_replay","compact_capture_recovery","compact_capture_registration"]);
const PNEUS_REASONS=new Set([
 "active_feed_not_verified","format_not_supported","feed_row_limit","no_eligible_private_rows",
 "snapshot_unavailable","snapshot_digest_mismatch","append_private_batch_failed",
 "snapshot_format_changed","permission_not_ready","permission_revoked",
 "permission_changed_before_import","private_bulk_job_creation_failed",
 "private_snapshot_store_failed","upstream_http","upstream_empty","upstream_too_large",
 "feed_size_limit","feed_expanded_limit","invalid_inventory_header",
 "missing_or_ambiguous_active_feed","unsupported_feed_format","invalid_product_columns",
 "cross_advertiser_product","invalid_or_duplicate_product_id","source_registry_error",
 "pneus_invalid_column_layout","pneus_required_fields_missing",
 "pneus_unsupported_format","pneus_stock_evidence_missing",
 "pneus_currency_quarantine_failed","pneus_normalization_binding_invalid","pneus_bad_row_shape","private_bulk_claim_rejected","snapshot_checkpoint_not_complete","private_import_finish_rejected","checkpoint_reconcile_failed","job_lookup_failed","private_snapshot_collision_unavailable","private_snapshot_collision_mismatch","owner_attribution_unavailable","snapshot_size_limit","snapshot_invalid_columns","compact_replay_binding_invalid","compact_replay_requires_capture_pause","compact_db_begin_failed","compact_db_checkpoint_failed","compact_db_append_failed","compact_db_seal_failed","compact_replay_budget_exhausted","compact_replay_count_mismatch","compact_replay_count_read_failed","compact_replay_page_read_failed","compact_replay_page_count_mismatch","compact_capture_registration_failed","compact_capture_discovery_failed","compact_capture_recovery_configuration_invalid",
  "snapshot_bucket_not_private","compact_replay_identity_mismatch","invalid_shadow_input","invalid_shadow_normalization_version","shadow_digest_mismatch","shadow_duplicate_normalized_sku","shadow_count_mismatch","shadow_private_gate_failed","unsupported_shadow_value","shadow_hash_collision","invalid_shadow_manifest","shadow_sku_missing","shadow_payload_mismatch","shadow_exclusion_count_mismatch","shadow_compact_manifest_mismatch","compact_replay_archive_read_failed","compact_replay_reconstruct_failed","compact_replay_metrics_failed"
 ]);
const FEED_REASONS=new Set([
 "unsupported_columns","unterminated_csv_quote","invalid_csv_quote",
 "csv_column_limit","csv_field_or_column_limit","csv_field_size_limit",
 "empty_feed","inconsistent_row_columns","row_limit","validation_failed",
 "cadbury_uk_schema_mismatch","cadbury_uk_feed_identity_mismatch",
 "petlibro_feed_identity_mismatch","duplicate_identity_across_batches",
 "google_retail_feed_identity_mismatch","google_retail_advertiser_mismatch",
 "invalid_google_retail_required_columns","invalid_google_retail_columns"
]);
const DOWNLOAD_REASONS=new Set([
 "feed_binding_mismatch","unsafe_feed_url","invalid_feed_binding",
 "source_size_limit","fetch_or_validation"
]);
function diagnostic(base:string,data:Record<string,unknown>|null):string{
 if(base==="feed_validation"){
  const reason=data?.reason;
  return typeof reason==="string"&&FEED_REASONS.has(reason)
   ?base+"_"+reason:base;
 }
 if(base==="product_download"){
  const kind=data?.failure_kind;
  if(typeof kind==="string"&&DOWNLOAD_REASONS.has(kind))
   return base+"_"+kind;
  // Provider HTTP status is categorised as upstream failure, not logged text.
  if(typeof kind==="string"&&/^upstream_http_(?:4\d\d|5\d\d)$/.test(kind))
   return base+"_upstream_http";
 }
 return base;
}
function record(value:unknown):Record<string,unknown>|null{
 return value!==null&&typeof value==="object"&&!Array.isArray(value)
  ?value as Record<string,unknown>:null;
}
export function safePrivateCronOutcome(httpStatus:number,responseBody:unknown):{
 state:"completed"|"disabled"|"rejected";
 code:string;
}{
 const data=record(responseBody);
 // Measurement outcomes are evidence, not merely a successful HTTP request.
 if(data?.status==="pneus_compact_measurement_mismatch")return {state:"rejected",code:"pneus_compact_measurement_mismatch"};
 if(data?.status==="pneus_compact_measurement_passed")return httpStatus===200&&data.exactParity===true&&data.no_product_row_writes===true&&data.no_product_downloads===true&&data.physical_storage_verified===false?{state:"completed",code:"pneus_compact_measurement_passed"}:{state:"rejected",code:"pneus_compact_measurement_unverified"};
 if(httpStatus<200||httpStatus>=400){
  const reported=typeof data?.status==="string"?data.status:"";
  if(reported==="retail_capacity_preflight_failed"){
   const kind=typeof data?.failure_kind==="string"?data.failure_kind:"";
   return {state:"rejected",code:["expanded_size_limit","invalid_compression","invalid_utf8"].includes(kind)?"retail_capacity_preflight_"+kind:"retail_capacity_preflight_failed"};
  }
  if(reported==="private_rotation_failed"){
   const code=typeof data?.importer_error==="string"?data.importer_error:"";
   const kind=typeof data?.failure_kind==="string"?data.failure_kind:"";
   if(code==="compressed_feed_invalid_or_oversized"&&["expanded_size_limit","invalid_compression","invalid_utf8"].includes(kind))
    return {state:"rejected",code:"portfolio_compressed_feed_"+kind};
   if(code==="awin_product_download_failed"&&/^upstream_http_[45][0-9]{2}$/.test(kind))
    return {state:"rejected",code:"portfolio_"+kind};
   const reason=typeof data?.reason==="string"?data.reason:"";
   if(code==="feed_preflight_failed"&&FEED_REASONS.has(reason))
    return {state:"rejected",code:"portfolio_feed_preflight_"+reason};
   return {state:"rejected",code:PORTFOLIO_ERRORS.has(code)?"portfolio_"+code:"portfolio_import_failed"};
  }
  if(SAFE_COHORT_FAILURES.has(reported))
   return {state:"rejected",code:reported};
  const error=typeof data?.error==="string"?data.error:"";
  if(error==="private_pneus_import_unavailable"){
   const reason=typeof data?.reason==="string"?data.reason:"";
   if(PNEUS_REASONS.has(reason))return {state:"rejected",code:"pneus_"+reason};
   const stage=typeof data?.diagnostic_stage==="string"?data.diagnostic_stage:"";
   return {state:"rejected",code:"pneus_"+(PNEUS_DIAGNOSTIC_STAGES.has(stage)?stage:"unavailable")+"_failed"};
  }
  const base=FAILURES[error]??"http_"+String(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599?httpStatus:500);
  return {state:"rejected",code:diagnostic(base,data)};
 }
 const status=typeof data?.status==="string"?data.status:"";
 if(status==="private_rotation_checked"&&data?.live_verified_rows===0)
  return {state:"completed",code:"portfolio_no_live_verified_rows"};
 if(status==="blocked")return {state:"rejected",code:"source_gate_blocked"};
 if(status==="pneus_new_capture_paused")return {state:"disabled",code:status};
 if(status==="pneus_measurement_window_closed")return {state:"disabled",code:status};
 if(status==="disabled")return {state:"disabled",code:"disabled"};
 return {state:"completed",code:SUCCESS_CODES.has(status)?status:"ok"};
}

/** Persist only bounded counts from the fixed authenticated tyre job. */
export function safeTyreCronMetrics(job:string,httpStatus:number,body:unknown):{live_verified_rows:number|null}{
 const data=record(body);
 const validOutcome=(httpStatus===200&&data?.status==="tyre_live_source_cohort_checked")||
  (httpStatus===503&&data?.status==="tyre_live_source_cohort_incomplete");
 const verified=data?.live_verified,submitted=data?.submitted;
 if(job!=="tyres_uk_recheck"||!validOutcome||typeof verified!=="number"||typeof submitted!=="number"||
  !Number.isInteger(verified)||!Number.isInteger(submitted)||verified<0||submitted<verified||submitted>4800)
  return {live_verified_rows:null};
 return {live_verified_rows:verified};
}
