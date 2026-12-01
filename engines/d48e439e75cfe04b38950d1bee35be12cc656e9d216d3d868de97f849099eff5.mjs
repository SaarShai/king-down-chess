import { parentPort as e } from "node:worker_threads";
import { createHash as t } from "node:crypto";
//#region src/workshop/figures.ts
var n = [
	{
		id: "blade-dancer",
		name: "Blade Dancer",
		tags: ["Fast"]
	},
	{
		id: "ram-bastion",
		name: "Ram Bastion",
		tags: ["Strong"]
	},
	{
		id: "crossbow-warden",
		name: "Crossbow Warden",
		tags: ["Ranged"]
	},
	{
		id: "lantern-witch",
		name: "Lantern Witch",
		tags: ["Magic"]
	},
	{
		id: "banner-keeper",
		name: "Banner Keeper",
		tags: ["Support"]
	},
	{
		id: "javelin-runner",
		name: "Javelin Runner",
		tags: ["Fast", "Ranged"]
	},
	{
		id: "wind-courier",
		name: "Wind Courier",
		tags: ["Fast"]
	},
	{
		id: "iron-warden",
		name: "Iron Warden",
		tags: ["Strong"]
	},
	{
		id: "stone-slinger",
		name: "Stone Slinger",
		tags: ["Ranged"]
	},
	{
		id: "mirror-seer",
		name: "Mirror Seer",
		tags: ["Magic"]
	},
	{
		id: "field-mender",
		name: "Field Mender",
		tags: ["Support"]
	},
	{
		id: "antler-guardian",
		name: "Antler Guardian",
		tags: ["Strong"]
	},
	{
		id: "bell-sage",
		name: "Bell Sage",
		tags: ["Magic", "Support"]
	},
	{
		id: "drum-marshal",
		name: "Drum Marshal",
		tags: ["Support"]
	},
	{
		id: "rooftop-vaulter",
		name: "Rooftop Vaulter",
		tags: ["Fast"]
	},
	{
		id: "shell-bastion",
		name: "Shell Bastion",
		tags: ["Strong"]
	},
	{
		id: "reed-hunter",
		name: "Reed Hunter",
		tags: ["Ranged"]
	},
	{
		id: "hourglass-keeper",
		name: "Hourglass Keeper",
		tags: ["Magic"]
	},
	{
		id: "forge-bearer",
		name: "Forge Bearer",
		tags: ["Strong", "Support"]
	},
	{
		id: "owl-archivist",
		name: "Owl Archivist",
		tags: ["Support"]
	},
	{
		id: "hare-scout",
		name: "Hare Scout",
		tags: ["Fast"]
	},
	{
		id: "hornet-swarm",
		name: "Hornet Swarm",
		tags: ["Fast", "Ranged"]
	},
	{
		id: "mechanical-spiders",
		name: "Mechanical Spiders",
		tags: ["Fast", "Strong"]
	},
	{
		id: "dart-sentinel",
		name: "Dart Sentinel",
		tags: ["Ranged"]
	},
	{
		id: "fox-pathfinder",
		name: "Fox Pathfinder",
		tags: ["Fast"]
	},
	{
		id: "eagle-keeper",
		name: "Eagle Keeper",
		tags: ["Ranged"]
	},
	{
		id: "tide-caller",
		name: "Tide Caller",
		tags: ["Support"]
	},
	{
		id: "wooden-catapult",
		name: "Wooden Catapult",
		tags: ["Ranged"]
	},
	{
		id: "battering-ram",
		name: "Battering Ram",
		tags: ["Strong"]
	},
	{
		id: "drill-crawler",
		name: "Drill Crawler",
		tags: ["Strong"]
	},
	{
		id: "water-deity",
		name: "Water Deity",
		tags: ["Magic"]
	},
	{
		id: "fire-spirit",
		name: "Fire Spirit",
		tags: ["Magic"]
	},
	{
		id: "clay-golem",
		name: "Clay Golem",
		tags: ["Strong"]
	},
	{
		id: "storm-spirit",
		name: "Storm Spirit",
		tags: ["Magic", "Fast"]
	}
], r = (e) => n.find((t) => t.id === e), i = (e, t) => e.does[t], a = (e, t) => e.find(([e]) => e === t)?.[1] ?? t, o = (e, t) => ({
	pill: e.pill.key,
	text: a(e.pill.choices, i(t, e.pill.key))
}), s = { on: "always" }, c = (e) => e.lines.length > 0 || e.squares.some((e) => e.mark !== "move") || e.rules.some((e) => e.does.a === "movesLike"), l = (e) => e.lines.length > 0 || e.squares.some((e) => e.mark === "both" || e.mark === "take") || e.rules.some((e) => e.does.a === "movesLike"), u = [
	["king", "a king"],
	["knight", "a knight"],
	["bishop", "a bishop"],
	["rook", "a rook"],
	["queen", "a queen"]
], d = [
	["choice", "a piece you choose: queen, rook, bishop or knight"],
	["Q", "a queen"],
	["R", "a rook"],
	["B", "a bishop"],
	["N", "a knight"],
	["A", "an archer"]
], f = [
	["king", "a king"],
	["pawns", "pawns"],
	["any", "anything"]
], p = "It takes nothing already.", m = [
	{
		a: "step2",
		group: "Moving",
		title: "Steps 2 straight ahead",
		label: "Steps 2",
		example: "From its start rank, as a pawn does.",
		event: !1,
		rule: {
			when: {
				on: "zone",
				zone: "startRank"
			},
			does: { a: "step2" }
		},
		whens: (e) => e.on === "always" || e.on === "zone" && [
			"startRank",
			"ownHalf",
			"enemyHalf"
		].includes(e.zone),
		matrix: "4a Movement — special first move",
		say: () => ["it may also step 2 squares straight ahead, over an empty square, to an empty square"],
		short: () => "steps 2 straight ahead"
	},
	{
		a: "movesLike",
		group: "Moving",
		title: "Also moves like another piece",
		label: "Moves like…",
		example: "On a center square, it also moves like a queen.",
		event: !1,
		rule: {
			when: {
				on: "zone",
				zone: "capital"
			},
			does: {
				a: "movesLike",
				as: "queen"
			}
		},
		pill: {
			key: "as",
			choices: u
		},
		whens: (e) => ![
			"always",
			"takes",
			"firstTake",
			"reaches"
		].includes(e.on),
		matrix: "C3 moves differently while there",
		say: function(e) {
			return ["it also moves and takes like ", o(this, e)];
		},
		short: (e) => `also moves like ${a(u, i(e, "as"))}`
	},
	{
		a: "linesPass",
		group: "Moving",
		title: "Its lines pass over pieces",
		label: "Lines pass",
		example: "It slides past its own pieces, as the Paladin does.",
		event: !1,
		rule: {
			when: s,
			does: {
				a: "linesPass",
				over: "own"
			}
		},
		pill: {
			key: "over",
			choices: [["own", "its own pieces"], ["any", "any piece"]]
		},
		whens: (e) => [
			"always",
			"zone",
			"near"
		].includes(e.on),
		needs: (e) => e.lines.length ? null : "Paint a line first.",
		matrix: "4d Hop — over friends only",
		say: function(e) {
			return ["its lines pass over ", o(this, e)];
		},
		short: (e) => `its lines pass over ${i(e, "over") === "own" ? "its own pieces" : "any piece"}`
	},
	{
		a: "chain",
		group: "Taking",
		title: "Takes again",
		label: "Takes again",
		example: "After a take by moving, it may take again from there.",
		event: !0,
		rule: {
			when: { on: "takes" },
			does: { a: "chain" }
		},
		whens: (e) => e.on === "takes",
		needs: (e) => l(e) ? null : "It needs a square it takes on by moving.",
		matrix: "6a Trigger on capture",
		head: () => ["When it takes by moving"],
		say: () => ["it may take again from the new square (not a king)"],
		short: () => "takes again"
	},
	{
		a: "cannotBeTaken",
		group: "Safe",
		title: "Some pieces cannot take it",
		label: "Can't be taken",
		example: "For example, pawns cannot take it.",
		event: !1,
		rule: {
			when: s,
			does: {
				a: "cannotBeTaken",
				by: "pawns"
			}
		},
		pill: {
			key: "by",
			choices: [["pawns", "by pawns"], ["allButKing", "by anything but a king"]]
		},
		whens: (e) => [
			"always",
			"zone",
			"near",
			"beforeMove"
		].includes(e.on),
		matrix: "2 Shield — cannot be taken by X",
		say: function(e) {
			return ["it cannot be taken ", o(this, e)];
		},
		short: (e) => i(e, "by") === "pawns" ? "pawns cannot take it" : "only a king can take it"
	},
	{
		a: "push",
		group: "Moving others",
		title: "Pushes a piece next to it",
		label: "Pushes",
		example: "1 square straight away, and it follows.",
		event: !1,
		rule: {
			when: s,
			does: {
				a: "push",
				then: "follow"
			}
		},
		pill: {
			key: "then",
			choices: [["follow", "and follow it"], ["stay", "and stay"]]
		},
		whens: (e) => [
			"always",
			"zone",
			"near"
		].includes(e.on),
		matrix: "5a Control — move any adjacent piece",
		say: function(e) {
			return [
				"it may push a piece next to it 1 square straight away, onto an empty square, ",
				o(this, e),
				". Never a king"
			];
		},
		short: () => "pushes a piece next to it"
	},
	{
		a: "swap",
		group: "Moving others",
		title: "Swaps with a piece next to it",
		label: "Swaps",
		example: "It trades squares with a friend.",
		event: !1,
		rule: {
			when: s,
			does: {
				a: "swap",
				with: "friend"
			}
		},
		pill: {
			key: "with",
			choices: [["friend", "a friend"], ["enemy", "an enemy"]]
		},
		whens: (e) => ["always", "zone"].includes(e.on),
		matrix: "5b Control — friends only",
		say: function(e) {
			return [
				"it may swap places with ",
				o(this, e),
				" next to it (not a king)"
			];
		},
		short: (e) => `swaps with ${i(e, "with") === "friend" ? "a friend" : "an enemy"}`
	},
	{
		a: "becomes",
		group: "Changing",
		title: "Becomes another piece",
		label: "Becomes",
		example: "On the last rank, as a pawn does.",
		event: !0,
		rule: {
			when: {
				on: "reaches",
				zone: "lastRank"
			},
			does: {
				a: "becomes",
				into: "choice"
			}
		},
		pill: {
			key: "into",
			choices: d
		},
		whens: (e) => e.on === "firstTake" || e.on === "reaches" && e.zone === "lastRank",
		matrix: "Last rank",
		head: (e) => ["When it ", {
			pill: "when",
			text: e.when.on === "firstTake" ? "takes for the first time" : "reaches the last rank"
		}],
		say: function(e) {
			return ["it becomes ", o(this, e)];
		},
		short: (e) => `becomes ${a(d, i(e, "into")).replace(/:.*/, "")}`
	},
	{
		a: "cannotTake",
		group: "Holding back",
		title: "Cannot take …",
		label: "Can't take…",
		example: "It cannot take a king.",
		event: !1,
		rule: {
			when: s,
			does: {
				a: "cannotTake",
				what: "king"
			}
		},
		pill: {
			key: "what",
			choices: f
		},
		whens: (e) => [
			"always",
			"zone",
			"near",
			"beforeMove"
		].includes(e.on),
		needs: (e) => c(e) ? null : p,
		matrix: "3 Handicap — cannot take X",
		say: function(e) {
			return ["it cannot take ", o(this, e)];
		},
		short: (e) => `cannot take ${a(f, i(e, "what"))}`
	},
	{
		a: "removedAfter",
		group: "Holding back",
		title: "Is removed after it takes",
		label: "Removed too",
		example: "It takes a piece and leaves the board too.",
		event: !0,
		rule: {
			when: { on: "takes" },
			does: {
				a: "removedAfter",
				what: "piece"
			}
		},
		pill: {
			key: "what",
			choices: [["piece", "a piece, not a pawn"], ["any", "anything"]]
		},
		whens: (e) => e.on === "takes",
		needs: (e) => c(e) ? null : p,
		matrix: "6a Trigger on capture",
		head: function(e) {
			return ["When it takes ", o(this, e)];
		},
		say: () => ["it is removed too"],
		short: () => "is removed after it takes"
	}
], h = (e) => m.find((t) => t.a === e), g = {
	startRank: "on its start rank",
	ownHalf: "in your half",
	enemyHalf: "in the enemy half",
	lastRank: "on the last rank",
	capital: "on a center square"
}, _ = {
	P: {
		name: "pawn",
		article: "a",
		type: 1
	},
	N: {
		name: "knight",
		article: "a",
		type: 2
	},
	B: {
		name: "bishop",
		article: "a",
		type: 3
	},
	R: {
		name: "rook",
		article: "a",
		type: 4
	},
	Q: {
		name: "queen",
		article: "a",
		type: 5
	},
	A: {
		name: "archer",
		article: "an",
		type: 7
	},
	L: {
		name: "paladin",
		article: "a",
		type: 8
	},
	G: {
		name: "guard",
		article: "a",
		type: 9
	},
	M: {
		name: "maester",
		article: "a",
		type: 10
	},
	S: {
		name: "beast",
		article: "a",
		type: 11
	},
	O: {
		name: "ogre",
		article: "an",
		type: 12
	}
}, v = Object.keys(_), y = (e) => !!e && typeof e == "object" && !Array.isArray(e), b = (e, t) => y(e) && Object.keys(e).sort().join() === [...t].sort().join();
function ee(e) {
	if (!y(e)) return !1;
	switch (e.on) {
		case "always":
		case "afterFirstCapture":
		case "takes":
		case "firstTake": return b(e, ["on"]);
		case "zone": return b(e, ["on", "zone"]) && Object.hasOwn(g, e.zone);
		case "reaches": return b(e, ["on", "zone"]) && e.zone === "lastRank";
		case "near": return b(e, ["on", "who"]) && [
			"king",
			"friend",
			"enemy",
			...v
		].includes(e.who);
		case "fromMove":
		case "beforeMove": return b(e, ["on", "n"]) && [
			5,
			10,
			15,
			20
		].includes(e.n);
		case "afterCard": return b(e, ["on", "card"]) && e.card === "any";
		default: return !1;
	}
}
function te(e) {
	let t = y(e) ? m.find((t) => t.a === e.a) : void 0;
	return !t || !y(e) ? !1 : t.pill ? b(e, ["a", t.pill.key]) && t.pill.choices.some(([n]) => n === e[t.pill.key]) : b(e, ["a"]);
}
var ne = (e) => b(e, ["when", "does"]) && ee(e.when) && te(e.does) && h(e.does.a).whens(e.when);
[
	...v.map((e) => ({
		on: "near",
		who: e
	})),
	...[
		5,
		15,
		20
	].map((e) => ({
		on: "fromMove",
		n: e
	})),
	...[
		5,
		10,
		15,
		20
	].map((e) => ({
		on: "beforeMove",
		n: e
	}))
];
var x = " PNBRQKALGMSOCVT", S = [
	"",
	"pawn",
	"knight",
	"bishop",
	"rook",
	"queen",
	"king",
	"archer",
	"paladin",
	"guard",
	"maester",
	"beast",
	"ogre",
	"catapult",
	"reaver",
	"templar"
], re = (e) => e === 15 && tr()?.name || S[e], ie = (e, t = "the") => {
	let n = e === 15 && tr()?.name;
	return n ? t[0] === t[0].toUpperCase() ? n[0].toUpperCase() + n.slice(1) : n : `${t} ${S[e]}`;
}, ae = (e) => ie(e, /^[aeiou]/.test(S[e]) ? "an" : "a"), oe = [
	5,
	4,
	3,
	2,
	7,
	8,
	9,
	10,
	11
], se = {
	anyNonKing: oe,
	standard: [
		5,
		4,
		3,
		2
	],
	anyNonKingNoFairy: [
		5,
		4,
		3,
		2
	],
	anyNonKingNoGuard: oe.filter((e) => e !== 9)
}, C = (e, t) => e | t << 4, w = (e) => e & 15, T = (e) => e >> 4 & 1, E = (e) => e & 7, D = (e) => e >> 3, O = (e, t) => t << 3 | e, k = (e) => "abcdefgh"[E(e)] + (D(e) + 1), ce = (e) => O(e.charCodeAt(0) - 97, e.charCodeAt(1) - 49), A = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1]
], j = [
	27,
	28,
	35,
	36
], le = A.slice(0, 4), ue = A.slice(4), de = [
	[1, 2],
	[2, 1],
	[-1, 2],
	[-2, 1],
	[1, -2],
	[2, -1],
	[-1, -2],
	[-2, -1]
], fe = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1],
	[2, 0],
	[-2, 0],
	[0, 2],
	[0, -2]
], pe = [
	-2,
	-1,
	0,
	1,
	2
].flatMap((e) => [
	-2,
	-1,
	0,
	1,
	2
].filter((t) => Math.max(Math.abs(e), Math.abs(t)) === 2).map((t) => [e, t])), M = {
	classic: fe,
	plusDiag2: [
		...fe,
		[2, 2],
		[2, -2],
		[-2, 2],
		[-2, -2]
	],
	ring2: [...ue, ...pe],
	forward3: [
		[1, 1],
		[-1, 1],
		[0, 2]
	],
	plusDiagFwd2: [
		...fe,
		[2, 2],
		[-2, 2]
	],
	plusDiagFwd2Clear: [
		...fe,
		[2, 2],
		[-2, 2]
	],
	fwd2NoBack: [
		...fe.filter(([e, t]) => e !== 0 || t !== -2),
		[2, 2],
		[-2, 2]
	],
	fwd2NoSide: [
		...fe.filter(([e, t]) => t !== 0 || Math.abs(e) !== 2),
		[2, 2],
		[-2, 2]
	],
	far2: [
		[2, 0],
		[-2, 0],
		[0, 2],
		[0, -2],
		[2, 2],
		[-2, 2]
	],
	over2: [
		[2, 0],
		[-2, 0],
		[0, 2],
		[0, -2],
		[2, 2],
		[-2, 2]
	],
	nearOver2: [
		[1, 1],
		[1, -1],
		[-1, 1],
		[-1, -1],
		[2, 0],
		[-2, 0],
		[0, 2],
		[0, -2],
		[2, 2],
		[-2, 2]
	],
	fwdNearOver2: [
		[1, 1],
		[-1, 1],
		[2, 0],
		[-2, 0],
		[0, 2],
		[0, -2],
		[2, 2],
		[-2, 2]
	]
}, me = {
	forward3: M.forward3,
	plusDiagFwd2: M.plusDiagFwd2,
	plusDiagFwd2Clear: M.plusDiagFwd2Clear,
	fwd2NoBack: M.fwd2NoBack,
	fwd2NoSide: M.fwd2NoSide,
	far2: M.far2,
	over2: M.over2,
	nearOver2: M.nearOver2,
	fwdNearOver2: M.fwdNearOver2
}, he = () => J.archerShots === "over2" || J.archerShots === "nearOver2" || J.archerShots === "fwdNearOver2", ge = () => J.archerShots === "plusDiagFwd2Clear" ? 1 : he() ? 2 : 0, _e = (e, t, n, r) => e === 1 ? t * n !== 0 && Math.abs(n) === 2 && r !== 0 : e === 2 && Math.max(Math.abs(t), Math.abs(n)) === 2 && r === 0, ve = (e) => e.map(([e, t]) => [e, -t]), ye = Object.fromEntries(Object.entries(me).map(([e, t]) => [e, ve(t)])), be = (e) => {
	let t = me[J.archerShots];
	return t ? e === 1 ? ye[J.archerShots] : t : M[J.archerShots];
}, xe = [[0, 1], [0, -1]], Se = [[[1, 1], [-1, 1]], [[1, -1], [-1, -1]]];
function N(e, t, n) {
	let r = E(e) + t, i = D(e) + n;
	return r < 0 || r > 7 || i < 0 || i > 7 ? -1 : O(r, i);
}
var P = (e) => e === 0 ? 1 : -1, F = (e, t) => w(e) === 9 ? J.guardNoSecondRank && D(t) === (T(e) === 0 ? 1 : 6) ? !1 : !J.guardNoCapital || !j.includes(t) : !0, Ce = (e, t) => F(e, t) && (w(e) !== 1 || D(t) !== 0 && D(t) !== 7), we = (e, t) => Math.max(Math.abs(E(e) - E(t)), Math.abs(D(e) - D(t))), I = (e) => J.kings[e]?.power ?? "", Te = (e) => e.move ?? (e.ply >> 1) + 1, Ee = (e, t) => !(t < (J.fromMove[e] ?? 0));
function De(e) {
	let t = I(e), n = t ? Gn[t] : void 0;
	return n ? J[n] : -1;
}
var L = (e) => J.hands[e], Oe = (e, t = 0) => J.hands[e].length + t, ke = (e, t) => t < J.hands[e].length ? J.hands[e][t] : J.piles[e][t - J.hands[e].length], Ae = (e, t) => J.hands[e].includes(t) || J.piles[e].includes(t), R = (e) => Ae(0, e) || Ae(1, e), je = {
	freeze: "Freeze",
	ward: "IceWall",
	strike: "Strike",
	haste: "Haste",
	flight: "Flight",
	sacrifice: "Sacrifice",
	march: "March",
	leap: "Leap",
	mimic: "Mimic",
	vault: "Vault",
	curse: "Curse",
	skylift: "SkyLift",
	salvation: "Salvation",
	rage: "Rage",
	rageb: "RageB",
	firewall: "Firewall",
	firewallb: "FirewallB",
	quake: "EarthQuake",
	quakeb: "EarthQuakeB",
	burn: "Burn",
	firestarter: "FireStarter",
	control: "Control",
	rescue: "Rescue",
	growth: "Growth",
	growthb: "GrowthB",
	rally: "Rally",
	morph: "Morph",
	morphb: "MorphB",
	spawn: "Spawn",
	spawnk: "SpawnK",
	spawn2: "Spawn2",
	spawnk2: "SpawnK2",
	morphp: "MorphP",
	morphs: "MorphS"
}, Me = (e, t, n, r = 0) => {
	for (let i = 0, a = Oe(e, r); i < a; i++) if (ke(e, i) === n && !(t >> i & 1)) return !0;
	return !1;
};
function Ne(e, t, n, r = 0, i) {
	if (!L(e).length) return t + 1;
	let a = i === "mirror" ? "Mirror" : i === "mirrorb" ? "MirrorB" : je[n];
	for (let n = 0, i = Oe(e, r); n < i; n++) if (ke(e, n) === a && !(t >> n & 1)) return t | 1 << n;
	return t;
}
function Pe(e, t, n = 0) {
	if (L(e).length) return !!(~t & (1 << Oe(e, n)) - 1);
	let r = De(e);
	return r < 0 ? !1 : r === 0 ? I(e) !== "March" && I(e) !== "Leap" : t < r;
}
var Fe = (e) => I(e) === "March" && J.marchUses === 0, Ie = (e) => I(e) === "Leap" && J.leapUses === 0;
function Le(e, t, n = !1) {
	if (t === void 0 || t === e) return "";
	if (L(t).length) return n ? "warded" : "frozen";
	let r = I(t);
	return r === "Freeze" ? "frozen" : r === "IceWall" ? "warded" : "";
}
var Re = (e) => I(e) === "Sacrifice" || Ae(e, "Sacrifice") || Ae(e, "Salvation") || Ae(e, "Mirror") && (R("Sacrifice") || R("Salvation")), ze = () => R("Mirror"), Be = () => J.markTurns === 1 && R("Rescue"), Ve = (e) => e === "freeze" || e === "ward" || e === "firewall" || e === "rescue", He = (e) => e.pass === !0 || Ve(e.power) || e.power === "growth" || e.power === "growthb", Ue = (e) => e.power === "haste" || e.power === "rage" || e.power === "rageb" || e.power === "rally" || e.power === "growthb" || We(e), We = (e) => J.markFree && Ve(e.power), Ge = () => Re(0) || Re(1), Ke = (e) => e !== 1 && e !== 6 && e !== 9, qe = (e, t, n) => t.drop ? C(t.drop, n) : e[t.from];
function z(e, t) {
	let n = w(e);
	if (n === 12 && J.ogreNoCapture) return !1;
	if (J.design && (n === 15 || t === 15)) {
		for (let { when: e, does: r } of J.design.rules) if (e.on === "always" && (n === 15 && r.a === "cannotTake" && (r.what === "any" || r.what === "king" && t === 6 || r.what === "pawns" && t === 1) || t === 15 && r.a === "cannotBeTaken" && (r.by === "pawns" ? n === 1 : n !== 6))) return !1;
	}
	return n === 9 && (J.guardCaptures === "none" || J.guardCaptures === "pawns" && t !== 1) || n === 9 && J.guardCaptureLimit && e & 32 ? !1 : t === 9 && J.guardImmune ? n === 6 : n === 6 && t !== 9 && I(T(e)) === "Mercy" && !J.mercyCaptures && !(t === 1 && J.mercyTakesPawns) || n === 1 && t === 6 && I(T(e) ^ 1) === "HolyLight" || n === 2 && t === 6 && J.holyLightKnights && I(T(e) ^ 1) === "HolyLight" || n === 6 && t === 1 && I(T(e)) === "HolyLight" && !J.holyLightTakesPawns || n === 1 && t === 1 && J.darknessPawnArmor && I(T(e) ^ 1) === "Darkness" ? !1 : t !== 6 || (n !== 8 || J.paladinChecks) && (J.archerChecks || n !== 7);
}
function B(e, t) {
	return Je(e, C(6, t));
}
function Je(e, t) {
	for (let n = 0; n < 64; n++) if (e[n] === t) return n;
	return -1;
}
function V(e, t, n) {
	if (!J.holyLightAura || I(n) !== "HolyLight") return !1;
	let r = C(6, n);
	for (let n = 0; n < 8; n++) {
		let i = W[t * 8 + n];
		if (i >= 0 && e[i] === r) return !0;
	}
	return !1;
}
var Ye = () => J.mercyAura || J.holyLightShelter || J.darknessShelter || J.darknessAuraPawns || !!J.design?.rules.some((e) => e.does.a === "cannotBeTaken" && e.when.on !== "always");
function Xe(e, t) {
	let n = e[t];
	if (!n || w(n) === 6) return 0;
	let r = J.design && w(n) === 15 ? Sn(J.design, e, t) : 0, i = I(T(n)), a = 0, o, s;
	if (i === "Mercy" && J.mercyAura) o = J.mercyAuraOrtho ? 4 : 8, s = J.mercyAuraPawns ? 1 : J.mercyAuraPawnsTake ? 3 : 2;
	else if (i === "HolyLight" && J.holyLightShelter) o = J.holyLightShelterOrtho ? 4 : 8, s = 2;
	else if (i === "Darkness" && J.darknessShelter) a = 4, o = 8, s = J.darknessShelterPawnsTake ? 3 : 2;
	else if (i === "Darkness" && J.darknessAuraPawns) o = 8, s = 1;
	else return r;
	let c = C(6, T(n));
	for (let n = a; n < o; n++) {
		let i = W[t * 8 + n];
		if (i >= 0 && e[i] === c) return !r || r === s ? s : s === 1 ? 4 : 2;
	}
	return r;
}
function Ze(e, t) {
	return e === 2 || e === 1 && t === 1 || e === 3 && t !== 1 || e === 4 && t !== 6;
}
function Qe(e, t, n) {
	for (let r = t.length - 1; r >= n; r--) {
		let n = t[r].captures, i = w(e[t[r].from]);
		for (let a = 0; a < n.length; a++) if (Ze(Xe(e, n[a]), i)) {
			t.splice(r, 1);
			break;
		}
	}
}
function H(e, t, n, r, i) {
	if (D(n) === i) for (let i of se[J.promotionSet]) e.push({
		from: t,
		to: n,
		captures: r,
		promo: i
	});
	else e.push({
		from: t,
		to: n,
		captures: r
	});
}
function $e(e, t, n, r) {
	return J.beastCapture === "adjacent" && t === 0 && n === r && !J.beastCaptureForward ? -1 : N(e, t, n);
}
function et(e, t, n, r, i, a, o, s, c, l) {
	for (let [u, d] of o) {
		let f = $e(r, u, d, s);
		if (f < 0) continue;
		let p = (t ?? e)[f];
		if (!p || T(p) === a) continue;
		let m = w(p);
		if (!z(11, m) || i.length > 0 && m === 6) continue;
		let h = [...i, f];
		if (l.push({
			from: n,
			to: f,
			captures: h
		}), !c || m === 6) continue;
		let g = t ?? new Uint8Array(e);
		g[f] = 0, et(e, g, n, f, h, a, o, s, c, l), g[f] = p;
	}
}
var tt, nt = (e) => J.beastCapture === "diagForward" ? Se[e] : J.beastCapture === "diagonal" ? ue : A, rt = [
	A,
	ue,
	Se[0],
	Se[1],
	A.filter((e, t) => t !== 2),
	A.filter((e, t) => t !== 3)
].map((e) => Array.from({ length: 64 }, (t, n) => e.map(([e, t]) => N(n, e, t)).filter((e) => e >= 0))), it = {
	moves: [],
	victims: []
}, at = /* @__PURE__ */ new Int8Array(64), ot = /* @__PURE__ */ new Uint8Array(64), st = /* @__PURE__ */ new Int8Array(64), ct = class {
	from;
	links;
	lo;
	hi;
	kings;
	low = /* @__PURE__ */ new Set();
	high = /* @__PURE__ */ new Map();
	caps = [];
	steps = Array(64);
	moves = [];
	constructor(e, t, n, r, i) {
		this.from = e, this.links = t, this.lo = n, this.hi = r, this.kings = i;
	}
	targets(e) {
		let t = this.steps[e] = [];
		for (let n of this.links[e]) (n < 32 ? this.lo & 1 << n : this.hi & 1 << n - 32) && t.push(n);
		return t;
	}
	visit(e, t = 0, n = 0) {
		for (let r of this.steps[e] ?? this.targets(e)) {
			let e = st[r], i = 1 << (e & 31);
			if ((e < 32 ? t : n) & i) continue;
			let a = this.kings.includes(r);
			if (a && this.caps.length) continue;
			let o = e < 32 ? t | i : t, s = e < 32 ? n : n | i, c = s ? this.high.get(s) : this.low;
			c || (c = /* @__PURE__ */ new Set(), this.high.set(s, c));
			let l = (o >>> 0) * 64 + r;
			c.has(l) || (c.add(l), this.caps.push(r), this.moves.push({
				from: this.from,
				to: r,
				captures: this.caps.slice()
			}), a || this.visit(r, o, s), this.caps.pop());
		}
	}
};
function lt(e, t, n = !0) {
	if (n && J.capitalNoCapture && j.includes(t)) return it;
	let r = T(e[t]), i = J.beastCapture === "diagForward" ? 2 + r : J.beastCapture === "diagonal" ? 1 : J.beastCapture === "adjacent" && !J.beastCaptureForward ? 4 + r : 0, a = rt[i], o = n && Ye(), s = n && J.capitalSanctuary, c = 0, l = 0, u = -1, d, f = 0;
	ot.fill(0);
	for (let n = -1; n < f; n++) {
		let i = a[n < 0 ? t : at[n]];
		for (let t = 0; t < i.length; t++) {
			let a = i[t];
			if (ot[a]) continue;
			ot[a] = 1;
			let p = e[a];
			if (!p || T(p) === r) continue;
			let m = w(p);
			m === 6 && n >= 0 || !z(11, m) || s && j.includes(a) || o && Ze(Xe(e, a), 11) || (a < 32 ? c |= 1 << a : l |= 1 << a - 32, m === 6 ? u < 0 ? u = a : (d ??= [u]).push(a) : at[f++] = a);
		}
	}
	if (!(c | l)) return it;
	let p = u + 1 << 9 | t << 3 | i, m = (Math.imul(c, 2654435761) ^ Math.imul(l, 2246822507) ^ Math.imul(p, 3266489909)) >>> 19, h = d ? void 0 : tt, g = h?.entries[m];
	if (g && g.lo === c && g.hi === l && g.context === p) return g.graph;
	let _ = [];
	for (let e = 0; e < 64; e++) (e < 32 ? c & 1 << e : l & 1 << e - 32) && (st[e] = _.length, _.push(e));
	let v = new ct(t, a, c, l, d ?? (u < 0 ? [] : [u]));
	v.visit(t);
	let y = {
		moves: v.moves,
		victims: _
	};
	return h && y.moves.length <= 8192 && (h.count >= 131072 && (h.entries.length = 0, h.count = 0), h.count += y.moves.length - (h.entries[m]?.graph.moves.length ?? 0), h.entries[m] = {
		lo: c,
		hi: l,
		context: p,
		graph: y
	}), y;
}
function ut(e, t, n = !0) {
	return lt(e, t, n).moves;
}
function dt(e, t, n, r, i, a, o) {
	for (let [s, c] of i) {
		let i = N(t, s, c);
		if (i < 0) continue;
		let l = e[i];
		l ? T(l) !== n && z(r, w(l)) && o.push({
			from: t,
			to: i,
			captures: [i]
		}) : a === "all" && o.push({
			from: t,
			to: i,
			captures: []
		});
	}
}
function ft(e, t, n, r, i, a, o) {
	let s = Ie(n);
	for (let [c, l] of i) for (let i = N(t, c, l); i >= 0; i = N(i, c, l)) {
		let c = e[i];
		if (!c) {
			a === "all" && o.push({
				from: t,
				to: i,
				captures: []
			});
			continue;
		}
		if (!(s && T(c) === n && w(c) === 1)) {
			T(c) !== n && z(r, w(c)) && o.push({
				from: t,
				to: i,
				captures: [i]
			});
			break;
		}
	}
}
function pt(e, t, n, r, i = e[t], a = "paths", o = !1) {
	let s = T(i);
	switch (w(i)) {
		case 1: {
			let a = P(s), o = s === 0 ? 1 : 6, c = s === 0 ? 7 : 0, l = I(s) === "Darkness";
			if (l && (J.darknessTakeAhead || J.darknessStepDiag)) {
				if (J.darknessStepDiag) {
					if (n === "all") for (let n of [-1, 1]) {
						let i = N(t, n, a);
						i >= 0 && !e[i] && H(r, t, i, [], c);
					}
				} else {
					let n = N(t, 0, a);
					n >= 0 && e[n] && T(e[n]) !== s && z(i, w(e[n])) && !V(e, n, s ^ 1) && H(r, t, n, [n], c);
				}
			} else if (l) {
				if (n === "all") for (let n of [-1, 1]) {
					let i = N(t, n, a);
					i >= 0 && !e[i] && H(r, t, i, [], c);
				}
				let l = N(t, 0, a);
				if (l >= 0 && e[l] && T(e[l]) !== s && z(i, w(e[l])) && !V(e, l, s ^ 1) && H(r, t, l, [l], c), J.darknessMoves && !J.darknessKeep && n === "all") {
					let n = N(t, 0, a);
					if (n >= 0 && !e[n]) {
						H(r, t, n, [], c);
						let i = N(t, 0, 2 * a);
						(Fe(s) || D(t) === o) && i >= 0 && !e[i] && H(r, t, i, [], c);
					}
				}
				if (!J.darknessKeep) return;
			}
			if (n === "all") {
				let n = N(t, 0, a);
				if (n >= 0 && !e[n]) {
					H(r, t, n, [], c);
					let i = N(t, 0, 2 * a);
					(Fe(s) || D(t) === o) && i >= 0 && !e[i] && H(r, t, i, [], c);
				}
			}
			if (J.pawnCapitalCapture && n !== "attacks" && !l && j.includes(t)) {
				let n = N(t, 0, a);
				n >= 0 && e[n] && T(e[n]) !== s && z(i, w(e[n])) && !V(e, n, s ^ 1) && H(r, t, n, [n], c);
			}
			for (let n of [-1, 1]) {
				let o = N(t, n, a);
				o >= 0 && e[o] && T(e[o]) !== s && z(i, w(e[o])) && !V(e, o, s ^ 1) && H(r, t, o, [o], c);
			}
			return;
		}
		case 2: return dt(e, t, s, i, de, n, r);
		case 6: {
			let a = I(s) === "Mercy";
			if (a || J.darknessKingStep2 && I(s) === "Darkness") {
				let o = !a && J.darknessKingStepTakes, c = !a && !o && J.darknessKingStepSafe;
				for (let [l, u] of A) {
					let d = N(t, l, u);
					if (d < 0) continue;
					let f = e[d];
					if (f) {
						if (T(f) !== s) {
							z(i, w(f)) && r.push({
								from: t,
								to: d,
								captures: [d]
							});
							continue;
						}
						if (!a || J.mercyNoJump) continue;
					} else n === "all" && r.push({
						from: t,
						to: d,
						captures: []
					});
					let p = N(d, l, u);
					if (p < 0) continue;
					let m = e[p];
					m ? o && T(m) !== s && z(i, w(m)) && r.push({
						from: t,
						to: p,
						captures: [p]
					}) : n === "all" && !(c && Dt(e, d, s ^ 1)) && r.push({
						from: t,
						to: p,
						captures: []
					});
				}
				return;
			}
			if (I(s) === "DeathTouch") {
				for (let a = 0; a < 8; a++) {
					let [o, c] = A[a], l = N(t, o, c);
					if (l < 0) continue;
					let u = e[l];
					if (u ? T(u) !== s && z(i, w(u)) && (r.push({
						from: t,
						to: t,
						captures: [l]
					}), J.deathTouchMoves && r.push({
						from: t,
						to: l,
						captures: [l]
					})) : n === "all" && r.push({
						from: t,
						to: l,
						captures: []
					}), J.deathTouchReach && !u && St(o, c, s)) {
						let n = N(l, o, c), a = n >= 0 ? e[n] : 0;
						a && T(a) !== s && z(i, w(a)) && !(J.deathTouchReachPieces && w(a) === 1) && r.push({
							from: t,
							to: t,
							captures: [n]
						});
					}
				}
				return;
			}
			return dt(e, t, s, i, A, n, r);
		}
		case 9: {
			let a = r.length;
			dt(e, t, s, i, A, n, r);
			let o = J.guardDoubleFirst !== "off" && D(t) === (s === 0 ? 0 : 7), c = J.guardCapitalStep && j.includes(t);
			if ((J.guardStep === 2 || o || c) && n === "all") for (let [n, i] of A) {
				let a = N(t, n, i);
				if (a < 0 || e[a] && !(o && J.guardDoubleFirst === "leap")) continue;
				let s = N(a, n, i);
				s >= 0 && !e[s] && r.push({
					from: t,
					to: s,
					captures: []
				});
			}
			if (J.guardNoSecondRank || J.guardNoCapital) for (let e = r.length - 1; e >= a; e--) F(i, r[e].to) || r.splice(e, 1);
			return;
		}
		case 3: return ft(e, t, s, i, ue, n, r);
		case 4: return ft(e, t, s, i, le, n, r);
		case 5: return ft(e, t, s, i, A, n, r);
		case 7: {
			let i = J.archerMove === "any" ? A : J.archerMove === "fwdBack" ? xe : le;
			if (n === "all") for (let [n, a] of i) {
				let i = N(t, n, a);
				i >= 0 && !e[i] && r.push({
					from: t,
					to: i,
					captures: []
				});
			}
			let a = ge();
			for (let [n, i] of be(s)) {
				let o = N(t, n, i);
				o >= 0 && e[o] && T(e[o]) !== s && z(7, w(e[o])) && !(a && _e(a, n, i, e[N(t, n >> 1, i >> 1)])) && r.push({
					from: t,
					to: t,
					captures: [o]
				});
			}
			return;
		}
		case 8:
			for (let [i, a] of A) for (let o = N(t, i, a); o >= 0; o = N(o, i, a)) {
				let i = e[o];
				if (!i) {
					n === "all" && r.push({
						from: t,
						to: o,
						captures: []
					});
					continue;
				}
				if (T(i) === s) {
					if (J.paladinJumpsFriends) continue;
					break;
				}
				if (z(8, w(i))) {
					if (J.paladinReturn) r.push({
						from: t,
						to: t,
						captures: [o]
					});
					else {
						let e = {
							from: t,
							to: o,
							captures: [o]
						};
						(J.paladinKamikaze === "always" || J.paladinKamikaze === "nonPawn" && w(i) !== 1) && (e.selfRemove = !0), r.push(e);
					}
				}
				if (J.paladinBlockedByEnemies) break;
			}
			return;
		case 10: {
			for (let [i, a] of A) {
				let o = N(t, i, a);
				if (o < 0) continue;
				let c = e[o];
				c ? T(c) === s ? n === "all" && Ce(c, t) && r.push({
					from: t,
					to: o,
					captures: [],
					swap: !0
				}) : (z(10, w(c)) && r.push({
					from: t,
					to: o,
					captures: [o]
				}), n === "all" && J.maesterSwapEnemy && w(c) !== 6 && Ce(c, t) && r.push({
					from: t,
					to: o,
					captures: [],
					swap: !0
				})) : n === "all" && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			if (J.maesterStep === 2 && n === "all") for (let [n, i] of A) {
				let a = N(t, n, i);
				if (a < 0 || e[a]) continue;
				let o = N(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			if (n === "all" && J.maesterSwapAny) for (let n = 0; n < 64; n++) {
				let i = e[n];
				i && T(i) === s && w(i) !== 6 && we(t, n) > 1 && Ce(i, t) && r.push({
					from: t,
					to: n,
					captures: [],
					swap: !0
				});
			}
			let i = s === 0 ? 0 : 7, a = (e) => J.maesterKingSwapAnywhere || D(e) === i;
			if (n === "all" && J.maesterLongSwap && a(t)) {
				let n = B(e, s);
				n >= 0 && a(n) && we(n, t) > 1 && r.push({
					from: t,
					to: n,
					captures: [],
					swap: !0
				});
			}
			return;
		}
		case 11: {
			let i = P(s), c = J.beastMove === "any" ? A : J.beastMove === "diagFwdBack" ? ue : [[0, i]];
			if (n === "all") for (let [n, i] of c) {
				let a = N(t, n, i);
				a >= 0 && !e[a] && r.push({
					from: t,
					to: a,
					captures: []
				});
			}
			let l = nt(s), u = J.beastChains && n !== "attacks" && a !== "single";
			if (u && a === "successors") for (let n of ut(e, t, o)) r.push(n);
			else et(e, null, t, t, [], s, l, i, u, r);
			return;
		}
		case 14:
			if (dt(e, t, s, i, de, n, r), n === "all") {
				let n = J.reaverStep === "ortho" ? le : A;
				for (let [a, o] of de) {
					let c = N(t, a, o);
					if (c < 0) continue;
					let l = e[c];
					if (l && T(l) !== s && z(i, w(l))) for (let [i, a] of n) {
						let n = N(c, i, a);
						n >= 0 && !e[n] && r.push({
							from: t,
							to: n,
							captures: [c]
						});
					}
				}
			}
			return;
		case 15: return J.design ? Cn(e, t, n, r, J.design) : j.includes(t) ? ft(e, t, s, i, A, n, r) : dt(e, t, s, i, A, n, r);
		case 12:
			if (dt(e, t, s, i, A, n, r), J.ogreStep2 && n === "all") for (let [n, i] of A) {
				let a = N(t, n, i);
				if (a < 0 || e[a]) continue;
				let o = N(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			if (n !== "all") return;
			if (J.ogreHop) for (let [n, i] of A) {
				let a = N(t, n, i);
				if (a < 0 || !e[a]) continue;
				let o = N(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			for (let [n, i] of A) {
				let a = N(t, n, i);
				if (a < 0) continue;
				let o = e[a];
				if (!o || w(o) === 6) continue;
				let s = N(a, n, i);
				s < 0 || e[s] || (w(o) !== 1 || D(s) !== 0 && D(s) !== 7) && r.push({
					from: t,
					to: J.ogreMode === "push" ? a : t,
					captures: [],
					shove: {
						from: a,
						to: s
					}
				});
			}
			return;
		case 13:
			if (n === "all") for (let [n, i] of le) for (let a = N(t, n, i); a >= 0 && !e[a]; a = N(a, n, i)) r.push({
				from: t,
				to: a,
				captures: []
			});
			for (let [n, a] of le) {
				let o = N(t, n, a);
				for (; o >= 0 && !e[o];) o = N(o, n, a);
				if (o < 0 || T(e[o]) === s) continue;
				let c = N(o, n, a);
				for (; c >= 0 && !e[c];) c = N(c, n, a);
				if (c < 0) continue;
				let l = e[c];
				T(l) !== s && z(i, w(l)) && r.push({
					from: t,
					to: J.catapultCapture === "land" ? c : t,
					captures: [c]
				});
			}
			return;
	}
}
function mt(e, t, n, r, i = "paths") {
	let a = r.length, o = i === "successors" && J.beastChains && n !== "attacks" && w(e[t]) === 11;
	if (pt(e, t, n, r, e[t], i, o), !o && (Ye() && Qe(e, r, a), n !== "attacks")) {
		if (J.capitalSanctuary) for (let e = r.length - 1; e >= a; e--) {
			let t = r[e].captures;
			for (let n = 0; n < t.length; n++) if (j.includes(t[n])) {
				r.splice(e, 1);
				break;
			}
		}
		if (J.capitalNoCapture && j.includes(t)) for (let e = r.length - 1; e >= a; e--) r[e].captures.length > 0 && r.splice(e, 1);
		if (J.ogreShoveFriends !== "both" && w(e[t]) === 12) {
			let n = T(e[t]);
			for (let t = r.length - 1; t >= a; t--) {
				let i = r[t].shove;
				i && T(e[i.from]) === n != (J.ogreShoveFriends === "friends") && r.splice(t, 1);
			}
		}
	}
}
function ht(e, t) {
	return t.promo ? C(t.promo, T(e)) : J.guardCaptureLimit && t.captures.length > 0 && w(e) === 9 || J.design && t.captures.length > 0 && w(e) === 15 && J.design.rules.some((e) => e.when.on === "afterFirstCapture" || e.when.on === "firstTake") ? e | 32 : e;
}
function gt(e, t, n, r) {
	let i = e ? [...e] : Array(32).fill(0);
	for (let e of n.captures) {
		let n = t[e];
		i[T(n) * 16 + w(n)]++;
	}
	return n.selfRemove && i[T(r) * 16 + w(r)]++, n.power === "sacrifice" && n.promo && i[T(r) * 16 + n.promo]--, n.power === "salvation" && n.drop && i[T(r) * 16 + n.drop]--, i;
}
function _t(e, t) {
	return e.captures.includes(t) ? -1 : e.shove?.from === t ? e.shove.to : e.pushes ? e.pushes.find((e) => e.from === t)?.to ?? t : e.castle?.from === t ? e.castle.to : t === e.from ? e.selfRemove ? -1 : e.to : e.swap && t === e.to ? e.from : t;
}
function vt(e, t, n) {
	return yt(e, t) ? 0 : We(t) ? n : n + 1;
}
function yt(e, t) {
	return He(t) ? !1 : t.captures.length || t.shove && w(e[t.shove.from]) === 1 ? !0 : t.pushes ? t.pushes.some((t) => w(e[t.from]) === 1) : !t.drop && (w(e[t.from]) === 1 || t.swap === !0 && w(e[t.to]) === 1);
}
function bt(e, t) {
	let n = e.turn, r = new Uint8Array(e.board), i = He(t), a = qe(r, t, n), o = r[t.to], s = e.lost;
	if (!i) {
		Ge() && (s = gt(s, r, t, a));
		for (let e of t.captures) r[e] = 0;
		if (t.shove && (r[t.shove.to] = r[t.shove.from], r[t.shove.from] = 0), t.pushes) for (let e of t.pushes) r[e.to] = r[e.from], r[e.from] = 0;
		else r[t.from] = t.swap ? o : 0, r[t.to] = t.selfRemove ? 0 : ht(a, t), t.drop2 !== void 0 && (r[t.drop2] = a), t.castle && (r[t.castle.to] = r[t.castle.from], r[t.castle.from] = 0);
	}
	let c = vt(e.board, t, e.halfmove), l = Ve(t.power), u = J.secondPlayerDoubleFirstTurn && e.ply === 1 || Ue(t), d = {
		board: r,
		turn: u ? n : n ^ 1,
		halfmove: c,
		ply: e.ply + 1,
		move: Te(e) + +(!u && n === 1)
	}, f = e.used, p = e.drawn?.[n] ?? 0;
	if (t.power) {
		let e = [f?.[0] ?? 0, f?.[1] ?? 0];
		e[n] = Ne(n, e[n], t.power, p, t.via), f = e;
	}
	f && (f[0] || f[1]) && (d.used = f);
	let m = [e.marks?.[0], e.marks?.[1]];
	if (!i) for (let e = 0; e < 2; e++) {
		let n = m[e];
		if (!n) continue;
		let r = _t(t, n.sq);
		r !== n.sq && (m[e] = r < 0 ? void 0 : {
			...n,
			sq: r
		});
	}
	let h = n ^ 1, g = m[h], _ = m[n];
	if (g && !u) {
		let e = (g.left ?? 1) - 1, { left: t, ...n } = g;
		m[h] = e > 1 ? {
			...n,
			left: e
		} : e === 1 ? n : e === 0 && Be() ? {
			...n,
			left: 0
		} : void 0;
	}
	if (_?.left === 0 && !u && (m[n] = void 0), l) {
		if (t.power === "rescue") {
			let { left: e = 1, ...t } = _, r = e === 0 ? 1 : e + 1;
			m[n] = r > 1 ? {
				...t,
				left: r
			} : t;
		} else {
			let e = (t.power === "ward" || t.power === "firewall") && L(n).length > 0;
			m[n] = {
				sq: t.to,
				...J.markTurns > 1 ? { left: J.markTurns } : {},
				...e ? { ward: !0 } : {},
				...t.power === "firewall" ? { all: !0 } : {}
			};
		}
		J.markFree && (d.free = !0);
	}
	if (t.power === "growthb" && (d.free = !0), (m[0] || m[1]) && (d.marks = m), (t.power === "haste" || t.power === "rage" || t.power === "rageb" || t.power === "rally") && (d.haste = t.to), (t.power === "rage" || t.power === "rageb" || t.power === "rally") && (d.rage = t.power === "rage" ? 1 : t.power === "rageb" ? 2 : 3), t.power === "growth" || t.power === "growthb") {
		let t = [e.drawn?.[0] ?? 0, e.drawn?.[1] ?? 0];
		t[n]++, d.drawn = t;
	} else e.drawn && (d.drawn = e.drawn);
	let v = e.last;
	if (t.power && L(n).length && ze()) {
		let e = [v?.[0], v?.[1]];
		e[n] = je[t.power], v = e;
	}
	v && (d.last = v), s && (d.lost = s);
	let y = e.waiting;
	if (t.drop && !t.power && y) {
		let e = [y[0], y[1]];
		e[n]--, y = e;
	}
	if (y && (y[0] || y[1]) && (d.waiting = y), e.castle) {
		let n = rn(e.castle, t);
		n && (d.castle = n);
	}
	if (J.classicChess) {
		let a = i ? Ue(t) ? e.ep ?? -1 : -1 : an(r, t, n);
		a >= 0 && (d.ep = a);
	}
	return d;
}
function xt(e, t, n) {
	return J.beastCapture === "diagForward" ? e !== 0 && t === -P(n) : J.beastCapture === "diagonal" ? e !== 0 && t !== 0 : J.beastCaptureForward || e !== 0 || t !== -P(n);
}
function St(e, t, n) {
	return J.deathTouchReachOrtho && e !== 0 && t !== 0 || J.deathTouchReachNoBack && t === -P(n) ? !1 : !J.deathTouchReachForwardBack || e === 0;
}
function U(e, t, n, r, i) {
	let a = e[t];
	return a !== 0 && T(a) === r && w(a) === n && (i === 0 || z(a, i));
}
var Ct = Array.from({ length: 64 }, (e, t) => Int8Array.from(de.map(([e, n]) => N(t, e, n)).filter((e) => e >= 0))), W = Int8Array.from({ length: 512 }, (e, t) => N(t >> 3, A[t & 7][0], A[t & 7][1])), wt = Array.from({ length: 512 }, (e, t) => {
	let [n, r] = A[t & 7], i = [];
	for (let e = N(t >> 3, n, r); e >= 0; e = N(e, n, r)) i.push(e);
	return Int8Array.from(i);
}), Tt = /* @__PURE__ */ new Uint8Array(4096);
for (let e = 0; e < 64; e++) for (let t = 0; t < 8; t++) for (let n of wt[e * 8 + t]) Tt[e * 64 + n] = 1 << t;
function Et(e, t, n, r) {
	let i = -P(n), a = I(n) === "Darkness";
	if (a && !J.darknessStepDiag) {
		let a = N(t, 0, i);
		if (a >= 0 && U(e, a, 1, n, r)) return !0;
	}
	if (!a || J.darknessKeep || J.darknessTakeAhead || J.darknessStepDiag) {
		let a = N(t, -1, i), o = N(t, 1, i);
		if (a >= 0 && U(e, a, 1, n, r) || o >= 0 && U(e, o, 1, n, r)) return !0;
	}
	return !1;
}
function Dt(e, t, n) {
	let r = Ye() ? Xe(e, t) : 0;
	if (r === 2) return !1;
	let i = e[t] ? w(e[t]) : 0;
	if (r === 4) {
		let r = B(e, n), i = [];
		return r >= 0 && pt(e, r, "attacks", i), i.some((e) => e.captures[0] === t);
	}
	if (r === 3) return Et(e, t, n, i);
	let a = Ct[t];
	for (let t = 0; t < a.length; t++) if (U(e, a[t], 2, n, i) || U(e, a[t], 14, n, i)) return !0;
	for (let r = 0; r < 8; r++) {
		let a = W[t * 8 + r];
		if (a < 0) continue;
		let o = e[a];
		if (o && T(o) === n && (U(e, a, 6, n, i) || U(e, a, 10, n, i) || !J.ogreNoCapture && U(e, a, 12, n, i) || !J.design && U(e, a, 15, n, i) || J.guardCaptures !== "none" && U(e, a, 9, n, i) && F(o, t) || U(e, a, 11, n, i) && xt(A[r][0], A[r][1], n))) return !0;
	}
	let o = J.deathTouchReach && I(n) === "DeathTouch" && !(J.deathTouchReachPieces && i === 1), s = J.darknessKingStepTakes && J.darknessKingStep2 && I(n) === "Darkness";
	if (o || s) for (let r = 0; r < (o && J.deathTouchReachOrtho ? 4 : 8); r++) {
		let a = W[t * 8 + r];
		if (a < 0 || e[a]) continue;
		let o = W[a * 8 + r];
		if (o >= 0 && U(e, o, 6, n, i) && (s || St(-A[r][0], -A[r][1], n))) return !0;
	}
	if (r === 0 && !V(e, t, n ^ 1) && Et(e, t, n, i)) return !0;
	let c = be(n), l = ge();
	for (let r = 0; r < c.length; r++) {
		let a = c[r][0], o = c[r][1], s = N(t, -a, -o);
		if (s >= 0 && U(e, s, 7, n, i) && !(l && _e(l, a, o, e[N(t, -a >> 1, -o >> 1)]))) return !0;
	}
	return Ot(e, t, n, 255, i) || J.design !== null && kt(e, t, n);
}
function Ot(e, t, n, r, i) {
	let a = -1;
	for (let o = 0; o < 8; o++) {
		if (!(r & 1 << o)) continue;
		let s = wt[t * 8 + o], c = o < 4 ? 4 : 3, l = !1, u = !1, d = !0;
		for (let t = 0; t < s.length; t++) {
			let r = s[t], f = e[r];
			if (!f) continue;
			let p = d;
			if (d = !1, T(f) !== n) {
				if (o < 4 && p && (a < 0 ? a = +(Je(e, C(13, n)) >= 0) : a)) {
					for (let r = t + 1; r < s.length; r++) if (e[s[r]]) {
						if (U(e, s[r], 13, n, i)) return !0;
						break;
					}
				}
				if (J.paladinBlockedByEnemies) break;
				l = !0;
				continue;
			}
			let m = w(f);
			if (!l && (m === c || m === 5 || m === 15 && !J.design && j.includes(r)) && (i === 0 || z(f, i)) || !u && m === 8 && (i === 0 || z(f, i))) return !0;
			m === 1 && Ie(n) || (l = !0), J.paladinJumpsFriends || (u = !0);
		}
	}
	return !1;
}
function kt(e, t, n) {
	let r = e[t], i = [];
	r || (e[t] = C(6, n ^ 1));
	for (let t = 0; t < 64; t++) (e[t] & 31) === C(15, n) && Cn(e, t, "attacks", i, J.design);
	return e[t] = r, i.some((e) => e.captures[0] === t);
}
function At(e, t = e.turn) {
	let n = B(e.board, t);
	return n >= 0 && Dt(e.board, n, t ^ 1);
}
var jt = (e, t) => ({
	drawn: e.drawn?.[t] ?? 0,
	last: e.last?.[t ^ 1],
	rescue: e.marks?.[t]?.sq ?? -1,
	move: Te(e)
}), Mt = {
	drawn: 0,
	last: void 0,
	rescue: -1,
	move: Infinity
};
function Nt(e, t, n, r, i, a, o, s = Mt, c = "paths") {
	if (!Pe(t, n, s.drawn)) return;
	let l = i.length;
	if (L(t).length) {
		let l = Oe(t, s.drawn);
		for (let u = 0; u < l; u++) {
			let d = ke(t, u);
			if (!(n >> u & 1 || !Bt(t, n, u) || !Ee(d, s.move))) {
				if (d === "Mirror") s.last && Vt(s.last, "mirror", e, t, r, i, a, o, s, c);
				else if (d === "MirrorB") for (let u = 0; u < l; u++) {
					let l = ke(t, u);
					!(n >> u & 1) && l !== "Mirror" && l !== "MirrorB" && Bt(t, n, u) && Vt(l, "mirrorb", e, t, r, i, a, o, s, c);
				}
				else Gt(d, e, t, r, i, a, o, s, c);
			}
		}
	} else {
		let n = I(t);
		n && Ee(n, s.move) && Gt(n, e, t, r, i, a, o, s, c);
	}
	if (Ye() && Qe(e, i, l), J.capitalSanctuary || J.capitalNoCapture) {
		let e = l;
		for (let t = l; t < i.length; t++) {
			let n = i[t];
			n.captures.length > 0 && (J.capitalSanctuary && n.captures.some((e) => j.includes(e)) || J.capitalNoCapture && j.includes(n.from)) || (i[e++] = n);
		}
		i.length = e;
	}
}
var Pt = [], G = /* @__PURE__ */ new Uint8Array(64), Ft = /* @__PURE__ */ new Uint8Array(4096), It = (e, t) => 2 << Number(e) * 2 + Number(t);
function Lt(e, t, n) {
	Ft.fill(0);
	for (let r = t; r < n; r++) {
		let t = e[r];
		if (t.power || t.swap || t.shove || t.pushes || t.promo || t.drop || t.castle || t.pass) continue;
		let n = t.from === t.to;
		!t.captures.length && !n && !t.selfRemove && (Ft[t.from * 64 + t.to] |= 1), t.captures.length === 1 && (n || t.captures[0] === t.to) && (Ft[t.from * 64 + t.captures[0]] |= It(n, !!t.selfRemove));
	}
}
function Rt(e, t, n, r) {
	G.fill(0);
	for (let i = t; i < n; i++) {
		let t = e[i];
		t.from === r && t.to !== r && !t.swap && !t.shove && (!t.captures.length || t.captures.length === 1 && t.captures[0] === t.to) && (G[t.to] = 1);
	}
}
function zt(e, t, n) {
	return w(t) !== 8 || J.paladinReturn || !n.length ? !1 : J.paladinKamikaze === "always" || J.paladinKamikaze === "nonPawn" && n.some((t) => w(e[t]) !== 1);
}
function Bt(e, t, n) {
	let r = ke(e, n);
	for (let i = 0; i < n; i++) if (ke(e, i) === r && !(t >> i & 1)) return !1;
	return !0;
}
function Vt(e, t, n, r, i, a, o, s, c, l) {
	if (!Ee(e, c.move)) return;
	let u = a.length;
	Gt(e, n, r, i, a, o, s, c, l);
	for (let e = u; e < a.length; e++) a[e].via = t;
}
function Ht(e, t, n) {
	for (let r = 0; r < 8; r++) {
		let i = W[t * 8 + r];
		if (i >= 0 && e[i] && T(e[i]) === n) return !0;
	}
	return !1;
}
var Ut = [
	5,
	12,
	8,
	4,
	3,
	2,
	7,
	9,
	10,
	11
], Wt = (e) => e === 0 ? [
	56,
	57,
	58,
	59,
	60,
	61,
	62,
	63
] : [
	0,
	1,
	2,
	3,
	4,
	5,
	6,
	7
];
function Gt(e, t, n, r, i, a, o, s, c) {
	switch (e) {
		case "Freeze":
		case "IceWall": {
			let r = e === "Freeze" ? "freeze" : "ward", a = e === "Freeze";
			for (let e = 0; e < 64; e++) {
				let o = t[e];
				o && w(o) !== 6 && T(o) !== n === a && i.push({
					from: e,
					to: e,
					captures: [],
					power: r
				});
			}
			return;
		}
		case "Strike": {
			let e = J.strikeMode === "capture";
			Lt(i, a, o);
			for (let r = 0; r < 64; r++) {
				let a = t[r];
				if (a && T(a) === n && w(a) !== 6 && (w(a) !== 1 || J.strikePawns)) for (let [o, s] of A) for (let c = N(r, o, s); c >= 0; c = N(c, o, s)) {
					let o = t[c], s = w(a) === 1 && (D(c) === 0 || D(c) === 7), l = Ft[r * 64 + c];
					if (!o) {
						!e && !s && F(a, c) && !(l & 1) && i.push({
							from: r,
							to: c,
							captures: [],
							power: "strike"
						});
						continue;
					}
					if (J.strikeCaptures && T(o) !== n && w(o) !== 6 && z(a, w(o)) && !(w(a) === 1 && V(t, c, n ^ 1)) && (e || !s && F(a, c))) {
						let n = [c], o = zt(t, a, n);
						if (!(l & It(e, o))) {
							let t = {
								from: r,
								to: e ? r : c,
								captures: n,
								power: "strike"
							};
							o && (t.selfRemove = !0), i.push(t);
						}
					}
					break;
				}
			}
			return;
		}
		case "Haste":
			for (let e = a; e < o; e++) {
				let r = i[e];
				!r.selfRemove && (J.hasteCaptures || !r.captures.length) && !(J.hasteNoCheck && Zt(Xt(t, r, n), n)) && i.push({
					...r,
					power: "haste"
				});
			}
			return;
		case "Flight": {
			let e = n === 0 ? 0 : 32, r = n === 0 ? 0 : 7;
			for (let a = 0; a < 64; a++) {
				let o = t[a];
				if (!o || T(o) !== n || w(o) === 6) continue;
				let s = w(o) === 1;
				for (let n = e; n < e + 32; n++) t[n] || s && D(n) === r || !F(o, n) || i.push({
					from: a,
					to: n,
					captures: [],
					power: "flight"
				});
			}
			return;
		}
		case "Sacrifice": {
			if (!r) return;
			if (J.sacrificeBehind) {
				let e = 0, r = 0;
				for (let i = 0; i < 64; i++) {
					let a = t[i];
					a && w(a) !== 1 && w(a) !== 6 && (T(a) === n ? e++ : r++);
				}
				if (e >= r) return;
			}
			let e = [];
			for (let t = 1; t < 16; t++) Ke(t) && r[n * 16 + t] > 0 && e.push(t);
			if (!e.length) return;
			let a = C(1, n);
			for (let n = 0; n < 64; n++) if (t[n] === a) for (let t of e) i.push({
				from: n,
				to: n,
				captures: [],
				promo: t,
				power: "sacrifice"
			});
			return;
		}
		case "Salvation": {
			if (!r) return;
			let e = n === 0 ? 0 : 56;
			for (let a = 1; a < 16; a++) if (Ke(a) && r[n * 16 + a] > 0) for (let n = e; n < e + 8; n++) t[n] || i.push({
				from: n,
				to: n,
				captures: [],
				drop: a,
				power: "salvation"
			});
			return;
		}
		case "March": {
			let e = P(n), r = n === 0 ? 1 : 6, a = n === 0 ? 7 : 0, o = C(1, n);
			for (let n = 0; n < 64; n++) {
				if (t[n] !== o || D(n) === r) continue;
				let s = N(n, 0, e), c = s < 0 ? -1 : N(s, 0, e);
				if (!(c < 0 || t[s] || t[c])) {
					if (D(c) === a) for (let e of se[J.promotionSet]) i.push({
						from: n,
						to: c,
						captures: [],
						promo: e,
						power: "march"
					});
					else i.push({
						from: n,
						to: c,
						captures: [],
						power: "march"
					});
				}
			}
			return;
		}
		case "Leap":
		case "Vault": {
			let r = e === "Vault", s = r ? "vault" : "leap";
			for (let e = 0; e < 64; e++) {
				let c = t[e];
				if (!c || T(c) !== n) continue;
				let l = w(c), u = l === 4 ? le : l === 3 ? ue : l === 5 ? A : null;
				if (u) {
					r && Rt(i, a, o, e);
					for (let [a, o] of u) {
						let l = !1;
						for (let u = N(e, a, o); u >= 0; u = N(u, a, o)) {
							let a = t[u];
							if (!a) {
								l && !(r && G[u]) && i.push({
									from: e,
									to: u,
									captures: [],
									power: s
								});
								continue;
							}
							if (r ? !l : T(a) === n && w(a) === 1) {
								l = !0;
								continue;
							}
							l && T(a) !== n && w(a) !== 6 && z(c, w(a)) && !(r && G[u]) && i.push({
								from: e,
								to: u,
								captures: [u],
								power: s
							});
							break;
						}
					}
				}
			}
			return;
		}
		case "Mimic": {
			let e = 0;
			for (let r = 0; r < 64; r++) {
				let i = t[r];
				i && T(i) === n && (e |= 1 << w(i));
			}
			e &= -67;
			for (let r = 0; r < 64; r++) {
				let s = t[r];
				if (!s || T(s) !== n || w(s) === 6 || w(s) === 1) continue;
				let c = e & ~(1 << w(s));
				if (c) {
					Rt(i, a, o, r);
					for (let e = 1; e < 16; e++) if (c >> e & 1) {
						Pt.length = 0, pt(t, r, "all", Pt, C(e, n), "single");
						for (let e of Pt) e.captures.length || e.swap || e.shove || e.selfRemove || G[e.to] || !F(s, e.to) || (G[e.to] = 1, i.push({
							from: r,
							to: e.to,
							captures: [],
							power: "mimic"
						}));
					}
				}
			}
			return;
		}
		case "Curse":
			for (let e = 0; e < 64; e++) {
				let r = t[e];
				if (!r || T(r) === n || w(r) === 6) continue;
				let a = w(r) === 1;
				for (let n = 0; n < 8; n++) {
					let o = W[e * 8 + n];
					o < 0 || t[o] || a && (D(o) === 0 || D(o) === 7) || !F(r, o) || i.push({
						from: e,
						to: o,
						captures: [],
						power: "curse"
					});
				}
			}
			return;
		case "Rage":
		case "RageB": {
			let t = e === "Rage" ? "rage" : "rageb";
			for (let e = a; e < o; e++) i[e].selfRemove || i.push({
				...i[e],
				power: t
			});
			return;
		}
		case "Rally":
			for (let e = a; e < o; e++) i[e].captures.length || i.push({
				...i[e],
				power: "rally"
			});
			return;
		case "Firewall":
		case "Growth":
		case "GrowthB": {
			if (e !== "Firewall" && (s.drawn >= J.piles[n].length || Oe(n, s.drawn) >= 8)) return;
			let r = B(t, n);
			r >= 0 && i.push({
				from: r,
				to: r,
				captures: [],
				power: e === "Firewall" ? "firewall" : e === "Growth" ? "growth" : "growthb"
			});
			return;
		}
		case "Rescue":
			s.rescue >= 0 && i.push({
				from: s.rescue,
				to: s.rescue,
				captures: [],
				power: "rescue"
			});
			return;
		case "FirewallB":
			for (let e = 0; e < 64; e++) {
				let r = t[e];
				if (r && T(r) === n && w(r) !== 6) for (let a = 0; a < 8; a++) {
					let o = W[e * 8 + a], s = o < 0 ? 0 : t[o];
					s && T(s) !== n && w(s) !== 6 && (w(r) !== 1 || D(o) !== 0 && D(o) !== 7) && (w(s) !== 1 || D(e) !== 0 && D(e) !== 7) && F(r, o) && F(s, e) && i.push({
						from: e,
						to: o,
						captures: [],
						swap: !0,
						power: "firewallb"
					});
				}
			}
			return;
		case "EarthQuake":
		case "EarthQuakeB": {
			let r = e === "EarthQuake" ? "quake" : "quakeb";
			for (let a = 0; a < 64; a++) {
				if (e === "EarthQuakeB" && !Ht(t, a, n)) continue;
				let o = null;
				for (let e = 0; e < 8; e++) {
					let n = W[a * 8 + e], r = n < 0 ? 0 : t[n];
					if (!r || w(r) === 6) continue;
					let i = W[n * 8 + e];
					i < 0 || t[i] || w(r) === 1 && (D(i) === 0 || D(i) === 7) || !F(r, i) || (o ??= []).push({
						from: n,
						to: i
					});
				}
				o && i.push({
					from: a,
					to: a,
					captures: [],
					pushes: o,
					power: r
				});
			}
			return;
		}
		case "Burn":
		case "FireStarter": {
			let r = e === "Burn" ? j : Wt(n), s = e === "Burn" ? "burn" : "firestarter";
			for (let e = 0; e < 64; e++) {
				let c = t[e];
				if (!c || T(c) !== n || w(c) === 6 || w(c) === 1) continue;
				let l = !1;
				for (let [u, d] of A) for (let f = N(e, u, d); f >= 0; f = N(f, u, d)) {
					let u = t[f];
					if (u) {
						T(u) !== n && w(u) !== 6 && r.includes(f) && z(c, w(u)) && (l ||= (Rt(i, a, o, e), !0), G[f] || i.push({
							from: e,
							to: f,
							captures: [f],
							power: s,
							...zt(t, c, [f]) ? { selfRemove: !0 } : {}
						}));
						break;
					}
				}
			}
			return;
		}
		case "Control":
			for (let e = 0; e < 64; e++) {
				let r = t[e];
				if (!r || T(r) !== n || w(r) === 6 || w(r) === 1) continue;
				let s = 0;
				for (let r = 0; r < 8; r++) {
					let i = W[e * 8 + r], a = i < 0 ? 0 : t[i];
					a && T(a) === n && (s |= 1 << w(a));
				}
				if (s &= ~(66 | 1 << w(r)), !s) continue;
				Rt(i, a, o, e);
				let l = /* @__PURE__ */ new Set();
				for (let a = 1; a < 16; a++) if (s >> a & 1) {
					Pt.length = 0, pt(t, e, "all", Pt, C(a, n), c);
					for (let n of Pt) {
						if (n.swap || n.shove || n.to !== e && !F(r, n.to) || n.captures.some((e) => w(t[e]) === 6 || !z(r, w(t[e]))) || n.to !== e && (!n.captures.length || n.captures.length === 1 && n.captures[0] === n.to) && G[n.to]) continue;
						let a = `${n.to}:${n.captures.join(",")}`;
						if (l.has(a)) continue;
						l.add(a);
						let { selfRemove: o, ...s } = n;
						i.push({
							...s,
							from: e,
							power: "control",
							...zt(t, r, n.captures) ? { selfRemove: !0 } : {}
						});
					}
				}
			}
			return;
		case "Morph":
		case "MorphB": {
			let r = e === "Morph" ? "morph" : "morphb", a = t.includes(C(11, n)), o = !1;
			for (let e = 0; e < 64; e++) t[e] && T(t[e]) === n && w(t[e]) === 9 && (o = !0);
			for (let s = 0; s < 64; s++) {
				let c = t[s];
				if (c && T(c) === n && w(c) !== 6 && w(c) !== 1) for (let t of Ut) t === w(c) || t === 11 && a || t === 9 && o || t === 5 && e === "MorphB" || !F(C(t, n), s) || i.push({
					from: s,
					to: s,
					captures: [],
					promo: t,
					power: r
				});
			}
			return;
		}
		case "Spawn":
		case "SpawnK":
		case "Spawn2":
		case "SpawnK2": {
			let r = e === "SpawnK" || e === "SpawnK2", a = e === "Spawn2" || e === "SpawnK2", o = r ? a ? "spawnk2" : "spawnk" : a ? "spawn2" : "spawn", s = [];
			if (r) {
				let e = B(t, n);
				if (e < 0) return;
				for (let n = -1; n <= 1; n++) for (let r = -1; r <= 1; r++) {
					let i = r || n ? N(e, r, n) : -1;
					i >= 0 && !t[i] && D(i) !== 0 && D(i) !== 7 && s.push(i);
				}
			} else {
				let e = n === 0 ? 8 : 48;
				for (let n = e; n < e + 8; n++) t[n] || s.push(n);
			}
			if (a) for (let e = 0; e < s.length; e++) for (let t = e + 1; t < s.length; t++) i.push({
				from: s[e],
				to: s[e],
				captures: [],
				drop: 1,
				drop2: s[t],
				power: o
			});
			else for (let e of s) i.push({
				from: e,
				to: e,
				captures: [],
				drop: 1,
				power: o
			});
			return;
		}
		case "MorphP":
			for (let e = 0; e < 64; e++) {
				let r = t[e];
				r && T(r) === n && w(r) === 1 && i.push({
					from: e,
					to: e,
					captures: [],
					promo: 2,
					power: "morphp"
				}, {
					from: e,
					to: e,
					captures: [],
					promo: 3,
					power: "morphp"
				});
			}
			return;
		case "SkyLift":
		case "MorphS": {
			let r = e === "MorphS" ? "morphs" : "skylift";
			for (let e = 0; e < 64; e++) {
				let a = t[e];
				if (a && T(a) === n && w(a) !== 6 && w(a) !== 1) for (let o = e + 1; o < 64; o++) {
					let s = t[o];
					s && T(s) === n && w(s) !== 6 && w(s) !== 1 && w(s) !== w(a) && F(a, o) && F(s, e) && i.push({
						from: e,
						to: o,
						captures: [],
						swap: !0,
						power: r
					});
				}
			}
			return;
		}
	}
}
function Kt(e, t) {
	if (!e.pushes?.some((e) => e.from === t)) return e;
	let n = e.pushes.filter((e) => e.from !== t);
	return n.length ? {
		...e,
		pushes: n
	} : null;
}
function qt(e, t, n, r, i = 0, a = !1, o = !1, s) {
	if (t === void 0 || t < 0) return;
	let c = Le(e, n, a);
	if (!c) return;
	let l = !s || s[t] !== 0 && T(s[t]) === e, u = i;
	for (let e = i; e < r.length; e++) {
		let n = r[e], i;
		c === "frozen" ? (i = n.from === t && n.power !== "ward" && n.power !== "freeze" && n.power !== "curse" && !He(n) && !n.drop && !n.pushes || n.swap === !0 && n.to === t && n.power !== "firewallb" || n.shove?.from === t || n.castle?.from === t, !i && l && n.pushes && (n = Kt(n, t), i = !n)) : i = o ? n.captures.length > 0 || n.power === "curse" || n.power === "firewallb" : n.captures.includes(t) || n.power === "curse" && n.from === t || n.power === "firewallb" && n.to === t, i || (r[u++] = n);
	}
	r.length = u;
}
function Jt(e, t, n, r, i) {
	if (t === void 0 || t < 0 || !L(e).length || Le(e ^ 1, e, n) !== "frozen") return;
	let a = !i || i[t] !== 0 && T(i[t]) !== e, o = 0;
	for (let e = 0; e < r.length; e++) {
		let n = r[e];
		n.power === "curse" && n.from === t || n.power === "firewallb" && n.to === t || a && n.pushes && !(n = Kt(n, t)) || (r[o++] = n);
	}
	r.length = o;
}
function Yt(e, t, n, r, i = 0, a = "paths") {
	let o = r.length;
	if (i === 3) {
		let i = T(e[t]);
		for (let o = 0; o < 64; o++) o !== t && e[o] && T(e[o]) === i && mt(e, o, n, r, a);
		let s = o;
		for (let e = o; e < r.length; e++) {
			let n = r[e];
			!n.captures.length && !(n.swap && n.to === t) && n.shove?.from !== t && (r[s++] = n);
		}
		r.length = s, n === "all" && r.push({
			from: t,
			to: t,
			captures: [],
			pass: !0
		});
		return;
	}
	mt(e, t, n, r, a);
	let s = !i && (J.hasteSecond === "quiet" || !J.hasteCaptures), c = !i && (J.hasteApart || J.hasteNoThreat || J.hasteNoForward || J.hasteNoCheck), l = T(e[t]), u = o;
	for (let t = o; t < r.length; t++) {
		let n = r[t];
		(i !== 2 || n.captures.length) && (s ? n.captures.length === 0 : !n.captures.some((t) => w(e[t]) === 6)) && (!c || Qt(e, n, l)) && (r[u++] = n);
	}
	r.length = u, n === "all" && r.push({
		from: t,
		to: t,
		captures: [],
		pass: !0
	});
}
var Xt = (e, t, n) => bt({
	board: e,
	turn: n,
	halfmove: 0,
	ply: 0
}, t).board;
function Zt(e, t) {
	let n = B(e, t ^ 1);
	return n >= 0 && Dt(e, n, t);
}
function Qt(e, t, n) {
	if (J.hasteNoForward && (D(t.to) - D(t.from)) * P(n) > 0) return !1;
	let r = Xt(e, t, n);
	if (J.hasteApart) for (let e = 0; e < 8; e++) {
		let i = W[t.to * 8 + e];
		if (i >= 0 && r[i] && T(r[i]) !== n) return !1;
	}
	if (J.hasteNoThreat) {
		let e = [];
		if (mt(r, t.to, "captures", e), e.length) return !1;
	}
	return !J.hasteNoCheck || !Zt(r, n);
}
function $t(e, t, n) {
	if (!t || !J.freezeQuiet || I(e) !== "Freeze") return;
	let r = 0;
	for (let e = 0; e < n.length; e++) n[e].captures.length || (n[r++] = n[e]);
	n.length = r;
}
function en(e, t, n) {
	if (J.guardReserve === "off") return;
	let r = C(9, t);
	if (J.guardReserve === "any") {
		for (let t = 0; t < 64; t++) !e[t] && F(r, t) && n.push({
			from: t,
			to: t,
			captures: [],
			drop: 9
		});
		return;
	}
	let i = J.guardReserve === "rank12" ? 2 : 1;
	for (let a = 0; a < i; a++) {
		let i = (t === 0 ? a : 7 - a) * 8;
		for (let t = i; t < i + 8; t++) !e[t] && F(r, t) && n.push({
			from: t,
			to: t,
			captures: [],
			drop: 9
		});
	}
}
var tn = [
	{
		king: 4,
		to: 6,
		rook: 7,
		rookTo: 5,
		empty: [5, 6]
	},
	{
		king: 4,
		to: 2,
		rook: 0,
		rookTo: 3,
		empty: [
			1,
			2,
			3
		]
	},
	{
		king: 60,
		to: 62,
		rook: 63,
		rookTo: 61,
		empty: [61, 62]
	},
	{
		king: 60,
		to: 58,
		rook: 56,
		rookTo: 59,
		empty: [
			57,
			58,
			59
		]
	}
], K = (() => {
	let e = /* @__PURE__ */ new Uint8Array(64);
	return tn.forEach((t, n) => {
		e[t.king] |= 1 << n, e[t.rook] |= 1 << n;
	}), e;
})();
function nn(e) {
	let t = 0;
	return tn.forEach((n, r) => {
		let i = r >> 1;
		e[n.king] === C(6, i) && e[n.rook] === C(4, i) && (t |= 1 << r);
	}), t;
}
function rn(e, t) {
	if (!e || He(t)) return e;
	let n = t.pushes || t.to === t.from && !t.swap && t.promo === void 0 ? 0 : K[t.from] | K[t.to];
	for (let e = 0; e < t.captures.length; e++) n |= K[t.captures[e]];
	if (t.shove && (n |= K[t.shove.from] | K[t.shove.to]), t.pushes) for (let e of t.pushes) n |= K[e.from] | K[e.to];
	return t.drop2 !== void 0 && (n |= K[t.drop2]), e & ~n;
}
function an(e, t, n) {
	if (t.power || t.drop || Math.abs(t.to - t.from) !== 16 || e[t.to] !== C(1, n) || D(t.from) !== (n === 0 ? 1 : 6) || I(n) === "Darkness" || I(n ^ 1) === "Darkness") return -1;
	let r = C(1, n ^ 1), i = E(t.to);
	return i > 0 && e[t.to - 1] === r || i < 7 && e[t.to + 1] === r ? t.from + t.to >> 1 : -1;
}
function on(e, t, n, r, i, a) {
	if (i === "attacks") return;
	let o = a.length;
	if (r >= 0 && I(t) !== "Darkness") {
		let n = r - 8 * P(t), i = C(1, t), s = E(n);
		!e[r] && e[n] === C(1, t ^ 1) && !V(e, n, t ^ 1) && (s > 0 && e[n - 1] === i && z(i, 1) && a.push({
			from: n - 1,
			to: r,
			captures: [n]
		}), s < 7 && e[n + 1] === i && z(i, 1) && a.push({
			from: n + 1,
			to: r,
			captures: [n]
		})), Ye() && Qe(e, a, o);
	}
	if (i !== "all" || !(n & (t === 0 ? 3 : 12))) return;
	let s = t ^ 1;
	for (let r = t * 2; r < t * 2 + 2; r++) {
		let i = tn[r];
		n & 1 << r && e[i.king] === C(6, t) && e[i.rook] === C(4, t) && !i.empty.some((t) => e[t]) && (Dt(e, i.king, s) || Dt(e, i.rookTo, s) || a.push({
			from: i.king,
			to: i.to,
			captures: [],
			castle: {
				from: i.rook,
				to: i.rookTo
			}
		}));
	}
}
function sn(e, t) {
	let n = B(e, t);
	return {
		from: n,
		to: n,
		captures: [],
		pass: !0
	};
}
function cn(e, t = "all") {
	let n = [], r = e.turn;
	if (e.haste !== void 0) Yt(e.board, e.haste, t, n, e.rage);
	else {
		for (let i = 0; i < 64; i++) e.board[i] && T(e.board[i]) === r && mt(e.board, i, t, n);
		J.classicChess && on(e.board, r, e.castle ?? 0, e.ep ?? -1, t, n), t === "all" && e.waiting?.[r] && en(e.board, r, n), e.free ? ($t(r, !0, n), t === "all" && n.push(sn(e.board, r))) : t === "all" && Nt(e.board, r, e.used?.[r] ?? 0, e.lost, n, 0, n.length, jt(e, r));
	}
	let i = e.marks?.[r ^ 1], a = e.marks?.[r];
	return i && i.left !== 0 && qt(r, i.sq, r ^ 1, n, 0, i.ward, i.all, e.board), a && a.left !== 0 && Jt(r, a.sq, a.ward, n, e.board), n;
}
function ln(e, t = "all") {
	let n = J.secondPlayerDoubleFirstTurn && e.ply === 1;
	return cn(e, t).filter((t) => {
		let r = bt(e, t);
		return !At(r, e.turn) && (!n || !At(r, e.turn ^ 1));
	});
}
function un(e) {
	let t = 0, n = 0, r = 0, i = -1, a = [0, 0];
	for (let o = 0; o < 64; o++) {
		let s = e[o];
		if (!s) continue;
		let c = w(s);
		if (c !== 6) {
			if (c === 1 || c === 4 || c === 5 || c === 7 || c === 10 || c === 11 || c === 13 || c === 15 || c === 12 && !J.ogreNoCapture || c === 9 && J.guardCaptures === "any" || c === 8 && J.paladinChecks) return !1;
			if (c !== 3 && c !== 2 && c !== 14) {
				a[T(s)]++;
				continue;
			}
			if (t |= 1 << T(s), n++, c === 3) {
				let e = E(o) + D(o) & 1;
				if (i !== -1 && i !== e) return !1;
				i = e, r++;
			}
			if (t === 3 && r !== n) return !1;
		}
	}
	if (r !== n && n > 1 || n && (a[0] || a[1])) return !1;
	let o = I(0), s = I(1);
	return !(!J.mercyCaptures && (o === "Mercy" || s === "Mercy") || J.deathTouchReach && (o === "DeathTouch" || s === "DeathTouch") || J.darknessKingStep2 && J.darknessKingStepTakes && (o === "Darkness" || s === "Darkness") || r > 1 && (o === "Flight" || s === "Flight" || R("Flight") || R("Curse") || R("EarthQuake") || R("EarthQuakeB")));
}
function dn(e, t, n, r, i, a) {
	return !J.insufficientMaterial || !un(e) || J.guardCaptures === "any" && r && (r[0] > 0 || r[1] > 0) || J.guardReserve !== "off" && r && (r[0] > 0 || r[1] > 0) && e.some((e) => w(e) === 3 || w(e) === 2 || w(e) === 14) ? !1 : !fn(e, 0, t?.[0] ?? 0, i?.[0] ?? 0, n, a?.[1]) && !fn(e, 1, t?.[1] ?? 0, i?.[1] ?? 0, n, a?.[0]);
}
function fn(e, t, n, r, i, a) {
	if (!L(t).length) return I(t) === "Strike" && Pe(t, n);
	if (mn(t, n, r, a, "Strike")) return !0;
	if (i && mn(t, n, r, a, "Salvation")) {
		for (let e = 1; e < 16; e++) if (Ke(e) && i[t * 16 + e] > 0) return !0;
	}
	if (mn(t, n, r, a, "Morph") || mn(t, n, r, a, "MorphB")) {
		for (let n = 0; n < 64; n++) if (e[n] && T(e[n]) === t && w(e[n]) !== 6) return !0;
	}
	for (let e of pn) if (mn(t, n, r, a, e)) return !0;
	return !1;
}
var pn = [
	"Spawn",
	"SpawnK",
	"Spawn2",
	"SpawnK2"
];
function mn(e, t, n, r, i) {
	return Me(e, t, i, n) || r === i && Me(e, t, "Mirror", n) || (Me(e, t, "Growth", n) || Me(e, t, "GrowthB", n)) && J.piles[e].indexOf(i, n) >= 0;
}
function hn(e, t = () => ln(e)) {
	return B(e.board, e.turn) < 0 ? "checkmate" : t().length === 0 ? At(e) ? "checkmate" : "stalemate" : J.fiftyMove && e.halfmove >= 100 ? "draw50" : dn(e.board, e.used, e.lost, e.waiting, e.drawn, e.last) ? "drawMaterial" : "playing";
}
//#endregion
//#region src/rules/design.ts
var gn = {
	n: [0, 1],
	ne: [1, 1],
	e: [1, 0],
	se: [1, -1],
	s: [0, -1],
	sw: [-1, -1],
	w: [-1, 0],
	nw: [-1, 1]
}, _n = (e, t) => ({
	move: 1,
	captured: !!(e[t] & 32),
	card: !1
}), q = (e, t, n) => {
	let r = E(e) + t, i = D(e) + n;
	return r < 0 || r > 7 || i < 0 || i > 7 ? -1 : O(r, i);
}, vn = [
	[0, 1],
	[1, 1],
	[1, 0],
	[1, -1],
	[0, -1],
	[-1, -1],
	[-1, 0],
	[-1, 1]
];
function yn(e, t, n, r = _n(t, n)) {
	let i = T(t[n]), a = i === 1 ? 7 - D(n) : D(n);
	switch (e.on) {
		case "zone": return e.zone === "startRank" ? a === 1 : e.zone === "ownHalf" ? a <= 3 : e.zone === "enemyHalf" ? a >= 4 : e.zone === "lastRank" ? a === 7 : j.includes(n);
		case "near": return vn.some(([r, a]) => {
			let o = q(n, r, a), s = o >= 0 ? t[o] : 0;
			return s ? e.who === "enemy" ? T(s) !== i : T(s) === i && (e.who === "friend" || w(s) === (e.who === "king" ? 6 : " PNBRQKALGMSOCVT".indexOf(e.who))) : !1;
		});
		case "fromMove": return r.move >= e.n;
		case "beforeMove": return r.move < e.n;
		case "afterFirstCapture": return r.captured;
		case "afterCard": return r.card;
		default: return !0;
	}
}
var bn = {
	both: {
		m: !0,
		t: !0,
		s: !1
	},
	move: {
		m: !0,
		t: !1,
		s: !1
	},
	take: {
		m: !1,
		t: !0,
		s: !1
	},
	shoot: {
		m: !1,
		t: !1,
		s: !0
	},
	moveShoot: {
		m: !0,
		t: !1,
		s: !0
	}
};
function xn(e, t, n, r) {
	let i = e.like && e.rules.some((e) => e.does.a === "movesLike" && yn(e.when, t, n, r)), a = /* @__PURE__ */ new Map(), o = new Set(e.lines);
	for (let t of i ? [e, e.like] : [e]) {
		for (let e of t.squares) {
			let t = `${e.x},${e.y}`, n = a.get(t) ?? {
				x: e.x,
				y: e.y,
				m: !1,
				t: !1,
				s: !1
			}, r = bn[e.mark];
			a.set(t, {
				...n,
				m: n.m || r.m,
				t: n.t || r.t,
				s: n.s || r.s
			});
		}
		for (let e of t.lines) o.add(e);
	}
	return {
		can: a,
		lines: o
	};
}
function Sn(e, t, n) {
	let r = e.rules.find((e) => e.does.a === "cannotBeTaken");
	return r?.does.a === "cannotBeTaken" && r.when.on !== "always" && yn(r.when, t, n) ? r.does.by === "pawns" ? 1 : 4 : 0;
}
function Cn(e, t, n, r, i, a, o = _n(e, t)) {
	let s = T(e[t]), c = s === 1 ? -1 : 1, l = e[t] & -16 | 15, u = n === "all", d = (n) => i.rules.find((r) => r.does.a === n && yn(r.when, e, t, o))?.does, f = d("linesPass"), p = d("cannotTake"), m = n !== "attacks" && d("chain"), h = d("removedAfter"), g = i.rules.find((e) => e.does.a === "becomes"), { can: _, lines: v } = xn(i, e, t, o), y = (e) => p?.a === "cannotTake" && (p.what === "any" || p.what === "king" && e === 6 || p.what === "pawns" && e === 1) ? "cannotTake" : z(l, e) ? null : "guardImmune", b = (e, t, n = []) => {
		if (t < 0 || !e[t] || T(e[t]) === s) return !1;
		let r = y(w(e[t]));
		return r && a?.push({
			sq: t,
			why: r,
			caps: n
		}), !r;
	}, ee = r.length, te = (t) => h?.a === "removedAfter" && t.some((t) => h.what === "any" || w(e[t]) !== 1), ne = (e, t, n, r) => {
		for (let i of _.values()) if (i.t) {
			let a = q(t, i.x, i.y * c);
			b(e, a, n) && r(a);
		}
		for (let i of v) {
			let [a, o] = gn[i];
			for (let i = q(t, a, o * c); i >= 0; i = q(i, a, o * c)) {
				let t = e[i];
				if (t) {
					if (T(t) === s) {
						if (f) continue;
						break;
					}
					if (b(e, i, n) && r(i), f?.a !== "linesPass" || f.over !== "any") break;
				}
			}
		}
	}, S = (e) => {
		e.captures.length && te(e.captures) && (e.selfRemove = !0), r.push(e);
	}, re = (e, n) => {
		let r = n[n.length - 1];
		if (!m || w(e[r]) === 6 || te(n)) return;
		let i = new Uint8Array(e);
		i[r] = 0, i[t] = 0;
		let o = /* @__PURE__ */ new Set();
		ne(i, r, n, (e) => {
			if (w(i[e]) === 6) {
				a?.push({
					sq: e,
					why: "chain",
					caps: n
				});
				return;
			}
			if (o.has(e)) return;
			o.add(e);
			let r = [...n, e];
			S({
				from: t,
				to: e,
				captures: r
			}), re(i, r);
		});
	};
	for (let n of _.values()) {
		let r = q(t, n.x, n.y * c);
		r < 0 || (e[r] ? n.s && b(e, r) && S({
			from: t,
			to: t,
			captures: [r]
		}) : n.m && u && S({
			from: t,
			to: r,
			captures: []
		}));
	}
	if (u) for (let n of v) {
		let [r, i] = gn[n];
		for (let n = q(t, r, i * c); n >= 0; n = q(n, r, i * c)) if (!e[n]) S({
			from: t,
			to: n,
			captures: []
		});
		else {
			if (T(e[n]) === s) {
				if (f) continue;
				break;
			}
			if (f?.a === "linesPass" && f.over === "any") continue;
			break;
		}
	}
	let ie = /* @__PURE__ */ new Set();
	if (ne(e, t, [], (n) => {
		ie.has(n) || (ie.add(n), S({
			from: t,
			to: n,
			captures: [n]
		}), re(e, [n]));
	}), u && d("step2")) {
		let n = q(t, 0, c), i = q(t, 0, 2 * c);
		n >= 0 && i >= 0 && !e[n] && !e[i] && !r.some((e, t) => t >= ee && e.to === i && !e.captures.length) && S({
			from: t,
			to: i,
			captures: []
		});
	}
	let ae = d("swap"), oe = d("push");
	if (u) for (let [n, i] of vn) {
		let o = q(t, n, i * c), l = o >= 0 ? e[o] : 0;
		if (!l) continue;
		let u = w(l) === 6, d = q(o, n, i * c), f = (e) => w(l) === 1 && (D(e) === 0 || D(e) === 7);
		ae?.a === "swap" && T(l) === s == (ae.with === "friend") && (u ? a?.push({
			sq: o,
			why: "swap",
			caps: []
		}) : F(l, t) && !(ae.with === "friend" && f(t)) && r.push({
			from: t,
			to: o,
			captures: [],
			swap: !0
		})), oe?.a === "push" && d >= 0 && !e[d] && (u || !f(d)) && (u ? a?.push({
			sq: o,
			why: "push",
			caps: []
		}) : r.push({
			from: t,
			to: oe.then === "follow" ? o : t,
			captures: [],
			shove: {
				from: o,
				to: d
			}
		}));
	}
	if (g?.does.a !== "becomes") return;
	let se = (g.does.into === "choice" ? [
		"Q",
		"R",
		"B",
		"N"
	] : [g.does.into]).map((e) => x.indexOf(e)), C = s === 1 ? 0 : 7, E = r.splice(ee);
	for (let e of E) if (!e.selfRemove && !e.swap && (g.when.on === "firstTake" ? e.captures.length > 0 && !o.captured : D(e.to) === C && e.to !== t)) for (let t of se) r.push({
		...e,
		promo: t
	});
	else r.push(e);
}
//#endregion
//#region src/workshop/model.ts
var wn = Object.keys(_), Tn = [
	"n",
	"ne",
	"e",
	"se",
	"s",
	"sw",
	"w",
	"nw"
], En = [
	"n",
	"e",
	"s",
	"w"
], Dn = [
	"ne",
	"se",
	"sw",
	"nw"
], On = "3 of 3 rules. Remove one to add another.";
function kn(e, t, n) {
	let r = n === "one" ? [[e, t]] : n === "lr" ? [[e, t], [-e, t]] : [
		[e, t],
		[-e, t],
		[e, -t],
		[-e, -t],
		[t, e],
		[-t, e],
		[t, -e],
		[-t, -e]
	];
	return [...new Map(r.map((e) => [e.join(), e])).values()];
}
var An = (e, t, n = "all") => e.flatMap(([e, t]) => kn(e, t, n)).map(([e, n]) => ({
	x: e,
	y: n,
	mark: t
})), jn = (e) => An([[0, 1], [1, 1]], e), Mn = () => An([[1, 2]], "both");
[...An([[1, 1]], "take", "lr")], Mn(), [...Dn], [...En], [...Tn], [
	...An([[0, 1]], "move"),
	...An([[1, 1]], "move"),
	...An([
		[0, 2],
		[2, 0],
		[0, -2],
		[2, 2]
	], "shoot", "lr")
], [...Tn], jn("move"), jn("both"), jn("both"), jn("both");
var Nn = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
m.map((e) => e.a);
function Pn(e) {
	if (e.rules.length > 3) return On;
	if (new Set(e.rules.map((e) => e.does.a)).size < e.rules.length) return "Already in this piece.";
	for (let t of e.rules) if (!ne(t)) return "That choice does not fit this rule.";
	return e.rules.some((e) => e.does.a === "cannotBeTaken" && e.does.by === "allButKing") && c(e) ? "Only a king can take this piece, so it cannot take. Remove that rule first." : null;
}
var Fn = (e) => !e.squares.length && !e.lines.length && !e.rules.some((e) => e.does.a === "movesLike" || e.does.a === "step2"), In = (e) => new TextDecoder().decode(Uint8Array.from(atob(e.replace(/-/g, "+").replace(/_/g, "/")), (e) => e.charCodeAt(0))), Ln = /^[\p{L}\p{N} '()-]{1,18}$/u, Rn = [
	"Frost",
	"Flame",
	"Stratus",
	"Mud",
	"Spirit",
	"Shadow"
], zn = (e) => Number.isInteger(e) && Math.abs(e) <= 3, Bn = (e) => Ln.test(e) && e.trim() === e;
function Vn(e) {
	let { squares: t, lines: n, rules: i, look: a, letter: o } = e;
	if (typeof o != "string" || o.length !== 1 || !"DFHIJUWXYZ".includes(o) || !(b(a, [
		"body",
		"auto",
		"glow",
		"army"
	]) || b(a, [
		"body",
		"auto",
		"glow",
		"army",
		"figure"
	])) || !wn.concat("token").includes(a.body) || a.figure !== void 0 && (typeof a.figure != "string" || !r(a.figure)) || typeof a.auto != "boolean" || !(a.glow === null || Rn.includes(a.glow)) || a.army !== 0 && a.army !== 1 || !Array.isArray(t) || t.length > 48 || !Array.isArray(n) || !Array.isArray(i) || i.length > 3) return !1;
	let s = [
		"both",
		"move",
		"take",
		"shoot",
		"moveShoot"
	];
	return !t.every((e) => b(e, [
		"x",
		"y",
		"mark"
	]) && zn(e.x) && zn(e.y) && (e.x || e.y) && s.includes(e.mark)) || new Set(t.map((e) => `${e.x},${e.y}`)).size !== t.length || !n.every((e) => Tn.includes(e)) || new Set(n).size !== n.length ? !1 : i.every((e) => ne(e));
}
function Hn(e) {
	if (e.length > 4e3 || !/^[\w-]+$/.test(e)) return null;
	let t;
	try {
		t = JSON.parse(In(e));
	} catch {
		return null;
	}
	if (!b(t, [
		"kind",
		"squares",
		"lines",
		"rules",
		"name",
		"look",
		"letter"
	]) || t.kind !== "piece" || typeof t.name != "string" || !Bn(t.name) || !Vn(t)) return null;
	let n = {
		v: 1,
		kind: "piece",
		id: Nn(),
		name: t.name,
		named: !0,
		look: t.look,
		letter: t.letter,
		ownLetter: !0,
		squares: t.squares,
		lines: t.lines,
		rules: t.rules,
		from: [],
		updated: Date.now()
	};
	return Pn(n) || Fn(n) ? null : n;
}
//#endregion
//#region src/rules/rules.ts
var Un = /* @__PURE__ */ "Mimic.Vault.Curse.SkyLift.Salvation.Rage.RageB.Mirror.MirrorB.Firewall.FirewallB.EarthQuake.EarthQuakeB.Burn.FireStarter.Control.Rescue.Growth.GrowthB.Rally.Morph.MorphB.Spawn.SpawnK.Spawn2.SpawnK2.MorphP.MorphS".split("."), Wn = Object.freeze({
	Frost: ["Freeze", "IceWall"],
	Flame: ["Strike", "Haste"],
	Stratus: ["Flight", "Sacrifice"],
	Mud: ["March", "Leap"],
	Spirit: ["HolyLight", "Mercy"],
	Shadow: ["DeathTouch", "Darkness"]
}), Gn = Object.freeze({
	Freeze: "freezeUses",
	IceWall: "iceWallUses",
	Strike: "strikeUses",
	Haste: "hasteUses",
	Flight: "flightUses",
	Sacrifice: "sacrificeUses",
	March: "marchUses",
	Leap: "leapUses"
}), Kn = [...Object.keys(Gn), ...Un];
function qn(e) {
	let t = e.trim();
	if (!t || t === "none" || t === "-") return null;
	let [n = "", r = ""] = t.split(":"), i = Object.keys(Wn).find((e) => e.toLowerCase() === n.toLowerCase());
	if (!i) throw Error(`unknown king "${n}" (${Object.keys(Wn).join(" | ")} | none)`);
	let a = Wn[i].find((e) => e.toLowerCase() === r.toLowerCase());
	if (!a) throw Error(`king ${i} has no power "${r}" (${Wn[i].join(" | ")})`);
	return {
		king: i,
		power: a
	};
}
function Jn(e) {
	let t = e.split(","), n = qn(t[0] ?? "");
	return [n, t.length > 1 ? qn(t[1]) : n];
}
var Yn = Object.freeze({
	archerChecks: !0,
	beastChains: !0,
	guardImmune: !0,
	guardCaptures: "none",
	guardStep: 1,
	guardDoubleFirst: "off",
	guardNoSecondRank: !1,
	guardNoCapital: !1,
	guardReserve: "off",
	capitalSanctuary: !1,
	capitalNoCapture: !1,
	guardCapitalStep: !1,
	guardNextToKing: !0,
	pawnCapitalCapture: !1,
	guardCaptureLimit: 0,
	archerMove: "any",
	archerShots: "far2",
	beastMove: "any",
	beastCapture: "adjacent",
	beastCaptureForward: !0,
	maesterLongSwap: !0,
	maesterKingSwapAnywhere: !1,
	maesterSwapAny: !1,
	maesterSwapEnemy: !1,
	maesterStep: 1,
	paladinKamikaze: "nonPawn",
	paladinChecks: !1,
	deathTouchMoves: !1,
	paladinReturn: !1,
	paladinJumpsFriends: !0,
	paladinBlockedByEnemies: !0,
	secondPlayerDoubleFirstTurn: !1,
	ogreHop: !1,
	ogreStep2: !1,
	ogreMode: "push",
	ogreNoCapture: !1,
	ogreShoveFriends: "both",
	strikeMode: "move",
	strikeCaptures: !0,
	freezeUses: 2,
	iceWallUses: 2,
	hasteSecond: "any",
	hasteCaptures: !0,
	hasteApart: !1,
	hasteNoThreat: !1,
	hasteNoForward: !1,
	hasteNoCheck: !1,
	markFree: !1,
	freezeQuiet: !1,
	markTurns: 1,
	mercyCaptures: !1,
	mercyAura: !1,
	strikePawns: !0,
	sacrificeBehind: !1,
	holyLightTakesPawns: !1,
	holyLightAura: !1,
	darknessKeep: !1,
	holyLightKnights: !1,
	holyLightShelter: !1,
	holyLightShelterOrtho: !1,
	mercyAuraOrtho: !1,
	mercyAuraPawns: !1,
	mercyAuraPawnsTake: !1,
	mercyTakesPawns: !1,
	mercyNoJump: !1,
	darknessMoves: !1,
	darknessTakeAhead: !1,
	darknessStepDiag: !1,
	darknessShelter: !1,
	darknessShelterPawnsTake: !1,
	darknessPawnArmor: !1,
	darknessAuraPawns: !1,
	darknessKingStep2: !1,
	darknessKingStepSafe: !1,
	darknessKingStepTakes: !1,
	deathTouchReach: !1,
	deathTouchReachOrtho: !1,
	deathTouchReachNoBack: !1,
	deathTouchReachForwardBack: !1,
	deathTouchReachPieces: !1,
	strikeUses: 1,
	hasteUses: 1,
	flightUses: 1,
	sacrificeUses: 1,
	marchUses: 3,
	leapUses: 3,
	reaverStep: "ortho",
	catapultCapture: "stay",
	kings: [null, null],
	hands: [[], []],
	piles: [[], []],
	fromMove: {},
	bishopsOppositeColours: !0,
	classicChess: !1,
	promotionSet: "standard",
	fiftyMove: !0,
	threefold: !0,
	insufficientMaterial: !0,
	design: null
}), J = { ...Yn }, Xn = Object.freeze({
	...Yn,
	archerMove: "ortho",
	archerShots: "classic",
	beastCaptureForward: !1,
	beastMove: "forward",
	paladinKamikaze: "always",
	guardNextToKing: !1,
	promotionSet: "anyNonKing"
}), Zn = Object.freeze({
	...Xn,
	archerMove: "fwdBack",
	archerShots: "forward3",
	beastMove: "diagFwdBack",
	beastCapture: "diagForward"
}), Qn = Object.freeze({
	markFree: !0,
	freezeUses: 1,
	hasteCaptures: !1,
	strikePawns: !1,
	strikeCaptures: !1,
	mercyAura: !0,
	mercyAuraPawnsTake: !0,
	mercyTakesPawns: !0,
	marchUses: 0,
	holyLightTakesPawns: !0,
	holyLightShelter: !0,
	holyLightShelterOrtho: !0,
	darknessMoves: !0,
	darknessKingStep2: !0,
	deathTouchReach: !0,
	deathTouchReachOrtho: !0,
	deathTouchReachForwardBack: !0
}), $n = [
	"fromMove",
	"beforeMove",
	"afterCard"
], er = ["", null];
function tr() {
	let e = J.design?.code ?? "";
	return er[0] !== e && (er = [e, e ? Hn(e) : null]), er[1];
}
function nr(e) {
	Object.assign(J, Yn, e);
	for (let e of [0, 1]) {
		let t = J.kings[e]?.power, n = t && Gn[t], r = !!n && (t !== "March" && t !== "Leap" || J[n] !== 0);
		if (J.hands[e].length && r) throw Error(`side ${e} has a hand and the king power ${t}: card mode plays kings without spendable powers`);
		if (t && t in J.fromMove && !r) throw Error(`fromMove: ${t} is always on for side ${e}; only a spendable power or a card can wait for a move`);
	}
	for (let e of Object.keys(J.fromMove)) if (!Kn.includes(e)) throw Error(`fromMove: ${e} is always on; only a spendable power or a card can wait for a move`);
	let t = J.design && Pn(J.design), n = J.design?.rules.find((e) => $n.includes(e.when.on));
	if (t) throw Error(`design: ${t}`);
	if (n) throw Error(`design: the When "${n.when.on}" needs the game's history, which version 1 does not keep`);
	return J;
}
//#endregion
//#region src/rules/setup.ts
var rr = "QOLRRBBNNAAGMMS";
function ir(e, t) {
	for (let n = e.length - 1; n > 0; n--) {
		let r = Math.floor(t() * (n + 1));
		[e[n], e[r]] = [e[r], e[n]];
	}
	return e;
}
function ar(e = Math.random, t = rr, n = J) {
	for (;;) {
		let r = ir([...ir(t.split(""), e).slice(0, 7), "K"], e), i = r.indexOf("K"), a = r.indexOf("G");
		if (n.guardNextToKing && a >= 0 && Math.abs(a - i) !== 1) {
			let t = [i - 1, i + 1].filter((e) => e >= 0 && e < 8), n = t[t.length > 1 ? Math.floor(e() * 2) : 0];
			[r[a], r[n]] = [r[n], r[a]];
		}
		let o = r.flatMap((e, t) => e === "B" ? [t] : []);
		if (!(n.bishopsOppositeColours && o.length === 2 && (o[0] + o[1]) % 2 == 0)) return r.join("");
	}
}
function or(e) {
	if (J.guardReserve === "off") return e;
	let t = new Uint8Array(e.board), n = [e.waiting?.[0] ?? 0, e.waiting?.[1] ?? 0];
	for (let e = 0; e < 8; e++) for (let r of [0, 1]) {
		let i = O(e, r === 0 ? 0 : 7);
		t[i] && w(t[i]) === 9 && T(t[i]) === r && (t[i] = 0, n[r]++);
	}
	return n[0] || n[1] ? {
		...e,
		board: t,
		waiting: n
	} : e;
}
function sr(e = ar()) {
	if (!/^[A-Z]{8}$/.test(e) || e.split("K").length !== 2) throw Error(`bad back rank ${e}`);
	let t = /* @__PURE__ */ new Uint8Array(64);
	for (let n = 0; n < 8; n++) {
		let r = x.indexOf(e[n]);
		if (r <= 0) throw Error(`bad piece letter ${e[n]}`);
		t[O(n, 0)] = C(r, 0), t[O(n, 7)] = C(r, 1), t[O(n, 1)] = C(1, 0), t[O(n, 6)] = C(1, 1);
	}
	let n = {
		board: t,
		turn: 0,
		halfmove: 0,
		ply: 0,
		move: 1
	};
	return J.classicChess && nn(t) && (n.castle = nn(t)), or(n);
}
function cr(e) {
	let t = [];
	for (let n = 7; n >= 0; n--) {
		let r = "", i = 0;
		for (let t = 0; t < 8; t++) {
			let a = e.board[O(t, n)];
			if (!a) {
				i++;
				continue;
			}
			i &&= (r += i, 0);
			let o = a & 32 ? w(a) === 15 ? "U" : "H" : x[w(a)];
			r += T(a) === 0 ? o : o.toLowerCase();
		}
		i && (r += i), t.push(r);
	}
	let n = lr(e), r = "KQkq".split("").filter((t, n) => (e.castle ?? 0) & 1 << n).join("") || "-";
	return `${t.join("/")} ${e.turn === 0 ? "w" : "b"} ${r} ${e.ep === void 0 ? "-" : k(e.ep)} ${e.halfmove} ${Te(e)}${n ? " " + n : ""}`;
}
function lr(e) {
	let t = [];
	if (e.used && (e.used[0] || e.used[1]) && t.push(`u${e.used[0]}.${e.used[1]}`), e.marks?.forEach((e, n) => {
		e && t.push(`m${k(e.sq)}${n === 1 ? "b" : "w"}${e.all ? "a" : e.ward ? "i" : ""}${(e.left ?? 1) === 1 ? "" : e.left}`);
	}), e.free && t.push("f"), e.haste !== void 0 && t.push(`h${k(e.haste)}${e.rage ? " rto"[e.rage] : ""}`), e.lost) {
		let n = "";
		for (let t = 0; t < 2; t++) for (let r = 1; r < 16; r++) {
			let i = t === 0 ? x[r] : x[r].toLowerCase();
			n += i.repeat(Math.max(0, e.lost[t * 16 + r] ?? 0));
		}
		t.push(`l${n}`);
	}
	return e.waiting && (e.waiting[0] || e.waiting[1]) && t.push(`g${e.waiting[0]}.${e.waiting[1]}`), e.last && (e.last[0] || e.last[1]) && t.push(`y${e.last[0] ?? ""}.${e.last[1] ?? ""}`), e.drawn && (e.drawn[0] || e.drawn[1]) && t.push(`d${e.drawn[0]}.${e.drawn[1]}`), t.join("/");
}
function ur(e, t) {
	if (e) {
		if (/^(w|b|wb)$/.test(e)) {
			t.used = [+!!e.includes("w"), +!!e.includes("b")];
			return;
		}
		for (let n of e.split("/")) {
			let r = n[0], i = n.slice(1);
			if (r === "u") {
				let [e = "0", n = "0"] = i.split(".");
				t.used = [+e, +n];
			} else if (r === "m") {
				let e = +(i[2] === "b"), n = i[3] === "a", r = n || i[3] === "i", a = i.slice(r ? 4 : 3), o = [t.marks?.[0], t.marks?.[1]];
				o[e] = {
					sq: ce(i.slice(0, 2)),
					...a ? { left: +a } : {},
					...r ? { ward: !0 } : {},
					...n ? { all: !0 } : {}
				}, t.marks = o;
			} else if (r === "f") t.free = !0;
			else if (r === "h") {
				t.haste = ce(i);
				let e = "rto".indexOf(i[2]);
				i[2] && e >= 0 && (t.rage = e + 1);
			} else if (r === "y") {
				let n = (t) => {
					if (t) {
						if (!Kn.includes(t)) throw Error(`bad card ${t} in ${e}`);
						return t;
					}
				}, [r = "", a = ""] = i.split(".");
				t.last = [n(r), n(a)];
			} else if (r === "d") {
				let [e = "0", n = "0"] = i.split(".");
				t.drawn = [+e, +n];
			} else if (r === "l") {
				let n = Array(32).fill(0);
				for (let t of i) {
					let r = t.toUpperCase(), i = x.indexOf(r);
					if (i <= 0) throw Error(`bad reserve letter ${t} in ${e}`);
					n[(t === r ? 0 : 1) * 16 + i]++;
				}
				t.lost = n;
			} else if (r === "g") {
				let [e = "0", n = "0"] = i.split(".");
				t.waiting = [+e, +n];
			} else throw Error(`bad power field ${e}`);
		}
	}
}
function dr(e, t, n) {
	if (!/^(-|K?Q?k?q?)$/.test(e)) throw Error(`bad castling field ${e}`);
	let r = 0;
	for (let t of e) t !== "-" && (r |= 1 << "KQkq".indexOf(t));
	if (r &= nn(n.board), r && (n.castle = r), t === "-") return;
	if (!/^[a-h][36]$/.test(t)) throw Error(`bad en-passant field ${t}`);
	let i = ce(t), a = n.turn ^ 1, o = a === 0 ? 8 : -8;
	an(n.board, {
		from: i - o,
		to: i + o,
		captures: []
	}, a) >= 0 && !n.board[i] && !n.board[i - o] && (n.ep = i);
}
function fr(e) {
	let [t, n = "w", r = "-", i = "-", a = "0", o = "1", s = ""] = e.trim().split(/\s+/), c = /* @__PURE__ */ new Uint8Array(64), l = t.split("/");
	if (l.length !== 8) throw Error(`bad FEN ${e}`);
	l.forEach((t, n) => {
		let r = 0;
		for (let i of t) {
			if (/\d/.test(i)) {
				r += +i;
				continue;
			}
			let t = i.toUpperCase(), a = t === "H" || t === "U" ? 32 : 0, o = t === "H" ? 9 : t === "U" ? 15 : x.indexOf(t);
			if (o <= 0 || r > 7) throw Error(`bad FEN ${e}`);
			c[O(r++, 7 - n)] = C(o, i === t ? 0 : 1) | a;
		}
	});
	let u = n === "w" ? 0 : 1, d = {
		board: c,
		turn: u,
		halfmove: +a,
		ply: (o - 1) * 2 + u,
		move: +o
	};
	return ur(s, d), J.classicChess && dr(r, i, d), d;
}
function pr(e, t) {
	let n = hr(e, t);
	return t.via === "mirror" ? n + "!Y" : t.via === "mirrorb" ? n + "!Z" : n;
}
var mr = {
	salvation: "!R",
	spawn: "!S",
	spawnk: "!SK",
	spawn2: "!S2",
	spawnk2: "!SK2"
};
function hr(e, t) {
	let n = w(e.board[t.from]), r = n === 1 ? "" : x[n];
	if (t.pass) return "--";
	if (t.castle) return t.castle.from > t.from ? "O-O" : "O-O-O";
	if (t.drop) return `${x[t.drop]}@${k(t.to)}${t.drop2 === void 0 ? "" : "," + k(t.drop2)}${mr[t.power ?? ""] ?? ""}`;
	if (t.power === "freeze") return `!F:${k(t.to)}`;
	if (t.power === "ward") return `!W:${k(t.to)}`;
	if (t.power === "sacrifice") return `!S:${k(t.from)}=${x[t.promo ?? 0]}`;
	if (t.power === "morph" || t.power === "morphb") return `!I${t.power === "morphb" ? "+" : ""}:${k(t.from)}=${x[t.promo ?? 0]}`;
	if (t.power === "morphp") return `!IP:${k(t.from)}=${x[t.promo ?? 0]}`;
	if (t.power === "morphs") return `!IS:${k(t.from)}<>${k(t.to)}`;
	if (t.power === "flight") return `${r}${k(t.from)}~${k(t.to)}`;
	if (t.power === "curse") return `!C:${k(t.from)}-${k(t.to)}`;
	if (t.power === "skylift") return `!K:${k(t.from)}<>${k(t.to)}`;
	if (t.power === "firewall") return "!P";
	if (t.power === "firewallb") return `!E:${k(t.from)}<>${k(t.to)}`;
	if (t.power === "quake" || t.power === "quakeb") return `${t.power === "quake" ? "!Q" : "!U"}:${k(t.from)}`;
	if (t.power === "rescue") return `!D:${k(t.from)}`;
	if (t.power === "growth") return "!G";
	if (t.power === "growthb") return "!G+";
	let i;
	return i = t.shove ? `${r}${k(t.from)}>${k(t.shove.from)}-${k(t.shove.to)}` : t.swap ? `${r}${k(t.from)}<>${k(t.to)}` : (n === 14 || t.power === "control") && t.captures.length === 1 && t.to !== t.captures[0] && (n === 14 || t.to !== t.from) ? `${r}${k(t.from)}x${k(t.captures[0])}-${k(t.to)}` : t.to === t.from ? `${r}${k(t.from)}*${k(t.captures[0])}` : t.captures.length > 1 ? `${r}${k(t.from)}${t.captures.map((e) => "x" + k(e)).join("")}` : `${r}${k(t.from)}${t.captures.length ? "x" : "-"}${k(t.to)}`, t.promo && (i += "=" + x[t.promo]), t.power === "strike" ? i += "!" : t.power === "haste" ? i += "!H" : t.power === "march" ? i += "!M" : t.power === "leap" ? i += "!L" : t.power === "mimic" ? i += "!X" : t.power === "vault" ? i += "!V" : t.power === "rage" ? i += "!A" : t.power === "rageb" ? i += "!B" : t.power === "rally" ? i += "!J" : t.power === "burn" ? i += "!N" : t.power === "firestarter" ? i += "!T" : t.power === "control" && (i += "!O"), i;
}
//#endregion
//#region src/rules/position-key.ts
var Y = 2654435769, gr = () => (Y ^= Y << 13, Y ^= Y >>> 17, Y ^= Y << 5, Y >>> 0), _r = 1779033703, vr = () => {
	gr();
	let e = _r = _r + 1831565813 | 0;
	return e = Math.imul(e ^ e >>> 15, 1 | e), e = e + Math.imul(e ^ e >>> 7, 61 | e) ^ e, (e ^ e >>> 14) >>> 0 & 1048575;
}, yr = 16, br = /* @__PURE__ */ new Int32Array(4096), xr = /* @__PURE__ */ new Int32Array(4096), Sr = (e, t, n) => {
	let r = (e * 2 + t) * yr + n << 6;
	for (let e = r; e < r + 64; e++) br[e] = gr() | 0, xr[e] = vr();
};
for (let e = 0; e < 2; e++) for (let t = 0; t < 12; t++) Sr(0, e, t);
var Cr = gr() | 0, wr = vr();
for (let e = 0; e < 2; e++) for (let t = 0; t < 12; t++) Sr(1, e, t);
for (let e = 0; e < 2; e++) for (let t = 0; t < 2; t++) for (let n = 12; n < yr; n++) Sr(e, t, n);
var Tr = (e, t) => ((e & 32 ? 2 : 0) + T(e)) * yr + w(e) << 6 | t, Er = (e, t) => t * 4294967296 + (e >>> 0);
function Dr(e, t, n) {
	let r = 0, i = 0;
	for (let t = 0; t < 64; t++) {
		let n = e[t];
		if (!n) continue;
		let a = Tr(n, t);
		r ^= br[a], i ^= xr[a];
	}
	t && (r ^= Cr, i ^= wr), n[0] = r, n[1] = i;
}
var X = (e) => {
	let t = new Int32Array(e), n = new Int32Array(e);
	for (let r = 0; r < e; r++) t[r] = gr() | 0, n[r] = vr();
	return [t, n];
}, [Or, kr] = X(128), [Ar, jr] = X(64), [Mr, Nr] = X(16), [Pr, Fr] = X(128), [Ir, Lr] = X(4), [Rr, zr] = X(1), [Br, Vr] = X(2), [Hr, Ur] = X(4), [Wr, Gr] = X(8), Kr = (e, t) => e * 4 + Math.min(t, 3), qr = (e, t) => e * 8 + Math.min(t, 7), Jr = (e, t) => e * 4 + Math.min(t, 3), [Yr, Xr] = X(2), [Zr, Qr] = X(2), [$r, ei] = X(64), [ti, ni] = X(16), ri = (e, t) => e * 8 + Math.min(t, 7), [ii, ai] = X(1), oi = Int32Array.of(...Zr, ...ii), si = Int32Array.of(...Qr, ...ai), [ci, li] = X(64), ui = Int32Array.of(...$r, ...ci), di = Int32Array.of(...ei, ...li), fi = (e, t) => t < 32 ? e * 32 + t : 64 + e * 32 + (t - 32), [pi, mi] = X(4), [hi, gi] = X(8), _i = /* @__PURE__ */ new Int32Array(2);
function vi(e) {
	let t = e.ep;
	return t === void 0 || e.haste !== void 0 ? -1 : ln(e, "captures").some((n) => n.to === t && w(e.board[n.from]) === 1 && n.captures.length === 1 && n.captures[0] !== t) ? t : -1;
}
function yi(e, t = _i) {
	Dr(e.board, e.turn, t);
	let n = t[0], r = t[1];
	for (let t = 0; t < 2; t++) {
		let i = e.used?.[t] ?? 0;
		if (L(t).length) for (let e = 0; e < 8; e++) i >> e & 1 && (n ^= Mr[t * 8 + e], r ^= Nr[t * 8 + e]);
		else if (i > 0 && De(t) > 0) {
			let e = qr(t, i);
			n ^= Mr[e], r ^= Nr[e];
		}
		if (e.lost && Re(t)) for (let i = 1; i < 16; i++) {
			let a = e.lost[t * 16 + i];
			if (a > 0) {
				let e = Jr(t * 16 + i, a);
				n ^= Pr[e], r ^= Fr[e];
			}
		}
		let a = e.waiting?.[t] ?? 0;
		if (a > 0) {
			let e = Kr(t, a);
			n ^= Wr[e], r ^= Gr[e];
		}
		let o = e.last?.[t];
		if (o && ze()) {
			let e = fi(t, Kn.indexOf(o));
			n ^= ui[e], r ^= di[e];
		}
		let s = e.drawn?.[t] ?? 0;
		if (s > 0) {
			let e = ri(t, s);
			n ^= ti[e], r ^= ni[e];
		}
	}
	for (let t = 0; t < 2; t++) {
		let i = e.marks?.[t];
		if (!i) continue;
		let a = t * 64 + i.sq, o = i.left ?? 1;
		n ^= Or[a], r ^= kr[a], o !== 1 && (n ^= t ? Hr[o] : Ir[o], r ^= t ? Ur[o] : Lr[o]), i.ward && (n ^= Br[t], r ^= Vr[t]), i.all && (n ^= Yr[t], r ^= Xr[t]);
	}
	e.free && (n ^= Rr[0], r ^= zr[0]), e.haste !== void 0 && (n ^= Ar[e.haste], r ^= jr[e.haste]), e.rage && (n ^= oi[e.rage - 1], r ^= si[e.rage - 1]);
	for (let t = 0; t < 4; t++) (e.castle ?? 0) & 1 << t && (n ^= pi[t], r ^= mi[t]);
	let i = vi(e);
	return i >= 0 && (n ^= hi[i & 7], r ^= gi[i & 7]), t[0] = n, t[1] = r, Er(n, r);
}
//#endregion
//#region src/game-rules.ts
function bi(e) {
	if (e && typeof e == "object") {
		for (let t of Object.values(e)) bi(t);
		Object.freeze(e);
	}
	return e;
}
var xi = class {
	rules;
	constructor(e = Yn) {
		let t = { ...J };
		try {
			this.rules = bi(structuredClone(nr(structuredClone(e))));
		} finally {
			Object.assign(J, t);
		}
		Object.freeze(this);
	}
	#e(e) {
		let t = { ...J };
		try {
			return Object.assign(J, this.rules), e();
		} finally {
			Object.assign(J, t);
		}
	}
	startPosition(e) {
		let t = e ?? this.randomBackRank();
		return this.#e(() => sr(t));
	}
	fromFen(e) {
		return this.#e(() => fr(e));
	}
	randomBackRank(e, t) {
		return ar(e, t, this.rules);
	}
	positionKey(e) {
		return this.#e(() => yi(e));
	}
	legalMoves(e) {
		return this.#e(() => ln(e));
	}
	pseudoMoves(e, t = "all") {
		return this.#e(() => cn(e, t));
	}
	inCheck(e) {
		return this.#e(() => At(e));
	}
	status(e, t) {
		return this.#e(() => hn(e, t));
	}
	makeMove(e, t) {
		return this.#e(() => bt(e, t));
	}
	toLan(e, t) {
		return pr(e, t);
	}
	genPiece(e, t, n, r) {
		return this.#e(() => mt(e, t, n, r));
	}
	designedMoves(e, t, n, r, i) {
		return this.#e(() => {
			let a = [];
			return Cn(e, t, "all", a, n, i, r), a;
		});
	}
	nameOf(...e) {
		return this.#e(() => re(...e));
	}
	theName(...e) {
		return this.#e(() => ie(...e));
	}
	aName(...e) {
		return this.#e(() => ae(...e));
	}
	playedDesign() {
		return this.#e(() => {
			let e = tr();
			return e ? bi(structuredClone(e)) : null;
		});
	}
	markKind(...e) {
		return this.#e(() => Le(...e));
	}
}, Si = class {
	owned;
	lifetime = {};
	get context() {
		return this.owned;
	}
	get rules() {
		return this.owned.rules;
	}
	get identity() {
		return this.lifetime;
	}
	pos;
	backRank = "";
	history = [];
	status = "playing";
	cache = null;
	seen = /* @__PURE__ */ new Map();
	constructor(e, t = Yn) {
		this.owned = new xi(t), this.newGame(e);
	}
	newGame(e, t) {
		let n = t ? new xi(t) : this.owned, r = e ?? n.randomBackRank(), i = n.startPosition(r);
		this.owned = n, this.lifetime = {}, this.backRank = r, this.pos = i, this.history = [], this.seen.clear(), this.cache = null, this.update();
	}
	load(e) {
		this.lifetime = {}, this.backRank = "", this.pos = e, this.history = [], this.seen.clear(), this.cache = null, this.update();
	}
	key() {
		return this.context.positionKey(this.pos);
	}
	update() {
		this.seen.set(this.key(), (this.seen.get(this.key()) ?? 0) + 1), this.setStatus();
	}
	setStatus() {
		let e = this.context.status(this.pos, () => this.legal);
		this.status = e === "playing" && this.rules.threefold && (this.seen.get(this.key()) ?? 1) >= 3 ? "drawRepetition" : e;
	}
	positionAfter(e) {
		return e === this.history.length ? this.pos : this.history[e].pos;
	}
	get legal() {
		return this.cache ??= this.context.legalMoves(this.pos);
	}
	get inCheck() {
		return this.context.inCheck(this.pos);
	}
	play(e) {
		this.history.push({
			pos: this.pos,
			move: e,
			lan: this.context.toLan(this.pos, e)
		}), this.pos = this.context.makeMove(this.pos, e), this.cache = null, this.update();
	}
	undo() {
		let e = this.history.pop();
		if (!e) return !1;
		let t = (this.seen.get(this.key()) ?? 1) - 1;
		return t > 0 ? this.seen.set(this.key(), t) : this.seen.delete(this.key()), this.pos = e.pos, this.cache = null, this.setStatus(), !0;
	}
	playLan(e) {
		let t = 0;
		for (let n of e) {
			if (this.status !== "playing") break;
			let e = this.legal.find((e) => this.context.toLan(this.pos, e) === n);
			if (!e) break;
			this.play(e), t++;
		}
		return t;
	}
};
//#endregion
//#region src/match/worker.ts
t("sha256");
var Ci = "sha256:d48e439e75cfe04b38950d1bee35be12cc656e9d216d3d868de97f849099eff5", wi = 1e3, Ti = 8e6, Ei = [
	"beginner",
	"casual",
	"club",
	"strong"
], Z, Q, Di = !1, Oi = !1;
function ki(e, t) {
	if (!e || typeof e != "object" || Array.isArray(e) || Object.keys(e).some((e) => !t.includes(e))) throw Error("Malformed input");
	return e;
}
function $(e) {
	return Number.isSafeInteger(e) && e >= 0;
}
function Ai(e) {
	if (typeof e != "string" || e.length > 4096) throw Error("Malformed FEN");
	let t = e.split(" "), n = t[0].split("/");
	if (t.length < 6 || t.length > 7 || !["w", "b"].includes(t[1]) || !(J.classicChess ? /^(-|K?Q?k?q?)$/.test(t[2]) && /^(-|[a-h][36])$/.test(t[3]) : t[2] === "-" && t[3] === "-") || !/^\d+$/.test(t[4]) || !/^[1-9]\d*$/.test(t[5]) || n.length !== 8 || n.some((e) => !/^[1-8PNBRQKALGMSOCVTHpnbrqkalgmsocvth]+$/.test(e) || [...e].reduce((e, t) => e + (/\d/.test(t) ? +t : 1), 0) !== 8) || (t[0].match(/K/g) ?? []).length !== 1 || (t[0].match(/k/g) ?? []).length !== 1) throw Error("Malformed FEN");
	if (t[6] && t[6].split("/").some((e) => !/^([ugd]\d+\.\d+|m[a-h][1-8][wb][ia]?\d*|f|h[a-h][1-8][rto]?|l[PNBRQKALGMSOCVTpnbrqkalgmsocvt]*|y[A-Za-z]*\.[A-Za-z]*)$/.test(e))) throw Error("Unsupported or malformed power state");
	let r = fr(e);
	if ([
		...r.used ?? [],
		...r.waiting ?? [],
		...r.lost ?? [],
		...r.drawn ?? []
	].some((e) => !$(e) || e > 1e4) || r.marks?.some((e) => e && (!$(e.sq) || e.sq > 63 || e.left !== void 0 && (!$(e.left) || e.left > 2))) || r.haste !== void 0 && (!$(r.haste) || r.haste > 63)) throw Error("Malformed power state");
	if (!$(r.halfmove) || !$(r.ply) || !$(Te(r)) || cr(r) !== e) throw Error("Noncanonical FEN");
	return r;
}
function ji(e) {
	let t = ki(e, [
		"backRank",
		"fen",
		"preset",
		"kings",
		"classic",
		"hand"
	]);
	if (t.backRank !== void 0 && (typeof t.backRank != "string" || !/^[PNBRQKALGMSOCVT]{8}$/.test(t.backRank)) || t.fen !== void 0 && t.backRank !== void 0 || t.preset !== void 0 && ![
		"current",
		"2017",
		"2021"
	].includes(t.preset) || t.classic !== void 0 && typeof t.classic != "boolean") throw Error("Malformed setup");
	if (t.hand !== void 0 && (!Array.isArray(t.hand) || t.hand.length > 8 || new Set(t.hand).size !== t.hand.length || [...t.hand].some((e) => !Kn.includes(e)))) throw Error("Malformed hand");
	if (t.kings !== void 0 && (typeof t.kings != "string" || t.kings.length > 100 || t.kings.split(",").length !== 2 || t.kings.split(",").some((e) => e !== "none" && !Jn(`${e},none`)[0]))) throw Error("Malformed kings");
	let n = t.kings === void 0 ? void 0 : Jn(t.kings), r = t.preset === "2017" ? Xn : t.preset === "2021" ? Zn : void 0, i = [t.hand ?? [], t.hand ?? []];
	try {
		nr(structuredClone({
			...n?.some(Boolean) || t.hand?.length ? Qn : {},
			...r,
			...n ? { kings: n } : {},
			...t.classic ? { classicChess: !0 } : {},
			hands: i
		}));
	} catch (e) {
		throw Error(`Malformed setup: ${e.message}`);
	}
	if (J.piles.some((e) => e.length)) throw Error("Private card data unsupported");
	Z = new Si(t.backRank ?? "RNBQKBNR", J), t.fen !== void 0 && Z.load(Ai(t.fen)), Q = {
		schema: "kingdown-local-match/1",
		engine: Ci,
		setup: structuredClone(t),
		initialFen: cr(Z.pos),
		rules: structuredClone(J),
		revision: 0,
		commands: []
	};
}
function Mi() {
	if (!Z || !Oi) throw Error("Match not initialized");
	let { piles: e, ...t } = J, n = Z.status === "playing" ? Z.legal.map((e) => ({
		lan: pr(Z.pos, e),
		move: e
	})) : [];
	return {
		rules: structuredClone(t),
		moves: structuredClone(n),
		revision: Q.revision,
		fen: cr(Z.pos),
		ply: Z.pos.ply,
		turn: Z.pos.turn,
		moveNumber: Te(Z.pos),
		status: Z.status,
		inCheck: Z.inCheck,
		legal: n.map((e) => e.lan),
		history: Z.history.map((e) => e.lan)
	};
}
function Ni(e) {
	if (!Z || !Oi) throw Error("Match not initialized");
	if (Z.status !== "playing") throw Error("Match terminal");
	let t = ki(e, [
		"level",
		"maxTimeMs",
		"maxDepth"
	]), n = t.level;
	if (n !== void 0 && !Ei.includes(n)) throw Error("Malformed level");
	let r = t.maxTimeMs === void 0 ? 250 : t.maxTimeMs, i = t.maxDepth === void 0 ? n ? void 0 : 4 : t.maxDepth;
	if (!$(r) || r < 1 || r > 5e3 || i !== void 0 && (!$(i) || i < 1 || i > 8)) throw Error("Malformed search bounds");
	return {
		kind: "runtime-search",
		engine: Ci,
		revision: Q.revision,
		rules: structuredClone(J),
		pos: structuredClone(Z.pos),
		history: Z.history.map((e) => yi(e.pos)),
		ply: Z.history.length,
		legal: Z.legal.map((e) => pr(Z.pos, e)),
		options: structuredClone(t)
	};
}
function Pi(e) {
	let t = ki(e, [
		"id",
		"expectedRevision",
		"lan"
	]);
	if (typeof t.id != "string" || !t.id.length || t.id.length > 200 || typeof t.lan != "string" || !t.lan.length || t.lan.length > 1024 || !$(t.expectedRevision)) throw Error("Malformed command");
	return t;
}
function Fi(e) {
	if (!Z || !Oi) throw Error("Match not initialized");
	let t = Pi(e), n = Q.commands.find((e) => e.id === t.id);
	if (n) {
		if (n.lan !== t.lan || n.expectedRevision !== t.expectedRevision) throw Error("Command ID conflict");
		return Mi();
	}
	if (t.expectedRevision !== Q.revision) throw Error("Stale revision");
	if (Z.status !== "playing") throw Error("Match terminal");
	if (Q.commands.length >= wi) throw Error("Match history limit reached");
	let r = Z.legal.filter((e) => pr(Z.pos, e) === t.lan);
	if (r.length !== 1) throw Error("Illegal or ambiguous move");
	return Z.play(r[0]), Q.revision++, Q.commands.push({
		...t,
		fen: cr(Z.pos),
		ply: Z.pos.ply,
		status: Z.status
	}), Mi();
}
function Ii(e) {
	if (typeof e != "string" || e.length > Ti) throw Error("Malformed save");
	let t = ki(JSON.parse(e), [
		"schema",
		"engine",
		"setup",
		"initialFen",
		"rules",
		"revision",
		"commands"
	]);
	if (t.schema !== "kingdown-local-match/1" || t.engine !== Ci) throw Object.assign(/* @__PURE__ */ Error("Incompatible save"), { code: "MATCH_INCOMPATIBLE" });
	if (!$(t.revision) || !Array.isArray(t.commands) || t.commands.length > wi || t.commands.length !== t.revision) throw Error("Malformed history");
	if (ji(t.setup), t.initialFen !== Q.initialFen || JSON.stringify(t.rules) !== JSON.stringify(Q.rules)) throw Error("Incompatible setup or rules");
	Oi = !0;
	for (let e of t.commands) {
		let t = ki(e, [
			"id",
			"expectedRevision",
			"lan",
			"fen",
			"ply",
			"status"
		]);
		if (t.expectedRevision !== Q.revision) throw Error("Invalid replay revision");
		let n = Q.revision, r = Fi({
			id: t.id,
			expectedRevision: t.expectedRevision,
			lan: t.lan
		});
		if (Q.revision !== n + 1 || r.fen !== t.fen || r.ply !== t.ply || r.status !== t.status) throw Error("Invalid replay");
	}
}
e.on("message", ({ id: t, op: n, input: r }) => {
	let i = Oi;
	try {
		if (Di) throw Error("Match initialization failed");
		if ((n === "create" || n === "load") && Z) throw Error("Already initialized");
		let i;
		switch (n) {
			case "create":
				ji(r);
				break;
			case "load":
				Ii(r);
				break;
			case "snapshot":
				i = Mi();
				break;
			case "chooseMove":
				i = Ni(r);
				break;
			case "apply":
				i = Fi(r);
				break;
			case "save":
				Mi(), i = JSON.stringify(Q);
				break;
			default: throw Error("Unknown operation");
		}
		(n === "create" || n === "load") && (Oi = !0), e.postMessage({
			id: t,
			value: i
		});
	} catch (r) {
		(n === "create" || n === "load") && !i && (Di = !0, Oi = !1, Z = void 0), e.postMessage({
			id: t,
			error: r.message,
			code: r.code
		});
	}
});
//#endregion
export {};
