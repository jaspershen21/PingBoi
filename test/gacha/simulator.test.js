const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
	getFiveStarRate,
	getFourStarRate,
	rollSingle,
	rollBatchState,
	sortPullResults,
} = require("../../gacha/games/genshin/simulator.js");

function mulberry32(seed) {
	let a = seed >>> 0;
	return function next() {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function sequenceRng(values) {
	let idx = 0;
	return () => {
		const v = values[idx % values.length];
		idx += 1;
		return v;
	};
}

const POOL = {
	standard5Chars: [
		{
			id: "diluc",
			name: "Diluc",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
		{
			id: "jean",
			name: "Jean",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard5Weapons: [
		{
			id: "skyward_blade",
			name: "Skyward Blade",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
		{
			id: "amos_bow",
			name: "Amos' Bow",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard4Chars: [
		{
			id: "bennett",
			name: "Bennett",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
	],
	standard4Weapons: [
		{
			id: "fav_sword",
			name: "Favonius Sword",
			type: "weapon",
			rarity: 4,
			iconUrl: null,
		},
	],
	weapons3: [
		{
			id: "cool_steel",
			name: "Cool Steel",
			type: "weapon",
			rarity: 3,
			iconUrl: null,
		},
	],
};

const CHAR_BANNER = {
	id: "char_1",
	type: "character_event",
	name: "Character Wish",
	featured5: [
		{
			id: "furina",
			name: "Furina",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	featured4: [
		{
			id: "charlotte",
			name: "Charlotte",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
		{
			id: "collei",
			name: "Collei",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
		{
			id: "beidou",
			name: "Beidou",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
	],
};

const WEAPON_BANNER = {
	id: "weap_1",
	type: "weapon_event",
	name: "Epitome Invocation",
	featured5: [
		{
			id: "splendor",
			name: "Splendor of Tranquil Waters",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
		{
			id: "jadefall",
			name: "Jadefall's Splendor",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
	],
	featured4: [
		{
			id: "rust",
			name: "Rust",
			type: "weapon",
			rarity: 4,
			iconUrl: null,
		},
	],
};

describe("genshin/simulator", () => {
	it("computes exact character and weapon soft/hard pity curves", () => {
		assert.equal(getFiveStarRate("character_event", 1), 0.006);
		assert.equal(getFiveStarRate("character_event", 73), 0.006);
		assert.ok(
			Math.abs(getFiveStarRate("character_event", 74) - 0.066) < 1e-9
		);
		assert.equal(getFiveStarRate("character_event", 90), 1);

		assert.equal(getFiveStarRate("weapon_event", 1), 0.007);
		assert.equal(getFiveStarRate("weapon_event", 62), 0.007);
		assert.ok(Math.abs(getFiveStarRate("weapon_event", 63) - 0.077) < 1e-9);
		assert.equal(getFiveStarRate("weapon_event", 80), 1);

		assert.equal(getFourStarRate("character_event", 8), 0.051);
		assert.ok(
			Math.abs(getFourStarRate("character_event", 9) - 0.561) < 1e-9
		);
		assert.equal(getFourStarRate("character_event", 10), 1);

		assert.equal(getFourStarRate("weapon_event", 7), 0.06);
		assert.ok(Math.abs(getFourStarRate("weapon_event", 8) - 0.66) < 1e-9);
		assert.equal(getFourStarRate("weapon_event", 9), 1);
	});

	it("rolls over 4-star guarantee when a 5-star hits on pull 10", () => {
		const startState = {
			pity5: 89,
			pity4: 9,
			guaranteed5: true,
			guaranteed4: false,
			specialCounter: 0,
		};

		const first = rollSingle(
			CHAR_BANNER,
			POOL,
			startState,
			sequenceRng([0.99, 0.1])
		);
		assert.equal(first.result.rarity, 5);
		assert.equal(first.result.pityCount, 90);
		assert.equal(first.result.fourStarPity, 10);
		assert.equal(first.nextState.pity5, 0);
		assert.equal(first.nextState.pity4, 10);

		const second = rollSingle(
			CHAR_BANNER,
			POOL,
			first.nextState,
			sequenceRng([0.99, 0.99, 0.1, 0.0])
		);
		assert.equal(second.result.rarity, 4);
		assert.equal(second.result.fourStarPity, 11);
		assert.equal(second.nextState.pity4, 0);
	});

	it("leaves specialCounter unchanged on guaranteed 5-star win", () => {
		const { result, nextState } = rollSingle(
			CHAR_BANNER,
			POOL,
			{
				pity5: 89,
				pity4: 0,
				guaranteed5: true,
				guaranteed4: false,
				specialCounter: 2,
			},
			sequenceRng([0.0])
		);
		assert.equal(result.rarity, 5);
		assert.equal(result.isFeatured, true);
		assert.equal(result.wasGuaranteed, true);
		assert.equal(result.wasSpecialWin, false);
		assert.equal(nextState.guaranteed5, false);
		assert.equal(nextState.specialCounter, 2);
	});

	it("decrements specialCounter on natural 50/50 win clamped at 0", () => {
		const winFromTwo = rollSingle(
			CHAR_BANNER,
			POOL,
			{
				pity5: 89,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 2,
			},
			sequenceRng([0.0, 0.1])
		);
		assert.equal(winFromTwo.result.isFeatured, true);
		assert.equal(winFromTwo.result.wasGuaranteed, false);
		assert.equal(winFromTwo.nextState.specialCounter, 1);

		const winFromZero = rollSingle(
			CHAR_BANNER,
			POOL,
			{
				pity5: 89,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			sequenceRng([0.0, 0.1])
		);
		assert.equal(winFromZero.nextState.specialCounter, 0);
	});

	it("triggers guaranteed Capturing Radiance on 3rd loss and resets counter to 0", () => {
		const { result, nextState } = rollSingle(
			CHAR_BANNER,
			POOL,
			{
				pity5: 89,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 3,
			},
			// 0.0 hits 5★, 0.9 loses 50/50, 0.99 would fail <1.0 unless guaranteed at 3
			sequenceRng([0.0, 0.9, 0.99])
		);
		assert.equal(result.rarity, 5);
		assert.equal(result.isFeatured, true);
		assert.equal(result.wasGuaranteed, false);
		assert.equal(result.wasSpecialWin, true);
		assert.equal(nextState.guaranteed5, false);
		assert.equal(nextState.specialCounter, 0);
	});

	it("applies weapon 75/25 split and guarantee carryover with no Epitomized Path", () => {
		const loss = rollSingle(
			WEAPON_BANNER,
			POOL,
			{
				pity5: 79,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			// 0.0 hits 5★, 0.8 loses 75/25, 0.1 picks first standard weapon
			sequenceRng([0.0, 0.8, 0.1])
		);
		assert.equal(loss.result.rarity, 5);
		assert.equal(loss.result.isFeatured, false);
		assert.equal(loss.nextState.guaranteed5, true);

		const guar = rollSingle(
			WEAPON_BANNER,
			POOL,
			loss.nextState,
			// pick second featured weapon
			sequenceRng([0.0, 0.9])
		);
		assert.equal(guar.result.rarity, 5);
		assert.equal(guar.result.isFeatured, true);
		assert.equal(guar.result.wasGuaranteed, true);
		assert.equal(guar.result.itemId, "jadefall");
		assert.equal(guar.nextState.guaranteed5, false);
	});

	it("sorts 10-pull results by rarity descending then characters before weapons", () => {
		const items = [
			{ id: "w3", rarity: 3, itemType: "weapon" },
			{ id: "w4", rarity: 4, itemType: "weapon" },
			{ id: "c4", rarity: 4, itemType: "character" },
			{ id: "w5", rarity: 5, itemType: "weapon" },
			{ id: "c5", rarity: 5, itemType: "character" },
		];
		const sorted = sortPullResults(items);
		assert.deepEqual(
			sorted.map((x) => x.id),
			["c5", "w5", "c4", "w4", "w3"]
		);
	});

	it("achieves ~55% effective featured rate on non-guaranteed character 5-stars", () => {
		const rng = mulberry32(42);
		let state = {
			pity5: 89,
			pity4: 0,
			guaranteed5: false,
			guaranteed4: false,
			specialCounter: 0,
		};
		let wins = 0;
		const trials = 100000;
		for (let i = 0; i < trials; i++) {
			const out = rollSingle(
				CHAR_BANNER,
				POOL,
				{ ...state, pity5: 89, guaranteed5: false },
				rng
			);
			if (out.result.isFeatured) wins += 1;
			state = out.nextState;
		}
		const rate = wins / trials;
		assert.ok(
			rate >= 0.53 && rate <= 0.57,
			`Expected ~0.55 effective win rate, got ${rate.toFixed(4)}`
		);
	});

	it("rolls a full batch of 10 pulls sequentially", () => {
		const batch = rollBatchState(
			CHAR_BANNER,
			POOL,
			{
				pity5: 0,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			10,
			mulberry32(99)
		);
		assert.equal(batch.results.length, 10);
		assert.ok(batch.results.some((r) => r.rarity >= 4));
	});
});
