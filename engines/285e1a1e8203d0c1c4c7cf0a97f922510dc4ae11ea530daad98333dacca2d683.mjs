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
	return !t || !v(e) ? !1 : t.pill ? y(e, ["a", t.pill.key]) && t.pill.choices.some(([n]) => n === e[t.pill.key]) : y(e, ["a"]);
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
var b = " PNBRQKALGMSOCVT", x = [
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
], ie = (e) => e === 15 && ur()?.name || x[e], ae = (e, t = "the") => {
	let n = e === 15 && ur()?.name;
	return n ? t[0] === t[0].toUpperCase() ? n[0].toUpperCase() + n.slice(1) : n : `${t} ${x[e]}`;
}, oe = (e) => ae(e, /^[aeiou]/.test(x[e]) ? "an" : "a"), se = [
	5,
	4,
	3,
	2,
	7,
	8,
	9,
	10,
	11
], ce = {
	anyNonKing: se,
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
	anyNonKingNoGuard: se.filter((e) => e !== 9)
}, S = (e, t) => e | t << 4, C = (e) => e & 15, w = (e) => e >> 4 & 1, T = (e) => e & 7, E = (e) => e >> 3, D = (e, t) => t << 3 | e, O = (e) => "abcdefgh"[T(e)] + (E(e) + 1), le = (e) => D(e.charCodeAt(0) - 97, e.charCodeAt(1) - 49), k = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1]
], A = [
	27,
	28,
	35,
	36
], ue = k.slice(0, 4), de = k.slice(4), fe = [
	[1, 2],
	[2, 1],
	[-1, 2],
	[-2, 1],
	[1, -2],
	[2, -1],
	[-1, -2],
	[-2, -1]
], pe = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1],
	[2, 0],
	[-2, 0],
	[0, 2],
	[0, -2]
], me = [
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
].filter((t) => Math.max(Math.abs(e), Math.abs(t)) === 2).map((t) => [e, t])), j = {
	classic: pe,
	plusDiag2: [
		...pe,
		[2, 2],
		[2, -2],
		[-2, 2],
		[-2, -2]
	],
	ring2: [...de, ...me],
	forward3: [
		[1, 1],
		[-1, 1],
		[0, 2]
	],
	plusDiagFwd2: [
		...pe,
		[2, 2],
		[-2, 2]
	],
	plusDiagFwd2Clear: [
		...pe,
		[2, 2],
		[-2, 2]
	],
	fwd2NoBack: [
		...pe.filter(([e, t]) => e !== 0 || t !== -2),
		[2, 2],
		[-2, 2]
	],
	fwd2NoSide: [
		...pe.filter(([e, t]) => t !== 0 || Math.abs(e) !== 2),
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
}, he = {
	forward3: j.forward3,
	plusDiagFwd2: j.plusDiagFwd2,
	plusDiagFwd2Clear: j.plusDiagFwd2Clear,
	fwd2NoBack: j.fwd2NoBack,
	fwd2NoSide: j.fwd2NoSide,
	far2: j.far2,
	over2: j.over2,
	nearOver2: j.nearOver2,
	fwdNearOver2: j.fwdNearOver2
}, ge = () => K.archerShots === "over2" || K.archerShots === "nearOver2" || K.archerShots === "fwdNearOver2", _e = () => K.archerShots === "plusDiagFwd2Clear" ? 1 : ge() ? 2 : 0, ve = (e, t, n, r) => e === 1 ? t * n !== 0 && Math.abs(n) === 2 && r !== 0 : e === 2 && Math.max(Math.abs(t), Math.abs(n)) === 2 && r === 0, ye = (e) => e.map(([e, t]) => [e, -t]), be = Object.fromEntries(Object.entries(he).map(([e, t]) => [e, ye(t)])), xe = (e) => {
	let t = he[K.archerShots];
	return t ? e === 1 ? be[K.archerShots] : t : j[K.archerShots];
}, Se = [[0, 1], [0, -1]], Ce = [[[1, 1], [-1, 1]], [[1, -1], [-1, -1]]];
function M(e, t, n) {
	let r = T(e) + t, i = E(e) + n;
	return r < 0 || r > 7 || i < 0 || i > 7 ? -1 : D(r, i);
}
var N = (e) => e === 0 ? 1 : -1, P = (e, t) => C(e) === 9 ? K.guardNoSecondRank && E(t) === (w(e) === 0 ? 1 : 6) ? !1 : !K.guardNoCapital || !A.includes(t) : !0, we = (e, t) => P(e, t) && (C(e) !== 1 || E(t) !== 0 && E(t) !== 7), Te = (e, t) => Math.max(Math.abs(T(e) - T(t)), Math.abs(E(e) - E(t))), F = (e) => K.kings[e]?.power ?? "", I = (e) => e.move ?? (e.ply >> 1) + 1, Ee = (e, t) => !(t < (K.fromMove[e] ?? 0));
function De(e) {
	let t = F(e), n = t ? tr[t] : void 0;
	return n ? K[n] : -1;
}
var L = (e) => K.hands[e], Oe = (e, t = 0) => K.hands[e].length + t, R = (e, t) => t < K.hands[e].length ? K.hands[e][t] : K.piles[e][t - K.hands[e].length], ke = (e, t) => K.hands[e].includes(t) || K.piles[e].includes(t), Ae = (e) => ke(0, e) || ke(1, e), je = {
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
	for (let i = 0, a = Oe(e, r); i < a; i++) if (R(e, i) === n && !(t >> i & 1)) return !0;
	return !1;
};
function Ne(e, t, n, r = 0, i) {
	if (!L(e).length) return t + 1;
	let a = i === "mirror" ? "Mirror" : i === "mirrorb" ? "MirrorB" : je[n];
	for (let n = 0, i = Oe(e, r); n < i; n++) if (R(e, n) === a && !(t >> n & 1)) return t | 1 << n;
	return t;
}
function Pe(e, t, n = 0) {
	if (L(e).length) return !!(~t & (1 << Oe(e, n)) - 1);
	let r = De(e);
	return r < 0 ? !1 : r === 0 ? F(e) !== "March" && F(e) !== "Leap" : t < r;
}
var Fe = (e) => F(e) === "March" && K.marchUses === 0, Ie = (e) => F(e) === "Leap" && K.leapUses === 0;
function Le(e, t, n = !1) {
	if (t === void 0 || t === e) return "";
	if (L(t).length) return n ? "warded" : "frozen";
	let r = F(t);
	return r === "Freeze" ? "frozen" : r === "IceWall" ? "warded" : "";
}
var Re = (e) => F(e) === "Sacrifice" || ke(e, "Sacrifice") || ke(e, "Salvation") || ke(e, "Mirror") && (Ae("Sacrifice") || Ae("Salvation")), ze = () => Ae("Mirror"), Be = () => K.markTurns === 1 && Ae("Rescue"), Ve = (e) => e === "freeze" || e === "ward" || e === "firewall" || e === "rescue", He = (e) => e.pass === !0 || Ve(e.power) || e.power === "growth" || e.power === "growthb", Ue = (e) => e.power === "haste" || e.power === "rage" || e.power === "rageb" || e.power === "rally" || e.power === "growthb" || We(e), We = (e) => K.markFree && Ve(e.power), Ge = () => Re(0) || Re(1), Ke = (e) => e !== 1 && e !== 6 && e !== 9, qe = (e, t, n) => t.drop ? S(t.drop, n) : e[t.from];
function z(e, t) {
	let n = C(e);
	if (n === 12 && K.ogreNoCapture) return !1;
	if (K.design && (n === 15 || t === 15)) {
		for (let { when: e, does: r } of K.design.rules) if (e.on === "always" && (n === 15 && r.a === "cannotTake" && (r.what === "any" || r.what === "king" && t === 6 || r.what === "pawns" && t === 1) || t === 15 && r.a === "cannotBeTaken" && (r.by === "pawns" ? n === 1 : n !== 6))) return !1;
	}
	return n === 9 && (K.guardCaptures === "none" || K.guardCaptures === "pawns" && t !== 1) || n === 9 && K.guardCaptureLimit && e & 32 ? !1 : t === 9 && K.guardImmune ? n === 6 : n === 6 && t !== 9 && F(w(e)) === "Mercy" && !K.mercyCaptures && !(t === 1 && K.mercyTakesPawns) || n === 1 && t === 6 && F(w(e) ^ 1) === "HolyLight" || n === 2 && t === 6 && K.holyLightKnights && F(w(e) ^ 1) === "HolyLight" || n === 6 && t === 1 && F(w(e)) === "HolyLight" && !K.holyLightTakesPawns || n === 1 && t === 1 && K.darknessPawnArmor && F(w(e) ^ 1) === "Darkness" ? !1 : t !== 6 || (n !== 8 || K.paladinChecks) && (K.archerChecks || n !== 7);
}
function Je(e, t) {
	return Ye(e, S(6, t));
}
function Ye(e, t) {
	for (let n = 0; n < 64; n++) if (e[n] === t) return n;
	return -1;
}
function Xe(e, t, n) {
	if (!K.holyLightAura || F(n) !== "HolyLight") return !1;
	let r = S(6, n);
	for (let n = 0; n < 8; n++) {
		let i = H[t * 8 + n];
		if (i >= 0 && e[i] === r) return !0;
	}
	return !1;
}
var Ze = () => K.mercyAura || K.holyLightShelter || K.darknessShelter || K.darknessAuraPawns || !!K.design?.rules.some((e) => e.does.a === "cannotBeTaken" && e.when.on !== "always");
function Qe(e, t) {
	let n = e[t];
	if (!n || C(n) === 6) return 0;
	let r = K.design && C(n) === 15 ? An(K.design, e, t) : 0, i = F(w(n)), a = 0, o, s;
	if (i === "Mercy" && K.mercyAura) o = K.mercyAuraOrtho ? 4 : 8, s = K.mercyAuraPawns ? 1 : K.mercyAuraPawnsTake ? 3 : 2;
	else if (i === "HolyLight" && K.holyLightShelter) o = K.holyLightShelterOrtho ? 4 : 8, s = 2;
	else if (i === "Darkness" && K.darknessShelter) a = 4, o = 8, s = K.darknessShelterPawnsTake ? 3 : 2;
	else if (i === "Darkness" && K.darknessAuraPawns) o = 8, s = 1;
	else return r;
	let c = S(6, w(n));
	for (let n = a; n < o; n++) {
		let i = H[t * 8 + n];
		if (i >= 0 && e[i] === c) return !r || r === s ? s : s === 1 ? 4 : 2;
	}
	return r;
}
function $e(e, t) {
	return e === 2 || e === 1 && t === 1 || e === 3 && t !== 1 || e === 4 && t !== 6;
}
function et(e, t, n) {
	for (let r = t.length - 1; r >= n; r--) {
		let n = t[r].captures, i = C(e[t[r].from]);
		for (let a = 0; a < n.length; a++) if ($e(Qe(e, n[a]), i)) {
			t.splice(r, 1);
			break;
		}
	}
}
function B(e, t, n, r, i) {
	if (E(n) === i) for (let i of ce[K.promotionSet]) e.push({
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
function tt(e, t, n, r) {
	return K.beastCapture === "adjacent" && t === 0 && n === r && !K.beastCaptureForward ? -1 : M(e, t, n);
}
function nt(e, t, n, r, i, a, o, s, c, l) {
	for (let [u, d] of o) {
		let f = tt(r, u, d, s);
		if (f < 0) continue;
		let p = (t ?? e)[f];
		if (!p || w(p) === a) continue;
		let m = C(p);
		if (!z(11, m) || i.length > 0 && m === 6) continue;
		let h = [...i, f];
		if (l.push({
			from: n,
			to: f,
			captures: h
		}), !c || m === 6) continue;
		let g = t ?? new Uint8Array(e);
		g[f] = 0, nt(e, g, n, f, h, a, o, s, c, l), g[f] = p;
	}
}
var rt, it = (e) => K.beastCapture === "diagForward" ? Ce[e] : K.beastCapture === "diagonal" ? de : k, at = [
	k,
	de,
	Ce[0],
	Ce[1],
	k.filter((e, t) => t !== 2),
	k.filter((e, t) => t !== 3)
].map((e) => Array.from({ length: 64 }, (t, n) => e.map(([e, t]) => M(n, e, t)).filter((e) => e >= 0))), ot = {
	moves: [],
	victims: []
}, st = /* @__PURE__ */ new Int8Array(64), ct = /* @__PURE__ */ new Uint8Array(64), lt = /* @__PURE__ */ new Int8Array(64), ut = class {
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
			let e = lt[r], i = 1 << (e & 31);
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
function dt(e, t, n = !0) {
	if (n && K.capitalNoCapture && A.includes(t)) return ot;
	let r = w(e[t]), i = K.beastCapture === "diagForward" ? 2 + r : K.beastCapture === "diagonal" ? 1 : K.beastCapture === "adjacent" && !K.beastCaptureForward ? 4 + r : 0, a = at[i], o = n && Ze(), s = n && K.capitalSanctuary, c = 0, l = 0, u = -1, d, f = 0;
	ct.fill(0);
	for (let n = -1; n < f; n++) {
		let i = a[n < 0 ? t : st[n]];
		for (let t = 0; t < i.length; t++) {
			let a = i[t];
			if (ct[a]) continue;
			ct[a] = 1;
			let p = e[a];
			if (!p || w(p) === r) continue;
			let m = C(p);
			m === 6 && n >= 0 || !z(11, m) || s && A.includes(a) || o && $e(Qe(e, a), 11) || (a < 32 ? c |= 1 << a : l |= 1 << a - 32, m === 6 ? u < 0 ? u = a : (d ??= [u]).push(a) : st[f++] = a);
		}
	}
	if (!(c | l)) return ot;
	let p = u + 1 << 9 | t << 3 | i, m = (Math.imul(c, 2654435761) ^ Math.imul(l, 2246822507) ^ Math.imul(p, 3266489909)) >>> 19, h = d ? void 0 : rt, g = h?.entries[m];
	if (g && g.lo === c && g.hi === l && g.context === p) return g.graph;
	let _ = [];
	for (let e = 0; e < 64; e++) (e < 32 ? c & 1 << e : l & 1 << e - 32) && (lt[e] = _.length, _.push(e));
	let ee = new ut(t, a, c, l, d ?? (u < 0 ? [] : [u]));
	ee.visit(t);
	let v = {
		moves: ee.moves,
		victims: _
	};
	return h && v.moves.length <= 8192 && (h.count >= 131072 && (h.entries.length = 0, h.count = 0), h.count += v.moves.length - (h.entries[m]?.graph.moves.length ?? 0), h.entries[m] = {
		lo: c,
		hi: l,
		context: p,
		graph: v
	}), v;
}
function ft(e, t, n = !0) {
	return dt(e, t, n).moves;
}
function pt(e, t, n, r, i, a, o) {
	for (let [s, c] of i) {
		let i = M(t, s, c);
		if (i < 0) continue;
		let l = e[i];
		l ? w(l) !== n && z(r, C(l)) && o.push({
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
function mt(e, t, n, r, i, a, o) {
	let s = Ie(n);
	for (let [c, l] of i) for (let i = M(t, c, l); i >= 0; i = M(i, c, l)) {
		let c = e[i];
		if (!c) {
			a === "all" && o.push({
				from: t,
				to: i,
				captures: []
			});
			continue;
		}
		if (!(s && w(c) === n && C(c) === 1)) {
			w(c) !== n && z(r, C(c)) && o.push({
				from: t,
				to: i,
				captures: [i]
			});
			break;
		}
	}
}
function ht(e, t, n, r, i = e[t], a = "paths", o = !1) {
	let s = w(i);
	switch (C(i)) {
		case 1: {
			let a = N(s), o = s === 0 ? 1 : 6, c = s === 0 ? 7 : 0, l = F(s) === "Darkness";
			if (l && (K.darknessTakeAhead || K.darknessStepDiag)) {
				if (K.darknessStepDiag) {
					if (n === "all") for (let n of [-1, 1]) {
						let i = M(t, n, a);
						i >= 0 && !e[i] && B(r, t, i, [], c);
					}
				} else {
					let n = M(t, 0, a);
					n >= 0 && e[n] && w(e[n]) !== s && z(i, C(e[n])) && !Xe(e, n, s ^ 1) && B(r, t, n, [n], c);
				}
			} else if (l) {
				if (n === "all") for (let n of [-1, 1]) {
					let i = M(t, n, a);
					i >= 0 && !e[i] && B(r, t, i, [], c);
				}
				let l = M(t, 0, a);
				if (l >= 0 && e[l] && w(e[l]) !== s && z(i, C(e[l])) && !Xe(e, l, s ^ 1) && B(r, t, l, [l], c), K.darknessMoves && !K.darknessKeep && n === "all") {
					let n = M(t, 0, a);
					if (n >= 0 && !e[n]) {
						B(r, t, n, [], c);
						let i = M(t, 0, 2 * a);
						(Fe(s) || E(t) === o) && i >= 0 && !e[i] && B(r, t, i, [], c);
					}
				}
				if (!K.darknessKeep) return;
			}
			if (n === "all") {
				let n = M(t, 0, a);
				if (n >= 0 && !e[n]) {
					B(r, t, n, [], c);
					let i = M(t, 0, 2 * a);
					(Fe(s) || E(t) === o) && i >= 0 && !e[i] && B(r, t, i, [], c);
				}
			}
			if (K.pawnCapitalCapture && n !== "attacks" && !l && A.includes(t)) {
				let n = M(t, 0, a);
				n >= 0 && e[n] && w(e[n]) !== s && z(i, C(e[n])) && !Xe(e, n, s ^ 1) && B(r, t, n, [n], c);
			}
			for (let n of [-1, 1]) {
				let o = M(t, n, a);
				o >= 0 && e[o] && w(e[o]) !== s && z(i, C(e[o])) && !Xe(e, o, s ^ 1) && B(r, t, o, [o], c);
			}
			return;
		}
		case 2: return pt(e, t, s, i, fe, n, r);
		case 6: {
			let a = F(s) === "Mercy";
			if (a || K.darknessKingStep2 && F(s) === "Darkness") {
				let o = !a && K.darknessKingStepTakes, c = !a && !o && K.darknessKingStepSafe;
				for (let [l, u] of k) {
					let d = M(t, l, u);
					if (d < 0) continue;
					let f = e[d];
					if (f) {
						if (w(f) !== s) {
							z(i, C(f)) && r.push({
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
						captures: []
					});
					let p = M(d, l, u);
					if (p < 0) continue;
					let m = e[p];
					m ? o && w(m) !== s && z(i, C(m)) && r.push({
						from: t,
						to: p,
						captures: [p]
					}) : n === "all" && !(c && At(e, d, s ^ 1)) && r.push({
						from: t,
						to: p,
						captures: []
					});
				}
				return;
			}
			if (F(s) === "DeathTouch") {
				for (let a = 0; a < 8; a++) {
					let [o, c] = k[a], l = M(t, o, c);
					if (l < 0) continue;
					let u = e[l];
					if (u ? w(u) !== s && z(i, C(u)) && (r.push({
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
						captures: []
					}), K.deathTouchReach && !u && Tt(o, c, s)) {
						let n = M(l, o, c), a = n >= 0 ? e[n] : 0;
						a && w(a) !== s && z(i, C(a)) && !(K.deathTouchReachPieces && C(a) === 1) && r.push({
							from: t,
							to: t,
							captures: [n]
						});
					}
				}
				return;
			}
			return pt(e, t, s, i, k, n, r);
		}
		case 9: {
			let a = r.length;
			pt(e, t, s, i, k, n, r);
			let o = K.guardDoubleFirst !== "off" && E(t) === (s === 0 ? 0 : 7), c = K.guardCapitalStep && A.includes(t);
			if ((K.guardStep === 2 || o || c) && n === "all") for (let [n, i] of k) {
				let a = M(t, n, i);
				if (a < 0 || e[a] && !(o && K.guardDoubleFirst === "leap")) continue;
				let s = M(a, n, i);
				s >= 0 && !e[s] && r.push({
					from: t,
					to: s,
					captures: []
				});
			}
			if (K.guardNoSecondRank || K.guardNoCapital) for (let e = r.length - 1; e >= a; e--) P(i, r[e].to) || r.splice(e, 1);
			return;
		}
		case 3: return mt(e, t, s, i, de, n, r);
		case 4: return mt(e, t, s, i, ue, n, r);
		case 5: return mt(e, t, s, i, k, n, r);
		case 7: {
			let i = K.archerMove === "any" ? k : K.archerMove === "fwdBack" ? Se : ue;
			if (n === "all") for (let [n, a] of i) {
				let i = M(t, n, a);
				i >= 0 && !e[i] && r.push({
					from: t,
					to: i,
					captures: []
				});
			}
			let a = _e();
			for (let [n, i] of xe(s)) {
				let o = M(t, n, i);
				o >= 0 && e[o] && w(e[o]) !== s && z(7, C(e[o])) && !(a && ve(a, n, i, e[M(t, n >> 1, i >> 1)])) && r.push({
					from: t,
					to: t,
					captures: [o]
				});
			}
			return;
		}
		case 8:
			for (let [i, a] of k) for (let o = M(t, i, a); o >= 0; o = M(o, i, a)) {
				let i = e[o];
				if (!i) {
					n === "all" && r.push({
						from: t,
						to: o,
						captures: []
					});
					continue;
				}
				if (w(i) === s) {
					if (K.paladinJumpsFriends) continue;
					break;
				}
				if (z(8, C(i))) {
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
						(K.paladinKamikaze === "always" || K.paladinKamikaze === "nonPawn" && C(i) !== 1) && (e.selfRemove = !0), r.push(e);
					}
				}
				if (K.paladinBlockedByEnemies) break;
			}
			return;
		case 10: {
			for (let [i, a] of k) {
				let o = M(t, i, a);
				if (o < 0) continue;
				let c = e[o];
				c ? w(c) === s ? n === "all" && we(c, t) && r.push({
					from: t,
					to: o,
					captures: [],
					swap: !0
				}) : (z(10, C(c)) && r.push({
					from: t,
					to: o,
					captures: [o]
				}), n === "all" && K.maesterSwapEnemy && C(c) !== 6 && we(c, t) && r.push({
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
			if (K.maesterStep === 2 && n === "all") for (let [n, i] of k) {
				let a = M(t, n, i);
				if (a < 0 || e[a]) continue;
				let o = M(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			if (n === "all" && K.maesterSwapAny) for (let n = 0; n < 64; n++) {
				let i = e[n];
				i && w(i) === s && C(i) !== 6 && Te(t, n) > 1 && we(i, t) && r.push({
					from: t,
					to: n,
					captures: [],
					swap: !0
				});
			}
			let i = s === 0 ? 0 : 7, a = (e) => K.maesterKingSwapAnywhere || E(e) === i;
			if (n === "all" && K.maesterLongSwap && a(t)) {
				let n = Je(e, s);
				n >= 0 && a(n) && Te(n, t) > 1 && r.push({
					from: t,
					to: n,
					captures: [],
					swap: !0
				});
			}
			return;
		}
		case 11: {
			let i = N(s), c = K.beastMove === "any" ? k : K.beastMove === "diagFwdBack" ? de : [[0, i]];
			if (n === "all") for (let [n, i] of c) {
				let a = M(t, n, i);
				a >= 0 && !e[a] && r.push({
					from: t,
					to: a,
					captures: []
				});
			}
			let l = it(s), u = K.beastChains && n !== "attacks" && a !== "single";
			if (u && a === "successors") for (let n of ft(e, t, o)) r.push(n);
			else nt(e, null, t, t, [], s, l, i, u, r);
			return;
		}
		case 14:
			if (pt(e, t, s, i, fe, n, r), n !== "attacks") {
				let n = K.reaverStep === "ortho" ? ue : k;
				for (let [a, o] of fe) {
					let c = M(t, a, o);
					if (c < 0) continue;
					let l = e[c];
					if (l && w(l) !== s && z(i, C(l))) for (let [i, a] of n) {
						let n = M(c, i, a);
						n >= 0 && !e[n] && r.push({
							from: t,
							to: n,
							captures: [c]
						});
					}
				}
			}
			return;
		case 15: return K.design ? jn(e, t, n, r, K.design) : A.includes(t) ? mt(e, t, s, i, k, n, r) : pt(e, t, s, i, k, n, r);
		case 12:
			if (pt(e, t, s, i, k, n, r), K.ogreStep2 && n === "all") for (let [n, i] of k) {
				let a = M(t, n, i);
				if (a < 0 || e[a]) continue;
				let o = M(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			if (n !== "all") return;
			if (K.ogreHop) for (let [n, i] of k) {
				let a = M(t, n, i);
				if (a < 0 || !e[a]) continue;
				let o = M(a, n, i);
				o >= 0 && !e[o] && r.push({
					from: t,
					to: o,
					captures: []
				});
			}
			for (let [n, i] of k) {
				let a = M(t, n, i);
				if (a < 0) continue;
				let o = e[a];
				if (!o || C(o) === 6) continue;
				let s = M(a, n, i);
				s < 0 || e[s] || !P(o, s) || (C(o) !== 1 || E(s) !== 0 && E(s) !== 7) && r.push({
					from: t,
					to: K.ogreMode === "push" ? a : t,
					captures: [],
					shove: {
						from: a,
						to: s
					}
				});
			}
			return;
		case 13:
			if (n === "all") for (let [n, i] of ue) for (let a = M(t, n, i); a >= 0 && !e[a]; a = M(a, n, i)) r.push({
				from: t,
				to: a,
				captures: []
			});
			for (let [n, a] of ue) {
				let o = M(t, n, a);
				for (; o >= 0 && !e[o];) o = M(o, n, a);
				if (o < 0 || w(e[o]) === s) continue;
				let c = M(o, n, a);
				for (; c >= 0 && !e[c];) c = M(c, n, a);
				if (c < 0) continue;
				let l = e[c];
				w(l) !== s && z(i, C(l)) && r.push({
					from: t,
					to: K.catapultCapture === "land" ? c : t,
					captures: [c]
				});
			}
			return;
	}
}
function gt(e, t, n, r, i = "paths") {
	let a = r.length, o = i === "successors" && K.beastChains && n !== "attacks" && C(e[t]) === 11;
	if (ht(e, t, n, r, e[t], i, o), !o && (Ze() && et(e, r, a), n !== "attacks")) {
		if (K.capitalSanctuary) for (let e = r.length - 1; e >= a; e--) {
			let t = r[e].captures;
			for (let n = 0; n < t.length; n++) if (A.includes(t[n])) {
				r.splice(e, 1);
				break;
			}
		}
		if (K.capitalNoCapture && A.includes(t)) for (let e = r.length - 1; e >= a; e--) r[e].captures.length > 0 && r.splice(e, 1);
		if (K.ogreShoveFriends !== "both" && C(e[t]) === 12) {
			let n = w(e[t]);
			for (let t = r.length - 1; t >= a; t--) {
				let i = r[t].shove;
				i && w(e[i.from]) === n != (K.ogreShoveFriends === "friends") && r.splice(t, 1);
			}
		}
	}
}
function _t(e, t) {
	return t.promo ? S(t.promo, w(e)) : K.guardCaptureLimit && t.captures.length > 0 && C(e) === 9 || K.design && t.captures.length > 0 && C(e) === 15 && K.design.rules.some((e) => e.when.on === "afterFirstCapture" || e.when.on === "firstTake") ? e | 32 : e;
}
function vt(e, t, n, r) {
	let i = e ? [...e] : Array(32).fill(0);
	for (let e of n.captures) {
		let n = t[e];
		i[w(n) * 16 + C(n)]++;
	}
	return n.selfRemove && i[w(r) * 16 + C(r)]++, n.power === "sacrifice" && n.promo && i[w(r) * 16 + n.promo]--, n.power === "salvation" && n.drop && i[w(r) * 16 + n.drop]--, i;
}
function yt(e, t) {
	return e.captures.includes(t) ? -1 : e.shove?.from === t ? e.shove.to : e.pushes ? e.pushes.find((e) => e.from === t)?.to ?? t : e.castle?.from === t ? e.castle.to : t === e.from ? e.selfRemove ? -1 : e.to : e.swap && t === e.to ? e.from : t;
}
function bt(e, t, n) {
	return xt(e, t) ? 0 : We(t) ? n : n + 1;
}
function xt(e, t) {
	return He(t) ? !1 : t.captures.length || t.shove && C(e[t.shove.from]) === 1 ? !0 : t.pushes ? t.pushes.some((t) => C(e[t.from]) === 1) : !t.drop && (C(e[t.from]) === 1 || t.swap === !0 && C(e[t.to]) === 1);
}
function St(e, t) {
	let n = e.turn, r = new Uint8Array(e.board), i = He(t), a = qe(r, t, n), o = r[t.to], s = e.lost;
	if (!i) {
		Ge() && (s = vt(s, r, t, a));
		for (let e of t.captures) r[e] = 0;
		if (t.shove && (r[t.shove.to] = r[t.shove.from], r[t.shove.from] = 0), t.pushes) for (let e of t.pushes) r[e.to] = r[e.from], r[e.from] = 0;
		else r[t.from] = t.swap ? o : 0, r[t.to] = t.selfRemove ? 0 : _t(a, t), t.drop2 !== void 0 && (r[t.drop2] = a), t.castle && (r[t.castle.to] = r[t.castle.from], r[t.castle.from] = 0);
	}
	let c = bt(e.board, t, e.halfmove), l = Ve(t.power), u = Ct(e), d = u || Ue(t), f = {
		board: r,
		turn: d ? n : n ^ 1,
		halfmove: c,
		ply: e.ply + 1,
		move: I(e) + +(!d && n === 1)
	};
	K.secondPlayerDoubleFirstTurn && n === 1 && d && (u || e.doubled) && (f.doubled = !0);
	let p = e.used, m = e.drawn?.[n] ?? 0;
	if (t.power) {
		let e = [p?.[0] ?? 0, p?.[1] ?? 0];
		e[n] = Ne(n, e[n], t.power, m, t.via), p = e;
	}
	p && (p[0] || p[1]) && (f.used = p);
	let h = [e.marks?.[0], e.marks?.[1]];
	if (!i) for (let e = 0; e < 2; e++) {
		let n = h[e];
		if (!n) continue;
		let r = yt(t, n.sq);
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
		} : e === 1 ? n : e === 0 && Be() ? {
			...n,
			left: 0
		} : void 0;
	}
	if (ee?.left === 0 && !d && (h[n] = void 0), l) {
		if (t.power === "rescue") {
			let { left: e = 1, ...t } = ee, r = e === 0 ? 1 : e + 1;
			h[n] = r > 1 ? {
				...t,
				left: r
			} : t;
		} else {
			let e = (t.power === "ward" || t.power === "firewall") && L(n).length > 0;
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
	if (t.power && L(n).length && ze()) {
		let e = [v?.[0], v?.[1]];
		e[n] = je[t.power], v = e;
	}
	v && (f.last = v), s && (f.lost = s);
	let y = e.waiting;
	if (t.drop && !t.power && y) {
		let e = [y[0], y[1]];
		e[n]--, y = e;
	}
	if (y && (y[0] || y[1]) && (f.waiting = y), e.castle) {
		let n = ln(e.castle, t);
		n && (f.castle = n);
	}
	if (K.classicChess) {
		let a = i ? Ue(t) ? e.ep ?? -1 : -1 : un(r, t, n);
		a >= 0 && (f.ep = a);
	}
	return f;
}
var Ct = (e) => K.secondPlayerDoubleFirstTurn && e.turn === 1 && I(e) === 1 && !e.doubled;
function wt(e, t, n) {
	return K.beastCapture === "diagForward" ? e !== 0 && t === -N(n) : K.beastCapture === "diagonal" ? e !== 0 && t !== 0 : K.beastCaptureForward || e !== 0 || t !== -N(n);
}
function Tt(e, t, n) {
	return K.deathTouchReachOrtho && e !== 0 && t !== 0 || K.deathTouchReachNoBack && t === -N(n) ? !1 : !K.deathTouchReachForwardBack || e === 0;
}
function V(e, t, n, r, i) {
	let a = e[t];
	return a !== 0 && w(a) === r && C(a) === n && (i === 0 || z(a, i));
}
var Et = Array.from({ length: 64 }, (e, t) => Int8Array.from(fe.map(([e, n]) => M(t, e, n)).filter((e) => e >= 0))), H = Int8Array.from({ length: 512 }, (e, t) => M(t >> 3, k[t & 7][0], k[t & 7][1])), Dt = Array.from({ length: 512 }, (e, t) => {
	let [n, r] = k[t & 7], i = [];
	for (let e = M(t >> 3, n, r); e >= 0; e = M(e, n, r)) i.push(e);
	return Int8Array.from(i);
}), Ot = /* @__PURE__ */ new Uint8Array(4096);
for (let e = 0; e < 64; e++) for (let t = 0; t < 8; t++) for (let n of Dt[e * 8 + t]) Ot[e * 64 + n] = 1 << t;
function kt(e, t, n, r) {
	let i = -N(n), a = F(n) === "Darkness";
	if (a && !K.darknessStepDiag) {
		let a = M(t, 0, i);
		if (a >= 0 && V(e, a, 1, n, r)) return !0;
	}
	if (!a || K.darknessKeep || K.darknessTakeAhead || K.darknessStepDiag) {
		let a = M(t, -1, i), o = M(t, 1, i);
		if (a >= 0 && V(e, a, 1, n, r) || o >= 0 && V(e, o, 1, n, r)) return !0;
	}
	return !1;
}
function At(e, t, n) {
	let r = Ze() ? Qe(e, t) : 0;
	if (r === 2) return !1;
	let i = e[t] ? C(e[t]) : 0;
	if (r === 4) {
		let r = Je(e, n), i = [];
		return r >= 0 && ht(e, r, "attacks", i), i.some((e) => e.captures[0] === t);
	}
	if (r === 3) return kt(e, t, n, i);
	let a = Et[t];
	for (let t = 0; t < a.length; t++) if (V(e, a[t], 2, n, i) || V(e, a[t], 14, n, i)) return !0;
	for (let r = 0; r < 8; r++) {
		let a = H[t * 8 + r];
		if (a < 0) continue;
		let o = e[a];
		if (o && w(o) === n && (V(e, a, 6, n, i) || V(e, a, 10, n, i) || !K.ogreNoCapture && V(e, a, 12, n, i) || !K.design && V(e, a, 15, n, i) || K.guardCaptures !== "none" && V(e, a, 9, n, i) && P(o, t) || V(e, a, 11, n, i) && wt(k[r][0], k[r][1], n))) return !0;
	}
	let o = K.deathTouchReach && F(n) === "DeathTouch" && !(K.deathTouchReachPieces && i === 1), s = K.darknessKingStepTakes && K.darknessKingStep2 && F(n) === "Darkness";
	if (o || s) for (let r = 0; r < (o && K.deathTouchReachOrtho ? 4 : 8); r++) {
		let a = H[t * 8 + r];
		if (a < 0 || e[a]) continue;
		let o = H[a * 8 + r];
		if (o >= 0 && V(e, o, 6, n, i) && (s || Tt(-k[r][0], -k[r][1], n))) return !0;
	}
	if (r === 0 && !Xe(e, t, n ^ 1) && kt(e, t, n, i)) return !0;
	let c = xe(n), l = _e();
	for (let r = 0; r < c.length; r++) {
		let a = c[r][0], o = c[r][1], s = M(t, -a, -o);
		if (s >= 0 && V(e, s, 7, n, i) && !(l && ve(l, a, o, e[M(t, -a >> 1, -o >> 1)]))) return !0;
	}
	return jt(e, t, n, 255, i) || K.design !== null && Mt(e, t, n);
}
function jt(e, t, n, r, i) {
	let a = -1;
	for (let o = 0; o < 8; o++) {
		if (!(r & 1 << o)) continue;
		let s = Dt[t * 8 + o], c = o < 4 ? 4 : 3, l = !1, u = !1, d = !0;
		for (let t = 0; t < s.length; t++) {
			let r = s[t], f = e[r];
			if (!f) continue;
			let p = d;
			if (d = !1, w(f) !== n) {
				if (o < 4 && p && (a < 0 ? a = +(Ye(e, S(13, n)) >= 0) : a)) {
					for (let r = t + 1; r < s.length; r++) if (e[s[r]]) {
						if (V(e, s[r], 13, n, i)) return !0;
						break;
					}
				}
				if (K.paladinBlockedByEnemies) break;
				l = !0;
				continue;
			}
			let m = C(f);
			if (!l && (m === c || m === 5 || m === 15 && !K.design && A.includes(r)) && (i === 0 || z(f, i)) || !u && m === 8 && (i === 0 || z(f, i))) return !0;
			m === 1 && Ie(n) || (l = !0), K.paladinJumpsFriends || (u = !0);
		}
	}
	return !1;
}
function Mt(e, t, n) {
	let r = e[t], i = [];
	r || (e[t] = S(6, n ^ 1));
	for (let t = 0; t < 64; t++) (e[t] & 31) === S(15, n) && jn(e, t, "attacks", i, K.design);
	return e[t] = r, i.some((e) => e.captures[0] === t);
}
function Nt(e, t = e.turn) {
	let n = Je(e.board, t);
	return n >= 0 && At(e.board, n, t ^ 1);
}
var Pt = (e, t) => ({
	drawn: e.drawn?.[t] ?? 0,
	last: e.last?.[t ^ 1],
	rescue: e.marks?.[t]?.sq ?? -1,
	move: I(e)
}), Ft = {
	drawn: 0,
	last: void 0,
	rescue: -1,
	move: Infinity
};
function It(e, t, n, r, i, a, o, s = Ft, c = "paths") {
	if (!Pe(t, n, s.drawn)) return;
	let l = i.length;
	if (L(t).length) {
		let l = Oe(t, s.drawn);
		for (let u = 0; u < l; u++) {
			let d = R(t, u);
			if (!(n >> u & 1 || !Wt(t, n, u) || !Ee(d, s.move))) {
				if (d === "Mirror") s.last && Gt(s.last, "mirror", e, t, r, i, a, o, s, c);
				else if (d === "MirrorB") for (let u = 0; u < l; u++) {
					let l = R(t, u);
					!(n >> u & 1) && l !== "Mirror" && l !== "MirrorB" && Wt(t, n, u) && Gt(l, "mirrorb", e, t, r, i, a, o, s, c);
				}
				else Yt(d, e, t, r, i, a, o, s, c);
			}
		}
	} else {
		let n = F(t);
		n && Ee(n, s.move) && Yt(n, e, t, r, i, a, o, s, c);
	}
	if (Ze() && et(e, i, l), K.capitalSanctuary || K.capitalNoCapture) {
		let e = l;
		for (let t = l; t < i.length; t++) {
			let n = i[t];
			n.captures.length > 0 && (K.capitalSanctuary && n.captures.some((e) => A.includes(e)) || K.capitalNoCapture && A.includes(n.from)) || (i[e++] = n);
		}
		i.length = e;
	}
}
var Lt = [], Rt = /* @__PURE__ */ new Uint8Array(64), zt = /* @__PURE__ */ new Uint8Array(4096), Bt = (e, t) => 2 << Number(e) * 2 + Number(t);
function Vt(e, t, n) {
	zt.fill(0);
	for (let r = t; r < n; r++) {
		let t = e[r];
		if (t.power || t.swap || t.shove || t.pushes || t.promo || t.drop || t.castle || t.pass) continue;
		let n = t.from === t.to;
		!t.captures.length && !n && !t.selfRemove && (zt[t.from * 64 + t.to] |= 1), t.captures.length === 1 && (n || t.captures[0] === t.to) && (zt[t.from * 64 + t.captures[0]] |= Bt(n, !!t.selfRemove));
	}
}
function Ht(e, t, n, r) {
	Rt.fill(0);
	for (let i = t; i < n; i++) {
		let t = e[i];
		t.from === r && t.to !== r && !t.swap && !t.shove && (!t.captures.length || t.captures.length === 1 && t.captures[0] === t.to) && (Rt[t.to] = 1);
	}
}
function Ut(e, t, n) {
	return C(t) !== 8 || K.paladinReturn || !n.length ? !1 : K.paladinKamikaze === "always" || K.paladinKamikaze === "nonPawn" && n.some((t) => C(e[t]) !== 1);
}
function Wt(e, t, n) {
	let r = R(e, n);
	for (let i = 0; i < n; i++) if (R(e, i) === r && !(t >> i & 1)) return !1;
	return !0;
}
function Gt(e, t, n, r, i, a, o, s, c, l) {
	if (!Ee(e, c.move)) return;
	let u = a.length;
	Yt(e, n, r, i, a, o, s, c, l);
	for (let e = u; e < a.length; e++) a[e].via = t;
}
function Kt(e, t, n) {
	for (let r = 0; r < 8; r++) {
		let i = H[t * 8 + r];
		if (i >= 0 && e[i] && w(e[i]) === n) return !0;
	}
	return !1;
}
var qt = [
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
], Jt = (e) => e === 0 ? [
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
function Yt(e, t, n, r, i, a, o, s, c) {
	switch (e) {
		case "Freeze":
		case "IceWall": {
			let r = e === "Freeze" ? "freeze" : "ward", a = e === "Freeze";
			for (let e = 0; e < 64; e++) {
				let o = t[e];
				o && C(o) !== 6 && w(o) !== n === a && i.push({
					from: e,
					to: e,
					captures: [],
					power: r
				});
			}
			return;
		}
		case "Strike": {
			let e = K.strikeMode === "capture";
			Vt(i, a, o);
			for (let r = 0; r < 64; r++) {
				let a = t[r];
				if (a && w(a) === n && C(a) !== 6 && (C(a) !== 1 || K.strikePawns)) for (let [o, s] of k) for (let c = M(r, o, s); c >= 0; c = M(c, o, s)) {
					let o = t[c], s = C(a) === 1 && (E(c) === 0 || E(c) === 7), l = zt[r * 64 + c];
					if (!o) {
						!e && !s && P(a, c) && !(l & 1) && i.push({
							from: r,
							to: c,
							captures: [],
							power: "strike"
						});
						continue;
					}
					if (K.strikeCaptures && w(o) !== n && C(o) !== 6 && z(a, C(o)) && !(C(a) === 1 && Xe(t, c, n ^ 1)) && (e || !s && P(a, c))) {
						let n = [c], o = Ut(t, a, n);
						if (!(l & Bt(e, o))) {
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
				!r.drop && !r.selfRemove && (K.hasteCaptures || !r.captures.length) && !(K.hasteNoCheck && tn(en(t, r, n), n)) && i.push({
					...r,
					power: "haste"
				});
			}
			return;
		case "Flight": {
			let e = n === 0 ? 0 : 32, r = n === 0 ? 0 : 7;
			for (let a = 0; a < 64; a++) {
				let o = t[a];
				if (!o || w(o) !== n || C(o) === 6) continue;
				let s = C(o) === 1;
				for (let n = e; n < e + 32; n++) t[n] || s && E(n) === r || !P(o, n) || i.push({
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
			if (K.sacrificeBehind) {
				let e = 0, r = 0;
				for (let i = 0; i < 64; i++) {
					let a = t[i];
					a && C(a) !== 1 && C(a) !== 6 && (w(a) === n ? e++ : r++);
				}
				if (e >= r) return;
			}
			let e = [];
			for (let t = 1; t < 16; t++) Ke(t) && r[n * 16 + t] > 0 && e.push(t);
			if (!e.length) return;
			let a = S(1, n);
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
			if (Fe(n) && !Sn) return;
			let e = N(n), r = n === 0 ? 1 : 6, a = n === 0 ? 7 : 0, o = S(1, n);
			for (let n = 0; n < 64; n++) {
				if (t[n] !== o || E(n) === r) continue;
				let s = M(n, 0, e), c = s < 0 ? -1 : M(s, 0, e);
				if (!(c < 0 || t[s] || t[c])) {
					if (E(c) === a) for (let e of ce[K.promotionSet]) i.push({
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
			if (!r && Ie(n)) return;
			for (let e = 0; e < 64; e++) {
				let c = t[e];
				if (!c || w(c) !== n) continue;
				let l = C(c), u = l === 4 ? ue : l === 3 ? de : l === 5 ? k : null;
				if (u) {
					r && Ht(i, a, o, e);
					for (let [a, o] of u) {
						let l = !1;
						for (let u = M(e, a, o); u >= 0; u = M(u, a, o)) {
							let a = t[u];
							if (!a) {
								l && !(r && Rt[u]) && i.push({
									from: e,
									to: u,
									captures: [],
									power: s
								});
								continue;
							}
							if (r ? !l : w(a) === n && C(a) === 1) {
								l = !0;
								continue;
							}
							l && w(a) !== n && C(a) !== 6 && z(c, C(a)) && !(r && Rt[u]) && i.push({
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
				i && w(i) === n && (e |= 1 << C(i));
			}
			e &= -67;
			for (let r = 0; r < 64; r++) {
				let s = t[r];
				if (!s || w(s) !== n || C(s) === 6 || C(s) === 1) continue;
				let c = e & ~(1 << C(s));
				if (c) {
					Ht(i, a, o, r);
					for (let e = 1; e < 16; e++) if (c >> e & 1) {
						Lt.length = 0, ht(t, r, "all", Lt, S(e, n), "single");
						for (let e of Lt) e.captures.length || e.swap || e.shove || e.selfRemove || Rt[e.to] || !P(s, e.to) || (Rt[e.to] = 1, i.push({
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
				if (!r || w(r) === n || C(r) === 6) continue;
				let a = C(r) === 1;
				for (let n = 0; n < 8; n++) {
					let o = H[e * 8 + n];
					o < 0 || t[o] || a && (E(o) === 0 || E(o) === 7) || !P(r, o) || i.push({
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
			if (e !== "Firewall" && (s.drawn >= K.piles[n].length || Oe(n, s.drawn) >= 8)) return;
			let r = Je(t, n);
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
				if (r && w(r) === n && C(r) !== 6) for (let a = 0; a < 8; a++) {
					let o = H[e * 8 + a], s = o < 0 ? 0 : t[o];
					s && w(s) !== n && C(s) !== 6 && (C(r) !== 1 || E(o) !== 0 && E(o) !== 7) && (C(s) !== 1 || E(e) !== 0 && E(e) !== 7) && P(r, o) && P(s, e) && i.push({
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
				if (e === "EarthQuakeB" && !Kt(t, a, n)) continue;
				let o = null;
				for (let e = 0; e < 8; e++) {
					let n = H[a * 8 + e], r = n < 0 ? 0 : t[n];
					if (!r || C(r) === 6) continue;
					let i = H[n * 8 + e];
					i < 0 || t[i] || C(r) === 1 && (E(i) === 0 || E(i) === 7) || !P(r, i) || (o ??= []).push({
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
			let r = e === "Burn" ? A : Jt(n), s = e === "Burn" ? "burn" : "firestarter";
			for (let e = 0; e < 64; e++) {
				let c = t[e];
				if (!c || w(c) !== n || C(c) === 6 || C(c) === 1) continue;
				let l = !1;
				for (let [u, d] of k) for (let f = M(e, u, d); f >= 0; f = M(f, u, d)) {
					let u = t[f];
					if (u) {
						w(u) !== n && C(u) !== 6 && r.includes(f) && z(c, C(u)) && (l ||= (Ht(i, a, o, e), !0), !Rt[f] && P(c, f) && i.push({
							from: e,
							to: f,
							captures: [f],
							power: s,
							...Ut(t, c, [f]) ? { selfRemove: !0 } : {}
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
				if (!r || w(r) !== n || C(r) === 6 || C(r) === 1) continue;
				let s = 0;
				for (let r = 0; r < 8; r++) {
					let i = H[e * 8 + r], a = i < 0 ? 0 : t[i];
					a && w(a) === n && (s |= 1 << C(a));
				}
				if (s &= ~(66 | 1 << C(r)), !s) continue;
				Ht(i, a, o, e);
				let l = /* @__PURE__ */ new Set();
				for (let a = 1; a < 16; a++) if (s >> a & 1) {
					Lt.length = 0, ht(t, e, "all", Lt, S(a, n), c);
					for (let n of Lt) {
						if (n.swap || n.shove || n.to !== e && !P(r, n.to) || n.captures.some((e) => C(t[e]) === 6 || !z(r, C(t[e]))) || n.to !== e && (!n.captures.length || n.captures.length === 1 && n.captures[0] === n.to) && Rt[n.to]) continue;
						let a = `${n.to}:${n.captures.join(",")}`;
						if (l.has(a)) continue;
						l.add(a);
						let { selfRemove: o, ...s } = n;
						i.push({
							...s,
							from: e,
							power: "control",
							...Ut(t, r, n.captures) ? { selfRemove: !0 } : {}
						});
					}
				}
			}
			return;
		case "Morph":
		case "MorphB": {
			let r = e === "Morph" ? "morph" : "morphb", a = t.includes(S(11, n)), o = !1;
			for (let e = 0; e < 64; e++) t[e] && w(t[e]) === n && C(t[e]) === 9 && (o = !0);
			for (let s = 0; s < 64; s++) {
				let c = t[s];
				if (c && w(c) === n && C(c) !== 6 && C(c) !== 1) for (let t of qt) t === C(c) || t === 11 && a || t === 9 && o || t === 5 && e === "MorphB" || !P(S(t, n), s) || i.push({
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
				let e = Je(t, n);
				if (e < 0) return;
				for (let n = -1; n <= 1; n++) for (let r = -1; r <= 1; r++) {
					let i = r || n ? M(e, r, n) : -1;
					i >= 0 && !t[i] && E(i) !== 0 && E(i) !== 7 && s.push(i);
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
				r && w(r) === n && C(r) === 1 && i.push({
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
				if (a && w(a) === n && C(a) !== 6 && C(a) !== 1) for (let o = e + 1; o < 64; o++) {
					let s = t[o];
					s && w(s) === n && C(s) !== 6 && C(s) !== 1 && C(s) !== C(a) && P(a, o) && P(s, e) && i.push({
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
function Xt(e, t) {
	if (!e.pushes?.some((e) => e.from === t)) return e;
	let n = e.pushes.filter((e) => e.from !== t);
	return n.length ? {
		...e,
		pushes: n
	} : null;
}
function Zt(e, t, n, r, i = 0, a = !1, o = !1, s) {
	if (t === void 0 || t < 0) return;
	let c = Le(e, n, a);
	if (!c) return;
	let l = !s || s[t] !== 0 && w(s[t]) === e, u = i;
	for (let e = i; e < r.length; e++) {
		let n = r[e], i;
		c === "frozen" ? (i = n.from === t && n.power !== "ward" && n.power !== "freeze" && n.power !== "curse" && !He(n) && !n.drop && !n.pushes || n.swap === !0 && n.to === t && n.power !== "firewallb" || n.shove?.from === t || n.castle?.from === t, !i && l && n.pushes && (n = Xt(n, t), i = !n)) : i = o ? n.captures.length > 0 || n.power === "curse" || n.power === "firewallb" : n.captures.includes(t) || n.power === "curse" && n.from === t || n.power === "firewallb" && n.to === t, i || (r[u++] = n);
	}
	r.length = u;
}
function Qt(e, t, n, r, i) {
	if (t === void 0 || t < 0 || !L(e).length || Le(e ^ 1, e, n) !== "frozen") return;
	let a = !i || i[t] !== 0 && w(i[t]) !== e, o = 0;
	for (let e = 0; e < r.length; e++) {
		let n = r[e];
		n.power === "curse" && n.from === t || n.power === "firewallb" && n.to === t || a && n.pushes && !(n = Xt(n, t)) || (r[o++] = n);
	}
	r.length = o;
}
function $t(e, t, n, r, i = 0, a = "paths") {
	let o = r.length;
	if (i === 3) {
		let i = w(e[t]);
		for (let o = 0; o < 64; o++) o !== t && e[o] && w(e[o]) === i && gt(e, o, n, r, a);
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
	gt(e, t, n, r, a);
	let s = !i && (K.hasteSecond === "quiet" || !K.hasteCaptures), c = !i && (K.hasteApart || K.hasteNoThreat || K.hasteNoForward || K.hasteNoCheck), l = w(e[t]), u = o;
	for (let t = o; t < r.length; t++) {
		let n = r[t];
		(i !== 2 || n.captures.length) && (s ? n.captures.length === 0 : !n.captures.some((t) => C(e[t]) === 6)) && (!c || nn(e, n, l)) && (r[u++] = n);
	}
	r.length = u, n === "all" && r.push({
		from: t,
		to: t,
		captures: [],
		pass: !0
	});
}
var en = (e, t, n) => St({
	board: e,
	turn: n,
	halfmove: 0,
	ply: 0
}, t).board;
function tn(e, t) {
	let n = Je(e, t ^ 1);
	return n >= 0 && At(e, n, t);
}
function nn(e, t, n) {
	if (K.hasteNoForward && (E(t.to) - E(t.from)) * N(n) > 0) return !1;
	let r = en(e, t, n);
	if (K.hasteApart) for (let e = 0; e < 8; e++) {
		let i = H[t.to * 8 + e];
		if (i >= 0 && r[i] && w(r[i]) !== n) return !1;
	}
	if (K.hasteNoThreat) {
		let e = [];
		if (gt(r, t.to, "captures", e), e.length) return !1;
	}
	return !K.hasteNoCheck || !tn(r, n);
}
function rn(e, t, n) {
	if (!t || !K.freezeQuiet || F(e) !== "Freeze") return;
	let r = 0;
	for (let e = 0; e < n.length; e++) n[e].captures.length || (n[r++] = n[e]);
	n.length = r;
}
function an(e, t, n) {
	if (K.guardReserve === "off") return;
	let r = S(9, t);
	if (K.guardReserve === "any") {
		for (let t = 0; t < 64; t++) !e[t] && P(r, t) && n.push({
			from: t,
			to: t,
			captures: [],
			drop: 9
		});
		return;
	}
	let i = K.guardReserve === "rank12" ? 2 : 1;
	for (let a = 0; a < i; a++) {
		let i = (t === 0 ? a : 7 - a) * 8;
		for (let t = i; t < i + 8; t++) !e[t] && P(r, t) && n.push({
			from: t,
			to: t,
			captures: [],
			drop: 9
		});
	}
}
var on = [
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
], sn = (() => {
	let e = /* @__PURE__ */ new Uint8Array(64);
	return on.forEach((t, n) => {
		e[t.king] |= 1 << n, e[t.rook] |= 1 << n;
	}), e;
})();
function cn(e) {
	let t = 0;
	return on.forEach((n, r) => {
		let i = r >> 1;
		e[n.king] === S(6, i) && e[n.rook] === S(4, i) && (t |= 1 << r);
	}), t;
}
function ln(e, t) {
	if (!e || He(t)) return e;
	let n = t.pushes || t.to === t.from && !t.swap && t.promo === void 0 ? 0 : sn[t.from] | sn[t.to];
	for (let e = 0; e < t.captures.length; e++) n |= sn[t.captures[e]];
	if (t.shove && (n |= sn[t.shove.from] | sn[t.shove.to]), t.pushes) for (let e of t.pushes) n |= sn[e.from] | sn[e.to];
	return t.drop2 !== void 0 && (n |= sn[t.drop2]), e & ~n;
}
function un(e, t, n) {
	if (t.power || t.drop || Math.abs(t.to - t.from) !== 16 || e[t.to] !== S(1, n) || E(t.from) !== (n === 0 ? 1 : 6) || F(n) === "Darkness" || F(n ^ 1) === "Darkness") return -1;
	let r = S(1, n ^ 1), i = T(t.to);
	return i > 0 && e[t.to - 1] === r || i < 7 && e[t.to + 1] === r ? t.from + t.to >> 1 : -1;
}
function dn(e, t, n, r, i, a) {
	if (i === "attacks") return;
	let o = a.length;
	if (r >= 0 && F(t) !== "Darkness") {
		let n = r - 8 * N(t), i = S(1, t), s = T(n);
		!e[r] && e[n] === S(1, t ^ 1) && !Xe(e, n, t ^ 1) && (s > 0 && e[n - 1] === i && z(i, 1) && a.push({
			from: n - 1,
			to: r,
			captures: [n]
		}), s < 7 && e[n + 1] === i && z(i, 1) && a.push({
			from: n + 1,
			to: r,
			captures: [n]
		})), Ze() && et(e, a, o);
	}
	if (i !== "all" || !(n & (t === 0 ? 3 : 12))) return;
	let s = t ^ 1;
	for (let r = t * 2; r < t * 2 + 2; r++) {
		let i = on[r];
		n & 1 << r && e[i.king] === S(6, t) && e[i.rook] === S(4, t) && !i.empty.some((t) => e[t]) && (At(e, i.king, s) || At(e, i.rookTo, s) || a.push({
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
function fn(e, t) {
	let n = Je(e, t);
	return {
		from: n,
		to: n,
		captures: [],
		pass: !0
	};
}
function pn(e, t = "all") {
	let n = [], r = e.turn;
	if (e.haste !== void 0) $t(e.board, e.haste, t, n, e.rage);
	else {
		for (let i = 0; i < 64; i++) e.board[i] && w(e.board[i]) === r && gt(e.board, i, t, n);
		K.classicChess && dn(e.board, r, e.castle ?? 0, e.ep ?? -1, t, n), t === "all" && e.waiting?.[r] && an(e.board, r, n), e.free ? (rn(r, !0, n), t === "all" && n.push(fn(e.board, r))) : t === "all" && It(e.board, r, e.used?.[r] ?? 0, e.lost, n, 0, n.length, Pt(e, r));
	}
	let i = e.marks?.[r ^ 1], a = e.marks?.[r];
	return i && i.left !== 0 && Zt(r, i.sq, r ^ 1, n, 0, i.ward, i.all, e.board), a && a.left !== 0 && Qt(r, a.sq, a.ward, n, e.board), n;
}
function mn(e, t = "all") {
	let n = Ct(e);
	return pn(e, t).filter((t) => {
		let r = St(e, t);
		return !Nt(r, e.turn) && (!n || !Nt(r, e.turn ^ 1));
	});
}
function hn(e, t, n) {
	if (e.haste !== void 0 || e.free) return null;
	let r = e.turn, i = e.used?.[r] ?? 0, a = Pt(e, r);
	if (!Pe(r, i, a.drawn) || !Ee("Strike", a.move)) return null;
	if (L(r).length) {
		let e = Oe(r, a.drawn), t = (t) => {
			for (let n = 0; n < e; n++) if (R(r, n) === t && !(i >> n & 1) && Ee(t, a.move)) return !0;
			return !1;
		};
		if (!n) {
			if (!t("Strike")) return null;
		} else if (n === "mirror") {
			if (!t("Mirror") || a.last !== "Strike") return null;
		} else if (!t("MirrorB") || !t("Strike")) return null;
	} else if (n || F(r) !== "Strike") return null;
	if (t.power || t.swap || t.shove || t.pushes || t.promo || t.drop || t.castle || t.pass) return null;
	let o = e.board[t.from];
	if (!o || w(o) !== r || C(o) === 6 || C(o) === 1 && !K.strikePawns) return null;
	let s = K.strikeMode === "capture";
	if (t.captures.length > 1) return null;
	let c = t.captures.length ? t.captures[0] : t.to, l = C(o) === 1 && (E(c) === 0 || E(c) === 7);
	if (t.captures.length) {
		let n = e.board[c];
		if (!K.strikeCaptures || !n || w(n) === r || C(n) === 6 || !z(o, C(n)) || C(o) === 1 && Xe(e.board, c, r ^ 1) || (s ? t.to !== t.from : t.to !== c || l || !P(o, c))) return null;
	} else if (s || t.from === t.to || l || !P(o, c)) return null;
	let u = T(c) - T(t.from), d = E(c) - E(t.from);
	if (!u && !d || u !== 0 && d !== 0 && Math.abs(u) !== Math.abs(d)) return null;
	let f = Math.sign(u), p = Math.sign(d);
	for (let n = M(t.from, f, p); n !== c; n = M(n, f, p)) if (n < 0 || e.board[n]) return null;
	let m = Ut(e.board, o, t.captures), h = {
		from: t.from,
		to: t.to,
		captures: [...t.captures],
		power: "strike"
	};
	return m && (h.selfRemove = !0), n && (h.via = n), h;
}
function gn(e) {
	let t = 0, n = 0, r = 0, i = -1, a = [0, 0];
	for (let o = 0; o < 64; o++) {
		let s = e[o];
		if (!s) continue;
		let c = C(s);
		if (c !== 6) {
			if (c === 1 || c === 4 || c === 5 || c === 7 || c === 10 || c === 11 || c === 13 || c === 15 || c === 12 && !K.ogreNoCapture || c === 9 && K.guardCaptures === "any" || c === 8 && K.paladinChecks) return !1;
			if (c !== 3 && c !== 2 && c !== 14) {
				a[w(s)]++;
				continue;
			}
			if (t |= 1 << w(s), n++, c === 3) {
				let e = T(o) + E(o) & 1;
				if (i !== -1 && i !== e) return !1;
				i = e, r++;
			}
			if (t === 3 && r !== n) return !1;
		}
	}
	if (r !== n && n > 1 || n && (a[0] || a[1])) return !1;
	let o = F(0), s = F(1);
	return !(!K.mercyCaptures && (o === "Mercy" || s === "Mercy") || K.deathTouchReach && (o === "DeathTouch" || s === "DeathTouch") || K.darknessKingStep2 && K.darknessKingStepTakes && (o === "Darkness" || s === "Darkness") || r > 1 && (o === "Flight" || s === "Flight" || Ae("Flight") || Ae("Curse") || Ae("EarthQuake") || Ae("EarthQuakeB")));
}
function _n(e, t, n, r, i, a) {
	return !K.insufficientMaterial || !gn(e) || K.guardCaptures === "any" && r && (r[0] > 0 || r[1] > 0) || K.guardReserve !== "off" && r && (r[0] > 0 || r[1] > 0) && e.some((e) => C(e) === 3 || C(e) === 2 || C(e) === 14) ? !1 : !vn(e, 0, t?.[0] ?? 0, i?.[0] ?? 0, n, a?.[1]) && !vn(e, 1, t?.[1] ?? 0, i?.[1] ?? 0, n, a?.[0]);
}
function vn(e, t, n, r, i, a) {
	if (!L(t).length) return F(t) === "Strike" && Pe(t, n);
	if (bn(t, n, r, a, "Strike")) return !0;
	if (i && bn(t, n, r, a, "Salvation")) {
		for (let e = 1; e < 16; e++) if (Ke(e) && i[t * 16 + e] > 0) return !0;
	}
	if (bn(t, n, r, a, "Morph") || bn(t, n, r, a, "MorphB")) {
		for (let n = 0; n < 64; n++) if (e[n] && w(e[n]) === t && C(e[n]) !== 6) return !0;
	}
	for (let e of yn) if (bn(t, n, r, a, e)) return !0;
	return !1;
}
var yn = [
	"Spawn",
	"SpawnK",
	"Spawn2",
	"SpawnK2"
];
function bn(e, t, n, r, i) {
	return Me(e, t, i, n) || r === i && Me(e, t, "Mirror", n) || (Me(e, t, "Growth", n) || Me(e, t, "GrowthB", n)) && K.piles[e].indexOf(i, n) >= 0;
}
function xn(e, t = () => mn(e)) {
	return Je(e.board, e.turn) < 0 ? "checkmate" : t().length === 0 ? Nt(e) ? "checkmate" : "stalemate" : K.fiftyMove && e.halfmove >= 100 ? "draw50" : _n(e.board, e.used, e.lost, e.waiting, e.drawn, e.last) ? "drawMaterial" : "playing";
}
var Sn = !1;
function Cn(e, t, n) {
	if (!Fe(e.turn) || t.power || t.swap || t.shove || t.pushes || t.drop || t.castle || t.pass || t.captures.length) return null;
	let r = e.board[t.from];
	if (!r || C(r) !== 1 || w(r) !== e.turn) return null;
	let i;
	Sn = !0;
	try {
		i = mn(e);
	} finally {
		Sn = !1;
	}
	return i.find((e) => e.power === "march" && e.from === t.from && e.to === t.to && e.promo === t.promo && e.via === n) ?? null;
}
//#endregion
//#region src/rules/design.ts
var wn = {
	n: [0, 1],
	ne: [1, 1],
	e: [1, 0],
	se: [1, -1],
	s: [0, -1],
	sw: [-1, -1],
	w: [-1, 0],
	nw: [-1, 1]
}, Tn = (e, t) => ({
	move: 1,
	captured: !!(e[t] & 32),
	card: !1
}), U = (e, t, n) => {
	let r = T(e) + t, i = E(e) + n;
	return r < 0 || r > 7 || i < 0 || i > 7 ? -1 : D(r, i);
}, En = [
	[0, 1],
	[1, 1],
	[1, 0],
	[1, -1],
	[0, -1],
	[-1, -1],
	[-1, 0],
	[-1, 1]
];
function Dn(e, t, n, r = Tn(t, n)) {
	let i = w(t[n]), a = i === 1 ? 7 - E(n) : E(n);
	switch (e.on) {
		case "zone": return e.zone === "startRank" ? a === 1 : e.zone === "ownHalf" ? a <= 3 : e.zone === "enemyHalf" ? a >= 4 : e.zone === "lastRank" ? a === 7 : A.includes(n);
		case "near": return En.some(([r, a]) => {
			let o = U(n, r, a), s = o >= 0 ? t[o] : 0;
			return s ? e.who === "enemy" ? w(s) !== i : w(s) === i && (e.who === "friend" || C(s) === (e.who === "king" ? 6 : " PNBRQKALGMSOCVT".indexOf(e.who))) : !1;
		});
		case "fromMove": return r.move >= e.n;
		case "beforeMove": return r.move < e.n;
		case "afterFirstCapture": return r.captured;
		case "afterCard": return r.card;
		default: return !0;
	}
}
var On = {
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
function kn(e, t, n, r) {
	let i = e.like && e.rules.some((e) => e.does.a === "movesLike" && Dn(e.when, t, n, r)), a = /* @__PURE__ */ new Map(), o = new Set(e.lines);
	for (let t of i ? [e, e.like] : [e]) {
		for (let e of t.squares) {
			let t = `${e.x},${e.y}`, n = a.get(t) ?? {
				x: e.x,
				y: e.y,
				m: !1,
				t: !1,
				s: !1
			}, r = On[e.mark];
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
function An(e, t, n) {
	let r = e.rules.find((e) => e.does.a === "cannotBeTaken");
	return r?.does.a === "cannotBeTaken" && r.when.on !== "always" && Dn(r.when, t, n) ? r.does.by === "pawns" ? 1 : 4 : 0;
}
function jn(e, t, n, r, i, a, o = Tn(e, t)) {
	let s = w(e[t]), c = s === 1 ? -1 : 1, l = e[t] & -16 | 15, u = n === "all", d = (n) => i.rules.find((r) => r.does.a === n && Dn(r.when, e, t, o))?.does, f = d("linesPass"), p = d("cannotTake"), m = n !== "attacks" && d("chain"), h = d("removedAfter"), g = i.rules.find((e) => e.does.a === "becomes"), { can: _, lines: ee } = kn(i, e, t, o), v = (e) => p?.a === "cannotTake" && (p.what === "any" || p.what === "king" && e === 6 || p.what === "pawns" && e === 1) ? "cannotTake" : z(l, e) ? null : "guardImmune", y = (e, t, n = []) => {
		if (t < 0 || !e[t] || w(e[t]) === s) return !1;
		let r = v(C(e[t]));
		return r && a?.push({
			sq: t,
			why: r,
			caps: n
		}), !r;
	}, te = r.length, ne = (t) => h?.a === "removedAfter" && t.some((t) => h.what === "any" || C(e[t]) !== 1), re = (e, t, n, r) => {
		for (let i of _.values()) if (i.t) {
			let a = U(t, i.x, i.y * c);
			y(e, a, n) && r(a);
		}
		for (let i of ee) {
			let [a, o] = wn[i];
			for (let i = U(t, a, o * c); i >= 0; i = U(i, a, o * c)) {
				let t = e[i];
				if (t) {
					if (w(t) === s) {
						if (f) continue;
						break;
					}
					if (y(e, i, n) && r(i), f?.a !== "linesPass" || f.over !== "any") break;
				}
			}
		}
	}, x = (e) => {
		e.captures.length && ne(e.captures) && (e.selfRemove = !0), r.push(e);
	}, ie = (e, n) => {
		let r = n[n.length - 1];
		if (!m || C(e[r]) === 6 || ne(n)) return;
		let i = new Uint8Array(e);
		i[r] = 0, i[t] = 0;
		let o = /* @__PURE__ */ new Set();
		re(i, r, n, (e) => {
			if (C(i[e]) === 6) {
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
			x({
				from: t,
				to: e,
				captures: r
			}), ie(i, r);
		});
	};
	for (let n of _.values()) {
		let r = U(t, n.x, n.y * c);
		r < 0 || (e[r] ? n.s && y(e, r) && x({
			from: t,
			to: t,
			captures: [r]
		}) : n.m && u && x({
			from: t,
			to: r,
			captures: []
		}));
	}
	if (u) for (let n of ee) {
		let [r, i] = wn[n];
		for (let n = U(t, r, i * c); n >= 0; n = U(n, r, i * c)) if (!e[n]) x({
			from: t,
			to: n,
			captures: []
		});
		else {
			if (w(e[n]) === s) {
				if (f) continue;
				break;
			}
			if (f?.a === "linesPass" && f.over === "any") continue;
			break;
		}
	}
	let ae = /* @__PURE__ */ new Set();
	if (re(e, t, [], (n) => {
		ae.has(n) || (ae.add(n), x({
			from: t,
			to: n,
			captures: [n]
		}), ie(e, [n]));
	}), u && d("step2")) {
		let n = U(t, 0, c), i = U(t, 0, 2 * c);
		n >= 0 && i >= 0 && !e[n] && !e[i] && !r.some((e, t) => t >= te && e.to === i && !e.captures.length) && x({
			from: t,
			to: i,
			captures: []
		});
	}
	let oe = d("swap"), se = d("push");
	if (u) for (let [n, i] of En) {
		let o = U(t, n, i * c), l = o >= 0 ? e[o] : 0;
		if (!l) continue;
		let u = C(l) === 6, d = U(o, n, i * c), f = (e) => C(l) === 1 && (E(e) === 0 || E(e) === 7);
		oe?.a === "swap" && w(l) === s == (oe.with === "friend") && (u ? a?.push({
			sq: o,
			why: "swap",
			caps: []
		}) : P(l, t) && !(oe.with === "friend" && f(t)) && r.push({
			from: t,
			to: o,
			captures: [],
			swap: !0
		})), se?.a === "push" && d >= 0 && !e[d] && (u || !f(d) && P(l, d)) && (u ? a?.push({
			sq: o,
			why: "push",
			caps: []
		}) : r.push({
			from: t,
			to: se.then === "follow" ? o : t,
			captures: [],
			shove: {
				from: o,
				to: d
			}
		}));
	}
	if (g?.does.a !== "becomes") return;
	let ce = (g.does.into === "choice" ? [
		"Q",
		"R",
		"B",
		"N"
	] : [g.does.into]).map((e) => b.indexOf(e)), S = s === 1 ? 0 : 7, T = r.splice(te);
	for (let e of T) if (!e.selfRemove && !e.swap && (g.when.on === "firstTake" ? e.captures.length > 0 && !o.captured : E(e.to) === S && e.to !== t)) for (let t of ce) r.push({
		...e,
		promo: t
	});
	else r.push(e);
}
//#endregion
//#region src/workshop/model.ts
var Mn = Object.keys(_), Nn = [
	"n",
	"ne",
	"e",
	"se",
	"s",
	"sw",
	"w",
	"nw"
], Pn = [
	"n",
	"e",
	"s",
	"w"
], Fn = [
	"ne",
	"se",
	"sw",
	"nw"
], In = "3 of 3 rules. Remove one to add another.";
function Ln(e, t, n) {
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
var Rn = (e, t, n = "all") => e.flatMap(([e, t]) => Ln(e, t, n)).map(([e, n]) => ({
	x: e,
	y: n,
	mark: t
})), zn = (e) => Rn([[0, 1], [1, 1]], e), Bn = () => Rn([[1, 2]], "both"), W = (e, t) => ({
	when: e,
	does: t
}), Vn = { on: "always" }, Hn = [
	{
		key: "pawn",
		name: "Pawn",
		body: "P",
		paintOn: "lr",
		squares: [{
			x: 0,
			y: 1,
			mark: "move"
		}, ...Rn([[1, 1]], "take", "lr")],
		lines: [],
		rules: [W({
			on: "zone",
			zone: "startRank"
		}, { a: "step2" }), W({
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
		squares: Bn(),
		lines: [],
		rules: []
	},
	{
		key: "bishop",
		name: "Bishop",
		body: "B",
		paintOn: "all",
		squares: [],
		lines: [...Fn],
		rules: []
	},
	{
		key: "rook",
		name: "Rook",
		body: "R",
		paintOn: "all",
		squares: [],
		lines: [...Pn],
		rules: []
	},
	{
		key: "queen",
		name: "Queen",
		body: "Q",
		paintOn: "all",
		squares: [],
		lines: [...Nn],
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
			...Rn([[0, 1]], "move"),
			...Rn([[1, 1]], "move"),
			...Rn([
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
		lines: [...Nn],
		rules: [
			W(Vn, {
				a: "linesPass",
				over: "own"
			}),
			W({ on: "takes" }, {
				a: "removedAfter",
				what: "piece"
			}),
			W(Vn, {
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
		squares: zn("move"),
		lines: [],
		rules: [W(Vn, {
			a: "cannotBeTaken",
			by: "allButKing"
		})]
	},
	{
		key: "maester",
		name: "Maester",
		body: "M",
		paintOn: "all",
		squares: zn("both"),
		lines: [],
		rules: [W(Vn, {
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
		squares: zn("both"),
		lines: [],
		rules: [W({ on: "takes" }, { a: "chain" })]
	},
	{
		key: "ogre",
		name: "Ogre",
		body: "O",
		paintOn: "all",
		squares: zn("both"),
		lines: [],
		rules: [W(Vn, {
			a: "push",
			then: "follow"
		})]
	}
], Un = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
m.map((e) => e.a);
function Wn(e) {
	if (e.rules.length > 3) return In;
	if (new Set(e.rules.map((e) => e.does.a)).size < e.rules.length) return "Already in this piece.";
	for (let t of e.rules) if (!re(t)) return "That choice does not fit this rule.";
	return e.rules.some((e) => e.does.a === "cannotBeTaken" && e.does.by === "allButKing") && c(e) ? "Only a king can take this piece, so it cannot take. Remove that rule first." : null;
}
var Gn = (e) => !e.squares.length && !e.lines.length && !e.rules.some((e) => e.does.a === "movesLike" || e.does.a === "step2"), Kn = (e) => new TextDecoder().decode(Uint8Array.from(atob(e.replace(/-/g, "+").replace(/_/g, "/")), (e) => e.charCodeAt(0))), qn = /^[\p{L}\p{N} '()-]{1,18}$/u, Jn = [
	"Frost",
	"Flame",
	"Stratus",
	"Mud",
	"Spirit",
	"Shadow"
], Yn = (e) => Number.isInteger(e) && Math.abs(e) <= 3, Xn = (e) => qn.test(e) && e.trim() === e;
function Zn(e) {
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
	])) || !Mn.concat("token").includes(a.body) || a.figure !== void 0 && (typeof a.figure != "string" || !r(a.figure)) || typeof a.auto != "boolean" || !(a.glow === null || Jn.includes(a.glow)) || a.army !== 0 && a.army !== 1 || !Array.isArray(t) || t.length > 48 || !Array.isArray(n) || !Array.isArray(i) || i.length > 3) return !1;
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
	]) && Yn(e.x) && Yn(e.y) && (e.x || e.y) && s.includes(e.mark)) || new Set(t.map((e) => `${e.x},${e.y}`)).size !== t.length || !n.every((e) => Nn.includes(e)) || new Set(n).size !== n.length ? !1 : i.every((e) => re(e));
}
function Qn(e) {
	if (e.length > 4e3 || !/^[\w-]+$/.test(e)) return null;
	let t;
	try {
		t = JSON.parse(Kn(e));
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
	]) || t.kind !== "piece" || typeof t.name != "string" || !Xn(t.name) || !Zn(t)) return null;
	let n = {
		v: 1,
		kind: "piece",
		id: Un(),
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
	return Wn(n) || Gn(n) ? null : n;
}
//#endregion
//#region src/rules/rules.ts
var $n = /* @__PURE__ */ "Mimic.Vault.Curse.SkyLift.Salvation.Rage.RageB.Mirror.MirrorB.Firewall.FirewallB.EarthQuake.EarthQuakeB.Burn.FireStarter.Control.Rescue.Growth.GrowthB.Rally.Morph.MorphB.Spawn.SpawnK.Spawn2.SpawnK2.MorphP.MorphS".split("."), er = Object.freeze({
	Frost: ["Freeze", "IceWall"],
	Flame: ["Strike", "Haste"],
	Stratus: ["Flight", "Sacrifice"],
	Mud: ["March", "Leap"],
	Spirit: ["HolyLight", "Mercy"],
	Shadow: ["DeathTouch", "Darkness"]
}), tr = Object.freeze({
	Freeze: "freezeUses",
	IceWall: "iceWallUses",
	Strike: "strikeUses",
	Haste: "hasteUses",
	Flight: "flightUses",
	Sacrifice: "sacrificeUses",
	March: "marchUses",
	Leap: "leapUses"
}), nr = [...Object.keys(tr), ...$n];
function rr(e) {
	let t = e.trim();
	if (!t || t === "none" || t === "-") return null;
	let [n = "", r = ""] = t.split(":"), i = Object.keys(er).find((e) => e.toLowerCase() === n.toLowerCase());
	if (!i) throw Error(`unknown king "${n}" (${Object.keys(er).join(" | ")} | none)`);
	let a = er[i].find((e) => e.toLowerCase() === r.toLowerCase());
	if (!a) throw Error(`king ${i} has no power "${r}" (${er[i].join(" | ")})`);
	return {
		king: i,
		power: a
	};
}
function ir(e) {
	let t = e.split(","), n = rr(t[0] ?? "");
	return [n, t.length > 1 ? rr(t[1]) : n];
}
var G = Object.freeze({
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
}), K = { ...G }, ar = Object.freeze({
	...G,
	archerMove: "ortho",
	archerShots: "classic",
	beastCaptureForward: !1,
	beastMove: "forward",
	paladinKamikaze: "always",
	guardNextToKing: !1,
	promotionSet: "anyNonKing"
}), or = Object.freeze({
	...ar,
	archerMove: "fwdBack",
	archerShots: "forward3",
	beastMove: "diagFwdBack",
	beastCapture: "diagForward"
}), sr = Object.freeze({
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
}), cr = [
	"fromMove",
	"beforeMove",
	"afterCard"
], lr = ["", null];
function ur() {
	let e = K.design?.code ?? "";
	return lr[0] !== e && (lr = [e, e ? Qn(e) : null]), lr[1];
}
function dr(e) {
	Object.assign(K, G, e);
	for (let e of [0, 1]) {
		if (K.hands[e].length > 8) throw Error(`side ${e}: a hand holds at most 8 cards, not ${K.hands[e].length}`);
		let t = K.kings[e]?.power, n = t && tr[t], r = !!n && (t !== "March" && t !== "Leap" || K[n] !== 0);
		if (K.hands[e].length && r) throw Error(`side ${e} has a hand and the king power ${t}: card mode plays kings without spendable powers`);
		if (t && t in K.fromMove && !r) throw Error(`fromMove: ${t} is always on for side ${e}; only a spendable power or a card can wait for a move`);
	}
	for (let e of Object.keys(K.fromMove)) if (!nr.includes(e)) throw Error(`fromMove: ${e} is always on; only a spendable power or a card can wait for a move`);
	let t = K.design && Wn(K.design), n = K.design?.rules.find((e) => cr.includes(e.when.on));
	if (t) throw Error(`design: ${t}`);
	if (n) throw Error(`design: the When "${n.when.on}" needs the game's history, which version 1 does not keep`);
	return K;
}
//#endregion
//#region src/rules/setup.ts
var fr = "QOLRRBBNNAAGMMS", pr = "RNBQKBNR";
function mr(e, t) {
	for (let n = e.length - 1; n > 0; n--) {
		let r = Math.floor(t() * (n + 1));
		[e[n], e[r]] = [e[r], e[n]];
	}
	return e;
}
function hr(e = Math.random, t = fr, n = K) {
	for (;;) {
		let r = mr([...mr(t.split(""), e).slice(0, 7), "K"], e), i = r.indexOf("K"), a = r.indexOf("G");
		if (n.guardNextToKing && a >= 0 && Math.abs(a - i) !== 1) {
			let t = [i - 1, i + 1].filter((e) => e >= 0 && e < 8), n = t[t.length > 1 ? Math.floor(e() * 2) : 0];
			[r[a], r[n]] = [r[n], r[a]];
		}
		let o = r.flatMap((e, t) => e === "B" ? [t] : []);
		if (!(n.bishopsOppositeColours && o.length === 2 && (o[0] + o[1]) % 2 == 0)) return r.join("");
	}
}
var gr = (e) => new Set([...e].filter((e) => "ALGMSO".includes(e))).size;
function _r(e, t = fr, n = G) {
	let r = gr(t) >= 2, i;
	do
		i = hr(e, t, n);
	while (r && gr(i) < 2);
	return i;
}
function vr(e) {
	if (K.guardReserve === "off") return e;
	let t = new Uint8Array(e.board), n = [e.waiting?.[0] ?? 0, e.waiting?.[1] ?? 0];
	for (let e = 0; e < 8; e++) for (let r of [0, 1]) {
		let i = D(e, r === 0 ? 0 : 7);
		t[i] && C(t[i]) === 9 && w(t[i]) === r && (t[i] = 0, n[r]++);
	}
	return n[0] || n[1] ? {
		...e,
		board: t,
		waiting: n
	} : e;
}
function yr(e = hr()) {
	if (!/^[A-Z]{8}$/.test(e) || e.split("K").length !== 2) throw Error(`bad back rank ${e}`);
	let t = /* @__PURE__ */ new Uint8Array(64);
	for (let n = 0; n < 8; n++) {
		let r = b.indexOf(e[n]);
		if (r <= 0) throw Error(`bad piece letter ${e[n]}`);
		t[D(n, 0)] = S(r, 0), t[D(n, 7)] = S(r, 1), t[D(n, 1)] = S(1, 0), t[D(n, 6)] = S(1, 1);
	}
	let n = {
		board: t,
		turn: 0,
		halfmove: 0,
		ply: 0,
		move: 1
	};
	return K.classicChess && cn(t) && (n.castle = cn(t)), vr(n);
}
function br(e) {
	let t = [];
	for (let n = 7; n >= 0; n--) {
		let r = "", i = 0;
		for (let t = 0; t < 8; t++) {
			let a = e.board[D(t, n)];
			if (!a) {
				i++;
				continue;
			}
			i &&= (r += i, 0);
			let o = a & 32 ? C(a) === 15 ? "U" : "H" : b[C(a)];
			r += w(a) === 0 ? o : o.toLowerCase();
		}
		i && (r += i), t.push(r);
	}
	let n = xr(e), r = "KQkq".split("").filter((t, n) => (e.castle ?? 0) & 1 << n).join("") || "-";
	return `${t.join("/")} ${e.turn === 0 ? "w" : "b"} ${r} ${e.ep === void 0 ? "-" : O(e.ep)} ${e.halfmove} ${I(e)}${n ? " " + n : ""}`;
}
function xr(e) {
	let t = [];
	if (e.ply !== (I(e) - 1) * 2 + e.turn && t.push("p" + e.ply), e.used && (e.used[0] || e.used[1]) && t.push(`u${e.used[0]}.${e.used[1]}`), e.marks?.forEach((e, n) => {
		e && t.push(`m${O(e.sq)}${n === 1 ? "b" : "w"}${e.all ? "a" : e.ward ? "i" : ""}${(e.left ?? 1) === 1 ? "" : e.left}`);
	}), e.free && t.push("f"), e.haste !== void 0 && t.push(`h${O(e.haste)}${e.rage ? " rto"[e.rage] : ""}`), e.lost) {
		let n = "";
		for (let t = 0; t < 2; t++) for (let r = 1; r < 16; r++) {
			let i = t === 0 ? b[r] : b[r].toLowerCase();
			n += i.repeat(Math.max(0, e.lost[t * 16 + r] ?? 0));
		}
		t.push(`l${n}`);
	}
	return e.waiting && (e.waiting[0] || e.waiting[1]) && t.push(`g${e.waiting[0]}.${e.waiting[1]}`), e.last && (e.last[0] || e.last[1]) && t.push(`y${e.last[0] ?? ""}.${e.last[1] ?? ""}`), e.drawn && (e.drawn[0] || e.drawn[1]) && t.push(`d${e.drawn[0]}.${e.drawn[1]}`), e.doubled && e.turn === 1 && I(e) === 1 && t.push("s"), t.join("/");
}
function Sr(e, t) {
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
					sq: le(i.slice(0, 2)),
					...a ? { left: +a } : {},
					...r ? { ward: !0 } : {},
					...n ? { all: !0 } : {}
				}, t.marks = o;
			} else if (r === "f") t.free = !0;
			else if (r === "h") {
				t.haste = le(i);
				let e = "rto".indexOf(i[2]);
				i[2] && e >= 0 && (t.rage = e + 1);
			} else if (r === "y") {
				let n = (t) => {
					if (t) {
						if (!nr.includes(t)) throw Error(`bad card ${t} in ${e}`);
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
function Cr(e, t, n) {
	if (!/^(-|K?Q?k?q?)$/.test(e)) throw Error(`bad castling field ${e}`);
	let r = 0;
	for (let t of e) t !== "-" && (r |= 1 << "KQkq".indexOf(t));
	if (r &= cn(n.board), r && (n.castle = r), t === "-") return;
	if (!/^[a-h][36]$/.test(t)) throw Error(`bad en-passant field ${t}`);
	let i = le(t), a = n.doubled && t[1] === "6" ? 1 : n.turn ^ 1, o = a === 0 ? 8 : -8;
	un(n.board, {
		from: i - o,
		to: i + o,
		captures: []
	}, a) >= 0 && !n.board[i] && !n.board[i - o] && (n.ep = i);
}
function wr(e) {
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
			c[D(r++, 7 - n)] = S(o, i === t ? 0 : 1) | a;
		}
	});
	let u = n === "w" ? 0 : 1, d = {
		board: c,
		turn: u,
		halfmove: +a,
		ply: (o - 1) * 2 + u,
		move: +o
	};
	return Sr(s, d), K.classicChess && Cr(r, i, d), d;
}
function Tr(e, t) {
	let n = Dr(e, t);
	return t.via === "mirror" ? n + "!Y" : t.via === "mirrorb" ? n + "!Z" : n;
}
var Er = {
	salvation: "!R",
	spawn: "!S",
	spawnk: "!SK",
	spawn2: "!S2",
	spawnk2: "!SK2"
};
function Dr(e, t) {
	let n = C(e.board[t.from]), r = n === 1 ? "" : b[n];
	if (t.pass) return "--";
	if (t.castle) return t.castle.from > t.from ? "O-O" : "O-O-O";
	if (t.drop) return `${b[t.drop]}@${O(t.to)}${t.drop2 === void 0 ? "" : "," + O(t.drop2)}${Er[t.power ?? ""] ?? ""}`;
	if (t.power === "freeze") return `!F:${O(t.to)}`;
	if (t.power === "ward") return `!W:${O(t.to)}`;
	if (t.power === "sacrifice") return `!S:${O(t.from)}=${b[t.promo ?? 0]}`;
	if (t.power === "morph" || t.power === "morphb") return `!I${t.power === "morphb" ? "+" : ""}:${O(t.from)}=${b[t.promo ?? 0]}`;
	if (t.power === "morphp") return `!IP:${O(t.from)}=${b[t.promo ?? 0]}`;
	if (t.power === "morphs") return `!IS:${O(t.from)}<>${O(t.to)}`;
	if (t.power === "flight") return `${r}${O(t.from)}~${O(t.to)}`;
	if (t.power === "curse") return `!C:${O(t.from)}-${O(t.to)}`;
	if (t.power === "skylift") return `!K:${O(t.from)}<>${O(t.to)}`;
	if (t.power === "firewall") return "!P";
	if (t.power === "firewallb") return `!E:${O(t.from)}<>${O(t.to)}`;
	if (t.power === "quake" || t.power === "quakeb") return `${t.power === "quake" ? "!Q" : "!U"}:${O(t.from)}`;
	if (t.power === "rescue") return `!D:${O(t.from)}`;
	if (t.power === "growth") return "!G";
	if (t.power === "growthb") return "!G+";
	let i;
	return i = t.shove ? `${r}${O(t.from)}>${O(t.shove.from)}-${O(t.shove.to)}` : t.swap ? `${r}${O(t.from)}<>${O(t.to)}` : (n === 14 || t.power === "control") && t.captures.length === 1 && t.to !== t.captures[0] && (n === 14 || t.to !== t.from) ? `${r}${O(t.from)}x${O(t.captures[0])}-${O(t.to)}` : t.to === t.from ? `${r}${O(t.from)}*${O(t.captures[0])}` : t.captures.length > 1 ? `${r}${O(t.from)}${t.captures.map((e) => "x" + O(e)).join("")}` : `${r}${O(t.from)}${t.captures.length ? "x" : "-"}${O(t.to)}`, t.promo && (i += "=" + b[t.promo]), t.power === "strike" ? i += "!" : t.power === "haste" ? i += "!H" : t.power === "march" ? i += "!M" : t.power === "leap" ? i += "!L" : t.power === "mimic" ? i += "!X" : t.power === "vault" ? i += "!V" : t.power === "rage" ? i += "!A" : t.power === "rageb" ? i += "!B" : t.power === "rally" ? i += "!J" : t.power === "burn" ? i += "!N" : t.power === "firestarter" ? i += "!T" : t.power === "control" && (i += "!O"), i;
}
function Or(e, t, n) {
	let r, i, a = /^(.+)!M(!Y|!Z)?$/.exec(t);
	if (a) {
		let t = n.find((t) => Tr(e, t) === a[1]);
		return t ? Cn(e, t, a[2] === "!Y" ? "mirror" : a[2] === "!Z" ? "mirrorb" : void 0) : null;
	}
	if (t.endsWith("!!Y")) r = t.slice(0, -3), i = "mirror";
	else if (t.endsWith("!!Z")) r = t.slice(0, -3), i = "mirrorb";
	else if (t.endsWith("!") && !t.startsWith("!")) r = t.slice(0, -1);
	else return null;
	let o = n.find((t) => Tr(e, t) === r);
	return o ? hn(e, o, i) : null;
}
//#endregion
//#region src/rules/repetition.ts
var kr = 2611923443488327891n;
function Ar() {
	kr = BigInt.asUintN(64, kr + 11400714819323198485n);
	let e = BigInt.asUintN(64, (kr ^ kr >> 30n) * 13787848793156543929n);
	return e = BigInt.asUintN(64, (e ^ e >> 27n) * 10723151780598845931n), e ^ e >> 31n;
}
var jr = /* @__PURE__ */ new Uint32Array(16388), Mr = jr.length - 4;
for (let e = 256; e < jr.length; e += 2) {
	let t = Ar();
	jr[e] = Number(t & 4294967295n), jr[e + 1] = Number(t >> 32n);
}
function Nr(e, t, n) {
	e[t] ^= jr[n], e[t + 1] ^= jr[n + 1], e[t + 2] ^= jr[n + 2], e[t + 3] ^= jr[n + 3];
}
function Pr(e, t, n) {
	n.fill(0, 0, 4);
	for (let t = 0; t < 64; t++) e[t] && Nr(n, 0, (e[t] * 64 + t) * 4);
	t === 1 && Nr(n, 0, Mr);
}
var Fr = (e, t, n, r, i, a, o) => e | t + 1 << 4 | n + 1 << 11 | Number(r) << 18 | i << 19 | a << 21 | o << 23, Ir = 8, Lr = (e) => e ? nr.indexOf(e) + 1 : 0;
function Rr(e, t, n, r, i, a) {
	e[Ir + t * 2] = n < 0 ? 0 : n + 1 + 64 * Number(i) + 128 * Number(a), e[Ir + t * 2 + 1] = n < 0 ? 0 : r;
}
function zr(e, t, n, r, i, a, o) {
	e[t] = L(t).length || De(t) > 0 ? n : 0, e[2 + t] = r, e[4 + t] = i, e[6 + t] = ze() ? Lr(a) : 0;
	let s = o && Re(t);
	for (let n = 0; n < 16; n++) {
		let r = t * 16 + n;
		e[12 + r] = s && n && Ke(n) ? o[r] ?? 0 : 0;
	}
}
var Br = (e) => e === "Growth" || e === "GrowthB";
function Vr(e, t, n, r, i, a, o) {
	let s = 0;
	for (let c = 0; c < 2; c++) {
		let l = c, u = l ? t : e, d = l ? r : n, f = l ? i : a;
		if (!L(l).length) {
			let e = F(l);
			e && Pe(l, u) && (s = Math.max(s, K.fromMove[e] ?? 0));
			continue;
		}
		let p = Oe(l, d), m = d < K.piles[l].length && p < 8, h;
		for (let e = 0; e < p; e++) {
			if (u & 1 << e) continue;
			let t = R(l, e);
			s = Math.max(s, K.fromMove[t] ?? 0), t === "Mirror" && f && (s = Math.max(s, K.fromMove[f] ?? 0)), Br(t) && (h = t);
		}
		if (s === o) return s;
		if (m) for (let c = 0; c < p; c++) {
			if (u & 1 << c) continue;
			let d = R(l, c), p = d === "Mirror" ? f : d === "MirrorB" ? h : d;
			if (!Br(p)) continue;
			let m = !0;
			for (let e = 0; e < c; e++) !(u & 1 << e) && R(l, e) === d && (m = !1);
			if (!m) continue;
			let g = u | 1 << c;
			if (s = Math.max(s, l ? Vr(e, g, n, r + 1, i, p, o) : Vr(g, t, n + 1, r, p, a, o)), s === o) return s;
		}
	}
	return s;
}
function Hr(e) {
	let t = 0;
	for (let e in K.fromMove) t = Math.max(t, K.fromMove[e] ?? 0);
	return t && Vr(e[0], e[1], e[2], e[3], nr[e[6] - 1], nr[e[7] - 1], t);
}
function Ur(e, t, n, r, i, a) {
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
function Wr(e) {
	let t = /* @__PURE__ */ new Uint32Array(4), n = /* @__PURE__ */ new Float64Array(44);
	Pr(e.board, e.turn, t);
	for (let t = 0; t < 2; t++) {
		let r = t, i = e.marks?.[r];
		zr(n, r, e.used?.[r] ?? 0, e.drawn?.[r] ?? 0, e.waiting?.[r] ?? 0, e.last?.[r], e.lost), Rr(n, r, i?.sq ?? -1, i?.left ?? 1, !!i?.ward, !!i?.all);
	}
	let r = I(e), i = K.secondPlayerDoubleFirstTurn && r === 1 ? e.doubled ? 2 : 1 : 0;
	return Ur(t, 0, Fr(e.castle ?? 0, Xi(e), e.haste ?? -1, !!e.free, e.rage ?? 0, i, e.turn), Math.max(0, Hr(n) - r), n, e.board);
}
//#endregion
//#region src/rules/position-key.ts
var Gr = 2654435769, Kr = () => (Gr ^= Gr << 13, Gr ^= Gr >>> 17, Gr ^= Gr << 5, Gr >>> 0), qr = 1779033703, Jr = () => {
	Kr();
	let e = qr = qr + 1831565813 | 0;
	return e = Math.imul(e ^ e >>> 15, 1 | e), e = e + Math.imul(e ^ e >>> 7, 61 | e) ^ e, (e ^ e >>> 14) >>> 0 & 1048575;
}, Yr = 16, Xr = /* @__PURE__ */ new Int32Array(4096), Zr = /* @__PURE__ */ new Int32Array(4096), Qr = (e, t, n) => {
	let r = (e * 2 + t) * Yr + n << 6;
	for (let e = r; e < r + 64; e++) Xr[e] = Kr() | 0, Zr[e] = Jr();
};
for (let e = 0; e < 2; e++) for (let t = 0; t < 12; t++) Qr(0, e, t);
var $r = Kr() | 0, ei = Jr();
for (let e = 0; e < 2; e++) for (let t = 0; t < 12; t++) Qr(1, e, t);
for (let e = 0; e < 2; e++) for (let t = 0; t < 2; t++) for (let n = 12; n < Yr; n++) Qr(e, t, n);
var ti = (e, t) => ((e & 32 ? 2 : 0) + w(e)) * Yr + C(e) << 6 | t, ni = (e, t) => t * 4294967296 + (e >>> 0);
function ri(e, t, n) {
	let r = 0, i = 0;
	for (let t = 0; t < 64; t++) {
		let n = e[t];
		if (!n) continue;
		let a = ti(n, t);
		r ^= Xr[a], i ^= Zr[a];
	}
	t && (r ^= $r, i ^= ei), n[0] = r, n[1] = i;
}
var q = (e) => {
	let t = new Int32Array(e), n = new Int32Array(e);
	for (let r = 0; r < e; r++) t[r] = Kr() | 0, n[r] = Jr();
	return [t, n];
}, [ii, ai] = q(128), [oi, si] = q(64), [ci, li] = q(16), [ui, di] = q(128), [fi, pi] = q(4), [mi, hi] = q(1), [gi, _i] = q(2), [vi, yi] = q(4), [bi, xi] = q(8), Si = (e, t) => e * 4 + Math.min(t, 3), Ci = (e, t) => e * 8 + Math.min(t, 7), wi = (e, t) => e * 4 + Math.min(t, 3), [Ti, Ei] = q(2), [Di, Oi] = q(2), [ki, Ai] = q(64), [ji, Mi] = q(16), Ni = (e, t) => e * 8 + Math.min(t, 7), [Pi, Fi] = q(1), Ii = Int32Array.of(...Di, ...Pi), Li = Int32Array.of(...Oi, ...Fi), [Ri, zi] = q(64), Bi = Int32Array.of(...ki, ...Ri), Vi = Int32Array.of(...Ai, ...zi), Hi = (e, t) => t < 32 ? e * 32 + t : 64 + e * 32 + (t - 32), [Ui, Wi] = q(4), [Gi, Ki] = q(8), [qi, Ji] = q(1), Yi = /* @__PURE__ */ new Int32Array(2);
function Xi(e) {
	let t = e.ep;
	return t === void 0 || e.haste !== void 0 ? -1 : mn(e, "captures").some((n) => n.to === t && C(e.board[n.from]) === 1 && n.captures.length === 1 && n.captures[0] !== t) ? t : -1;
}
function Zi(e, t = Yi) {
	ri(e.board, e.turn, t);
	let n = t[0], r = t[1];
	for (let t = 0; t < 2; t++) {
		let i = e.used?.[t] ?? 0;
		if (L(t).length) for (let e = 0; e < 8; e++) i >> e & 1 && (n ^= ci[t * 8 + e], r ^= li[t * 8 + e]);
		else if (i > 0 && De(t) > 0) {
			let e = Ci(t, i);
			n ^= ci[e], r ^= li[e];
		}
		if (e.lost && Re(t)) for (let i = 1; i < 16; i++) {
			let a = e.lost[t * 16 + i];
			if (a > 0) {
				let e = wi(t * 16 + i, a);
				n ^= ui[e], r ^= di[e];
			}
		}
		let a = e.waiting?.[t] ?? 0;
		if (a > 0) {
			let e = Si(t, a);
			n ^= bi[e], r ^= xi[e];
		}
		let o = e.last?.[t];
		if (o && ze()) {
			let e = Hi(t, nr.indexOf(o));
			n ^= Bi[e], r ^= Vi[e];
		}
		let s = e.drawn?.[t] ?? 0;
		if (s > 0) {
			let e = Ni(t, s);
			n ^= ji[e], r ^= Mi[e];
		}
	}
	for (let t = 0; t < 2; t++) {
		let i = e.marks?.[t];
		if (!i) continue;
		let a = t * 64 + i.sq, o = i.left ?? 1;
		n ^= ii[a], r ^= ai[a], o !== 1 && (n ^= t ? vi[o] : fi[o], r ^= t ? yi[o] : pi[o]), i.ward && (n ^= gi[t], r ^= _i[t]), i.all && (n ^= Ti[t], r ^= Ei[t]);
	}
	e.free && (n ^= mi[0], r ^= hi[0]), e.haste !== void 0 && (n ^= oi[e.haste], r ^= si[e.haste]), e.rage && (n ^= Ii[e.rage - 1], r ^= Li[e.rage - 1]);
	for (let t = 0; t < 4; t++) (e.castle ?? 0) & 1 << t && (n ^= Ui[t], r ^= Wi[t]);
	Ct(e) && (n ^= qi[0], r ^= Ji[0]);
	let i = Xi(e);
	return i >= 0 && (n ^= Gi[i & 7], r ^= Ki[i & 7]), t[0] = n, t[1] = r, ni(n, r);
}
//#endregion
//#region src/game-rules.ts
function Qi(e) {
	if (e && typeof e == "object") {
		for (let t of Object.values(e)) Qi(t);
		Object.freeze(e);
	}
	return e;
}
var $i = class {
	rules;
	constructor(e = G) {
		let t = { ...K };
		try {
			this.rules = Qi(structuredClone(dr(structuredClone(e))));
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
		return this.#e(() => yr(t));
	}
	fromFen(e) {
		return this.#e(() => wr(e));
	}
	randomBackRank(e, t) {
		return hr(e, t, this.rules);
	}
	repetitionIdentity(e) {
		return this.#e(() => Wr(e));
	}
	positionKey(e) {
		return this.#e(() => Zi(e));
	}
	legalMoves(e) {
		return this.#e(() => mn(e));
	}
	pseudoMoves(e, t = "all") {
		return this.#e(() => pn(e, t));
	}
	inCheck(e) {
		return this.#e(() => Nt(e));
	}
	status(e, t) {
		return this.#e(() => xn(e, t));
	}
	makeMove(e, t) {
		return this.#e(() => St(e, t));
	}
	toLan(e, t) {
		return Tr(e, t);
	}
	legacyStrikeForLan(e, t, n) {
		return this.#e(() => Or(e, t, n));
	}
	genPiece(e, t, n, r) {
		return this.#e(() => gt(e, t, n, r));
	}
	designedMoves(e, t, n, r, i) {
		return this.#e(() => {
			let a = [];
			return jn(e, t, "all", a, n, i, r), a;
		});
	}
	nameOf(...e) {
		return this.#e(() => ie(...e));
	}
	theName(...e) {
		return this.#e(() => ae(...e));
	}
	aName(...e) {
		return this.#e(() => oe(...e));
	}
	playedDesign() {
		return this.#e(() => {
			let e = ur();
			return e ? Qi(structuredClone(e)) : null;
		});
	}
	markKind(...e) {
		return this.#e(() => Le(...e));
	}
}, ea = class {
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
		this.owned = new $i(t), this.newGame(e);
	}
	newGame(e, t) {
		let n = t ? new $i(t) : this.owned, r = e ?? n.randomBackRank(), i = n.startPosition(r);
		this.owned = n, this.lifetime = {}, this.backRank = r, this.pos = i, this.history = [], this.seen.clear(), this.cache = null, this.update();
	}
	load(e) {
		this.lifetime = {}, this.backRank = "", this.pos = e, this.history = [], this.seen.clear(), this.cache = null, this.update();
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
}, ta = { on: "always" }, na = (e) => {
	if (e && typeof e == "object" && !Object.isFrozen(e)) {
		Object.freeze(e);
		for (let t of Object.values(e)) na(t);
	}
	return e;
}, J = (e) => {
	let t = Hn.find((t) => t.key === e);
	if (!t) throw Error(`registry: no Workshop preset "${e}"`);
	return Object.freeze({
		squares: na(t.squares),
		lines: na(t.lines),
		rules: na(t.rules)
	});
}, ra = (e, t, n = []) => Object.freeze({
	squares: na(e),
	lines: Object.freeze([...t]),
	rules: na(n)
}), ia = (e) => `ui/icons/${e}.svg`, aa = (e) => `ui/pieces/${e}-w.webp`, oa = (e) => e[0].toUpperCase() + e.slice(1), Y = (e) => Object.freeze({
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
		label: oa(e.name),
		icon: e.drawn ? ia(e.name) : null,
		art: e.drawn && e.type !== 6 ? aa(e.name) : null,
		body: e.body
	}),
	canon: Object.freeze({
		hashSlot: e.type,
		...e.canon
	}),
	eval: Object.freeze({ ...e.eval })
}), sa = ["leapUses"], X = ["capitalSanctuary", "capitalNoCapture"];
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
			...sa,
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
		ruleKeys: [...sa, ...X],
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
		ruleKeys: [...sa, ...X],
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
		atoms: ra(zn("both"), []),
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
		atoms: ra([], Pn, [{
			when: ta,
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
		atoms: ra(Bn(), []),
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
		atoms: ra(zn("both"), [], [{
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
var ca = [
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
Object.freeze(ca.map(([e, t, n, r]) => Object.freeze({
	id: e,
	label: t,
	powers: Object.freeze([n, r]),
	plainSide: e === "Spirit" ? 0 : e === "Shadow" ? 1 : null,
	art: `ui/pieces/king-${e.toLowerCase()}-w.webp`
})));
var la = [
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
		[],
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
	let s = ca.find((t) => t[2] === e || t[3] === e);
	return Object.freeze({
		id: e,
		king: s[0],
		slot: s[2] === e ? 0 : 1,
		name: t,
		moveTag: n,
		usesRule: r,
		tier1: i,
		alwaysOn: la.includes(e),
		balanced: Object.freeze(a),
		ruleKeys: Object.freeze(o)
	});
}));
var ua = [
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
], da = [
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
], fa = [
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
		"Sky Lift",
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
], pa = [
	"Freeze",
	"IceWall",
	"Strike",
	"Haste",
	"Flight",
	"Sacrifice",
	"March",
	"Leap"
];
Object.freeze(fa.map(([e, t, n, r], i) => {
	let a = da.indexOf(e), o = a >= 0;
	return Object.freeze({
		id: e,
		name: t,
		kind: pa.includes(e) ? "power" : "card",
		moveTags: Object.freeze(n),
		hashSlot: i,
		dealOrder: o ? a : null,
		fairBand: ua.includes(e),
		released: o,
		lab: !o,
		art: o ? `ui/cards/${e.toLowerCase()}.webp` : null,
		fixtureId: o ? `card-${e.toLowerCase()}` : null,
		parent: r
	});
}));
//#endregion
//#region src/rules/game-config.ts
var ma = Object.freeze({
	...sr,
	archerShots: "far2",
	guardNextToKing: !0
}), ha = Object.freeze({
	pool: fr,
	classicArmy: pr,
	chessPool: "QRRBBNN",
	newTypes: "ALGMSO",
	handSize: 4,
	fairBand: ua,
	releasedDeal: da,
	alwaysOn: la,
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
	baseRules: sr,
	labRules: ma
}), ga = Object.freeze({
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
			...ma
		}),
		search: Object.freeze({
			depth: 3,
			timeMs: null
		})
	})
}), _a = (e, t) => t && e.length > 4 ? e.filter((e) => e !== "March") : e, va = (e) => e === "powers" || e === "both", ya = (e) => e === "cards" || e === "both", ba = (e, t) => e ? t ? "both" : "powers" : t ? "cards" : "pieces", xa = (e) => e === "2017" ? ar : e === "2021" ? or : void 0, Sa = la;
function Ca(e) {
	let t = ga[e], n = (e) => t.marchOut === "march-king" ? !!e.kings?.some((e) => e?.power === "March") : t.marchOut === "powers" && !!e.powers, r = (e, t) => _a(e, n(t)), i = (e, t, n) => mr([...r(e, t)], n);
	return Object.freeze({
		surface: e,
		profile: t,
		canon: ha,
		modeOf: ba,
		hasPowers: va,
		hasCards: ya,
		rules: (e, t, n) => e === "pieces" ? {
			kings: [null, null],
			hands: [[], []]
		} : {
			...sr,
			kings: va(e) ? t : [null, null],
			hands: ya(e) ? n : [[], []]
		},
		baseRules: (e, t, n, r = {}) => ({
			...r.defaults ? G : {},
			...e?.some(Boolean) || t?.length ? sr : {},
			...xa(n),
			...e ? { kings: e } : {},
			...r.classic ? { classicChess: !0 } : {},
			hands: [t ?? [], t ?? []]
		}),
		kingChoices: (e) => va(e) ? Object.entries(er).flatMap(([t, n]) => n.filter((t) => !ya(e) || Sa.includes(t)).map((e) => ({
			king: t,
			power: e
		}))) : [],
		marchEligible: n,
		dealPool: r,
		dealOrder: i,
		dealHand: (e, t, n) => i(e, t, n).slice(0, ha.handSize),
		drawArmy: (e, n = ha.pool, r = t.armyRules) => t.twoNewTypes ? _r(e, n, r) : hr(e, n, r),
		seatKing: (e) => ({ ...ha.seatKings[e] })
	});
}
var wa = /* @__PURE__ */ new Map();
function Ta(e) {
	let t = wa.get(e);
	return t || wa.set(e, t = Ca(e)), t;
}
//#endregion
//#region src/match/worker.ts
t("sha256");
var Ea = "sha256:285e1a1e8203d0c1c4c7cf0a97f922510dc4ae11ea530daad98333dacca2d683", Da = 1e3, Oa = 8e6, ka = Ta("match"), Aa = ka.profile.levels, Z, Q, ja = !1, Ma = !1;
function Na(e, t) {
	if (!e || typeof e != "object" || Array.isArray(e) || Object.keys(e).some((e) => !t.includes(e))) throw Error("Malformed input");
	return e;
}
function $(e) {
	return Number.isSafeInteger(e) && e >= 0;
}
function Pa(e) {
	if (typeof e != "string" || e.length > 4096) throw Error("Malformed FEN");
	let t = e.split(" "), n = t[0].split("/");
	if (t.length < 6 || t.length > 7 || !["w", "b"].includes(t[1]) || !(K.classicChess ? /^(-|K?Q?k?q?)$/.test(t[2]) && /^(-|[a-h][36])$/.test(t[3]) : t[2] === "-" && t[3] === "-") || !/^\d+$/.test(t[4]) || !/^[1-9]\d*$/.test(t[5]) || n.length !== 8 || n.some((e) => !/^[1-8PNBRQKALGMSOCVTHpnbrqkalgmsocvth]+$/.test(e) || [...e].reduce((e, t) => e + (/\d/.test(t) ? +t : 1), 0) !== 8) || (t[0].match(/K/g) ?? []).length !== 1 || (t[0].match(/k/g) ?? []).length !== 1) throw Error("Malformed FEN");
	if (t[6] && t[6].split("/").some((e) => !/^(p(?:0|[1-9]\d*)|[ugd]\d+\.\d+|m[a-h][1-8][wb][ia]?\d*|f|h[a-h][1-8][rto]?|l[PNBRQKALGMSOCVTpnbrqkalgmsocvt]*|y[A-Za-z]*\.[A-Za-z]*)$/.test(e))) throw Error("Unsupported or malformed power state");
	let r = wr(e);
	if ([
		...r.used ?? [],
		...r.waiting ?? [],
		...r.lost ?? [],
		...r.drawn ?? []
	].some((e) => !$(e) || e > 1e4) || r.marks?.some((e) => e && (!$(e.sq) || e.sq > 63 || e.left !== void 0 && (!$(e.left) || e.left > 2))) || r.haste !== void 0 && (!$(r.haste) || r.haste > 63)) throw Error("Malformed power state");
	if (!$(r.halfmove) || !$(r.ply) || !$(I(r)) || br(r) !== e) throw Error("Noncanonical FEN");
	return r;
}
function Fa(e) {
	let t = Na(e, [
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
	if (t.hand !== void 0 && (!Array.isArray(t.hand) || t.hand.length > 8 || new Set(t.hand).size !== t.hand.length || [...t.hand].some((e) => !nr.includes(e)))) throw Error("Malformed hand");
	if (t.kings !== void 0 && (typeof t.kings != "string" || t.kings.length > 100 || t.kings.split(",").length !== 2 || t.kings.split(",").some((e) => e !== "none" && !ir(`${e},none`)[0]))) throw Error("Malformed kings");
	let n = t.kings === void 0 ? void 0 : ir(t.kings);
	try {
		dr(structuredClone(ka.baseRules(n, t.hand, t.preset, { classic: t.classic })));
	} catch (e) {
		throw Error(`Malformed setup: ${e.message}`);
	}
	if (K.piles.some((e) => e.length)) throw Error("Private card data unsupported");
	Z = new ea(t.backRank ?? "RNBQKBNR", K), t.fen !== void 0 && Z.load(Pa(t.fen)), Q = {
		schema: "kingdown-local-match/1",
		engine: Ea,
		setup: structuredClone(t),
		initialFen: br(Z.pos),
		rules: structuredClone(K),
		revision: 0,
		commands: []
	};
}
function Ia() {
	if (!Z || !Ma) throw Error("Match not initialized");
	let { piles: e, ...t } = K, n = Z.status === "playing" ? Z.legal.map((e) => ({
		lan: Tr(Z.pos, e),
		move: e
	})) : [];
	return {
		rules: structuredClone(t),
		moves: structuredClone(n),
		revision: Q.revision,
		fen: br(Z.pos),
		ply: Z.pos.ply,
		turn: Z.pos.turn,
		moveNumber: I(Z.pos),
		status: Z.status,
		inCheck: Z.inCheck,
		legal: n.map((e) => e.lan),
		history: Z.history.map((e) => e.lan)
	};
}
function La(e) {
	if (!Z || !Ma) throw Error("Match not initialized");
	if (Z.status !== "playing") throw Error("Match terminal");
	let t = Na(e, [
		"level",
		"maxTimeMs",
		"maxDepth"
	]), n = t.level;
	if (n !== void 0 && !Aa.includes(n)) throw Error("Malformed level");
	let r = t.maxTimeMs === void 0 ? 250 : t.maxTimeMs, i = t.maxDepth === void 0 ? n ? void 0 : 4 : t.maxDepth;
	if (!$(r) || r < 1 || r > 5e3 || i !== void 0 && (!$(i) || i < 1 || i > 8)) throw Error("Malformed search bounds");
	return {
		kind: "runtime-search",
		engine: Ea,
		revision: Q.revision,
		rules: structuredClone(K),
		pos: structuredClone(Z.pos),
		history: Z.history.map((e) => Zi(e.pos)),
		historyIds: Z.history.map((e) => Z.context.repetitionIdentity(e.pos)),
		ply: Z.history.length,
		legal: Z.legal.map((e) => Tr(Z.pos, e)),
		options: structuredClone(t)
	};
}
function Ra(e) {
	let t = Na(e, [
		"id",
		"expectedRevision",
		"lan"
	]);
	if (typeof t.id != "string" || !t.id.length || t.id.length > 200 || typeof t.lan != "string" || !t.lan.length || t.lan.length > 1024 || !$(t.expectedRevision)) throw Error("Malformed command");
	return t;
}
function za(e) {
	if (!Z || !Ma) throw Error("Match not initialized");
	let t = Ra(e), n = Q.commands.find((e) => e.id === t.id);
	if (n) {
		if (n.lan !== t.lan || n.expectedRevision !== t.expectedRevision) throw Error("Command ID conflict");
		return Ia();
	}
	if (t.expectedRevision !== Q.revision) throw Error("Stale revision");
	if (Z.status !== "playing") throw Error("Match terminal");
	if (Q.commands.length >= Da) throw Error("Match history limit reached");
	let r = Z.legal.filter((e) => Tr(Z.pos, e) === t.lan);
	if (r.length !== 1) throw Error("Illegal or ambiguous move");
	return Z.play(r[0]), Q.revision++, Q.commands.push({
		...t,
		fen: br(Z.pos),
		ply: Z.pos.ply,
		status: Z.status
	}), Ia();
}
function Ba(e) {
	if (typeof e != "string" || e.length > Oa) throw Error("Malformed save");
	let t = Na(JSON.parse(e), [
		"schema",
		"engine",
		"setup",
		"initialFen",
		"rules",
		"revision",
		"commands"
	]);
	if (t.schema !== "kingdown-local-match/1" || t.engine !== Ea) throw Object.assign(/* @__PURE__ */ Error("Incompatible save"), { code: "MATCH_INCOMPATIBLE" });
	if (!$(t.revision) || !Array.isArray(t.commands) || t.commands.length > Da || t.commands.length !== t.revision) throw Error("Malformed history");
	if (Fa(t.setup), t.initialFen !== Q.initialFen || JSON.stringify(t.rules) !== JSON.stringify(Q.rules)) throw Error("Incompatible setup or rules");
	Ma = !0;
	for (let e of t.commands) {
		let t = Na(e, [
			"id",
			"expectedRevision",
			"lan",
			"fen",
			"ply",
			"status"
		]);
		if (t.expectedRevision !== Q.revision) throw Error("Invalid replay revision");
		let n = Q.revision, r = za({
			id: t.id,
			expectedRevision: t.expectedRevision,
			lan: t.lan
		});
		if (Q.revision !== n + 1 || r.fen !== t.fen || r.ply !== t.ply || r.status !== t.status) throw Error("Invalid replay");
	}
}
e.on("message", ({ id: t, op: n, input: r }) => {
	let i = Ma;
	try {
		if (ja) throw Error("Match initialization failed");
		if ((n === "create" || n === "load") && Z) throw Error("Already initialized");
		let i;
		switch (n) {
			case "create":
				Fa(r);
				break;
			case "load":
				Ba(r);
				break;
			case "snapshot":
				i = Ia();
				break;
			case "chooseMove":
				i = La(r);
				break;
			case "apply":
				i = za(r);
				break;
			case "save":
				Ia(), i = JSON.stringify(Q);
				break;
			default: throw Error("Unknown operation");
		}
		(n === "create" || n === "load") && (Ma = !0), e.postMessage({
			id: t,
			value: i
		});
	} catch (r) {
		(n === "create" || n === "load") && !i && (ja = !0, Ma = !1, Z = void 0), e.postMessage({
			id: t,
			error: r.message,
			code: r.code
		});
	}
});
//#endregion
export {};
