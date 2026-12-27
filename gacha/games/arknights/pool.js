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
	"arknights-pool.json"
);

const CHAR_TABLE_URL =
	"https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/character_table.json";
const AVATAR_BASE =
	"https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/avatar";

const POOL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POOL_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;

let inFlightPoolLoad = null;
let lastFailureAt = null;

function mapAkRarity(raw) {
	if (raw === "TIER_6" || raw === 5) return 6;
	if (raw === "TIER_5" || raw === 4) return 5;
	if (raw === "TIER_4" || raw === 3) return 4;
	if (raw === "TIER_3" || raw === 2) return 3;
	return 0;
}

function buildAllByName(pool) {
	const map = {};
	for (const list of [pool.chars6, pool.chars5, pool.chars4, pool.chars3]) {
		for (const op of list ?? []) {
			map[op.name.toLowerCase()] = op;
		}
	}
	return map;
}

function isValidPool(pool) {
	return Boolean(
		pool &&
			Array.isArray(pool.chars6) &&
			pool.chars6.length > 0 &&
			Array.isArray(pool.chars5) &&
			pool.chars5.length > 0 &&
			Array.isArray(pool.chars4) &&
			pool.chars4.length > 0 &&
			Array.isArray(pool.chars3) &&
			pool.chars3.length > 0
	);
}

async function fetchRemotePool(fetchImpl, now) {
	const res = await fetchImpl(CHAR_TABLE_URL, {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!res.ok) {
		throw new Error(
			`Arknights character_table returned HTTP ${res.status}`
		);
	}

	const table = await res.json();
	const chars6 = [];
	const chars5 = [];
	const chars4 = [];
	const chars3 = [];
	const allByName = {};

	for (const [id, data] of Object.entries(table ?? {})) {
		if (!id.startsWith("char_") || !data?.name) continue;
		if (data.profession === "TOKEN" || data.profession === "TRAP") continue;
		const rarity = mapAkRarity(data.rarity);
		if (rarity < 3) continue;

		const op = {
			id,
			name: data.name,
			type: "character",
			rarity,
			iconUrl: `${AVATAR_BASE}/${id}.png`,
		};
		allByName[data.name.toLowerCase()] = op;

		if (data.isNotObtainable) continue;
		if (rarity === 6) chars6.push(op);
		else if (rarity === 5) chars5.push(op);
		else if (rarity === 4) chars4.push(op);
		else if (rarity === 3) chars3.push(op);
	}

	return {
		updatedAt: now,
		chars6: chars6.length > 0 ? chars6 : defaultPool.chars6,
		chars5: chars5.length > 0 ? chars5 : defaultPool.chars5,
		chars4: chars4.length > 0 ? chars4 : defaultPool.chars4,
		chars3: chars3.length > 0 ? chars3 : defaultPool.chars3,
		allByName,
	};
}

function getFallbackPool() {
	return {
		...defaultPool,
		allByName: buildAllByName(defaultPool),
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
		return isValidPool(cached) ? cached : getFallbackPool();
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
			return isValidPool(cached) ? cached : getFallbackPool();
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
