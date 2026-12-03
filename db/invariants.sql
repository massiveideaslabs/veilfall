-- Append this invariant to the initial generated migration before its first application.
-- A chain job is a permanent encumbrance in this release, including uncertain/failed jobs.
CREATE TRIGGER account_chain_item_guard
BEFORE UPDATE OF state ON accounts
WHEN EXISTS (
  SELECT 1 FROM chain_outbox AS job
  WHERE job.account_id = OLD.id
    AND job.kind = 'item'
    AND NOT EXISTS (
      SELECT 1 FROM json_each(NEW.state, '$.inventory') AS item
      WHERE json_extract(item.value, '$.id') = job.item_id
    )
)
BEGIN
  SELECT RAISE(ABORT, 'item encumbered by chain settlement');
END;
