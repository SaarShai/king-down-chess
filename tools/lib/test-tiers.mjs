// Existing paths also serve as explicit file filters in CI and local debugging.
export const browserTests = [
  'src/interface/people/screens/{pages,safety}.test.ts',
  'tools/{animation-consolidation,animation-playback-qa,cache-registration,release-browser,tablet-controls}.test.ts',
  'tools/lib/{checks,page-clock}.test.ts',
  ...[
    'app', 'board', 'board-drafts', 'board-input', 'flat-rows', 'ios-size', 'join-review', 'journeys',
    'lobby', 'menus', 'motion', 'motion-concepts', 'motion-observer', 'mount-wait', 'preview-size',
    'profile', 'profile-selection', 'races', 'real-host', 'rematch-recovery', 'screen-lifecycle',
    'settled', 'setup-owner', 'ui-harness', 'wait-recovery',
  ].map(name => `tools/plugin-${name}.test.ts`),
  '**/*.browser.test.ts',
];
