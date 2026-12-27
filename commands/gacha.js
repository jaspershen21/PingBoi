const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getDb } = require("../gacha/db.js");
const { getGame, listGames } = require("../gacha/games/index.js");
const {
	CUSTOM_IDS,
	buildBannerPickerPayload,
	buildLeaderboardPayload,
	buildPullResultPayload,
	buildStatsPayload,
	disableComponents,
} = require("../gacha/ui.js");

const COLLECTOR_IDLE_MS = 3 * 60 * 1_000;

function defaultRenderPull(args) {
	// Lazy-load so unit tests exercising command helpers don't require native canvas at import time.
	const { renderPullImage } = require("../gacha/render.js");
	return renderPullImage(args);
}

const data = new SlashCommandBuilder()
	.setName("gacha")
	.setDescription("Simulate gacha pulls, track pity, and compare stats")
	.addSubcommand((sub) =>
		sub
			.setName("pull")
			.setDescription("Open active banners and simulate 1 or 10 pulls")
			.addStringOption((opt) =>
				opt
					.setName("game")
					.setDescription("Which game to pull in")
					.addChoices(
						...listGames().map((g) => ({
							name: g.displayName,
							value: g.id,
						}))
					)
			)
	)
	.addSubcommand((sub) =>
		sub
			.setName("stats")
			.setDescription("View global personal gacha stats and pity")
			.addStringOption((opt) =>
				opt
					.setName("game")
					.setDescription("Which game to check")
					.addChoices(
						...listGames().map((g) => ({
							name: g.displayName,
							value: g.id,
						}))
					)
			)
			.addUserOption((opt) =>
				opt
					.setName("user")
					.setDescription("User to inspect (defaults to you)")
			)
	)
	.addSubcommand((sub) =>
		sub
			.setName("leaderboard")
			.setDescription("View server leaderboard for pulls in this server")
			.addStringOption((opt) =>
				opt
					.setName("game")
					.setDescription("Which game to compare")
					.addChoices(
						...listGames().map((g) => ({
							name: g.displayName,
							value: g.id,
						}))
					)
			)
			.addStringOption((opt) =>
				opt
					.setName("metric")
					.setDescription("Leaderboard ranking metric")
					.addChoices(
						{ name: "Luckiest Avg 5★ Pity", value: "avg_5_pity" },
						{ name: "Highest 5★ Rate", value: "five_star_rate" },
						{ name: "Best 50/50 Win Rate", value: "win_5050" },
						{ name: "Most Pulls", value: "total_pulls" },
						{ name: "Most 5★s", value: "total_5_stars" }
					)
			)
			.addStringOption((opt) =>
				opt
					.setName("banner")
					.setDescription(
						"Banner type filter (defaults to Character Event)"
					)
					.addChoices(
						{ name: "Character Event", value: "character_event" },
						{ name: "Weapon Event", value: "weapon_event" },
						{ name: "All Banners", value: "all" }
					)
			)
	);

function createPullSessionAction({
	game,
	db,
	userId,
	guildId,
	renderFn = defaultRenderPull,
}) {
	let inFlight = false;

	async function runExclusive(fn) {
		if (inFlight) {
			return { ignored: true };
		}
		inFlight = true;
		try {
			return await fn();
		} finally {
			inFlight = false;
		}
	}

	async function executePullUnlocked(bannerId, count) {
		const bannerState = await game.getActiveBanners();
		const banner = bannerState.banners.find((b) => b.id === bannerId);
		if (!banner) {
			return {
				ok: false,
				rotated: true,
				banners: bannerState.banners,
				isStale: bannerState.isStale,
			};
		}

		const outcome = await game.rollBatch({
			userId,
			guildId,
			banner,
			count,
			db,
		});

		const imageBuffer = await renderFn({
			results: outcome.sortedResults,
			banner,
		});

		return {
			ok: true,
			banner,
			isStale: bannerState.isStale,
			outcome,
			imageBuffer,
		};
	}

	async function executePull(bannerId, count) {
		return runExclusive(() => executePullUnlocked(bannerId, count));
	}

	return {
		executePull,
		executePullUnlocked,
		runExclusive,
		isLocked: () => inFlight,
	};
}

async function safeDisableMessage(message) {
	if (!message?.editable) return;
	try {
		await message.edit({
			components: disableComponents(message.components),
		});
	} catch {
		// Message may have been deleted or lacked permissions; ignore cleanly.
	}
}

