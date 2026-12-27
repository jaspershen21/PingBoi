const { getActiveBanners } = require("./banners.js");
const { getStandardPool } = require("./pool.js");
const { rollBatchState, sortPullResults } = require("./simulator.js");

const PALETTE = Object.freeze({
	3: { hex: "#3B82F6", colorInt: 0x3b82f6, glow: "#BFDBFE" },
	4: { hex: "#A855F7", colorInt: 0xa855f7, glow: "#E9D5FF" },
	5: { hex: "#F5C542", colorInt: 0xf5c542, glow: "#FFF1A8" },
	6: { hex: "#FF7A18", colorInt: 0xff7a18, glow: "#FFD09E" },
});

const PITY_POOLS = Object.freeze([
	{
		id: "standard",
		label: "Standard Headhunting",
		maxPity: 99,
		guaranteeLabel: "150-Pull Debut Guarantee (SINGLE)",
	},
	{
		id: "limited",
		label: "Limited Headhunting",
		maxPity: 99,
		guaranteeLabel: "70% Featured 6★ (Separate Pity)",
	},
]);

const LEADERBOARD_METRICS = Object.freeze([
	{
		id: "avg_5_pity",
		label: "Luckiest Avg 6★ Pity",
		description: "Lowest average 6★ pity (min 10 pulls, 1 six-star)",
	},
	{
		id: "five_star_rate",
		label: "Highest 6★ Rate",
		description: "Best 6★ drop rate (min 20 pulls)",
	},
	{
		id: "win_5050",
		label: "Best 6★ Rate-Up Win Rate",
		description: "Standard 6★ rate-up wins (min 2 non-guaranteed 6★s)",
	},
	{
		id: "total_pulls",
		label: "Most Pulls",
		description: "Total headhunting attempts in this server",
	},
	{
		id: "total_5_stars",
		label: "Most 6★s",
		description: "Total 6★ operators pulled in this server",
	},
]);

const LABELS = Object.freeze({
	characterBanner: "Standard Headhunting",
	weaponBanner: "Limited Headhunting",
	highRarity: "6★",
	midRarity: "5★",
	lowRarity: "4★/3★",
	hasRadiance: false,
	isSixStarGame: true,
	pullVerb: "Headhunt",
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
	const pityPool = banner.pityPool ?? banner.type;
	const pityBefore = db.getPity(userId, "arknights", pityPool);
	const bannerStateBefore = db.getBannerPullState(
		userId,
		"arknights",
		banner.id
	);

	const { results, nextPityState, nextBannerState } = rollBatchState(
		banner,
		resolvedPool,
		pityBefore,
		bannerStateBefore,
		count,
		rng,
		now
	);

	db.recordBatch({
		userId,
		guildId,
		game: "arknights",
		banner: { ...banner, pityPool },
		results,
		pityAfter: nextPityState,
	});

	return {
		results,
		sortedResults: sortPullResults(results),
		pityBefore,
		pityAfter: nextPityState,
		bannerStateBefore,
		bannerStateAfter: nextBannerState,
	};
}

module.exports = {
	id: "arknights",
	displayName: "Arknights",
	getActiveBanners,
	rollBatch,
	getPityPools: () => PITY_POOLS,
	getLeaderboardMetrics: () => LEADERBOARD_METRICS,
	getPalette: () => PALETTE,
	getLabels: () => LABELS,
};
