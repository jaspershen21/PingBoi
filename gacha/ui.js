const {
	ActionRowBuilder,
	AttachmentBuilder,
	ButtonBuilder,
	ButtonStyle,
	ComponentType,
	EmbedBuilder,
	StringSelectMenuBuilder,
} = require("discord.js");

const CUSTOM_IDS = Object.freeze({
	SELECT_BANNER: "gacha_select_banner",
	PULL_1: "gacha_pull_1",
	PULL_10: "gacha_pull_10",
	SWITCH_BANNER: "gacha_switch_banner",
	VIEW_STATS: "gacha_view_stats",
});

function formatPercent(ratio) {
	if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) {
		return "N/A";
	}
	return `${(ratio * 100).toFixed(1)}%`;
}

function formatNumber(value, digits = 1) {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return "N/A";
	}
	return value.toFixed(digits);
}

const DEFAULT_LABELS = Object.freeze({
	characterBanner: "Character Event",
	weaponBanner: "Weapon Event",
	highRarity: "5★",
	midRarity: "4★",
	lowRarity: "3★",
	hasRadiance: true,
	pullVerb: "Pull",
});

function getGameLabels(game) {
	return {
		...DEFAULT_LABELS,
		...(typeof game?.getLabels === "function" ? game.getLabels() : {}),
	};
}

function bannerTypeLabel(type, labels = DEFAULT_LABELS) {
	if (type === "weapon_event" || type === "limited") {
		return labels.weaponBanner;
	}
	if (type === "character_event" || type === "standard") {
		return labels.characterBanner;
	}
	return "All Banners";
}

function buildBannerPickerPayload({
	game,
	banners,
	selectedBannerId,
	isStale = false,
	notice = null,
}) {
	const selected =
		banners.find((b) => b.id === selectedBannerId) ?? banners[0];
	const palette = game.getPalette();
	const labels = getGameLabels(game);

	const lines = banners.map((b) => {
		const isSelected = b.id === selected.id;
		const marker = isSelected ? "▸ " : "";
		const endsUnix = Math.floor(b.endsAt / 1000);
		if (labels.isSixStarGame) {
			const f6 =
				b.featured6?.length > 0
					? b.featured6.map((i) => i.name).join(", ")
					: "Standard 6★ pool";
			const f5 =
				b.featured5?.length > 0
					? b.featured5.map((i) => i.name).join(", ")
					: "Standard 5★ pool";
			return `${marker}**${b.name}** (${bannerTypeLabel(b.type, labels)})\n6★: ${f6}\n5★: ${f5}\nEnds <t:${endsUnix}:R>`;
		}
		const f5 = b.featured5.map((i) => i.name).join(", ");
		const f4 =
			b.featured4.length > 0
				? b.featured4.map((i) => i.name).join(", ")
				: "Standard pool";
		return `${marker}**${b.name}** (${bannerTypeLabel(b.type, labels)})\n${labels.highRarity}: ${f5}\n${labels.midRarity}: ${f4}\nEnds <t:${endsUnix}:R>`;
	});

	const descriptionParts = [];
	if (notice) descriptionParts.push(`> ${notice}`);
	if (isStale) {
		descriptionParts.push(
			"> ⚠️ Using cached banner data (live refresh temporarily unavailable)."
		);
	}
	descriptionParts.push(lines.join("\n\n"));

	const embed = new EmbedBuilder()
		.setColor((palette[6] ?? palette[5]).colorInt)
		.setTitle(`Active ${game.displayName} Banners`)
		.setDescription(descriptionParts.join("\n\n"))
		.setFooter({
			text: `Selected: ${selected.name} • Use the menu below to switch banners`,
		});

	const select = new StringSelectMenuBuilder()
		.setCustomId(CUSTOM_IDS.SELECT_BANNER)
		.setPlaceholder("Choose an active banner")
		.addOptions(
			banners.slice(0, 25).map((b) => {
				const topList = labels.isSixStarGame
					? (b.featured6 ?? [])
					: (b.featured5 ?? []);
				const topText =
					topList.length > 0
						? topList.map((i) => i.name).join(", ")
						: "Standard pool";
				return {
					label: b.name.slice(0, 100),
					description:
						`${bannerTypeLabel(b.type, labels)} — ${topText}`.slice(
							0,
							100
						),
					value: b.id.slice(0, 100),
					default: b.id === selected.id,
				};
			})
		);

	const buttons = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.PULL_1)
			.setLabel("Pull 1")
			.setStyle(ButtonStyle.Primary),
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.PULL_10)
			.setLabel("Pull 10")
			.setStyle(ButtonStyle.Success),
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.VIEW_STATS)
			.setLabel("Stats")
			.setStyle(ButtonStyle.Secondary)
	);

	return {
		embeds: [embed],
		components: [new ActionRowBuilder().addComponents(select), buttons],
		files: [],
		attachments: [],
	};
}

