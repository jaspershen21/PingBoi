const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDb } = require("../../gacha/db.js");
const { getGame } = require("../../gacha/games/index.js");
const {
	buildBannerPickerPayload,
	buildLeaderboardPayload,
	buildPullResultPayload,
	buildStatsPayload,
	disableComponents,
} = require("../../gacha/ui.js");
const { createPullSessionAction } = require("../../commands/gacha.js");

const genshin = getGame("genshin");

const SAMPLE_BANNER = {
	id: "char_1",
	type: "character_event",
	name: "Chanson of Many Waters",
	startsAt: Date.now() - 10000,
	endsAt: Date.now() + 10000,
	imageUrl: null,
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

describe("gacha/ui and pull session", () => {
	it("sets pull result embed color to highest rarity pulled", () => {
		const fakePng = Buffer.from([1, 2, 3]);
		const pityAfter = {
			pity5: 1,
			pity4: 1,
			guaranteed5: false,
			guaranteed4: false,
			specialCounter: 0,
		};

		const p5 = buildPullResultPayload({
			game: genshin,
			banner: SAMPLE_BANNER,
			sortedResults: [
				{
					itemId: "furina",
					itemName: "Furina",
					itemType: "character",
					rarity: 5,
					pityCount: 75,
					isFeatured: true,
					wasGuaranteed: false,
					wasSpecialWin: true,
				},
			],
			pityAfter,
			imageBuffer: fakePng,
			isStale: false,
		});
		assert.equal(p5.embeds[0].data.color, 0xf5c542);
		assert.ok(
			p5.embeds[0].data.description.toLowerCase().includes("radiance")
		);

		const p4 = buildPullResultPayload({
			game: genshin,
			banner: SAMPLE_BANNER,
			sortedResults: [
				{
					itemId: "bennett",
					itemName: "Bennett",
					itemType: "character",
					rarity: 4,
					pityCount: 5,
					isFeatured: true,
					wasGuaranteed: false,
					wasSpecialWin: false,
				},
			],
			pityAfter,
			imageBuffer: fakePng,
			isStale: false,
		});
		assert.equal(p4.embeds[0].data.color, 0xa855f7);

		const p3 = buildPullResultPayload({
			game: genshin,
			banner: SAMPLE_BANNER,
			sortedResults: [
				{
					itemId: "cool_steel",
					itemName: "Cool Steel",
					itemType: "weapon",
					rarity: 3,
					pityCount: 2,
					isFeatured: false,
					wasGuaranteed: false,
					wasSpecialWin: false,
				},
			],
			pityAfter,
			imageBuffer: fakePng,
			isStale: false,
		});
		assert.equal(p3.embeds[0].data.color, 0x3b82f6);
	});

	it("formats stats safely with N/A for 0-pull user (no NaN or Infinity)", () => {
		const db = createDb(":memory:");
		try {
			const stats = db.getUserStats("empty_user", "genshin");
			const payload = buildStatsPayload({
				game: genshin,
				targetUser: {
					username: "NewPlayer",
					displayAvatarURL: () => null,
				},
				stats,
			});
			const serialized = JSON.stringify(payload.embeds[0].toJSON());
			assert.equal(serialized.includes("NaN"), false);
			assert.equal(serialized.includes("Infinity"), false);
			assert.ok(serialized.includes("N/A"));
		} finally {
			db.close();
		}
	});

	it("sets allowedMentions parse [] on leaderboard and notes win_5050 banner override", () => {
		const payload = buildLeaderboardPayload({
			game: genshin,
			leaderboard: {
				metric: "win_5050",
				effectiveBanner: "character_event",
				requestedBanner: "weapon_event",
				serverAverage: 0.5,
				entries: [
					{ rank: 1, userId: "123", value: 0.75, sampleSize: 4 },
				],
				callerEntry: null,
			},
			resolveName: (id) => `User-${id}`,
		});

		assert.deepEqual(payload.allowedMentions, { parse: [] });
		const serialized = JSON.stringify(payload.embeds[0].toJSON());
		assert.ok(serialized.toLowerCase().includes("character event"));
		assert.ok(serialized.includes("75.0%"));
	});

	it("disables all buttons and select menus via disableComponents", () => {
		const payload = buildPullResultPayload({
			game: genshin,
			banner: SAMPLE_BANNER,
			sortedResults: [
				{
					itemId: "cool_steel",
					itemName: "Cool Steel",
					itemType: "weapon",
					rarity: 3,
					pityCount: 1,
					isFeatured: false,
					wasGuaranteed: false,
					wasSpecialWin: false,
				},
			],
			pityAfter: {
				pity5: 1,
				pity4: 1,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			imageBuffer: Buffer.from([1]),
			isStale: false,
		});

		const disabled = disableComponents(payload.components);
		for (const row of disabled) {
			for (const comp of row.components) {
				assert.equal(comp.data.disabled, true);
			}
		}
	});

	it("in-flight lock prevents overlapping pulls and banner rotation skips rolling", async () => {
		const db = createDb(":memory:");
		try {
			let activeBanners = [SAMPLE_BANNER];
			let resolveRender;
			let signalRenderStarted;
			const renderStarted = new Promise((resolve) => {
				signalRenderStarted = resolve;
			});
			const fakeGame = {
				...genshin,
				getActiveBanners: async () => ({
					banners: activeBanners,
					isStale: false,
					source: "cache",
				}),
				rollBatch: async (args) =>
					genshin.rollBatch({
						...args,
						pool: {
							standard5Chars: SAMPLE_BANNER.featured5,
							standard5Weapons: [],
							standard4Chars: SAMPLE_BANNER.featured4,
							standard4Weapons: [],
							weapons3: [
								{
									id: "cs",
									name: "Cool Steel",
									type: "weapon",
									rarity: 3,
									iconUrl: null,
								},
							],
						},
						rng: () => 0.99,
					}),
			};

			const action = createPullSessionAction({
				game: fakeGame,
				db,
				userId: "u1",
				guildId: "g1",
				renderFn: () =>
					new Promise((resolve) => {
						resolveRender = resolve;
						signalRenderStarted();
					}),
			});

			const p1 = action.executePull(SAMPLE_BANNER.id, 1);
			await renderStarted;
			const p2 = await action.executePull(SAMPLE_BANNER.id, 1);
			assert.equal(p2.ignored, true);

			resolveRender(Buffer.from([1, 2, 3]));
			const r1 = await p1;
			assert.equal(r1.ok, true);
			assert.equal(db.getUserStats("u1", "genshin").totalPulls, 1);

			// Banner rotates away before next pull
			activeBanners = [
				{ ...SAMPLE_BANNER, id: "rotated_banner", name: "New Banner" },
			];
			const r3 = await action.executePull(SAMPLE_BANNER.id, 10);
			assert.equal(r3.rotated, true);
			assert.equal(db.getUserStats("u1", "genshin").totalPulls, 1);
		} finally {
			db.close();
		}
	});

	it("clears attachments when building banner picker and pull result payloads", () => {
		const picker = buildBannerPickerPayload({
			game: genshin,
			banners: [SAMPLE_BANNER],
			selectedBannerId: SAMPLE_BANNER.id,
		});
		assert.deepEqual(picker.attachments, []);
		assert.deepEqual(picker.files, []);

		const pull = buildPullResultPayload({
			game: genshin,
			banner: SAMPLE_BANNER,
			sortedResults: [
				{
					itemId: "cool_steel",
					itemName: "Cool Steel",
					itemType: "weapon",
					rarity: 3,
					pityCount: 1,
					isFeatured: false,
					wasGuaranteed: false,
					wasSpecialWin: false,
				},
			],
			pityAfter: {
				pity5: 1,
				pity4: 1,
				guaranteed5: false,
				guaranteed4: false,
				specialCounter: 0,
			},
			imageBuffer: Buffer.from([1]),
			isStale: false,
		});
		assert.deepEqual(pull.attachments, []);
	});

	it("runExclusive holds lock across post-pull Discord calls", async () => {
		const db = createDb(":memory:");
		try {
			const action = createPullSessionAction({
				game: genshin,
				db,
				userId: "u1",
				guildId: "g1",
			});

			let release;
			const blocker = new Promise((resolve) => {
				release = resolve;
			});

			const first = action.runExclusive(async () => {
				await blocker;
				return "done";
			});
			assert.equal(action.isLocked(), true);
			const second = await action.runExclusive(async () => "overlap");
			assert.deepEqual(second, { ignored: true });

			release();
			const firstResult = await first;
			assert.equal(firstResult, "done");
			assert.equal(action.isLocked(), false);
		} finally {
			db.close();
		}
	});
});
