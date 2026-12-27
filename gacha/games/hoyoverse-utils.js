const { readJsonIfExists, writeJsonAtomic } = require("../cache.js");

class BannerUnavailableError extends Error {
	constructor(message) {
		super(message);
		this.name = "BannerUnavailableError";
	}
}

function slugify(name) {
	return String(name ?? "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_|_$/g, "");
}

function pickRandom(list, rng) {
	if (!list || list.length === 0) {
		throw new Error("Cannot pick from an empty item pool.");
	}
	const idx = Math.floor(rng() * list.length);
	return list[Math.min(idx, list.length - 1)];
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
		wasSpecialWin: meta.wasSpecialWin ?? false,
		createdAt: meta.createdAt,
	};
}

function decodeHtmlEntities(text) {
	return text
		.replace(/&nbsp;/gi, " ")
		.replace(/&ldquo;|&rdquo;|&#34;|&quot;/gi, '"')
		.replace(/&lsquo;|&rsquo;|&#39;|&#x27;|&apos;/gi, "'")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
		.replace(/&#x([0-9a-f]+);/gi, (_m, hex) =>
			String.fromCodePoint(Number.parseInt(hex, 16))
		);
}

function stripHtml(html) {
	if (!html || typeof html !== "string") return "";
	return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
}

function parseHoYoTimestamp(raw, offsetStr = "-05:00") {
	if (typeof raw === "number" && Number.isFinite(raw)) return raw;
	if (!raw || typeof raw !== "string") return null;
	const trimmed = raw.trim();
	const normalized = trimmed.replace(/\//g, "-").replace(" ", "T");
	const hasTz = /[zZ]|[+-]\d{2}:\d{2}$/.test(normalized);
	const candidate = hasTz ? normalized : `${normalized}${offsetStr}`;
	const parsed = Date.parse(candidate);
	return Number.isFinite(parsed) ? parsed : null;
}

function buildPoolLookup(pool) {
	const map = new Map();
	if (!pool) return map;
	const lists = [
		pool.standard5Chars,
		pool.standard5Weapons,
		pool.standard4Chars,
		pool.standard4Weapons,
		pool.weapons3,
	];
	for (const list of lists) {
		if (!Array.isArray(list)) continue;
		for (const item of list) {
			map.set(item.name.toLowerCase(), item);
		}
	}
	if (pool.iconIndex && typeof pool.iconIndex === "object") {
		for (const [key, item] of Object.entries(pool.iconIndex)) {
			if (!map.has(key)) {
				map.set(key, item);
			}
		}
	}
	return map;
}

function enrichItem(name, type, rarity, poolLookup) {
	const existing = poolLookup.get(name.toLowerCase());
	if (existing) {
		return {
			id: existing.id,
			name: existing.name,
			type: existing.type ?? type,
			rarity,
			iconUrl: existing.iconUrl ?? null,
		};
	}
	return {
		id: slugify(name),
		name,
		type,
		rarity,
		iconUrl: null,
	};
}

function isValidItem(item) {
	return Boolean(
		item &&
			typeof item.id === "string" &&
			item.id.length > 0 &&
			typeof item.name === "string" &&
			item.name.length > 0 &&
			(item.type === "character" || item.type === "weapon") &&
			(item.rarity === 4 || item.rarity === 5)
	);
}

function isValidBanner(banner, { allowEmptyFeatured4 = false } = {}) {
	return Boolean(
		banner &&
			typeof banner.id === "string" &&
			banner.id.length > 0 &&
			(banner.type === "character_event" ||
				banner.type === "weapon_event") &&
			typeof banner.name === "string" &&
			banner.name.length > 0 &&
			typeof banner.startsAt === "number" &&
			typeof banner.endsAt === "number" &&
			banner.endsAt > banner.startsAt &&
			Array.isArray(banner.featured5) &&
			banner.featured5.length > 0 &&
			banner.featured5.every(isValidItem) &&
			Array.isArray(banner.featured4) &&
			(allowEmptyFeatured4 || banner.featured4.length > 0) &&
			banner.featured4.every(isValidItem)
	);
}

function validateBannerList(
	data,
	now,
	requireActive,
	requireAllActive = false,
	opts = {}
) {
	const list = Array.isArray(data) ? data : data?.banners;
	if (!Array.isArray(list) || list.length === 0) return null;
	if (!list.every((b) => isValidBanner(b, opts))) return null;
	if (requireAllActive) {
		const allActive = list.every(
			(b) => now >= b.startsAt && now < b.endsAt
		);
		return allActive ? list : null;
	}
	if (requireActive) {
		const active = list.filter((b) => now >= b.startsAt && now < b.endsAt);
		return active.length > 0 ? active : null;
	}
	return list;
}

async function resolveCachedBanners({
	gameLabel,
	now,
	ttlMs,
	overridePath,
	cachePath,
	fetchLive,
	allowEmptyFeatured4 = false,
	logErrors = false,
}) {
	const opts = { allowEmptyFeatured4 };

	const overrideData = readJsonIfExists(overridePath);
	const overrideBanners = validateBannerList(
		overrideData,
		now,
		true,
		false,
		opts
	);
	if (overrideBanners) {
		return { banners: overrideBanners, isStale: false, source: "override" };
	}

	const cachedData = readJsonIfExists(cachePath);
	const freshBanners =
		cachedData &&
		typeof cachedData.fetchedAt === "number" &&
		now - cachedData.fetchedAt < ttlMs
			? validateBannerList(cachedData, now, true, true, opts)
			: null;
	if (freshBanners) {
		return { banners: freshBanners, isStale: false, source: "cache" };
	}

	try {
		const liveBanners = await fetchLive();
		writeJsonAtomic(cachePath, { fetchedAt: now, banners: liveBanners });
		return { banners: liveBanners, isStale: false, source: "live" };
	} catch (error) {
		if (logErrors) {
			console.error(
				`[gacha/${gameLabel}] Live banner refresh failed:`,
				error?.message ?? error
			);
		}
		const staleBanners = validateBannerList(
			cachedData,
			now,
			false,
			false,
			opts
		);
		if (staleBanners) {
			return {
				banners: staleBanners,
				isStale: true,
				source: "stale_cache",
			};
		}
		throw new BannerUnavailableError(
			`${gameLabel} banner data is temporarily unavailable. Please try again later.`
		);
	}
}

module.exports = {
	BannerUnavailableError,
	slugify,
	pickRandom,
	sortPullResults,
	toResult,
	decodeHtmlEntities,
	stripHtml,
	parseHoYoTimestamp,
	buildPoolLookup,
	enrichItem,
	isValidBanner,
	validateBannerList,
	resolveCachedBanners,
};
