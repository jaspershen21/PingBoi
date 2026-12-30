const assert = require("node:assert/strict");
const { after, beforeEach, describe, it } = require("node:test");
const { MessageFlags } = require("discord.js");
const { createDb } = require("../../gacha/db.js");
const { getGame } = require("../../gacha/games/index.js");
const {
	createMockClient,
	createMockInteraction,
	createMockUser,
} = require("../helpers/mock-interaction.js");

const dbPath = require.resolve("../../gacha/db.js");
const gamesPath = require.resolve("../../gacha/games/index.js");
const gachaCmdPath = require.resolve("../../commands/gacha.js");
const originalDbCache = require.cache[dbPath];
const originalGamesCache = require.cache[gamesPath];
const realDbModule = require(dbPath);
const realGamesModule = require(gamesPath);

let activeDb = null;
let mockGameOverride = null;

require.cache[dbPath] = {
	id: dbPath,
	filename: dbPath,
	loaded: true,
	exports: {
		...realDbModule,
		getDb: () => activeDb,
	},
};
require.cache[gamesPath] = {
	id: gamesPath,
	filename: gamesPath,
	loaded: true,
	exports: {
		...realGamesModule,
		getGame: (id) => mockGameOverride ?? realGamesModule.getGame(id),
	},
};
delete require.cache[gachaCmdPath];
const gachaCommand = require(gachaCmdPath);

const SAMPLE_BANNER = {
	id: "char_1",
	type: "character_event",
	name: "Sample Banner",
	startsAt: Date.now() - 10_000,
	endsAt: Date.now() + 10_000,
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

beforeEach(() => {
	activeDb?.close();
	activeDb = createDb(":memory:");
	mockGameOverride = null;
});

after(() => {
	activeDb?.close();
	if (originalDbCache) {
		require.cache[dbPath] = originalDbCache;
	} else {
		delete require.cache[dbPath];
	}
	if (originalGamesCache) {
		require.cache[gamesPath] = originalGamesCache;
	} else {
		delete require.cache[gamesPath];
	}
	delete require.cache[gachaCmdPath];
});

describe("/gacha command execute", () => {
	it("replies ephemerally for unsupported games", async () => {
		const interaction = createMockInteraction({
			subcommand: "stats",
			strings: { game: "not_a_game" },
		});
		await gachaCommand.execute(interaction);
		assert.deepEqual(interaction.calls.replies, [
			{
				content: "Unsupported game: `not_a_game`.",
				flags: MessageFlags.Ephemeral,
			},
		]);
	});

	it("/gacha pull shows banner unavailable message when fetch fails", async () => {
		const genshin = getGame("genshin");
		mockGameOverride = {
			...genshin,
			getActiveBanners: async () => {
				throw new Error("Banners offline");
			},
		};
		const interaction = createMockInteraction({
			subcommand: "pull",
			strings: { game: "genshin" },
		});
		await gachaCommand.execute(interaction);
		assert.equal(interaction.calls.deferReplies.length, 1);
		assert.deepEqual(interaction.calls.editReplies, [
			{ content: "Banners offline" },
		]);
	});

	it("/gacha pull renders banner picker and attaches component collector", async () => {
		const genshin = getGame("genshin");
		mockGameOverride = {
			...genshin,
			getActiveBanners: async () => ({
				banners: [SAMPLE_BANNER],
				isStale: false,
				source: "cache",
			}),
		};
		let collectorAttached = false;
		const interaction = createMockInteraction({
			subcommand: "pull",
			strings: { game: "genshin" },
			onEditReply: async (payload) => {
				interaction.calls.editReplies.push(payload);
				return {
					editable: true,
					components: payload.components,
					createMessageComponentCollector: () => {
						collectorAttached = true;
						return { on: () => undefined };
					},
				};
			},
		});

		await gachaCommand.execute(interaction);
		assert.equal(collectorAttached, true);
		assert.equal(interaction.calls.editReplies.length, 1);
		assert.ok(interaction.calls.editReplies[0].embeds.length > 0);
	});

	it("/gacha stats defaults to caller and supports inspecting another user", async () => {
		const caller = createMockUser({ id: "u-caller", username: "Caller" });
		const other = createMockUser({ id: "u-other", username: "Other" });

		const selfStats = createMockInteraction({
			subcommand: "stats",
			user: caller,
		});
		await gachaCommand.execute(selfStats);
		assert.match(
			selfStats.calls.editReplies[0].embeds[0].toJSON().title,
			/Caller/
		);

		const otherStats = createMockInteraction({
			subcommand: "stats",
			user: caller,
			users: { user: other },
		});
		await gachaCommand.execute(otherStats);
		assert.match(
			otherStats.calls.editReplies[0].embeds[0].toJSON().title,
			/Other/
		);
	});

	it("/gacha leaderboard rejects DMs and resolves guild names with fallbacks", async () => {
		const dm = createMockInteraction({
			subcommand: "leaderboard",
			guildId: null,
		});
		await gachaCommand.execute(dm);
		assert.deepEqual(dm.calls.replies, [
			{
				content: "Leaderboards can only be viewed inside a server.",
				flags: MessageFlags.Ephemeral,
			},
		]);

		const seedPulls = (userId, count) => {
			const results = Array.from({ length: count }, (_, idx) => ({
				itemId: `i_${idx}`,
				itemName: "Cool Steel",
				itemType: "weapon",
				rarity: 3,
				pityCount: idx + 1,
				fourStarPity: idx + 1,
				isFeatured: false,
				wasGuaranteed: false,
				wasSpecialWin: false,
				createdAt: Date.now(),
			}));
			activeDb.recordBatch({
				userId,
				guildId: "g1",
				game: "genshin",
				banner: {
					id: "char_1",
					type: "character_event",
					name: "Sample",
				},
				results,
				pityAfter: {
					pity5: count,
					pity4: count,
					guaranteed5: false,
					guaranteed4: false,
					specialCounter: 0,
				},
			});
		};
		seedPulls("u-member", 15);
		seedPulls("u-cached", 12);
		seedPulls("u-raw", 10);

		const client = createMockClient({
			users: { "u-cached": { username: "CachedUser" } },
		});
		const guild = {
			members: {
				cache: new Map([["u-member", { displayName: "MemberNick" }]]),
			},
		};
		const board = createMockInteraction({
			client,
			guild,
			guildId: "g1",
			subcommand: "leaderboard",
			strings: { metric: "total_pulls", banner: "all" },
		});
		await gachaCommand.execute(board);
		const payload = board.calls.editReplies[0];
		assert.deepEqual(payload.allowedMentions, { parse: [] });
		const text = JSON.stringify(payload.embeds[0].toJSON());
		assert.ok(text.includes("MemberNick"));
		assert.ok(text.includes("CachedUser"));
		assert.ok(text.includes("<@u-raw>"));
	});
});
