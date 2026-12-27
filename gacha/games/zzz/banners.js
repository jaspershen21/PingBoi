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

const REGION = "prod_gf_us";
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
	"zzz-banners.json"
);
const DEFAULT_OVERRIDE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"overrides",
	"zzz-banners.json"
);

function buildAnnUrl(endpoint) {
	const params = new URLSearchParams({
		game: "nap",
		game_biz: "nap_global",
		lang: "en",
		bundle_id: "nap_global",
		channel_id: "1",
		level: "60",
		platform: "pc",
		region: REGION,
		uid: "1000000001",
	});
	return `https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/${endpoint}?${params}`;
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
		if (!/limited-time\s+channels?|signal\s+search/i.test(title)) continue;

		const defaultStart = parseHoYoTimestamp(
			ann.start_time,
			REGION_OFFSET_STR
		);
		let defaultEnd = parseHoYoTimestamp(ann.end_time, REGION_OFFSET_STR);
		if (defaultStart === null || defaultEnd === null) continue;

		const plainText = stripHtml(contentMap.get(String(ann.ann_id)) ?? "");
		const periodMatch =
			/(\d{4}[/-]\d{2}[/-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s*\(server time\)/i.exec(
				plainText
			);
		if (periodMatch) {
			const parsedEnd = parseHoYoTimestamp(
				periodMatch[1],
				REGION_OFFSET_STR
			);
			if (parsedEnd !== null) defaultEnd = parsedEnd;
		}
		if (now < defaultStart || now >= defaultEnd) continue;

		const channelRegex =
			/["“]([^"”]+)["”]\s+Signal\s+Search\s+Details[\s\S]*?limited\s+S-Rank\s+(Agent|W-Engine)\s+([^(!]+?)\s*\([^)]+\)/gi;

		for (const match of plainText.matchAll(channelRegex)) {
			const name = match[1].trim();
			const isWeapon = match[2].toLowerCase() === "w-engine";
			const featuredName = match[3].trim();
			const bannerType = isWeapon ? "weapon_event" : "character_event";
			const itemType = isWeapon ? "weapon" : "character";
			const id = `${ann.ann_id}_${slugify(name)}`.slice(0, 96);
			if (seenIds.has(id)) continue;
			seenIds.add(id);

			const banner = {
				id,
				type: bannerType,
				name,
				startsAt: defaultStart,
				endsAt: defaultEnd,
				imageUrl: typeof ann.img === "string" ? ann.img : null,
				featured5: [enrichItem(featuredName, itemType, 5, poolLookup)],
				// ZZZ uses player-customizable A-Rank rate-ups not listed in pic_list.
				featured4: [],
			};
			if (isValidBanner(banner, { allowEmptyFeatured4: true })) {
				banners.push(banner);
			}
		}
	}

	if (banners.length === 0) {
		throw new BannerUnavailableError(
			"No valid active Zenless Zone Zero channels found in announcements."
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
			`ZZZ announcement API responded with HTTP ${listRes.status}/${contentRes.status}`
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
		gameLabel: "Zenless Zone Zero",
		now,
		ttlMs: BANNER_TTL_MS,
		overridePath,
		cachePath,
		allowEmptyFeatured4: true,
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
