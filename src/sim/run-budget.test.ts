import { describe, expect, it } from 'vitest';
import { assertSimulationBudget } from './run';

describe('local simulation budget', () => {
  it('allows 20 games with two workers', () => {
    expect(() => assertSimulationBudget(20, 2, false, 'darwin', {})).not.toThrow();
  });

  it.each([[21, 2], [20, 3], [20, NaN]])('refuses %s games and %s workers on a local Mac', (games, workers) => {
    expect(() => assertSimulationBudget(games, workers, false, 'darwin', { CI: 'false' })).toThrow(/M1, Kaggle or Colab/);
  });

  it('allows a larger run on Linux, in CI, on a named run host or with the explicit override', () => {
    expect(() => assertSimulationBudget(21, 3, false, 'linux', {})).not.toThrow();
    expect(() => assertSimulationBudget(21, 3, false, 'darwin', { CI: 'true' })).not.toThrow();
    expect(() => assertSimulationBudget(21, 3, false, 'darwin', { KINGDOWN_RUN_HOST: 'm1' })).not.toThrow();
    expect(() => assertSimulationBudget(21, 3, true, 'darwin', {})).not.toThrow();
  });
});
