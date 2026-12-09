import { afterEach, expect, it, vi } from 'vitest';
import { ask, factQuestions, truthControls, type Controls } from './jev';

const questions = { ...factQuestions('The score is positive.', 'The score is negative.'), claim: { type: 'noul' } };
const accepted = {
  control_true: { type: 'noul', noul: 0.7 },
  control_false: { type: 'noul', noul: 0.3 },
  claim: { type: 'noul', noul: 0.9 },
};
const mockFetch = (answers: unknown) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ answers }));
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('TYPESAFE_API_KEY', 'fixture');
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('refuses missing, unknown or identical controls before it sends a request', async () => {
  const fetch = mockFetch(accepted);
  // @ts-expect-error The control pair is required at the call site.
  await expect(ask({}, questions)).rejects.toThrow(/INSTRUMENT INVALID/);
  const unknown: Controls = { ...truthControls, knownFalse: { ...truthControls.knownFalse, key: 'absent' } };
  await expect(ask({}, questions, unknown)).rejects.toThrow(/INSTRUMENT INVALID/);
  await expect(ask({}, factQuestions('same', 'same'), truthControls)).rejects.toThrow(/INSTRUMENT INVALID/);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([undefined, { type: 'noul', noul: 0.9 }, { type: 'noul', noul: '0.2' }])(
  'discards claim answers if the false control is missing or invalid (%j)', async control_false => {
    mockFetch({ ...accepted, control_false });
    await expect(ask({ score: 1 }, questions, truthControls)).rejects.toThrow(/INSTRUMENT INVALID/);
  },
);

it('sends both controls in the request and returns claims when both controls pass', async () => {
  const fetch = mockFetch(accepted);
  await expect(ask({ score: 1 }, questions, truthControls)).resolves.toEqual(accepted);
  expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toMatchObject({ questions });
});
