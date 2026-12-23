// The browser checks that `npm run check:browser` knows (checks-and-hooks/06).
// Each entry: name (the short name on the command line), script (from the checkout root), limit (seconds
// before the runner stops the check), and optional: channel (sets PLAYABLE_BROWSER unless the caller set it),
// args (for the script), env (extra environment for the script, for example the staging build stage), byName (true: the entry runs only when you name it, never in a run of all),
// external (true: the caller serves an existing local test stack at PLAYABLE_URL; no build or preview),
// site (true: a plugin check that also opens the site at PLAYABLE_URL, so the runner builds and serves it),
// exclusive (true: the check asserts time or shares the test database, so it runs with every machine slot
// and no other check beside it; after-redesign/01),
// db (true: the check needs the disposable test database in PLUGIN_TEST_DATABASE_URL; when it is not set, the runner
// starts a throwaway one),
// gpu (true: the check asserts frame times, so it needs a machine with a GPU. The CI runner draws in software at about
// 10 frames a second: the CI job runs all with `--no-gpu`, which leaves the check out, and `--gpu` selects only these
// checks. tools/deploy.sh runs them with `--gpu` when CI stands for the other default checks).
// CI runs non-GPU default checks and named checks with a ci group. webkit adds a second browser.
// The standalone group gives each check its own job, or one job for each name in ciParts (the job sets KINGDOWN_CHECK_PART). ciBrowsers lists the browsers that its script opens.
// ciTestPages enables the test pages for that job's build, and for the build of a local run that selects the check.
// ciSeconds is the median observed duration when the time limit is a poor estimate.
// ciStep names the CI job (matrix name) whose own workflow step runs the check by name; the CI plan does not read it.
// The default checks and the self-test run when no name is given. The selftest-* entries after them are planned
// faults that prove the runner: selftest-dirty writes a scratch file into the checkout, selftest-fail
// fails, selftest-hang never ends, selftest-hold sleeps 15 s so that two runs can be seen together.
export const checks = [
  { name: 'muse-docs', ci: 'journey', script: 'tools/verify-muse-docs.mjs', limit: 60, channel: 'chrome', byName: true },
  // Setup retries use the real poll; the expanded cases at four sizes take about 570 seconds.
  { name: 'owner-playtest-r5', script: 'tools/verify-owner-playtest-r5.mjs', limit: 660, channel: 'chromium', byName: true, external: true },
  { name: 'owner-playtest-r4', script: 'tools/verify-owner-playtest-r4.mjs', limit: 240, channel: 'chromium', byName: true, external: true },
  { name: 'owner-playtest-r2', script: 'tools/verify-owner-playtest-r2.mjs', limit: 480, channel: 'chromium', byName: true, external: true },
  { name: 'owner-playtest-round2-b', script: 'tools/verify-owner-playtest-round2-b.mjs', limit: 1200, channel: 'chromium', byName: true, external: true },
  { name: 'owner-playtest-b', script: 'tools/verify-owner-playtest-b.mjs', previewPort: 5443, limit: 300, channel: 'chromium', byName: true },
  // Uses the local online stack at PLAYABLE_URL; it must keep the lane's assigned port.
  { name: 'next-arrange', script: 'tools/verify-next-arrange.mjs', limit: 480, channel: 'chromium', byName: true, external: true },
  { name: 'next-art-wait', ci: 'journey', ciSeconds: 28.1, ciBrowsers: ['chromium', 'webkit'], script: 'tools/verify-next-art-wait.mjs', limit: 240, channel: 'chromium', byName: true },
  { name: 'next-menus', ciStep: 'play-scenes (1)', script: 'tools/verify-next-menus.mjs', limit: 900, channel: 'chromium', byName: true },
  { name: 'daylight-tabs', ci: 'journey', ciSeconds: 25, ciBrowsers: ['chromium', 'webkit'], script: 'tools/verify-daylight-tabs.mjs', limit: 180, byName: true },
  { name: 'painted-leaps', script: 'tools/verify-painted-leaps.mjs', limit: 120, channel: 'chromium', byName: true },
  { name: 'leap-start', ciSeconds: 44, script: 'tools/verify-painted-leaps.mjs', args: ['start'], limit: 240, channel: 'chromium', exclusive: true },
  { name: 'movement-runtime', script: 'tools/verify-movement-runtime.mjs', limit: 120, channel: 'chromium', byName: true, exclusive: true },
  { name: 'ui-review-samples', script: 'docs/specs/ui-review-samples/verify.mjs', limit: 90, channel: 'chromium', byName: true },
  { name: 'king-capture-facing', script: 'tools/verify-king-capture-facing.mjs', limit: 300, channel: 'chromium', byName: true, exclusive: true },
  { name: 'character-prepare', ciSeconds: 16, script: 'tools/verify-character-prepare.mjs', limit: 90, channel: 'chromium', exclusive: true },
  { name: 'stratus-idle-exit', script: 'tools/verify-stratus-idle-exit.mjs', limit: 240, channel: 'chromium', byName: true },
  { name: 'stratus-registration', script: 'tools/verify-stratus-registration.mjs', limit: 300, channel: 'chromium', byName: true },
  { name: 'character-runtime', script: 'tools/verify-character-runtime.mjs', limit: 600, channel: 'chromium', byName: true },
  { name: 'layout-title', script: 'tools/verify-layout.mjs', args: ['title'], limit: 120, channel: 'chromium', byName: true },
  { name: 'layout-zoom', script: 'tools/verify-layout.mjs', args: ['zoom'], limit: 120, channel: 'chromium', byName: true },
  { name: 'layout-result', ci: 'journey', ciSeconds: 4, script: 'tools/verify-layout.mjs', args: ['result'], limit: 120, channel: 'chromium', byName: true },
  // The What If line on the result card (week 2 release candidate); it asserts reveal times, so it runs alone.
  { name: 'what-if', script: 'tools/verify-what-if.mjs', limit: 300, channel: 'chromium', byName: true, exclusive: true },
  { name: 'effects-animation', script: 'docs/specs/effects-animation/verify.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'effects-concepts', script: 'docs/specs/effects-animation/verify-concepts.mjs', limit: 120, channel: 'chromium', byName: true },
  { name: 'effects-comparisons', script: 'docs/specs/effects-animation/verify-comparisons.mjs', limit: 120, channel: 'chromium', byName: true },
  { name: 'card-art', script: 'docs/specs/effects-animation/verify-card-art.mjs', limit: 120, channel: 'chromium', byName: true },
  { name: 'card-crops', script: 'docs/specs/effects-animation/preview/card-art/crop-review/verify.mjs', limit: 120, channel: 'chromium', byName: true },
  { name: 'card-art-wide', script: 'docs/specs/effects-animation/preview/card-art/wide-review/verify.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'card-motion', script: 'tools/card-motion/verify.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'wide-card-motion', script: 'docs/specs/effects-animation/preview/card-art/wide-review/motion/verify.mjs', limit: 240, channel: 'chromium', byName: true },
  { name: 'effects-game', script: 'docs/specs/effects-animation/verify-game.mjs', limit: 240, channel: 'chromium', byName: true, exclusive: true },
  { name: 'motion-concepts', script: 'tools/verify-motion-concepts.mjs', limit: 300, channel: 'chromium', byName: true },
  { name: 'effects-states', script: 'docs/specs/effects-animation/evidence/14-state-integration/capture.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'read-piece', ciSeconds: 2, script: 'tools/verify-read-piece.mjs', limit: 180 },
  { name: 'verb-marks', ciSeconds: 4, script: 'tools/verify-verb-marks.mjs', limit: 180 },
  { name: 'turn', ciSeconds: 41, script: 'tools/verify-turn.mjs', limit: 180 },
  { name: 'end', ciSeconds: 102, script: 'tools/verify-end.mjs', limit: 180 },
  { name: 'their-turn', ciSeconds: 13, script: 'tools/verify-their-turn.mjs', limit: 180 },
  { name: 'game-screen', ciSeconds: 18, script: 'tools/verify-game-screen.mjs', limit: 240 },
  { name: 'menu-extra', ciSeconds: 20, script: 'tools/verify-menu-extra.mjs', limit: 240 },
  { name: 'home', ciSeconds: 24, script: 'tools/verify-home.mjs', limit: 180 },
  { name: 'account', ciSeconds: 95, script: 'tools/verify-account.mjs', limit: 180 },
  { name: 'cursor-adoption', ciSeconds: 81, script: 'tools/verify-cursor-adoption.mjs', limit: 240, channel: 'chromium' },
  { name: 'king-effects', script: 'tools/verify-king-effects.mjs', limit: 240, exclusive: true, gpu: true },
  { name: 'character-clips', ciSeconds: 67, script: 'tools/verify-character-clips.mjs', limit: 180 },
  { name: 'new-game', ciSeconds: 95, script: 'tools/verify-new-game.mjs', limit: 240 },
  { name: 'painted-game', script: 'tools/verify-painted-game.mjs', limit: 240, exclusive: true, gpu: true },
  { name: 'powers', ciSeconds: 11, script: 'tools/verify-powers.mjs', limit: 180 },
  { name: 'special-moves', ciSeconds: 58, script: 'tools/verify-special-moves.mjs', limit: 240 },
  { name: 'ux-defects', ciSeconds: 65, script: 'tools/verify-ux-defects.mjs', limit: 300 },
  { name: 'visual-design', ciSeconds: 62, script: 'docs/visual-design/verify.mjs', limit: 240 },
  // Workshop is parked (docs/PARKED.md), so this check fails; src/workshop/review.docs.test.ts reads its groups.
  { name: 'workshop', script: 'tools/verify-workshop.mjs', limit: 240, byName: true },
  { name: 'qa', ciSeconds: 358, script: 'tools/qa.mjs', limit: 900, channel: 'chromium', exclusive: true },
  { name: 'selftest', ciSeconds: 1, script: 'tools/check-selftest.mjs', limit: 120 },
  // Plugin checks build their own artifact; OAuth and HTTP checks need local PostgreSQL (db).
  { name: 'plugin-oauth', ci: 'plugin', script: 'tools/plugin-browser-check.mjs', args: ['oauth'], limit: 240, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'plugin-privacy', ci: 'plugin', script: 'tools/plugin-browser-check.mjs', args: ['privacy'], limit: 120, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'w6-parts', script: 'tools/verify-w6-parts.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'search-worker', script: 'tools/verify-search-worker.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'plugin-skylift', ci: 'plugin', script: 'tools/plugin-browser-check.mjs', args: ['skylift'], limit: 180, channel: 'chromium', byName: true, exclusive: true, db: true },
  // CI WebKit (limit x 3) took 1130-1218 s of 1260 s; New game's open Cards section draws its paintings in each setup step
  // (+30-90 s), and run 40253834383 passed the old limit near the end. 480 s gives 1440 s there.
  { name: 'plugin-ui', ci: 'fixture', script: 'tools/plugin-browser-check.mjs', args: ['fixture'], limit: 480, channel: 'chromium', byName: true },
  // The board previews A8, A15, A17, A18 and A39 also open the site (docs/specs/gui-previews-2026-10-19/capture.mjs).
  // The full preview set takes about 160 s at normal load (ticket 71), so it gets 300 s.
  { name: 'gui-board-preview', script: 'tools/plugin-browser-check.mjs', args: ['preview'], limit: 300, channel: 'chromium', byName: true, site: true },
  { name: 'gui-board-a8', script: 'tools/plugin-browser-check.mjs', args: ['preview', 'A8'], limit: 180, channel: 'chromium', byName: true, site: true },
  { name: 'gui-board-a14', script: 'tools/plugin-browser-check.mjs', args: ['preview', 'A14'], limit: 180, channel: 'chromium', byName: true },
  { name: 'gui-board-a15', script: 'tools/plugin-browser-check.mjs', args: ['preview', 'A15'], limit: 180, channel: 'chromium', byName: true, site: true },
  { name: 'gui-board-a18', script: 'tools/plugin-browser-check.mjs', args: ['preview', 'A18'], limit: 180, channel: 'chromium', byName: true, site: true },
  { name: 'gui-board-y3', script: 'tools/plugin-browser-check.mjs', args: ['preview', 'Y3'], limit: 180, channel: 'chromium', byName: true },
  { name: 'plugin-ui-http', ci: 'plugin', script: 'tools/plugin-browser-check.mjs', args: ['http'], limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'web-game', ci: 'journey', ciSeconds: 175, script: 'tools/web-game-check.mjs', limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  // Guest friend links (docs/specs/guest-friend-links): link, Play now, board, keep line, claim; Chromium and WebKit, phone and desktop.
  { name: 'guest-link', ci: 'journey', webkit: true, ciSeconds: 150, script: 'tools/guest-link-check.mjs', limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  // The same two checks on a staging build: they run the Ranked flows that production hides (staging-first-game/67).
  { name: 'plugin-ui-http-staging', script: 'tools/plugin-browser-check.mjs', args: ['http'], env: { VITE_KINGDOWN_STAGE: 'staging' }, limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'web-game-staging', script: 'tools/web-game-check.mjs', env: { VITE_KINGDOWN_STAGE: 'staging' }, limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'account-discovery', script: 'tools/web-game-check.mjs', args: ['discovery'], limit: 240, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'staging-login', script: 'tools/web-game-check.mjs', args: ['staging-login'], limit: 240, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'signin-speed', ci: 'journey', webkit: true, ciSeconds: 42, script: 'tools/web-game-check.mjs', args: ['signin-speed'], limit: 300, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'desktop-performance', script: 'tools/web-game-check.mjs', args: ['desktop'], limit: 600, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'production-comparison', script: 'tools/production-comparison.mjs', limit: 360, channel: 'chromium', byName: true, exclusive: true },
  { name: 'shared-mechanics', script: 'tools/web-game-check.mjs', args: ['mechanics'], limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'recovery-consumers', script: 'tools/web-game-check.mjs', args: ['recovery'], limit: 480, channel: 'chromium', byName: true, exclusive: true, db: true },
  { name: 'cache-registration', script: 'tools/cache-registration-check.mjs', limit: 45, channel: 'chromium', byName: true, exclusive: true },
  { name: 'web-online', ci: 'journey', webkit: true, ciSeconds: 152, script: 'tools/web-online-check.mjs', limit: 480, byName: true, exclusive: true, db: true },
  // The live page (next.html): its save wiring (interface-playable issue 01).
  { name: 'king-labels', script: 'tools/verify-king-labels.mjs', limit: 300, channel: 'chromium', byName: true },
  { name: 'next-save', ci: 'journey', ciSeconds: 5.4, script: 'tools/verify-next-save.mjs', limit: 180, channel: 'chromium', byName: true },
  { name: 'next-skylift', ciStep: 'play-scenes (1)', script: 'tools/verify-next-skylift.mjs', limit: 240, channel: 'chromium', byName: true },
  { name: 'next-rule-text', ciStep: 'play-scenes (1)', script: 'tools/verify-next-rule-text.mjs', limit: 240, channel: 'chromium', byName: true },
  { name: 'selftest-dirty', script: 'tools/check-selftest-dirty.mjs', limit: 30, byName: true },
  { name: 'selftest-fail', script: 'tools/check-selftest-dirty.mjs', args: ['fail'], limit: 30, byName: true },
  { name: 'selftest-hang', script: 'tools/check-selftest-dirty.mjs', args: ['hang'], limit: 5, byName: true },
  { name: 'selftest-hold', script: 'tools/check-selftest-dirty.mjs', args: ['hold'], limit: 60, byName: true },
  // The Solo Gauntlet run in the built page at three sizes. Its QA hook is in a test-pages build only (ciTestPages);
  // the script serves dist/ with its own preview.
  { name: 'gauntlet', ciTestPages: true, script: 'tools/verify-gauntlet.mjs', limit: 300, channel: 'chromium', byName: true },
  // The Daily Puzzles (?daily=1): a real 3-puzzle run at 375x667 and 1280x800 in the built page, and the next-day rules.
  // CI runs it in a journey shard on each pull request (owner, 2026-12-01). ciSeconds: the CI time of run 46626306588.
  { name: 'daily-puzzles', ci: 'journey', ciSeconds: 74, script: 'tools/verify-daily-puzzles.mjs', limit: 300, channel: 'chromium', byName: true },
  // Learn the pieces (?learn=1): the map, a hint, a wrong move and a reload at 375x667, the strip at 390x844 and at 150%
  // text, and all 20 teaching puzzles by real clicks at 1280x800 in the built page. CI runs it as daily-puzzles.
  // ciSeconds: the CI time of run 46626306588.
  { name: 'learn', ci: 'journey', ciSeconds: 258, script: 'tools/verify-learn.mjs', limit: 600, channel: 'chromium', byName: true },
  // The parked hints in the Try King Down studies (KD-2026-12-13-HINTS): hint controls only with ?hints=on.
  { name: 'try-king-down-hints', ci: 'journey', ciSeconds: 20, script: 'tools/verify-try-king-down-hints.mjs', limit: 120, channel: 'chromium', byName: true },
  // New Game: the Bot's random king and its picker, and the Cards popup with its intro and the 11-card gallery.
  { name: 'setup-king-cards', script: 'tools/verify-setup-king-cards.mjs', limit: 300, channel: 'chromium', byName: true },
  // The play screen at 1280x800 and 390x844 with motion on: the Resign confirm takes a press from its first frame, a
  // press on a visible figure selects that figure (no clear card frame takes it), the result-card offer starts a game, and
  // the Bot's cards panel, the own row with History open and the card list of the Field Guide stay whole. Also: a press
  // as Dark behind a tall stone figure (a forced deal), the People sheet, the first open of the card choice with the
  // pictures held, the contrast of the paused clock, and the History list after Collapse at 320x568. The People sheet
  // also gets its sign-in ways late (all, one of two, or a failed request): Close and "Not now" keep their places.
  { name: 'ui-sweep', script: 'tools/verify-ui-sweep.mjs', limit: 600, channel: 'chromium', byName: true },
  { name: 'turn-slip', ci: 'journey', script: 'tools/verify-turn-slip.mjs', limit: 180, channel: 'chromium', byName: true },
  // Home on a phone with a game in progress, at 320x568, 360x640 and 390x844 with motion on: no top button covers a piece
  // name of the intro film, the Continue card stays on the screen, and the film gives way to the still with no jump.
  { name: 'home-film-names', script: 'tools/verify-home-film-names.mjs', limit: 300, channel: 'chromium', byName: true },
  // The play screen scenes at four sizes and two text scales; the runner builds the page in for it (ciTestPages).
  { name: 'play-scenes', ci: 'standalone', ciParts: ['1', '2', '3', '4'], ciTestPages: true, ciSeconds: 320, script: 'tools/verify-play-scenes.mjs', limit: 420, channel: 'chromium', byName: true },
];

// The probe files that a check runs as parts of itself: ux-defects (tools/verify-ux-defects.mjs) runs each
// tools/ux-defects/d<N>-<slug>.mjs, and plugin-browser-check.mjs runs plugin-ui-check.mjs and
// plugin-oauth-check.mjs. The commit-msg counter counts their assertion lines as it counts the
// lines of a registered check (web redesign spec, rule 7).
export const probeFiles = /^tools\/(?:ux-defects\/d\d+-[\w-]+|plugin-(?:ui|oauth)-check)\.mjs$/;

checks.push(
  { name: 'release-site', ci: 'release', ciBrowsers: ['chromium', 'webkit'], script: 'tools/verify-release-site.mjs', limit: 180, byName: true, external: true },
  { name: 'release-history', ci: 'release', ciBrowsers: ['chromium', 'webkit'], script: 'tools/verify-release-history.mjs', limit: 180, byName: true, external: true },
);
