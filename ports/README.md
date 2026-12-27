# Playing across versions

Run `npm run ports:status` for the last reported versions. It reads local release notes. Update the date and rows in `tools/ports/status.ts` from release evidence when a version changes. The pre-launch web record is the 10 December release [68bc3f9e8](https://github.com/SaarShai/king-down-chess/commit/68bc3f9e8) and its archived engine 58446b78. The [phone log](../ios/release-log.md) identifies the closest available build 8 source. Build 9 is the TestFlight revision [0b2db271b](https://github.com/SaarShai/king-down-chess/commit/0b2db271b). A branch tip cannot establish what is live.

## Release boundary

1. For a release with links only, leave Friends and named contact off and apply [0039 directly after 0032](../supabase/README.md#saved-solo-games-on-older-apps) before the new client. Keep both save columns on rollback. Only the older page starts account sync. The full game on `next.html` writes local saves. Both pages share the local key on the same origin.
2. Keep the engine archives when deploying a worker. A pending deal keeps the engine selected on creation. The page uses the server's legal list on an engine mismatch and asks for a preview for each staged move. A preview is private and cannot advance a match. An unreadable board asks for an update.
3. Web and the next app send `?reads=1` for lineup support. An absent or invalid number means the original four promotion choices. The server keeps a proposal in the private setup and can narrow it when someone joins or confirms a choice. A rematch needs two fresh declarations. The worker uses only the final choice in its save. The public setup schema cannot set it.
4. With `ONLINE_PROMOTION` at `lineup` the server offers lineup promotion only to two declared readers. Set it to `standard` to stop new offers. The plugin still uses the original four choices. The switch affects new deals. Older apps can still have differences in local move selection. Already installed code stays unchanged.

## Offline replay

`npm run ports:check` goes through the test queue. It plays the fixed [recordings](../tools/ports/records.ts) through the server worker, the web controller and tap model, the compact board's choices and previews, and the text connector's move matcher and board description. The check uses server frames without a network, browser, Bot search or sign-in. The two-wall match uses the pre-change e5b4924a worker. The lineup recording explicitly selects the new worker reading for the test.

The two frozen modules contain the original game, turn, FEN and save readers. Generate them from local Git objects with `node tools/ports/freeze.mjs`. For another release pin its archive commit in that script, regenerate, then include its module in the replay. The art import is stubbed. No installed app, WebKit, chat host or store is exercised.

Older readers follow the compatible moves. They have only the canonical Lift order and can still offer an extra Beast capture. The lineup case checks the gate and the corresponding four-choice recording. The direct save probe bypasses the gate on purpose. In f346e832e, an early save fails the rules comparison in `opens`. At promotion the engine can throw in `pawnPush`, but `readSave` catches the failed replay. Both samples are kept byte for byte by `readStored`. This is a source result for those samples, not evidence of an installed app crash.
