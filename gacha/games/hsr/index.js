const { getActiveBanners } = require("./banners.js");
const { getStandardPool } = require("./pool.js");
const { rollBatchState, sortPullResults } = require("./simulator.js");

const PALETTE = Object.freeze({
	3: { hex: "#3B82F6", colorInt: 0x3b82f6, glow: "#BFDBFE" },
	4: { hex: "#A855F7", colorInt: 0xa855f7, glow: "#E9D5FF" },
	5: { hex: "#F5C542", colorInt: 0xf5c542, glow: "#FFF1A8" },
});

const PITY_POOLS = Object.freeze([
	{
		id: "character_event",
		label: "Character Warp",
		maxPity: 90,
		guaranteeLabel: "Guaranteed Featured 5★",
	},
	{
		id: "weapon_event",
		label: "Light Cone Warp",
		maxPity: 80,
		guaranteeLabel: "Guaranteed Featured 5★ Light Cone",
	},
]);

const LEADERBOARD_METRICS = Object.freeze([
	{
		id: "avg_5_pity",
		label: "Luckiest Avg 5★ Pity",
		description: "Lowest average 5★ pity (min 10 pulls, 1 five-star)",
	},
	{
		id: "five_star_rate",
		label: "Highest 5★ Rate",
		description: "Best 5★ drop rate (min 20 pulls)",
	},
	{
		id: "win_5050",
		label: "Best 50/50 Win Rate",
		description: "Character Warp 50/50 win rate (min 2 non-guaranteed 5★s)",
	},
	{
		id: "total_pulls",
		label: "Most Pulls",
		description: "Total warps in this server",
	},
	{
		id: "total_5_stars",
		label: "Most 5★s",
		description: "Total 5★ drops in this server",
	},
]);

const LABELS = Object.freeze({
	characterBanner: "Character Warp",
	weaponBanner: "Light Cone Warp",
	highRarity: "5★",
	midRarity: "4★",
	lowRarity: "3★",
	hasRadiance: false,
	pullVerb: "Warp",
});

async function rollBatch({
	userId,
	guildId,
	banner,
	count,
	db,
	pool = null,
	rng = Math.random,
	now = Date.now(),
}) {
	const resolvedPool = pool ?? (await getStandardPool());
	const pityBefore = db.getPity(userId, "hsr", banner.type);
	const { results, nextState } = rollBatchState(
		banner,
		resolvedPool,
		pityBefore,
		count,
		rng,
		now
	);

	db.recordBatch({
		userId,
		guildId,
		game: "hsr",
		banner,
		results,
		pityAfter: nextState,
	});

	return {
		results,
		sortedResults: sortPullResults(results),
		pityBefore,
		pityAfter: nextState,
	};
}

module.exports = {
	id: "hsr",
	displayName: "Honkai: Star Rail",
	getActiveBanners,
	rollBatch,
	getPityPools: () => PITY_POOLS,
	getLeaderboardMetrics: () => LEADERBOARD_METRICS,
	getPalette: () => PALETTE,
	getLabels: () => LABELS,
};
