const {
	pickRandom,
	sortPullResults,
	toResult,
} = require("../hoyoverse-utils.js");

function getSixStarRate(nextPity6) {
	if (nextPity6 >= 99) return 1;
	if (nextPity6 <= 50) return 0.02;
	return Math.min(1, 0.02 + (nextPity6 - 50) * 0.02);
}

function rollSingle(
	banner,
	pool,
	pityState,
	bannerState,
	rng = Math.random,
	now = Date.now()
) {
	const nextPity6 = pityState.pity5 + 1;
	const nextBannerPulls = bannerState.bannerPulls + 1;
	const rate6 = getSixStarRate(nextPity6);
	const rate5 = 0.08;
	const rate4 = 0.5;

	let rarity;
	const roll = rng();
	if (roll < rate6) rarity = 6;
	else if (roll < rate6 + rate5) rarity = 5;
	else if (roll < rate6 + rate5 + rate4) rarity = 4;
	else rarity = 3;

	// One-time per-banner guarantee: at least one 5★+ within the first 10 pulls.
	if (!bannerState.hasPulled5Plus && nextBannerPulls === 10 && rarity < 5) {
		rarity = 5;
	}

	const nextPityState = {
		pity5: rarity === 6 ? 0 : nextPity6,
		pity4: rarity >= 5 ? 0 : pityState.pity4 + 1,
		guaranteed5: pityState.guaranteed5,
		guaranteed4: pityState.guaranteed4,
		specialCounter: 0,
	};

	const nextBannerState = {
		bannerPulls: nextBannerPulls,
		hasPulled5Plus: bannerState.hasPulled5Plus || rarity >= 5,
		hasPulledFeatured6: bannerState.hasPulledFeatured6,
	};

	let item;
	let isFeatured = false;
	let wasGuaranteed = false;

	if (rarity === 6) {
		const hasFeatured6 =
			Array.isArray(banner.featured6) && banner.featured6.length > 0;
		const isSingle150Guar =
			banner.ruleType === "SINGLE" &&
			hasFeatured6 &&
			!bannerState.hasPulledFeatured6 &&
			bannerState.bannerPulls >= 150;
		const featuredChance = banner.type === "limited" ? 0.7 : 0.5;

		if (isSingle150Guar) {
			item = pickRandom(banner.featured6, rng);
			isFeatured = true;
			wasGuaranteed = true;
		} else if (hasFeatured6 && rng() < featuredChance) {
			item = pickRandom(banner.featured6, rng);
			isFeatured = true;
		} else {
			item = pickRandom(pool.chars6, rng);
		}

		if (isFeatured) {
			nextBannerState.hasPulledFeatured6 = true;
		}
	} else if (rarity === 5) {
		const hasFeatured5 =
			Array.isArray(banner.featured5) && banner.featured5.length > 0;
		if (hasFeatured5 && rng() < 0.5) {
			item = pickRandom(banner.featured5, rng);
			isFeatured = true;
		} else {
			item = pickRandom(pool.chars5, rng);
		}
	} else if (rarity === 4) {
		const hasFeatured4 =
			Array.isArray(banner.featured4) && banner.featured4.length > 0;
		if (hasFeatured4 && rng() < 0.2) {
			item = pickRandom(banner.featured4, rng);
			isFeatured = true;
		} else {
			item = pickRandom(pool.chars4, rng);
		}
	} else {
		item = pickRandom(pool.chars3, rng);
	}

	return {
		result: toResult(item, {
			pityCount: nextPity6,
			fourStarPity: pityState.pity4 + 1,
			isFeatured,
			wasGuaranteed,
			wasSpecialWin: false,
			createdAt: now,
		}),
		nextPityState,
		nextBannerState,
	};
}

function rollBatchState(
	banner,
	pool,
	pityState,
	bannerState,
	count,
	rng = Math.random,
	now = Date.now()
) {
	const results = [];
	let currentPity = { ...pityState };
	let currentBanner = { ...bannerState };
	for (let i = 0; i < count; i++) {
		const step = rollSingle(
			banner,
			pool,
			currentPity,
			currentBanner,
			rng,
			now + i
		);
		results.push(step.result);
		currentPity = step.nextPityState;
		currentBanner = step.nextBannerState;
	}
	return {
		results,
		nextPityState: currentPity,
		nextBannerState: currentBanner,
	};
}

module.exports = {
	getSixStarRate,
	rollSingle,
	rollBatchState,
	sortPullResults,
};
