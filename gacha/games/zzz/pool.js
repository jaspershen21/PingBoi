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
	"zzz-pool.json"
);

const ENKA_STORE_BASE =
	"https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/zzz";
const ENKA_ICON_BASE = "https://enka.network";
const POOL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POOL_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

const STANDARD_5_CHAR_NAMES = new Set(
	defaultPool.standard5Chars.map((c) => c.name.toLowerCase())
);
const STANDARD_5_WEAPON_NAMES = new Set(
	defaultPool.standard5Weapons.map((w) => w.name.toLowerCase())
);

let inFlightPoolLoad = null;
let lastFailureAt = null;

function mapEnkaRarity(enkaRarity) {
	if (enkaRarity === 4) return 5;
	if (enkaRarity === 3) return 4;
	return 3;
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

function toEnkaIconUrl(relPath) {
	if (!relPath || typeof relPath !== "string") return null;
	if (relPath.startsWith("http")) return relPath;
	return `${ENKA_ICON_BASE}${relPath.startsWith("/") ? "" : "/"}${relPath}`;
}

async function fetchRemotePool(fetchImpl, now) {
	const [avatarRes, weaponRes, locsRes] = await Promise.all([
		fetchImpl(`${ENKA_STORE_BASE}/avatars.json`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
		fetchImpl(`${ENKA_STORE_BASE}/weapons.json`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
		fetchImpl(`${ENKA_STORE_BASE}/locs.json`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
	]);

	if (!avatarRes.ok || !weaponRes.ok || !locsRes.ok) {
		throw new Error("Failed to fetch ZZZ EnkaNetwork store data");
	}

	const [avatarsJson, weaponsJson, locsJson] = await Promise.all([
		avatarRes.json(),
		weaponRes.json(),
		locsRes.json(),
	]);
	const en = locsJson?.en ?? {};

	const iconIndex = {};
	const standard5Chars = [];
	const standard4Chars = [];

	for (const [id, a] of Object.entries(avatarsJson ?? {})) {
		const name = en[a?.Name];
		if (!name) continue;
		const rarity = mapEnkaRarity(a.Rarity);
		const entry = {
			id,
			name,
			type: "character",
			rarity,
			iconUrl: toEnkaIconUrl(a.CircleIcon || a.Image),
		};
		const key = name.toLowerCase();
		iconIndex[key] = entry;
		if (rarity === 5 && STANDARD_5_CHAR_NAMES.has(key)) {
			standard5Chars.push(entry);
		} else if (rarity === 4) {
			standard4Chars.push(entry);
		}
	}

	const standard5Weapons = [];
	const standard4Weapons = [];
	const weapons3 = [];

	for (const [id, w] of Object.entries(weaponsJson ?? {})) {
		const name = en[w?.ItemName];
		if (!name) continue;
		const rarity = mapEnkaRarity(w.Rarity);
		const entry = {
			id,
			name,
			type: "weapon",
			rarity,
			iconUrl: toEnkaIconUrl(w.ImagePath),
		};
		const key = name.toLowerCase();
		iconIndex[key] = entry;
		if (rarity === 5 && STANDARD_5_WEAPON_NAMES.has(key)) {
			standard5Weapons.push(entry);
		} else if (rarity === 4) {
			standard4Weapons.push(entry);
		} else if (rarity === 3) {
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