function buildPullResultPayload({
	game,
	banner,
	sortedResults,
	pityAfter,
	bannerStateAfter = null,
	imageBuffer,
	isStale = false,
}) {
	const palette = game.getPalette();
	const labels = getGameLabels(game);
	const highestRarity = Math.max(...sortedResults.map((r) => r.rarity));
	const style = palette[highestRarity] ?? palette[3];
	const summaryLines = [];

	if (labels.isSixStarGame) {
		const sixes = sortedResults.filter((r) => r.rarity === 6);
		const fives = sortedResults.filter((r) => r.rarity === 5);

		if (sixes.length > 0) {
			summaryLines.push("**6★ Drops:**");
			for (const item of sixes) {
				let tag = item.isFeatured ? "Rate-Up" : "Off-Banner";
				if (item.wasGuaranteed) tag = "150-Pull Guarantee";
				summaryLines.push(
					`• **${item.itemName}** (Pity #${item.pityCount} • ${tag})`
				);
			}
		}
		if (fives.length > 0) {
			summaryLines.push(
				`**5★ Drops:** ${fives.map((i) => i.itemName).join(", ")}`
			);
		}
		if (summaryLines.length === 0) {
			const first = sortedResults[0];
			summaryLines.push(`${first.rarity}★ **${first.itemName}**`);
		}

		const statusParts = [`6★ Pity: **${pityAfter.pity5}/99**`];
		if (bannerStateAfter) {
			if (
				!bannerStateAfter.hasPulled5Plus &&
				bannerStateAfter.bannerPulls < 10
			) {
				statusParts.push(
					`First-10 5★+: **${bannerStateAfter.bannerPulls}/10**`
				);
			}
			if (
				banner.ruleType === "SINGLE" &&
				!bannerStateAfter.hasPulledFeatured6
			) {
				statusParts.push(
					`150-Pull Guar: **${bannerStateAfter.bannerPulls}/150**`
				);
			}
		}
		summaryLines.push("", statusParts.join(" • "));
	} else {
		const maxPity = banner.type === "weapon_event" ? 80 : 90;
		const fiveStars = sortedResults.filter((r) => r.rarity === 5);
		const fourStars = sortedResults.filter((r) => r.rarity === 4);

		if (fiveStars.length > 0) {
			summaryLines.push(`**${labels.highRarity} Drops:**`);
			for (const item of fiveStars) {
				let tag = "Won";
				if (item.wasSpecialWin) {
					tag = "CAPTURING RADIANCE!";
				} else if (item.wasGuaranteed) {
					tag = "Guaranteed";
				} else if (!item.isFeatured) {
					tag =
						banner.type === "weapon_event"
							? "Lost 75/25"
							: "Lost 50/50";
				} else {
					tag =
						banner.type === "weapon_event"
							? "Won 75/25"
							: "Won 50/50";
				}
				summaryLines.push(
					`• **${item.itemName}** (Pity #${item.pityCount} • ${tag})`
				);
			}
		}

		if (fourStars.length > 0) {
			summaryLines.push(
				`**${labels.midRarity} Drops:** ${fourStars.map((i) => i.itemName).join(", ")}`
			);
		}

		if (summaryLines.length === 0) {
			const item = sortedResults[0];
			summaryLines.push(`${labels.lowRarity} **${item.itemName}**`);
		}

		const guaranteeText = pityAfter.guaranteed5
			? `Guaranteed Featured ${labels.highRarity}`
			: banner.type === "weapon_event"
				? "75/25 Active"
				: labels.hasRadiance
					? `50/50 Active (Radiance: ${pityAfter.specialCounter}/3)`
					: "50/50 Active";

		summaryLines.push(
			"",
			`Pity: **${pityAfter.pity5}/${maxPity}** • ${labels.midRarity} Pity: **${pityAfter.pity4}/10** • ${guaranteeText}`
		);
	}

	if (isStale) {
		summaryLines.push("_⚠️ Banner data served from stale cache._");
	}

	const attachment = new AttachmentBuilder(imageBuffer, {
		name: "pull-result.png",
	});

	const embed = new EmbedBuilder()
		.setColor(style.colorInt)
		.setTitle(
			`${banner.name} — ${sortedResults.length} Pull${sortedResults.length === 1 ? "" : "s"}`
		)
		.setDescription(summaryLines.join("\n"))
		.setImage("attachment://pull-result.png")
		.setFooter({ text: bannerTypeLabel(banner.type, labels) });

	const buttons = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.PULL_1)
			.setLabel("Pull 1")
			.setStyle(ButtonStyle.Primary),
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.PULL_10)
			.setLabel("Pull 10")
			.setStyle(ButtonStyle.Success),
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.SWITCH_BANNER)
			.setLabel("Switch Banner")
			.setStyle(ButtonStyle.Secondary),
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.VIEW_STATS)
			.setLabel("Stats")
			.setStyle(ButtonStyle.Secondary)
	);

	return {
		embeds: [embed],
		files: [attachment],
		attachments: [],
		components: [buttons],
	};
}

