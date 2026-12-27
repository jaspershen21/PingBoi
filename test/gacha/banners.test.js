const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const { readJsonIfExists, writeJsonAtomic } = require("../../gacha/cache.js");
const {
	BANNER_TTL_MS,
	BannerUnavailableError,
	getActiveBanners,
	parseAnnouncements,
} = require("../../gacha/games/genshin/banners.js");
const {
	getStandardPool,
	resetPoolState,
} = require("../../gacha/games/genshin/pool.js");

const NOW = Date.parse("2026-12-27T18:00:00Z");

const POOL = {
	standard5Chars: [
		{
			id: "diluc",
			name: "Diluc",
			type: "character",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard5Weapons: [
		{
			id: "skyward_blade",
			name: "Skyward Blade",
			type: "weapon",
			rarity: 5,
			iconUrl: null,
		},
	],
	standard4Chars: [
		{
			id: "bennett",
			name: "Bennett",
			type: "character",
			rarity: 4,
			iconUrl: "https://example.com/bennett.png",
		},
		{
			id: "fischl",
			name: "Fischl",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
		{
			id: "sucrose",
			name: "Sucrose",
			type: "character",
			rarity: 4,
			iconUrl: null,
		},
	],
	standard4Weapons: [
		{ id: "rust", name: "Rust", type: "weapon", rarity: 4, iconUrl: null },
		{
			id: "favonius_sword",
			name: "Favonius Sword",
			type: "weapon",
			rarity: 4,
			iconUrl: null,
		},
	],
	weapons3: [],
};

function makeFixtures({ includeSecondChar = true, includeWeapon = true } = {}) {
	const list = [
		{
			ann_id: 1001,
			title: 'Event Wish "Chanson of Many Waters"',
			banner: "https://example.com/char1.png",
			start_time: "2026-12-20 11:00:00",
			end_time: "2027-01-10 14:59:59",
		},
	];
	const contentList = [
		{
			ann_id: 1001,
			title: 'Event Wish "Chanson of Many Waters"',
			content: `
				<p>Event Wish Duration: 2026/12/20 11:00 - 2027/01/10 14:59</p>
				<p>The event-exclusive 5-star character "Furina" will receive a huge drop-rate boost!</p>
				<p>The 4-star characters "Bennett", "Fischl", and "Sucrose" will receive a huge drop-rate boost!</p>
			`,
		},
	];

	if (includeSecondChar) {
		list.push({
			ann_id: 1002,
			title: 'Event Wish "Immaculate Pulse"',
			banner: "https://example.com/char2.png",
			start_time: "2026-12-20 11:00:00",
			end_time: "2027-01-10 14:59:59",
		});
		contentList.push({
			ann_id: 1002,
			title: 'Event Wish "Immaculate Pulse"',
			content: `
				<p>The event-exclusive 5-star character "Baizhu" will receive a huge drop-rate boost!</p>
				<p>The 4-star characters "Bennett", "Fischl", and "Sucrose" will receive a huge drop-rate boost!</p>
			`,
		});
	}

	if (includeWeapon) {
		list.push({
			ann_id: 1003,
			title: 'Event Wish "Epitome Invocation"',
			banner: "https://example.com/weapon.png",
			start_time: "2026-12-20 11:00:00",
			end_time: "2027-01-10 14:59:59",
		});
		contentList.push({
			ann_id: 1003,
			title: 'Event Wish "Epitome Invocation"',
			content: `
				<p>The event-exclusive 5-star weapons "Splendor of Tranquil Waters" and "Jadefall's Splendor" will receive a huge drop-rate boost!</p>
				<p>The 4-star weapons "Rust" and "Favonius Sword" will receive a huge drop-rate boost!</p>
			`,
		});
	}

	return {
		annListJson: { data: { list: [{ list }] } },
		annContentJson: { data: { list: contentList } },
	};
}

function makeTempDir() {
	return fs.mkdtempSync(path.join(os.tmpdir(), "pingboi-banners-"));
}

function makeBanner(id, endsAt = NOW + 86_400_000) {
	return {
		id,
		type: "character_event",
		name: `Banner ${id}`,
		startsAt: NOW - 86_400_000,
		endsAt,
		imageUrl: null,
		featured5: [
			{
				id: "furina",
				name: "Furina",
				type: "character",
				rarity: 5,
				iconUrl: null,
			},
		],
		featured4: [
			{
				id: "bennett",
				name: "Bennett",
				type: "character",
				rarity: 4,
				iconUrl: null,
			},
		],
	};
}

describe("genshin/banners and cache", () => {
	it("parses dual character banners and one weapon banner from announcement fixtures", () => {
		const { annListJson, annContentJson } = makeFixtures();
		const banners = parseAnnouncements(
			annListJson,
			annContentJson,
			POOL,
			NOW
		);
		assert.equal(banners.length, 3);
		assert.equal(banners[0].type, "character_event");
		assert.equal(banners[0].name, "Chanson of Many Waters");
		assert.equal(banners[0].featured5[0].name, "Furina");
		assert.equal(banners[0].featured4.length, 3);
		assert.equal(
			banners[0].featured4[0].iconUrl,
			"https://example.com/bennett.png"
		);
		assert.equal(banners[2].type, "weapon_event");
		assert.equal(banners[2].featured5.length, 2);
		assert.equal(banners[2].featured4.length, 2);
		assert.ok(banners[0].startsAt < NOW);
		assert.ok(banners[0].endsAt > NOW);
	});

	it("accepts a single active character banner without throwing", () => {
		const { annListJson, annContentJson } = makeFixtures({
			includeSecondChar: false,
			includeWeapon: false,
		});
		const banners = parseAnnouncements(
			annListJson,
			annContentJson,
			POOL,
			NOW
		);
		assert.equal(banners.length, 1);
		assert.equal(banners[0].type, "character_event");
	});

	it("rejects 0 active banners and preserves existing good cache via stale fallback", async () => {
		const dir = makeTempDir();
		const cachePath = path.join(dir, "cache.json");
		const overridePath = path.join(dir, "override.json");
		const cached = makeBanner("cached_1");
		writeJsonAtomic(cachePath, {
			fetchedAt: NOW - BANNER_TTL_MS - 10_000,
			banners: [cached],
		});

		const result = await getActiveBanners({
			now: NOW,
			cachePath,
			overridePath,
			poolLoader: async () => POOL,
			fetchImpl: async () => ({
				ok: true,
				json: async () => ({ data: { list: [] } }),
			}),
		});

		assert.equal(result.isStale, true);
		assert.equal(result.source, "stale_cache");
		assert.equal(result.banners[0].id, "cached_1");
		assert.equal(readJsonIfExists(cachePath).banners[0].id, "cached_1");
	});

	it("prefers valid active manual override over cache and live fetch", async () => {
		const dir = makeTempDir();
		const cachePath = path.join(dir, "cache.json");
		const overridePath = path.join(dir, "override.json");
		writeJsonAtomic(overridePath, { banners: [makeBanner("manual_1")] });
		let fetchCalled = false;

		const result = await getActiveBanners({
			now: NOW,
			cachePath,
			overridePath,
			poolLoader: async () => POOL,
			fetchImpl: async () => {
				fetchCalled = true;
				throw new Error("should not be called");
			},
		});

		assert.equal(fetchCalled, false);
		assert.equal(result.source, "override");
		assert.equal(result.isStale, false);
		assert.equal(result.banners[0].id, "manual_1");
	});

	it("ignores expired manual override and falls back to fresh cache", async () => {
		const dir = makeTempDir();
		const cachePath = path.join(dir, "cache.json");
		const overridePath = path.join(dir, "override.json");
		writeJsonAtomic(overridePath, {
			banners: [makeBanner("expired_override", NOW - 1000)],
		});
		writeJsonAtomic(cachePath, {
			fetchedAt: NOW - 1000,
			banners: [makeBanner("fresh_cache")],
		});

		const result = await getActiveBanners({
			now: NOW,
			cachePath,
			overridePath,
			poolLoader: async () => POOL,
		});

		assert.equal(result.source, "cache");
		assert.equal(result.banners[0].id, "fresh_cache");
	});

	it("throws BannerUnavailableError when no override or cache exists and live fetch fails", async () => {
		const dir = makeTempDir();
		await assert.rejects(
			() =>
				getActiveBanners({
					now: NOW,
					cachePath: path.join(dir, "missing-cache.json"),
					overridePath: path.join(dir, "missing-override.json"),
					poolLoader: async () => POOL,
					fetchImpl: async () => {
						throw new Error("network down");
					},
				}),
			BannerUnavailableError
		);
	});

	it("writeJsonAtomic leaves no temp files and parses back identically", () => {
		const dir = makeTempDir();
		const filePath = path.join(dir, "nested", "data.json");
		const payload = { hello: "world", count: 42 };
		writeJsonAtomic(filePath, payload);

		assert.deepEqual(readJsonIfExists(filePath), payload);
		const files = fs.readdirSync(path.dirname(filePath));
		assert.deepEqual(files, ["data.json"]);
	});

	it("extracts real character names from epithet-quoted HoYo HTML with entities", () => {
		const annListJson = {
			data: {
				list: [
					{
						list: [
							{
								ann_id: 2001,
								title: 'Event Wish "Gentry of Hermitage"',
								banner: "https://example.com/zhongli.png",
								start_time: "2026-12-20 11:00:00",
								end_time: "2027-01-10 14:59:59",
							},
							{
								ann_id: 2002,
								title: 'Notice Regarding Event Wish "Gentry of Hermitage" Issue',
								banner: null,
								start_time: "2026-12-20 11:00:00",
								end_time: "2027-01-10 14:59:59",
							},
						],
					},
				],
			},
		};
		const annContentJson = {
			data: {
				list: [
					{
						ann_id: 2001,
						content: `
							<p>During the event wish&nbsp;&ldquo;Gentry of Hermitage&rdquo;, the event-exclusive 5-star character <strong>&ldquo;Vago Mundo&rdquo; Zhongli (Geo)</strong> will receive a huge drop-rate boost, and the 4-star characters <strong>&ldquo;Trial by Fire&rdquo; Bennett (Pyro)</strong>, <strong>&ldquo;Prinzessin der Verurteilung!&rdquo; Fischl (Electro)</strong>, and <strong>&ldquo;Harmless Sweetie&rdquo; Sucrose (Anemo)</strong> will also receive a huge drop-rate boost!</p>
						`,
					},
				],
			},
		};

		const banners = parseAnnouncements(
			annListJson,
			annContentJson,
			POOL,
			NOW
		);
		assert.equal(banners.length, 1);
		assert.equal(banners[0].name, "Gentry of Hermitage");
		assert.deepEqual(
			banners[0].featured5.map((c) => c.name),
			["Zhongli"]
		);
		assert.deepEqual(
			banners[0].featured4.map((c) => c.name),
			["Bennett", "Fischl", "Sucrose"]
		);
		assert.equal(
			banners[0].featured4[0].iconUrl,
			"https://example.com/bennett.png"
		);
	});

	it("refreshes fresh cache when one of the cached banners has expired", async () => {
		const dir = makeTempDir();
		const cachePath = path.join(dir, "cache.json");
		const overridePath = path.join(dir, "override.json");
		writeJsonAtomic(cachePath, {
			fetchedAt: NOW - 1000,
			banners: [
				makeBanner("still_active", NOW + 86_400_000),
				makeBanner("just_expired", NOW - 1000),
			],
		});

		const { annListJson, annContentJson } = makeFixtures({
			includeSecondChar: false,
			includeWeapon: false,
		});
		let fetchCalls = 0;
		const result = await getActiveBanners({
			now: NOW,
			cachePath,
			overridePath,
			poolLoader: async () => POOL,
			fetchImpl: async (url) => {
				fetchCalls += 1;
				return {
					ok: true,
					json: async () =>
						url.includes("getAnnList")
							? annListJson
							: annContentJson,
				};
			},
		});

		assert.equal(result.source, "live");
		assert.equal(fetchCalls, 2);
	});

	it("deduplicates concurrent getStandardPool refreshes and backs off after failure", async () => {
		resetPoolState();
		const dir = makeTempDir();
		const cachePath = path.join(dir, "missing-pool.json");
		let fetchCalls = 0;
		const failingFetch = async () => {
			fetchCalls += 1;
			await new Promise((resolve) => setTimeout(resolve, 15));
			throw new Error("yatta down");
		};

		const [p1, p2] = await Promise.all([
			getStandardPool({ cachePath, fetchImpl: failingFetch, now: NOW }),
			getStandardPool({ cachePath, fetchImpl: failingFetch, now: NOW }),
		]);
		assert.ok(p1.standard5Chars.length > 0);
		assert.ok(p2.standard5Chars.length > 0);
		// Concurrent calls share 1 pair of requests (avatar + weapon)
		assert.equal(fetchCalls, 2);

		// Immediate retry hits failure backoff and does NOT fetch again
		await getStandardPool({
			cachePath,
			fetchImpl: failingFetch,
			now: NOW + 10_000,
		});
		assert.equal(fetchCalls, 2);
	});

	it("parses real HoYoverse HTML table format for character and weapon banners", () => {
		const annListJson = {
			data: {
				list: [
					{
						list: [
							{
								ann_id: 22037,
								title: 'Event Wish "Darkest Night Turns to Dawn" - Boosted Drop Rate for "Frostcrown Revival" Anastasya (Cryo)!',
								banner: "https://example.com/c1.jpg",
								start_time: "2026-12-14 05:00:00",
								end_time: "2027-01-05 17:59:00",
							},
							{
								ann_id: 22043,
								title: 'Event Wish "Epitome Invocation" - Boosted Drop Rate for Silverdawn (Bow) and Torrents of Spring (Claymore)!',
								banner: "https://example.com/w1.jpg",
								start_time: "2026-12-14 05:00:00",
								end_time: "2027-01-05 17:59:00",
							},
						],
					},
				],
			},
		};
		const annContentJson = {
			data: {
				list: [
					{
						ann_id: 22037,
						content: `<table><tbody>
							<tr><td>Event Wish Duration</td><td>Promotional Character (5-Star)</td><td>Featured Characters (4-Star)</td></tr>
							<tr><td rowspan="3">Duration</td><td rowspan="3"><p>"Frostcrown Revival" Anastasya (Cryo)</p></td><td><p>"Swift-Striding Hound" Alyosha (Electro)</p></td></tr>
							<tr><td><p>"Fantastical Evening Star" Layla (Cryo)</p></td></tr>
							<tr><td><p>"Harmless Sweetie" Sucrose (Anemo)</p></td></tr>
						</tbody></table>`,
					},
					{
						ann_id: 22043,
						content: `<table><tbody>
							<tr><td>Event Wish Duration</td><td>Promotional Weapons (5-Star)</td><td>Featured Weapons (4-Star)</td></tr>
							<tr><td rowspan="5">Duration</td><td rowspan="5"><p>Silverdawn (Bow)</p><p>Torrents of Spring (Claymore)</p></td><td><p>Breezeborne Refrain (Bow)</p></td></tr>
							<tr><td><p>Lion's Roar (Sword)</p></td></tr>
							<tr><td><p>Rainslasher (Claymore)</p></td></tr>
							<tr><td><p>Favonius Lance (Polearm)</p></td></tr>
							<tr><td><p>Sacrificial Fragments (Catalyst)</p></td></tr>
						</tbody></table>`,
					},
				],
			},
		};

		const banners = parseAnnouncements(
			annListJson,
			annContentJson,
			POOL,
			NOW
		);
		assert.equal(banners.length, 2);

		assert.equal(banners[0].type, "character_event");
		assert.equal(banners[0].name, "Darkest Night Turns to Dawn");
		assert.deepEqual(
			banners[0].featured5.map((x) => x.name),
			["Anastasya"]
		);
		assert.deepEqual(
			banners[0].featured4.map((x) => x.name),
			["Alyosha", "Layla", "Sucrose"]
		);

		assert.equal(banners[1].type, "weapon_event");
		assert.equal(banners[1].name, "Epitome Invocation");
		assert.deepEqual(
			banners[1].featured5.map((x) => x.name),
			["Silverdawn", "Torrents of Spring"]
		);
		assert.deepEqual(
			banners[1].featured4.map((x) => x.name),
			[
				"Breezeborne Refrain",
				"Lion's Roar",
				"Rainslasher",
				"Favonius Lance",
				"Sacrificial Fragments",
			]
		);
	});
});
