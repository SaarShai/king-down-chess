/**
 * Repaired finding guard-shove: an Ogre shove and a design push moved a guard, own or enemy, onto a
 * capital square under guardNoCapital and onto its own second rank under guardNoSecondRank. The repair:
 * the shove loop and the design push ask guardMayLand for the displaced piece (src/rules/engine.ts,
 * src/rules/design.ts), as Curse, Firewall B, Earth Quake and the maester swap do. Each case: the move
 * is not legal with its key on (a control case stays legal), is legal with the key off, and the oracle
 * of cons.rule-gate (gateReason) names the landing of a displaced guard.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { gateReason } from '../oracles';
import { findLegal, type Move, type MoveJson, type Rules } from '../types';

const CASES: { name: string; lan: string; fen: string; rules: Partial<Rules>; key: 'guardNoCapital' | 'guardNoSecondRank'; move: MoveJson; banned: boolean }[] = [
  {
    "name": "an ogre pushes its own guard into the capital",
    "lan": "Ob4>c4-d4",
    "fen": "4k3/8/8/8/1OG5/8/8/4K3 w - - 0 1",
    "rules": {
      "guardNoCapital": true,
      "ogreMode": "push"
    },
    "key": "guardNoCapital",
    "move": {
      "captures": [],
      "from": 25,
      "to": 26,
      "shove": {
        "from": 26,
        "to": 27
      }
    },
    "banned": true
  },
  {
    "name": "an ogre repels an enemy guard into the capital",
    "lan": "Ob4>c4-d4",
    "fen": "4k3/8/8/8/1Og5/8/8/4K3 w - - 0 1",
    "rules": {
      "guardNoCapital": true,
      "ogreMode": "repel"
    },
    "key": "guardNoCapital",
    "move": {
      "captures": [],
      "from": 25,
      "to": 25,
      "shove": {
        "from": 26,
        "to": 27
      }
    },
    "banned": true
  },
  {
    "name": "an ogre pushes its own spent guard into the capital",
    "lan": "Ob4>c4-d4",
    "fen": "4k3/8/8/8/1OH5/8/8/4K3 w - - 0 1",
    "rules": {
      "guardNoCapital": true,
      "ogreMode": "push",
      "guardCaptureLimit": 1
    },
    "key": "guardNoCapital",
    "move": {
      "captures": [],
      "from": 25,
      "to": 26,
      "shove": {
        "from": 26,
        "to": 27
      }
    },
    "banned": true
  },
  {
    "name": "an ogre pushes its own guard onto its second rank",
    "lan": "Oc4>c3-c2",
    "fen": "4k3/8/8/8/2O5/2G5/8/4K3 w - - 0 1",
    "rules": {
      "guardNoSecondRank": true,
      "ogreMode": "push"
    },
    "key": "guardNoSecondRank",
    "move": {
      "captures": [],
      "from": 26,
      "to": 18,
      "shove": {
        "from": 18,
        "to": 10
      }
    },
    "banned": true
  },
  {
    "name": "an ogre repels an enemy guard onto its (Black's) second rank",
    "lan": "Oc5>c6-c7",
    "fen": "4k3/8/2g5/2O5/8/8/8/4K3 w - - 0 1",
    "rules": {
      "guardNoSecondRank": true,
      "ogreMode": "repel"
    },
    "key": "guardNoSecondRank",
    "move": {
      "captures": [],
      "from": 34,
      "to": 34,
      "shove": {
        "from": 42,
        "to": 50
      }
    },
    "banned": true
  },
  {
    "name": "a design pushes its own guard into the capital",
    "lan": "Tb4>c4-d4",
    "fen": "4k3/8/8/8/1TG5/8/8/4K3 w - - 0 1",
    "rules": {
      "guardNoCapital": true,
      "design": {
        "squares": [],
        "lines": [
          "n"
        ],
        "rules": [
          {
            "when": {
              "on": "always"
            },
            "does": {
              "a": "push",
              "then": "stay"
            }
          }
        ],
        "like": null
      }
    },
    "key": "guardNoCapital",
    "move": {
      "captures": [],
      "from": 25,
      "to": 25,
      "shove": {
        "from": 26,
        "to": 27
      }
    },
    "banned": true
  },
  {
    "name": "a design pushes an enemy guard onto its second rank",
    "lan": "Tc5>c6-c7",
    "fen": "4k3/8/2g5/2T5/8/8/8/4K3 w - - 0 1",
    "rules": {
      "guardNoSecondRank": true,
      "design": {
        "squares": [],
        "lines": [
          "n"
        ],
        "rules": [
          {
            "when": {
              "on": "always"
            },
            "does": {
              "a": "push",
              "then": "follow"
            }
          }
        ],
        "like": null
      }
    },
    "key": "guardNoSecondRank",
    "move": {
      "captures": [],
      "from": 34,
      "to": 42,
      "shove": {
        "from": 42,
        "to": 50
      }
    },
    "banned": true
  },
  {
    "name": "control: an ogre pushes an enemy guard onto rank 2, which is not Black's second rank",
    "lan": "Oc4>c3-c2",
    "fen": "4k3/8/8/8/2O5/2g5/8/4K3 w - - 0 1",
    "rules": {
      "guardNoSecondRank": true,
      "ogreMode": "push"
    },
    "key": "guardNoSecondRank",
    "move": {
      "captures": [],
      "from": 26,
      "to": 18,
      "shove": {
        "from": 18,
        "to": 10
      }
    },
    "banned": false
  }
] as never;

describe('rules matrix regression fixed-guard-shove', () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const { api } = await loadEngine();
      const run = (rules: Partial<Rules>) => {
        try {
          api.setRules(JSON.parse(JSON.stringify(rules)));
          const pos = api.fromFen(c.fen);
          return { legal: api.legalMoves(pos), gate: gateReason(api, pos, c.move as Move) };
        } finally {
          api.setRules();
        }
      };
      const on = run(c.rules), off = run({ ...c.rules, [c.key]: false });
      if (c.banned) {
        expect(findLegal(on.legal, c.move), `${c.lan} is not legal with ${c.key}`).toBeUndefined();
        expect(on.gate, 'the oracle names the displaced guard').toMatch(/^a (shoved|pushed) guard lands on /);
      } else {
        expect(findLegal(on.legal, c.move), `${c.lan} stays legal: the rank is not the guard's own`).toBeDefined();
        expect(on.gate).toBeNull();
      }
      expect(findLegal(off.legal, c.move), `${c.lan} is legal without ${c.key}`).toBeDefined();
    }, 30_000);
  }
});
