interface TrainingPlan {
  trainer: string;
  seed: number | string;
  inputs: readonly { id: string; bytes: Uint8Array; expectedSha256?: string }[];
  outputs: Readonly<Record<string, string>>;
  artifactId: string;
  rules: object;
  setup: object;
  bot: object;
  budget: object;
  metric: string;
  stoppingRule: string;
  validate?: () => void;
}

export function recordTraining(
  plan: TrainingPlan,
  fit: (write: (output: string, content: string | Uint8Array) => void) => object | Promise<object>,
  options?: { root?: string; log?: (message: string) => void },
): Promise<void>;
