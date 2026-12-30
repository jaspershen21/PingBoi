const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const {
	readJsonIfExists,
	writeBufferAtomic,
	writeJsonAtomic,
} = require("../../gacha/cache.js");
const {
	decodeHtmlEntities,
	enrichItem,
	isValidBanner,
	parseHoYoTimestamp,
	pickRandom,
	slugify,
	sortPullResults,
	stripHtml,
	validateBannerList,
} = require("../../gacha/games/hoyoverse-utils.js");

describe("gacha/cache", () => {
	it("returns null for missing or malformed JSON files", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pingboi-cache-"));
		try {
			assert.equal(
				readJsonIfExists(path.join(dir, "missing.json")),
				null
			);

			const badPath = path.join(dir, "bad.json");
			fs.writeFileSync(badPath, "{ not json", "utf8");
			assert.equal(readJsonIfExists(badPath), null);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it("writes buffers and JSON atomically while creating missing parent directories", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pingboi-cache-"));
		try {
			const nestedBin = path.join(dir, "a", "b", "data.bin");
			writeBufferAtomic(nestedBin, Buffer.from([1, 2, 3]));
			assert.deepEqual(
				fs.readFileSync(nestedBin),
				Buffer.from([1, 2, 3])
			);

			const nestedJson = path.join(dir, "c", "state.json");
			writeJsonAtomic(nestedJson, { ok: true, count: 7 });
			assert.deepEqual(readJsonIfExists(nestedJson), {
				ok: true,
				count: 7,
			});
			assert.deepEqual(fs.readdirSync(path.join(dir, "c")), [
				"state.json",
			]);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("gacha/games/hoyoverse-utils", () => {
	it("slugifies names cleanly", () => {
		assert.equal(slugify("Raiden Shogun!"), "raiden_shogun");
		assert.equal(slugify("  Mavuika - Pyro  "), "mavuika_pyro");
		assert.equal(slugify(null), "");
	});

	it("pickRandom selects from list and throws on empty pool", () => {
		assert.equal(
			pickRandom(["a", "b", "c"], () => 0),
			"a"
		);
		assert.equal(
			pickRandom(["a", "b", "c"], () => 0.9999),
			"c"
		);
		assert.throws(() => pickRandom([], () => 0), /empty item pool/);
	});

	it("sorts pull results by rarity desc, characters before weapons, then original order", () => {
		const sorted = sortPullResults([
			{ id: "w3", rarity: 3, itemType: "weapon" },
			{ id: "w5", rarity: 5, itemType: "weapon" },
			{ id: "c4", rarity: 4, itemType: "character" },
			{ id: "c5a", rarity: 5, itemType: "character" },
			{ id: "c5b", rarity: 5, itemType: "character" },
		]);
		assert.deepEqual(
			sorted.map((x) => x.id),
			["c5a", "c5b", "w5", "c4", "w3"]
		);
	});

	it("decodes HTML entities and strips tags", () => {
		assert.equal(
			decodeHtmlEntities(
				"A&nbsp;&amp;&nbsp;&ldquo;B&rdquo; &#39;C&#39; &#65; &#x42;"
			),
			"A & \"B\" 'C' A B"
		);
		assert.equal(stripHtml("<p>Hello <b>World</b>!</p>"), "Hello World !");
		assert.equal(stripHtml(null), "");
	});

	it("parses numeric, timezone-aware, and naive HoYo timestamps", () => {
		assert.equal(parseHoYoTimestamp(12345), 12345);
		assert.equal(
			parseHoYoTimestamp("2026-01-01T00:00:00Z"),
			Date.UTC(2026, 0, 1, 0, 0, 0)
		);
		assert.equal(
			parseHoYoTimestamp("2026/01/01 00:00:00", "-05:00"),
			Date.UTC(2026, 0, 1, 5, 0, 0)
		);
		assert.equal(parseHoYoTimestamp("not a date"), null);
		assert.equal(parseHoYoTimestamp(null), null);
	});

	it("enriches known items from lookup and slugifies unknown items", () => {
		const lookup = new Map([
			[
				"furina",
				{
					id: "furina_id",
					name: "Furina",
					type: "character",
					iconUrl: "https://example.com/furina.png",
				},
			],
		]);
		assert.deepEqual(enrichItem("FURINA", "character", 5, lookup), {
			id: "furina_id",
			name: "Furina",
			type: "character",
			rarity: 5,
			iconUrl: "https://example.com/furina.png",
		});
		assert.deepEqual(enrichItem("New Hero", "character", 5, lookup), {
			id: "new_hero",
			name: "New Hero",
			type: "character",
			rarity: 5,
			iconUrl: null,
		});
	});

	it("validates banners and banner lists with active filtering", () => {
		const validBanner = {
			id: "b1",
			type: "character_event",
			name: "Banner 1",
			startsAt: 100,
			endsAt: 200,
			featured5: [
				{ id: "f5", name: "Five", type: "character", rarity: 5 },
			],
			featured4: [
				{ id: "f4", name: "Four", type: "character", rarity: 4 },
			],
		};
		const expiredBanner = {
			...validBanner,
			id: "b2",
			startsAt: 10,
			endsAt: 50,
		};

		assert.equal(isValidBanner(validBanner), true);
		assert.equal(isValidBanner({ ...validBanner, endsAt: 100 }), false);
		assert.equal(isValidBanner({ ...validBanner, featured4: [] }), false);
		assert.equal(
			isValidBanner(
				{ ...validBanner, featured4: [] },
				{ allowEmptyFeatured4: true }
			),
			true
		);

		assert.equal(
			validateBannerList([validBanner, expiredBanner], 150, true, false)
				.length,
			1
		);
		assert.equal(
			validateBannerList([validBanner, expiredBanner], 150, true, true),
			null
		);
		assert.equal(validateBannerList([], 150, false), null);
	});
});
