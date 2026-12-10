-- Read-only allocated storage checkpoint; no row scans or maintenance writes.
-- Relation totals include indexes and TOAST. Do not sum TOAST separately.
WITH measured AS (
 SELECT c.oid, n.nspname AS schema_name, c.relname AS table_name,
 pg_table_size(c.oid) AS table_bytes,
 pg_indexes_size(c.oid) AS index_bytes,
 pg_total_relation_size(c.oid) AS total_bytes
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','m')
), db AS (
 SELECT statement_timestamp() AS measured_at, pg_database_size(current_database()) AS database_bytes
)
SELECT db.measured_at, db.database_bytes, m.schema_name, m.table_name,
 m.table_bytes, m.index_bytes, m.total_bytes,
 round(100.0*m.total_bytes/nullif(db.database_bytes,0),2) AS database_percent
FROM measured m CROSS JOIN db
ORDER BY m.total_bytes DESC, m.schema_name, m.table_name
LIMIT 20;
