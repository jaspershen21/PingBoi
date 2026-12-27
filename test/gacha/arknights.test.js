const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDb } = require("../../gacha/db.js");
const {
	enrichFromWiki,
	parseGachaTable,
	parseWikiBanners,
} = require("../../gacha/games/arknights/banners.js");
const {
	getSixStarRate,
	rollSingle,
} = require("../../gacha/games/arknights/simulator.js");
const { getGame, listGames } = require("../../gacha/games/index.js");
const { renderPullImage } = require("../../gacha/render.js");
const {
	buildPullResultPayload,
	buildStatsPayload,
} = require("../../gacha/ui.js");

const NOW = Date.parse("2026-12-27T18:00:00Z");

function sequenceRng(values) {
	let idx = 0;
	return () => {
		const v = values[idx % values.length];
		idx += 1;
		return v;
	};
}

const POOL = {
	chars6: [
		{
			id: "char_std6",
			name: "Exusiai",
			type: "character",
			rarity: 6,
			iconUrl: null,
		},
	],
	chars5: [
		{
			id: "char_std5",
			name: "Texas",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	chars4: [
		{
			id: "char_std4",
			name: "Myrtle",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
	],
	chars3: [
		{
			id: "char_std3",
			name: "Kroos",
			type: "character",
			rarity: 3,
			iconUrl: null,
		},
	],
	allByName: {
		tragodia: {
			id: "char_trag",
			name: "Tragodia",
			type: "character",
			rarity: 6,
			iconUrl: "https://example.com/trag.png",
		},
		tippi: {
			id: "char_tippi",
			name: "Tippi",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
		wulfenite: {
			id: "char_wulf",
			name: "Wulfenite",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
		exusiai: {
			id: "char_std6",
			name: "Exusiai",
			type: "character",
			rarity: 6,
			iconUrl: null,
		},
		texas: {
			id: "char_std5",
			name: "Texas",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	},
};

describe("arknights simulator, banners, db, and rendering", () => {
	it("computes exact 6-star soft pity (50 -> 99) curve", () => {
		assert.equal(getSixStarRate(1), 0.02);
		assert.equal(getSixStarRate(50), 0.02);
		assert.ok(Math.abs(getSixStarRate(51) - 0.04) < 1e-9);
		assert.ok(Math.abs(getSixStarRate(60) - 0.22) < 1e-9);
		assert.equal(getSixStarRate(99), 1);
	});

	it("triggers one-time first-10 5-star+ guarantee on pull 10 only", () => {
		const banner = {
			id: "ak_single_1",
			type: "standard",
			ruleType: "SINGLE",
			pityPool: "standard",
			name: "Dithyramb Unending",
			featured6: [POOL.allByName.tragodia],
			featured5: [POOL.allByName.tippi],
			featured4: [],
		};

		// Pull 10 with no prior 5★+ forces at least 5★ even when RNG rolls 3★ (0.99)
		const tenth = rollSingle(
			banner,
			POOL,
			{
				pity5: 9,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			{
				bannerPulls: 9,
				hasPulled5Plus: false,
				hasPulledFeatured6: false,
			},
			sequenceRng([0.99, 0.99, 0.0])
		);
		assert.equal(tenth.result.rarity, 5);
		assert.equal(tenth.nextBannerState.hasPulled5Plus, true);
		assert.equal(tenth.nextBannerState.bannerPulls, 10);

		// Pull 20 after already getting a 5★+ does NOT force 5★
		const twentieth = rollSingle(
			banner,
			POOL,
			{
				pity5: 19,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			{
				bannerPulls: 19,
				hasPulled5Plus: true,
				hasPulledFeatured6: false,
			},
			sequenceRng([0.99, 0.0])
		);
		assert.equal(twentieth.result.rarity, 3);
	});

	it("triggers 150-pull featured 6-star guarantee on SINGLE banner", () => {
		const banner = {
			id: "ak_single_1",
			type: "standard",
			ruleType: "SINGLE",
			pityPool: "standard",
			name: "Dithyramb Unending",
			featured6: [POOL.allByName.tragodia],
			featured5: [POOL.allByName.tippi],
			featured4: [],
		};

		// Roll 6★ (0.0) and lose normal 50/50 (0.99), but 150+ pulls without featured triggers guarantee
		const out = rollSingle(
			banner,
			POOL,
			{
				pity5: 50,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			{
				bannerPulls: 150,
				hasPulled5Plus: true,
				hasPulledFeatured6: false,
			},
			sequenceRng([0.0, 0.99, 0.0])
		);
		assert.equal(out.result.rarity, 6);
		assert.equal(out.result.isFeatured, true);
		assert.equal(out.result.wasGuaranteed, true);
		assert.equal(out.result.itemName, "Tragodia");
		assert.equal(out.nextBannerState.hasPulledFeatured6, true);
	});

	it("uses 70% featured 6-star rate on LIMITED banners", () => {
		const banner = {
			id: "ak_lim_1",
			type: "limited",
			ruleType: "LIMITED",
			pityPool: "limited:ak_lim_1",
			name: "Test Limited",
			featured6: [POOL.allByName.tragodia],
			featured5: [POOL.allByName.tippi],
			featured4: [],
		};

		// RNG 0.65 wins 70% limited rate-up (would have lost 50%)
		const out = rollSingle(
			banner,
			POOL,
			{
				pity5: 98,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			{ bannerPulls: 1, hasPulled5Plus: true, hasPulledFeatured6: false },
			sequenceRng([0.0, 0.65, 0.0])
		);
		assert.equal(out.result.rarity, 6);
		assert.equal(out.result.isFeatured, true);
	});

	it("skips Kernel and Returning pools when parsing ArknightsAssets gacha_table", () => {
		const nowSec = Math.floor(NOW / 1000);
		const table = {
			gachaPoolClient: [
				{
					gachaPoolId: "SINGLE_EN_43_0_3",
					gachaPoolName: "Dithyramb Unending",
					gachaRuleType: "SINGLE",
					openTime: nowSec - 3600,
					endTime: nowSec + 86400,
				},
				{
					gachaPoolId: "DOUBLE_EN_43_0_2",
					gachaPoolName:
						"Rare Operators useful in all kinds of stages",
					gachaRuleType: "DOUBLE",
					openTime: nowSec - 3600,
					endTime: nowSec + 86400,
				},
				{
					gachaPoolId: "CLASSIC_DOUBLE_EN_42_0_5",
					gachaPoolName: "Kernel Selection",
					gachaRuleType: "CLASSIC_DOUBLE",
					openTime: nowSec - 3600,
					endTime: nowSec + 86400,
				},
				{
					gachaPoolId: "RETURN_EN_41_0_1",
					gachaPoolName: "Returning Headhunting",
					gachaRuleType: 11,
					openTime: nowSec - 3600,
					endTime: nowSec + 86400,
				},
			],
		};

		const parsed = parseGachaTable(table, NOW);
		assert.equal(parsed.length, 2);
		assert.deepEqual(
			parsed.map((b) => b.id),
			["SINGLE_EN_43_0_3", "DOUBLE_EN_43_0_2"]
		);
		assert.equal(parsed[1].name, "Standard Selection");
	});

	it("parses wiki Headhunting/Banners wikitext and enriches featured operators", () => {
		const wikitext = `
==Standard Headhunting==
{{Banners head}}
{{Banners cell
|type = rerun
|name = Dithyramb Unending
|globalstart = 2026/12/26 04:00:00
|globalend = 2027/01/09 03:59:59
|operators = Tragodia, Tippi, Wulfenite}}
{{Banners end}}
`;
		const wikiEntries = parseWikiBanners(wikitext);
		assert.equal(wikiEntries.length, 1);
		assert.equal(wikiEntries[0].name, "Dithyramb Unending");

		const rawBanners = [
			{
				id: "SINGLE_EN_43_0_3",
				type: "standard",
				ruleType: "SINGLE",
				pityPool: "standard",
				name: "Dithyramb Unending",
				startsAt: NOW - 86400000,
				endsAt: NOW + 86400000,
				featured6: [],
				featured5: [],
				featured4: [],
			},
		];

		const enriched = enrichFromWiki(rawBanners, wikiEntries, POOL);
		assert.deepEqual(
			enriched[0].featured6.map((o) => o.name),
			["Tragodia"]
		);
		assert.equal(
			enriched[0].featured6[0].iconUrl,
			"https://example.com/trag.png"
		);
		assert.deepEqual(
			enriched[0].featured5.map((o) => o.name),
			["Tippi", "Wulfenite"]
		);
	});

	it("matches DOUBLE Standard Pool wiki entries with start/end without reusing SINGLE matches", () => {
		const wikitext = `
{{Banners cell
|type = rerun
|name = Dithyramb Unending
|globalstart = 2026/12/26 04:00:00
|globalend = 2027/01/09 03:59:59
|operators = Tragodia, Tippi, Wulfenite}}
{{Banners cell
|type = standard
|no = 182
|start = 2026/12/26 04:00:00
|end = 2027/01/09 03:59:59
|operators = Tragodia, Exusiai, Texas}}
`;
		const entries = parseWikiBanners(wikitext);
		const rawBanners = [
			{
				id: "SINGLE_1",
				type: "standard",
				ruleType: "SINGLE",
				pityPool: "standard",
				name: "Dithyramb Unending",
				startsAt: Date.parse("2026-12-26T04:00:00Z"),
				endsAt: Date.parse("2027-01-09T03:59:59Z"),
				featured6: [],
				featured5: [],
				featured4: [],
			},
			{
				id: "DOUBLE_1",
				type: "standard",
				ruleType: "DOUBLE",
				pityPool: "standard",
				name: "Standard Selection",
				startsAt: Date.parse("2026-12-26T04:00:00Z"),
				endsAt: Date.parse("2027-01-09T03:59:59Z"),
				featured6: [],
				featured5: [],
				featured4: [],
			},
		];

		const enriched = enrichFromWiki(rawBanners, entries, POOL);
		assert.deepEqual(
			enriched[0].featured6.map((o) => o.name),
			["Tragodia"]
		);
		assert.deepEqual(
			enriched[1].featured6.map((o) => o.name),
			["Tragodia", "Exusiai"]
		);
		assert.deepEqual(
			enriched[1].featured5.map((o) => o.name),
			["Texas"]
		);
	});

	it("renders 6-star PNG card and registers arknights with 6-star stats/UI", async () => {
		assert.ok(listGames().some((g) => g.id === "arknights"));
		const ak = getGame("arknights");
		assert.equal(ak.getPalette()[6].hex, "#FF7A18");

		const buf = await renderPullImage({
			results: [
				{
					itemId: "char_trag",
					itemName: "Tragodia",
					itemType: "character",
					rarity: 6,
					pityCount: 54,
					isFeatured: true,
					wasSpecialWin: false,
				},
			],
			banner: { name: "Dithyramb Unending", type: "standard" },
			iconLoader: async () => null,
		});
		assert.deepEqual(
			buf.subarray(0, 8),
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		);

		const db = createDb(":memory:");
		try {
			const banner = {
				id: "SINGLE_EN_43_0_3",
				type: "standard",
				ruleType: "SINGLE",
				pityPool: "standard",
				name: "Dithyramb Unending",
				featured6: [POOL.allByName.tragodia],
				featured5: [POOL.allByName.tippi],
				featured4: [],
			};
			const batch = await ak.rollBatch({
				userId: "u1",
				guildId: "g1",
				banner,
				count: 10,
				db,
				pool: POOL,
				rng: () => 0.99,
			});
			assert.equal(batch.results.length, 10);
			assert.ok(batch.results.some((r) => r.rarity >= 5));

			const pullState = db.getBannerPullState(
				"u1",
				"arknights",
				banner.id
			);
			assert.equal(pullState.bannerPulls, 10);
			assert.equal(pullState.hasPulled5Plus, true);

			const stats = db.getGameUserStats("u1", "arknights");
			assert.equal(stats.totalPulls, 10);
			assert.ok(stats.count5 >= 1);

			const statsPayload = buildStatsPayload({
				game: ak,
				targetUser: {
					username: "Doctor",
					displayAvatarURL: () => null,
				},
				stats,
			});
			assert.ok(
				JSON.stringify(statsPayload.embeds[0].toJSON()).includes("6★")
			);

			const pullPayload = buildPullResultPayload({
				game: ak,
				banner,
				sortedResults: batch.sortedResults,
				pityAfter: batch.pityAfter,
				bannerStateAfter: pullState,
				imageBuffer: buf,
			});
			assert.ok(pullPayload.embeds[0].data.description.includes("/150"));
		} finally {
			db.close();
		}
	});
});
