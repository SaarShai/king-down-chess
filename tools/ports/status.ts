import { ONLINE_PROMOTION } from '../../src/rules/readings';
import { READS } from '../../src/match/readers';

console.log(`King Down | Last reported 27 December 2026, 07:47 Zurich
Offline snapshot. A missing reader number means four promotion choices online.

Where         Release         Source       What players get
Web           10 Dec          68bc3f9e8    engine 58446b78, no reader number
Server        Unverified      unknown      match workers pinned per game
iPhone        1.0 (8)         f346e832e*   App Store, no reader number
iPhone        1.1 (9)         0b2db271b    TestFlight only, no reader number
ChatGPT       Shared server   unknown      compact board, listing unverified
Muse          Shared server   unknown      text only, access unverified
* Closest known source for build 8. The next iPhone build is on hold.

This branch (local)   reader ${READS}   online promotion ${ONLINE_PROMOTION}
Before release        database 0038 then 0039, then web and server
Lineup promotion      keep off until a reading iPhone app ships and both seats declare support
Sources               ports/README.md and ios/release-log.md`);