function buildStatsPayload({ game, targetUser, stats }) {
	const palette = game.getPalette();
	const labels = getGameLabels(game);
	const name = targetUser.displayName ?? targetUser.username ?? "Player";

	if (stats.isSixStarGame) {
		const overallText = [
			`Total Pulls: **${stats.totalPulls}**`,
			`6★: **${stats.count6}** (${formatPercent(stats.rate6)}) • Avg Pity: **${formatNumber(stats.avgPity6)}**`,
			`5★: **${stats.count5}** (${formatPercent(stats.rate5)}) • 4★: **${stats.count4}** • 3★: **${stats.count3}**`,
		].join("\n");

		const stdText = [
			`Pulls: **${stats.standard.totalPulls}** • Current 6★ Pity: **${stats.standard.pity6}/99**`,
			`6★ Rate-Up Win Rate: **${formatPercent(stats.standard.winRate)}** (${stats.standard.wins}W / ${stats.standard.losses}L)`,
		].join("\n");

		const limText = [
			`Pulls: **${stats.limited.totalPulls}** • 6★ Count: **${stats.limited.count6}**`,
			`70% Rate-Up Win Rate: **${formatPercent(stats.limited.winRate)}** (${stats.limited.wins}W / ${stats.limited.losses}L)`,
		].join("\n");

		const recentLines = stats.recentSixStars.map((r) => {
			let tag = r.isFeatured ? "Rate-Up" : "Off-Banner";
			if (r.wasGuaranteed) tag = "150-Pull Guar";
			const scope = r.bannerType === "limited" ? "L" : "S";
			return `\`[${scope}]\` **${r.itemName}** — Pity #${r.pityCount} (${tag})`;
		});

		const embed = new EmbedBuilder()
			.setColor((palette[6] ?? palette[5]).colorInt)
			.setTitle(`${name}'s ${game.displayName} Stats (Global)`)
			.addFields(
				{ name: "Overall", value: overallText },
				{ name: "Standard Headhunting", value: stdText },
				{ name: "Limited Headhunting", value: limText },
				{
					name: "Recent 6★ History",
					value:
						recentLines.length > 0
							? recentLines.join("\n")
							: "No 6★ drops yet.",
				}
			)
			.setFooter({
				text: "Pity and personal stats follow you across all servers.",
			});

		const avatarUrl =
			typeof targetUser.displayAvatarURL === "function"
				? targetUser.displayAvatarURL()
				: null;
		if (avatarUrl) embed.setThumbnail(avatarUrl);
		return { embeds: [embed] };
	}

	const overallText = [
		`Total Pulls: **${stats.totalPulls}**`,
		`${labels.highRarity}: **${stats.count5}** (${formatPercent(stats.rate5)}) • Avg Pity: **${formatNumber(stats.avgPity5)}**`,
		`${labels.midRarity}: **${stats.count4}** (${formatPercent(stats.rate4)}) • Avg Pity: **${formatNumber(stats.avgPity4)}**`,
	].join("\n");

	const char = stats.character;
	const charLines = [
		`Pulls: **${char.totalPulls}** • Pity: **${char.pity5}/90** • ${labels.midRarity}: **${char.pity4}/10**`,
		labels.hasRadiance
			? `Status: **${char.guaranteed5 ? "Guaranteed" : "50/50"}** • Radiance Counter: **${char.specialCounter}/3**`
			: `Status: **${char.guaranteed5 ? "Guaranteed" : "50/50"}**`,
		`50/50 Win Rate: **${formatPercent(char.fiftyFiftyWinRate)}** (${char.fiftyFiftyWins}W / ${char.fiftyFiftyLosses}L)`,
	];
	if (labels.hasRadiance) {
		charLines.push(
			`Capturing Radiance Triggers: **${char.radianceCount}**`
		);
	}
	const charText = charLines.join("\n");

	const weap = stats.weapon;
	const weapText = [
		`Pulls: **${weap.totalPulls}** • Pity: **${weap.pity5}/80** • ${labels.midRarity}: **${weap.pity4}/10**`,
		`Status: **${weap.guaranteed5 ? "Guaranteed Featured" : "75/25"}**`,
		`75/25 Win Rate: **${formatPercent(weap.seventyFiveWinRate)}** (${weap.seventyFiveWins}W / ${weap.seventyFiveLosses}L)`,
	].join("\n");

	const recentLines = stats.recentFiveStars.map((r) => {
		let tag = "Won";
		if (r.wasSpecialWin) tag = "Radiance";
		else if (r.wasGuaranteed) tag = "Guaranteed";
		else if (!r.isFeatured) tag = "Lost";
		const scope = r.bannerType === "weapon_event" ? "W" : "C";
		return `\`[${scope}]\` **${r.itemName}** — Pity #${r.pityCount} (${tag})`;
	});

	const embed = new EmbedBuilder()
		.setColor(palette[5].colorInt)
		.setTitle(`${name}'s ${game.displayName} Stats (Global)`)
		.addFields(
			{ name: "Overall", value: overallText },
			{ name: labels.characterBanner, value: charText },
			{ name: labels.weaponBanner, value: weapText },
			{
				name: `Recent ${labels.highRarity} History`,
				value:
					recentLines.length > 0
						? recentLines.join("\n")
						: `No ${labels.highRarity} drops yet.`,
			}
		)
		.setFooter({
			text: "Pity and personal stats follow you across all servers.",
		});

	const avatarUrl =
		typeof targetUser.displayAvatarURL === "function"
			? targetUser.displayAvatarURL()
			: null;
	if (avatarUrl) {
		embed.setThumbnail(avatarUrl);
	}

	return { embeds: [embed] };
}

