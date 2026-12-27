const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const { loadItemIcon, sanitizeAssetId } = require("../../gacha/assets.js");
const { renderPullImage } = require("../../gacha/render.js");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeTempDir() {
	return fs.mkdtempSync(path.join(os.tmpdir(), "pingboi-assets-"));
}

const SAMPLE_BANNER = {
	id: "char_1",
	type: "character_event",
	name: "Chanson of Many Waters",
};

describe("gacha/assets and gacha/render", () => {
	it("sanitizes path traversal and punctuation in asset IDs", () => {
		const evil = sanitizeAssetId("../../etc/passwd");
		assert.equal(evil.includes("/"), false);
		assert.equal(evil.includes(".."), false);
		assert.match(evil, /^[a-zA-Z0-9_-]+$/);

		const punct = sanitizeAssetId("Wolf's Gravestone");
		assert.match(punct, /^[a-zA-Z0-9_-]+$/);

		assert.match(sanitizeAssetId(""), /^[a-zA-Z0-9_-]+$/);
	});

	it("deduplicates concurrent in-flight icon fetches for the same item", async () => {
		const cacheDir = makeTempDir();
		let fetchCalls = 0;
		const validPng = await renderPullImage({
			results: [
				{
					itemId: "tiny",
					itemName: "Tiny",
					itemType: "weapon",
					rarity: 3,
					pityCount: 1,
					isFeatured: false,
					wasSpecialWin: false,
				},
			],
			banner: SAMPLE_BANNER,
			iconLoader: async () => null,
		});

		const fetchImpl = async () => {
			fetchCalls += 1;
			await new Promise((resolve) => setTimeout(resolve, 25));
			return {
				ok: true,
				arrayBuffer: async () =>
					validPng.buffer.slice(
						validPng.byteOffset,
						validPng.byteOffset + validPng.byteLength
					),
			};
		};

		const item = {
			id: "dedup_item",
			iconUrl: "https://example.com/icon.png",
		};
		const results = await Promise.all([
			loadItemIcon(item, { cacheDir, fetchImpl }),
			loadItemIcon(item, { cacheDir, fetchImpl }),
			loadItemIcon(item, { cacheDir, fetchImpl }),
		]);

		assert.equal(fetchCalls, 1);
		assert.ok(results[0]);
		assert.ok(results[1]);
		assert.ok(results[2]);
	});

	it("returns null and does not cache corrupt non-image bytes", async () => {
		const cacheDir = makeTempDir();
		const corrupt = Buffer.from("<html>not a png</html>", "utf8");
		const icon = await loadItemIcon(
			{ id: "bad_png", iconUrl: "https://example.com/bad.png" },
			{
				cacheDir,
				fetchImpl: async () => ({
					ok: true,
					arrayBuffer: async () =>
						corrupt.buffer.slice(
							corrupt.byteOffset,
							corrupt.byteOffset + corrupt.byteLength
						),
				}),
			}
		);

		assert.equal(icon, null);
		assert.equal(fs.existsSync(path.join(cacheDir, "bad_png.png")), false);
	});

	it("renders valid PNG buffer for 1-pull with missing icon fallback", async () => {
		const buf = await renderPullImage({
			results: [
				{
					itemId: "furina",
					itemName: "Furina",
					itemType: "character",
					rarity: 5,
					pityCount: 74,
					isFeatured: true,
					wasSpecialWin: true,
				},
			],
			banner: SAMPLE_BANNER,
			iconLoader: async () => null,
		});

		assert.ok(Buffer.isBuffer(buf));
		assert.deepEqual(buf.subarray(0, 8), PNG_MAGIC);
		assert.ok(buf.length > 1000);
	});

	it("renders valid PNG buffer for 10-pull with mixed rarities, Radiance, and missing icons", async () => {
		const tenPull = [
			{
				itemId: "furina",
				itemName: "Furina",
				itemType: "character",
				rarity: 5,
				pityCount: 76,
				isFeatured: true,
				wasSpecialWin: true,
			},
			{
				itemId: "bennett",
				itemName: "Bennett",
				itemType: "character",
				rarity: 4,
				pityCount: 77,
				isFeatured: true,
				wasSpecialWin: false,
			},
			{
				itemId: "fav_sword",
				itemName: "Favonius Sword",
				itemType: "weapon",
				rarity: 4,
				pityCount: 78,
				isFeatured: false,
				wasSpecialWin: false,
			},
			...Array.from({ length: 7 }, (_, i) => ({
				itemId: `w3_${i}`,
				itemName: "Thrilling Tales of Dragon Slayers",
				itemType: "weapon",
				rarity: 3,
				pityCount: i + 1,
				isFeatured: false,
				wasSpecialWin: false,
			})),
		];

		const buf = await renderPullImage({
			results: tenPull,
			banner: SAMPLE_BANNER,
			iconLoader: async () => null,
		});

		assert.ok(Buffer.isBuffer(buf));
		assert.deepEqual(buf.subarray(0, 8), PNG_MAGIC);
		assert.ok(buf.length > 5000);
	});
});
