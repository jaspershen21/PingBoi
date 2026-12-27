const path = require("node:path");
const { readJsonIfExists, writeJsonAtomic } = require("../../cache.js");
const {
	BannerUnavailableError,
	parseHoYoTimestamp,
	slugify,
} = require("../hoyoverse-utils.js");
const { getStandardPool } = require("./pool.js");

const GACHA_TABLE_URL =
	"https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/gacha_table.json";
const WIKI_API_URL = "https://arknights.wiki.gg/api.php";

const BANNER_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

const DEFAULT_CACHE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"cache",
	"arknights-banners.json"
);
const DEFAULT_OVERRIDE_PATH = path.join(
	__dirname,
	"..",
	"..",
	"..",
	"data",
	"overrides",
	"arknights-banners.json"
);

const ALLOWED_RULES = new Set(["SINGLE", "DOUBLE", "LIMITED", "LINKAGE"]);

function isValidAkBanner(b) {
	return Boolean(
		b &&
			typeof b.id === "string" &&
			b.id.length > 0 &&
			(b.type === "standard" || b.type === "limited") &&
			typeof b.name === "string" &&
			b.name.length > 0 &&
			typeof b.startsAt === "number" &&
			typeof b.endsAt === "number" &&
			b.endsAt > b.startsAt
	);
}

function validateAkBannerList(
	data,
	now,
	requireActive,
	requireAllActive = false
) {
	const list = Array.isArray(data) ? data : data?.banners;
	if (!Array.isArray(list) || list.length === 0) return null;
	if (!list.every(isValidAkBanner)) return null;
	if (requireAllActive) {
		return list.every((b) => now >= b.startsAt && now < b.endsAt)
			? list
			: null;
	}
	if (requireActive) {
		const active = list.filter((b) => now >= b.startsAt && now < b.endsAt);
		return active.length > 0 ? active : null;
	}
	return list;
}

function parseGachaTable(gachaTableJson, now = Date.now()) {
	const nowSec = Math.floor(now / 1000);
	const rawPools = gachaTableJson?.gachaPoolClient ?? [];
	const banners = [];

	for (const p of rawPools) {
		const ruleType =
			typeof p.gachaRuleType === "string"
				? p.gachaRuleType.toUpperCase()
				: "";
		// Skip Kernel (CLASSIC_DOUBLE), Returning (11), Attain, and expired pools.
		if (!ALLOWED_RULES.has(ruleType)) continue;
		if (p.openTime > nowSec || p.endTime <= nowSec) continue;

		const isLimited = ruleType === "LIMITED" || ruleType === "LINKAGE";
		const name =
			ruleType === "DOUBLE" &&
			/rare operators useful/i.test(p.gachaPoolName ?? "")
				? "Standard Selection"
				: p.gachaPoolName || p.guaranteeName || p.gachaPoolId;

		banners.push({
			id: p.gachaPoolId,
			type: isLimited ? "limited" : "standard",
			ruleType,
			pityPool: isLimited ? `limited:${p.gachaPoolId}` : "standard",
			name,
			startsAt: p.openTime * 1000,
			endsAt: p.endTime * 1000,
			imageUrl: null,
			featured6: [],
			featured5: [],
			featured4: [],
		});
	}

	return banners;
}

function parseWikiBanners(wikitext) {
	if (!wikitext || typeof wikitext !== "string") return [];
	const entries = [];
	const cellRegex = /\{\{Banners cell([\s\S]*?)\}\}/gi;

	for (const match of wikitext.matchAll(cellRegex)) {
		const body = match[1];
		const field = (key) => {
			const re = new RegExp(`\\|\\s*${key}\\s*=\\s*([^|\\n}]*)`, "i");
			const m = re.exec(body);
			return m ? m[1].trim() : "";
		};

		const name = field("name");
		const operatorsRaw = field("operators");
		if (!operatorsRaw) continue;
		const operators = operatorsRaw
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
		if (operators.length === 0) continue;

		const limitedFlags = field("limited")
			.split(",")
			.map((s) => Number.parseInt(s.trim(), 10));

		const type = field("type").toLowerCase();
		if (type === "kernel" || type === "locating") continue;

		entries.push({
			name,
			type,
			startsAt: parseHoYoTimestamp(
				field("globalstart") || field("start"),
				"+00:00"
			),
			endsAt: parseHoYoTimestamp(
				field("globalend") || field("end"),
				"+00:00"
			),
			operators,
			limitedFlags,
		});
	}

	return entries;
}

