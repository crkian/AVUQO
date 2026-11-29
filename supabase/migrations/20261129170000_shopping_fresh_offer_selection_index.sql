-- Candidate: bounded fresh offer selection for the existing shopping worker.
-- No publication, permissions, identity or currency changes.
CREATE INDEX IF NOT EXISTS offers_shopping_fresh_source_idx
 ON public.offers (source_id, last_seen_at, id)
 WHERE status = 'active' AND currency = 'GBP' AND stock_status IN ('in_stock','low_stock') AND price > 0;
