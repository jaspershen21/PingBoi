const fs = require("node:fs");
const path = require("node:path");
const { loadImage } = require("@napi-rs/canvas");
const { writeBufferAtomic } = require("./cache.js");

const DEFAULT_IMAGE_CACHE_DIR = path.join(
	__dirname,
	"..",
	"data",
	"cache",
	"images"
);
const DEFAULT_TIMEOUT_MS = 5_000;

const inFlightLoads = new Map();

function sanitizeAssetId(rawId) {
	if (!rawId || typeof rawId !== "string") return "unknown";
	const cleaned = rawId
		.replace(/[^a-zA-Z0-9_-]/g, "_")
		.replace(/_+/g, "_")
		.replace(/^_|_$/g, "")
		.slice(0, 80);
	return cleaned || "unknown";
}

function resolveSafeCachePath(cacheDir, assetId) {
	const safeId = sanitizeAssetId(assetId);
	const resolvedDir = path.resolve(cacheDir);
	const targetPath = path.resolve(resolvedDir, `${safeId}.png`);
	if (!targetPath.startsWith(`${resolvedDir}${path.sep}`)) {
		throw new Error(`Unsafe cache path resolved for asset: ${assetId}`);
	}
	return targetPath;
}

async function fetchAndCacheIcon({ url, filePath, fetchImpl, timeoutMs }) {
	const response = await fetchImpl(url, {
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok) return null;

	const arrayBuffer = await response.arrayBuffer();
	const buffer = Buffer.from(arrayBuffer);
	if (buffer.length === 0) return null;

	// Validate image decoding BEFORE committing to disk cache so corrupt bytes are never cached.
	const image = await loadImage(buffer);
	writeBufferAtomic(filePath, buffer);
	return image;
}

async function loadItemIcon(
	item,
	{
		cacheDir = DEFAULT_IMAGE_CACHE_DIR,
		fetchImpl = fetch,
		timeoutMs = DEFAULT_TIMEOUT_MS,
	} = {}
) {
	if (!item?.id) return null;

	let filePath;
	try {
		filePath = resolveSafeCachePath(cacheDir, item.id);
	} catch {
		return null;
	}

	if (fs.existsSync(filePath)) {
		try {
			return await loadImage(filePath);
		} catch {
			// Corrupt local cache file; remove and attempt re-fetch if URL exists.
			try {
				fs.unlinkSync(filePath);
			} catch {
				// Ignore unlink error.
			}
		}
	}

	if (!item.iconUrl || typeof item.iconUrl !== "string") {
		return null;
	}

	const key = `${filePath}|${item.iconUrl}`;
	if (inFlightLoads.has(key)) {
		return inFlightLoads.get(key);
	}

	const loadPromise = fetchAndCacheIcon({
		url: item.iconUrl,
		filePath,
		fetchImpl,
		timeoutMs,
	})
		.catch(() => null)
		.finally(() => {
			inFlightLoads.delete(key);
		});

	inFlightLoads.set(key, loadPromise);
	return loadPromise;
}

module.exports = {
	DEFAULT_IMAGE_CACHE_DIR,
	sanitizeAssetId,
	loadItemIcon,
};
