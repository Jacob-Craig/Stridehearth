# 0019. Per-Athlete Quotas, On by Default Only in Open Mode

Status: accepted. Fulfils the condition ADR-0011 set for open mode (issue #22).

On an open Server anyone can create an account, and nothing stopped one account filling the database or the staging volume. Every athlete now has two limits, set by the Operator in the Server's environment:

| Setting | Open | Closed |
| --- | --- | --- |
| **Storage Quota** (`stridehearth.quota.storage-per-athlete`) | 10 GB | none |
| **Upload Quota** (`stridehearth.quota.uploads-per-day`) | 2,000 files in 24 hours | none |

A value the Operator sets applies in either mode, and `none` removes a limit. A misspelled value, a zero, or a size without a unit stops the Server from starting. Everyone has the same limits, including the Administrator.

- **Closed Servers default to no limit**, so upgrading a home Server changes nothing for people its Administrator invited.
- **10 GB** is about 50,000 hours of running with full sensor data (about 0.2 MB an hour as stored), so no real athlete meets it.
- **2,000 files a day, not the 500 first suggested.** One archive may hold 1,000 files, so 500 would refuse a single full export, and a ten-year history of about 3,650 files would take eight days to bring over. At 2,000 it takes two. The Storage Quota, not this one, bounds what is kept.

## Storage Quota

**Usage is computed, not counted.** It is the sum of `pg_column_size` over the athlete's Activities, Activity Details, Heatmap routes and Activity History, plus a flat 4 KB for each Activity and 200 bytes for each Lap, Detected Interval and Activity History Entry, for the small derived rows and indexes. `pg_column_size` reads a large column's size from its pointer, without fetching it: 10,000 one-hour runs (2 GB) take about 13 ms for their Activity Details. So there is no migration, no counter that could drift from the rows, and a delete frees room at once.

**It is enforced before commit, under the athlete's rollup lock** (ADR-0016). A transaction that adds data marks it; the before-commit pass takes the lock, which it already takes last, and compares usage, including the transaction's own rows, with the limit. Two imports for one athlete therefore cannot both take the last of the room. Going over rolls the transaction back, so existing data is untouched. No new lock is needed.

**It covers everything that can add much:** single uploads, each Import Batch Item, manual Activities, and batch edits, which add an Activity History Entry to every Activity they change. A single edit is still allowed over the limit, because it adds one small row for each request and refusing it would freeze an athlete's own data. Reading and deleting are never refused.

**An Import Batch is also checked before it is staged**: its unpacked size, plus the athlete's files still waiting on disk, must fit in the room left. Otherwise many small, highly compressed archives could fill the staging volume before the first item is imported. This check is serialised per athlete inside the process, which is enough because staging is single-node (ADR-0001).

## Upload Quota

A counter for each athlete in Redis, like the Throttle's, whose window starts at the first upload. A Lua script takes all of a request's files or none, so concurrent requests cannot share the last ones. Files count whether or not they are usable, because parsing them is the cost being limited, and are never given back. If Redis is unreachable a single upload is allowed, as the Throttle does; the Storage Quota still holds, and an Import Batch needs Redis to run at all.

## Refusals

Over the Storage Quota is `403 STORAGE_QUOTA_EXCEEDED`; over the Upload Quota is `429 UPLOAD_QUOTA_EXCEEDED`, with `Retry-After` when waiting helps. Both use the usual error envelope, state the limit and say what to do. An Import Batch Item refused for storage fails with the same message, and the items before it are kept.

## Considered Options

- **The same limits in closed mode**: Rejected. The athletes there were invited, and an upgrade should not bring a new way for an import to fail.
- **A stored usage counter kept by triggers**: Rejected. It needs a migration and a backfill, and can drift. Computing it is cheap enough.
- **Counting the bytes uploaded instead of those stored**: Rejected. Files are not kept, so it would not describe the disk, and deleting could not give it back.
- **Email verification**: Not now. It needs outgoing email, which no Server has configured, and it does not limit storage.

## Consequences

- The quotas limit each account, not the Server or the number of accounts. The Throttle's sign-up limit slows mass registration from one address. The Operator docs say so.
- Usage leaves out rows that are not kept with an Activity (Import Batch history, Thresholds, daily rollups). They are small, and the Upload Quota bounds the first.
- Disk use is higher than the counted usage, because of indexes and dead rows.
