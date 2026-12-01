-- Jobs outside the US, UK and Europe are now matchable (region 'other').
--
-- Jobs: nothing to do in SQL. Re-reading every out-of-region job's location is thousands of row updates, which
-- is too slow for one statement on this table, so it is a script: `npm run ops -- regions`. Then
-- `npm run ops -- enrich` embeds the jobs that became matchable.

-- Companies rejected only because their openings were elsewhere go back to the evaluation queue.
update public.companies
set status = 'candidate',
    evaluated_at = null,
    review_reason = null
where status = 'rejected'
  and review_reason like 'No openings in the US, UK or EU%';
