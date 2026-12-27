// Exact Markov chain equilibrium: [0, 0, 0, 1] yields 55.00% effective non-guaranteed win rate.
const RADIANCE_TRIGGER_CHANCE = [0, 0, 0, 1];

function pickRandom(list, rng) {
	if (!list || list.length === 0) {
		throw new Error("Cannot pick from an empty item pool.");
	}
	const idx = Math.floor(rng() * list.length);
	return list[Math.min(idx, list.length - 1)];
}

function getFiveStarRate(bannerType, nextPity5) {
	if (bannerType === "weapon_event") {
		if (nextPity5 >= 80) return 1;
		if (nextPity5 <= 62) return 0.007;
		return Math.min(1, 0.007 + (nextPity5 - 62) * 0.07);
	}
	if (nextPity5 >= 90) return 1;
	if (nextPity5 <= 73) return 0.006;
	return Math.min(1, 0.006 + (nextPity5 - 73) * 0.06);
}

function getFourStarRate(bannerType, nextPity4) {
	if (bannerType === "weapon_event") {
		if (nextPity4 >= 9) return 1;
		if (nextPity4 === 8) return 0.66;
		return 0.06;
	}
	if (nextPity4 >= 10) return 1;
	if (nextPity4 === 9) return 0.561;
	return 0.051;
}

function shouldTriggerCapturingRadiance(specialCounter, rng) {
	const index = Math.max(0, Math.min(specialCounter, 3));
	const chance = RADIANCE_TRIGGER_CHANCE[index];
	if (chance <= 0) return false;
	if (chance >= 1) return true;
	return rng() < chance;
}

function toResult(item, meta) {
	return {
		itemId: item.id,
		itemName: item.name,
		itemType: item.type,
		iconUrl: item.iconUrl ?? null,
		rarity: item.rarity,
		pityCount: meta.pityCount,
		fourStarPity: meta.fourStarPity,
		isFeatured: meta.isFeatured,
		wasGuaranteed: meta.wasGuaranteed,
		wasSpecialWin: meta.wasSpecialWin,
		createdAt: meta.createdAt,
	};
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
		specialCounter: state.specialCounter,
	};

	if (roll < rate5) {
		nextState.pity5 = 0;
		let item;
		let isFeatured = false;
		let wasGuaranteed = false;
		let wasSpecialWin = false;

		if (banner.type === "weapon_event") {
			if (state.guaranteed5) {
				item = pickRandom(banner.featured5, rng);
				isFeatured = true;
				wasGuaranteed = true;
				nextState.guaranteed5 = false;
			} else if (rng() < 0.75) {
				item = pickRandom(banner.featured5, rng);
				isFeatured = true;
				nextState.guaranteed5 = false;
			} else {
				item = pickRandom(pool.standard5Weapons, rng);
				nextState.guaranteed5 = true;
			}
		} else if (state.guaranteed5) {
			item = pickRandom(banner.featured5, rng);
			isFeatured = true;
			wasGuaranteed = true;
			nextState.guaranteed5 = false;
			// Guaranteed 5★ leaves specialCounter unchanged.
		} else if (rng() < 0.5) {
			item = pickRandom(banner.featured5, rng);
			isFeatured = true;
			nextState.guaranteed5 = false;
			nextState.specialCounter = Math.max(0, state.specialCounter - 1);
		} else if (shouldTriggerCapturingRadiance(state.specialCounter, rng)) {
			item = pickRandom(banner.featured5, rng);
			isFeatured = true;
			wasSpecialWin = true;
			nextState.guaranteed5 = false;
			nextState.specialCounter = 0;
		} else {
			item = pickRandom(pool.standard5Chars, rng);
			nextState.guaranteed5 = true;
			nextState.specialCounter = state.specialCounter + 1;
		}

		return {
			result: toResult(item, {
				pityCount: nextPity5,
				fourStarPity: nextPity4,
				isFeatured,
				wasGuaranteed,
				wasSpecialWin,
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

		if (state.guaranteed4) {
			item = pickRandom(banner.featured4, rng);
			isFeatured = true;
			wasGuaranteed = true;
			nextState.guaranteed4 = false;
		} else if (rng() < featuredChance) {
			item = pickRandom(banner.featured4, rng);
			isFeatured = true;
			nextState.guaranteed4 = false;
		} else {
			const offBanner4 = [
				...pool.standard4Chars,
				...pool.standard4Weapons,
			];
			item = pickRandom(offBanner4, rng);
			nextState.guaranteed4 = true;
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

function sortPullResults(results) {
	return results
		.map((item, index) => ({ item, index }))
		.sort((a, b) => {
			if (a.item.rarity !== b.item.rarity) {
				return b.item.rarity - a.item.rarity;
			}
			const aChar = a.item.itemType === "character" ? 0 : 1;
			const bChar = b.item.itemType === "character" ? 0 : 1;
			if (aChar !== bChar) return aChar - bChar;
			return a.index - b.index;
		})
		.map((entry) => entry.item);
}

module.exports = {
	getFiveStarRate,
	getFourStarRate,
	shouldTriggerCapturingRadiance,
	rollSingle,
	rollBatchState,
	sortPullResults,
};
