const {
	pickRandom,
	sortPullResults,
	toResult,
} = require("../hoyoverse-utils.js");

function getFiveStarRate(bannerType, nextPity5) {
	if (bannerType === "weapon_event") {
		if (nextPity5 >= 80) return 1;
		if (nextPity5 <= 65) return 0.008;
		return Math.min(1, 0.008 + (nextPity5 - 65) * 0.07);
	}
	if (nextPity5 >= 90) return 1;
	if (nextPity5 <= 73) return 0.006;
	return Math.min(1, 0.006 + (nextPity5 - 73) * 0.06);
}

function getFourStarRate(bannerType, nextPity4) {
	if (bannerType === "weapon_event") {
		if (nextPity4 >= 10) return 1;
		if (nextPity4 === 9) return 0.666;
		return 0.066;
	}
	if (nextPity4 >= 10) return 1;
	if (nextPity4 === 9) return 0.561;
	return 0.051;
}

function rollSingle(banner, pool, state, rng = Math.random, now = Date.now()) {
	const nextPity5 = state.pity5 + 1;
	const nextPity4 = state.pity4 + 1;
	const rate5 = getFiveStarRate(banner.type, nextPity5);
	const rate4 = getFourStarRate(banner.type, nextPity4);
	const roll = rng();

	const nextState = {
		pity5: nextPity5,
		pity4: nextPity4,
		guaranteed5: state.guaranteed5,
		guaranteed4: state.guaranteed4,
		specialCounter: 0,
	};

	if (roll < rate5) {
		nextState.pity5 = 0;
		const isWeapon = banner.type === "weapon_event";
		const featuredChance = isWeapon ? 0.75 : 0.5;
		let item;
		let isFeatured = false;
		let wasGuaranteed = false;

		if (state.guaranteed5) {
			item = pickRandom(banner.featured5, rng);
			isFeatured = true;
			wasGuaranteed = true;
			nextState.guaranteed5 = false;
		} else if (rng() < featuredChance) {
			item = pickRandom(banner.featured5, rng);
			isFeatured = true;
			nextState.guaranteed5 = false;
		} else {
			item = pickRandom(
				isWeapon ? pool.standard5Weapons : pool.standard5Chars,
				rng
			);
			nextState.guaranteed5 = true;
		}

		return {
			result: toResult(item, {
				pityCount: nextPity5,
				fourStarPity: nextPity4,
				isFeatured,
				wasGuaranteed,
				wasSpecialWin: false,
				createdAt: now,
			}),
			nextState,
		};
	}

	if (roll < rate5 + rate4) {
		nextState.pity4 = 0;
		const featuredChance = banner.type === "weapon_event" ? 0.75 : 0.5;
		let item;
		let isFeatured = false;
		let wasGuaranteed = false;

		if (state.guaranteed4 && banner.featured4.length > 0) {
			item = pickRandom(banner.featured4, rng);
			isFeatured = true;
			wasGuaranteed = true;
			nextState.guaranteed4 = false;
		} else if (banner.featured4.length > 0 && rng() < featuredChance) {
			item = pickRandom(banner.featured4, rng);
			isFeatured = true;
			nextState.guaranteed4 = false;
		} else {
			const offBanner4 = [
				...pool.standard4Chars,
				...pool.standard4Weapons,
			];
			item = pickRandom(offBanner4, rng);
			nextState.guaranteed4 = banner.featured4.length > 0;
		}

		return {
			result: toResult(item, {
				pityCount: nextPity5,
				fourStarPity: nextPity4,
				isFeatured,
				wasGuaranteed,
				wasSpecialWin: false,
				createdAt: now,
			}),
			nextState,
		};
	}

	const item = pickRandom(pool.weapons3, rng);
	return {
		result: toResult(item, {
			pityCount: nextPity5,
			fourStarPity: nextPity4,
			isFeatured: false,
			wasGuaranteed: false,
			wasSpecialWin: false,
			createdAt: now,
		}),
		nextState,
	};
}

function rollBatchState(
	banner,
	pool,
	state,
	count,
	rng = Math.random,
	now = Date.now()
) {
	const results = [];
	let current = { ...state };
	for (let i = 0; i < count; i++) {
		const step = rollSingle(banner, pool, current, rng, now + i);
		results.push(step.result);
		current = step.nextState;
	}
	return { results, nextState: current };
}

module.exports = {
	getFiveStarRate,
	getFourStarRate,
	rollSingle,
	rollBatchState,
	sortPullResults,
};
