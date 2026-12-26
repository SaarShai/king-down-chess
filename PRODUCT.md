# King Down

<!-- impeccable:product-schema 1 -->

## Platform

web

## Players

A first-time player needs to make a useful move and understand what it does. A returning player needs the right board and the last move. A friend needs to know who plays first. These priorities are design assumptions for this trial. We have no new human session data.

## The game

King Down adds six pieces to chess. The Archer can shoot without moving. The Beast can capture up to three pieces. Players can add a king power, a hand of four cards or both. They can play a Bot or invite a friend. See docs/RULES.md:3–34,41–59.

A move stays reversible until the player ends the turn or sends it. A Beast chain may stop only on a legal square. Keep the board in place. Keep every available card in reach. See src/interface/play/turn.ts:14–104.

## Journeys

- Try a move. See the result. Undo or commit.
- Play with the usual rules, or choose the Bot level, clock, kings and cards.
- Invite a friend, accept a game and recover a turn after a break.
- Learn a piece. Practice a move. Return to the same lesson. Open Guide during play.
- Review a finish, share a result or play again.

## Boundaries

Keep current saved games, online rules, board art, both renderer options and the game engine. Keep the guest switch and all parked modes. Add no hints. See docs/gameplay/DECISIONS.md:7–25,45–50. Keep the offline installation below 5 MB. See vite.config.ts:133–134.

Support touch, keyboard, zoom, reduced motion, no sound, short screens and safe insets. Use the existing TypeScript and Vite app. This is a local trial.
