import type { Pool } from 'pg';
import { z } from 'zod';
import { ideaKinds, ideaLimit } from './feature';
import { messageProblem } from './message';

const submission = z.strictObject({
  kind: z.enum(ideaKinds),
  message: z.string().max(ideaLimit * 2),
  device: z.uuidv4(),
  receipt: z.uuidv4(),
});
export type IdeaWriter = (idea: z.infer<typeof submission>) => Promise<'saved' | 'limited' | 'conflict'>;

export async function submitIdea(write: IdeaWriter, input: unknown): Promise<number> {
  const result = submission.safeParse(input);
  if (!result.success || messageProblem(result.data.message)) return 400;
  const status = await write({ ...result.data, message: result.data.message.trim() });
  return status === 'saved' ? 204 : status === 'limited' ? 429 : status === 'conflict' ? 409 : 503;
}

export const createIdeaWriter = (pool: Pool): IdeaWriter => async ({ kind, message, device, receipt }) => {
  const result = await pool.query('select kingdown_jobs.accept_idea($1, $2, $3, $4) as status', [kind, message, device, receipt]);
  return result.rows[0]?.status;
};
