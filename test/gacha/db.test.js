const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDb } = require("../../gacha/db.js");

function makeResult(overrides = {}) {
	return {
		itemId: "test_item",
		itemName: "Test Item",
		itemType: "weapon",
		rarity: 3,
		pityCount: 1,
		fourStarPity: 1,
		isFeatured: false,
		wasGuaranteed: false,
		wasSpecialWin: false,
		createdAt: Date.now(),
		...overrides,
	};
}

const CHAR_BANNER = {
	id: "char_banner_1",
	type: "character_event",
	name: "Character Banner 1",
};

const WEAPON_BANNER = {
	id: "weapon_banner_1",
	type: "weapon_event",
	name: "Weapon Banner 1",
};

describe("gacha/db", () => {
	it("returns default zeroed pity state and null rates for brand-new user", () => {
		const db = createDb(":memory:");
		try {
			const pity = db.getPity("u1", "genshin", "character_event");
			assert.deepEqual(pity, {
				pity5: 0,
				pity4: 0,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			});

			const stats = db.getUserStats("u1", "genshin");
			assert.equal(stats.totalPulls, 0);
			assert.equal(stats.count5, 0);
			assert.equal(stats.count4, 0);
			assert.equal(stats.rate5, null);
			assert.equal(stats.rate4, null);
			assert.equal(stats.avgPity5, null);
			assert.equal(stats.avgPity4, null);
			assert.equal(stats.character.fiftyFiftyWinRate, null);
			assert.equal(stats.weapon.seventyFiveWinRate, null);
			assert.equal(stats.recentFiveStars.length, 0);
		} finally {
			db.close();
		}
	});

	it("shares global pity and personal stats across different guild IDs", () => {
		const db = createDb(":memory:");
		try {
			db.recordBatch({
				userId: "u1",
				guildId: "guildA",
				game: "genshin",
				banner: CHAR_BANNER,
				results: [
					makeResult({ pityCount: 1, fourStarPity: 1 }),
					makeResult({ pityCount: 2, fourStarPity: 2 }),
				],
				pityAfter: {
					pity5: 2,
					pity4: 2,
					guaranteed5: false,
					guaranteed4: false,
					specialCounter: 0,
				},
			});

			db.recordBatch({
				userId: "u1",
				guildId: "guildB",
				game: "genshin",
				banner: CHAR_BANNER,
				results: [
					makeResult({
						itemId: "char_5",
						itemName: "Featured Five",
						itemType: "character",
						rarity: 5,
						pityCount: 3,
						fourStarPity: 3,
						isFeatured: true,
					}),
				],
				pityAfter: {
					pity5: 0,
					pity4: 3,
					guaranteed5: false,
					guaranteed4: false,
					specialCounter: 0,
				},
			});

			const pity = db.getPity("u1", "genshin", "character_event");
			assert.equal(pity.pity5, 0);
			assert.equal(pity.pity4, 3);

			const stats = db.getUserStats("u1", "genshin");
			assert.equal(stats.totalPulls, 3);
			assert.equal(stats.count5, 1);
			assert.equal(stats.character.totalPulls, 3);
			assert.equal(stats.recentFiveStars.length, 1);
			assert.equal(stats.recentFiveStars[0].itemName, "Featured Five");
		} finally {
			db.close();
		}
	});

	it("rolls back entire batch on insert error without mutating pity", () => {
		const db = createDb(":memory:");
		try {
			assert.throws(() => {
				db.recordBatch({
					userId: "u1",
					guildId: "guildA",
					game: "genshin",
					banner: CHAR_BANNER,
					results: [
						makeResult({ pityCount: 1, fourStarPity: 1 }),
						makeResult({
							rarity: null,
							pityCount: 2,
							fourStarPity: 2,
						}),
					],
					pityAfter: {
						pity5: 2,
						pity4: 2,
						guaranteed5: true,
						guaranteed4: false,
						specialCounter: 1,
					},
				});
			});

			const pity = db.getPity("u1", "genshin", "character_event");
			assert.equal(pity.pity5, 0);
			assert.equal(pity.guaranteed5, false);
			assert.equal(db.getUserStats("u1", "genshin").totalPulls, 0);
		} finally {
			db.close();
		}
	});

	it("excludes guaranteed 5-stars from 50/50 denominator and tracks Radiance separately", () => {
		const db = createDb(":memory:");
		try {
			db.recordBatch({
				userId: "u1",
				guildId: "guildA",
				game: "genshin",
				banner: CHAR_BANNER,
				results: [
					makeResult({
						itemId: "std1",
						itemName: "Diluc",
						itemType: "character",
						rarity: 5,
						pityCount: 75,
						isFeatured: false,
						wasGuaranteed: false,
						wasSpecialWin: false,
					}),
					makeResult({
						itemId: "feat1",
						itemName: "Banner Hero",
						itemType: "character",
						rarity: 5,
						pityCount: 80,
						isFeatured: true,
						wasGuaranteed: true,
						wasSpecialWin: false,
					}),
					makeResult({
						itemId: "feat2",
						itemName: "Banner Hero",
						itemType: "character",
						rarity: 5,
						pityCount: 40,
						isFeatured: true,
						wasGuaranteed: false,
						wasSpecialWin: true,
					}),
					makeResult({
						itemId: "feat3",
						itemName: "Banner Hero",
						itemType: "character",
						rarity: 5,
						pityCount: 55,
						isFeatured: true,
						wasGuaranteed: false,
						wasSpecialWin: false,
					}),
				],
				pityAfter: {
					pity5: 0,
					pity4: 0,
					guaranteed5: false,
					guaranteed4: false,
					specialCounter: 0,
				},
			});

			const charStats = db.getUserStats("u1", "genshin").character;
			assert.equal(charStats.fiftyFiftyWins, 2);
			assert.equal(charStats.fiftyFiftyLosses, 1);
			assert.equal(charStats.radianceCount, 1);
			assert.ok(Math.abs(charStats.fiftyFiftyWinRate - 2 / 3) < 1e-9);
		} finally {
			db.close();
		}
	});

	it("isolates leaderboards by guild_id, ignores DM pulls, and enforces minimum thresholds", () => {
		const db = createDb(":memory:");
		try {
			const recordN = (userId, guildId, banner, count, fives = []) => {
				const rows = [];
				const fiveByIndex = new Map(fives.map((f) => [f.idx, f]));
				for (let i = 1; i <= count; i++) {
					const five = fiveByIndex.get(i);
					rows.push(
						makeResult(
							five
								? {
										itemId: `i_${userId}_${i}`,
										itemName: `Five ${i}`,
										itemType:
											banner.type === "weapon_event"
												? "weapon"
												: "character",
										rarity: 5,
										pityCount: five.pity,
										isFeatured: five.isFeatured ?? true,
										wasGuaranteed:
											five.wasGuaranteed ?? false,
										wasSpecialWin:
											five.wasSpecialWin ?? false,
									}
								: {
										itemId: `w_${i}`,
										rarity: 3,
										pityCount: i,
									}
						)
					);
				}
				db.recordBatch({
					userId,
					guildId,
					game: "genshin",
					banner,
					results: rows,
					pityAfter: {
						pity5: 0,
						pity4: 0,
						guaranteed5: false,
						guaranteed4: false,
						specialCounter: 0,
					},
				});
			};

			// Too few pulls (5) -> excluded from avg_5_pity & five_star_rate
			recordN("short", "guildA", CHAR_BANNER, 5, [{ idx: 1, pity: 1 }]);
			// Qualified for avg_5_pity (12 pulls, 1 five-star at 30) but NOT five_star_rate (<20)
			recordN("mid", "guildA", CHAR_BANNER, 12, [{ idx: 12, pity: 30 }]);
			// Qualified for both (20 pulls, 2 five-stars at 60 & 40 => avg 50, 2/2 wins)
			recordN("full", "guildA", CHAR_BANNER, 20, [
				{ idx: 10, pity: 60, isFeatured: true, wasGuaranteed: false },
				{ idx: 20, pity: 40, isFeatured: true, wasGuaranteed: false },
			]);
			// Pulls in guildB and DM should never show in guildA
			recordN("other_guild", "guildB", CHAR_BANNER, 25, [
				{ idx: 1, pity: 5 },
			]);
			recordN("dm_user", null, CHAR_BANNER, 25, [{ idx: 1, pity: 2 }]);
			// Weapon pull in guildA should not skew win_5050
			recordN("weap", "guildA", WEAPON_BANNER, 20, [
				{ idx: 5, pity: 5, isFeatured: false, wasGuaranteed: false },
				{ idx: 15, pity: 10, isFeatured: true, wasGuaranteed: false },
			]);

			const avgBoard = db.getLeaderboard({
				guildId: "guildA",
				game: "genshin",
				metric: "avg_5_pity",
				banner: "character_event",
			});
			assert.deepEqual(
				avgBoard.entries.map((e) => e.userId),
				["mid", "full"]
			);
			assert.equal(avgBoard.entries[0].value, 30);
			assert.equal(avgBoard.entries[1].value, 50);

			const rateBoard = db.getLeaderboard({
				guildId: "guildA",
				game: "genshin",
				metric: "five_star_rate",
				banner: "character_event",
			});
			assert.deepEqual(
				rateBoard.entries.map((e) => e.userId),
				["full"]
			);
			assert.equal(rateBoard.entries[0].value, 0.1);

			const winBoard = db.getLeaderboard({
				guildId: "guildA",
				game: "genshin",
				metric: "win_5050",
				banner: "weapon_event",
			});
			assert.equal(winBoard.effectiveBanner, "character_event");
			assert.equal(winBoard.requestedBanner, "weapon_event");
			assert.deepEqual(
				winBoard.entries.map((e) => e.userId),
				["full"]
			);

			const totalBoard = db.getLeaderboard({
				guildId: "guildA",
				game: "genshin",
				metric: "total_pulls",
				banner: "all",
			});
			assert.equal(
				totalBoard.entries.some(
					(e) => e.userId === "other_guild" || e.userId === "dm_user"
				),
				false
			);
			assert.equal(totalBoard.entries[0].value, 20);

			const fivesBoard = db.getLeaderboard({
				guildId: "guildA",
				game: "genshin",
				metric: "total_5_stars",
				banner: "character_event",
			});
			assert.equal(fivesBoard.entries[0].userId, "full");
			assert.equal(fivesBoard.entries[0].value, 2);

			// callerEntry lookup when outside top 10
			for (let k = 0; k < 12; k++) {
				recordN(`p_${k}`, "guildC", CHAR_BANNER, 10 + k);
			}
			const bigBoard = db.getLeaderboard({
				guildId: "guildC",
				game: "genshin",
				metric: "total_pulls",
				banner: "character_event",
				callerUserId: "p_0",
			});
			assert.equal(bigBoard.entries.length, 10);
			assert.equal(bigBoard.callerEntry.userId, "p_0");
			assert.equal(bigBoard.callerEntry.rank, 12);
		} finally {
			db.close();
		}
	});
});
