# Gameplay decisions

[Rules for this version](../RULES.md) · [Work queue](../QUEUE.md) · [Bot loaders and weights](bot-brain.json)

**Try** permits a test, not a rule change. **Ship** adopts the stated rule, method or content choice.
Neither is a release receipt. A merge does not tell us which build a player has.

## KD-2026-12-28-COMBINED

**28 December 2026 · Saar · Ship.** “yes, combine both versions, fix the account bug and test everything thoroughly.” Then “sorry, i don't need to play it. just publish”.

The [combined update](https://github.com/SaarShai/king-down-chess/commit/52e6798fcc1bfbac0123c8481c029f10e79b5f73) includes [the new reach](#kd-2026-12-27-near), [the scroll and crown](#kd-2026-12-27-first-update) and the two Bot choices below. The instruction covers the update as a whole. It does not approve a change to account settings or turn on guest play.

**Replaces:** the trial status of [Earth](#kd-2026-12-27-earth-calm) and [Flight](#kd-2026-12-27-flight-wait) for new solo matches. A saved match keeps its rules and its Bot.

## KD-2026-12-27-EARTH-CALM

**27 December 2026 · Gameplay lead, reported · Try.** The Earth King with Leap holds his pawns back when his lineup has a Queen. The lead asked for the last two checks and for this branch if they held. No direct wording from Saar was recorded.

The Earth King likes quiet pawn steps: about nine in his first 20 turns. The `earth` switch leaves that taste out until turn 20, and five are left. He still pushes a pawn when it is the best move. It works at Focused only, in new solo matches with king powers and no cards. March, lineups without a Queen, the other levels, the Gauntlet and older saves keep their play. Search depth and clock stay the same.

**Replaces:** the Earth King's taste for quiet pawn steps, for Leap with a Queen in his lineup only.

In a test with a Queen, the Earth King scored 48.8 points per 100 instead of 42.4. The result did not hold for every lineup or level. Only the tested lineup and level change. [Tests](https://github.com/SaarShai/king-down-chess/blob/52e6798fcc1bfbac0123c8481c029f10e79b5f73/src/interface/play/bot-earth.test.ts).

## KD-2026-12-27-FLIGHT-WAIT

**27 December 2026 · Gameplay lead, reported · Try.** Fierce keeps Flight for a better moment. The lead asked for the open check against Death Touch and for this branch if it held. No direct wording from Saar was recorded.

As the Sky King, Fierce spent his one Flight on turn 4 on average, mostly for little. The `flight` switch raises what a kept Flight is worth to him, from about half a pawn to a pawn and a quarter. He then flies on turn 18 on average. When you are the Sky King, Fierce also expects you to save yours. That can move the turn on which he offers his crown a little. Only Fierce does this, in new solo matches with king powers. The other levels, the Gauntlet, matches with cards and older saves keep their play. Search depth and clock stay the same.

**Replaces:** the usual price of Flight, for Fierce only: 60 to 160 on the Bot's scale, or 48 to 128 after the Sky King's own factor.

Across eleven powers at a fixed search depth, Fierce scored 47.2 points per 100 instead of 38.9. Play against people and with a real clock still needs review. [Tests](https://github.com/SaarShai/king-down-chess/blob/52e6798fcc1bfbac0123c8481c029f10e79b5f73/src/interface/play/bot-flight.test.ts).

## KD-2026-12-27-FIRST-UPDATE

**27 December 2026 · Saar (marked Right on the studio page: sc-93, cr-85, st-78, st-96 and the kings’ new lines) · Ship in the first update after the launch.** The scroll shows your card and then your move while your turn is open. The king you beat holds out his crown before the result. All six kings stamp for Firewall, and the Spirit King stays hollow in every movement. Your own king opens a new match with one line.

The win is saved and counted before the crown is shown. The answer to it leads to the result, and the picture never holds the result for more than 2.5 seconds if it cannot load. Your king does not speak in the first battle, a puzzle, an exercise or a match that you continue. The Flame King has no opening line yet.

Two smaller parts carry earlier answers. On Home the king whom you beat asks for a rematch from the next day on ([MEMORY](#kd-2026-12-23-memory), “yes, build the shadow king's memory”). A player who comes from the film of a piece finds that piece in the first full match. That part is the lead’s answer of 25 December; no direct wording from Saar was recorded.

**Replaces:** the usual first lineup for those players only. It changes no rule, score or crown. [Tests of the crown](https://github.com/SaarShai/king-down-chess/blob/52e6798fcc1bfbac0123c8481c029f10e79b5f73/src/interface/play/crown-wiring.test.ts) · [the rematch](../../src/interface/play/rivals.test.ts) · [the first lineup](../../src/interface/play/new-game.test.ts).

## KD-2026-12-27-NEAR

**27 December 2026 · Saar (reported by the lead at 18:00) · Ship in the first update after the launch.** Death Touch loses its two-square reach. The Shadow King captures and gives check only on the eight squares next to him, and still stays on his square. Every other power stays as it is.

A match, a save, a link and a Gauntlet run that began before keep the longer reach to their end ([`wall` and `october`](../../src/rules/readings.ts)). Each new match writes down the [edition](../../src/rules/editions.ts) of its deal: the launch is edition 1, and this change is edition 2 with Death Touch at revision 2. The eleven published Daily puzzles with Death Touch keep their boards, their answers and the longer reach, and say “Earlier rules”. The lesson “The King Hunts” has a new board that the shorter reach solves. A player who has a finished match with the longer reach reads one notice before their next match with this power.

**Replaces:** the two squares of [KD-2026-10-09-ROSTER](#kd-2026-10-09-roster) for new matches. [Tests of both reaches](https://github.com/SaarShai/king-down-chess/blob/52e6798fcc1bfbac0123c8481c029f10e79b5f73/src/interface/play/death-touch.test.ts) · [tests of the puzzles](../../src/puzzles/death-touch.test.ts).

## KD-2026-12-27-PUZZLE-REVIEW

**27 December 2026 · Saar (reported by the lead) · Try.** “work to get the puzzles collection for launch after it has been reviewed and updated based on the reviews.”

**Replaces:** The earlier [puzzle order](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/puzzles/daily-sets.ts) and explanations for unstarted sets. The 27 December set stays in place. A started set keeps its original boards, seals, first tries and streak. [Saved progress checks](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/puzzles/daily-history.test.ts).

## KD-2026-12-27-SAVE-LINEUPS

**27 December 2026 · Saar (reported by the lead) · Ship.** “we should add an option for players to 'save' a lineup that they selected for a game (in the settings menu, also as a unobtrusive and intuitive button in the screen where the player sorts the lineup before the game).”

This extends the single remembered Bot choice with four lineups on this device. Pressing the name opens the list, where players can load a lineup or use the pen to rename it. **Replaces:** the previous one-lineup selection. It changes no rule for the draw, swaps, promotion, rematches or play with another person.

[Branch and behaviour tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/kept-lineups.test.ts).

## KD-2026-12-27-LUCKY-START

**27 December 2026 · Saar (reported by the lead) · Ship.** “Leave it, as a lucky surprise.” **Replaces:** the KD-2026-12-26-FIRST-TURN trial. Keep the original deal and both players’ chosen orders even if White can win on the first turn. This also applies to a restored preview, a manual lineup and a rematch. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/new-game.test.ts) on `thousand/tonight-a`.

## KD-2026-12-27-DAILY-OPENING

**27 December 2026 · Saar (reported by the lead) · Ship.** “Only the puzzle, unsolved.” **Replaces:** the wrong move and its reply in a solved Daily clip. The player shares the opening position of the third puzzle. The issued calendar and the score picture stay the same. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/shelf/reel.test.ts) on `thousand/tonight-a`.

## KD-2026-12-27-DEAD-DRAW

**27 December 2026 · Saar (reported by the lead) · Ship.** “Yes” to King and Archer against a lone King ending in a draw at once. **Replaces:** Playing on to a later draw limit for that ending. The material rule still requires that neither side can ever checkmate.

The ordinary Archer checks at distance two and covers none of the adjacent escape squares. A lone King cannot cover them all. A player can still mate a Mercy king, use Death Touch with the Archer or freeze an enemy Archer in its own king’s way. Keep promotion, additional pieces and available returns that can enable mate. A stored game can replay legal moves recorded beyond this new draw. [Engine checks on thousand/tonight-a](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/rules/rules.test.ts).

## KD-2026-12-27-LOSS-REVIEW

**27 December 2026 · Saar (reported by the lead) · Try.** “Include it in launch” covered the way out of a lost match. On [the joined branch](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/main.ts), KD-2026-12-26-WAY-OUT now feeds the existing result review if KD-2026-12-25-COSTLY-TURN finds no single turn. Keep one action. The player can retry before the whole turn. The live prompt remains parked.

**Replaces:** The disconnected trial in KD-2026-12-26-WAY-OUT.

## KD-2026-12-27-PROMOTION-READERS

**27 December 2026 · Saar (reported by the lead) · Ship for solo play and two compatible readers.** “in all games, promotion is to any piece from the lineup (excluding king), whether they are new pieces or original chess pieces.” **Replaces:** KD-2026-12-26-LINEUP-PROMOTION for new games. In a new Bot match use the final starting rows. Keep the original deal, including a possible first-turn win. For two people enable this rule only for two readers that understand it. An older reader needs the four classic choices. Continue existing games under their recorded rule.

[Branch and behaviour tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/arrange.test.ts). [Both readers](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/match/readers.test.ts).

## KD-2026-12-27-FIRST-MATCH

**27 December 2026 · Saar (reported by the lead) · Ship.** The second small battle is out. “players might want to start a fresh match and i don't want to prevent them from using card at first.” **Replaces:** KD-2026-12-26-SECOND-BATTLE and the first-visit setup restriction. Play leads through two exercises and one short battle. New match opens full setup immediately. Older saved battles with powers can still resume.

[Branch and behaviour tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/first/visit.test.ts).

## KD-2026-12-27-BOT-RESIGNS

**27 December 2026 · Saar (reported by the lead) · Ship.** “there should not be a "play on" option. players must accept.” **Replaces:** The choice in KD-2026-12-23-MATCH-END. Keep the existing resignation thresholds. Record the win directly, including on resuming an unanswered offer. A past refusal stays in the saved history.

[Branch and behaviour tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/crown-wiring.test.ts).

## KD-2026-12-27-ORDINARY-DRAW

**27 December 2026 · Saar (reported by the lead) · Ship.** The morning answer withdrew “a quick match always has a Queen”. **Replaces:** KD-2026-12-26-QUICK-MATCH-QUEEN. Use the normal pool on Home, in New game, on Shuffle and after a first-turn redraw. Keep valid saved previews and arrangements without a Queen. The named teaching lineup and chosen lineups keep their pieces.

[Branch and behaviour tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/new-game.test.ts).
## KD-2026-12-27-NEW-CARDS

**27 December 2026 · Saar, reported · Try.** “Include it in launch” refers to Gift Ring and Crash Landing. Both stay out of the deal until the balance trials pass and Saar reviews play. **Replaces:** The addition to deals in KD-2026-12-26-GIFT-RING. The short list has eleven cards. The custom list has twenty-one. Trial hands can name either card. The new lineup draw does not require a Queen. Count both groups.

[Rule tests on thousand/tonight-a](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/rules/crash-landing.test.ts).
## KD-2026-12-27-POWER-TRIALS

**27 December 2026 · Saar, reported · Try.** “find out what changes we might do for freeze and sacrifice to nerf them (are kings allowed to use them more than once?!), and to increase the impact of march and mercy.”

Freeze and Sacrifice each have one use. The trial keeps those counts. It tests where the king can freeze a piece or return a lost ally. March gets separate tests of a longer step, a jump and a diagonal step. Mercy can use the earlier capture and shelter options. See [the test cases](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/rules/power-trials.test.ts) and [the matrix](../MATRIX.md).

**Replaces:** no rule. All trial switches stay off in ordinary matches. The single wall and the original Mercy stay in force. A trial does not change earlier saves.

## KD-2026-12-27-FIRST-TURN-CLOCK

**27 December 2026 · Lead, reported · Try.** “Clock of a turn must run from the first turn, zero must end the turn as the rules say.” No direct wording from Saar was recorded.

A player set 15 seconds for each turn, saw “Your turn 15 s” before the first move, and the number stood still. On the match page with the sword the time of a quick turn now runs from your first turn on. At zero the existing rule holds: the move on the board is played, and with nothing there you lose one second later. Before the first move you can still change your lineup, and each change fills the turn again; else choosing would cost the match. That reading comes from the match-page lane.
The time of the whole match still starts after both opening turns, also when both times are on. Without the trial (`bar=sword`) nothing changes. A saved match with a clock that has not started plays on.
While the Bot plays, the page counts the seconds of a turn of the same length beside the name of his King, as in the approved picture. It only shows them. His turn has no end on the clock.

**Replaces:** the free first turn of a quick turn, only on that page. [Implementation](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/solo-clock.ts).

## KD-2026-12-26-FILMS

**26 December 2026 · Saar (marked Right on the studio page between 14:00 and 20:11) · Ship in the first update after the launch.** Eight endings of the kings on the board, six films of cards and powers, and the six moving halls where you choose a king. His words on the cards: “beautiful!!!” (Earthquake); on the powers: “amazing!” (Darkness).

- **Endings:** the Sky, Spirit, Earth, Shadow and Frost Kings win; the Frost, Shadow and Flame Kings lose.
- **Cards and powers:** Hop, Lift, Mercy, Darkness, Haste and Earthquake. A film plays only for the figure that was drawn: the Queen for Hop and Haste, Knight and Bishop for Lift, the Spirit King, the Shadow King. In an Earthquake a Pawn and a Bishop fly in their own drawings, and other pieces keep their simple hop.
- **Halls:** the room moves behind the king, never the king or a button. Code draws it, so the six halls need about 0.34 MB, not 57 MB of film.

Every drawing is the approved one, dot for dot. Reduced motion keeps the still pictures. **Replaces:** the plain movements of these kings, cards and powers. It changes no rule. [Tests of the cards](https://github.com/SaarShai/king-down-chess/blob/52e6798fcc1bfbac0123c8481c029f10e79b5f73/src/render/pixel/cast/card-films.test.ts) · [the endings](../../src/render/pixel/cast/endings.test.ts) · [the halls](../../src/interface/play/before/halls/halls.test.ts).

## KD-2026-12-26-BOTH-CLOCKS

**26 December 2026 · Saar · Try.** “whole match and each turn should have a SEPARATE slider”

“Your clock” on the new Home has one slider for each turn and one for the whole match. The reading that both may be on at once comes from the build lead, not from these words.
With both on, each time runs as it does alone, over the same thinking time, and the one that runs out first counts. At zero of the turn the move on the board is played. At zero of the match the match is lost. The match still gains its seconds once per completed turn.
This covers Bot matches behind the switch of the new Home (`home=hall`). Without it nothing changes. A version that does not know the second time plays the saved match on with the turn alone.
In a match he chose both times on the scroll, above the last two moves. This build does not have that yet: beside the sword only the time that runs out first is seen.

**Replaces:** one choice of six times, only on the new Home. [Implementation](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/solo-clock.ts).

## KD-2026-12-26-ONE-SPEED

**26 December 2026 · Saar · Ship.** “remove the option for motion speed. no need.”

Settings and the menu of a match have no choice of motion speed. The game has one speed.
A speed that a device saved before stays harmless: nothing reads it, and the next save writes the one speed. Without this, an old “Off” could never be changed back.
The system's “reduce motion” still stops the movement, as before.

**Replaces:** the choice Motion speed in Settings and in the menu of a match. [Change](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/docs/RULES.md).

## KD-2026-12-26-NOT-THIS-MOVE

**26 December 2026 · Saar · Ship.** On a wrong move in a lesson and in the Daily: “shouldn't be given a clue.”

A wrong move in a lesson, an exercise, a puzzle or the Daily goes back, and the game says only “Not this move.” It gives no reason and no clue, and the Bot does not show its answer.
Only that move goes back. The right moves before it stay, and the board is ready again at once.
The next press brings the goal of the puzzle back in the same place. A miss still costs nothing.

**Replaces:** “the game says why” in [KD-2026-12-25-NO-LIVES](#kd-2026-12-25-no-lives). The rest of that decision stays. [Change](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/docs/RULES.md).

## KD-2026-12-26-LAST-KING

**26 December 2026 · Gameplay lead, reported · Try.** In a new solo match, Focused hunts an isolated King when the Bot has a piece that can force a win. Guards beside the King do not prevent this plan. Other levels and old saves keep their plans.

**Replaces:** ordinary Focused play in this ending. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/bot-last-king.test.ts).

## KD-2026-12-26-SAVED-ENDING

**26 December 2026 · Gameplay team · Try.** The lead asked for “after a loss again plain Focused”. Testing that rule exposed a timing gap. There is no separate decision from Saar on this fix.

A Bot reply that ends a match counts when its final move is saved. Going back during that move keeps the result. A tab whose final write was blocked by a newer save cannot count another game or advance a level offer. An earlier Skip or resignation dialog cannot replace the ending. In Gauntlet only an accepted resignation reports a loss. A late or repeated confirmation cannot cost another heart. The result card still waits for the move, and showing the card does not count the game a second time. Keep the same exclusions for retries and short battles.

**Replaces:** recording the completed Bot reply only after playback. [Branch and test](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/mate-hold.test.ts).

## KD-2026-12-26-KING-STYLES

**26 December 2026 · Saar (reported) · Try.** “make frost and earth more fun to play against”

Test each power against all eleven others at Focused and Fierce. Read Queen lineups separately. Keep ordinary play for powers that miss the mark at either level, for the Spirit King at all levels, and for every king at Friendly. Keep Death Touch out of this trial. Scripted games can show a habit. They cannot tell us whether players enjoy facing it.

In [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a), new Bot matches with powers and no cards try Darkness. Home describes its pawn moves where the style applies. A saved match keeps its own Bot switches. The search limits, Bot weights and legal moves stay the same.

**Replaces:** the temporary address switch in the king play trial. Earlier saves keep the previous Bot.
[Change](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/docs/RULES.md).

## KD-2026-12-26-LINEUP-PROMOTION

**26 December 2026, 16:59 · Saar, reported on the Guide’s “Last row” page · Ship.** “as an actual rule - the pawn can promote to any piece that was included in the initial 'lineup'.”

A new match uses the types from each side’s own starting lineup, once each in file order, excluding the king and pawns. Neither losses nor the pieces still on the board change that choice. If the clock expires, choose the Queen when offered, otherwise the most valuable available type by the Bot’s piece values. Friendly sees every promotion even on a capture. Morph still offers Knight or Bishop. A promoted Guard starts fresh and follows the usual Guard exclusion from Salvation.

**27 December 2026 · Saar, reported · Try online.** “in all games, promotion is to any piece from the lineup (excluding king), whether they are new pieces or original chess pieces.” This includes friends. [Reader checks](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) replace the proposed one-release delay with a check on both seats. Online activation stays on hold until a phone version can read the new rule. The live choices stay the same.

Saved matches, replays, shared games and existing Gauntlet runs keep their reading. A position without a lineup keeps the four chess choices. The [implementation on thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) leaves activation to BUILD through `TODAYS_PROMOTION`.

**Replaces:** only the promotion clause of [KD-2026-09-17-REACH](#kd-2026-09-17-reach) for new lineup matches. The Archer and Beast decisions stand.
[Change](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/docs/RULES.md).

## KD-2026-12-26-OPENING-FREEZE

**26 December 2026 · Gameplay team · Try.** Focused and Fierce hold Freeze in the opening unless the Bot must use it to prevent mate. Friendly and old saves keep their choices.

**Replaces:** unrestricted early Freeze in new solo matches. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/bot-freeze.test.ts).

## KD-2026-12-26-LIFT

**26 December 2026 · Saar, reported · Ship in the next update.** Call the card **Lift**. Use “Use Lift” for an instruction. The lesson keeps the title “Trade in the Air”.

The card swaps two friendly pieces of different types. Neither can be a pawn or a king. The swap rules stay the same. Saved games and online games keep the card ID `SkyLift` and the move tag `skylift`. Earlier decisions keep their original wording.

**Replaces:** the earlier display name in the [card list](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/rules/registry.ts).

## KD-2026-12-26-FIERCE-FINISH

**26 December 2026 · Gameplay team · Try.** Fierce uses the Focused plan to finish a won solo match. The clock, search depth and saved games keep their settings.

**Replaces:** ordinary Fierce play with a clear lead. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/bot-finish.test.ts).

## KD-2026-12-26-QUICK-MATCH-QUEEN

**26 December 2026 · Saar, reported · Try.** “Yes, after the kinder Bot”. The trial requires a Queen in a quick Bot match. KD-2026-12-27-ORDINARY-DRAW withdraws this requirement.

**Replaces:** the ordinary draw during the trial. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/new-game.test.ts).

## KD-2026-12-26-SPIRIT-OPENING

**26 December 2026 · Gameplay lead, reported · Try.** Friendly keeps the earlier plan on the teaching lineup with Mercy or Holy Light against Darkness and no cards. Each saved match keeps its own plan.

**Replaces:** the lineup adjustment in these openings. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/bot-match.test.ts).

## KD-2026-12-26-LINEUP-BOT

**26 December 2026 · Lead, reported · Try.** Saar asked for a kinder Bot. Friendly adapts to the starting lineup. With a Queen he starts carefully and can make mistakes later. The first battle, the other levels and the Gauntlet keep their plans.

**Replaces:** the later Friendly plan where the lineup switch applies. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/bot-match.test.ts).

## KD-2026-12-26-GIFT-RING

**26 December 2026 · Saar (reported by the gameplay lead) · Try.** “Yes” to Gift Ring for the first update. Launch depends on the card passing its tests and Saar approving play.

Add the card at the end of the default and full decks on [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a). It changes the chosen piece’s side in place. Freeze it and the recipient’s neighbouring pieces, including diagonals, except kings. The giver still has an ordinary move. Friendly remembers captures the gift prepares.

**Replaces:** Only the sizes of new decks, previously eleven and twenty-one. It leaves saved decks, hands and running matches alone. [Behaviour tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/rules/gift-ring.test.ts).

## KD-2026-12-26-PIXEL-ONLY

**26 December 2026 · Saar · Ship.** “let's drop the paper graphics option from the build/version. we'll just have pixel art and focus on that from now on.”

The game has one look, Pixel. Settings and the menu of a match have no “Board style” row, and no text for players names another look.
A device that chose Paper or Painted before opens in Pixel. The old choice stays stored, and nothing reads it.
If the Pixel files cannot load, the painted board still steps in, without a word. `?board=paper` and `?board=painted` stay for our tests.
The Daily Puzzles and the Gauntlet share their text with its link, without the drawn sheet, until a Pixel picture exists. The picture of a match is drawn in Pixel and stays.
“Symbols” for the pieces stays: it is an aid for reading the board, not a look. The code of Paper leaves in a later version, because the Pixel page still uses parts of it.

**Replaces:** the choice of Papercraft, Pixel or Painted in [KD-2026-12-23-PIXEL-BOARD](#kd-2026-12-23-pixel-board).
[Branch and tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/board-default.test.ts).

## KD-2026-12-26-SECOND-BATTLE

**26 December 2026 · Saar · Ship.** “go with one more small battle” The extra battle teaches Holy Light against Darkness. KD-2026-12-27-FIRST-MATCH removes it for new players. Earlier saves can resume.

**Replaces:** the direct move from the first battle to a full match during this trial. [Behaviour](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/first/path.ts).

## KD-2026-12-25-SIX-CROWNS

**26 December 2026 · Saar, reported · Ship.** “Yes, add the crowns”.

A full Bot win with king powers earns one crown per king on this device. Home and the next match follow Earth, Sky, Spirit, Frost, Flame and Shadow, skipping crowns already won and kings who cannot play with the selected cards. A player can choose another rival. Later wins give his ghost crown. The sixth crown completes the road.

The second battle still teaches Holy Light against Darkness. The first full match keeps Holy Light and introduces Earth. A new crown gives the next king the main button on the existing Pixel win page. When the Bot offers to give up, the main button says **Win now**. The Bot’s levels and playing styles stay as they were. Easier play after two losses remains off pending review.

**Replaces:** the first full rival in [SECOND-BATTLE](#kd-2026-12-26-second-battle) and [TRY-SHADOW](#kd-2026-12-23-try-shadow), and the offer on a crown win in [ONE-STEP](#kd-2026-12-24-one-step) and [MATCH-END](#kd-2026-12-23-match-end).

See the [earlier rules for king powers][powers]. [Road tests](../../src/interface/play/crowns/road.test.ts) and [result actions](../../src/interface/play/crown-wiring.test.ts).

## KD-2026-12-25-LINEUP

**25 December 2026 · Saar · Ship.** “let's call these "lineups" (the term "lineup") as the 'official' term for the first rank arrangement.”

A lineup is the king and seven pieces on the first rank, in their order. Players read this word wherever the game means that set: a new match, a rematch, a friend's match, your own order and the shared picture.
“First row” stays the word for the place on the board, as in “return a lost piece to your first row”. “Your whole army” stays for all your pieces, with the pawns.
Saved games, links and code keep their names (`army`, `backRank`, `arrangement`), so old saves and links still open. Dated studies keep the words of their day. No rule changes.

**Replaces:** army, back rank, first row, first rank sorting and starting arrangement as names for this set.
[Rules with the new word](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/docs/RULES.md).

## KD-2026-12-25-NO-LIVES

**25 December 2026 · Saar · Ship.** “i don't like players having "lives" for puzzles.”

This covers the Daily Puzzles. Learn and the exercises never had hearts. The Gauntlet has real battles and keeps its own.
A wrong move goes back, the game says why, and players try as often as they like. Nothing counts it, and no screen shows it during the set.
Every solved puzzle gets the same gold seal. The result and the shared picture add “First try” where it is true. The shared text has a star there, and a tick for every other solved puzzle.

The save on the device keeps its number of hearts, because the version before refuses a day without it. New days write 2, and nothing reads it. No account or server stores it.

**Replaces:** the two hearts, the teal seal and the result tiles “Puzzles”, “First try” and “Hearts” of the [Daily](../specs/daily-puzzles/issues/01-three-puzzle-daily.md).
[Branch and tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/puzzles/daily.test.ts).

## KD-2026-12-26-WAY-OUT

**26 December 2026 · Gameplay lead, reported · Try.** The brief asks for “the last one where the player still had a real chance” in a lost full Bot match. No direct wording from Saar on the test limits was recorded.

Before checkmate, look only when the player starts two turns in a row at least six points behind, rounded to whole pawns. Let the player continue if a legal action can close that gap below six points or the search still sees a chance. After a confirmed loss the material test is unnecessary. Work back to the last turn where the coach gave another move at least 40% and the played turn less. This is a search estimate. Give one specific reason or stay silent. Count a free mark and its move as one turn. Offer at most once, never against a person.

**Replaces:** Nothing. This [helper and its tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/way-out.test.ts) leave the page, the rules and [the existing loss review](#kd-2026-12-25-costly-turn) unchanged.

## KD-2026-12-25-COSTLY-TURN

**25 December 2026 · Saar, reported · Ship.** After a loss against the Bot, the game can show the turn that cost the match, and the player can go on from there.

The result has the button “Show my mistake” when the search finds one clear turn. The board shows that turn and one sentence says what it cost. The gold button names that turn, for example “Retry move 12”, and starts a new match just before it. This second try changes no score, no level and no record. Matches against a person and puzzles do not have it. [Implementation](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/turning-point/moment.ts). **Replaces:** nothing.

## KD-2026-12-25-GUEST-LINKS

**25 December 2026 · Saar, reported · Ship.** Asked whether invite links should let guests in without the switch in Settings, he said “Yes, let guests in”.

An open link takes one guest, whoever opens it first. The switch is gone. A named invitation stays with its account, and a host whose challenge setting is `nobody` or `follows` still refuses guests. The server switch `guest_access.join_enabled` still decides whether a site takes guests at all; it stays off on the live site until its own decision. [Rules](../specs/guest-friend-links/spec.md). [Implementation](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/people/guest.ts). **Replaces:** the switch in Settings that a host had to turn on for each open link.

## KD-2026-12-25-ICE-WALL

**25 December 2026 · Lead, from the framework · Ship.** The Frost king has Ice Wall once a match, not twice. Asked about Mercy and Ice Wall, Saar said these questions “shouldn't need my decision. they should be based on the work we do in the gameplay framework” (reported).

The Ice Wall card does not change: it already works once. A match, a save or a Gauntlet run that began before keeps two walls to its end (`POWERS_OCTOBER`). A Gauntlet link starts a new run, so it plays today's powers. [Implementation](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/rules/readings.ts). **Replaces:** the two uses of [KD-2026-10-02-POWERS](#kd-2026-10-02-powers).

The follow-up keeps the single Ice Wall.

## KD-2026-12-24-QUICK-TURNS

**24 December 2026 · Saar, reported · Ship.** Asked whether he wants a mode with a fixed time for each turn, he said “yes. for launch”. The team chose 30 and 15 seconds, and what happens at zero: the move on the board is played, and a player with no move there loses on time.

This covers Bot matches in this version. It adds a choice beside the whole-match clock and changes no rule of the game and nothing in the Bot. Friend games have no such clock. [Implementation](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/time-up.ts). **Replaces:** nothing; Off stays the default.

## KD-2026-12-24-BEGINNER-BOT

**24 December 2026 · Lead, reported · Try.** “A first battle you can lose, and a Bot that is kind with cards.” It changes the Friendly Bot of the website in new matches. Focused, Fierce, the Gauntlet and all rules stay as they are.

Each change is a named switch in `src/interface/play/bot-switch.ts`. A match keeps the switches that it began with, in its save. So a match from before this change goes on with the Bot it had.

- **`battle`:** In a short battle he is Focused on 70% of his turns, on 80% in The Open Gate and on all turns in At the Door. Ten points behind he is Focused on every turn, and twelve points behind he makes no slip. From his turn 16 he drives the king from a lead of two points. From turn 26 he offers his crown from two points behind. The start positions do not change.
- **`easy`:** With the first army he is Focused for two turns. After that, on 60% of his quiet turns, a slip of his may cost more than before, up to a Rook. With powers and no cards it is 15% of his turns. So about once in a match he overlooks a Rook, a Beast or a smaller piece. He still looks closely at every take-back and every attack on his Queen, and a plain capture never awaits the piece that he moves. A dealt army of pieces needed no change.
- **`hold`:** He plays one card in a match and keeps the others in his hand, unless he has no other move. Off: see **Played by test players** below.

Two scripted beginners measured it on the page's own Bot path. The range is 95%.

| Won by the beginners | Before | Now | Goal |
|---|---|---|---|
| Strike First, the Beast opens | 93% (91 to 94) | 81% (78 to 84) | 60 to 80% |
| Strike First, the Archer shoots the bishop | 88% (86 to 91) | 76% (73 to 79) | 60 to 80% |
| Strike First, the Archer shoots the knight | 77% (74 to 80) | 65% (61 to 68) | 60 to 80% |
| The Open Gate | 90% (87 to 93) | 78% (75 to 81) | 60 to 80% |
| At the Door | 96% (93 to 97) | 80% (77 to 82) | 60 to 80% |
| First full match | 18% (15 to 20) | 36% (32 to 39) | 30 to 40% |
| Match with powers | 30% (26 to 35) | 37% (33 to 42) | 30 to 40% |
| Match with powers and cards | 25% (22 to 29) | 38% (34 to 43) | 30 to 40% |
| Match with cards only | 29% (25 to 34) | 37% (33 to 42) | 30 to 40% |

The last two rows were measured with `hold`. It is off, so those two matches stay as in the column **Before**.

- **Take-backs:** In the first match he takes back a lost piece in 69% of cases, 76% before, and a lost Queen in 62 of 65. In the other three he had a better move, the same as before.
- **Cards:** The goal is that a card match is not lost more often than the same match without cards. With cards only the scripts now lose 52%, from 66%. The same dealt armies without cards: 54%. With powers and cards they lose 54%, from 71%. Powers without cards: 61%. The number of his cards counts, not a few strong ones. With two cards, or without Strike, Mimic, Sky Lift, Hop and Firewall, the players lost a match with cards only about as often as before.
- **Tried and dropped:** A Friendly who “looks away” on 40% of his turns gave 33%. But he took back only 60% of lost pieces, and the test players felt it as a gift. A Bot who overlooks a mate in one made matches with powers endless.
- **Draws and matches without an end:** 1 to 3% of battles, from 4 to 14%. In card matches they rise from 4% to 7 to 10%.
- **Length:** The median battle lasts 14 to 16 turns. A lost battle lasts 26 to 32, because the Bot starts behind.
- **Played by test players:** On 25 December, six software players, each in the part of a different person, played the battle, the first match and a match with powers and cards on a phone page. They saw only the screen.
  - **Battle:** all six won. "Play again" 7 to 9 of 10. Three wrote that his first loss is served to them.
  - **First match:** the four careful players won, the two careless ones were mated. "Play again" 5 to 7. Of 16 pieces that they won for nothing, 11 were already attacked a turn before; players read that as a present. Of his 13 costly slips, 5 came when he was already six points behind, and none in the match of the weakest player.
  - **`hold` stays off:** three of the four who met it wrote about the three cards that he never played, even when he gave up. Two players met both Bots, without being told: both preferred the one who plays his hand. The marks alone do not decide: "play again" was 7.5 with `hold` and 7.0 without it, four matches each.
- **Limit:** Scripts and software players are not people. Test it with beginners before **Ship**.

**Replaces:** Friendly in every turn of [the first battle](#kd-2026-12-23-first-battle), and one Friendly for all matches in [the match end](#kd-2026-12-23-match-end). The crown offer of that entry stays for full matches.
[Branch and tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/bot-match.test.ts).

## KD-2026-12-23-MATCH-END

**23 December 2026 · Saar · Ship.** Asked whether a clearly beaten Bot may end the match, he chose “Yes, he offers you his crown”. He also approved the launch plan with an easier Friendly. Focused and Fierce keep their strength, and the rules of the game do not change.

This covers ordinary Bot matches on the website. The Gauntlet, the match server and the plugin keep their Bot.

**New words since 26 December 2026.** The team made this change for the first update after the launch, and Saar has not judged it yet. The Bot now “offers to give up” and says “You have earned this win.”, because no crown is kept after such a match. Accepting still wins the match. His first words, “You have earned my crown.”, stay in the code for a crown that a player really wins and keeps (`winsCrown` in `src/interface/crown/offer.ts`). Nothing sets that option yet.

- **Crown offer:** On his tenth turn or later, the Bot offers his crown after four turns in a row at least six points behind. His search must also see him eight points behind. The player needs a Queen, Rook or Pawn, and the Bot must have no mate, draw or won piece at hand. After “Play on” he waits ten turns.
- **Finish:** Five points ahead, Friendly and Focused search up to six plies and drive the king to the edge. On a slow phone, both now make the same human choice as on a fast one. Fierce and Sovereign Boss choose the same moves as before.
- **Friendly:** He overlooks more of his own captures and more often plays a second-best move. A slip costs less than a Rook and never puts a piece where a plain capture takes it. He always takes back and always sees an attack on his Queen.

Scripted players on the first army measured it, 300 matches per row. The newcomer script overlooks some replies.

| Player against Friendly | Won before | Won by mate now | Won now, accepted offers included | Median turns before | Median turns now, offers accepted |
|---|---|---|---|---|---|
| Greedy script | 0% | 2% | 3% | 24 | 21 |
| Newcomer script | 0% | 5% | 17% | 30 | 26 |
| Careful script | 1% | 27% | 50% | 32 | 30 |
| Two-ply club player | 87% | 98% | 99% | 57 | 20 |

- **Missed target:** Greedy stays below its 25 to 40%. The careful script beats it 95 to 4, so one level cannot meet both targets.
- **Finish:** Once six points ahead for good, Friendly mates the greedy script in 6 turns at the median and 12 at the 90th percentile, from 15 and 27. Focused needs 8 and 14, from 15 and 27.
- **Offers given away:** When the player went on, Friendly still won or drew 4 of 289 matches against the club player, and Focused 2 of 118. The weak scripts often fail to finish: careful missed the win in 71 of 140.

**Replaces:** Friendly’s web choices under [the perception dial](../specs/perception-skill-dial/spec.md), and matches that end only by mate, draw, time or resignation.
[Branch and tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/yield.test.ts).

## KD-2026-12-23-FIRST-BATTLE

**23 December 2026 · Saar, reported · Ship.** *A second battle follows since [KD-2026-12-26-SECOND-BATTLE](#kd-2026-12-26-second-battle).* A new player gets one short battle after the first two exercises, then full matches. There is no ladder of six kings. **Replaces:** the third exercise in that path. It stays in Learn. The team made the choices below.

- **Path:** Play opens Capture the Queen, then Capture three pieces, then the battle “Strike First”. Skip in an exercise opens the battle. Skip in the battle opens a full match, and nothing counts.
- **Battle:** It always uses Friendly, and the player is White. The player's own level, side and options do not change. The result counts in the score against the Shadow King.
- **Crown:** In a battle the Bot holds his crown back until his turn 14. An accepted crown is a win for the player.
- **After it:** A win leads to the whole army. A loss or a draw starts the same battle again. “New battle” after a win gives another start position.
- **Returning player:** Play gives him what it gave before. “Short battle” in New game opens the battle.

[Implementation](https://github.com/SaarShai/king-down-chess/commit/9d2912d6ac09adb8a02aade26341539799f4d503).

## KD-2026-12-23-MEMORY

**23 December 2026 · Saar, reported by the lead · Ship.** “yes, build the shadow king's memory”

After a Bot match, the result shows your wins and the opposing king’s wins on this device.
Each king keeps one score across both colours. Draws leave the two numbers unchanged.
When no match waits, Home recalls the last counted result in one line below Play.

Checkmate, time loss, draws and resignations after your first completed turn count once.
Online games, puzzles, practice, teaching positions, the Gauntlet and piece trials stay out.
The record stays separate from accounts and saved games.

**Replaces:** showing only the individual match result and leaving Home without a record of it.
[Branch and tests](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/rivals.test.ts).

## KD-2026-12-23-PIXEL-BOARD

**23 December 2026 · Saar, reported by the lead · Ship.** “bring it all over. let's have the option to toggle (a picker) between paper and pixel art in the settings.”

Settings offers Paper, Pixel and Painted on Home and during a match. Paper remains the default.
Paper and Pixel share the stone board, lights, shadows, camera, marks and controls. Changing figures keeps the position, selection and staged move.
A switch to or from Painted waits for the next match. The menu says when it applies.
Saved `pixel` choices use the new board. If WebGL2 fails, Pixel keeps its figures on the flat board.
The choice affects presentation only. Game rules, balance and saved moves stay the same.

**Replaces:** the separate table in [the Pixel trial](#kd-2026-12-22-pixel) and the Home-only choice of board.
It reopens [the renderer](#kd-2026-12-13-paper) for shared use. The approved Paper figures stay unchanged.
See the [shared board](https://github.com/SaarShai/king-down-chess/commit/3ef13e57b84d3f6275f2f12b23ce7cba26607341) and [picker](https://github.com/SaarShai/king-down-chess/commit/603b4db5c8b32bb59df6f01aa8ced7c507943915).

## KD-2026-12-23-DAILY

**23 December 2026 · Saar, reported · Ship · owner's decision.** “daily puzzles - yes to your suggestion.”

Everyone gets the same three puzzles and share number for a given local date, starting on 30 November 2026.
At midnight the next set opens. A board already in play keeps its number until the player finishes or leaves.
The lead clarified that finishing without leaving the board still credits the original date, even after midnight.
Earlier sets keep their progress. Playing through that list never changes the streak.

**Replaces:** the unfinished set that waited indefinitely and the UTC rule in [PR 495](https://github.com/SaarShai/king-down-chess/pull/495).
[Calendar and tests](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a/src/puzzles) · [Daily spec](../specs/daily-puzzles/issues/01-three-puzzle-daily.md).

## KD-2026-12-23-KEEP-SEATS

**23 December 2026 · Lead, reported · Try.** “Keep the king who stands there. If his powers do not allow it, choose another and say why.”
**Replaces:** the unseen random Bot choice when a player adds powers to a fresh setup.
The host keeps the Black seat in the Friend preview. Players can still choose the same king for both sides.
The trial changes local setup choices only. [Branch and test](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/rival/setup.test.ts).

## KD-2026-12-24-ONE-STEP

**24 December 2026 · Lead, reported · Try.** Asked whether king powers should come first and cards one match later, Saar said “Yes, add it” (reported by the lead).
The result offers king powers first, then cards after a finished match with powers. Each offer keeps the army just played and the rival of [KD-2026-12-23-TRY-SHADOW](#kd-2026-12-23-try-shadow). The first line of the match says what is new.
**Replaces:** the one offer of powers and cards together, which one press ended. Now the match that starts ends its offer. A player who loses sees the next puzzle first for three games, then king powers.
No rule, Bot or New Game choice changes. [Branch and test](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/progress.test.ts).

## KD-2026-12-23-TRY-SHADOW

**23 December 2026 · Lead, reported · Try.** “Take the Shadow King as the enemy in the first match from "Try powers & cards".”
The result offers use the existing Black seat preset, Shadow with Darkness. **Replaces:** a fresh random king only for this offer.
New Game and custom choices stay intact. [Branch and test](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/rival/draft.test.ts).

## KD-2026-12-22-PIXEL

[KD-2026-12-23-PIXEL-BOARD](#kd-2026-12-23-pixel-board) replaces the trial's board and picker. The approvals for the drawings still apply.

**22 December 2026 · Saar · Try** — “Build the switch”, then “Open the pull request”.

Board style on the web gets a third choice, Pixel, beside Papercraft and Painted. Papercraft stays the default, so a player who does not change the setting sees no difference. Pixel changes the board, New game, the Field Guide, Learn, Daily puzzles and the Gauntlet. The Home picture, account pictures, cards and power emblems stay as they are. No game rule changes. Saar approved the figures (“Approve all 14”), the attacks (“approved!”) and the Ogre's push (“Approve the push”; “push should be open hands, as opposed to attack which should be fists”).

**Replaces:** the two-way choice of Papercraft or Painted. It takes up the pixel art proposal that [KD-2026-12-13-PAPER](#kd-2026-12-13-paper) left room for. The parked Papercraft work stays parked. Implementation: [commit 51d21741f](https://github.com/SaarShai/king-down-chess/commit/51d21741f9b7dd7ed679f6735ecaee50150a768c).

## KD-2026-12-22-FIRST-ARMY

**22 December 2026 · Saar · Ship.** “Build all of them.” This accepts mockup W1a of the screen review of [PR 549](https://github.com/SaarShai/king-down-chess/pull/549). On the website, the first Bot game of a new player uses the back rank QRNAKBBS, so it holds the Archer and the Beast from the opening lesson on Home. A player is new when this device has no started game, no saved game and no online game. **Replaces:** the random draw for that one game. Later new games, changed pools and online games still draw, and the pool does not change. A rematch keeps its army. See `firstArmy` in `src/interface/play/new-game.ts` and its test.

## KD-2026-12-19-FRIEND-FIRST

**19 December 2026 · Saar · Ship.** “Go ahead and ship both fixes directly.” This implements [the invitation decision](#kd-2026-12-02-invite) in Play a person. The host plays Black for a named invitation, a return invitation or a link. The invited friend plays White. **Replaces:** the random colour choice on these three paths. Guest access stays unchanged. See [the invitation tests](https://github.com/SaarShai/king-down-chess/blob/f08ebda3d6cf7edba4a6b7e5022bdf58c5075308/src/interface/people/host/online.test.ts) and [the queue](../QUEUE.md#next).

## KD-2026-12-13-HINTS

**13 December 2026, 05:48 London · Saar via CEOE · Ship (park)** — “let's park hints altogether. i don't know when this feature was added but pause it and put it on the backburner.”

Players see no hints or clues. The Learn campaign has no Hint button and its end screen counts no hints. In the Try King Down studies, Start has no Hint or Show me in its challenges, its card game or its opening, and Week one and Week two have no Get a clue. The code stays: `HINTS_ON` in `src/interface/learn/controller.ts` and `KD_HINTS` in each study page bring hints back unchanged, and a link with `hints=on` shows them for checks. The wrong-move nudges after a mistake (for example “Another way? That step left you open. Try a shot instead.”), the first-time tips and the rule help stay; they explain a mistake or a control and suggest no move.

**Replaces:** the Learn hints of [PR 497](https://github.com/SaarShai/king-down-chess/pull/497) and the Hint and clue buttons of the play-tested studies. The game screen has had no Hint since 9 October 2026 (“No Hint. The Hint button goes from the game screen.”, [02a-no-hint](../specs/web-redesign/issues/02a-no-hint.md)). Reopen through [HINTS](../QUEUE.md#parked-or-retired). Implementation: [park/hints](https://github.com/SaarShai/king-down-chess/tree/park/hints).

## KD-2026-12-13-PAPER

[KD-2026-12-23-PIXEL-BOARD](#kd-2026-12-23-pixel-board) reopens work on the renderer for both figure styles. The illustrated pieces remain parked.

**13 December 2026, 05:48 London · Saar via CEOE · Ship (park)** — “yeah, i was worried about that. let's take the paper engine and park it”, replying to the play-test finding that the illustrated pieces are hard to tell apart. At 05:51 Saar clarified, as reported by CEOE, that “paper engine” means both the current illustrated art and the way pieces and boards are rendered (the Papercraft renderer).

No new work on the illustrated piece and board art or on the Papercraft renderer. Players keep seeing both exactly as now; nothing is deleted. This leaves room for the pixel art project to propose a new way to draw and render pieces and boards.

**Replaces:** the open Papercraft polish work that followed [PR 492](https://github.com/SaarShai/king-down-chess/pull/492) and [PR 520](https://github.com/SaarShai/king-down-chess/pull/520). See [PAPER-ART](../QUEUE.md#parked-or-retired) and [PAPER-RENDER](../QUEUE.md#in-progress).

## KD-2026-12-13-EDGES

**13 December 2026, 05:36 London · Saar via CEOE · Ship** — “ok”

Keep the October rulings. Freeze and Ice Wall marks follow their piece through legal swaps and pushes. In Classic, a free action that holds the turn keeps en passant open for the following move. No power may leave a pawn on either back rank. A pawn that reaches the far rank by a promoting move becomes another piece immediately.

**Replaces:** the provisional status of these rulings in KD-2026-11-22-READING, not the existing behaviour. [Marks and en passant](https://github.com/SaarShai/king-down-chess/blob/931b9921e/src/rules/engine.ts#L1303-L1344) · [pawn landing and promotion](https://github.com/SaarShai/king-down-chess/blob/931b9921e/src/rules/engine.ts#L1709-L1806).

## KD-2026-12-13-PHASE

**13 December 2026, 05:36 London · Saar via CEOE · Ship the evaluation method** — “ok”

Judge a piece by its strongest phase: opening, middle or end. Record how its activity compares with other pieces in the same phase separately (criterion 4b). That comparison does not decide whether the piece has a role.

**Replaces:** the open choice between criteria 4 and 4b in KD-2026-10-03-CRITERIA. Keep the other criteria. [Separate phase measures](https://github.com/SaarShai/king-down-chess/blob/931b9921e/tools/piece-activity.ts#L223-L226).

## KD-2026-12-13-LESSON

**13 December 2026, 05:36 London · Saar via CEOE · Ship intent** — “ok”

Three Seals is the first lesson. This chooses the order only. It does not mean the lesson is built, tested or released.

**Replaces:** the open choice of first lesson in the [earlier Learn question](https://github.com/SaarShai/king-down-chess/blob/931b9921e/docs/QUEUE.md#L27). Whether players learn when to stop remains open.

## KD-2026-12-12-BEAST-03

**1 · 12 December 2026, 12:38 London · Saar · Ship** — “cap at 3”

- **Scope:** Count the first capture. The same Beast may stop after one, two or three captures if its king is safe. A second action in the turn does not restart the count. Control and Mirror follow the limit too.
- **Replaces:** Unlimited continuation in [the previous Beast rule](https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/RULES.md#3-pieces). This does not change how many Beasts can start in an army. Keep older games and the 2017 and 2021 presets playable with unlimited chains.
- **Implementation:** [king-down-chess#522](https://github.com/SaarShai/king-down-chess/pull/522) merged at [feaaec583](https://github.com/SaarShai/king-down-chess/commit/feaaec583e20541e277bd3cf0a789959bca1c5bc). [Decision text](https://github.com/SaarShai/king-down-chess/blob/feaaec583/docs/RULES.md#6-decisions-2026-09-13-chosen-for-balance-and-fun) · [legal stops, search and borrowed moves](https://github.com/SaarShai/king-down-chess/blob/feaaec583/src/rules/beast-cap.test.ts).
- **Basis:** Saar chose the limit. This entry makes no measured balance or player-testing claim.

## KD-2026-09-13-BOARD

**13 September 2026 · Design record · Ship.** Keep opposite-colour bishops, legal king safety on a swap, Archer check, normal draw limits and a Guard that blocks but cannot capture. One Guard per army. Archer and Beast step one square in any direction. **Replaces:** narrower movement and the proposed one-capture Guard. No personal attribution established. [Original decisions 1–9 and 11][origin].

## KD-2026-09-14-OPENING

**13–14 September 2026 · Design record · Try, then decline.** Test Black moving twice on the first turn as compensation. Keep one opening turn each. **Replaces:** the pending compensation proposal, not the standard opening. [Original decisions 12 and 14][origin].

## KD-2026-09-14-PALADIN

**13–14 September 2026 · Design record · Ship.** Preserve the Paladin after a pawn capture. No two-step Maester buff. **Replaces:** removing the Paladin after every capture. [Original decisions 10 and 15][origin].

## KD-2026-09-17-REACH

**17 September 2026 · Design record · Ship.** Add forward diagonal shots to the Archer, allow the Beast to capture straight ahead, and promote only to queen, rook, bishop or knight. **Replaces:** the seven-direction Beast, earlier Archer shot pattern and wider promotion set. [Original decisions 3, 13, 16 and 17][origin]. Archer revised again below.

## KD-2026-09-24-POOL

**24 September 2026 · Design record · Ship.** Use the pushing Ogre and omit the Paladin from the random pool. **Replaces:** the previous draw pool, not the Paladin’s movement rule. [Original decision 18][origin]. Superseded on 9 October.

## KD-2026-10-02-POWERS

**2–4 October 2026 · Saar, reported · Ship.** “you may change any rules to be the official rules.” Use the balanced power readings in place of the printed counts. Holy Light: “Yes, keep shelters (Recommended)” (reported, original exchange unavailable). Mercy: “2. mercy - yes.” Darkness: “1. B” selected the longer king step. **Replaces:** the provisional printed readings and the tested full shelter, not a general approval of every edge case. [Power record][powers].

## KD-2026-10-03-CRITERIA

**3 October 2026 · Saar, reported · Ship the evaluation method.** “criteria - adopt.” Use the six piece tests. **Replaces:** judging a piece by price alone. The separate cross-piece phase measure was settled later in [KD-2026-12-13-PHASE](#kd-2026-12-13-phase). [Criteria at the audited revision](https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/research/piece-balance-criteria-2026-10-03.md).

## KD-2026-10-04-ARMY

**4 October 2026 · Saar, reported · Ship.** “one beast per army - that should always be the case”. **Replaces:** starts with two Beasts. The later return ruling limits this to setup. [Army record][origin].

## KD-2026-10-06-CARDS

**4–7 October 2026 · Saar, reported · Try.** “cards - let's add all and test variations for whatever might not work in our version or might be overpowered”. Test alternate readings, including rare Rage and Spawn variants. **Replaces:** the narrower experiment list, not the released deck. [Card record][cards].

## KD-2026-10-09-ARCHER

**5–9 October 2026 · Saar, reported · Ship.** “option B” held the over-a-piece proposal. “merge far2” chose the six shots at distance two. **Replaces:** KD-2026-09-17-REACH for the Archer only. [Original decisions 19–20][origin] · [implementation][oct9].

## KD-2026-10-09-GUARD

**9 October 2026 · Saar, reported · Ship.** “approve start next to a king, wherever the king is positioned in the randomized arrangement”. **Replaces:** unrestricted Guard placement. [Original decision 21][origin] · [implementation][oct9].

## KD-2026-10-09-DROP

**4–9 October 2026 · Saar, reported · Try.** “guard - do the testing”. Test reserve entry separately. **Replaces:** no shipped rule; the placement choice still stands. [Original decisions 9 and 22][origin].

## KD-2026-10-09-ROSTER

**9 October 2026 · Saar, reported · Ship.** “paladin - add the approved version to the random pool. we might tweak its rules later to reduce white's advantage.” Keep the Ogre. “go with T2 for death touch” extends the attack two squares forward or back only. **Replaces:** KD-2026-09-24-POOL and adjacent-only Death Touch. [Original decisions 23–24][origin] · [implementation][oct9].

## KD-2026-10-09-RETURNS

**9 October 2026 · Saar, reported · Ship the return exception.** “allow it” covers a second Beast through a return. “morph can definitely make a guard. second guard - not yet.” concerned the experimental Morph, not the released pawn-only card. **Replaces:** the all-game reading of KD-2026-10-04-ARMY. [Original decision 25][origin].

## KD-2026-10-11-DEAL

**9–11 October 2026 · Saar, reported · Ship.** “yes. 4 cards.” “19. a” limits combined play to five always-on powers. “20. yes” covers the 21-card catalogue and “21. yes” the matching visible hands. **Replaces:** larger hands and combining a hand with a spendable power. [Card record][cards].

## KD-2026-10-25-NAMES

**15–25 October 2026 · Saar, reported · Ship.** “names with no letter ('Mirror', 'Morph')” and “change vault to hop”. **Replaces:** the technical labels in player text, not the saved IDs. [Card record][cards].

## KD-2026-10-29-ENTRIES

**28–29 October 2026 · Saar, reported · Ship.** Reduce the launch menu. **Replaces:** exposing every experimental feature by default; keep old data readers. [Parked features and ticket at the audited revision](https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/PARKED.md).

## KD-2026-11-16-KINGS

**16 November 2026 · Saar, reported · Ship.** “change 'Stratus' to 'Sky' EVERYWHERE” and “change 'Mud' to 'Earth' EVERYWHERE”. **Replaces:** displayed king names, not internal IDs. [Implementation](https://github.com/SaarShai/king-down-chess/commit/08369fd0f).

## KD-2026-11-22-READING

**22 November 2026 · Saar · Ship.** “Yes, one reading”. Use the same effects for powers and cards where shared. **Replaces:** parallel official interpretations. [Card record][cards]. Saar separately confirmed mark movement, en passant after a free action and pawn landing in [KD-2026-12-13-EDGES](#kd-2026-12-13-edges).

## KD-2026-11-22-DRAWS

**22 November 2026 · Saar, reported · Ship.** Draw by material only when no possible mate remains. Count a pawn moved by another piece when resetting the clock. **Replaces:** a material count that overlooked blocking pieces. [Material check](https://github.com/SaarShai/king-down-chess/commit/e12313bc9) · [pawn swap correction](https://github.com/SaarShai/king-down-chess/commit/67cddaf37).

## KD-2026-11-29-DEFAULTS

**29 November 2026 · Saar · Ship.** “"Default first game (Pieces only)" - yes, keep.” “cards - please reduce the number of cards to the cards with the powers/rules that we ran tests (e.g. balance tests) for.” The team chose the interval screen that yielded eleven. **Replaces:** selecting the full catalogue by default, not the four-card hand. [Default deck](https://github.com/SaarShai/king-down-chess/commit/3c2349bd0).

## KD-2026-12-02-INVITE

**2 December 2026 · Saar · Ship intent.** “go with invited friend goes first (and is white by default.” **Replaces:** the random-colour intent for invited games. [The invitation path](https://github.com/SaarShai/king-down-chess/pull/499) is a baseline, not proof of activation. See INVITE in [the queue](../QUEUE.md).

## KD-2026-12-04-DISCOVERY

**4 December 2026 · Saar · Try.** “add that Discovery Fun metric (Skill Slope + "Aha!" Rate + Game-1 Friendliness)”. **Replaces:** no rule or release test. Measure separately from strength. [Research baseline](https://github.com/SaarShai/king-down-chess/pull/507).

## KD-2026-12-06-MODES

**6 December 2026 · Saar · Ship Speed Play, park Gauntlet.** “gaultlet - not ready at all. speed play - let's ship with it.” **Replaces:** exposing both in the next version. [Release baseline](https://github.com/SaarShai/king-down-chess/pull/519).

## KD-2026-12-06-COACH

**6 December 2026 · Saar · Ship intent.** “Accept v2” for What If. **Replaces:** the earlier coach candidate, not the need to check teaching quality. [Implementation](https://github.com/SaarShai/king-down-chess/pull/518).

[origin]: https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/RULES.md#6-decisions-2026-09-13-chosen-for-balance-and-fun
[powers]: https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/RULES.md#4-kings-powers-mode-all-twelve-built-the-balanced-readings-are-the-official-rules
[cards]: https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/RULES.md#5-cards-card-mode-and-lab-cards
[oct9]: https://github.com/SaarShai/king-down-chess/commit/4cd82d27e
