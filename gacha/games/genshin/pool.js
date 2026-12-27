const path = require("node:path");
const { readJsonIfExists, writeJsonAtomic } = require("../../cache.js");
const defaultPool = require("./default-pool.json");

const DEFAULT_POOL_CACHE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"cache",
	"genshin-pool.json"
);

const POOL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POOL_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

let inFlightPoolLoad = null;
let lastFailureAt = null;

function resetPoolState() {
	inFlightPoolLoad = null;
	lastFailureAt = null;
}

const STANDARD_5_CHAR_NAMES = new Set(
	defaultPool.standard5Chars.map((c) => c.name.toLowerCase())
);
const STANDARD_5_WEAPON_NAMES = new Set(
	defaultPool.standard5Weapons.map((w) => w.name.toLowerCase())
);
const STANDARD_4_CHAR_NAMES = new Set(
	defaultPool.standard4Chars.map((c) => c.name.toLowerCase())
);
const STANDARD_4_WEAPON_NAMES = new Set(
	defaultPool.standard4Weapons.map((w) => w.name.toLowerCase())
);
const WEAPON_3_NAMES = new Set(
	defaultPool.weapons3.map((w) => w.name.toLowerCase())
);

function slugify(name) {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_|_$/g, "");
}

function yattaIconUrl(icon) {
	if (!icon || typeof icon !== "string") return null;
	return `https://gi.yatta.moe/assets/UI/${icon}.png`;
}

function mergeByName(baseList, remoteMap) {
	return baseList.map((item) => {
		const remote = remoteMap.get(item.name.toLowerCase());
		if (!remote) return { ...item };
		return {
			id: item.id || slugify(remote.name),
			name: item.name,
			type: item.type,
			rarity: item.rarity,
			iconUrl: remote.iconUrl ?? item.iconUrl ?? null,
		};
	});
}

function isValidPool(pool) {
	return Boolean(
		pool &&
			Array.isArray(pool.standard5Chars) &&
			pool.standard5Chars.length > 0 &&
			Array.isArray(pool.standard5Weapons) &&
			pool.standard5Weapons.length > 0 &&
			Array.isArray(pool.standard4Chars) &&
			pool.standard4Chars.length > 0 &&
			Array.isArray(pool.standard4Weapons) &&
			pool.standard4Weapons.length > 0 &&
			Array.isArray(pool.weapons3) &&
			pool.weapons3.length > 0
	);
}

async function fetchEnrichedPool(fetchImpl) {
	const [avatarRes, weaponRes] = await Promise.all([
		fetchImpl("https://gi.yatta.moe/api/v2/en/avatar", {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
		fetchImpl("https://gi.yatta.moe/api/v2/en/weapon", {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
	]);

	if (!avatarRes.ok || !weaponRes.ok) {
		throw new Error("Failed to fetch Genshin pool metadata from yatta.moe");
	}

	const avatarJson = await avatarRes.json();
	const weaponJson = await weaponRes.json();
	const avatars = Object.values(avatarJson?.data?.items ?? {});
	const weapons = Object.values(weaponJson?.data?.items ?? {});

	const avatarMap = new Map();
	for (const a of avatars) {
		if (!a?.name) continue;
		const key = a.name.toLowerCase();
		if (STANDARD_5_CHAR_NAMES.has(key) || STANDARD_4_CHAR_NAMES.has(key)) {
			avatarMap.set(key, {
				name: a.name,
				iconUrl: yattaIconUrl(a.icon),
			});
		}
	}

	const weaponMap = new Map();
	for (const w of weapons) {
		if (!w?.name) continue;
		const key = w.name.toLowerCase();
		if (
			STANDARD_5_WEAPON_NAMES.has(key) ||
			STANDARD_4_WEAPON_NAMES.has(key) ||
			WEAPON_3_NAMES.has(key)
		) {
			weaponMap.set(key, {
				name: w.name,
				iconUrl: yattaIconUrl(w.icon),
			});
		}
	}

	// Store full remote icon lookup alongside pool lists for featured banner matching
	const iconIndex = {};
	for (const a of avatars) {
		if (a?.name && a?.icon) {
			iconIndex[a.name.toLowerCase()] = {
				id: slugify(a.name),
				name: a.name,
				type: "character",
				rarity: a.rank ?? 5,
				iconUrl: yattaIconUrl(a.icon),
			};
		}
	}
	for (const w of weapons) {
		if (w?.name && w?.icon) {
			iconIndex[w.name.toLowerCase()] = {
				id: slugify(w.name),
				name: w.name,
				type: "weapon",
				rarity: w.rank ?? 5,
				iconUrl: yattaIconUrl(w.icon),
			};
		}
	}

	return {
		updatedAt: Date.now(),
		standard5Chars: mergeByName(defaultPool.standard5Chars, avatarMap),
		standard5Weapons: mergeByName(defaultPool.standard5Weapons, weaponMap),
		standard4Chars: mergeByName(defaultPool.standard4Chars, avatarMap),
		standard4Weapons: mergeByName(defaultPool.standard4Weapons, weaponMap),
		weapons3: mergeByName(defaultPool.weapons3, weaponMap),
		iconIndex,
	};
}

async function getStandardPool({
	cachePath = DEFAULT_POOL_CACHE_PATH,
	fetchImpl = fetch,
	now = Date.now(),
} = {}) {
	const cached = readJsonIfExists(cachePath);
	if (
		isValidPool(cached) &&
		typeof cached.updatedAt === "number" &&
		now - cached.updatedAt < POOL_TTL_MS
	) {
		return cached;
	}

	if (
		lastFailureAt !== null &&
		now - lastFailureAt < POOL_FAILURE_BACKOFF_MS
	) {
		return isValidPool(cached) ? cached : { ...defaultPool, iconIndex: {} };
	}

	if (inFlightPoolLoad) {
		return inFlightPoolLoad;
	}

	inFlightPoolLoad = (async () => {
		try {
			const refreshed = await fetchEnrichedPool(fetchImpl);
			writeJsonAtomic(cachePath, refreshed);
			lastFailureAt = null;
			return refreshed;
		} catch {
			lastFailureAt = now;
			if (isValidPool(cached)) {
				return cached;
			}
			return {
				...defaultPool,
				iconIndex: {},
			};
		} finally {
			inFlightPoolLoad = null;
		}
	})();

	return inFlightPoolLoad;
}

module.exports = {
	POOL_TTL_MS,
	POOL_FAILURE_BACKOFF_MS,
	DEFAULT_POOL_CACHE_PATH,
	getStandardPool,
	resetPoolState,
	slugify,
};
