const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDb } = require("../../gacha/db.js");
const { getGame, listGames } = require("../../gacha/games/index.js");

const CHAR_BANNER_1 = {
	id: "char_1",
	type: "character_event",
	name: "Banner One",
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
			id: "bennett",
			name: "Bennett",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
	],
};

const CHAR_BANNER_2 = {
	id: "char_2",
	type: "character_event",
	name: "Banner Two",
	featured5: [
		{
			id: "baizhu",
			name: "Baizhu",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	featured4: [
		{
			id: "bennett",
			name: "Bennett",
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
	],
	featured4: [
		{ id: "rust", name: "Rust", type: "weapon", rarity: 4, iconUrl: null },
	],
};

const POOL = {
	standard5Chars: [
		{
			id: "diluc",
			name: "Diluc",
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
	],
	standard4Chars: [
		{
			id: "fischl",
			name: "Fischl",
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

describe("gacha/games registry", () => {
	it("registers genshin, hsr, zzz, and arknights adapters with required interface methods", () => {
		const games = listGames();
		assert.deepEqual(games, [
			{ id: "genshin", displayName: "Genshin Impact" },
			{ id: "hsr", displayName: "Honkai: Star Rail" },
			{ id: "zzz", displayName: "Zenless Zone Zero" },
			{ id: "arknights", displayName: "Arknights" },
		]);

		const genshin = getGame("genshin");
		assert.ok(genshin);
		assert.equal(typeof genshin.getActiveBanners, "function");
		assert.equal(typeof genshin.rollBatch, "function");
		assert.equal(typeof genshin.getPityPools, "function");
		assert.equal(typeof genshin.getLeaderboardMetrics, "function");
		assert.equal(typeof genshin.getPalette, "function");
		assert.equal(getGame("unknown"), null);
	});

	it("shares pity across the two character banners and isolates weapon banner pity", async () => {
		const db = createDb(":memory:");
		const genshin = getGame("genshin");
		try {
			const always3Rng = () => 0.99;

			const first = await genshin.rollBatch({
				userId: "u1",
				guildId: "g1",
				banner: CHAR_BANNER_1,
				count: 10,
				db,
				pool: POOL,
				rng: always3Rng,
			});
			assert.equal(first.pityBefore.pity5, 0);
			assert.equal(first.pityAfter.pity5, 10);
			assert.equal(first.sortedResults.length, 10);

			const second = await genshin.rollBatch({
				userId: "u1",
				guildId: "g1",
				banner: CHAR_BANNER_2,
				count: 10,
				db,
				pool: POOL,
				rng: always3Rng,
			});
			assert.equal(second.pityBefore.pity5, 10);
			assert.equal(second.pityAfter.pity5, 20);

			const weap = await genshin.rollBatch({
				userId: "u1",
				guildId: "g1",
				banner: WEAPON_BANNER,
				count: 10,
				db,
				pool: POOL,
				rng: always3Rng,
			});
			assert.equal(weap.pityBefore.pity5, 0);
			assert.equal(weap.pityAfter.pity5, 10);
		} finally {
			db.close();
		}
	});
});
