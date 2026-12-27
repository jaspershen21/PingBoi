const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDb } = require("../../gacha/db.js");
const { parseAnnouncements } = require("../../gacha/games/zzz/banners.js");
const {
	getFiveStarRate,
	getFourStarRate,
	rollSingle,
} = require("../../gacha/games/zzz/simulator.js");
const { getGame } = require("../../gacha/games/index.js");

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
	standard5Chars: [
		{
			id: "lycaon",
			name: "Lycaon",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard5Weapons: [
		{
			id: "the_restrained",
			name: "The Restrained",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard4Chars: [
		{
			id: "anby",
			name: "Anby",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
	],
	standard4Weapons: [
		{
			id: "starlight_engine",
			name: "Starlight Engine",
			type: "weapon",
			rarity: 4,
			iconUrl: null,
		},
	],
	weapons3: [
		{
			id: "lunar_pleniluna",
			name: "[Lunar] Pleniluna",
			type: "weapon",
			rarity: 3,
			iconUrl: null,
		},
	],
};

describe("zzz/simulator and zzz/banners", () => {
	it("computes exact ZZZ Exclusive and W-Engine S-Rank / A-Rank curves", () => {
		assert.equal(getFiveStarRate("character_event", 1), 0.006);
		assert.equal(getFiveStarRate("character_event", 73), 0.006);
		assert.ok(
			Math.abs(getFiveStarRate("character_event", 74) - 0.066) < 1e-9
		);
		assert.equal(getFiveStarRate("character_event", 90), 1);

		assert.equal(getFiveStarRate("weapon_event", 1), 0.01);
		assert.equal(getFiveStarRate("weapon_event", 64), 0.01);
		assert.ok(Math.abs(getFiveStarRate("weapon_event", 65) - 0.07) < 1e-9);
		assert.equal(getFiveStarRate("weapon_event", 80), 1);

		assert.equal(getFourStarRate("character_event", 9), 0.094);
		assert.equal(getFourStarRate("character_event", 10), 1);
		assert.equal(getFourStarRate("weapon_event", 9), 0.15);
		assert.equal(getFourStarRate("weapon_event", 10), 1);
	});

	it("applies 50/50 Agent and 75/25 W-Engine guarantees and falls back to standard A-Ranks", () => {
		const agentBanner = {
			id: "zzz_c1",
			type: "character_event",
			name: "Burning Night Into Day",
			featured5: [
				{
					id: "sunbringer",
					name: "Sunbringer",
					type: "character",
					rarity: 5,
					iconUrl: null,
				},
			],
			featured4: [],
		};

		const aRank = rollSingle(
			agentBanner,
			POOL,
			{
				pity5: 0,
				pity4: 9,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			sequenceRng([0.5, 0.1, 0.0])
		);
		assert.equal(aRank.result.rarity, 4);
		assert.equal(aRank.nextState.pity4, 0);

		const loss = rollSingle(
			agentBanner,
			POOL,
			{
				pity5: 89,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			sequenceRng([0.0, 0.9, 0.0])
		);
		assert.equal(loss.result.isFeatured, false);
		assert.equal(loss.nextState.guaranteed5, true);

		const weapBanner = {
			id: "zzz_w1",
			type: "weapon_event",
			name: "Dragonfire Mirage",
			featured5: [
				{
					id: "dragonfire_mirage",
					name: "Dragonfire Mirage",
					type: "weapon",
					rarity: 5,
					iconUrl: null,
				},
			],
			featured4: [],
		};
		const wWin = rollSingle(
			weapBanner,
			POOL,
			{
				pity5: 79,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			sequenceRng([0.0, 0.7, 0.0])
		);
		assert.equal(wWin.result.isFeatured, true);
	});

	it("parses real ZZZ pic_list Limited-Time Channels HTML", () => {
		const annListJson = {
			data: {
				list: [],
				pic_list: [
					{
						type_list: [
							{
								list: [
									{
										ann_id: 266,
										title: '<p style="white-space: pre-wrap;">V3.4 Limited-Time Channels</p>',
										start_time: "2026-11-29 23:10:00",
										end_time: "2027-01-12 14:59:59",
										img: "https://example.com/zzz.png",
									},
								],
							},
						],
					},
				],
			},
		};
		const annContentJson = {
			data: {
				pic_list: [
					{
						ann_id: 266,
						content: `
							<p>The Signal Search Event period is as follows: <span>After the Version 3.4 Update – 2027/01/12 14:59 (server time)</span>.</p>
							<p><span>"Burning Night Into Day" Signal Search Details</span></p>
							<p>During the event, the reception rate for the limited S-Rank Agent <span>Sunbringer (Genesis Flare - Armorer)</span> is significantly boosted!</p>
							<p><span>"Dragonfire Mirage" Signal Search Details</span></p>
							<p>During the event, the reception rate for the limited S-Rank W-Engine <span>Dragonfire Mirage (Armorer)</span> is significantly boosted!</p>
						`,
					},
				],
			},
		};

		const banners = parseAnnouncements(
			annListJson,
			annContentJson,
			POOL,
			NOW
		);
		assert.equal(banners.length, 2);
		assert.equal(banners[0].type, "character_event");
		assert.equal(banners[0].name, "Burning Night Into Day");
		assert.equal(banners[0].featured5[0].name, "Sunbringer");
		assert.equal(banners[0].featured5[0].type, "character");
		assert.deepEqual(banners[0].featured4, []);

		assert.equal(banners[1].type, "weapon_event");
		assert.equal(banners[1].name, "Dragonfire Mirage");
		assert.equal(banners[1].featured5[0].name, "Dragonfire Mirage");
		assert.equal(banners[1].featured5[0].type, "weapon");
	});

	it("registers zzz adapter and keeps pity isolated", async () => {
		const zzz = getGame("zzz");
		assert.ok(zzz);
		assert.equal(zzz.displayName, "Zenless Zone Zero");

		const db = createDb(":memory:");
		try {
			await zzz.rollBatch({
				userId: "u1",
				guildId: "g1",
				banner: {
					id: "zzz_c1",
					type: "character_event",
					name: "Test Channel",
					featured5: POOL.standard5Chars,
					featured4: [],
				},
				count: 10,
				db,
				pool: POOL,
				rng: () => 0.99,
			});
			assert.equal(db.getPity("u1", "zzz", "character_event").pity5, 10);
			assert.equal(db.getPity("u1", "hsr", "character_event").pity5, 0);
		} finally {
			db.close();
		}
	});
});