function normalizeTitle(s) {
	return String(s ?? "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "");
}

function enrichFromWiki(banners, wikiEntries, pool) {
	const lookup = pool?.allByName ?? {};
	const usedIndices = new Set();

	// Pass 1: exact name match (captures SINGLE debut/rerun and LIMITED banners).
	const matched = banners.map((banner) => {
		const normName = normalizeTitle(banner.name);
		const idx = wikiEntries.findIndex(
			(w) => w.name && normalizeTitle(w.name) === normName
		);
		if (idx !== -1) {
			usedIndices.add(idx);
			return { banner, entry: wikiEntries[idx] };
		}
		return { banner, entry: null };
	});

	// Pass 2: date-overlap match for DOUBLE Standard Selection (never reuse an already-matched banner).
	return matched.map(({ banner, entry }) => {
		let chosen = entry;
		if (!chosen && banner.ruleType === "DOUBLE") {
			const candidates = wikiEntries
				.map((w, idx) => ({ w, idx }))
				.filter(({ w, idx }) => {
					if (usedIndices.has(idx)) return false;
					if (!w.startsAt || !w.endsAt) return false;
					const opRarities = w.operators
						.map((n) => lookup[n.toLowerCase()]?.rarity)
						.filter(Boolean);
					const sixCount = opRarities.filter((r) => r === 6).length;
					if (sixCount < 2) return false;
					return (
						Math.abs(w.startsAt - banner.startsAt) <
							3 * 86_400_000 &&
						Math.abs(w.endsAt - banner.endsAt) < 3 * 86_400_000
					);
				});
			if (candidates.length > 0) {
				usedIndices.add(candidates[0].idx);
				chosen = candidates[0].w;
			}
		}

		if (!chosen) return banner;

		const featured6 = [];
		const featured5 = [];
		const featured4 = [];

		for (const opName of chosen.operators) {
			const op = lookup[opName.toLowerCase()];
			if (!op) continue;
			if (op.rarity === 6) featured6.push(op);
			else if (op.rarity === 5) featured5.push(op);
			else if (op.rarity === 4) featured4.push(op);
		}

		return {
			...banner,
			featured6: featured6.length > 0 ? featured6 : banner.featured6,
			featured5: featured5.length > 0 ? featured5 : banner.featured5,
			featured4: featured4.length > 0 ? featured4 : banner.featured4,
		};
	});
}

async function fetchWikiEntries(fetchImpl, now) {
	const year = new Date(now).getUTCFullYear();
	const titles = [`Headhunting/Banners/${year}`];
	if (new Date(now).getUTCMonth() === 11) {
		titles.push(`Headhunting/Banners/${year + 1}`);
	}
	const url = `${WIKI_API_URL}?action=query&titles=${encodeURIComponent(titles.join("|"))}&prop=revisions&rvprop=content&rvslots=main&format=json`;
	const res = await fetchImpl(url, {
		headers: { "User-Agent": "PingBoiBot/1.1" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!res.ok) return [];
	const json = await res.json();
	const pages = Object.values(json?.query?.pages ?? {});
	const entries = [];
	for (const p of pages) {
		const content = p?.revisions?.[0]?.slots?.main?.["*"];
		if (content) entries.push(...parseWikiBanners(content));
	}
	return entries;
}

async function getActiveBanners({
	now = Date.now(),
	fetchImpl = fetch,
	overridePath = DEFAULT_OVERRIDE_PATH,
	cachePath = DEFAULT_CACHE_PATH,
	poolLoader = getStandardPool,
} = {}) {
	const overrideData = readJsonIfExists(overridePath);
	const overrideBanners = validateAkBannerList(overrideData, now, true);
	if (overrideBanners) {
		return {
			banners: overrideBanners,
			isStale: false,
			source: "override",
		};
	}

	const cachedData = readJsonIfExists(cachePath);
	const freshBanners =
		cachedData &&
		typeof cachedData.fetchedAt === "number" &&
		now - cachedData.fetchedAt < BANNER_TTL_MS
			? validateAkBannerList(cachedData, now, true, true)
			: null;
	if (freshBanners) {
		return { banners: freshBanners, isStale: false, source: "cache" };
	}

	try {
		const [tableRes, pool] = await Promise.all([
			fetchImpl(GACHA_TABLE_URL, {
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			}),
			poolLoader(),
		]);
		if (!tableRes.ok) {
			throw new BannerUnavailableError(
				`Arknights gacha_table returned HTTP ${tableRes.status}`
			);
		}
		const tableJson = await tableRes.json();
		let banners = parseGachaTable(tableJson, now);
		if (banners.length === 0) {
			throw new BannerUnavailableError(
				"No active Arknights banners found in gacha_table.json"
			);
		}

		try {
			const wikiEntries = await fetchWikiEntries(fetchImpl, now);
			banners = enrichFromWiki(banners, wikiEntries, pool);
		} catch (wikiErr) {
			if (fetchImpl === fetch) {
				console.error(
					"[gacha/arknights] Wiki enrichment failed (using unenriched banners):",
					wikiErr?.message ?? wikiErr
				);
			}
		}

		// Ensure each banner has unique id capped at 96 chars
		banners = banners.map((b) => ({
			...b,
			id: b.id || slugify(b.name).slice(0, 96),
		}));

		writeJsonAtomic(cachePath, { fetchedAt: now, banners });
		return { banners, isStale: false, source: "live" };
	} catch (error) {
		if (fetchImpl === fetch) {
			console.error(
				"[gacha/arknights] Live banner refresh failed:",
				error?.message ?? error
			);
		}
		const stale = validateAkBannerList(cachedData, now, false);
		if (stale) {
			return { banners: stale, isStale: true, source: "stale_cache" };
		}
		throw new BannerUnavailableError(
			"Arknights banner data is temporarily unavailable. Please try again later."
		);
	}
}

module.exports = {
	BANNER_TTL_MS,
	DEFAULT_CACHE_PATH,
	DEFAULT_OVERRIDE_PATH,
	parseGachaTable,
	parseWikiBanners,
	enrichFromWiki,
	getActiveBanners,
};
