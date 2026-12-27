const path = require("node:path");
const { readJsonIfExists, writeJsonAtomic } = require("../../cache.js");
const { getStandardPool, slugify } = require("./pool.js");

// Single configurable target region for HoYoverse announcement rotation checks.
const REGION = "os_usa";
const REGION_OFFSET_STR = "-05:00";
const REGION_SAMPLE_UIDS = {
	os_usa: "600000001",
	os_euro: "700000001",
	os_asia: "800000001",
	os_cht: "900000001",
};

const BANNER_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

const DEFAULT_CACHE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"cache",
	"genshin-banners.json"
);
const DEFAULT_OVERRIDE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"overrides",
	"genshin-banners.json"
);

class BannerUnavailableError extends Error {
	constructor(message) {
		super(message);
		this.name = "BannerUnavailableError";
	}
}

function buildAnnUrl(endpoint) {
	const params = new URLSearchParams({
		game: "hk4e",
		game_biz: "hk4e_global",
		lang: "en",
		bundle_id: "hk4e_global",
		channel_id: "1",
		level: "60",
		platform: "pc",
		region: REGION,
		uid: REGION_SAMPLE_UIDS[REGION] ?? "600000001",
	});
	return `https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/${endpoint}?${params}`;
}

function decodeHtmlEntities(text) {
	return text
		.replace(/&nbsp;/gi, " ")
		.replace(/&ldquo;|&rdquo;|&#34;|&quot;/gi, '"')
		.replace(/&lsquo;|&rsquo;|&#39;|&#x27;|&apos;/gi, "'")
		.replace(/&amp;/gi, "&")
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

function parseHoYoTimestamp(raw) {
	if (typeof raw === "number" && Number.isFinite(raw)) return raw;
	if (!raw || typeof raw !== "string") return null;
	const trimmed = raw.trim();
	// Convert "YYYY-MM-DD HH:MM:SS" or "YYYY/MM/DD HH:MM" into ISO with region offset
	const normalized = trimmed.replace(/\//g, "-").replace(" ", "T");
	const hasTz = /[zZ]|[+-]\d{2}:\d{2}$/.test(normalized);
	const candidate = hasTz ? normalized : `${normalized}${REGION_OFFSET_STR}`;
	const parsed = Date.parse(candidate);
	return Number.isFinite(parsed) ? parsed : null;
}

function extractQuotedNames(text) {
	const names = [];
	const seen = new Set();
	const regex = /["“]([^"”]+)["”]/g;
	for (const match of text.matchAll(regex)) {
		const cleaned = match[1].trim();
		const key = cleaned.toLowerCase();
		if (cleaned && !seen.has(key)) {
			seen.add(key);
			names.push(cleaned);
		}
	}
	return names;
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

function extractNamesFromClause(clause) {
	const names = [];
	const seen = new Set();

	// Official HoYo format for characters: "Epithet" Real Name (Element)
	const epithetRegex = /["“][^"”]+["”]\s+([^(),.;!"]+?\s*)\s*\([^)]+\)/g;
	for (const match of clause.matchAll(epithetRegex)) {
		const cleaned = match[1].trim();
		const key = cleaned.toLowerCase();
		if (cleaned && !seen.has(key)) {
			seen.add(key);
			names.push(cleaned);
		}
	}

	if (names.length > 0) return names;

	// Fallback for plain quoted names (weapons or simplified notices)
	return extractQuotedNames(clause);
}

function cleanTableItemName(raw) {
	const text = stripHtml(raw);
	if (!text) return "";
	// Character format: "Epithet" Real Name (Element)
	const epithetMatch = /^["“][^"”]+["”]\s+(.+?)\s*\([^)]+\)\s*$/.exec(text);
	if (epithetMatch) return epithetMatch[1].trim();
	// Weapon format: Weapon Name (WeaponType)
	const suffixMatch = /^(.+?)\s*\([^)]+\)\s*$/.exec(text);
	if (suffixMatch) return suffixMatch[1].trim();
	return text;
}

function extractCellLines(cellHtml) {
	const paragraphs = [...cellHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
		.map((m) => cleanTableItemName(m[1]))
		.filter(Boolean);
	if (paragraphs.length > 0) return paragraphs;
	const single = cleanTableItemName(cellHtml);
	return single ? [single] : [];
}

function extractFeaturedFromTable(rawHtml, bannerType, poolLookup) {
	if (!rawHtml || !/<table\b/i.test(rawHtml)) return null;
	const rows = [...rawHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(
		(m) => m[1]
	);
	if (rows.length < 2) return null;

	const featured5Names = [];
	const featured4Names = [];

	// Row 0 is the header; data rows follow.
	for (let i = 1; i < rows.length; i++) {
		const cells = [
			...rows[i].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),
		].map((m) => m[1]);
		if (cells.length >= 3) {
			featured5Names.push(...extractCellLines(cells[1]));
			featured4Names.push(...extractCellLines(cells[2]));
		} else if (cells.length === 1) {
			// Subsequent rowspan rows hold one additional 4★ item.
			featured4Names.push(...extractCellLines(cells[0]));
		} else if (cells.length === 2) {
			featured4Names.push(...extractCellLines(cells[1]));
		}
	}

	if (featured5Names.length === 0 || featured4Names.length === 0) {
		return null;
	}

	const itemType = bannerType === "weapon_event" ? "weapon" : "character";
	return {
		featured5: [...new Set(featured5Names)].map((name) =>
			enrichItem(name, itemType, 5, poolLookup)
		),
		featured4: [...new Set(featured4Names)].map((name) =>
			enrichItem(name, itemType, 4, poolLookup)
		),
	};
}

function extractFeaturedItems(plainText, bannerType, poolLookup) {
	const featured5Names = [];
	const featured4Names = [];

	// Match rarity-scoped clauses independently (allowing punctuation like "!" inside quoted epithets).
	const fiveClauseRegex =
		/5-star\s+(?:characters?|weapons?)((?:[^.!"]|"[^"]*")*?)(?=4-star\s+(?:characters?|weapons?)|[.!]|$)/gi;
	for (const match of plainText.matchAll(fiveClauseRegex)) {
		if (/drop-rate\s+boost|rate\s+boost|featured/i.test(match[1])) {
			featured5Names.push(...extractNamesFromClause(match[1]));
		}
	}

	const fourClauseRegex =
		/4-star\s+(?:characters?|weapons?)((?:[^.!"]|"[^"]*")*?)(?=5-star\s+(?:characters?|weapons?)|[.!]|$)/gi;
	for (const match of plainText.matchAll(fourClauseRegex)) {
		if (/drop-rate\s+boost|rate\s+boost|featured/i.test(match[1])) {
			featured4Names.push(...extractNamesFromClause(match[1]));
		}
	}

	const itemType = bannerType === "weapon_event" ? "weapon" : "character";
	const featured5 = [...new Set(featured5Names)].map((name) =>
		enrichItem(name, itemType, 5, poolLookup)
	);
	const featured4 = [...new Set(featured4Names)].map((name) =>
		enrichItem(name, itemType, 4, poolLookup)
	);

	return { featured5, featured4 };
}

function classifyBannerTitle(title) {
	if (!title || typeof title !== "string") return null;
	const trimmed = title.trim();
	const lower = trimmed.toLowerCase();
	if (
		lower.includes("wanderlust invocation") ||
		lower.includes("chronicled wish") ||
		lower.includes("beginners' wish") ||
		/\b(notice|issue|fix|errata|details|adjustment)\b/.test(lower)
	) {
		return null;
	}
	if (/^(?:event\s+wish\s+["“]?)?epitome invocation/i.test(trimmed)) {
		return "weapon_event";
	}
	if (/^event\s+wish\b/i.test(trimmed)) {
		return "character_event";
	}
	return null;
}

function extractBannerName(title) {
	const quoted = extractQuotedNames(title);
	if (quoted.length > 0) return quoted[0];
	return title.replace(/event wish/i, "").trim() || title.trim();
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

function isValidBanner(banner) {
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
			banner.featured4.length > 0 &&
			banner.featured4.every(isValidItem)
	);
}

function validateBannerList(
	data,
	now,
	requireActive,
	requireAllActive = false
) {
	const list = Array.isArray(data) ? data : data?.banners;
	if (!Array.isArray(list) || list.length === 0) return null;
	if (!list.every(isValidBanner)) return null;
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

function parseAnnouncements(
	annListJson,
	annContentJson,
	pool,
	now = Date.now()
) {
	const groups = annListJson?.data?.list ?? [];
	const announcements = [];
	for (const group of groups) {
		if (Array.isArray(group?.list)) {
			announcements.push(...group.list);
		}
	}

	const contentMap = new Map();
	for (const entry of annContentJson?.data?.list ?? []) {
		contentMap.set(String(entry.ann_id), entry.content ?? "");
	}

	const poolLookup = buildPoolLookup(pool);
	const parsed = [];

	for (const ann of announcements) {
		const bannerType = classifyBannerTitle(ann.title);
		if (!bannerType) continue;

		const startsAt = parseHoYoTimestamp(ann.start_time);
		const endsAt = parseHoYoTimestamp(ann.end_time);
		if (startsAt === null || endsAt === null) continue;
		if (now < startsAt || now >= endsAt) continue;

		const rawContent = contentMap.get(String(ann.ann_id)) ?? "";
		const tableFeatured = extractFeaturedFromTable(
			rawContent,
			bannerType,
			poolLookup
		);
		const { featured5, featured4 } =
			tableFeatured ??
			extractFeaturedItems(stripHtml(rawContent), bannerType, poolLookup);

		const name = extractBannerName(ann.title);
		const banner = {
			id: `${ann.ann_id}_${slugify(name)}`,
			type: bannerType,
			name,
			startsAt,
			endsAt,
			imageUrl: typeof ann.banner === "string" ? ann.banner : null,
			featured5,
			featured4,
		};

		if (isValidBanner(banner)) {
			parsed.push(banner);
		}
	}

	if (parsed.length === 0) {
		throw new BannerUnavailableError(
			"No valid active Genshin banners found in announcements."
		);
	}

	return parsed;
}

async function fetchLiveBanners(fetchImpl, pool, now) {
	const [listRes, contentRes] = await Promise.all([
		fetchImpl(buildAnnUrl("getAnnList"), {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
		fetchImpl(buildAnnUrl("getAnnContent"), {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		}),
	]);

	if (!listRes.ok || !contentRes.ok) {
		throw new BannerUnavailableError(
			`Announcement API responded with HTTP ${listRes.status}/${contentRes.status}`
		);
	}

	const [listJson, contentJson] = await Promise.all([
		listRes.json(),
		contentRes.json(),
	]);

	return parseAnnouncements(listJson, contentJson, pool, now);
}

async function getActiveBanners({
	now = Date.now(),
	fetchImpl = fetch,
	overridePath = DEFAULT_OVERRIDE_PATH,
	cachePath = DEFAULT_CACHE_PATH,
	poolLoader = getStandardPool,
} = {}) {
	// 1. Valid active manual override takes top priority.
	const overrideData = readJsonIfExists(overridePath);
	const overrideBanners = validateBannerList(overrideData, now, true);
	if (overrideBanners) {
		return {
			banners: overrideBanners,
			isStale: false,
			source: "override",
		};
	}

	// 2. Fresh disk cache within TTL and ALL cached banners still active.
	const cachedData = readJsonIfExists(cachePath);
	const freshBanners =
		cachedData &&
		typeof cachedData.fetchedAt === "number" &&
		now - cachedData.fetchedAt < BANNER_TTL_MS
			? validateBannerList(cachedData, now, true, true)
			: null;
	if (freshBanners) {
		return {
			banners: freshBanners,
			isStale: false,
			source: "cache",
		};
	}

	// 3. Live HoYoverse announcement API fetch.
	try {
		const pool = await poolLoader();
		const liveBanners = await fetchLiveBanners(fetchImpl, pool, now);
		writeJsonAtomic(cachePath, {
			fetchedAt: now,
			banners: liveBanners,
		});
		return {
			banners: liveBanners,
			isStale: false,
			source: "live",
		};
	} catch (error) {
		if (fetchImpl === fetch) {
			console.error(
				"[gacha/genshin] Live banner refresh failed:",
				error?.message ?? error
			);
		}
		// 4. Stale cache fallback if any valid prior cache exists.
		const staleBanners = validateBannerList(cachedData, now, false);
		if (staleBanners) {
			return {
				banners: staleBanners,
				isStale: true,
				source: "stale_cache",
			};
		}

		// 5. No override, no cache, and live fetch failed.
		throw new BannerUnavailableError(
			"Genshin Impact banner data is temporarily unavailable. Please try again later."
		);
	}
}

module.exports = {
	REGION,
	BANNER_TTL_MS,
	FETCH_TIMEOUT_MS,
	DEFAULT_CACHE_PATH,
	DEFAULT_OVERRIDE_PATH,
	BannerUnavailableError,
	parseAnnouncements,
	validateBannerList,
	getActiveBanners,
};
