import { z } from 'zod';

export const legacyIndexPath = 'src/balance/legacy-run-index.json';
export const legacyQueuePath = 'docs/QUEUE.md';
export const pendingRuns = new Set(['deal-c4k', 'deal-d4k', 'deal-nosalv2', 'ab-guard-drop-any']);
export const legacyRunId = /^[a-z][a-z0-9]*(?:[.-][a-zA-Z0-9]+)+$/;
export const machineLabels = ['Kaggle', 'M1', 'Mac'] as const;

export const legacyIndexSchema = z.strictObject({
  source: z.strictObject({
    path: z.literal(legacyQueuePath), revision: z.string().regex(/^[a-f0-9]{40}$/), date: z.iso.date(),
  }),
  runs: z.record(z.string().regex(legacyRunId), z.strictObject({
    line: z.number().int().positive(),
    sectionDate: z.iso.date(),
    machine: z.enum(machineLabels).optional(),
    commit: z.string().regex(/^[a-f0-9]{7,40}$/).optional(),
    target: z.number().int().positive().optional(),
  })),
});

export type LegacyRunIndex = z.infer<typeof legacyIndexSchema>;
