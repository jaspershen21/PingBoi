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
	"hsr-pool.json"
);

const STAR_RAIL_RES_BASE =
	"https://raw.githubusercontent.com/Mar-7th/StarRailRes/master";
const POOL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POOL_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

const STANDARD_5_CHAR_NAMES = new Set(
	defaultPool.standard5Chars.map((c) => c.name.toLowerCase())
);
const STANDARD_5_LC_NAMES = new Set(
	defaultPool.standard5Weapons.map((w) => w.name.toLowerCase())
);

let inFlightPoolLoad = null;
let lastFailureAt = null;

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

async function fetchRemotePool(fetchImpl, now) {
	const [charRes, lcRes] = await Promise.all([
		fetchImpl(`${STAR_RAIL_RES_BASE}/index_new/en/characters.json`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
		fetchImpl(`${STAR_RAIL_RES_BASE}/index_new/en/light_cones.json`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
	]);

	if (!charRes.ok || !lcRes.ok) {
		throw new Error("Failed to fetch StarRailRes pool data");
	}

	const [charsJson, lcsJson] = await Promise.all([
		charRes.json(),
		lcRes.json(),
	]);

	const iconIndex = {};
	const standard5Chars = [];
	const standard4Chars = [];

	for (const c of Object.values(charsJson ?? {})) {
		if (!c?.name || !c?.icon) continue;
		const key = c.name.toLowerCase();
		const entry = {
			id: String(c.id),
			name: c.name,
			type: "character",
			rarity: c.rarity,
			iconUrl: `${STAR_RAIL_RES_BASE}/${c.icon}`,
		};
		iconIndex[key] = entry;
		if (c.rarity === 5 && STANDARD_5_CHAR_NAMES.has(key)) {
			standard5Chars.push(entry);
		} else if (c.rarity === 4 && Number(c.id) < 8000) {
			standard4Chars.push(entry);
		}
	}

	const standard5Weapons = [];
	const standard4Weapons = [];
	const weapons3 = [];

	for (const w of Object.values(lcsJson ?? {})) {
		if (!w?.name || !w?.icon) continue;
		const key = w.name.toLowerCase();
		const entry = {
			id: String(w.id),
			name: w.name,
			type: "weapon",
			rarity: w.rarity,
			iconUrl: `${STAR_RAIL_RES_BASE}/${w.icon}`,
		};
		iconIndex[key] = entry;
		if (w.rarity === 5 && STANDARD_5_LC_NAMES.has(key)) {
			standard5Weapons.push(entry);
		} else if (
			w.rarity === 4 &&
			Number(w.id) >= 21000 &&
			Number(w.id) < 22000
		) {
			standard4Weapons.push(entry);
		} else if (w.rarity === 3) {
			weapons3.push(entry);
		}
	}

	return {
		updatedAt: now,
		standard5Chars:
			standard5Chars.length > 0
				? standard5Chars
				: defaultPool.standard5Chars,
		standard5Weapons:
			standard5Weapons.length > 0
				? standard5Weapons
				: defaultPool.standard5Weapons,
		standard4Chars:
			standard4Chars.length > 0
				? standard4Chars
				: defaultPool.standard4Chars,
		standard4Weapons:
			standard4Weapons.length > 0
				? standard4Weapons
				: defaultPool.standard4Weapons,
		weapons3: weapons3.length > 0 ? weapons3 : defaultPool.weapons3,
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
			const refreshed = await fetchRemotePool(fetchImpl, now);
			writeJsonAtomic(cachePath, refreshed);
			lastFailureAt = null;
			return refreshed;
		} catch {
			lastFailureAt = now;
			if (isValidPool(cached)) return cached;
			return { ...defaultPool, iconIndex: {} };
		} finally {
			inFlightPoolLoad = null;
		}
	})();

	return inFlightPoolLoad;
}

module.exports = {
	DEFAULT_POOL_CACHE_PATH,
	getStandardPool,
};