function attachSessionCollector({ message, userId, game, db, state, action }) {
	const collector = message.createMessageComponentCollector({
		filter: (i) => i.user.id === userId,
		idle: COLLECTOR_IDLE_MS,
	});

	let activeMessage = message;

	async function handleSelect(comp) {
		await comp.deferUpdate();
		await action.runExclusive(async () => {
			state.selectedBannerId = comp.values[0];
			const payload = buildBannerPickerPayload({
				game,
				banners: state.banners,
				selectedBannerId: state.selectedBannerId,
				isStale: state.isStale,
			});
			activeMessage = (await comp.editReply(payload)) ?? activeMessage;
		});
	}

	async function handleSwitch(comp) {
		await comp.deferUpdate();
		await action.runExclusive(async () => {
			try {
				const refreshed = await game.getActiveBanners();
				state.banners = refreshed.banners;
				state.isStale = refreshed.isStale;
				if (
					!state.banners.some((b) => b.id === state.selectedBannerId)
				) {
					state.selectedBannerId = state.banners[0].id;
				}
			} catch {
				// Keep existing banners on screen if refresh fails temporarily.
			}
			state.showingResult = false;
			activeMessage =
				(await comp.editReply(
					buildBannerPickerPayload({
						game,
						banners: state.banners,
						selectedBannerId: state.selectedBannerId,
						isStale: state.isStale,
					})
				)) ?? activeMessage;
		});
	}

	async function handleStats(comp) {
		await comp.deferReply();
		const stats = db.getGameUserStats(userId, game.id);
		await comp.editReply(
			buildStatsPayload({ game, targetUser: comp.user, stats })
		);
	}

	async function handlePull(comp, count) {
		await comp.deferUpdate();
		await action.runExclusive(async () => {
			let res;
			try {
				res = await action.executePullUnlocked(
					state.selectedBannerId,
					count
				);
			} catch (error) {
				console.error("Failed to execute gacha pull:", error);
				await comp.followUp({
					content:
						"Something went wrong while rolling. Please try again in a moment.",
					flags: MessageFlags.Ephemeral,
				});
				return;
			}

			if (res.rotated) {
				state.banners = res.banners;
				state.isStale = res.isStale;
				state.selectedBannerId = res.banners[0].id;
				state.showingResult = false;
				activeMessage =
					(await comp.editReply(
						buildBannerPickerPayload({
							game,
							banners: state.banners,
							selectedBannerId: state.selectedBannerId,
							isStale: state.isStale,
							notice: "That banner has rotated out. Pick from the updated active banners below.",
						})
					)) ?? activeMessage;
				return;
			}

			const payload = buildPullResultPayload({
				game,
				banner: res.banner,
				sortedResults: res.outcome.sortedResults,
				pityAfter: res.outcome.pityAfter,
				bannerStateAfter: res.outcome.bannerStateAfter ?? null,
				imageBuffer: res.imageBuffer,
				isStale: res.isStale,
			});

			// Edit the preexisting message in place for both first and repeat pulls.
			state.showingResult = true;
			try {
				activeMessage =
					(await comp.editReply(payload)) ?? activeMessage;
			} catch (error) {
				console.error("Failed to edit pull result message:", error);
				await comp.followUp({
					content:
						"Your pull was saved to your history, but updating the result message failed. Check `/gacha stats` to see what you got.",
					flags: MessageFlags.Ephemeral,
				});
			}
		});
	}

	collector.on("collect", async (comp) => {
		try {
			if (comp.customId === CUSTOM_IDS.SELECT_BANNER) {
				await handleSelect(comp);
			} else if (comp.customId === CUSTOM_IDS.PULL_1) {
				await handlePull(comp, 1);
			} else if (comp.customId === CUSTOM_IDS.PULL_10) {
				await handlePull(comp, 10);
			} else if (comp.customId === CUSTOM_IDS.SWITCH_BANNER) {
				await handleSwitch(comp);
			} else if (comp.customId === CUSTOM_IDS.VIEW_STATS) {
				await handleStats(comp);
			}
		} catch (error) {
			console.error("Gacha component handler error:", error);
		}
	});

	collector.on("end", async () => {
		await safeDisableMessage(activeMessage);
	});
}

async function handlePullCommand(interaction, game) {
	await interaction.deferReply();
	const db = getDb();

	let bannerState;
	try {
		bannerState = await game.getActiveBanners();
	} catch (error) {
		await interaction.editReply({
			content:
				error.message ||
				"Banner data is temporarily unavailable. Please try again later.",
		});
		return;
	}

	const state = {
		banners: bannerState.banners,
		isStale: bannerState.isStale,
		selectedBannerId: bannerState.banners[0].id,
		showingResult: false,
	};

	const replyMsg = await interaction.editReply(
		buildBannerPickerPayload({
			game,
			banners: state.banners,
			selectedBannerId: state.selectedBannerId,
			isStale: state.isStale,
		})
	);

	const action = createPullSessionAction({
		game,
		db,
		userId: interaction.user.id,
		guildId: interaction.guildId,
	});

	attachSessionCollector({
		message: replyMsg,
		userId: interaction.user.id,
		game,
		db,
		state,
		action,
	});
}

async function handleStatsCommand(interaction, game) {
	await interaction.deferReply();
	const db = getDb();
	const targetUser = interaction.options.getUser("user") ?? interaction.user;
	const stats = db.getGameUserStats(targetUser.id, game.id);
	await interaction.editReply(buildStatsPayload({ game, targetUser, stats }));
}

async function handleLeaderboardCommand(interaction, game) {
	if (!interaction.guildId) {
		await interaction.reply({
			content: "Leaderboards can only be viewed inside a server.",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	await interaction.deferReply();
	const db = getDb();
	const metric = interaction.options.getString("metric") ?? "avg_5_pity";
	const banner = interaction.options.getString("banner") ?? "character_event";

	const leaderboard = db.getLeaderboard({
		guildId: interaction.guildId,
		game: game.id,
		metric,
		banner,
		callerUserId: interaction.user.id,
	});

	const resolveName = (id) => {
		const member = interaction.guild?.members?.cache?.get(id);
		if (member?.displayName) return member.displayName;
		const user = interaction.client.users.cache.get(id);
		if (user?.username) return user.username;
		return `<@${id}>`;
	};

	await interaction.editReply(
		buildLeaderboardPayload({ game, leaderboard, resolveName })
	);
}

async function execute(interaction) {
	const gameId = interaction.options.getString("game") ?? "genshin";
	const game = getGame(gameId);
	if (!game) {
		await interaction.reply({
			content: `Unsupported game: \`${gameId}\`.`,
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const subcommand = interaction.options.getSubcommand();
	if (subcommand === "pull") {
		await handlePullCommand(interaction, game);
	} else if (subcommand === "stats") {
		await handleStatsCommand(interaction, game);
	} else if (subcommand === "leaderboard") {
		await handleLeaderboardCommand(interaction, game);
	}
}

module.exports = {
	cooldown: 5,
	data,
	execute,
	createPullSessionAction,
};
