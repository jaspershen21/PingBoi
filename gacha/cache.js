const fs = require("node:fs");
const path = require("node:path");

function readJsonIfExists(filePath) {
	try {
		if (!fs.existsSync(filePath)) return null;
		const raw = fs.readFileSync(filePath, "utf8");
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

function writeBufferAtomic(filePath, buffer) {
	const dir = path.dirname(filePath);
	fs.mkdirSync(dir, { recursive: true });
	const tmpPath = path.join(
		dir,
		`.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
	);
	try {
		fs.writeFileSync(tmpPath, buffer);
		fs.renameSync(tmpPath, filePath);
	} catch (error) {
		try {
			if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
		} catch {
			// Ignore cleanup failures after write error.
		}
		throw error;
	}
}

function writeJsonAtomic(filePath, data) {
	const serialized = JSON.stringify(data, null, 2);
	writeBufferAtomic(filePath, Buffer.from(serialized, "utf8"));
}

module.exports = {
	readJsonIfExists,
	writeBufferAtomic,
	writeJsonAtomic,
};
