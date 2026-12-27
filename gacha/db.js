const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const DEFAULT_DB_PATH = path.join(__dirname, "..", "data", "gacha.db");

const DEFAULT_PITY = Object.freeze({
	pity5: 0,
	pity4: 0,
	guaranteed5: false,
	guaranteed4: false,
	specialCounter: 0,
});

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS pulls (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	guild_id TEXT,
	game TEXT NOT NULL,
	banner_type TEXT NOT NULL,
	banner_id TEXT NOT NULL,
	banner_name TEXT NOT NULL,
	item_id TEXT NOT NULL,
	item_name TEXT NOT NULL,
	item_type TEXT NOT NULL,
	rarity INTEGER NOT NULL,
	pity_count INTEGER NOT NULL,
	four_star_pity INTEGER NOT NULL,
	is_featured INTEGER NOT NULL,
	was_guaranteed INTEGER NOT NULL,
	was_special_win INTEGER NOT NULL,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pulls_user_game
	ON pulls (user_id, game, id DESC);

CREATE INDEX IF NOT EXISTS idx_pulls_guild_game
	ON pulls (guild_id, game, banner_type);

CREATE TABLE IF NOT EXISTS user_pity (
	user_id TEXT NOT NULL,
	game TEXT NOT NULL,
	pity_pool TEXT NOT NULL,
	pity_5 INTEGER NOT NULL DEFAULT 0,
	pity_4 INTEGER NOT NULL DEFAULT 0,
	guaranteed_5 INTEGER NOT NULL DEFAULT 0,
	guaranteed_4 INTEGER NOT NULL DEFAULT 0,
	special_counter INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (user_id, game, pity_pool)
);
`;

function safeRatio(numerator, denominator) {
	if (!denominator) return null;
	return numerator / denominator;
}

function createDb(dbPath = DEFAULT_DB_PATH) {
	if (dbPath !== ":memory:") {
		fs.mkdirSync(path.dirname(dbPath), { recursive: true });
	}

	const sqlite = new DatabaseSync(dbPath);
	sqlite.exec("PRAGMA journal_mode = WAL;");
	sqlite.exec("PRAGMA foreign_keys = ON;");
	sqlite.exec(SCHEMA_SQL);

	const stmtGetPity = sqlite.prepare(`
		SELECT pity_5, pity_4, guaranteed_5, guaranteed_4, special_counter
		FROM user_pity
		WHERE user_id = ? AND game = ? AND pity_pool = ?
	`);

	const stmtInsertPull = sqlite.prepare(`
		INSERT INTO pulls (
			user_id, guild_id, game, banner_type, banner_id, banner_name,
			item_id, item_name, item_type, rarity, pity_count, four_star_pity,
			is_featured, was_guaranteed, was_special_win, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`);

	const stmtUpsertPity = sqlite.prepare(`
		INSERT INTO user_pity (
			user_id, game, pity_pool, pity_5, pity_4,
			guaranteed_5, guaranteed_4, special_counter
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, game, pity_pool) DO UPDATE SET
			pity_5 = excluded.pity_5,
			pity_4 = excluded.pity_4,
			guaranteed_5 = excluded.guaranteed_5,
			guaranteed_4 = excluded.guaranteed_4,
			special_counter = excluded.special_counter
	`);

	const stmtOverallStats = sqlite.prepare(`
		SELECT
			COUNT(*) AS total_pulls,
			SUM(CASE WHEN rarity = 5 THEN 1 ELSE 0 END) AS count_5,
			SUM(CASE WHEN rarity = 4 THEN 1 ELSE 0 END) AS count_4,
			AVG(CASE WHEN rarity = 5 THEN pity_count END) AS avg_pity_5,
			AVG(CASE WHEN rarity = 4 THEN four_star_pity END) AS avg_pity_4
		FROM pulls
		WHERE user_id = ? AND game = ?
	`);

	const stmtBannerStats = sqlite.prepare(`
		SELECT
			COUNT(*) AS total_pulls,
			SUM(CASE WHEN rarity = 5 THEN 1 ELSE 0 END) AS count_5,
			AVG(CASE WHEN rarity = 5 THEN pity_count END) AS avg_pity_5,
			SUM(CASE WHEN rarity = 5 AND was_guaranteed = 0 AND is_featured = 1 THEN 1 ELSE 0 END) AS non_guar_wins,
			SUM(CASE WHEN rarity = 5 AND was_guaranteed = 0 AND is_featured = 0 THEN 1 ELSE 0 END) AS non_guar_losses,
			SUM(CASE WHEN rarity = 5 AND was_special_win = 1 THEN 1 ELSE 0 END) AS special_wins
		FROM pulls
		WHERE user_id = ? AND game = ? AND banner_type = ?
	`);

	const stmtRecentFives = sqlite.prepare(`
		SELECT
			banner_type, banner_name, item_id, item_name, item_type,
			pity_count, is_featured, was_guaranteed, was_special_win, created_at
		FROM pulls
		WHERE user_id = ? AND game = ? AND rarity = 5
		ORDER BY id DESC
		LIMIT 10
	`);

	function getPity(userId, game, pityPool) {
		const row = stmtGetPity.get(userId, game, pityPool);
		if (!row) {
			return { ...DEFAULT_PITY };
		}
		return {
			pity5: row.pity_5,
			pity4: row.pity_4,
			guaranteed5: row.guaranteed_5 === 1,
			guaranteed4: row.guaranteed_4 === 1,
			specialCounter: row.special_counter,
		};
	}

	function recordBatch({
		userId,
		guildId,
		game,
		banner,
		results,
		pityAfter,
	}) {
		sqlite.exec("BEGIN");
		try {
			for (const r of results) {
				stmtInsertPull.run(
					userId,
					guildId ?? null,
					game,
					banner.type,
					banner.id,
					banner.name,
					r.itemId,
					r.itemName,
					r.itemType,
					r.rarity,
					r.pityCount,
					r.fourStarPity,
					r.isFeatured ? 1 : 0,
					r.wasGuaranteed ? 1 : 0,
					r.wasSpecialWin ? 1 : 0,
					r.createdAt ?? Date.now()
				);
			}

			stmtUpsertPity.run(
				userId,
				game,
				banner.pityPool ?? banner.type,
				pityAfter.pity5,
				pityAfter.pity4,
				pityAfter.guaranteed5 ? 1 : 0,
				pityAfter.guaranteed4 ? 1 : 0,
				pityAfter.specialCounter ?? 0
			);

			sqlite.exec("COMMIT");
		} catch (error) {
			sqlite.exec("ROLLBACK");
			throw error;
		}
	}

	function getUserStats(userId, game) {
		const overall = stmtOverallStats.get(userId, game);
		const totalPulls = overall.total_pulls ?? 0;
		const count5 = overall.count_5 ?? 0;
		const count4 = overall.count_4 ?? 0;

		const charRow = stmtBannerStats.get(userId, game, "character_event");
		const charPity = getPity(userId, game, "character_event");
		const charTotal = charRow.total_pulls ?? 0;
		const charCount5 = charRow.count_5 ?? 0;
		const charWins = charRow.non_guar_wins ?? 0;
		const charLosses = charRow.non_guar_losses ?? 0;

		const weapRow = stmtBannerStats.get(userId, game, "weapon_event");
		const weapPity = getPity(userId, game, "weapon_event");
		const weapTotal = weapRow.total_pulls ?? 0;
		const weapCount5 = weapRow.count_5 ?? 0;
		const weapWins = weapRow.non_guar_wins ?? 0;
		const weapLosses = weapRow.non_guar_losses ?? 0;

		const recentFiveStars = stmtRecentFives.all(userId, game).map((r) => ({
			bannerType: r.banner_type,
			bannerName: r.banner_name,
			itemId: r.item_id,
			itemName: r.item_name,
			itemType: r.item_type,
			pityCount: r.pity_count,
			isFeatured: r.is_featured === 1,
			wasGuaranteed: r.was_guaranteed === 1,
			wasSpecialWin: r.was_special_win === 1,
			createdAt: r.created_at,
		}));

		return {
			totalPulls,
			count5,
			count4,
			rate5: safeRatio(count5, totalPulls),
			rate4: safeRatio(count4, totalPulls),
			avgPity5: overall.avg_pity_5 ?? null,
			avgPity4: overall.avg_pity_4 ?? null,
			character: {
				totalPulls: charTotal,
				count5: charCount5,
				...charPity,
				rate5: safeRatio(charCount5, charTotal),
				avgPity5: charRow.avg_pity_5 ?? null,
				fiftyFiftyWins: charWins,
				fiftyFiftyLosses: charLosses,
				radianceCount: charRow.special_wins ?? 0,
				fiftyFiftyWinRate: safeRatio(charWins, charWins + charLosses),
			},
			weapon: {
				totalPulls: weapTotal,
				count5: weapCount5,
				...weapPity,
				rate5: safeRatio(weapCount5, weapTotal),
				avgPity5: weapRow.avg_pity_5 ?? null,
				seventyFiveWins: weapWins,
				seventyFiveLosses: weapLosses,
				seventyFiveWinRate: safeRatio(weapWins, weapWins + weapLosses),
			},
			recentFiveStars,
		};
	}

	const stmtBannerPullState = sqlite.prepare(`
		SELECT
			COUNT(*) AS banner_pulls,
			SUM(CASE WHEN rarity >= 5 THEN 1 ELSE 0 END) AS count_5_plus,
			SUM(CASE WHEN rarity = 6 AND is_featured = 1 THEN 1 ELSE 0 END) AS featured_6_count
		FROM pulls
		WHERE user_id = ? AND game = ? AND banner_id = ?
	`);

	const stmtOverallStats6 = sqlite.prepare(`
		SELECT
			COUNT(*) AS total_pulls,
			SUM(CASE WHEN rarity = 6 THEN 1 ELSE 0 END) AS count_6,
			SUM(CASE WHEN rarity = 5 THEN 1 ELSE 0 END) AS count_5,
			SUM(CASE WHEN rarity = 4 THEN 1 ELSE 0 END) AS count_4,
			SUM(CASE WHEN rarity = 3 THEN 1 ELSE 0 END) AS count_3,
			AVG(CASE WHEN rarity = 6 THEN pity_count END) AS avg_pity_6,
			SUM(CASE WHEN rarity = 6 AND was_guaranteed = 0 AND is_featured = 1 THEN 1 ELSE 0 END) AS non_guar_wins,
			SUM(CASE WHEN rarity = 6 AND was_guaranteed = 0 AND is_featured = 0 THEN 1 ELSE 0 END) AS non_guar_losses
		FROM pulls
		WHERE user_id = ? AND game = ?
	`);

	const stmtBannerStats6 = sqlite.prepare(`
		SELECT
			COUNT(*) AS total_pulls,
			SUM(CASE WHEN rarity = 6 THEN 1 ELSE 0 END) AS count_6,
			AVG(CASE WHEN rarity = 6 THEN pity_count END) AS avg_pity_6,
			SUM(CASE WHEN rarity = 6 AND was_guaranteed = 0 AND is_featured = 1 THEN 1 ELSE 0 END) AS non_guar_wins,
			SUM(CASE WHEN rarity = 6 AND was_guaranteed = 0 AND is_featured = 0 THEN 1 ELSE 0 END) AS non_guar_losses
		FROM pulls
		WHERE user_id = ? AND game = ? AND banner_type = ?
	`);

	const stmtRecentSixes = sqlite.prepare(`
		SELECT
			banner_type, banner_name, item_id, item_name, item_type,
			pity_count, is_featured, was_guaranteed, was_special_win, created_at
		FROM pulls
		WHERE user_id = ? AND game = ? AND rarity = 6
		ORDER BY id DESC
		LIMIT 10
	`);

	function getBannerPullState(userId, game, bannerId) {
		const row = stmtBannerPullState.get(userId, game, bannerId);
		return {
			bannerPulls: row?.banner_pulls ?? 0,
			hasPulled5Plus: (row?.count_5_plus ?? 0) > 0,
			hasPulledFeatured6: (row?.featured_6_count ?? 0) > 0,
		};
	}

	function getGameUserStats(userId, game) {
		if (game !== "arknights") {
			return getUserStats(userId, game);
		}
		const overall = stmtOverallStats6.get(userId, game);
		const totalPulls = overall.total_pulls ?? 0;
		const count6 = overall.count_6 ?? 0;
		const count5 = overall.count_5 ?? 0;
		const count4 = overall.count_4 ?? 0;
		const count3 = overall.count_3 ?? 0;

		const stdRow = stmtBannerStats6.get(userId, game, "standard");
		const stdPity = getPity(userId, game, "standard");
		const limRow = stmtBannerStats6.get(userId, game, "limited");

		const stdWins = stdRow.non_guar_wins ?? 0;
		const stdLosses = stdRow.non_guar_losses ?? 0;
		const limWins = limRow.non_guar_wins ?? 0;
		const limLosses = limRow.non_guar_losses ?? 0;

		const recentSixStars = stmtRecentSixes.all(userId, game).map((r) => ({
			bannerType: r.banner_type,
			bannerName: r.banner_name,
			itemId: r.item_id,
			itemName: r.item_name,
			itemType: r.item_type,
			pityCount: r.pity_count,
			isFeatured: r.is_featured === 1,
			wasGuaranteed: r.was_guaranteed === 1,
			wasSpecialWin: r.was_special_win === 1,
			createdAt: r.created_at,
		}));

		return {
			isSixStarGame: true,
			totalPulls,
			count6,
			count5,
			count4,
			count3,
			rate6: safeRatio(count6, totalPulls),
			rate5: safeRatio(count5, totalPulls),
			rate4: safeRatio(count4, totalPulls),
			avgPity6: overall.avg_pity_6 ?? null,
			standard: {
				totalPulls: stdRow.total_pulls ?? 0,
				count6: stdRow.count_6 ?? 0,
				pity6: stdPity.pity5,
				avgPity6: stdRow.avg_pity_6 ?? null,
				wins: stdWins,
				losses: stdLosses,
				winRate: safeRatio(stdWins, stdWins + stdLosses),
			},
			limited: {
				totalPulls: limRow.total_pulls ?? 0,
				count6: limRow.count_6 ?? 0,
				avgPity6: limRow.avg_pity_6 ?? null,
				wins: limWins,
				losses: limLosses,
				winRate: safeRatio(limWins, limWins + limLosses),
			},
			recentSixStars,
		};
	}

	function getLeaderboard({
		guildId,
		game,
		metric,
		banner = "character_event",
		callerUserId = null,
	}) {
		const isAk = game === "arknights";
		const highRarity = isAk ? 6 : 5;
		let effectiveBanner =
			metric === "win_5050" ? "character_event" : banner;
		if (isAk) {
			if (effectiveBanner === "character_event")
				effectiveBanner = "standard";
			else if (effectiveBanner === "weapon_event")
				effectiveBanner = "limited";
		}
		const params = [guildId, game];
		let bannerClause = "";
		if (effectiveBanner !== "all") {
			bannerClause = "AND banner_type = ?";
			params.push(effectiveBanner);
		}

		const rows = sqlite
			.prepare(
				`
				SELECT
					user_id,
					COUNT(*) AS total_pulls,
					SUM(CASE WHEN rarity = ${highRarity} THEN 1 ELSE 0 END) AS count_5,
					AVG(CASE WHEN rarity = ${highRarity} THEN pity_count END) AS avg_pity_5,
					SUM(CASE WHEN rarity = ${highRarity} AND was_guaranteed = 0 AND is_featured = 1 THEN 1 ELSE 0 END) AS non_guar_wins,
					SUM(CASE WHEN rarity = ${highRarity} AND was_guaranteed = 0 AND is_featured = 0 THEN 1 ELSE 0 END) AS non_guar_losses
				FROM pulls
				WHERE guild_id = ? AND game = ? ${bannerClause}
				GROUP BY user_id
			`
			)
			.all(...params);

		const qualified = [];
		for (const row of rows) {
			const totalPulls = row.total_pulls ?? 0;
			const count5 = row.count_5 ?? 0;
			const nonGuarTotal =
				(row.non_guar_wins ?? 0) + (row.non_guar_losses ?? 0);

			let value = null;
			let sampleSize = totalPulls;
			if (metric === "avg_5_pity") {
				if (totalPulls < 10 || count5 < 1) continue;
				value = row.avg_pity_5;
				sampleSize = count5;
			} else if (metric === "five_star_rate") {
				if (totalPulls < 20) continue;
				value = count5 / totalPulls;
				sampleSize = totalPulls;
			} else if (metric === "win_5050") {
				if (nonGuarTotal < 2) continue;
				value = (row.non_guar_wins ?? 0) / nonGuarTotal;
				sampleSize = nonGuarTotal;
			} else if (metric === "total_pulls") {
				if (totalPulls < 1) continue;
				value = totalPulls;
				sampleSize = totalPulls;
			} else if (metric === "total_5_stars") {
				if (count5 < 1) continue;
				value = count5;
				sampleSize = totalPulls;
			} else {
				throw new Error(`Unsupported leaderboard metric: ${metric}`);
			}

			qualified.push({
				userId: row.user_id,
				value,
				sampleSize,
				totalPulls,
				count5,
			});
		}

		const ascending = metric === "avg_5_pity";
		qualified.sort((a, b) => {
			if (a.value !== b.value) {
				return ascending ? a.value - b.value : b.value - a.value;
			}
			return b.sampleSize - a.sampleSize;
		});

		const ranked = qualified.map((entry, idx) => ({
			rank: idx + 1,
			userId: entry.userId,
			value: entry.value,
			sampleSize: entry.sampleSize,
		}));

		let serverAverage = null;
		const serverRow = sqlite
			.prepare(
				`
				SELECT
					COUNT(*) AS total_pulls,
					SUM(CASE WHEN rarity = ${highRarity} THEN 1 ELSE 0 END) AS count_5,
					AVG(CASE WHEN rarity = ${highRarity} THEN pity_count END) AS avg_pity_5,
					SUM(CASE WHEN rarity = ${highRarity} AND was_guaranteed = 0 AND is_featured = 1 THEN 1 ELSE 0 END) AS non_guar_wins,
					SUM(CASE WHEN rarity = ${highRarity} AND was_guaranteed = 0 AND is_featured = 0 THEN 1 ELSE 0 END) AS non_guar_losses
				FROM pulls
				WHERE guild_id = ? AND game = ? ${bannerClause}
			`
			)
			.get(...params);

		if (serverRow && serverRow.total_pulls > 0) {
			if (metric === "avg_5_pity") {
				serverAverage = serverRow.avg_pity_5 ?? null;
			} else if (metric === "five_star_rate") {
				serverAverage = safeRatio(
					serverRow.count_5 ?? 0,
					serverRow.total_pulls
				);
			} else if (metric === "win_5050") {
				const denom =
					(serverRow.non_guar_wins ?? 0) +
					(serverRow.non_guar_losses ?? 0);
				serverAverage = safeRatio(serverRow.non_guar_wins ?? 0, denom);
			} else if (metric === "total_pulls") {
				serverAverage = serverRow.total_pulls / rows.length;
			} else if (metric === "total_5_stars") {
				serverAverage = (serverRow.count_5 ?? 0) / rows.length;
			}
		}

		const callerEntry = callerUserId
			? (ranked.find((e) => e.userId === callerUserId) ?? null)
			: null;

		return {
			metric,
			effectiveBanner,
			requestedBanner: banner,
			serverAverage,
			entries: ranked.slice(0, 10),
			callerEntry,
		};
	}

	function close() {
		sqlite.close();
	}

	return {
		getPity,
		getBannerPullState,
		recordBatch,
		getUserStats,
		getGameUserStats,
		getLeaderboard,
		close,
	};
}

let singletonDb = null;

function getDb() {
	if (!singletonDb) {
		singletonDb = createDb(DEFAULT_DB_PATH);
	}
	return singletonDb;
}

function closeDb() {
	if (singletonDb) {
		singletonDb.close();
		singletonDb = null;
	}
}

module.exports = {
	createDb,
	getDb,
	closeDb,
	DEFAULT_PITY,
};
