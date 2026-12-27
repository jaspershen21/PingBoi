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
		label: "Exclusive Channel",
		maxPity: 90,
		guaranteeLabel: "Guaranteed Featured S-Rank Agent",
	},
	{
		id: "weapon_event",
		label: "W-Engine Channel",
		maxPity: 80,
		guaranteeLabel: "Guaranteed Featured S-Rank W-Engine",
	},
]);

const LEADERBOARD_METRICS = Object.freeze([
	{
		id: "avg_5_pity",
		label: "Luckiest Avg S-Rank Pity",
		description: "Lowest average S-Rank pity (min 10 pulls, 1 S-Rank)",
	},
	{
		id: "five_star_rate",
		label: "Highest S-Rank Rate",
		description: "Best S-Rank drop rate (min 20 pulls)",
	},
	{
		id: "win_5050",
		label: "Best 50/50 Win Rate",
		description:
			"Exclusive Channel 50/50 win rate (min 2 non-guaranteed S-Ranks)",
	},
	{
		id: "total_pulls",
		label: "Most Pulls",
		description: "Total signal searches in this server",
	},
	{
		id: "total_5_stars",
		label: "Most S-Ranks",
		description: "Total S-Rank drops in this server",
	},
]);

const LABELS = Object.freeze({
	characterBanner: "Exclusive Channel",
	weaponBanner: "W-Engine Channel",
	highRarity: "S-Rank",
	midRarity: "A-Rank",
	lowRarity: "B-Rank",
	hasRadiance: false,
	pullVerb: "Search",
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
	const pityBefore = db.getPity(userId, "zzz", banner.type);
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
		game: "zzz",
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
	id: "zzz",
	displayName: "Zenless Zone Zero",
	getActiveBanners,
	rollBatch,
	getPityPools: () => PITY_POOLS,
	getLeaderboardMetrics: () => LEADERBOARD_METRICS,
	getPalette: () => PALETTE,
	getLabels: () => LABELS,
};
