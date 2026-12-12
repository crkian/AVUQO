-- Run with search_path=pg_catalog in a read-only transaction; role names, not local OIDs.
-- Scoped production compatibility fingerprint. Catalog definitions only; no application rows.
with target as (
 select c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname in (
 'sources','offers','source_ingestion_items','product_matches','price_history',
 'ebay_deletion_receipts','ebay_account_item_links','ebay_partial_erasure_audit',
 'analytics_events','attribution_events','user_feedback','watch_events','availability',
 'awin_offer_release_reviews','awin_release_audit','click_events','deal_scores',
 'promotion_candidates','published_deals','awin_shopping_release_reviews')
), definitions as (
 select t.relname,'column' kind,a.attname name,
 concat_ws('|',a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,coalesce(pg_get_expr(d.adbin,d.adrelid),'')) definition
 from target t join pg_attribute a on a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
 left join pg_attrdef d on d.adrelid=t.oid and d.adnum=a.attnum
 union all select t.relname,'constraint',c.conname,concat_ws('|',pg_get_constraintdef(c.oid),c.convalidated,c.condeferrable,c.condeferred)
 from target t join pg_constraint c on c.conrelid=t.oid
 union all select t.relname,'index',c.relname,concat_ws('|',pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready)
 from target t join pg_index i on i.indrelid=t.oid join pg_class c on c.oid=i.indexrelid
 union all select t.relname,'trigger',g.tgname,concat_ws('|',pg_get_triggerdef(g.oid),g.tgenabled)
 from target t join pg_trigger g on g.tgrelid=t.oid and not g.tgisinternal
 union all select t.relname,'policy',p.polname,concat_ws('|',p.polcmd,p.polpermissive,(select string_agg(case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end,',' order by case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end) from unnest(p.polroles) as roles(role_oid)),pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
 from target t join pg_policy p on p.polrelid=t.oid
 union all select t.relname,'rls','state',concat_ws('|',t.relrowsecurity,t.relforcerowsecurity) from target t
)
select relname,count(*) as objects,md5(jsonb_agg(jsonb_build_array(kind,name,definition) order by kind,name,definition)::text) as definition_hash
from definitions group by relname order by relname;
