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
		say: (e) => [e.does.a === "chain" && e.does.beast ? "it can capture again from each new square, up to 3 captures per turn (not a king)" : "it may take again from the new square (not a king)"],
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
}, ee = Object.keys(_), v = (e) => !!e && typeof e == "object" && !Array.isArray(e), y = (e, t) => v(e) && Object.keys(e).sort().join() === [...t].sort().join();
function te(e) {
	if (!v(e)) return !1;
	switch (e.on) {
		case "always":
		case "afterFirstCapture":
		case "takes":
		case "firstTake": return y(e, ["on"]);
		case "zone": return y(e, ["on", "zone"]) && Object.hasOwn(g, e.zone);
		case "reaches": return y(e, ["on", "zone"]) && e.zone === "lastRank";
		case "near": return y(e, ["on", "who"]) && [
			"king",
			"friend",
			"enemy",
			...ee
		].includes(e.who);
		case "fromMove":
		case "beforeMove": return y(e, ["on", "n"]) && [
			5,
			10,
			15,
			20
		].includes(e.n);
		case "afterCard": return y(e, ["on", "card"]) && e.card === "any";
		default: return !1;
	}
}
function ne(e) {
	let t = v(e) ? m.find((t) => t.a === e.a) : void 0;
	return !t || !v(e) ? !1 : e.a === "chain" && y(e, ["a", "beast"]) ? e.beast === !0 : t.pill ? y(e, ["a", t.pill.key]) && t.pill.choices.some(([n]) => n === e[t.pill.key]) : y(e, ["a"]);
}
var re = (e) => y(e, ["when", "does"]) && te(e.when) && ne(e.does) && h(e.does.a).whens(e.when);
[
	...ee.map((e) => ({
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
var b = " PNBRQKALGMSOCVT", ie = [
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
], ae = (e) => e === 15 && Pr()?.name || ie[e], oe = (e, t = "the") => {
	let n = e === 15 && Pr()?.name;
	return n ? t[0] === t[0].toUpperCase() ? n[0].toUpperCase() + n.slice(1) : n : `${t} ${ie[e]}`;
}, se = (e) => oe(e, /^[aeiou]/.test(ie[e]) ? "an" : "a"), ce = [
	5,
	4,
	3,
	2,
	7,
	8,
	9,
	10,
	11
], le = {
	anyNonKing: ce,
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
	anyNonKingNoGuard: ce.filter((e) => e !== 9)
}, ue = "", de = [];
function fe(e) {
	let t = K.promotionSet;
	return t !== ue && (de = t.split(":").slice(1).map((e) => {
		let t = [...new Set(e.replace(/[KP]/g, ""))].map((e) => b.indexOf(e));
		return {
			choices: t,
			mask: t.reduce((e, t) => e | 1 << t, 0)
		};
	}), ue = t), de[e];
}
var pe = (e) => yr(K.promotionSet) ? fe(e === 7 ? 0 : 1).choices : le[K.promotionSet], me = (e) => yr(K.promotionSet) ? fe(e).mask : 0, x = (e, t) => e | t << 4, S = (e) => e & 15, C = (e) => e >> 4 & 1, w = (e) => e & 7, T = (e) => e >> 3, E = (e, t) => t << 3 | e, D = (e) => "abcdefgh"[w(e)] + (T(e) + 1), he = (e) => E(e.charCodeAt(0) - 97, e.charCodeAt(1) - 49), O = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1]
], k = [
	27,
	28,
	35,
	36
], ge = O.slice(0, 4), _e = O.slice(4), ve = [
	[1, 2],
	[2, 1],
	[-1, 2],
	[-2, 1],
	[1, -2],
	[2, -1],
	[-1, -2],
	[-2, -1]
], ye = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1],
	[2, 0],
	[-2, 0],
	[0, 2],
	[0, -2]
], be = [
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
].filter((t) => Math.max(Math.abs(e), Math.abs(t)) === 2).map((t) => [e, t])), A = {
	classic: ye,
	plusDiag2: [
		...ye,
		[2, 2],
		[2, -2],
		[-2, 2],
		[-2, -2]
	],
	ring2: [..._e, ...be],
	forward3: [
		[1, 1],
		[-1, 1],
		[0, 2]
	],
	plusDiagFwd2: [
		...ye,
		[2, 2],
		[-2, 2]
	],
	plusDiagFwd2Clear: [
		...ye,
		[2, 2],
		[-2, 2]
	],
	fwd2NoBack: [
		...ye.filter(([e, t]) => e !== 0 || t !== -2),
		[2, 2],
		[-2, 2]
	],
	fwd2NoSide: [
		...ye.filter(([e, t]) => t !== 0 || Math.abs(e) !== 2),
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
}, xe = {
	forward3: A.forward3,
	plusDiagFwd2: A.plusDiagFwd2,
	plusDiagFwd2Clear: A.plusDiagFwd2Clear,
	fwd2NoBack: A.fwd2NoBack,
	fwd2NoSide: A.fwd2NoSide,
	far2: A.far2,
	over2: A.over2,
	nearOver2: A.nearOver2,
	fwdNearOver2: A.fwdNearOver2
}, Se = () => K.archerShots === "over2" || K.archerShots === "nearOver2" || K.archerShots === "fwdNearOver2", Ce = () => K.archerShots === "plusDiagFwd2Clear" ? 1 : Se() ? 2 : 0, we = (e, t, n, r) => e === 1 ? t * n !== 0 && Math.abs(n) === 2 && r !== 0 : e === 2 && Math.max(Math.abs(t), Math.abs(n)) === 2 && r === 0, Te = (e) => e.map(([e, t]) => [e, -t]), Ee = Object.fromEntries(Object.entries(xe).map(([e, t]) => [e, Te(t)])), De = (e) => {
	let t = xe[K.archerShots];
	return t ? e === 1 ? Ee[K.archerShots] : t : A[K.archerShots];
}, Oe = [[0, 1], [0, -1]], ke = [[[1, 1], [-1, 1]], [[1, -1], [-1, -1]]];
function j(e, t, n) {
	let r = w(e) + t, i = T(e) + n;
	return r < 0 || r > 7 || i < 0 || i > 7 ? -1 : E(r, i);
}
var M = (e) => e === 0 ? 1 : -1, N = (e, t) => S(e) === 9 ? K.guardNoSecondRank && T(t) === (C(e) === 0 ? 1 : 6) ? !1 : !K.guardNoCapital || !k.includes(t) : !0, Ae = (e, t) => N(e, t) && (S(e) !== 1 || T(t) !== 0 && T(t) !== 7), je = (e, t) => Math.max(Math.abs(w(e) - w(t)), Math.abs(T(e) - T(t))), P = (e) => K.kings[e]?.power ?? "", F = (e) => e.move ?? (e.ply >> 1) + 1, Me = (e, t) => !(t < (K.fromMove[e] ?? 0));
function Ne(e) {
	let t = P(e), n = t ? wr[t] : void 0;
	return n ? K[n] : -1;
}
var I = (e) => K.hands[e], Pe = (e, t = 0) => K.hands[e].length + t, L = (e, t) => t < K.hands[e].length ? K.hands[e][t] : K.piles[e][t - K.hands[e].length], Fe = (e, t) => K.hands[e].includes(t) || K.piles[e].includes(t), Ie = (e) => Fe(0, e) || Fe(1, e), Le = {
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
}, Re = (e, t, n, r = 0) => {
	for (let i = 0, a = Pe(e, r); i < a; i++) if (L(e, i) === n && !(t >> i & 1)) return !0;
	return !1;
};
function ze(e, t, n, r = 0, i) {
	if (!I(e).length) return t + 1;
	let a = i === "mirror" ? "Mirror" : i === "mirrorb" ? "MirrorB" : Le[n];
	for (let n = 0, i = Pe(e, r); n < i; n++) if (L(e, n) === a && !(t >> n & 1)) return t | 1 << n;
	return t;
}
function Be(e, t, n = 0) {
	if (I(e).length) return !!(~t & (1 << Pe(e, n)) - 1);
	let r = Ne(e);
	return r < 0 ? !1 : r === 0 ? P(e) !== "March" && P(e) !== "Leap" : t < r;
}
var Ve = (e) => P(e) === "March" && K.marchUses === 0, He = (e) => P(e) === "Leap" && K.leapUses === 0;
function Ue(e, t, n = !1) {
	if (t === void 0 || t === e) return "";
	if (I(t).length) return n ? "warded" : "frozen";
	let r = P(t);
	return r === "Freeze" ? "frozen" : r === "IceWall" ? "warded" : "";
}
var We = (e) => P(e) === "Sacrifice" || Fe(e, "Sacrifice") || Fe(e, "Salvation") || Fe(e, "Mirror") && (Ie("Sacrifice") || Ie("Salvation")), Ge = () => Ie("Mirror"), Ke = () => K.markTurns === 1 && Ie("Rescue"), qe = (e) => e === "freeze" || e === "ward" || e === "firewall" || e === "rescue", Je = (e) => e.pass === !0 || qe(e.power) || e.power === "growth" || e.power === "growthb", Ye = (e) => e.power === "haste" || e.power === "rage" || e.power === "rageb" || e.power === "rally" || e.power === "growthb" || Xe(e), Xe = (e) => K.markFree && qe(e.power), Ze = () => We(0) || We(1), Qe = (e) => e !== 1 && e !== 6 && e !== 9, $e = (e, t, n) => t.drop ? x(t.drop, n) : e[t.from];
function R(e, t) {
	let n = S(e);
	if (n === 12 && K.ogreNoCapture) return !1;
	if (K.design && (n === 15 || t === 15)) {
		for (let { when: e, does: r } of K.design.rules) if (e.on === "always" && (n === 15 && r.a === "cannotTake" && (r.what === "any" || r.what === "king" && t === 6 || r.what === "pawns" && t === 1) || t === 15 && r.a === "cannotBeTaken" && (r.by === "pawns" ? n === 1 : n !== 6))) return !1;
	}
	return n === 9 && (K.guardCaptures === "none" || K.guardCaptures === "pawns" && t !== 1) || n === 9 && K.guardCaptureLimit && e & 32 ? !1 : t === 9 && K.guardImmune ? n === 6 : n === 6 && t !== 9 && P(C(e)) === "Mercy" && !K.mercyCaptures && !(t === 1 && K.mercyTakesPawns) || n === 1 && t === 6 && P(C(e) ^ 1) === "HolyLight" || n === 2 && t === 6 && K.holyLightKnights && P(C(e) ^ 1) === "HolyLight" || n === 6 && t === 1 && P(C(e)) === "HolyLight" && !K.holyLightTakesPawns || n === 1 && t === 1 && K.darknessPawnArmor && P(C(e) ^ 1) === "Darkness" ? !1 : t !== 6 || (n !== 8 || K.paladinChecks) && (K.archerChecks || n !== 7);
}
function z(e, t) {
	return et(e, x(6, t));
}
function et(e, t) {
	for (let n = 0; n < 64; n++) if (e[n] === t) return n;
	return -1;
}
function tt(e, t, n) {
	if (!K.holyLightAura || P(n) !== "HolyLight") return !1;
	let r = x(6, n);
	for (let n = 0; n < 8; n++) {
		let i = U[t * 8 + n];
		if (i >= 0 && e[i] === r) return !0;
	}
	return !1;
}
var nt = () => (!!K.kings[0] || !!K.kings[1]) && (K.mercyAura || K.holyLightShelter || K.darknessShelter || K.darknessAuraPawns) || !!K.design?.rules.some((e) => e.does.a === "cannotBeTaken" && e.when.on !== "always");
function rt(e, t) {
	let n = e[t];
	if (!n || S(n) === 6) return 0;
	let r = K.design && S(n) === 15 ? Yn(K.design, e, t) : 0, i = P(C(n)), a = 0, o, s;
	if (i === "Mercy" && K.mercyAura) o = K.mercyAuraOrtho ? 4 : 8, s = K.mercyAuraPawns ? 1 : K.mercyAuraPawnsTake ? 3 : 2;
	else if (i === "HolyLight" && K.holyLightShelter) o = K.holyLightShelterOrtho ? 4 : 8, s = 2;
	else if (i === "Darkness" && K.darknessShelter) a = 4, o = 8, s = K.darknessShelterPawnsTake ? 3 : 2;
	else if (i === "Darkness" && K.darknessAuraPawns) o = 8, s = 1;
	else return r;
	let c = x(6, C(n));
	for (let n = a; n < o; n++) {
		let i = U[t * 8 + n];
		if (i >= 0 && e[i] === c) return !r || r === s ? s : s === 1 ? 4 : 2;
	}
	return r;
}
function it(e, t) {
	return e === 2 || e === 1 && t === 1 || e === 3 && t !== 1 || e === 4 && t !== 6;
}
function at(e, t, n) {
	let r = n;
	moves: for (let i = n; i < t.length; i++) {
		let n = t[i], a = n.captures, o = S(e[n.from]);
		for (let t = 0; t < a.length; t++) if (it(rt(e, a[t]), o)) continue moves;
		t[r++] = n;
	}
	t.length = r;
}
function B(e, t, n, r, i) {
	if (T(n) === i) for (let a of pe(i)) e.push({
		from: t,
		to: n,
		captures: r,
		promo: a
	});
	else e.push({
		from: t,
		to: n,
		captures: r
	});
}
var ot = () => K.beastChains ? K.beastChainMax || 63 : 1;
function st(e, t, n, r) {
	return K.beastCapture === "adjacent" && t === 0 && n === r && !K.beastCaptureForward ? -1 : j(e, t, n);
}
function ct(e, t, n, r, i, a, o, s, c, l) {
	for (let [u, d] of o) {
		let f = st(r, u, d, s);
		if (f < 0) continue;
		let p = (t ?? e)[f];
		if (!p || C(p) === a) continue;
		let m = S(p);
		if (!R(11, m) || i.length > 0 && m === 6) continue;
		let h = [...i, f];
		if (l.push({
			from: n,
			to: f,
			captures: h
		}), h.length >= c || m === 6) continue;
		let g = t ?? new Uint8Array(e);
		g[f] = 0, ct(e, g, n, f, h, a, o, s, c, l), g[f] = p;
	}
}
var lt, ut = (e) => K.beastCapture === "diagForward" ? ke[e] : K.beastCapture === "diagonal" ? _e : O, dt = [
	O,
	_e,
	ke[0],
	ke[1],
	O.filter((e, t) => t !== 2),
	O.filter((e, t) => t !== 3)
].map((e) => Array.from({ length: 64 }, (t, n) => e.map(([e, t]) => j(n, e, t)).filter((e) => e >= 0))), ft = {
	moves: [],
	victims: []
}, pt = /* @__PURE__ */ new Int8Array(64), mt = /* @__PURE__ */ new Uint8Array(64), ht = /* @__PURE__ */ new Int8Array(64), gt = class {
	from;
	links;
	lo;
	hi;
	kings;
	limit;
	low = /* @__PURE__ */ new Set();
	high = /* @__PURE__ */ new Map();
	caps = [];
	steps = Array(64);
	moves = [];
	constructor(e, t, n, r, i, a) {
		this.from = e, this.links = t, this.lo = n, this.hi = r, this.kings = i, this.limit = a;
	}
	targets(e) {
		let t = this.steps[e] = [];
		for (let n of this.links[e]) (n < 32 ? this.lo & 1 << n : this.hi & 1 << n - 32) && t.push(n);
		return t;
	}
	visit(e, t = 0, n = 0) {
		for (let r of this.steps[e] ?? this.targets(e)) {
			let e = ht[r], i = 1 << (e & 31);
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
			}), !a && this.caps.length < this.limit && this.visit(r, o, s), this.caps.pop());
		}
	}
};
function _t(e, t, n = !0) {
	if (n && K.capitalNoCapture && k.includes(t)) return ft;
	let r = C(e[t]), i = K.beastCapture === "diagForward" ? 2 + r : K.beastCapture === "diagonal" ? 1 : K.beastCapture === "adjacent" && !K.beastCaptureForward ? 4 + r : 0, a = dt[i], o = ot(), s = n && nt(), c = n && K.capitalSanctuary, l = 0, u = 0, d = -1, f, p = 0;
	mt.fill(0);
	for (let n = -1, i = 1, m = 0; n < p; n++) {
		if (n === m) {
			if (++i > o) break;
			m = p;
		}
		let h = a[n < 0 ? t : pt[n]];
		for (let t = 0; t < h.length; t++) {
			let i = h[t];
			if (mt[i]) continue;
			mt[i] = 1;
			let a = e[i];
			if (!a || C(a) === r) continue;
			let o = S(a);
			o === 6 && n >= 0 || !R(11, o) || c && k.includes(i) || s && it(rt(e, i), 11) || (i < 32 ? l |= 1 << i : u |= 1 << i - 32, o === 6 ? d < 0 ? d = i : (f ??= [d]).push(i) : pt[p++] = i);
		}
	}
	if (!(l | u)) return ft;
	let m = o << 16 | d + 1 << 9 | t << 3 | i, h = (Math.imul(l, 2654435761) ^ Math.imul(u, 2246822507) ^ Math.imul(m, 3266489909)) >>> 19, g = f ? void 0 : lt, _ = g?.entries[h];
	if (_ && _.lo === l && _.hi === u && _.context === m) return _.graph;
	let ee = [];
	for (let e = 0; e < 64; e++) (e < 32 ? l & 1 << e : u & 1 << e - 32) && (ht[e] = ee.length, ee.push(e));
	let v = new gt(t, a, l, u, f ?? (d < 0 ? [] : [d]), o);
	v.visit(t);
	let y = {
		moves: v.moves,
		victims: ee
	};
	return g && y.moves.length <= 8192 && (g.count >= 131072 && (g.entries.length = 0, g.count = 0), g.count += y.moves.length - (g.entries[h]?.graph.moves.length ?? 0), g.entries[h] = {
		lo: l,
		hi: u,
		context: m,
		graph: y
	}), y;
}
function vt(e, t, n = !0) {
	return _t(e, t, n).moves;
}
var V = Object.freeze([]);
function yt(e, t, n, r, i, a, o) {
	let s = i === ve ? It[t] : Lt[t];
	for (let i = 0; i < s.length; i++) {
		let c = s[i], l = e[c];
		l ? C(l) !== n && R(r, S(l)) && o.push({
			from: t,
			to: c,
			captures: [c]
		}) : a === "all" && o.push({
			from: t,
			to: c,
			captures: V
		});
	}
}
function bt(e, t, n, r, i, a, o) {
	let s = He(n), c = t * 8 + (i === _e ? 4 : 0), l = c + i.length;
	for (let i = c; i < l; i++) {
		let c = Rt[i];
		for (let i = 0; i < c.length; i++) {
			let l = c[i], u = e[l];
			if (!u) {
				a === "all" && o.push({
					from: t,
					to: l,
					captures: V
				});
				continue;
			}
			if (!(s && C(u) === n && S(u) === 1)) {
				C(u) !== n && R(r, S(u)) && o.push({
					from: t,
					to: l,
					captures: [l]
				});
				break;
			}
		}
	}
}
function xt(e, t, n, r, i = e[t], a = "paths", o = !1) {
	let s = C(i);
	switch (S(i)) {
		case 1: {
			let a = M(s), o = s === 0 ? 1 : 6, c = s === 0 ? 7 : 0, l = P(s) === "Darkness";
			if (l && (K.darknessTakeAhead || K.darknessStepDiag)) {
				if (K.darknessStepDiag) {
					if (n === "all") for (let n of [-1, 1]) {
						let i = j(t, n, a);
						i >= 0 && !e[i] && B(r, t, i, V, c);
					}
				} else {
					let n = j(t, 0, a);
					n >= 0 && e[n] && C(e[n]) !== s && R(i, S(e[n])) && !tt(e, n, s ^ 1) && B(r, t, n, [n], c);
				}
			} else if (l) {
				if (n === "all") for (let n of [-1, 1]) {
					let i = j(t, n, a);
					i >= 0 && !e[i] && B(r, t, i, V, c);
				}
				let l = j(t, 0, a);
				if (l >= 0 && e[l] && C(e[l]) !== s && R(i, S(e[l])) && !tt(e, l, s ^ 1) && B(r, t, l, [l], c), K.darknessMoves && !K.darknessKeep && n === "all") {
					let n = j(t, 0, a);
					if (n >= 0 && !e[n]) {
						B(r, t, n, V, c);
						let i = j(t, 0, 2 * a);
						(Ve(s) || T(t) === o) && i >= 0 && !e[i] && B(r, t, i, V, c);
					}
				}
				if (!K.darknessKeep) return;
			}
			if (n === "all") {
				let n = j(t, 0, a);
				if (n >= 0 && !e[n]) {
					B(r, t, n, V, c);
					let i = j(t, 0, 2 * a);
					(Ve(s) || T(t) === o) && i >= 0 && !e[i] && B(r, t, i, V, c);
				}
			}
			if (K.pawnCapitalCapture && n !== "attacks" && !l && k.includes(t)) {
				let n = j(t, 0, a);
				n >= 0 && e[n] && C(e[n]) !== s && R(i, S(e[n])) && !tt(e, n, s ^ 1) && B(r, t, n, [n], c);
			}
			for (let n of [-1, 1]) {
				let o = j(t, n, a);
				o >= 0 && e[o] && C(e[o]) !== s && R(i, S(e[o])) && !tt(e, o, s ^ 1) && B(r, t, o, [o], c);
			}
			return;
		}
		case 2: return yt(e, t, s, i, ve, n, r);
		case 6: {
			let a = P(s) === "Mercy";
			if (a || K.darknessKingStep2 && P(s) === "Darkness") {
				let o = !a && K.darknessKingStepTakes, c = !a && !o && K.darknessKingStepSafe;
				for (let [l, u] of O) {
					let d = j(t, l, u);
					if (d < 0) continue;
					let f = e[d];
					if (f) {
						if (C(f) !== s) {
							R(i, S(f)) && r.push({
								from: t,
								to: d,
								captures: [d]
							});
							continue;
						}
						if (!a || K.mercyNoJump) continue;
					} else n === "all" && r.push({
						from: t,
						to: d,
						captures: V
					});
					let p = j(d, l, u);
					if (p < 0) continue;
					let m = e[p];
					m ? o && C(m) !== s && R(i, S(m)) && r.push({
						from: t,
						to: p,
						captures: [p]
					}) : n === "all" && !(c && Vt(e, d, s ^ 1)) && r.push({
						from: t,
						to: p,
						captures: V
					});
				}
				return;
			}
			if (P(s) === "DeathTouch") {
				for (let a = 0; a < 8; a++) {
					let [o, c] = O[a], l = j(t, o, c);
					if (l < 0) continue;
					let u = e[l];
					if (u ? C(u) !== s && R(i, S(u)) && (r.push({
						from: t,
						to: t,
						captures: [l]
					}), K.deathTouchMoves && r.push({
						from: t,
						to: l,
						captures: [l]
					})) : n === "all" && r.push({
						from: t,
						to: l,
						captures: V
					}), K.deathTouchReach && !u && Ft(o, c, s)) {
						let n = j(l, o, c), a = n >= 0 ? e[n] : 0;
						a && C(a) !== s && R(i, S(a)) && !(K.deathTouchReachPieces && S(a) === 1) && r.push({
							from: t,
							to: t,
							captures: [n]
						});
					}
				}
				return;
			}
			return yt(e, t, s, i, O, n, r);
		}
		case 9: {
			let a = r.length;
			yt(e, t, s, i, O, n, r);
			let o = K.guardDoubleFirst !== "off" && T(t) === (s === 0 ? 0 : 7), c = K.guardCapitalStep && k.includes(t);
			if ((K.guardStep === 2 || o || c) && n === "all") for (let [n, i] of O) {
				let a = j(t, n, i);
				if (a < 0 || e[a] && !(o && K.guardDoubleFirst === "leap")) continue;
				let s = j(a, n, i);
				s >= 0 && !e[s] && r.push({
					from: t,
					to: s,
					captures: V
				});
			}
			if (K.guardNoSecondRank || K.guardNoCapital) {
				let e = a;
				for (let t = a; t < r.length; t++) N(i, r[t].to) && (r[e++] = r[t]);
				r.length = e;
			}
			return;
		}
		case 3: return bt(e, t, s, i, _e, n, r);
		case 4: return bt(e, t, s, i, ge, n, r);
		case 5: return bt(e, t, s, i, O, n, r);
		case 7: {
			let i = K.archerMove === "any" ? O : K.archerMove === "fwdBack" ? Oe : ge;
			if (n === "all") for (let [n, a] of i) {
				let i = j(t, n, a);
				i >= 0 && !e[i] && r.push({
					from: t,
					to: i,
					captures: V
				});
			}
			let a = Ce();
			for (let [n, i] of De(s)) {
				let o = j(t, n, i);
				o >= 0 && e[o] && C(e[o]) !== s && R(7, S(e[o])) && !(a && we(a, n, i, e[j(t, n >> 1, i >> 1)])) && r.push({
					from: t,
					to: t,
					captures: [o]
				});
			}
			return;
		}
		case 8:
			for (let [i, a] of O) for (let o = j(t, i, a); o >= 0; o = j(o, i, a)) {
				let i = e[o];
				if (!i) {
					n === "all" && r.push({
						from: t,
						to: o,
						captures: V
					});
					continue;
				}
				if (C(i) === s) {
					if (K.paladinJumpsFriends) continue;
					break;
				}
				if (R(8, S(i))) {
					if (K.paladinReturn) r.push({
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
						(K.paladinKamikaze === "always" || K.paladinKamikaze === "nonPawn" && S(i) !== 1) && (e.selfRemove = !0), r.push(e);
					}
				}
				if (K.paladinBlockedByEnemies) break;
			}
			return;
		case 10: {
			for (let [i, a] of O) {
				let o = j(t, i, a);
				if (o < 0) continue;
				let c = e[o];
				c ? C(c) === s ? n === "all" && Ae(c, t) && r.push({
					from: t,
					to: o,
					captures: V,
					swap: !0
				}) : (R(10, S(c)) && r.push({
					from: t,
					to: o,
					captures: [o]
				}), n === "all" && K.maesterSwapEnemy && S(c) !== 6 && Ae(c, t) && r.push({
					from: t,
					to: o,
					captures: V,
					swap: !0
				})) : n === "all" && r.push({
					from: t,
					to: o,
					captures: V
				});
			}
			if (K.maesterStep === 2 && n === "all") for (let [n, i] of O) {
				let a = j(t, n, i);
				if (a < 0 || e[a]) continue;
				let o = j(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: V
				});
			}
			if (n === "all" && K.maesterSwapAny) for (let n = 0; n < 64; n++) {
				let i = e[n];
				i && C(i) === s && S(i) !== 6 && je(t, n) > 1 && Ae(i, t) && r.push({
					from: t,
					to: n,
					captures: V,
					swap: !0
				});
			}
			let i = s === 0 ? 0 : 7, a = (e) => K.maesterKingSwapAnywhere || T(e) === i;
			if (n === "all" && K.maesterLongSwap && a(t)) {
				let n = z(e, s);
				n >= 0 && a(n) && je(n, t) > 1 && r.push({
					from: t,
					to: n,
					captures: V,
					swap: !0
				});
			}
			return;
		}
		case 11: {
			let i = M(s), c = K.beastMove === "any" ? O : K.beastMove === "diagFwdBack" ? _e : [[0, i]];
			if (n === "all") for (let [n, i] of c) {
				let a = j(t, n, i);
				a >= 0 && !e[a] && r.push({
					from: t,
					to: a,
					captures: V
				});
			}
			let l = ut(s), u = n === "attacks" || a === "single" ? 1 : ot();
			if (u > 1 && a === "successors") for (let n of vt(e, t, o)) r.push(n);
			else ct(e, null, t, t, [], s, l, i, u, r);
			return;
		}
		case 14:
			if (yt(e, t, s, i, ve, n, r), n !== "attacks") {
				let n = K.reaverStep === "ortho" ? ge : O;
				for (let [a, o] of ve) {
					let c = j(t, a, o);
					if (c < 0) continue;
					let l = e[c];
					if (l && C(l) !== s && R(i, S(l))) for (let [i, a] of n) {
						let n = j(c, i, a);
						n >= 0 && !e[n] && r.push({
							from: t,
							to: n,
							captures: [c]
						});
					}
				}
			}
			return;
		case 15: return K.design ? Xn(e, t, n, r, K.design) : k.includes(t) ? bt(e, t, s, i, O, n, r) : yt(e, t, s, i, O, n, r);
		case 12:
			if (yt(e, t, s, i, O, n, r), K.ogreStep2 && n === "all") for (let [n, i] of O) {
				let a = j(t, n, i);
				if (a < 0 || e[a]) continue;
				let o = j(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: V
				});
			}
			if (n !== "all") return;
			if (K.ogreHop) for (let [n, i] of O) {
				let a = j(t, n, i);
				if (a < 0 || !e[a]) continue;
				let o = j(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: V
				});
			}
			for (let [n, i] of O) {
				let a = j(t, n, i);
				if (a < 0) continue;
				let o = e[a];
				if (!o || S(o) === 6) continue;
				let s = j(a, n, i);
				s < 0 || e[s] || !N(o, s) || (S(o) !== 1 || T(s) !== 0 && T(s) !== 7) && r.push({
					from: t,
					to: K.ogreMode === "push" ? a : t,
					captures: V,
					shove: {
						from: a,
						to: s
					}
				});
			}
			return;
		case 13:
			if (n === "all") for (let [n, i] of ge) for (let a = j(t, n, i); a >= 0 && !e[a]; a = j(a, n, i)) r.push({
				from: t,
				to: a,
				captures: V
			});
			for (let [n, a] of ge) {
				let o = j(t, n, a);
				for (; o >= 0 && !e[o];) o = j(o, n, a);
				if (o < 0 || C(e[o]) === s) continue;
				let c = j(o, n, a);
				for (; c >= 0 && !e[c];) c = j(c, n, a);
				if (c < 0) continue;
				let l = e[c];
				C(l) !== s && R(i, S(l)) && r.push({
					from: t,
					to: K.catapultCapture === "land" ? c : t,
					captures: [c]
				});
			}
			return;
	}
}
function St(e, t, n, r, i = "paths") {
	let a = r.length, o = i === "successors" && ot() > 1 && n !== "attacks" && S(e[t]) === 11;
	if (xt(e, t, n, r, e[t], i, o), o || (nt() && at(e, r, a), n === "attacks")) return;
	let s = K.capitalNoCapture && k.includes(t), c = K.ogreShoveFriends !== "both" && S(e[t]) === 12;
	if (!K.capitalSanctuary && !s && !c) return;
	let l = C(e[t]), u = a;
	moves: for (let t = a; t < r.length; t++) {
		let n = r[t];
		if (!(s && n.captures.length)) {
			if (K.capitalSanctuary) {
				for (let e of n.captures) if (k.includes(e)) continue moves;
			}
			c && n.shove && C(e[n.shove.from]) === l != (K.ogreShoveFriends === "friends") || (r[u++] = n);
		}
	}
	r.length = u;
}
function Ct(e, t) {
	return t.promo ? x(t.promo, C(e)) : K.guardCaptureLimit && t.captures.length > 0 && S(e) === 9 || K.design && t.captures.length > 0 && S(e) === 15 && K.design.rules.some((e) => e.when.on === "afterFirstCapture" || e.when.on === "firstTake") ? e | 32 : e;
}
function wt(e, t, n, r) {
	let i = e ? [...e] : Array(32).fill(0);
	for (let e of n.captures) {
		let n = t[e];
		i[C(n) * 16 + S(n)]++;
	}
	return n.selfRemove && i[C(r) * 16 + S(r)]++, n.power === "sacrifice" && n.promo && i[C(r) * 16 + n.promo]--, n.power === "salvation" && n.drop && i[C(r) * 16 + n.drop]--, i;
}
function Tt(e, t) {
	return e.captures.includes(t) ? -1 : e.shove?.from === t ? e.shove.to : e.pushes ? e.pushes.find((e) => e.from === t)?.to ?? t : e.castle?.from === t ? e.castle.to : t === e.from ? e.selfRemove ? -1 : e.to : e.swap && t === e.to ? e.from : t;
}
function Et(e) {
	let t = S(e);
	return t === 11 || t === 15 && !!K.design?.rules.some((e) => e.does.a === "chain" && e.does.beast);
}
function Dt(e, t, n) {
	if (!K.beastChainMax) return;
	if (t.captures.length && !t.selfRemove && Et(e[t.from])) return {
		sq: t.to,
		count: (n?.sq === t.from ? n.count : 0) + t.captures.length
	};
	if (!n || Je(t)) return n;
	let r = Tt(t, n.sq);
	if (r >= 0) return {
		sq: r,
		count: n.count
	};
}
function Ot(e, t) {
	if (!K.beastChainMax) return;
	let n = Math.max(0, K.beastChainMax - e.count), r = 0;
	for (let i of t) (i.from !== e.sq || i.captures.length <= n) && (t[r++] = i);
	t.length = r;
}
function kt(e, t, n) {
	return At(e, t) ? 0 : Xe(t) || t.power === "growthb" ? n : n + 1;
}
function At(e, t) {
	return Je(t) ? !1 : t.captures.length || t.shove && S(e[t.shove.from]) === 1 ? !0 : t.pushes ? t.pushes.some((t) => S(e[t.from]) === 1) : !t.drop && (S(e[t.from]) === 1 || t.swap === !0 && S(e[t.to]) === 1);
}
function jt(e, t, n, r) {
	let i = e[t.to];
	for (let n of t.captures) r && r.push(n), e[n] = 0;
	if (t.shove) {
		let { from: n, to: i } = t.shove;
		r && r.push(n, i), e[i] = e[n], e[n] = 0;
	}
	if (t.pushes) for (let { from: n, to: i } of t.pushes) r && r.push(n, i), e[i] = e[n], e[n] = 0;
	else if (r && r.push(t.from, t.to), e[t.from] = t.swap ? i : 0, e[t.to] = t.selfRemove ? 0 : Ct(n, t), t.drop2 !== void 0 && (r && r.push(t.drop2), e[t.drop2] = n), t.castle) {
		let { from: n, to: i } = t.castle;
		r && r.push(n, i), e[i] = e[n], e[n] = 0;
	}
}
function Mt(e, t) {
	let n = e.turn, r = new Uint8Array(e.board), i = Je(t), a = $e(r, t, n), o = e.lost;
	i || (Ze() && (o = wt(o, r, t, a)), jt(r, t, a));
	let s = kt(e.board, t, e.halfmove), c = qe(t.power), l = Nt(e), u = Ye(t), d = l || u, f = {
		board: r,
		turn: d ? n : n ^ 1,
		halfmove: s,
		ply: e.ply + 1,
		move: F(e) + +(!d && n === 1)
	};
	if (d) {
		let n = Dt(e.board, t, e.beastRun);
		n && (f.beastRun = n);
	}
	K.secondPlayerDoubleFirstTurn && n === 1 && d && (e.doubled || l && !u) && (f.doubled = !0);
	let p = e.used, m = e.drawn?.[n] ?? 0;
	if (t.power) {
		let e = [p?.[0] ?? 0, p?.[1] ?? 0];
		e[n] = ze(n, e[n], t.power, m, t.via), p = e;
	}
	p && (p[0] || p[1]) && (f.used = p);
	let h = [e.marks?.[0], e.marks?.[1]];
	if (!i) for (let e = 0; e < 2; e++) {
		let n = h[e];
		if (!n) continue;
		let r = Tt(t, n.sq);
		r !== n.sq && (h[e] = r < 0 ? void 0 : {
			...n,
			sq: r
		});
	}
	let g = n ^ 1, _ = h[g], ee = h[n];
	if (_ && !d) {
		let e = (_.left ?? 1) - 1, { left: t, ...n } = _;
		h[g] = e > 1 ? {
			...n,
			left: e
		} : e === 1 ? n : e === 0 && Ke() ? {
			...n,
			left: 0
		} : void 0;
	}
	if (ee?.left === 0 && !d && (h[n] = void 0), c) {
		if (t.power === "rescue") {
			let { left: e = 1, ...t } = ee, r = e === 0 ? 1 : e + 1;
			h[n] = r > 1 ? {
				...t,
				left: r
			} : t;
		} else {
			let e = (t.power === "ward" || t.power === "firewall") && I(n).length > 0;
			h[n] = {
				sq: t.to,
				...K.markTurns > 1 ? { left: K.markTurns } : {},
				...e ? { ward: !0 } : {},
				...t.power === "firewall" ? { all: !0 } : {}
			};
		}
		K.markFree && (f.free = !0);
	}
	if (t.power === "growthb" && (f.free = !0), (h[0] || h[1]) && (f.marks = h), (t.power === "haste" || t.power === "rage" || t.power === "rageb" || t.power === "rally") && (f.haste = t.to), (t.power === "rage" || t.power === "rageb" || t.power === "rally") && (f.rage = t.power === "rage" ? 1 : t.power === "rageb" ? 2 : 3), t.power === "growth" || t.power === "growthb") {
		let t = [e.drawn?.[0] ?? 0, e.drawn?.[1] ?? 0];
		t[n]++, f.drawn = t;
	} else e.drawn && (f.drawn = e.drawn);
	let v = e.last;
	if (t.power && I(n).length && Ge()) {
		let e = [v?.[0], v?.[1]];
		e[n] = Le[t.power], v = e;
	}
	v && (f.last = v), o && (f.lost = o);
	let y = e.waiting;
	if (t.drop && !t.power && y) {
		let e = [y[0], y[1]];
		e[n]--, y = e;
	}
	if (y && (y[0] || y[1]) && (f.waiting = y), e.castle) {
		let n = Sn(e.castle, t);
		n && (f.castle = n);
	}
	if (K.classicChess) {
		let a = i ? d ? e.ep ?? -1 : -1 : Cn(r, t, n);
		a >= 0 && (f.ep = a);
	}
	return f;
}
var Nt = (e) => K.secondPlayerDoubleFirstTurn && e.turn === 1 && F(e) === 1 && !e.doubled;
function Pt(e, t, n) {
	return K.beastCapture === "diagForward" ? e !== 0 && t === -M(n) : K.beastCapture === "diagonal" ? e !== 0 && t !== 0 : K.beastCaptureForward || e !== 0 || t !== -M(n);
}
function Ft(e, t, n) {
	return K.deathTouchReachOrtho && e !== 0 && t !== 0 || K.deathTouchReachNoBack && t === -M(n) ? !1 : !K.deathTouchReachForwardBack || e === 0;
}
function H(e, t, n, r, i) {
	let a = e[t];
	return a !== 0 && C(a) === r && S(a) === n && (i === 0 || R(a, i));
}
var It = Array.from({ length: 64 }, (e, t) => Int8Array.from(ve.map(([e, n]) => j(t, e, n)).filter((e) => e >= 0))), Lt = Array.from({ length: 64 }, (e, t) => Int8Array.from(O.map(([e, n]) => j(t, e, n)).filter((e) => e >= 0))), U = Int8Array.from({ length: 512 }, (e, t) => j(t >> 3, O[t & 7][0], O[t & 7][1])), Rt = Array.from({ length: 512 }, (e, t) => {
	let [n, r] = O[t & 7], i = [];
	for (let e = j(t >> 3, n, r); e >= 0; e = j(e, n, r)) i.push(e);
	return Int8Array.from(i);
}), zt = /* @__PURE__ */ new Uint8Array(4096);
for (let e = 0; e < 64; e++) for (let t = 0; t < 8; t++) for (let n of Rt[e * 8 + t]) zt[e * 64 + n] = 1 << t;
function Bt(e, t, n, r) {
	let i = -M(n), a = P(n) === "Darkness";
	if (a && !K.darknessStepDiag) {
		let a = j(t, 0, i);
		if (a >= 0 && H(e, a, 1, n, r)) return !0;
	}
	if (!a || K.darknessKeep || K.darknessTakeAhead || K.darknessStepDiag) {
		let a = j(t, -1, i), o = j(t, 1, i);
		if (a >= 0 && H(e, a, 1, n, r) || o >= 0 && H(e, o, 1, n, r)) return !0;
	}
	return !1;
}
function Vt(e, t, n, r = -1) {
	let i = nt() ? rt(e, t) : 0;
	if (i === 2) return !1;
	let a = e[t] ? S(e[t]) : 0;
	if (i === 4) {
		let r = z(e, n), i = [];
		return r >= 0 && xt(e, r, "attacks", i), i.some((e) => e.captures[0] === t);
	}
	if (i === 3) return Bt(e, t, n, a);
	let o = It[t];
	for (let t = 0; t < o.length; t++) if (H(e, o[t], 2, n, a) || H(e, o[t], 14, n, a)) return !0;
	for (let r = 0; r < 8; r++) {
		let i = U[t * 8 + r];
		if (i < 0) continue;
		let o = e[i];
		if (o && C(o) === n && (H(e, i, 6, n, a) || H(e, i, 10, n, a) || !K.ogreNoCapture && H(e, i, 12, n, a) || !K.design && H(e, i, 15, n, a) || K.guardCaptures !== "none" && H(e, i, 9, n, a) && N(o, t) || H(e, i, 11, n, a) && Pt(O[r][0], O[r][1], n))) return !0;
	}
	let s = K.deathTouchReach && P(n) === "DeathTouch" && !(K.deathTouchReachPieces && a === 1), c = K.darknessKingStepTakes && K.darknessKingStep2 && P(n) === "Darkness";
	if (s || c) for (let r = 0; r < (s && K.deathTouchReachOrtho ? 4 : 8); r++) {
		let i = U[t * 8 + r];
		if (i < 0 || e[i]) continue;
		let o = U[i * 8 + r];
		if (o >= 0 && H(e, o, 6, n, a) && (c || Ft(-O[r][0], -O[r][1], n))) return !0;
	}
	if (i === 0 && !tt(e, t, n ^ 1) && Bt(e, t, n, a)) return !0;
	let l = De(n), u = Ce();
	for (let r = 0; r < l.length; r++) {
		let i = l[r][0], o = l[r][1], s = j(t, -i, -o);
		if (s >= 0 && H(e, s, 7, n, a) && !(u && we(u, i, o, e[j(t, -i >> 1, -o >> 1)]))) return !0;
	}
	return Ut(e, t, n, 255, a, r) || K.design !== null && Wt(e, t, n);
}
function Ht(e, t, n) {
	let r = 0;
	for (let i = 0; i < 8; i++) {
		let a = Rt[t * 8 + i], o = i < 4 ? 4 : 3;
		for (let t = 0; t < a.length; t++) {
			let s = a[t], c = e[s];
			if (!c || C(c) !== n) continue;
			let l = S(c);
			if ((l === o || l === 5 || l === 8 || l === 15 && k.includes(s) || l === 13 && i < 4 && t > 0) && R(c, 6)) {
				r |= 1 << i;
				break;
			}
		}
	}
	return r;
}
function Ut(e, t, n, r, i, a = -1) {
	for (let o = 0; o < 8; o++) {
		if (!(r & 1 << o)) continue;
		let s = Rt[t * 8 + o], c = o < 4 ? 4 : 3, l = !1, u = !1, d = !0;
		for (let t = 0; t < s.length; t++) {
			let r = s[t], f = e[r];
			if (!f) continue;
			let p = d;
			if (d = !1, C(f) !== n) {
				if (o < 4 && p && (a < 0 ? a = +(et(e, x(13, n)) >= 0) : a)) {
					for (let r = t + 1; r < s.length; r++) if (e[s[r]]) {
						if (H(e, s[r], 13, n, i)) return !0;
						break;
					}
				}
				if (K.paladinBlockedByEnemies) break;
				l = !0;
				continue;
			}
			let m = S(f);
			if (!l && (m === c || m === 5 || m === 15 && !K.design && k.includes(r)) && (i === 0 || R(f, i)) || !u && m === 8 && (i === 0 || R(f, i))) return !0;
			m === 1 && He(n) || (l = !0), K.paladinJumpsFriends || (u = !0);
		}
	}
	return !1;
}
function Wt(e, t, n) {
	let r = e[t], i = [];
	r || (e[t] = x(6, n ^ 1));
	for (let t = 0; t < 64; t++) (e[t] & 31) === x(15, n) && Xn(e, t, "attacks", i, K.design);
	return e[t] = r, i.some((e) => e.captures[0] === t);
}
function Gt(e, t = e.turn) {
	let n = z(e.board, t);
	return n >= 0 && Vt(e.board, n, t ^ 1);
}
var Kt = (e, t) => ({
	drawn: e.drawn?.[t] ?? 0,
	last: e.last?.[t ^ 1],
	rescue: e.marks?.[t]?.sq ?? -1,
	move: F(e)
}), qt = {
	drawn: 0,
	last: void 0,
	rescue: -1,
	move: Infinity
}, Jt = (e) => e === "Burn" || e === "FireStarter" || e === "Vault" || e === "Leap" || e === "Control" || e === "Strike" && K.strikeCaptures;
function Yt(e, t, n, r, i, a, o, s = qt, c = "paths", l = !1) {
	if (!Be(t, n, s.drawn)) return;
	let u = i.length, d = I(t), f = (e) => !l || Jt(e);
	if (d.length) {
		let u = Pe(t, s.drawn);
		for (let d = 0; d < u; d++) {
			let p = L(t, d);
			if (!(n >> d & 1 || !rn(t, n, d) || !Me(p, s.move))) {
				if (p === "Mirror") s.last && f(s.last) && an(s.last, "mirror", e, t, r, i, a, o, s, c, l);
				else if (p === "MirrorB") for (let d = 0; d < u; d++) {
					let u = L(t, d);
					!(n >> d & 1) && u !== "Mirror" && u !== "MirrorB" && rn(t, n, d) && f(u) && an(u, "mirrorb", e, t, r, i, a, o, s, c, l);
				}
				else f(p) && ln(p, e, t, r, i, a, o, s, c, l);
			}
		}
	} else {
		let n = P(t);
		n && Me(n, s.move) && f(n) && ln(n, e, t, r, i, a, o, s, c, l);
	}
	if (nt() && at(e, i, u), K.capitalSanctuary || K.capitalNoCapture) {
		let e = u;
		for (let t = u; t < i.length; t++) {
			let n = i[t];
			n.captures.length > 0 && (K.capitalSanctuary && n.captures.some((e) => k.includes(e)) || K.capitalNoCapture && k.includes(n.from)) || (i[e++] = n);
		}
		i.length = e;
	}
}
var Xt = [], Zt = /* @__PURE__ */ new Uint8Array(64), Qt = /* @__PURE__ */ new Uint8Array(4096), $t = (e, t) => 2 << Number(e) * 2 + Number(t);
function en(e, t, n) {
	Qt.fill(0);
	for (let r = t; r < n; r++) {
		let t = e[r];
		if (t.power || t.swap || t.shove || t.pushes || t.promo || t.drop || t.castle || t.pass) continue;
		let n = t.from === t.to;
		!t.captures.length && !n && !t.selfRemove && (Qt[t.from * 64 + t.to] |= 1), t.captures.length === 1 && (n || t.captures[0] === t.to) && (Qt[t.from * 64 + t.captures[0]] |= $t(n, !!t.selfRemove));
	}
}
function tn(e, t, n, r) {
	Zt.fill(0);
	for (let i = t; i < n; i++) {
		let t = e[i];
		t.from === r && t.to !== r && !t.swap && !t.shove && (!t.captures.length || t.captures.length === 1 && t.captures[0] === t.to) && (Zt[t.to] = 1);
	}
}
function nn(e, t, n) {
	return S(t) !== 8 || K.paladinReturn || !n.length ? !1 : K.paladinKamikaze === "always" || K.paladinKamikaze === "nonPawn" && n.some((t) => S(e[t]) !== 1);
}
function rn(e, t, n) {
	let r = L(e, n);
	for (let i = 0; i < n; i++) if (L(e, i) === r && !(t >> i & 1)) return !1;
	return !0;
}
function an(e, t, n, r, i, a, o, s, c, l, u = !1) {
	if (!Me(e, c.move)) return;
	let d = a.length;
	ln(e, n, r, i, a, o, s, c, l, u);
	for (let e = d; e < a.length; e++) a[e].via = t;
}
function on(e, t, n) {
	for (let r = 0; r < 8; r++) {
		let i = U[t * 8 + r];
		if (i >= 0 && e[i] && C(e[i]) === n) return !0;
	}
	return !1;
}
var sn = [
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
], cn = (e) => e === 0 ? [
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
function ln(e, t, n, r, i, a, o, s, c, l = !1) {
	switch (e) {
		case "Freeze":
		case "IceWall": {
			let r = e === "Freeze" ? "freeze" : "ward", a = e === "Freeze";
			for (let e = 0; e < 64; e++) {
				let o = t[e];
				o && S(o) !== 6 && C(o) !== n === a && i.push({
					from: e,
					to: e,
					captures: V,
					power: r
				});
			}
			return;
		}
		case "Strike": {
			let e = K.strikeMode === "capture";
			en(i, a, o);
			for (let r = 0; r < 64; r++) {
				let a = t[r];
				if (a && C(a) === n && S(a) !== 6 && (S(a) !== 1 || K.strikePawns)) for (let [o, s] of O) for (let c = j(r, o, s); c >= 0; c = j(c, o, s)) {
					let o = t[c], s = S(a) === 1 && (T(c) === 0 || T(c) === 7), u = Qt[r * 64 + c];
					if (!o) {
						!e && !l && !s && N(a, c) && !(u & 1) && i.push({
							from: r,
							to: c,
							captures: V,
							power: "strike"
						});
						continue;
					}
					if (K.strikeCaptures && C(o) !== n && S(o) !== 6 && R(a, S(o)) && !(S(a) === 1 && tt(t, c, n ^ 1)) && (e || !s && N(a, c))) {
						let n = [c], o = nn(t, a, n);
						if (!(u & $t(e, o))) {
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
				!r.drop && !r.selfRemove && (K.hasteCaptures || !r.captures.length) && !(K.hasteNoCheck && hn(mn(t, r, n), n)) && i.push({
					...r,
					power: "haste"
				});
			}
			return;
		case "Flight": {
			let e = n === 0 ? 0 : 32, r = n === 0 ? 0 : 7;
			for (let a = 0; a < 64; a++) {
				let o = t[a];
				if (!o || C(o) !== n || S(o) === 6) continue;
				let s = S(o) === 1;
				for (let n = e; n < e + 32; n++) t[n] || s && T(n) === r || !N(o, n) || i.push({
					from: a,
					to: n,
					captures: V,
					power: "flight"
				});
			}
			return;
		}
		case "Sacrifice": {
			if (!r) return;
			if (K.sacrificeBehind) {
				let e = 0, r = 0;
				for (let i = 0; i < 64; i++) {
					let a = t[i];
					a && S(a) !== 1 && S(a) !== 6 && (C(a) === n ? e++ : r++);
				}
				if (e >= r) return;
			}
			let e = [];
			for (let t = 1; t < 16; t++) Qe(t) && r[n * 16 + t] > 0 && e.push(t);
			if (!e.length) return;
			let a = x(1, n);
			for (let n = 0; n < 64; n++) if (t[n] === a) for (let t of e) i.push({
				from: n,
				to: n,
				captures: V,
				promo: t,
				power: "sacrifice"
			});
			return;
		}
		case "Salvation": {
			if (!r) return;
			let e = n === 0 ? 0 : 56;
			for (let a = 1; a < 16; a++) if (Qe(a) && r[n * 16 + a] > 0) for (let n = e; n < e + 8; n++) t[n] || i.push({
				from: n,
				to: n,
				captures: V,
				drop: a,
				power: "salvation"
			});
			return;
		}
		case "March": {
			if (Ve(n) && !Vn) return;
			let e = M(n), r = n === 0 ? 1 : 6, a = n === 0 ? 7 : 0, o = x(1, n);
			for (let n = 0; n < 64; n++) {
				if (t[n] !== o || T(n) === r) continue;
				let s = j(n, 0, e), c = s < 0 ? -1 : j(s, 0, e);
				if (!(c < 0 || t[s] || t[c])) {
					if (T(c) === a) for (let e of pe(a)) i.push({
						from: n,
						to: c,
						captures: V,
						promo: e,
						power: "march"
					});
					else i.push({
						from: n,
						to: c,
						captures: V,
						power: "march"
					});
				}
			}
			return;
		}
		case "Leap":
		case "Vault": {
			let r = e === "Vault", s = r ? "vault" : "leap";
			if (!r && He(n)) return;
			for (let e = 0; e < 64; e++) {
				let c = t[e];
				if (!c || C(c) !== n) continue;
				let u = S(c), d = u === 4 ? ge : u === 3 ? _e : u === 5 ? O : null;
				if (d) {
					r && tn(i, a, o, e);
					for (let [a, o] of d) {
						let u = !1;
						for (let d = j(e, a, o); d >= 0; d = j(d, a, o)) {
							let a = t[d];
							if (!a) {
								u && !l && !(r && Zt[d]) && i.push({
									from: e,
									to: d,
									captures: V,
									power: s
								});
								continue;
							}
							if (r ? !u : C(a) === n && S(a) === 1) {
								u = !0;
								continue;
							}
							u && C(a) !== n && S(a) !== 6 && R(c, S(a)) && !(r && Zt[d]) && i.push({
								from: e,
								to: d,
								captures: [d],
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
				i && C(i) === n && (e |= 1 << S(i));
			}
			e &= -67;
			for (let r = 0; r < 64; r++) {
				let s = t[r];
				if (!s || C(s) !== n || S(s) === 6 || S(s) === 1) continue;
				let c = e & ~(1 << S(s));
				if (c) {
					tn(i, a, o, r);
					for (let e = 1; e < 16; e++) if (c >> e & 1) {
						Xt.length = 0, xt(t, r, "all", Xt, x(e, n), "single");
						for (let e of Xt) e.captures.length || e.swap || e.shove || e.selfRemove || Zt[e.to] || !N(s, e.to) || (Zt[e.to] = 1, i.push({
							from: r,
							to: e.to,
							captures: V,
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
				if (!r || C(r) === n || S(r) === 6) continue;
				let a = S(r) === 1;
				for (let n = 0; n < 8; n++) {
					let o = U[e * 8 + n];
					o < 0 || t[o] || a && (T(o) === 0 || T(o) === 7) || !N(r, o) || i.push({
						from: e,
						to: o,
						captures: V,
						power: "curse"
					});
				}
			}
			return;
		case "Rage":
		case "RageB": {
			let t = e === "Rage" ? "rage" : "rageb";
			for (let e = a; e < o; e++) !i[e].selfRemove && !i[e].drop && i.push({
				...i[e],
				power: t
			});
			return;
		}
		case "Rally":
			for (let e = a; e < o; e++) !i[e].captures.length && !i[e].drop && i.push({
				...i[e],
				power: "rally"
			});
			return;
		case "Firewall":
		case "Growth":
		case "GrowthB": {
			if (e !== "Firewall" && (s.drawn >= K.piles[n].length || Pe(n, s.drawn) >= 8)) return;
			let r = z(t, n);
			r >= 0 && i.push({
				from: r,
				to: r,
				captures: V,
				power: e === "Firewall" ? "firewall" : e === "Growth" ? "growth" : "growthb"
			});
			return;
		}
		case "Rescue":
			s.rescue >= 0 && i.push({
				from: s.rescue,
				to: s.rescue,
				captures: V,
				power: "rescue"
			});
			return;
		case "FirewallB":
			for (let e = 0; e < 64; e++) {
				let r = t[e];
				if (r && C(r) === n && S(r) !== 6) for (let a = 0; a < 8; a++) {
					let o = U[e * 8 + a], s = o < 0 ? 0 : t[o];
					s && C(s) !== n && S(s) !== 6 && (S(r) !== 1 || T(o) !== 0 && T(o) !== 7) && (S(s) !== 1 || T(e) !== 0 && T(e) !== 7) && N(r, o) && N(s, e) && i.push({
						from: e,
						to: o,
						captures: V,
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
				if (e === "EarthQuakeB" && !on(t, a, n)) continue;
				let o = null;
				for (let e = 0; e < 8; e++) {
					let n = U[a * 8 + e], r = n < 0 ? 0 : t[n];
					if (!r || S(r) === 6) continue;
					let i = U[n * 8 + e];
					i < 0 || t[i] || S(r) === 1 && (T(i) === 0 || T(i) === 7) || !N(r, i) || (o ??= []).push({
						from: n,
						to: i
					});
				}
				o && i.push({
					from: a,
					to: a,
					captures: V,
					pushes: o,
					power: r
				});
			}
			return;
		}
		case "Burn":
		case "FireStarter": {
			let r = e === "Burn" ? k : cn(n), s = e === "Burn" ? "burn" : "firestarter";
			if (!r.some((e) => t[e] !== 0 && C(t[e]) !== n && S(t[e]) !== 6)) return;
			for (let e = 0; e < 64; e++) {
				let c = t[e];
				if (!c || C(c) !== n || S(c) === 6 || S(c) === 1) continue;
				let l = !1;
				for (let [u, d] of O) for (let f = j(e, u, d); f >= 0; f = j(f, u, d)) {
					let u = t[f];
					if (u) {
						C(u) !== n && S(u) !== 6 && r.includes(f) && R(c, S(u)) && (l ||= (tn(i, a, o, e), !0), !Zt[f] && N(c, f) && i.push({
							from: e,
							to: f,
							captures: [f],
							power: s,
							...nn(t, c, [f]) ? { selfRemove: !0 } : {}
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
				if (!r || C(r) !== n || S(r) === 6 || S(r) === 1) continue;
				let s = 0;
				for (let r = 0; r < 8; r++) {
					let i = U[e * 8 + r], a = i < 0 ? 0 : t[i];
					a && C(a) === n && (s |= 1 << S(a));
				}
				if (s &= ~(66 | 1 << S(r)), !s) continue;
				tn(i, a, o, e);
				let u = /* @__PURE__ */ new Set();
				for (let a = 1; a < 16; a++) if (s >> a & 1) {
					Xt.length = 0, xt(t, e, l ? "captures" : "all", Xt, x(a, n), c);
					for (let n of Xt) {
						if (n.swap || n.shove || n.to !== e && !N(r, n.to) || n.captures.length > ot() && Et(r) || n.captures.some((e) => S(t[e]) === 6 || !R(r, S(t[e]))) || n.to !== e && (!n.captures.length || n.captures.length === 1 && n.captures[0] === n.to) && Zt[n.to]) continue;
						let a = `${n.to}:${n.captures.join(",")}`;
						if (u.has(a)) continue;
						u.add(a);
						let { selfRemove: o, ...s } = n;
						i.push({
							...s,
							from: e,
							power: "control",
							...nn(t, r, n.captures) ? { selfRemove: !0 } : {}
						});
					}
				}
			}
			return;
		case "Morph":
		case "MorphB": {
			let r = e === "Morph" ? "morph" : "morphb", a = t.includes(x(11, n)), o = !1;
			for (let e = 0; e < 64; e++) t[e] && C(t[e]) === n && S(t[e]) === 9 && (o = !0);
			for (let s = 0; s < 64; s++) {
				let c = t[s];
				if (c && C(c) === n && S(c) !== 6 && S(c) !== 1) for (let t of sn) t === S(c) || t === 11 && a || t === 9 && o || t === 5 && e === "MorphB" || !N(x(t, n), s) || i.push({
					from: s,
					to: s,
					captures: V,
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
				let e = z(t, n);
				if (e < 0) return;
				for (let n = -1; n <= 1; n++) for (let r = -1; r <= 1; r++) {
					let i = r || n ? j(e, r, n) : -1;
					i >= 0 && !t[i] && T(i) !== 0 && T(i) !== 7 && s.push(i);
				}
			} else {
				let e = n === 0 ? 8 : 48;
				for (let n = e; n < e + 8; n++) t[n] || s.push(n);
			}
			if (a) for (let e = 0; e < s.length; e++) for (let t = e + 1; t < s.length; t++) i.push({
				from: s[e],
				to: s[e],
				captures: V,
				drop: 1,
				drop2: s[t],
				power: o
			});
			else for (let e of s) i.push({
				from: e,
				to: e,
				captures: V,
				drop: 1,
				power: o
			});
			return;
		}
		case "MorphP":
			for (let e = 0; e < 64; e++) {
				let r = t[e];
				r && C(r) === n && S(r) === 1 && i.push({
					from: e,
					to: e,
					captures: V,
					promo: 2,
					power: "morphp"
				}, {
					from: e,
					to: e,
					captures: V,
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
				if (a && C(a) === n && S(a) !== 6 && S(a) !== 1) for (let o = e + 1; o < 64; o++) {
					let s = t[o];
					s && C(s) === n && S(s) !== 6 && S(s) !== 1 && S(s) !== S(a) && N(a, o) && N(s, e) && i.push({
						from: e,
						to: o,
						captures: V,
						swap: !0,
						power: r
					});
				}
			}
			return;
		}
	}
}
function un(e, t) {
	if (!e.pushes?.some((e) => e.from === t)) return e;
	let n = e.pushes.filter((e) => e.from !== t);
	return n.length ? {
		...e,
		pushes: n
	} : null;
}
function dn(e, t, n, r, i = 0, a = !1, o = !1, s) {
	if (t === void 0 || t < 0) return;
	let c = Ue(e, n, a);
	if (!c) return;
	let l = !s || s[t] !== 0 && C(s[t]) === e, u = i;
	for (let e = i; e < r.length; e++) {
		let n = r[e], i;
		c === "frozen" ? (i = n.from === t && n.power !== "ward" && n.power !== "freeze" && n.power !== "curse" && !Je(n) && !n.drop && !n.pushes || n.swap === !0 && n.to === t && n.power !== "firewallb" || n.shove?.from === t || n.castle?.from === t, !i && l && n.pushes && (n = un(n, t), i = !n)) : i = o ? n.captures.length > 0 || n.power === "curse" || n.power === "firewallb" : n.captures.includes(t) || n.power === "curse" && n.from === t || n.power === "firewallb" && n.to === t, i || (r[u++] = n);
	}
	r.length = u;
}
function fn(e, t, n, r, i) {
	if (t === void 0 || t < 0 || !I(e).length || Ue(e ^ 1, e, n) !== "frozen") return;
	let a = !i || i[t] !== 0 && C(i[t]) !== e, o = 0;
	for (let e = 0; e < r.length; e++) {
		let n = r[e];
		n.power === "curse" && n.from === t || n.power === "firewallb" && n.to === t || a && n.pushes && !(n = un(n, t)) || (r[o++] = n);
	}
	r.length = o;
}
function pn(e, t, n, r, i = 0, a = "paths") {
	let o = r.length;
	if (i === 3) {
		let i = C(e[t]);
		for (let o = 0; o < 64; o++) o !== t && e[o] && C(e[o]) === i && St(e, o, n, r, a);
		let s = o;
		for (let e = o; e < r.length; e++) {
			let n = r[e];
			!n.captures.length && !(n.swap && n.to === t) && n.shove?.from !== t && (r[s++] = n);
		}
		r.length = s, n === "all" && r.push({
			from: t,
			to: t,
			captures: V,
			pass: !0
		});
		return;
	}
	St(e, t, n, r, a);
	let s = !i && (K.hasteSecond === "quiet" || !K.hasteCaptures), c = !i && (K.hasteApart || K.hasteNoThreat || K.hasteNoForward || K.hasteNoCheck), l = C(e[t]), u = o;
	for (let t = o; t < r.length; t++) {
		let n = r[t];
		(i !== 2 || n.captures.length) && (s ? n.captures.length === 0 : !n.captures.some((t) => S(e[t]) === 6)) && (!c || gn(e, n, l)) && (r[u++] = n);
	}
	r.length = u, n === "all" && r.push({
		from: t,
		to: t,
		captures: V,
		pass: !0
	});
}
var mn = (e, t, n) => Mt({
	board: e,
	turn: n,
	halfmove: 0,
	ply: 0
}, t).board;
function hn(e, t) {
	let n = z(e, t ^ 1);
	return n >= 0 && Vt(e, n, t);
}
function gn(e, t, n) {
	if (K.hasteNoForward && (T(t.to) - T(t.from)) * M(n) > 0) return !1;
	let r = mn(e, t, n);
	if (K.hasteApart) for (let e = 0; e < 8; e++) {
		let i = U[t.to * 8 + e];
		if (i >= 0 && r[i] && C(r[i]) !== n) return !1;
	}
	if (K.hasteNoThreat) {
		let e = [];
		if (St(r, t.to, "captures", e), e.length) return !1;
	}
	return !K.hasteNoCheck || !hn(r, n);
}
function _n(e, t, n) {
	if (!t || !K.freezeQuiet || P(e) !== "Freeze") return;
	let r = 0;
	for (let e = 0; e < n.length; e++) n[e].captures.length || (n[r++] = n[e]);
	n.length = r;
}
function vn(e, t, n) {
	if (K.guardReserve === "off") return;
	let r = x(9, t);
	if (K.guardReserve === "any") {
		for (let t = 0; t < 64; t++) !e[t] && N(r, t) && n.push({
			from: t,
			to: t,
			captures: V,
			drop: 9
		});
		return;
	}
	let i = K.guardReserve === "rank12" ? 2 : 1;
	for (let a = 0; a < i; a++) {
		let i = (t === 0 ? a : 7 - a) * 8;
		for (let t = i; t < i + 8; t++) !e[t] && N(r, t) && n.push({
			from: t,
			to: t,
			captures: V,
			drop: 9
		});
	}
}
var yn = [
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
], bn = (() => {
	let e = /* @__PURE__ */ new Uint8Array(64);
	return yn.forEach((t, n) => {
		e[t.king] |= 1 << n, e[t.rook] |= 1 << n;
	}), e;
})();
function xn(e) {
	let t = 0;
	return yn.forEach((n, r) => {
		let i = r >> 1;
		e[n.king] === x(6, i) && e[n.rook] === x(4, i) && (t |= 1 << r);
	}), t;
}
function Sn(e, t) {
	if (!e || Je(t)) return e;
	let n = t.pushes || t.to === t.from && !t.swap && t.promo === void 0 ? 0 : bn[t.from] | bn[t.to];
	for (let e = 0; e < t.captures.length; e++) n |= bn[t.captures[e]];
	if (t.shove && (n |= bn[t.shove.from] | bn[t.shove.to]), t.pushes) for (let e of t.pushes) n |= bn[e.from] | bn[e.to];
	return t.drop2 !== void 0 && (n |= bn[t.drop2]), e & ~n;
}
function Cn(e, t, n) {
	if (t.power || t.drop || Math.abs(t.to - t.from) !== 16 || e[t.to] !== x(1, n) || T(t.from) !== (n === 0 ? 1 : 6) || P(n) === "Darkness" || P(n ^ 1) === "Darkness") return -1;
	let r = x(1, n ^ 1), i = w(t.to);
	return i > 0 && e[t.to - 1] === r || i < 7 && e[t.to + 1] === r ? t.from + t.to >> 1 : -1;
}
function wn(e, t, n, r, i, a) {
	if (i === "attacks") return;
	let o = a.length;
	if (r >= 0 && P(t) !== "Darkness") {
		let n = r - 8 * M(t), i = x(1, t), s = w(n);
		!e[r] && e[n] === x(1, t ^ 1) && !tt(e, n, t ^ 1) && (s > 0 && e[n - 1] === i && R(i, 1) && a.push({
			from: n - 1,
			to: r,
			captures: [n]
		}), s < 7 && e[n + 1] === i && R(i, 1) && a.push({
			from: n + 1,
			to: r,
			captures: [n]
		})), nt() && at(e, a, o);
	}
	if (i !== "all" || !(n & (t === 0 ? 3 : 12))) return;
	let s = t ^ 1;
	for (let r = t * 2; r < t * 2 + 2; r++) {
		let i = yn[r];
		n & 1 << r && e[i.king] === x(6, t) && e[i.rook] === x(4, t) && !i.empty.some((t) => e[t]) && (Vt(e, i.king, s) || Vt(e, i.rookTo, s) || a.push({
			from: i.king,
			to: i.to,
			captures: V,
			castle: {
				from: i.rook,
				to: i.rookTo
			}
		}));
	}
}
function Tn(e, t) {
	let n = z(e, t);
	return {
		from: n,
		to: n,
		captures: V,
		pass: !0
	};
}
function En(e, t = "all") {
	let n = [], r = e.turn;
	if (e.haste !== void 0) pn(e.board, e.haste, t, n, e.rage);
	else {
		for (let i = 0; i < 64; i++) e.board[i] && C(e.board[i]) === r && St(e.board, i, t, n);
		K.classicChess && wn(e.board, r, e.castle ?? 0, e.ep ?? -1, t, n), t === "all" && e.waiting?.[r] && vn(e.board, r, n), e.free ? (_n(r, !0, n), t === "all" && n.push(Tn(e.board, r))) : t === "all" && Yt(e.board, r, e.used?.[r] ?? 0, e.lost, n, 0, n.length, Kt(e, r));
	}
	return e.beastRun && Ot(e.beastRun, n), Dn(e, n), n;
}
function Dn(e, t) {
	let n = e.turn, r = e.marks?.[n ^ 1], i = e.marks?.[n];
	r && r.left !== 0 && dn(n, r.sq, n ^ 1, t, 0, r.ward, r.all, e.board), i && i.left !== 0 && fn(n, i.sq, i.ward, t, e.board);
}
function On(e) {
	let t = e ^ 1;
	return K.archerShots !== "plusDiagFwd2Clear" && !Se() && !(K.deathTouchReach && P(t) === "DeathTouch") && !(K.darknessKingStepTakes && K.darknessKingStep2 && P(t) === "Darkness");
}
function kn(e, t) {
	let n = e.turn, r = n ^ 1, i = Nt(e), a = e.board.slice(), o = z(a, n), s = (t === 0 || t > 2) && !i && !K.design && o >= 0 && !Vt(a, o, r), c = s && On(n), l = c && t >= 8 ? Ht(a, o, r) : 255, u = s && (et(a, x(13, r)) >= 0 || Se() && et(a, x(7, r)) >= 0), d = [];
	return (t) => {
		let f = -1;
		if (s) {
			if (Je(t)) return !0;
			let e = a[t.from];
			if (e && C(e) === n && S(e) !== 6 && !t.swap && !t.shove && !t.pushes && !t.castle && !t.drop) {
				let e = o * 64;
				f = zt[e + t.from] | (u ? zt[e + t.to] : 0);
				for (let n of t.captures) f |= zt[e + n];
				if (f &= l, f === 0) return !0;
			}
		}
		Je(t) || jt(a, t, $e(a, t, n), d);
		let p;
		if (f > 0 && c) p = !Ut(a, o, r, f, 6, u ? -1 : 0);
		else {
			let e = z(a, n);
			if (p = e < 0 || !Vt(a, e, r), p && i) {
				let e = z(a, r);
				p = e < 0 || !Vt(a, e, n);
			}
		}
		for (let t = 0; t < d.length; t++) a[d[t]] = e.board[d[t]];
		return d.length = 0, p;
	};
}
function An(e, t = "all") {
	let n = En(e, t), r = kn(e, n.length), i = 0;
	for (let e of n) r(e) && (n[i++] = e);
	return n.length = i, n;
}
function jn(e) {
	let t = kn(e, 0), n = e.turn;
	if (e.haste === void 0 && !e.free && !e.marks && !e.beastRun) {
		let r = [];
		for (let i = 0; i < 64; i++) if (e.board[i] && C(e.board[i]) === n && (r.length = 0, St(e.board, i, "all", r, "single"), r.some(t))) return !0;
	}
	return En(e).some(t);
}
function Mn(e) {
	if (!K.classicChess || e.ep === void 0 || e.ep < 0 || e.haste !== void 0) return !1;
	let t = [];
	return wn(e.board, e.turn, 0, e.ep, "captures", t), e.free && _n(e.turn, !0, t), Dn(e, t), t.length > 0 && t.some(kn(e, t.length));
}
function Nn(e, t, n) {
	if (e.haste !== void 0 || e.free) return null;
	let r = e.turn, i = e.used?.[r] ?? 0, a = Kt(e, r);
	if (!Be(r, i, a.drawn) || !Me("Strike", a.move)) return null;
	if (I(r).length) {
		let e = Pe(r, a.drawn), t = (t) => {
			for (let n = 0; n < e; n++) if (L(r, n) === t && !(i >> n & 1) && Me(t, a.move)) return !0;
			return !1;
		};
		if (!n) {
			if (!t("Strike")) return null;
		} else if (n === "mirror") {
			if (!t("Mirror") || a.last !== "Strike") return null;
		} else if (!t("MirrorB") || !t("Strike")) return null;
	} else if (n || P(r) !== "Strike") return null;
	if (t.power || t.swap || t.shove || t.pushes || t.promo || t.drop || t.castle || t.pass) return null;
	let o = e.board[t.from];
	if (!o || C(o) !== r || S(o) === 6 || S(o) === 1 && !K.strikePawns) return null;
	let s = K.strikeMode === "capture";
	if (t.captures.length > 1) return null;
	let c = t.captures.length ? t.captures[0] : t.to, l = S(o) === 1 && (T(c) === 0 || T(c) === 7);
	if (t.captures.length) {
		let n = e.board[c];
		if (!K.strikeCaptures || !n || C(n) === r || S(n) === 6 || !R(o, S(n)) || S(o) === 1 && tt(e.board, c, r ^ 1) || (s ? t.to !== t.from : t.to !== c || l || !N(o, c))) return null;
	} else if (s || t.from === t.to || l || !N(o, c)) return null;
	let u = w(c) - w(t.from), d = T(c) - T(t.from);
	if (!u && !d || u !== 0 && d !== 0 && Math.abs(u) !== Math.abs(d)) return null;
	let f = Math.sign(u), p = Math.sign(d);
	for (let n = j(t.from, f, p); n !== c; n = j(n, f, p)) if (n < 0 || e.board[n]) return null;
	let m = nn(e.board, o, t.captures), h = {
		from: t.from,
		to: t.to,
		captures: [...t.captures],
		power: "strike"
	};
	return m && (h.selfRemove = !0), n && (h.via = n), h;
}
function Pn(e) {
	let t = 0, n = 0, r = 0, i = -1, a = [0, 0];
	for (let o = 0; o < 64; o++) {
		let s = e[o];
		if (!s) continue;
		let c = S(s);
		if (c !== 6) {
			if (c === 1 || c === 4 || c === 5 || c === 7 || c === 10 || c === 11 || c === 13 || c === 15 || c === 12 && !K.ogreNoCapture || c === 9 && K.guardCaptures === "any" || c === 8 && K.paladinChecks) return !1;
			if (c !== 3 && c !== 2 && c !== 14) {
				a[C(s)]++;
				continue;
			}
			if (t |= 1 << C(s), n++, c === 3) {
				let e = w(o) + T(o) & 1;
				if (i !== -1 && i !== e) return !1;
				i = e, r++;
			}
			if (t === 3 && r !== n) return !1;
		}
	}
	if (r !== n && n > 1 || n && (a[0] || a[1])) return !1;
	let o = P(0), s = P(1);
	return !(!K.mercyCaptures && (o === "Mercy" || s === "Mercy") || K.deathTouchReach && (o === "DeathTouch" || s === "DeathTouch") || K.darknessKingStep2 && K.darknessKingStepTakes && (o === "Darkness" || s === "Darkness") || r > 1 && (o === "Flight" || s === "Flight" || Ie("Flight") || Ie("Curse") || Ie("EarthQuake") || Ie("EarthQuakeB")));
}
function Fn(e, t, n, r, i, a) {
	return !K.insufficientMaterial || !Pn(e) || K.guardCaptures === "any" && r && (r[0] > 0 || r[1] > 0) || K.guardReserve !== "off" && r && (r[0] > 0 || r[1] > 0) && e.some((e) => S(e) === 3 || S(e) === 2 || S(e) === 14) ? !1 : !Rn(e, 0, t, i, n, r, a) && !Rn(e, 1, t, i, n, r, a);
}
var In = (e) => e === "Growth" || e === "GrowthB";
function Ln(e, t, n, r) {
	for (; n < K.piles[e].length && Pe(e, n) < 8;) {
		let i = -1, a = -1, o = -1;
		for (let s = 0; s < Pe(e, n); s++) {
			if (t & 1 << s) continue;
			let n = L(e, s);
			In(n) ? i = s : n === "MirrorB" ? o = s : n === "Mirror" && r && (a = s);
		}
		let s = i >= 0 && o >= 0 ? o : a >= 0 ? a : i;
		if (s < 0) break;
		t |= 1 << s, n++;
	}
	return n;
}
function Rn(e, t, n, r, i, a, o) {
	let s = n?.[t] ?? 0, c = r?.[t] ?? 0;
	if (!I(t).length) return P(t) === "Strike" && Be(t, s);
	let l = t ^ 1, u = o?.[l], d = r?.[l] ?? 0, f = Ln(t, s, c, In(u) || K.piles[t].length > c && Fe(t, "Mirror") && Ln(l, n?.[l] ?? 0, d, In(o?.[t])) > d), p = (e) => Re(t, s, e, f) || u === e && Re(t, s, "Mirror", f);
	if (p("Strike")) return !0;
	if (i && p("Salvation")) {
		for (let e = 1; e < 16; e++) if (Qe(e) && i[t * 16 + e] > 0) return !0;
	}
	if ((p("Morph") || p("MorphB")) && ((a?.[t] ?? 0) > 0 && K.guardReserve !== "off" || e.some((e) => e && C(e) === t && S(e) !== 6))) return !0;
	for (let e of zn) if (p(e)) return !0;
	return !1;
}
var zn = [
	"Spawn",
	"SpawnK",
	"Spawn2",
	"SpawnK2"
];
function Bn(e, t) {
	return z(e.board, e.turn) < 0 ? "checkmate" : (t ? t().length === 0 : !jn(e)) ? Gt(e) ? "checkmate" : "stalemate" : K.fiftyMove && e.halfmove >= 100 ? "draw50" : Fn(e.board, e.used, e.lost, e.waiting, e.drawn, e.last) ? "drawMaterial" : "playing";
}
var Vn = !1;
function Hn(e, t, n) {
	if (!Ve(e.turn) || t.power || t.swap || t.shove || t.pushes || t.drop || t.castle || t.pass || t.captures.length) return null;
	let r = e.board[t.from];
	if (!r || S(r) !== 1 || C(r) !== e.turn) return null;
	let i;
	Vn = !0;
	try {
		i = An(e);
	} finally {
		Vn = !1;
	}
	return i.find((e) => e.power === "march" && e.from === t.from && e.to === t.to && e.promo === t.promo && e.via === n) ?? null;
}
//#endregion
//#region src/rules/design.ts
var Un = {
	n: [0, 1],
	ne: [1, 1],
	e: [1, 0],
	se: [1, -1],
	s: [0, -1],
	sw: [-1, -1],
	w: [-1, 0],
	nw: [-1, 1]
}, Wn = (e, t) => ({
	move: 1,
	captured: !!(e[t] & 32),
	card: !1
}), W = (e, t, n) => {
	let r = w(e) + t, i = T(e) + n;
	return r < 0 || r > 7 || i < 0 || i > 7 ? -1 : E(r, i);
}, Gn = [
	[0, 1],
	[1, 1],
	[1, 0],
	[1, -1],
	[0, -1],
	[-1, -1],
	[-1, 0],
	[-1, 1]
];
function Kn(e, t, n, r = Wn(t, n)) {
	let i = C(t[n]), a = i === 1 ? 7 - T(n) : T(n);
	switch (e.on) {
		case "zone": return e.zone === "startRank" ? a === 1 : e.zone === "ownHalf" ? a <= 3 : e.zone === "enemyHalf" ? a >= 4 : e.zone === "lastRank" ? a === 7 : k.includes(n);
		case "near": return Gn.some(([r, a]) => {
			let o = W(n, r, a), s = o >= 0 ? t[o] : 0;
			return s ? e.who === "enemy" ? C(s) !== i : C(s) === i && (e.who === "friend" || S(s) === (e.who === "king" ? 6 : " PNBRQKALGMSOCVT".indexOf(e.who))) : !1;
		});
		case "fromMove": return r.move >= e.n;
		case "beforeMove": return r.move < e.n;
		case "afterFirstCapture": return r.captured;
		case "afterCard": return r.card;
		default: return !0;
	}
}
var qn = {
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
function Jn(e, t, n, r) {
	let i = e.like && e.rules.some((e) => e.does.a === "movesLike" && Kn(e.when, t, n, r)), a = /* @__PURE__ */ new Map(), o = new Set(e.lines);
	for (let t of i ? [e, e.like] : [e]) {
		for (let e of t.squares) {
			let t = `${e.x},${e.y}`, n = a.get(t) ?? {
				x: e.x,
				y: e.y,
				m: !1,
				t: !1,
				s: !1
			}, r = qn[e.mark];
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
function Yn(e, t, n) {
	let r = e.rules.find((e) => e.does.a === "cannotBeTaken");
	return r?.does.a === "cannotBeTaken" && r.when.on !== "always" && Kn(r.when, t, n) ? r.does.by === "pawns" ? 1 : 4 : 0;
}
function Xn(e, t, n, r, i, a, o = Wn(e, t)) {
	let s = C(e[t]), c = s === 1 ? -1 : 1, l = e[t] & -16 | 15, u = n === "all", d = (n) => i.rules.find((r) => r.does.a === n && Kn(r.when, e, t, o))?.does, f = d("linesPass"), p = d("cannotTake"), m = n !== "attacks" && d("chain"), h = d("removedAfter"), g = i.rules.find((e) => e.does.a === "becomes"), { can: _, lines: ee } = Jn(i, e, t, o), v = (e) => p?.a === "cannotTake" && (p.what === "any" || p.what === "king" && e === 6 || p.what === "pawns" && e === 1) ? "cannotTake" : R(l, e) ? null : "guardImmune", y = (e, t, n = []) => {
		if (t < 0 || !e[t] || C(e[t]) === s) return !1;
		let r = v(S(e[t]));
		return r && a?.push({
			sq: t,
			why: r,
			caps: n
		}), !r;
	}, te = r.length, ne = (t) => h?.a === "removedAfter" && t.some((t) => h.what === "any" || S(e[t]) !== 1), re = (e, t, n, r) => {
		for (let i of _.values()) if (i.t) {
			let a = W(t, i.x, i.y * c);
			y(e, a, n) && r(a);
		}
		for (let i of ee) {
			let [a, o] = Un[i];
			for (let i = W(t, a, o * c); i >= 0; i = W(i, a, o * c)) {
				let t = e[i];
				if (t) {
					if (C(t) === s) {
						if (f) continue;
						break;
					}
					if (y(e, i, n) && r(i), f?.a !== "linesPass" || f.over !== "any") break;
				}
			}
		}
	}, ie = (e) => {
		e.captures.length && ne(e.captures) && (e.selfRemove = !0), r.push(e);
	}, ae = (e, n) => {
		let r = n[n.length - 1];
		if (!m || m.a === "chain" && m.beast && n.length >= ot() || S(e[r]) === 6 || ne(n)) return;
		let i = new Uint8Array(e);
		i[r] = 0, i[t] = 0;
		let o = /* @__PURE__ */ new Set();
		re(i, r, n, (e) => {
			if (S(i[e]) === 6) {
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
			ie({
				from: t,
				to: e,
				captures: r
			}), ae(i, r);
		});
	};
	for (let n of _.values()) {
		let r = W(t, n.x, n.y * c);
		r < 0 || (e[r] ? n.s && y(e, r) && ie({
			from: t,
			to: t,
			captures: [r]
		}) : n.m && u && ie({
			from: t,
			to: r,
			captures: []
		}));
	}
	if (u) for (let n of ee) {
		let [r, i] = Un[n];
		for (let n = W(t, r, i * c); n >= 0; n = W(n, r, i * c)) if (!e[n]) ie({
			from: t,
			to: n,
			captures: []
		});
		else {
			if (C(e[n]) === s) {
				if (f) continue;
				break;
			}
			if (f?.a === "linesPass" && f.over === "any") continue;
			break;
		}
	}
	let oe = /* @__PURE__ */ new Set();
	if (re(e, t, [], (n) => {
		oe.has(n) || (oe.add(n), ie({
			from: t,
			to: n,
			captures: [n]
		}), ae(e, [n]));
	}), u && d("step2")) {
		let n = W(t, 0, c), i = W(t, 0, 2 * c);
		n >= 0 && i >= 0 && !e[n] && !e[i] && !r.some((e, t) => t >= te && e.to === i && !e.captures.length) && ie({
			from: t,
			to: i,
			captures: []
		});
	}
	let se = d("swap"), ce = d("push");
	if (u) for (let [n, i] of Gn) {
		let o = W(t, n, i * c), l = o >= 0 ? e[o] : 0;
		if (!l) continue;
		let u = S(l) === 6, d = W(o, n, i * c), f = (e) => S(l) === 1 && (T(e) === 0 || T(e) === 7);
		se?.a === "swap" && C(l) === s == (se.with === "friend") && (u ? a?.push({
			sq: o,
			why: "swap",
			caps: []
		}) : N(l, t) && !f(t) && r.push({
			from: t,
			to: o,
			captures: [],
			swap: !0
		})), ce?.a === "push" && d >= 0 && !e[d] && (u || !f(d) && N(l, d)) && (u ? a?.push({
			sq: o,
			why: "push",
			caps: []
		}) : r.push({
			from: t,
			to: ce.then === "follow" ? o : t,
			captures: [],
			shove: {
				from: o,
				to: d
			}
		}));
	}
	if (g?.does.a !== "becomes") return;
	let le = (g.does.into === "choice" ? [
		"Q",
		"R",
		"B",
		"N"
	] : [g.does.into]).map((e) => b.indexOf(e)), ue = s === 1 ? 0 : 7, de = r.splice(te);
	for (let e of de) if (!e.selfRemove && !e.swap && (g.when.on === "firstTake" ? e.captures.length > 0 && !o.captured : T(e.to) === ue && e.to !== t)) for (let t of le) r.push({
		...e,
		promo: t
	});
	else r.push(e);
}
//#endregion
//#region src/workshop/model.ts
var Zn = Object.keys(_), Qn = [
	"n",
	"ne",
	"e",
	"se",
	"s",
	"sw",
	"w",
	"nw"
], $n = [
	"n",
	"e",
	"s",
	"w"
], er = [
	"ne",
	"se",
	"sw",
	"nw"
], tr = "3 of 3 rules. Remove one to add another.";
function nr(e, t, n) {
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
var rr = (e, t, n = "all") => e.flatMap(([e, t]) => nr(e, t, n)).map(([e, n]) => ({
	x: e,
	y: n,
	mark: t
})), ir = (e) => rr([[0, 1], [1, 1]], e), ar = () => rr([[1, 2]], "both"), or = (e, t) => ({
	when: e,
	does: t
}), sr = { on: "always" }, cr = [
	{
		key: "pawn",
		name: "Pawn",
		body: "P",
		paintOn: "lr",
		squares: [{
			x: 0,
			y: 1,
			mark: "move"
		}, ...rr([[1, 1]], "take", "lr")],
		lines: [],
		rules: [or({
			on: "zone",
			zone: "startRank"
		}, { a: "step2" }), or({
			on: "reaches",
			zone: "lastRank"
		}, {
			a: "becomes",
			into: "choice"
		})]
	},
	{
		key: "knight",
		name: "Knight",
		body: "N",
		paintOn: "all",
		squares: ar(),
		lines: [],
		rules: []
	},
	{
		key: "bishop",
		name: "Bishop",
		body: "B",
		paintOn: "all",
		squares: [],
		lines: [...er],
		rules: []
	},
	{
		key: "rook",
		name: "Rook",
		body: "R",
		paintOn: "all",
		squares: [],
		lines: [...$n],
		rules: []
	},
	{
		key: "queen",
		name: "Queen",
		body: "Q",
		paintOn: "all",
		squares: [],
		lines: [...Qn],
		rules: []
	},
	{
		key: "archer",
		name: "Archer",
		body: "A",
		paintOn: "lr",
		lines: [],
		rules: [],
		squares: [
			...rr([[0, 1]], "move"),
			...rr([[1, 1]], "move"),
			...rr([
				[0, 2],
				[2, 0],
				[0, -2],
				[2, 2]
			], "shoot", "lr")
		]
	},
	{
		key: "paladin",
		name: "Paladin",
		body: "L",
		paintOn: "all",
		squares: [],
		lines: [...Qn],
		rules: [
			or(sr, {
				a: "linesPass",
				over: "own"
			}),
			or({ on: "takes" }, {
				a: "removedAfter",
				what: "piece"
			}),
			or(sr, {
				a: "cannotTake",
				what: "king"
			})
		]
	},
	{
		key: "guard",
		name: "Guard",
		body: "G",
		paintOn: "all",
		squares: ir("move"),
		lines: [],
		rules: [or(sr, {
			a: "cannotBeTaken",
			by: "allButKing"
		})]
	},
	{
		key: "maester",
		name: "Maester",
		body: "M",
		paintOn: "all",
		squares: ir("both"),
		lines: [],
		rules: [or(sr, {
			a: "swap",
			with: "friend"
		})],
		note: "Not in the Workshop: the long swap with the king."
	},
	{
		key: "beast",
		name: "Beast",
		body: "S",
		paintOn: "all",
		squares: ir("both"),
		lines: [],
		rules: [or({ on: "takes" }, {
			a: "chain",
			beast: !0
		})]
	},
	{
		key: "ogre",
		name: "Ogre",
		body: "O",
		paintOn: "all",
		squares: ir("both"),
		lines: [],
		rules: [or(sr, {
			a: "push",
			then: "follow"
		})]
	}
], lr = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
m.map((e) => e.a);
function ur(e) {
	if (e.rules.length > 3) return tr;
	if (new Set(e.rules.map((e) => e.does.a)).size < e.rules.length) return "Already in this piece.";
	for (let t of e.rules) if (!re(t)) return "That choice does not fit this rule.";
	return e.rules.some((e) => e.does.a === "cannotBeTaken" && e.does.by === "allButKing") && c(e) ? "Only a king can take this piece, so it cannot take. Remove that rule first." : null;
}
var dr = (e) => !e.squares.length && !e.lines.length && !e.rules.some((e) => e.does.a === "movesLike" || e.does.a === "step2"), fr = (e) => new TextDecoder().decode(Uint8Array.from(atob(e.replace(/-/g, "+").replace(/_/g, "/")), (e) => e.charCodeAt(0))), pr = /^[\p{L}\p{N} '()-]{1,18}$/u, mr = [
	"Frost",
	"Flame",
	"Stratus",
	"Mud",
	"Spirit",
	"Shadow"
], hr = (e) => Number.isInteger(e) && Math.abs(e) <= 3, gr = (e) => pr.test(e) && e.trim() === e;
function _r(e) {
	let { squares: t, lines: n, rules: i, look: a, letter: o } = e;
	if (typeof o != "string" || o.length !== 1 || !"DFHIJUWXYZ".includes(o) || !(y(a, [
		"body",
		"auto",
		"glow",
		"army"
	]) || y(a, [
		"body",
		"auto",
		"glow",
		"army",
		"figure"
	])) || !Zn.concat("token").includes(a.body) || a.figure !== void 0 && (typeof a.figure != "string" || !r(a.figure)) || typeof a.auto != "boolean" || !(a.glow === null || mr.includes(a.glow)) || a.army !== 0 && a.army !== 1 || !Array.isArray(t) || t.length > 48 || !Array.isArray(n) || !Array.isArray(i) || i.length > 3) return !1;
	let s = [
		"both",
		"move",
		"take",
		"shoot",
		"moveShoot"
	];
	return !t.every((e) => y(e, [
		"x",
		"y",
		"mark"
	]) && hr(e.x) && hr(e.y) && (e.x || e.y) && s.includes(e.mark)) || new Set(t.map((e) => `${e.x},${e.y}`)).size !== t.length || !n.every((e) => Qn.includes(e)) || new Set(n).size !== n.length ? !1 : i.every((e) => re(e));
}
function vr(e) {
	if (e.length > 4e3 || !/^[\w-]+$/.test(e)) return null;
	let t;
	try {
		t = JSON.parse(fr(e));
	} catch {
		return null;
	}
	if (!y(t, [
		"kind",
		"squares",
		"lines",
		"rules",
		"name",
		"look",
		"letter"
	]) || t.kind !== "piece" || typeof t.name != "string" || !gr(t.name) || !_r(t)) return null;
	let n = {
		v: 1,
		kind: "piece",
		id: lr(),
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
	return ur(n) || dr(n) ? null : n;
}
//#endregion
//#region src/rules/rules.ts
var yr = (e) => e.startsWith("lineup:"), br = (e) => /^[PNBRQKALGMSO]{8}$/.test(e) && e.split("K").length === 2 && /[^KP]/.test(e);
function xr(e) {
	let [, t, n, ...r] = e.split(":");
	if (r.length || !br(t) || !br(n)) throw Error("bad promotionSet lineup");
}
var Sr = /* @__PURE__ */ "Mimic.Vault.Curse.SkyLift.Salvation.Rage.RageB.Mirror.MirrorB.Firewall.FirewallB.EarthQuake.EarthQuakeB.Burn.FireStarter.Control.Rescue.Growth.GrowthB.Rally.Morph.MorphB.Spawn.SpawnK.Spawn2.SpawnK2.MorphP.MorphS".split("."), Cr = Object.freeze({
	Frost: ["Freeze", "IceWall"],
	Flame: ["Strike", "Haste"],
	Stratus: ["Flight", "Sacrifice"],
	Mud: ["March", "Leap"],
	Spirit: ["HolyLight", "Mercy"],
	Shadow: ["DeathTouch", "Darkness"]
}), wr = Object.freeze({
	Freeze: "freezeUses",
	IceWall: "iceWallUses",
	Strike: "strikeUses",
	Haste: "hasteUses",
	Flight: "flightUses",
	Sacrifice: "sacrificeUses",
	March: "marchUses",
	Leap: "leapUses"
}), Tr = [...Object.keys(wr), ...Sr];
function Er(e) {
	let t = e.trim();
	if (!t || t === "none" || t === "-") return null;
	let [n = "", r = ""] = t.split(":"), i = Object.keys(Cr).find((e) => e.toLowerCase() === n.toLowerCase());
	if (!i) throw Error(`unknown king "${n}" (${Object.keys(Cr).join(" | ")} | none)`);
	let a = Cr[i].find((e) => e.toLowerCase() === r.toLowerCase());
	if (!a) throw Error(`king ${i} has no power "${r}" (${Cr[i].join(" | ")})`);
	return {
		king: i,
		power: a
	};
}
function Dr(e) {
	let t = e.split(","), n = Er(t[0] ?? "");
	return [n, t.length > 1 ? Er(t[1]) : n];
}
var G = Object.freeze({
	archerChecks: !0,
	beastChains: !0,
	beastChainMax: 3,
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
}), K = { ...G }, Or = Object.freeze({
	...G,
	archerMove: "ortho",
	archerShots: "classic",
	beastCaptureForward: !1,
	beastChainMax: 0,
	beastMove: "forward",
	paladinKamikaze: "always",
	guardNextToKing: !1,
	promotionSet: "anyNonKing"
}), kr = Object.freeze({
	...Or,
	archerMove: "fwdBack",
	archerShots: "forward3",
	beastMove: "diagFwdBack",
	beastCapture: "diagForward"
}), Ar = Object.freeze({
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
	deathTouchReachForwardBack: !0,
	iceWallUses: 2
}), jr = Object.freeze({
	...Ar,
	iceWallUses: 1
}), Mr = [
	"fromMove",
	"beforeMove",
	"afterCard"
], Nr = ["", null];
function Pr() {
	let e = K.design?.code ?? "";
	return Nr[0] !== e && (Nr = [e, e ? vr(e) : null]), Nr[1];
}
function Fr(e) {
	if (Object.assign(K, G, e), yr(K.promotionSet) && xr(K.promotionSet), !Number.isInteger(K.beastChainMax) || K.beastChainMax < 0 || K.beastChainMax > 63) throw Error("beastChainMax: expected 0–63 captures");
	for (let e of [0, 1]) {
		if (K.hands[e].length > 8) throw Error(`side ${e}: a hand holds at most 8 cards, not ${K.hands[e].length}`);
		let t = K.kings[e]?.power, n = t && wr[t], r = !!n && (t !== "March" && t !== "Leap" || K[n] !== 0);
		if (K.hands[e].length && r) throw Error(`side ${e} has a hand and the king power ${t}: card mode plays kings without spendable powers`);
		if (t && t in K.fromMove && !r) throw Error(`fromMove: ${t} is always on for side ${e}; only a spendable power or a card can wait for a move`);
	}
	for (let e of Object.keys(K.fromMove)) if (!Tr.includes(e)) throw Error(`fromMove: ${e} is always on; only a spendable power or a card can wait for a move`);
	let t = K.design && ur(K.design), n = K.design?.rules.find((e) => Mr.includes(e.when.on));
	if (t) throw Error(`design: ${t}`);
	if (n) throw Error(`design: the When "${n.when.on}" needs the game's history, which version 1 does not keep`);
	return K;
}
//#endregion
//#region src/rules/readings.ts
var Ir = "lineup";
function Lr(e, t = Ir) {
	if (t !== "lineup" || e.preset && e.preset !== "current") return {};
	let n = e.fen?.match(/^([a-z]{8})\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/([A-Z]{8}) w (?:-|[KQkq]{1,4}) - 0 1$/), r = e.backRank || n?.[2], i = n?.[1].toUpperCase() ?? r;
	return !r || !i || !br(r) || !br(i) ? {} : { promotionSet: `lineup:${r}:${i}` };
}
//#endregion
//#region src/rules/setup.ts
var Rr = "QOLRRBBNNAAGMMS", zr = "RNBQKBNR";
function Br(e, t) {
	for (let n = e.length - 1; n > 0; n--) {
		let r = Math.floor(t() * (n + 1));
		[e[n], e[r]] = [e[r], e[n]];
	}
	return e;
}
function Vr(e = Math.random, t = Rr, n = K) {
	for (;;) {
		let r = Br([...Br(t.split(""), e).slice(0, 7), "K"], e), i = r.indexOf("K"), a = r.indexOf("G");
		if (n.guardNextToKing && a >= 0 && Math.abs(a - i) !== 1) {
			let t = [i - 1, i + 1].filter((e) => e >= 0 && e < 8), n = t[t.length > 1 ? Math.floor(e() * 2) : 0];
			[r[a], r[n]] = [r[n], r[a]];
		}
		let o = r.flatMap((e, t) => e === "B" ? [t] : []);
		if (!(n.bishopsOppositeColours && o.length === 2 && (o[0] + o[1]) % 2 == 0)) return r.join("");
	}
}
var Hr = (e) => new Set([...e].filter((e) => "ALGMSO".includes(e))).size;
function Ur(e, t = Rr, n = G) {
	let r = Hr(t) >= 2, i;
	do
		i = Vr(e, t, n);
	while (r && Hr(i) < 2);
	return i;
}
function Wr(e) {
	if (K.guardReserve === "off") return e;
	let t = new Uint8Array(e.board), n = [e.waiting?.[0] ?? 0, e.waiting?.[1] ?? 0];
	for (let e = 0; e < 8; e++) for (let r of [0, 1]) {
		let i = E(e, r === 0 ? 0 : 7);
		t[i] && S(t[i]) === 9 && C(t[i]) === r && (t[i] = 0, n[r]++);
	}
	return n[0] || n[1] ? {
		...e,
		board: t,
		waiting: n
	} : e;
}
function Gr(e = Vr()) {
	if (!/^[A-Z]{8}$/.test(e) || e.split("K").length !== 2) throw Error(`bad back rank ${e}`);
	let t = /* @__PURE__ */ new Uint8Array(64);
	for (let n = 0; n < 8; n++) {
		let r = b.indexOf(e[n]);
		if (r <= 0) throw Error(`bad piece letter ${e[n]}`);
		t[E(n, 0)] = x(r, 0), t[E(n, 7)] = x(r, 1), t[E(n, 1)] = x(1, 0), t[E(n, 6)] = x(1, 1);
	}
	let n = {
		board: t,
		turn: 0,
		halfmove: 0,
		ply: 0,
		move: 1
	};
	return K.classicChess && xn(t) && (n.castle = xn(t)), Wr(n);
}
function Kr(e) {
	let t = [];
	for (let n = 7; n >= 0; n--) {
		let r = "", i = 0;
		for (let t = 0; t < 8; t++) {
			let a = e.board[E(t, n)];
			if (!a) {
				i++;
				continue;
			}
			i &&= (r += i, 0);
			let o = a & 32 ? S(a) === 15 ? "U" : "H" : b[S(a)];
			r += C(a) === 0 ? o : o.toLowerCase();
		}
		i && (r += i), t.push(r);
	}
	let n = qr(e), r = "KQkq".split("").filter((t, n) => (e.castle ?? 0) & 1 << n).join("") || "-";
	return `${t.join("/")} ${e.turn === 0 ? "w" : "b"} ${r} ${e.ep === void 0 ? "-" : D(e.ep)} ${e.halfmove} ${F(e)}${n ? " " + n : ""}`;
}
function qr(e) {
	let t = [];
	if (e.ply !== (F(e) - 1) * 2 + e.turn && t.push("p" + e.ply), e.used && (e.used[0] || e.used[1]) && t.push(`u${e.used[0]}.${e.used[1]}`), e.marks?.forEach((e, n) => {
		e && t.push(`m${D(e.sq)}${n === 1 ? "b" : "w"}${e.all ? "a" : e.ward ? "i" : ""}${(e.left ?? 1) === 1 ? "" : e.left}`);
	}), e.free && t.push("f"), e.haste !== void 0 && t.push(`h${D(e.haste)}${e.rage ? " rto"[e.rage] : ""}`), e.beastRun && t.push(`b${D(e.beastRun.sq)}${e.beastRun.count}`), e.lost) {
		let n = "";
		for (let t = 0; t < 2; t++) for (let r = 1; r < 16; r++) {
			let i = t === 0 ? b[r] : b[r].toLowerCase();
			n += i.repeat(Math.max(0, e.lost[t * 16 + r] ?? 0));
		}
		t.push(`l${n}`);
	}
	return e.waiting && (e.waiting[0] || e.waiting[1]) && t.push(`g${e.waiting[0]}.${e.waiting[1]}`), e.last && (e.last[0] || e.last[1]) && t.push(`y${e.last[0] ?? ""}.${e.last[1] ?? ""}`), e.drawn && (e.drawn[0] || e.drawn[1]) && t.push(`d${e.drawn[0]}.${e.drawn[1]}`), e.doubled && e.turn === 1 && F(e) === 1 && t.push("s"), t.join("/");
}
function Jr(e, t) {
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
					sq: he(i.slice(0, 2)),
					...a ? { left: +a } : {},
					...r ? { ward: !0 } : {},
					...n ? { all: !0 } : {}
				}, t.marks = o;
			} else if (r === "f") t.free = !0;
			else if (r === "h") {
				t.haste = he(i);
				let e = "rto".indexOf(i[2]);
				i[2] && e >= 0 && (t.rage = e + 1);
			} else if (r === "b" && /^[a-h][1-8](?:[1-9]|[1-5]\d|6[0-3])$/.test(i)) {
				let n = he(i.slice(0, 2));
				if (!Et(t.board[n]) || C(t.board[n]) !== t.turn) throw Error(`bad Beast square in ${e}`);
				t.beastRun = {
					sq: n,
					count: Number(i.slice(2))
				};
			} else if (r === "y") {
				let n = (t) => {
					if (t) {
						if (!Tr.includes(t)) throw Error(`bad card ${t} in ${e}`);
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
					let r = t.toUpperCase(), i = b.indexOf(r);
					if (i <= 0) throw Error(`bad reserve letter ${t} in ${e}`);
					n[(t === r ? 0 : 1) * 16 + i]++;
				}
				t.lost = n;
			} else if (r === "g") {
				let [e = "0", n = "0"] = i.split(".");
				t.waiting = [+e, +n];
			} else if (r === "p" && /^(0|[1-9]\d*)$/.test(i) && Number.isSafeInteger(Number(i))) t.ply = Number(i);
			else if (r === "s" && !i && t.turn === 1 && t.move === 1) t.doubled = !0;
			else throw Error(`bad power field ${e}`);
		}
	}
}
function Yr(e, t, n) {
	if (!/^(-|K?Q?k?q?)$/.test(e)) throw Error(`bad castling field ${e}`);
	let r = 0;
	for (let t of e) t !== "-" && (r |= 1 << "KQkq".indexOf(t));
	if (r &= xn(n.board), r && (n.castle = r), t === "-") return;
	if (!/^[a-h][36]$/.test(t)) throw Error(`bad en-passant field ${t}`);
	let i = he(t), a = n.doubled && t[1] === "6" ? 1 : n.turn ^ 1, o = a === 0 ? 8 : -8;
	Cn(n.board, {
		from: i - o,
		to: i + o,
		captures: []
	}, a) >= 0 && !n.board[i] && !n.board[i - o] && (n.ep = i);
}
function Xr(e) {
	let [t, n = "w", r = "-", i = "-", a = "0", o = "1", s = ""] = e.trim().split(/\s+/), c = /* @__PURE__ */ new Uint8Array(64), l = t.split("/");
	if (l.length !== 8) throw Error(`bad FEN ${e}`);
	l.forEach((t, n) => {
		let r = 0;
		for (let i of t) {
			if (/\d/.test(i)) {
				r += +i;
				continue;
			}
			let t = i.toUpperCase(), a = t === "H" || t === "U" ? 32 : 0, o = t === "H" ? 9 : t === "U" ? 15 : b.indexOf(t);
			if (o <= 0 || r > 7) throw Error(`bad FEN ${e}`);
			c[E(r++, 7 - n)] = x(o, i === t ? 0 : 1) | a;
		}
	});
	let u = n === "w" ? 0 : 1, d = {
		board: c,
		turn: u,
		halfmove: +a,
		ply: (o - 1) * 2 + u,
		move: +o
	};
	return Jr(s, d), K.classicChess && Yr(r, i, d), d;
}
function Zr(e, t) {
	let n = $r(e, t);
	return t.via === "mirror" ? n + "!Y" : t.via === "mirrorb" ? n + "!Z" : n;
}
var Qr = {
	salvation: "!R",
	spawn: "!S",
	spawnk: "!SK",
	spawn2: "!S2",
	spawnk2: "!SK2"
};
function $r(e, t) {
	let n = S(e.board[t.from]), r = n === 1 ? "" : b[n];
	if (t.pass) return "--";
	if (t.drop) return `${b[t.drop]}@${D(t.to)}${t.drop2 === void 0 ? "" : "," + D(t.drop2)}${Qr[t.power ?? ""] ?? ""}`;
	if (t.power === "freeze") return `!F:${D(t.to)}`;
	if (t.power === "ward") return `!W:${D(t.to)}`;
	if (t.power === "sacrifice") return `!S:${D(t.from)}=${b[t.promo ?? 0]}`;
	if (t.power === "morph" || t.power === "morphb") return `!I${t.power === "morphb" ? "+" : ""}:${D(t.from)}=${b[t.promo ?? 0]}`;
	if (t.power === "morphp") return `!IP:${D(t.from)}=${b[t.promo ?? 0]}`;
	if (t.power === "morphs") return `!IS:${D(t.from)}<>${D(t.to)}`;
	if (t.power === "flight") return `${r}${D(t.from)}~${D(t.to)}`;
	if (t.power === "curse") return `!C:${D(t.from)}-${D(t.to)}`;
	if (t.power === "skylift") return `!K:${D(t.from)}<>${D(t.to)}`;
	if (t.power === "firewall") return "!P";
	if (t.power === "firewallb") return `!E:${D(t.from)}<>${D(t.to)}`;
	if (t.power === "quake" || t.power === "quakeb") return `${t.power === "quake" ? "!Q" : "!U"}:${D(t.from)}`;
	if (t.power === "rescue") return `!D:${D(t.from)}`;
	if (t.power === "growth") return "!G";
	if (t.power === "growthb") return "!G+";
	let i;
	return i = t.castle ? t.castle.from > t.from ? "O-O" : "O-O-O" : t.shove ? `${r}${D(t.from)}>${D(t.shove.from)}-${D(t.shove.to)}` : t.swap ? `${r}${D(t.from)}<>${D(t.to)}` : (n === 14 || t.power === "control") && t.captures.length === 1 && t.to !== t.captures[0] && (n === 14 || t.to !== t.from) ? `${r}${D(t.from)}x${D(t.captures[0])}-${D(t.to)}` : t.to === t.from ? `${r}${D(t.from)}*${D(t.captures[0])}` : t.captures.length > 1 ? `${r}${D(t.from)}${t.captures.map((e) => "x" + D(e)).join("")}` : `${r}${D(t.from)}${t.captures.length ? "x" : "-"}${D(t.to)}`, t.promo && (i += "=" + b[t.promo]), t.power === "strike" ? i += "!" : t.power === "haste" ? i += "!H" : t.power === "march" ? i += "!M" : t.power === "leap" ? i += "!L" : t.power === "mimic" ? i += "!X" : t.power === "vault" ? i += "!V" : t.power === "rage" ? i += "!A" : t.power === "rageb" ? i += "!B" : t.power === "rally" ? i += "!J" : t.power === "burn" ? i += "!N" : t.power === "firestarter" ? i += "!T" : t.power === "control" && (i += "!O"), i;
}
function ei(e, t, n) {
	let r, i, a = /^(.+)!M(!Y|!Z)?$/.exec(t);
	if (a) {
		let t = n.find((t) => Zr(e, t) === a[1]);
		return t ? Hn(e, t, a[2] === "!Y" ? "mirror" : a[2] === "!Z" ? "mirrorb" : void 0) : null;
	}
	if (t.endsWith("!!Y")) r = t.slice(0, -3), i = "mirror";
	else if (t.endsWith("!!Z")) r = t.slice(0, -3), i = "mirrorb";
	else if (t.endsWith("!") && !t.startsWith("!")) r = t.slice(0, -1);
	else return null;
	let o = n.find((t) => Zr(e, t) === r);
	return o ? Nn(e, o, i) : null;
}
//#endregion
//#region src/rules/repetition.ts
var ti = 2611923443488327891n;
function ni() {
	ti = BigInt.asUintN(64, ti + 11400714819323198485n);
	let e = BigInt.asUintN(64, (ti ^ ti >> 30n) * 13787848793156543929n);
	return e = BigInt.asUintN(64, (e ^ e >> 27n) * 10723151780598845931n), e ^ e >> 31n;
}
var ri = /* @__PURE__ */ new Uint32Array(16388), ii = ri.length - 4;
for (let e = 256; e < ri.length; e += 2) {
	let t = ni();
	ri[e] = Number(t & 4294967295n), ri[e + 1] = Number(t >> 32n);
}
function ai(e, t, n) {
	e[t] ^= ri[n], e[t + 1] ^= ri[n + 1], e[t + 2] ^= ri[n + 2], e[t + 3] ^= ri[n + 3];
}
function oi(e, t, n) {
	n.fill(0, 0, 4);
	for (let t = 0; t < 64; t++) e[t] && ai(n, 0, (e[t] * 64 + t) * 4);
	t === 1 && ai(n, 0, ii);
}
var si = (e, t, n, r, i, a, o, s) => (e | t + 1 << 4 | n + 1 << 11 | Number(r) << 18 | i << 19 | a << 21 | o << 23) + (s ? Na(s) * 2 ** 24 : 0), ci = 8, li = 44, ui = (e) => e ? Tr.indexOf(e) + 1 : 0;
function di(e, t, n, r, i, a) {
	e[ci + t * 2] = n < 0 ? 0 : n + 1 + 64 * Number(i) + 128 * Number(a), e[ci + t * 2 + 1] = n < 0 ? 0 : r;
}
function fi(e, t, n, r, i, a, o) {
	e[t] = I(t).length || Ne(t) > 0 ? n : 0, e[li + t] = me(t), e[2 + t] = r, e[4 + t] = i, e[6 + t] = Ge() ? ui(a) : 0;
	let s = o && We(t);
	for (let n = 0; n < 16; n++) {
		let r = t * 16 + n;
		e[12 + r] = s && n && Qe(n) ? o[r] ?? 0 : 0;
	}
}
var pi = (e) => e === "Growth" || e === "GrowthB";
function mi(e, t, n, r, i, a, o) {
	let s = 0;
	for (let c = 0; c < 2; c++) {
		let l = c, u = l ? t : e, d = l ? r : n, f = l ? i : a;
		if (!I(l).length) {
			let e = P(l);
			e && Be(l, u) && (s = Math.max(s, K.fromMove[e] ?? 0));
			continue;
		}
		let p = Pe(l, d), m = d < K.piles[l].length && p < 8, h;
		for (let e = 0; e < p; e++) {
			if (u & 1 << e) continue;
			let t = L(l, e);
			s = Math.max(s, K.fromMove[t] ?? 0), t === "Mirror" && f && (s = Math.max(s, K.fromMove[f] ?? 0)), pi(t) && (h = t);
		}
		if (s === o) return s;
		if (m) for (let c = 0; c < p; c++) {
			if (u & 1 << c) continue;
			let d = L(l, c), p = d === "Mirror" ? f : d === "MirrorB" ? h : d;
			if (!pi(p)) continue;
			let m = !0;
			for (let e = 0; e < c; e++) !(u & 1 << e) && L(l, e) === d && (m = !1);
			if (!m) continue;
			let g = u | 1 << c;
			if (s = Math.max(s, l ? mi(e, g, n, r + 1, i, p, o) : mi(g, t, n + 1, r, p, a, o)), s === o) return s;
		}
	}
	return s;
}
function hi(e) {
	let t = 0;
	for (let e in K.fromMove) t = Math.max(t, K.fromMove[e] ?? 0);
	return t && mi(e[0], e[1], e[2], e[3], Tr[e[6] - 1], Tr[e[7] - 1], t);
}
function gi(e, t, n, r, i, a) {
	let o = /* @__PURE__ */ new Float64Array(8);
	for (let e = 0; e < 64; e++) o[e >> 3] += a[e] * 2 ** ((e & 7) * 6);
	let s = i.length;
	for (; s && i[s - 1] === 0;) s--;
	return "k1/" + [
		e[t],
		e[t + 1],
		e[t + 2],
		e[t + 3],
		n,
		r,
		...i.subarray(0, s)
	].join(",") + "/" + o.join(",");
}
function _i(e) {
	let t = /* @__PURE__ */ new Uint32Array(4), n = /* @__PURE__ */ new Float64Array(46);
	oi(e.board, e.turn, t);
	for (let t = 0; t < 2; t++) {
		let r = t, i = e.marks?.[r];
		fi(n, r, e.used?.[r] ?? 0, e.drawn?.[r] ?? 0, e.waiting?.[r] ?? 0, e.last?.[r], e.lost), di(n, r, i?.sq ?? -1, i?.left ?? 1, !!i?.ward, !!i?.all);
	}
	let r = F(e), i = K.secondPlayerDoubleFirstTurn && r === 1 ? e.doubled ? 2 : 1 : 0;
	return gi(t, 0, si(e.castle ?? 0, La(e), e.haste ?? -1, !!e.free, e.rage ?? 0, i, e.turn, e.beastRun), Math.max(0, hi(n) - r), n, e.board);
}
//#endregion
//#region src/rules/position-key.ts
var vi = 2654435769, yi = () => (vi ^= vi << 13, vi ^= vi >>> 17, vi ^= vi << 5, vi >>> 0), bi = 1779033703, xi = () => {
	yi();
	let e = bi = bi + 1831565813 | 0;
	return e = Math.imul(e ^ e >>> 15, 1 | e), e = e + Math.imul(e ^ e >>> 7, 61 | e) ^ e, (e ^ e >>> 14) >>> 0 & 1048575;
}, Si = 16, Ci = /* @__PURE__ */ new Int32Array(4096), wi = /* @__PURE__ */ new Int32Array(4096), Ti = (e, t, n) => {
	let r = (e * 2 + t) * Si + n << 6;
	for (let e = r; e < r + 64; e++) Ci[e] = yi() | 0, wi[e] = xi();
};
for (let e = 0; e < 2; e++) for (let t = 0; t < 12; t++) Ti(0, e, t);
var Ei = yi() | 0, Di = xi();
for (let e = 0; e < 2; e++) for (let t = 0; t < 12; t++) Ti(1, e, t);
for (let e = 0; e < 2; e++) for (let t = 0; t < 2; t++) for (let n = 12; n < Si; n++) Ti(e, t, n);
var Oi = (e, t) => ((e & 32 ? 2 : 0) + C(e)) * Si + S(e) << 6 | t, ki = (e, t) => t * 4294967296 + (e >>> 0);
function Ai(e, t, n) {
	let r = 0, i = 0;
	for (let t = 0; t < 64; t++) {
		let n = e[t];
		if (!n) continue;
		let a = Oi(n, t);
		r ^= Ci[a], i ^= wi[a];
	}
	t && (r ^= Ei, i ^= Di), n[0] = r, n[1] = i;
}
var q = (e) => {
	let t = new Int32Array(e), n = new Int32Array(e);
	for (let r = 0; r < e; r++) t[r] = yi() | 0, n[r] = xi();
	return [t, n];
}, [ji, Mi] = q(128), [Ni, Pi] = q(64), [Fi, Ii] = q(16), [Li, Ri] = q(128), [zi, Bi] = q(4), [Vi, Hi] = q(1), [Ui, Wi] = q(2), [Gi, Ki] = q(4), [qi, Ji] = q(8), Yi = (e, t) => e * 4 + Math.min(t, 3), Xi = (e, t) => e * 8 + Math.min(t, 7), Zi = (e, t) => e * 4 + Math.min(t, 3), [Qi, $i] = q(2), [ea, ta] = q(2), [na, ra] = q(64), [ia, aa] = q(16), oa = (e, t) => e * 8 + Math.min(t, 7), [sa, ca] = q(1), la = Int32Array.of(...ea, ...sa), ua = Int32Array.of(...ta, ...ca), [da, fa] = q(64), pa = Int32Array.of(...na, ...da), ma = Int32Array.of(...ra, ...fa), ha = (e, t) => t < 32 ? e * 32 + t : 64 + e * 32 + (t - 32), [ga, _a] = q(4), [va, ya] = q(8), [ba, xa] = q(1), [Sa, Ca] = q(8), [wa, Ta] = q(8), Ea = Int32Array.of(...zi, ...Sa), Da = Int32Array.of(...Bi, ...Ca), Oa = Int32Array.of(...Gi, ...wa), ka = Int32Array.of(...Ki, ...Ta), Aa = (e) => Math.max(0, Math.min(Ea.length - 1, e)) | 0, [ja, Ma] = q(4096), Na = (e) => e.count * 64 + e.sq, [Pa, Fa] = q(32), Ia = /* @__PURE__ */ new Int32Array(2);
function La(e) {
	return Mn(e) ? e.ep : -1;
}
function Ra(e, t = Ia) {
	Ai(e.board, e.turn, t);
	let n = t[0], r = t[1];
	for (let t = 0; t < 2; t++) {
		for (let e = me(t); e; e &= e - 1) {
			let i = t * Si + 31 - Math.clz32(e & -e);
			n ^= Pa[i], r ^= Fa[i];
		}
		let i = e.used?.[t] ?? 0;
		if (I(t).length) for (let e = 0; e < 8; e++) i >> e & 1 && (n ^= Fi[t * 8 + e], r ^= Ii[t * 8 + e]);
		else if (i > 0 && Ne(t) > 0) {
			let e = Xi(t, i);
			n ^= Fi[e], r ^= Ii[e];
		}
		if (e.lost && We(t)) for (let i = 1; i < 16; i++) {
			let a = e.lost[t * 16 + i];
			if (a > 0) {
				let e = Zi(t * 16 + i, a);
				n ^= Li[e], r ^= Ri[e];
			}
		}
		let a = e.waiting?.[t] ?? 0;
		if (a > 0) {
			let e = Yi(t, a);
			n ^= qi[e], r ^= Ji[e];
		}
		let o = e.last?.[t];
		if (o && Ge()) {
			let e = ha(t, Tr.indexOf(o));
			n ^= pa[e], r ^= ma[e];
		}
		let s = e.drawn?.[t] ?? 0;
		if (s > 0) {
			let e = oa(t, s);
			n ^= ia[e], r ^= aa[e];
		}
	}
	for (let t = 0; t < 2; t++) {
		let i = e.marks?.[t];
		if (!i) continue;
		let a = t * 64 + i.sq, o = i.left ?? 1;
		if (n ^= ji[a], r ^= Mi[a], o !== 1) {
			let e = Aa(o);
			n ^= t ? Oa[e] : Ea[e], r ^= t ? ka[e] : Da[e];
		}
		i.ward && (n ^= Ui[t], r ^= Wi[t]), i.all && (n ^= Qi[t], r ^= $i[t]);
	}
	if (e.free && (n ^= Vi[0], r ^= Hi[0]), e.haste !== void 0 && (n ^= Ni[e.haste], r ^= Pi[e.haste]), e.rage && (n ^= la[e.rage - 1], r ^= ua[e.rage - 1]), e.beastRun) {
		let t = Na(e.beastRun);
		n ^= ja[t], r ^= Ma[t];
	}
	for (let t = 0; t < 4; t++) (e.castle ?? 0) & 1 << t && (n ^= ga[t], r ^= _a[t]);
	Nt(e) && (n ^= ba[0], r ^= xa[0]);
	let i = La(e);
	return i >= 0 && (n ^= va[i & 7], r ^= ya[i & 7]), t[0] = n, t[1] = r, ki(n, r);
}
//#endregion
//#region src/game-rules.ts
function za(e) {
	if (e && typeof e == "object") {
		for (let t of Object.values(e)) za(t);
		Object.freeze(e);
	}
	return e;
}
var Ba = class {
	rules;
	constructor(e = G) {
		let t = { ...K };
		try {
			this.rules = za(structuredClone(Fr(structuredClone(e))));
		} finally {
			Object.assign(K, t);
		}
		Object.freeze(this);
	}
	#e(e) {
		let t = { ...K };
		try {
			return Object.assign(K, this.rules), e();
		} finally {
			Object.assign(K, t);
		}
	}
	startPosition(e) {
		let t = e ?? this.randomBackRank();
		return this.#e(() => Gr(t));
	}
	fromFen(e) {
		return this.#e(() => Xr(e));
	}
	randomBackRank(e, t) {
		return Vr(e, t, this.rules);
	}
	repetitionIdentity(e) {
		return this.#e(() => _i(e));
	}
	positionKey(e) {
		return this.#e(() => Ra(e));
	}
	legalMoves(e) {
		return this.#e(() => An(e));
	}
	pseudoMoves(e, t = "all") {
		return this.#e(() => En(e, t));
	}
	inCheck(e) {
		return this.#e(() => Gt(e));
	}
	status(e, t) {
		return this.#e(() => Bn(e, t));
	}
	makeMove(e, t) {
		return this.#e(() => Mt(e, t));
	}
	toLan(e, t) {
		return Zr(e, t);
	}
	legacyStrikeForLan(e, t, n) {
		return this.#e(() => ei(e, t, n));
	}
	genPiece(e, t, n, r) {
		return this.#e(() => St(e, t, n, r));
	}
	designedMoves(e, t, n, r, i) {
		return this.#e(() => {
			let a = [];
			return Xn(e, t, "all", a, n, i, r), a;
		});
	}
	nameOf(...e) {
		return this.#e(() => ae(...e));
	}
	theName(...e) {
		return this.#e(() => oe(...e));
	}
	aName(...e) {
		return this.#e(() => se(...e));
	}
	playedDesign() {
		return this.#e(() => {
			let e = Pr();
			return e ? za(structuredClone(e)) : null;
		});
	}
	markKind(...e) {
		return this.#e(() => Ue(...e));
	}
}, Va = class {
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
	constructor(e, t = G) {
		this.owned = new Ba(t), this.newGame(e);
	}
	newGame(e, t) {
		let n = t ? new Ba(t) : this.owned, r = e ?? n.randomBackRank(), i = n.startPosition(r);
		this.owned = n, this.lifetime = {}, this.backRank = r, this.pos = i, this.history = [], this.seen.clear(), this.cache = null, this.update();
	}
	load(e, t) {
		t && (this.owned = new Ba(t)), this.lifetime = {}, this.backRank = "", this.pos = e, this.history = [], this.seen.clear(), this.cache = null, this.update();
	}
	key() {
		return this.context.repetitionIdentity(this.pos);
	}
	update() {
		let e = this.key();
		this.seen.set(e, (this.seen.get(e) ?? 0) + 1), this.setStatus(e);
	}
	setStatus(e = this.key()) {
		let t = this.context.status(this.pos, () => this.legal);
		this.status = t === "playing" && this.rules.threefold && (this.seen.get(e) ?? 1) >= 3 ? "drawRepetition" : t;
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
		let t = this.key(), n = (this.seen.get(t) ?? 1) - 1;
		return n > 0 ? this.seen.set(t, n) : this.seen.delete(t), this.pos = e.pos, this.cache = null, this.setStatus(), !0;
	}
	playLan(e) {
		let t = 0;
		for (let n of e) {
			if (this.status !== "playing") break;
			let e = this.legal.find((e) => this.context.toLan(this.pos, e) === n) ?? this.context.legacyStrikeForLan(this.pos, n, this.legal);
			if (!e) break;
			this.play(e), t++;
		}
		return t;
	}
}, Ha = { on: "always" }, Ua = (e) => {
	if (e && typeof e == "object" && !Object.isFrozen(e)) {
		Object.freeze(e);
		for (let t of Object.values(e)) Ua(t);
	}
	return e;
}, J = (e) => {
	let t = cr.find((t) => t.key === e);
	if (!t) throw Error(`registry: no Workshop preset "${e}"`);
	return Object.freeze({
		squares: Ua(t.squares),
		lines: Ua(t.lines),
		rules: Ua(t.rules)
	});
}, Wa = (e, t, n = []) => Object.freeze({
	squares: Ua(e),
	lines: Object.freeze([...t]),
	rules: Ua(n)
}), Ga = (e) => `ui/icons/${e}.svg`, Ka = (e) => `ui/pieces/${e}-w.webp`, qa = (e) => e[0].toUpperCase() + e.slice(1), Y = (e) => Object.freeze({
	id: e.name,
	name: e.name,
	letter: e.letter,
	type: e.type,
	status: e.status,
	atoms: e.atoms,
	atomsCover: e.atomsCover,
	hooks: Object.freeze([...e.hooks]),
	ruleKeys: Object.freeze([...e.ruleKeys]),
	ui: Object.freeze({
		label: qa(e.name),
		icon: e.drawn ? Ga(e.name) : null,
		art: e.drawn && e.type !== 6 ? Ka(e.name) : null,
		body: e.body
	}),
	canon: Object.freeze({
		hashSlot: e.type,
		...e.canon
	}),
	eval: Object.freeze({ ...e.eval })
}), Ja = ["leapUses"], X = ["capitalSanctuary", "capitalNoCapture"];
Object.freeze([
	Y({
		name: "pawn",
		letter: "P",
		type: 1,
		status: "chess",
		body: "P",
		drawn: !0,
		atoms: J("pawn"),
		atomsCover: "exact",
		hooks: ["promotes", "firstDoubleStep"],
		ruleKeys: [
			"promotionSet",
			"pawnCapitalCapture",
			"marchUses",
			"darknessMoves",
			"darknessKeep",
			"darknessTakeAhead",
			"darknessStepDiag",
			"darknessPawnArmor",
			"holyLightAura",
			...X
		],
		canon: {
			netInput: 0,
			poolCount: 0,
			promotion: !1,
			morph: !1,
			returnable: !1,
			spentLetter: null
		},
		eval: {
			value: 100,
			table: "fitted"
		}
	}),
	Y({
		name: "knight",
		letter: "N",
		type: 2,
		status: "chess",
		body: "N",
		drawn: !0,
		atoms: J("knight"),
		atomsCover: "exact",
		hooks: [],
		ruleKeys: ["holyLightKnights", ...X],
		canon: {
			netInput: 1,
			poolCount: 2,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 316,
			table: "fitted"
		}
	}),
	Y({
		name: "bishop",
		letter: "B",
		type: 3,
		status: "chess",
		body: "B",
		drawn: !0,
		atoms: J("bishop"),
		atomsCover: "exact",
		hooks: [],
		ruleKeys: [
			...Ja,
			"bishopsOppositeColours",
			...X
		],
		canon: {
			netInput: 2,
			poolCount: 2,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 322,
			table: "fitted"
		}
	}),
	Y({
		name: "rook",
		letter: "R",
		type: 4,
		status: "chess",
		body: "R",
		drawn: !0,
		atoms: J("rook"),
		atomsCover: "exact",
		hooks: [],
		ruleKeys: [...Ja, ...X],
		canon: {
			netInput: 3,
			poolCount: 2,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 449,
			table: "fitted"
		}
	}),
	Y({
		name: "queen",
		letter: "Q",
		type: 5,
		status: "chess",
		body: "Q",
		drawn: !0,
		atoms: J("queen"),
		atomsCover: "exact",
		hooks: [],
		ruleKeys: [...Ja, ...X],
		canon: {
			netInput: 4,
			poolCount: 1,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 933,
			table: "fitted"
		}
	}),
	Y({
		name: "king",
		letter: "K",
		type: 6,
		status: "chess",
		body: "token",
		drawn: !0,
		atoms: Wa(ir("both"), []),
		atomsCover: "partial",
		hooks: ["royal"],
		ruleKeys: [
			"kings",
			"classicChess",
			"mercyCaptures",
			"mercyNoJump",
			"mercyTakesPawns",
			"holyLightTakesPawns",
			"darknessKingStep2",
			"darknessKingStepSafe",
			"darknessKingStepTakes",
			"deathTouchMoves",
			"deathTouchReach",
			"deathTouchReachOrtho",
			"deathTouchReachNoBack",
			"deathTouchReachForwardBack",
			"deathTouchReachPieces",
			...X
		],
		canon: {
			netInput: 5,
			poolCount: 0,
			promotion: !1,
			morph: !1,
			returnable: !1,
			spentLetter: null
		},
		eval: {
			value: 0,
			table: "king"
		}
	}),
	Y({
		name: "archer",
		letter: "A",
		type: 7,
		status: "pool",
		body: "A",
		drawn: !0,
		atoms: J("archer"),
		atomsCover: "exact",
		hooks: ["shot"],
		ruleKeys: [
			"archerChecks",
			"archerMove",
			"archerShots",
			...X
		],
		canon: {
			netInput: 6,
			poolCount: 2,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 339,
			table: "fitted"
		}
	}),
	Y({
		name: "paladin",
		letter: "L",
		type: 8,
		status: "pool",
		body: "L",
		drawn: !0,
		atoms: J("paladin"),
		atomsCover: "exact",
		hooks: [
			"jumpsFriends",
			"selfRemove",
			"noKingCapture"
		],
		ruleKeys: [
			"paladinKamikaze",
			"paladinChecks",
			"paladinReturn",
			"paladinJumpsFriends",
			"paladinBlockedByEnemies",
			...X
		],
		canon: {
			netInput: 7,
			poolCount: 1,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 408,
			table: "fitted"
		}
	}),
	Y({
		name: "guard",
		letter: "G",
		type: 9,
		status: "pool",
		body: "G",
		drawn: !0,
		atoms: J("guard"),
		atomsCover: "exact",
		hooks: [
			"immune",
			"noCapture",
			"onePerArmy",
			"nextToKing"
		],
		ruleKeys: [
			"guardImmune",
			"guardCaptures",
			"guardStep",
			"guardDoubleFirst",
			"guardNoSecondRank",
			"guardNoCapital",
			"guardReserve",
			"guardCapitalStep",
			"guardNextToKing",
			"guardCaptureLimit",
			...X
		],
		canon: {
			netInput: 8,
			poolCount: 1,
			promotion: !0,
			morph: !0,
			returnable: !1,
			spentLetter: "H"
		},
		eval: {
			value: 96,
			table: "fitted"
		}
	}),
	Y({
		name: "maester",
		letter: "M",
		type: 10,
		status: "pool",
		body: "M",
		drawn: !0,
		atoms: J("maester"),
		atomsCover: "partial",
		hooks: ["swap", "kingSwap"],
		ruleKeys: [
			"maesterLongSwap",
			"maesterKingSwapAnywhere",
			"maesterSwapAny",
			"maesterSwapEnemy",
			"maesterStep",
			...X
		],
		canon: {
			netInput: 9,
			poolCount: 2,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 318,
			table: "fitted"
		}
	}),
	Y({
		name: "beast",
		letter: "S",
		type: 11,
		status: "pool",
		body: "S",
		drawn: !0,
		atoms: J("beast"),
		atomsCover: "exact",
		hooks: ["chain", "onePerArmy"],
		ruleKeys: [
			"beastChains",
			"beastChainMax",
			"beastMove",
			"beastCapture",
			"beastCaptureForward",
			...X
		],
		canon: {
			netInput: 10,
			poolCount: 1,
			promotion: !0,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 434,
			table: "fitted"
		}
	}),
	Y({
		name: "ogre",
		letter: "O",
		type: 12,
		status: "pool",
		body: "O",
		drawn: !0,
		atoms: J("ogre"),
		atomsCover: "exact",
		hooks: ["shove"],
		ruleKeys: [
			"ogreHop",
			"ogreStep2",
			"ogreMode",
			"ogreNoCapture",
			"ogreShoveFriends",
			...X
		],
		canon: {
			netInput: 11,
			poolCount: 1,
			promotion: !1,
			morph: !0,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 318,
			table: "auto"
		}
	}),
	Y({
		name: "catapult",
		letter: "C",
		type: 13,
		status: "lab",
		body: "token",
		drawn: !1,
		atoms: Wa([], $n, [{
			when: Ha,
			does: {
				a: "cannotTake",
				what: "any"
			}
		}]),
		atomsCover: "partial",
		hooks: ["lob"],
		ruleKeys: ["catapultCapture", ...X],
		canon: {
			netInput: null,
			poolCount: 0,
			promotion: !1,
			morph: !1,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 400,
			table: "auto"
		}
	}),
	Y({
		name: "reaver",
		letter: "V",
		type: 14,
		status: "lab",
		body: "token",
		drawn: !1,
		atoms: Wa(ar(), []),
		atomsCover: "partial",
		hooks: ["afterCaptureStep"],
		ruleKeys: ["reaverStep", ...X],
		canon: {
			netInput: null,
			poolCount: 0,
			promotion: !1,
			morph: !1,
			returnable: !0,
			spentLetter: null
		},
		eval: {
			value: 400,
			table: "auto"
		}
	}),
	Y({
		name: "templar",
		letter: "T",
		type: 15,
		status: "lab",
		body: "token",
		drawn: !1,
		atoms: Wa(ir("both"), [], [{
			when: {
				on: "zone",
				zone: "capital"
			},
			does: {
				a: "movesLike",
				as: "queen"
			}
		}]),
		atomsCover: "exact",
		hooks: ["zoneMode"],
		ruleKeys: ["design", ...X],
		canon: {
			netInput: null,
			poolCount: 0,
			promotion: !1,
			morph: !1,
			returnable: !0,
			spentLetter: "U"
		},
		eval: {
			value: 350,
			table: "term"
		}
	})
]);
var Ya = [
	[
		"Frost",
		"Frost",
		"Freeze",
		"IceWall"
	],
	[
		"Flame",
		"Flame",
		"Strike",
		"Haste"
	],
	[
		"Stratus",
		"Sky",
		"Flight",
		"Sacrifice"
	],
	[
		"Mud",
		"Earth",
		"March",
		"Leap"
	],
	[
		"Spirit",
		"Spirit",
		"HolyLight",
		"Mercy"
	],
	[
		"Shadow",
		"Shadow",
		"DeathTouch",
		"Darkness"
	]
];
Object.freeze(Ya.map(([e, t, n, r]) => Object.freeze({
	id: e,
	label: t,
	powers: Object.freeze([n, r]),
	plainSide: e === "Spirit" ? 0 : e === "Shadow" ? 1 : null,
	art: `ui/pieces/king-${e.toLowerCase()}-w.webp`
})));
var Xa = [
	"HolyLight",
	"Mercy",
	"DeathTouch",
	"Darkness",
	"March"
];
Object.freeze(["markFree"]), Object.freeze([
	[
		"Freeze",
		"Freeze",
		"freeze",
		"freezeUses",
		!1,
		["freezeUses"],
		[
			"freezeUses",
			"markFree",
			"freezeQuiet",
			"markTurns"
		]
	],
	[
		"IceWall",
		"Ice Wall",
		"ward",
		"iceWallUses",
		!1,
		["iceWallUses"],
		[
			"iceWallUses",
			"markFree",
			"markTurns"
		]
	],
	[
		"Strike",
		"Strike",
		"strike",
		"strikeUses",
		!1,
		["strikePawns", "strikeCaptures"],
		[
			"strikeUses",
			"strikeMode",
			"strikeCaptures",
			"strikePawns"
		]
	],
	[
		"Haste",
		"Haste",
		"haste",
		"hasteUses",
		!1,
		["hasteCaptures"],
		[
			"hasteUses",
			"hasteSecond",
			"hasteCaptures",
			"hasteApart",
			"hasteNoThreat",
			"hasteNoForward",
			"hasteNoCheck"
		]
	],
	[
		"Flight",
		"Flight",
		"flight",
		"flightUses",
		!1,
		[],
		["flightUses"]
	],
	[
		"Sacrifice",
		"Sacrifice",
		"sacrifice",
		"sacrificeUses",
		!1,
		[],
		["sacrificeUses", "sacrificeBehind"]
	],
	[
		"March",
		"March",
		"march",
		"marchUses",
		!0,
		["marchUses"],
		["marchUses"]
	],
	[
		"Leap",
		"Leap",
		"leap",
		"leapUses",
		!0,
		[],
		["leapUses"]
	],
	[
		"HolyLight",
		"Holy Light",
		null,
		null,
		!0,
		[
			"holyLightTakesPawns",
			"holyLightShelter",
			"holyLightShelterOrtho"
		],
		[
			"holyLightTakesPawns",
			"holyLightAura",
			"holyLightShelter",
			"holyLightShelterOrtho",
			"holyLightKnights"
		]
	],
	[
		"Mercy",
		"Mercy",
		null,
		null,
		!0,
		[
			"mercyAura",
			"mercyAuraPawnsTake",
			"mercyTakesPawns"
		],
		[
			"mercyCaptures",
			"mercyAura",
			"mercyAuraOrtho",
			"mercyAuraPawns",
			"mercyAuraPawnsTake",
			"mercyTakesPawns",
			"mercyNoJump"
		]
	],
	[
		"DeathTouch",
		"Death Touch",
		null,
		null,
		!0,
		[
			"deathTouchReach",
			"deathTouchReachOrtho",
			"deathTouchReachForwardBack"
		],
		[
			"deathTouchMoves",
			"deathTouchReach",
			"deathTouchReachOrtho",
			"deathTouchReachNoBack",
			"deathTouchReachForwardBack",
			"deathTouchReachPieces"
		]
	],
	[
		"Darkness",
		"Darkness",
		null,
		null,
		!0,
		["darknessMoves", "darknessKingStep2"],
		[
			"darknessMoves",
			"darknessKeep",
			"darknessTakeAhead",
			"darknessStepDiag",
			"darknessShelter",
			"darknessShelterPawnsTake",
			"darknessPawnArmor",
			"darknessAuraPawns",
			"darknessKingStep2",
			"darknessKingStepSafe",
			"darknessKingStepTakes"
		]
	]
].map(([e, t, n, r, i, a, o]) => {
	let s = Ya.find((t) => t[2] === e || t[3] === e);
	return Object.freeze({
		id: e,
		king: s[0],
		slot: s[2] === e ? 0 : 1,
		name: t,
		moveTag: n,
		usesRule: r,
		tier1: i,
		alwaysOn: Xa.includes(e),
		balanced: Object.freeze(a),
		ruleKeys: Object.freeze(o)
	});
}));
var Za = [
	"Freeze",
	"Strike",
	"Flight",
	"Sacrifice",
	"Salvation",
	"Firewall",
	"Burn",
	"Control",
	"Mimic",
	"Vault",
	"SkyLift"
], Qa = [
	"Freeze",
	"IceWall",
	"Strike",
	"Haste",
	"Flight",
	"Sacrifice",
	"March",
	"Leap",
	"Salvation",
	"MirrorB",
	"Firewall",
	"EarthQuake",
	"Burn",
	"FireStarter",
	"Control",
	"Rally",
	"MorphP",
	"Mimic",
	"Vault",
	"Curse",
	"SkyLift"
], $a = [
	[
		"Freeze",
		"Freeze",
		["freeze"],
		null
	],
	[
		"IceWall",
		"Ice Wall",
		["ward"],
		null
	],
	[
		"Strike",
		"Strike",
		["strike"],
		null
	],
	[
		"Haste",
		"Haste",
		["haste"],
		null
	],
	[
		"Flight",
		"Flight",
		["flight"],
		null
	],
	[
		"Sacrifice",
		"Sacrifice",
		["sacrifice"],
		null
	],
	[
		"March",
		"March",
		["march"],
		null
	],
	[
		"Leap",
		"Leap",
		["leap"],
		null
	],
	[
		"Mimic",
		"Mimic",
		["mimic"],
		null
	],
	[
		"Vault",
		"Hop",
		["vault"],
		null
	],
	[
		"Curse",
		"Curse",
		["curse"],
		null
	],
	[
		"SkyLift",
		"Lift",
		["skylift"],
		null
	],
	[
		"Salvation",
		"Salvation",
		["salvation"],
		null
	],
	[
		"Rage",
		"Rage",
		["rage"],
		null
	],
	[
		"RageB",
		"Rage B",
		["rageb"],
		"Rage"
	],
	[
		"Mirror",
		"Mirror",
		[],
		null
	],
	[
		"MirrorB",
		"Mirror",
		[],
		"Mirror"
	],
	[
		"Firewall",
		"Firewall",
		["firewall"],
		null
	],
	[
		"FirewallB",
		"Firewall B",
		["firewallb"],
		"Firewall"
	],
	[
		"EarthQuake",
		"Earth Quake",
		["quake"],
		null
	],
	[
		"EarthQuakeB",
		"Earth Quake B",
		["quakeb"],
		"EarthQuake"
	],
	[
		"Burn",
		"Burn",
		["burn"],
		null
	],
	[
		"FireStarter",
		"Fire Starter",
		["firestarter"],
		"Burn"
	],
	[
		"Control",
		"Control",
		["control"],
		null
	],
	[
		"Rescue",
		"Rescue",
		["rescue"],
		null
	],
	[
		"Growth",
		"Growth",
		["growth"],
		null
	],
	[
		"GrowthB",
		"Growth B",
		["growthb"],
		"Growth"
	],
	[
		"Rally",
		"Rally",
		["rally"],
		null
	],
	[
		"Morph",
		"Morph",
		["morph"],
		null
	],
	[
		"MorphB",
		"Morph B",
		["morphb"],
		"Morph"
	],
	[
		"Spawn",
		"Spawn",
		["spawn"],
		null
	],
	[
		"SpawnK",
		"Spawn K",
		["spawnk"],
		"Spawn"
	],
	[
		"Spawn2",
		"Spawn2",
		["spawn2"],
		"Spawn"
	],
	[
		"SpawnK2",
		"Spawn K2",
		["spawnk2"],
		"Spawn"
	],
	[
		"MorphP",
		"Morph",
		["morphp"],
		"Morph"
	],
	[
		"MorphS",
		"Morph S",
		["morphs"],
		"Morph"
	]
], eo = [
	"Freeze",
	"IceWall",
	"Strike",
	"Haste",
	"Flight",
	"Sacrifice",
	"March",
	"Leap"
];
Object.freeze($a.map(([e, t, n, r], i) => {
	let a = Qa.indexOf(e), o = a >= 0;
	return Object.freeze({
		id: e,
		name: t,
		kind: eo.includes(e) ? "power" : "card",
		moveTags: Object.freeze(n),
		hashSlot: i,
		dealOrder: o ? a : null,
		fairBand: Za.includes(e),
		released: o,
		lab: !o,
		art: o ? `ui/cards/${e.toLowerCase()}.webp` : null,
		fixtureId: o ? `card-${e.toLowerCase()}` : null,
		parent: r
	});
}));
//#endregion
//#region src/rules/game-config.ts
var to = Object.freeze({
	...jr,
	archerShots: "far2",
	guardNextToKing: !0
}), no = Object.freeze({
	pool: Rr,
	classicArmy: zr,
	chessPool: "QRRBBNN",
	newTypes: "ALGMSO",
	handSize: 4,
	fairBand: Za,
	releasedDeal: Qa,
	alwaysOn: Xa,
	seatKings: Object.freeze([Object.freeze({
		king: "Spirit",
		power: "Mercy"
	}), Object.freeze({
		king: "Shadow",
		power: "Darkness"
	})]),
	modes: Object.freeze([
		"pieces",
		"powers",
		"cards",
		"both"
	]),
	levels: Object.freeze([
		"beginner",
		"casual",
		"club",
		"strong"
	]),
	baseRules: jr,
	labRules: to
}), ro = Object.freeze({
	play: Object.freeze({
		evaluator: "residual",
		firstLevel: "beginner",
		levels: Object.freeze([
			"beginner",
			"casual",
			"club"
		]),
		twoNewTypes: !0,
		marchOut: "march-king",
		armyRules: G,
		search: Object.freeze({
			depth: null,
			timeMs: null
		})
	}),
	match: Object.freeze({
		evaluator: "linear",
		firstLevel: "club",
		levels: Object.freeze([
			"beginner",
			"casual",
			"club",
			"strong"
		]),
		twoNewTypes: !1,
		marchOut: "powers",
		armyRules: G,
		search: Object.freeze({
			depth: null,
			timeMs: 2500
		})
	}),
	lab: Object.freeze({
		evaluator: "linear",
		firstLevel: null,
		levels: Object.freeze([]),
		twoNewTypes: !0,
		marchOut: "never",
		armyRules: Object.freeze({
			...G,
			...to
		}),
		search: Object.freeze({
			depth: 3,
			timeMs: null
		})
	})
}), io = (e, t) => t && e.length > 4 ? e.filter((e) => e !== "March") : e, ao = (e) => e === "powers" || e === "both", oo = (e) => e === "cards" || e === "both", so = (e, t) => e ? t ? "both" : "powers" : t ? "cards" : "pieces", co = (e) => e === "2017" ? Or : e === "2021" ? kr : void 0, lo = Xa;
function uo(e) {
	let t = ro[e], n = (e) => t.marchOut === "march-king" ? !!e.kings?.some((e) => e?.power === "March") : t.marchOut === "powers" && !!e.powers, r = (e, t) => io(e, n(t)), i = (e, t, n) => Br([...r(e, t)], n);
	return Object.freeze({
		surface: e,
		profile: t,
		canon: no,
		modeOf: so,
		hasPowers: ao,
		hasCards: oo,
		rules: (e, t, n) => e === "pieces" ? {
			kings: [null, null],
			hands: [[], []]
		} : {
			...jr,
			kings: ao(e) ? t : [null, null],
			hands: oo(e) ? n : [[], []]
		},
		baseRules: (e, t, n, r = {}) => ({
			...r.defaults ? G : {},
			...e?.some(Boolean) || t?.length ? jr : {},
			...co(n),
			...e ? { kings: e } : {},
			...r.classic ? { classicChess: !0 } : {},
			hands: [t ?? [], t ?? []]
		}),
		kingChoices: (e) => ao(e) ? Object.entries(Cr).flatMap(([t, n]) => n.filter((t) => !oo(e) || lo.includes(t)).map((e) => ({
			king: t,
			power: e
		}))) : [],
		marchEligible: n,
		dealPool: r,
		dealOrder: i,
		dealHand: (e, t, n) => i(e, t, n).slice(0, no.handSize),
		drawArmy: (e, n = no.pool, r = t.armyRules) => t.twoNewTypes ? Ur(e, n, r) : Vr(e, n, r),
		seatKing: (e) => ({ ...no.seatKings[e] })
	});
}
var fo = /* @__PURE__ */ new Map();
function po(e) {
	let t = fo.get(e);
	return t || fo.set(e, t = uo(e)), t;
}
//#endregion
//#region src/match/worker.ts
t("sha256");
var mo = "sha256:ab9cb3daa638682fa7522d52d8f408bbacb07ee55ffa77a12f363a636fc3cef3", ho = 1e3, go = 8e6, _o = po("match"), vo = _o.profile.levels, Z, Q, yo = !1, bo = !1;
function xo(e, t) {
	if (!e || typeof e != "object" || Array.isArray(e) || Object.keys(e).some((e) => !t.includes(e))) throw Error("Malformed input");
	return e;
}
function $(e) {
	return Number.isSafeInteger(e) && e >= 0;
}
function So(e) {
	if (typeof e != "string" || e.length > 4096) throw Error("Malformed FEN");
	let t = e.split(" "), n = t[0].split("/");
	if (t.length < 6 || t.length > 7 || !["w", "b"].includes(t[1]) || !(K.classicChess ? /^(-|K?Q?k?q?)$/.test(t[2]) && /^(-|[a-h][36])$/.test(t[3]) : t[2] === "-" && t[3] === "-") || !/^\d+$/.test(t[4]) || !/^[1-9]\d*$/.test(t[5]) || n.length !== 8 || n.some((e) => !/^[1-8PNBRQKALGMSOCVTHpnbrqkalgmsocvth]+$/.test(e) || [...e].reduce((e, t) => e + (/\d/.test(t) ? +t : 1), 0) !== 8) || (t[0].match(/K/g) ?? []).length !== 1 || (t[0].match(/k/g) ?? []).length !== 1) throw Error("Malformed FEN");
	if (t[6] && t[6].split("/").some((e) => !/^(p(?:0|[1-9]\d*)|[ugd]\d+\.\d+|m[a-h][1-8][wb][ia]?\d*|f|h[a-h][1-8][rto]?|b[a-h][1-8]\d+|l[PNBRQKALGMSOCVTpnbrqkalgmsocvt]*|y[A-Za-z]*\.[A-Za-z]*)$/.test(e))) throw Error("Unsupported or malformed power state");
	let r = Xr(e);
	if ([
		...r.used ?? [],
		...r.waiting ?? [],
		...r.lost ?? [],
		...r.drawn ?? []
	].some((e) => !$(e) || e > 1e4) || r.marks?.some((e) => e && (!$(e.sq) || e.sq > 63 || e.left !== void 0 && (!$(e.left) || e.left > 2))) || r.haste !== void 0 && (!$(r.haste) || r.haste > 63)) throw Error("Malformed power state");
	if (!$(r.halfmove) || !$(r.ply) || !$(F(r)) || Kr(r) !== e) throw Error("Noncanonical FEN");
	return r;
}
function Co(e) {
	let t = xo(e, [
		"backRank",
		"fen",
		"preset",
		"kings",
		"classic",
		"hand",
		"promotion"
	]);
	if (t.promotion !== void 0 && t.promotion !== "lineup" || t.backRank !== void 0 && (typeof t.backRank != "string" || !/^[PNBRQKALGMSOCVT]{8}$/.test(t.backRank)) || t.fen !== void 0 && t.backRank !== void 0 || t.preset !== void 0 && ![
		"current",
		"2017",
		"2021"
	].includes(t.preset) || t.classic !== void 0 && typeof t.classic != "boolean") throw Error("Malformed setup");
	if (t.hand !== void 0 && (!Array.isArray(t.hand) || t.hand.length > 8 || new Set(t.hand).size !== t.hand.length || [...t.hand].some((e) => !Tr.includes(e)))) throw Error("Malformed hand");
	if (t.kings !== void 0 && (typeof t.kings != "string" || t.kings.length > 100 || t.kings.split(",").length !== 2 || t.kings.split(",").some((e) => e !== "none" && !Dr(`${e},none`)[0]))) throw Error("Malformed kings");
	let n = t.backRank ?? "RNBQKBNR", r = t.fen === void 0 ? {
		...t,
		backRank: n
	} : t, i = t.kings === void 0 ? void 0 : Dr(t.kings);
	try {
		Fr(structuredClone({
			..._o.baseRules(i, t.hand, t.preset, { classic: t.classic }),
			...Lr(r, t.promotion ?? "standard")
		}));
	} catch (e) {
		throw Error(`Malformed setup: ${e.message}`);
	}
	if (K.piles.some((e) => e.length)) throw Error("Private card data unsupported");
	Z = new Va(n, K), t.fen !== void 0 && Z.load(So(t.fen)), Q = {
		schema: "kingdown-local-match/1",
		engine: mo,
		setup: structuredClone(t),
		initialFen: Kr(Z.pos),
		rules: structuredClone(K),
		revision: 0,
		commands: []
	};
}
function wo() {
	if (!Z || !bo) throw Error("Match not initialized");
	let { piles: e, ...t } = K, n = Z.status === "playing" ? Z.legal.map((e) => ({
		lan: Zr(Z.pos, e),
		move: e
	})) : [];
	return {
		rules: structuredClone(t),
		moves: structuredClone(n),
		revision: Q.revision,
		fen: Kr(Z.pos),
		ply: Z.pos.ply,
		turn: Z.pos.turn,
		moveNumber: F(Z.pos),
		status: Z.status,
		inCheck: Z.inCheck,
		legal: n.map((e) => e.lan),
		history: Z.history.map((e) => e.lan)
	};
}
function To(e) {
	if (!Z || !bo) throw Error("Match not initialized");
	if (Z.status !== "playing") throw Error("Match terminal");
	let t = xo(e, [
		"level",
		"maxTimeMs",
		"maxDepth"
	]), n = t.level;
	if (n !== void 0 && !vo.includes(n)) throw Error("Malformed level");
	let r = t.maxTimeMs === void 0 ? 250 : t.maxTimeMs, i = t.maxDepth === void 0 ? n ? void 0 : 4 : t.maxDepth;
	if (!$(r) || r < 1 || r > 5e3 || i !== void 0 && (!$(i) || i < 1 || i > 8)) throw Error("Malformed search bounds");
	return {
		kind: "runtime-search",
		engine: mo,
		revision: Q.revision,
		rules: structuredClone(K),
		pos: structuredClone(Z.pos),
		history: Z.history.map((e) => Ra(e.pos)),
		historyIds: Z.history.map((e) => Z.context.repetitionIdentity(e.pos)),
		ply: Z.history.length,
		legal: Z.legal.map((e) => Zr(Z.pos, e)),
		options: structuredClone(t)
	};
}
function Eo(e) {
	let t = xo(e, [
		"id",
		"expectedRevision",
		"lan"
	]);
	if (typeof t.id != "string" || !t.id.length || t.id.length > 200 || typeof t.lan != "string" || !t.lan.length || t.lan.length > 1024 || !$(t.expectedRevision)) throw Error("Malformed command");
	return t;
}
function Do(e) {
	if (!Z || !bo) throw Error("Match not initialized");
	let t = Eo(e), n = Q.commands.find((e) => e.id === t.id);
	if (n) {
		if (n.lan !== t.lan || n.expectedRevision !== t.expectedRevision) throw Error("Command ID conflict");
		return wo();
	}
	if (t.expectedRevision !== Q.revision) throw Error("Stale revision");
	if (Z.status !== "playing") throw Error("Match terminal");
	if (Q.commands.length >= ho) throw Error("Match history limit reached");
	let r = Z.legal.filter((e) => Zr(Z.pos, e) === t.lan);
	if (r.length !== 1) throw Error("Illegal or ambiguous move");
	return Z.play(r[0]), Q.revision++, Q.commands.push({
		...t,
		fen: Kr(Z.pos),
		ply: Z.pos.ply,
		status: Z.status
	}), wo();
}
function Oo(e) {
	if (typeof e != "string" || e.length > go) throw Error("Malformed save");
	let t = xo(JSON.parse(e), [
		"schema",
		"engine",
		"setup",
		"initialFen",
		"rules",
		"revision",
		"commands"
	]);
	if (t.schema !== "kingdown-local-match/1" || t.engine !== mo) throw Object.assign(/* @__PURE__ */ Error("Incompatible save"), { code: "MATCH_INCOMPATIBLE" });
	if (!$(t.revision) || !Array.isArray(t.commands) || t.commands.length > ho || t.commands.length !== t.revision) throw Error("Malformed history");
	if (Co(t.setup), t.initialFen !== Q.initialFen || JSON.stringify(t.rules) !== JSON.stringify(Q.rules)) throw Error("Incompatible setup or rules");
	bo = !0;
	for (let e of t.commands) {
		let t = xo(e, [
			"id",
			"expectedRevision",
			"lan",
			"fen",
			"ply",
			"status"
		]);
		if (t.expectedRevision !== Q.revision) throw Error("Invalid replay revision");
		let n = Q.revision, r = Do({
			id: t.id,
			expectedRevision: t.expectedRevision,
			lan: t.lan
		});
		if (Q.revision !== n + 1 || r.fen !== t.fen || r.ply !== t.ply || r.status !== t.status) throw Error("Invalid replay");
	}
}
e.on("message", ({ id: t, op: n, input: r }) => {
	let i = bo;
	try {
		if (yo) throw Error("Match initialization failed");
		if ((n === "create" || n === "load") && Z) throw Error("Already initialized");
		let i;
		switch (n) {
			case "create":
				Co(r);
				break;
			case "load":
				Oo(r);
				break;
			case "snapshot":
				i = wo();
				break;
			case "chooseMove":
				i = To(r);
				break;
			case "apply":
				i = Do(r);
				break;
			case "save":
				wo(), i = JSON.stringify(Q);
				break;
			default: throw Error("Unknown operation");
		}
		(n === "create" || n === "load") && (bo = !0), e.postMessage({
			id: t,
			value: i
		});
	} catch (r) {
		(n === "create" || n === "load") && !i && (yo = !0, bo = !1, Z = void 0), e.postMessage({
			id: t,
			error: r.message,
			code: r.code
		});
	}
});
//#endregion
export {};