function formatMetricValue(metric, value) {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return "N/A";
	}
	if (metric === "five_star_rate" || metric === "win_5050") {
		return formatPercent(value);
	}
	if (metric === "avg_5_pity") {
		return `${formatNumber(value, 1)} pulls`;
	}
	return `${Math.round(value * 10) / 10}`;
}

function buildLeaderboardPayload({ game, leaderboard, resolveName }) {
	const palette = game.getPalette();
	const labels = getGameLabels(game);
	const metricMeta = game
		.getLeaderboardMetrics()
		.find((m) => m.id === leaderboard.metric);
	const metricLabel = metricMeta?.label ?? leaderboard.metric;

	const headerLines = [
		`Scope: **${bannerTypeLabel(leaderboard.effectiveBanner, labels)}** (this server only)`,
		`Server Average: **${formatMetricValue(leaderboard.metric, leaderboard.serverAverage)}**`,
	];

	if (
		leaderboard.metric === "win_5050" &&
		leaderboard.requestedBanner &&
		leaderboard.requestedBanner !== "character_event"
	) {
		headerLines.push(
			`_Note: 50/50 Win Rate always evaluates ${labels.characterBanner} pulls._`
		);
	}

	const entryLines = leaderboard.entries.map((e) => {
		const name = resolveName(e.userId);
		const formatted = formatMetricValue(leaderboard.metric, e.value);
		return `**#${e.rank}** ${name} — **${formatted}** _(n=${e.sampleSize})_`;
	});

	if (entryLines.length === 0) {
		entryLines.push("No players meet the minimum sample threshold yet.");
	}

	if (
		leaderboard.callerEntry &&
		!leaderboard.entries.some(
			(e) => e.userId === leaderboard.callerEntry.userId
		)
	) {
		const ce = leaderboard.callerEntry;
		entryLines.push(
			"",
			`**Your Rank:** #${ce.rank} ${resolveName(ce.userId)} — **${formatMetricValue(leaderboard.metric, ce.value)}** _(n=${ce.sampleSize})_`
		);
	}

	const embed = new EmbedBuilder()
		.setColor(palette[4].colorInt)
		.setTitle(`${game.displayName} Leaderboard — ${metricLabel}`)
		.setDescription([...headerLines, "", ...entryLines].join("\n"))
		.setFooter({
			text: metricMeta?.description ?? "Minimum sample thresholds apply.",
		});

	return {
		embeds: [embed],
		allowedMentions: { parse: [] },
	};
}

function disableComponents(rows) {
	if (!Array.isArray(rows)) return [];
	return rows.map((row) => {
		const json = typeof row.toJSON === "function" ? row.toJSON() : row;
		const nextRow = new ActionRowBuilder();
		for (const comp of json.components ?? []) {
			if (comp.type === ComponentType.Button) {
				nextRow.addComponents(
					ButtonBuilder.from(comp).setDisabled(true)
				);
			} else if (comp.type === ComponentType.StringSelect) {
				nextRow.addComponents(
					StringSelectMenuBuilder.from(comp).setDisabled(true)
				);
			}
		}
		return nextRow;
	});
}

module.exports = {
	CUSTOM_IDS,
	formatPercent,
	formatNumber,
	buildBannerPickerPayload,
	buildPullResultPayload,
	buildStatsPayload,
	buildLeaderboardPayload,
	disableComponents,
};
