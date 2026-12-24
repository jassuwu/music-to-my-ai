---
title: why is this query slow
site: chatgpt
---
The `ORDER BY` is doing the damage. Postgres finds the rows quickly, then sorts forty thousand of them to hand you ten.

```sql
CREATE INDEX CONCURRENTLY idx_visits_garden_time
  ON visits (garden_id, visited_at DESC);

SELECT id, visited_at, note
  FROM visits
 WHERE garden_id = $1
 ORDER BY visited_at DESC
 LIMIT 10;
```

With that index it walks straight to the newest ten and stops. Run `EXPLAIN ANALYZE` on it afterwards; you're looking for `Index Scan` and no `Sort`.

One caution: `CONCURRENTLY` can't run inside a transaction, so if your migration tool wraps everything in one, you'll need to tell it not to.
