# Interactive Field Guide

Open Field Guide from Home or from the game menu. Choose a piece, King or card. Play the signature or the blocked example. Select a square to see the legal targets. The button for the full rules opens the chess pieces, custom cards and turn reference.

Vite compiles the live scenes in `tools/field-guide/scenes.json` with `GameRules`. Each live entry must match its approved PF48 field-guide/1 digest. This includes all board cells, actions, marks and check states. Each example also checks the full legal move list. A separate digest protects the reviewed explanation. A change stops the build. Review the rule and its caption together before updating a witness. The browser loads the guide on its first visit.
