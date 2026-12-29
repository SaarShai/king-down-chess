import type { Pool, PoolClient } from 'pg';

export function guestCounts(pool: Pool | PoolClient, steps: readonly string[], start: string): Promise<Partial<Record<string, number>>>;
