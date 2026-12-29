import assert from 'node:assert/strict';

// A journey can cross midnight. Include every UTC day since the baseline in both checks.
export async function guestCounts(pool, steps, start) {
  const { rows } = await pool.query(`
    select event, sum(count)::int as n, bool_and(detail is not distinct from '') as clean
    from public.funnel_counts
    where source = 'friend' and event = any($1)
      and day between $2::date and (now() at time zone 'UTC')::date
    group by event`, [steps, start]);
  assert(rows.every(row => row.clean), 'The loop counts carry no detail');
  return Object.fromEntries(rows.map(row => [row.event, row.n]));
}
