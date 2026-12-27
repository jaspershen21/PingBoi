const path = require("node:path");
const {
	BannerUnavailableError,
	buildPoolLookup,
	enrichItem,
	isValidBanner,
	parseHoYoTimestamp,
	resolveCachedBanners,
	slugify,
	stripHtml,
} = require("../hoyoverse-utils.js");
const { getStandardPool } = require("./pool.js");

const REGION = "prod_official_usa";
const REGION_OFFSET_STR = "-05:00";
const BANNER_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

const DEFAULT_CACHE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"cache",
	"hsr-banners.json"
);
const DEFAULT_OVERRIDE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"overrides",
	"hsr-banners.json"
);

function buildAnnUrl(endpoint) {
	const params = new URLSearchParams({
		game: "hkrpg",
		game_biz: "hkrpg_global",
		lang: "en",
		bundle_id: "hkrpg_global",
		channel_id: "1",
		level: "70",
		platform: "pc",
		region: REGION,
		uid: "600000001",
	});
	return `https://sg-hkrpg-api.hoyoverse.com/common/hkrpg_global/announcement/api/${endpoint}?${params}`;
}

function cleanHsrItemName(raw) {
	const text = stripHtml(raw);
	if (!text) return "";
	const match = /^(.+?)\s*\([^)]+\)\s*$/.exec(text);
	return (match ? match[1] : text).trim();
}

function extractEndTimeFromCell(cellHtml, fallbackEndsAt) {
	const text = stripHtml(cellHtml);
	const tsMatch = /(\d{4}[/-]\d{2}[/-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)/.exec(
		text
	);
	if (tsMatch) {
		const parsed = parseHoYoTimestamp(tsMatch[1], REGION_OFFSET_STR);
		if (parsed !== null) return parsed;
	}
	return fallbackEndsAt;
}

function parseTableItems(tableHtml, bannerType, poolLookup, fallbackEndsAt) {
	const rows = [...tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(
		(m) => m[1]
	);
	if (rows.length < 2) return null;

	const featured5Names = [];
	const featured4Names = [];
	let endsAt = fallbackEndsAt;

	for (let i = 1; i < rows.length; i++) {
		const cells = [
			...rows[i].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),
		].map((m) => m[1]);
		if (cells.length >= 3) {
			endsAt = extractEndTimeFromCell(cells[0], fallbackEndsAt);
			const f5 = cleanHsrItemName(cells[1]);
			const f4 = cleanHsrItemName(cells[2]);
			if (f5) featured5Names.push(f5);
			if (f4) featured4Names.push(f4);
		} else if (cells.length === 1) {
			const f4 = cleanHsrItemName(cells[0]);
			if (f4) featured4Names.push(f4);
		}
	}

	if (featured5Names.length === 0 || featured4Names.length === 0) return null;

	const itemType = bannerType === "weapon_event" ? "weapon" : "character";
	return {
		endsAt,
		featured5: [...new Set(featured5Names)].map((n) =>
			enrichItem(n, itemType, 5, poolLookup)
		),
		featured4: [...new Set(featured4Names)].map((n) =>
			enrichItem(n, itemType, 4, poolLookup)
		),
	};
}

function parseAnnouncements(
	annListJson,
	annContentJson,
	pool,
	now = Date.now()
) {
	const picItems = [];
	for (const group of annListJson?.data?.pic_list ?? []) {
		for (const typeGroup of group?.type_list ?? []) {
			if (Array.isArray(typeGroup?.list)) {
				picItems.push(...typeGroup.list);
			}
		}
	}

	const contentMap = new Map();
	for (const entry of annContentJson?.data?.pic_list ?? []) {
		contentMap.set(String(entry.ann_id), entry.content ?? "");
	}

	const poolLookup = buildPoolLookup(pool);
	const banners = [];
	const seenIds = new Set();

	for (const ann of picItems) {
		const title = stripHtml(ann.title ?? "");
		if (!/event\s+warp/i.test(title)) continue;

		const defaultStart = parseHoYoTimestamp(
			ann.start_time,
			REGION_OFFSET_STR
		);
		const defaultEnd = parseHoYoTimestamp(ann.end_time, REGION_OFFSET_STR);
		if (defaultStart === null || defaultEnd === null) continue;

		const html = contentMap.get(String(ann.ann_id)) ?? "";
		const sectionRegex =
			/During\s+the\s+["“]([^"”]+)["”]\s+(Character|Light Cone)\s+Event\s+Warp[\s\S]*?<table\b[^>]*>([\s\S]*?)<\/table>/gi;

		for (const match of html.matchAll(sectionRegex)) {
			const name = match[1].trim();
			const bannerType =
				match[2].toLowerCase() === "light cone"
					? "weapon_event"
					: "character_event";
			const parsed = parseTableItems(
				match[3],
				bannerType,
				poolLookup,
				defaultEnd
			);
			if (!parsed) continue;
			if (now < defaultStart || now >= parsed.endsAt) continue;

			const id = `${ann.ann_id}_${slugify(name)}`.slice(0, 96);
			if (seenIds.has(id)) continue;
			seenIds.add(id);

			const banner = {
				id,
				type: bannerType,
				name,
				startsAt: defaultStart,
				endsAt: parsed.endsAt,
				imageUrl: typeof ann.img === "string" ? ann.img : null,
				featured5: parsed.featured5,
				featured4: parsed.featured4,
			};
			if (isValidBanner(banner)) {
				banners.push(banner);
			}
		}
	}

	if (banners.length === 0) {
		throw new BannerUnavailableError(
			"No valid active Honkai: Star Rail Event Warps found in announcements."
		);
	}

	return banners;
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
			`HSR announcement API responded with HTTP ${listRes.status}/${contentRes.status}`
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
	return resolveCachedBanners({
		gameLabel: "Honkai: Star Rail",
		now,
		ttlMs: BANNER_TTL_MS,
		overridePath,
		cachePath,
		logErrors: fetchImpl === fetch,
		fetchLive: async () => {
			const pool = await poolLoader();
			return fetchLiveBanners(fetchImpl, pool, now);
		},
	});
}

module.exports = {
	REGION,
	BANNER_TTL_MS,
	DEFAULT_CACHE_PATH,
	DEFAULT_OVERRIDE_PATH,
	parseAnnouncements,
	getActiveBanners,
};
