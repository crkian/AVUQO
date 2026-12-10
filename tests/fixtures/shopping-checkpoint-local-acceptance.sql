-- Local synthetic PostgreSQL only. Exercises actual candidate CTE selection/progress clauses.
\set ON_ERROR_STOP on
do $$ begin
 if current_database() <> 'avuqo_shopping_ci_synthetic' then raise exception 'Synthetic database required'; end if;
end $$;
create schema shopping_private;
create table public.offers(id uuid primary key, merchant_id uuid not null,last_seen_at timestamptz not null,eligible boolean not null);
create table shopping_private.shopping_scan_state(source_id uuid not null,merchant_id uuid not null,mode text not null,seen_at timestamptz not null,offer_id uuid not null,primary key(source_id,merchant_id,mode));
insert into public.offers
select md5(i::text)::uuid,md5('merchant')::uuid,now()-i*interval '1 minute',i<=6 from generate_series(1,12) i;
create function public.fixture_scan(batch_limit integer,phase integer default 2) returns integer language plpgsql as $$
declare v_source_id uuid:=md5('source')::uuid; expected_mode text:='first'; n integer;
begin
 with shortlist as materialized (
 select o.id,o.last_seen_at,o.merchant_id from public.offers o
 left join shopping_private.shopping_scan_state cp on cp.source_id=v_source_id and cp.merchant_id=o.merchant_id and cp.mode=expected_mode
 where cp.offer_id is null or o.last_seen_at<cp.seen_at or (o.last_seen_at=cp.seen_at and o.id>cp.offer_id)
 order by o.last_seen_at desc,o.id limit 240
 ), eligible as materialized (
 select x.id,x.last_seen_at,x.merchant_id,'496'::text advertiser from shortlist sl join public.offers x on x.id=sl.id where x.eligible
 ), selected as materialized (
 select e.* from eligible e join public.offers locked_offer on locked_offer.id=e.id
 order by case when e.advertiser='496' then 1 else 0 end,
 case when phase<>2 then e.last_seen_at end asc,case when phase=2 then e.last_seen_at end desc,e.id
 limit batch_limit for update of locked_offer skip locked
 ), progress as (
 insert into shopping_private.shopping_scan_state(source_id,merchant_id,mode,seen_at,offer_id)
 select distinct on (sl.merchant_id) v_source_id,sl.merchant_id,expected_mode,sl.last_seen_at,sl.id
 from shortlist sl
 where not exists(select 1 from eligible e where e.merchant_id=sl.merchant_id
  and not exists(select 1 from selected chosen where chosen.id=e.id))
 order by sl.merchant_id,sl.last_seen_at asc,sl.id desc
 on conflict(source_id,merchant_id,mode) do update set seen_at=excluded.seen_at,offer_id=excluded.offer_id returning merchant_id
 ), reset_empty as (
 delete from shopping_private.shopping_scan_state cp where cp.source_id=v_source_id and cp.mode=expected_mode
 and not exists(select 1 from shortlist sl where sl.merchant_id=cp.merchant_id) returning merchant_id
 ), processed as (
 update public.offers set eligible=false where id in(select id from selected) returning id
 ) select count(*) into n from processed;
 return n;
end $$;
do $$ declare processed integer; begin
 -- Separate volatile worker execution from observations so each query sees the
 -- preceding command's writes; do not rely on boolean expression evaluation order.
 processed:=public.fixture_scan(2);
 if processed<>2 or exists(select 1 from shopping_private.shopping_scan_state) then raise exception 'First batch lost pending work'; end if;
 processed:=public.fixture_scan(2);
 if processed<>2 or exists(select 1 from shopping_private.shopping_scan_state) then raise exception 'Second batch lost pending work'; end if;
 processed:=public.fixture_scan(2);
 if processed<>2 or not exists(select 1 from shopping_private.shopping_scan_state) then raise exception 'Exhausted window did not advance'; end if;
 if exists(select 1 from public.offers where eligible) then raise exception 'Eligible records stranded'; end if;
 processed:=public.fixture_scan(2);
 if processed<>0 or exists(select 1 from shopping_private.shopping_scan_state) then raise exception 'Empty window did not reset'; end if;
end $$;
select 'SHOPPING_CHECKPOINT_CTE_NATIVE_PASS' result;
