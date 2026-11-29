-- Execute actual versioned migration, not a reimplementation.
begin;
insert into public.awin_tyre_live_observations(advertiser_id,feed_id,snapshot_sha256,row_count,observed_at)
values ('12715','93988',repeat('a',64),1000,now()-interval '2 minutes');
insert into public.feed_import_records(merchant_id,merchant_product_id,title,price,currency,status,metadata)
select '12715',sku,'Synthetic tyre '||sku,100,currency,'review','{"feed_id":"93988","tracking_link_verified":true}'::jsonb
from (values ('increase','GBP'),('decrease','GBP'),('same','GBP'),('wrong-title','GBP'),('currency','EUR'),('ambiguous','GBP'),('ambiguous','GBP'),('stock','GBP'),('precision','GBP')) v(sku,currency);
create function pg_temp.payload(s text,p numeric,t text default null,stock text default 'in_stock') returns jsonb language sql as $$
 select jsonb_build_object('sku',s,'title',coalesce(t,'Synthetic tyre '||s),'price',p,'link','https://www.awin1.com/pclick.php?m=12715&a=3135746&p=synthetic','image','https://static.tyres.net/test.png','stock',stock,'images','[]'::jsonb)
$$;
do $$ declare n integer; begin
 select count(*) into n from public.recheck_tyres_uk_exact_private_batch(repeat('a',64),jsonb_build_array(pg_temp.payload('increase',110),pg_temp.payload('decrease',90),pg_temp.payload('same',100),pg_temp.payload('wrong-title',110,'Other product'),pg_temp.payload('currency',110),pg_temp.payload('ambiguous',110),pg_temp.payload('stock',110,null,'out_of_stock'),pg_temp.payload('precision',110.123)));
 if n<>3 then raise exception 'Expected 3 exact accepted rows, got %',n; end if;
 if (select count(*) from public.awin_tyre_private_price_changes)<>2 then raise exception 'Expected two audited changes'; end if;
 if not exists(select 1 from public.awin_tyre_private_price_changes where sku='increase' and previous_price=100 and new_price=110 and snapshot_sha256=repeat('a',64)) then raise exception 'Missing increase audit'; end if;
 if not exists(select 1 from public.awin_tyre_private_price_changes where sku='decrease' and previous_price=100 and new_price=90) then raise exception 'Missing decrease audit'; end if;
 if (select count(*) from public.feed_import_records where merchant_product_id not in ('increase','decrease','same') and price<>100)<>0 then raise exception 'Rejected identity changed'; end if;
 if (select count(*) from public.feed_import_records where metadata->>'tyre_vehicle_fitment_verified'='false' and metadata->>'tyre_installed_price_verified'='false')<>3 then raise exception 'Fitment guard missing'; end if;
 perform public.recheck_tyres_uk_exact_private_batch(repeat('a',64),jsonb_build_array(pg_temp.payload('increase',110)));
 if (select count(*) from public.awin_tyre_private_price_changes)<>2 then raise exception 'Identical replay created audit'; end if;
 begin
  perform public.recheck_tyres_uk_exact_private_batch(repeat('a',64),jsonb_build_array(pg_temp.payload('increase',120),pg_temp.payload('increase',130)));
  raise exception 'Expected duplicate rejection';
 exception when raise_exception then if sqlerrm<>'Duplicate tyre source identity' then raise; end if; end;
end $$;
insert into public.awin_tyre_live_observations(advertiser_id,feed_id,snapshot_sha256,row_count,observed_at)
values ('12715','93988',repeat('b',64),1000,now()-interval '1 minute'),('12715','93988',repeat('c',64),1000,now()-interval '20 minutes');
do $$ begin
 begin
  perform public.recheck_tyres_uk_exact_private_batch(repeat('a',64),jsonb_build_array(pg_temp.payload('increase',120)));
  raise exception 'Expected older receipt rejection';
 exception when raise_exception then if sqlerrm<>'Newer authenticated tyre receipt exists' then raise; end if; end;
 begin
  perform public.recheck_tyres_uk_exact_private_batch(repeat('c',64),jsonb_build_array(pg_temp.payload('increase',120)));
  raise exception 'Expected stale receipt rejection';
 exception when raise_exception then if sqlerrm<>'Fresh authenticated tyre feed receipt required' then raise; end if; end;
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 begin
  perform public.recheck_tyres_uk_exact_private_batch(repeat('b',64),jsonb_build_array(pg_temp.payload('increase',120)));
  raise exception 'Expected stop rejection';
 exception when raise_exception then if sqlerrm<>'Tyre ingestion stopped' then raise; end if; end;
 update public.system_controls set enabled=false where control_key='global_emergency_stop';
 update public.affiliate_programs set metadata='{}';
 begin
  perform public.recheck_tyres_uk_exact_private_batch(repeat('b',64),jsonb_build_array(pg_temp.payload('increase',120)));
  raise exception 'Expected programme rejection';
 exception when raise_exception then if sqlerrm<>'Approved tyre source unavailable' then raise; end if; end;
 if has_function_privilege('anon','public.recheck_tyres_uk_exact_private_batch(text,jsonb)','execute') or has_function_privilege('authenticated','public.recheck_tyres_uk_exact_private_batch(text,jsonb)','execute') or not has_function_privilege('service_role','public.recheck_tyres_uk_exact_private_batch(text,jsonb)','execute') then raise exception 'Unexpected function grants'; end if;
 if has_table_privilege('anon','public.awin_tyre_private_price_changes','select') or has_table_privilege('authenticated','public.awin_tyre_private_price_changes','select') or has_table_privilege('service_role','public.awin_tyre_private_price_changes','insert') then raise exception 'Audit grants unsafe'; end if;
 if not (select relrowsecurity from pg_class where oid='public.awin_tyre_private_price_changes'::regclass) then raise exception 'Missing audit RLS'; end if;
end $$;
rollback;
select 'TYRE_PRICE_RECONCILIATION_SYNTHETIC_PASS' as result;
