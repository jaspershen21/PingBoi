const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDb } = require("../../gacha/db.js");
const { parseAnnouncements } = require("../../gacha/games/hsr/banners.js");
const {
	getFiveStarRate,
	getFourStarRate,
	rollSingle,
} = require("../../gacha/games/hsr/simulator.js");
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
			id: "himeko",
			name: "Himeko",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard5Weapons: [
		{
			id: "night_on_the_milky_way",
			name: "Night on the Milky Way",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard4Chars: [
		{
			id: "natasha",
			name: "Natasha",
			type: "character",
			rarity: 4,
			iconUrl: "https://example.com/natasha.png",
		},
	],
	standard4Weapons: [
		{
			id: "dance_dance_dance",
			name: "Dance! Dance! Dance!",
			type: "weapon",
			rarity: 4,
			iconUrl: null,
		},
	],
	weapons3: [
		{
			id: "arrows",
			name: "Arrows",
			type: "weapon",
			rarity: 3,
			iconUrl: null,
		},
	],
};

describe("hsr/simulator and hsr/banners", () => {
	it("computes exact HSR character and light cone pity curves", () => {
		assert.equal(getFiveStarRate("character_event", 1), 0.006);
		assert.equal(getFiveStarRate("character_event", 73), 0.006);
		assert.ok(
			Math.abs(getFiveStarRate("character_event", 74) - 0.066) < 1e-9
		);
		assert.equal(getFiveStarRate("character_event", 90), 1);

		assert.equal(getFiveStarRate("weapon_event", 1), 0.008);
		assert.equal(getFiveStarRate("weapon_event", 65), 0.008);
		assert.ok(Math.abs(getFiveStarRate("weapon_event", 66) - 0.078) < 1e-9);
		assert.equal(getFiveStarRate("weapon_event", 80), 1);

		assert.equal(getFourStarRate("character_event", 8), 0.051);
		assert.equal(getFourStarRate("character_event", 10), 1);
		assert.equal(getFourStarRate("weapon_event", 7), 0.066);
		assert.equal(getFourStarRate("weapon_event", 10), 1);
	});

	it("applies 50/50 character and 75/25 light cone guarantees without Capturing Radiance", () => {
		const charBanner = {
			id: "hsr_c1",
			type: "character_event",
			name: "Let Sleeping Sharks Lie",
			featured5: [
				{
					id: "ellen",
					name: "Ellen",
					type: "character",
					rarity: 5,
					iconUrl: null,
				},
			],
			featured4: POOL.standard4Chars,
		};
		const loss = rollSingle(
			charBanner,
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
		assert.equal(loss.result.wasSpecialWin, false);
		assert.equal(loss.nextState.guaranteed5, true);
		assert.equal(loss.nextState.specialCounter, 0);

		const guar = rollSingle(
			charBanner,
			POOL,
			loss.nextState,
			sequenceRng([0.0, 0.0])
		);
		assert.equal(guar.result.isFeatured, true);
		assert.equal(guar.result.wasGuaranteed, true);
		assert.equal(guar.nextState.guaranteed5, false);

		const lcBanner = {
			id: "hsr_lc1",
			type: "weapon_event",
			name: "Brilliant Fixation: No Shifts on Rainy Days",
			featured5: [
				{
					id: "no_shifts",
					name: "No Shifts on Rainy Days",
					type: "weapon",
					rarity: 5,
					iconUrl: null,
				},
			],
			featured4: POOL.standard4Weapons,
		};
		const lcLoss = rollSingle(
			lcBanner,
			POOL,
			{
				pity5: 79,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			sequenceRng([0.0, 0.8, 0.0])
		);
		assert.equal(lcLoss.result.isFeatured, false);
		assert.equal(lcLoss.nextState.guaranteed5, true);
	});

	it("parses real HSR pic_list Event Warp HTML tables with per-banner end dates", () => {
		const annListJson = {
			data: {
				list: [],
				pic_list: [
					{
						type_list: [
							{
								list: [
									{
										ann_id: 1433,
										title: "Version 4.8 Event Warp: Phase I",
										start_time: "2026-12-22 07:00:00",
										end_time: "2027-01-13 11:59:00",
										img: "https://example.com/hsr.png",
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
						ann_id: 1433,
						content: `
							<ul><li><p>During the "Let Sleeping Sharks Lie" Character Event Warp, the drop rates...</p></li></ul>
							<table><tbody>
								<tr><td><p>Event Period</p></td><td><p>Drop Rate Boost: 5-Star Character</p></td><td><p>Drop Rate Boost: 4-Star Characters</p></td></tr>
								<tr><td rowspan="3"><p>After the Version 4.8 update – &lt;t class="t_gl"&gt;2027/02/01 03:59:00&lt;/t&gt;</p></td><td rowspan="3"><p>Ellen (Destruction: Ice)</p></td><td><p>Natasha (Abundance: Physical)</p></td></tr>
								<tr><td><p>Pela (Nihility: Ice)</p></td></tr>
								<tr><td><p>Hanya (Harmony: Physical)</p></td></tr>
							</tbody></table>
							<ul><li><p>During the "Brilliant Fixation: No Shifts on Rainy Days" Light Cone Event Warp, the drop rates...</p></li></ul>
							<table><tbody>
								<tr><td><p>Event Period</p></td><td><p>Drop Rate Boost: 5-Star Light Cone</p></td><td><p>Drop Rate Boost: 4-Star Light Cones</p></td></tr>
								<tr><td rowspan="3"><p>After the Version 4.8 update – &lt;t class="t_gl"&gt;2027/02/01 03:59:00&lt;/t&gt;</p></td><td rowspan="3"><p>No Shifts on Rainy Days (Destruction)</p></td><td><p>Make the World Clamor (Erudition)</p></td></tr>
								<tr><td><p>Resolution Shines As Pearls of Sweat (Nihility)</p></td></tr>
								<tr><td><p>Concert for Two (Preservation)</p></td></tr>
							</tbody></table>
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
		assert.equal(banners[0].name, "Let Sleeping Sharks Lie");
		assert.equal(banners[0].featured5[0].name, "Ellen");
		assert.deepEqual(
			banners[0].featured4.map((c) => c.name),
			["Natasha", "Pela", "Hanya"]
		);
		assert.equal(
			banners[0].featured4[0].iconUrl,
			"https://example.com/natasha.png"
		);
		assert.equal(
			banners[0].endsAt,
			Date.parse("2027-02-01T03:59:00-05:00")
		);

		assert.equal(banners[1].type, "weapon_event");
		assert.equal(
			banners[1].name,
			"Brilliant Fixation: No Shifts on Rainy Days"
		);
		assert.equal(banners[1].featured5[0].name, "No Shifts on Rainy Days");
		assert.equal(banners[1].featured4.length, 3);
	});

	it("registers hsr adapter and keeps pity isolated from genshin", async () => {
		const hsr = getGame("hsr");
		assert.ok(hsr);
		assert.equal(hsr.displayName, "Honkai: Star Rail");

		const db = createDb(":memory:");
		try {
			await hsr.rollBatch({
				userId: "u1",
				guildId: "g1",
				banner: {
					id: "hsr_c1",
					type: "character_event",
					name: "Test Warp",
					featured5: POOL.standard5Chars,
					featured4: POOL.standard4Chars,
				},
				count: 10,
				db,
				pool: POOL,
				rng: () => 0.99,
			});
			assert.equal(db.getPity("u1", "hsr", "character_event").pity5, 10);
			assert.equal(
				db.getPity("u1", "genshin", "character_event").pity5,
				0
			);
		} finally {
			db.close();
		}
	});
});
