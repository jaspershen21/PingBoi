const assert = require("node:assert/strict");
const { describe, it, mock } = require("node:test");
const { MessageFlags } = require("discord.js");
const burstspamCommand = require("../../commands/burstspam.js");
const disabledCommand = require("../../commands/disabled.js");
const expurosionCommand = require("../../commands/expurosion.js");
const helpCommand = require("../../commands/help.js");
const idiotCommand = require("../../commands/idiot.js");
const meguminCommand = require("../../commands/megumin.js");
const pingCommand = require("../../commands/ping.js");
const pingingCommand = require("../../commands/pinging.js");
const plotarmorCommand = require("../../commands/plotarmor.js");
const randomCommand = require("../../commands/random.js");
const rngballCommand = require("../../commands/rngball.js");
const sayCommand = require("../../commands/say.js");
const ubwCommand = require("../../commands/ubw.js");
const {
	createMockChannel,
	createMockClient,
	createMockInteraction,
	createMockUser,
	saveEnv,
} = require("../helpers/mock-interaction.js");

describe("basic slash commands", () => {
	it("/ping replies with rounded websocket latency", async () => {
		const client = createMockClient({ ws: { ping: 67.6 } });
		const interaction = createMockInteraction({
			client,
			commandName: "ping",
		});

		await pingCommand.execute(interaction);
		assert.deepEqual(interaction.calls.replies, ["🏓API Latency is 68ms"]);
	});

	it("/disabled reports enabled and disabled states", async () => {
		const enabled = createMockInteraction({
			client: createMockClient({ state: { isDisabled: false } }),
		});
		await disabledCommand.execute(enabled);
		assert.deepEqual(enabled.calls.replies, [
			"PingBoi is currently enabled",
		]);

		const disabled = createMockInteraction({
			client: createMockClient({ state: { isDisabled: true } }),
		});
		await disabledCommand.execute(disabled);
		assert.deepEqual(disabled.calls.replies, [
			"PingBoi is currently disabled",
		]);
	});

	it("/expurosion disables bot for owner, rejects non-owner, and reacts when already disabled", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";

		try {
			const client = createMockClient({ state: { isDisabled: false } });
			const nonOwner = createMockInteraction({
				client,
				user: createMockUser({ id: "stranger" }),
			});
			await expurosionCommand.execute(nonOwner);
			assert.equal(client.state.isDisabled, false);
			assert.deepEqual(nonOwner.calls.replies, [
				"Do you own this bot? That's what I thought.",
			]);

			const owner = createMockInteraction({
				client,
				user: createMockUser({ id: "owner-1" }),
			});
			await expurosionCommand.execute(owner);
			assert.equal(client.state.isDisabled, true);
			assert.deepEqual(owner.calls.replies, ["Seeyanara"]);

			const alreadyOff = createMockInteraction({
				client,
				user: createMockUser({ id: "owner-1" }),
			});
			await expurosionCommand.execute(alreadyOff);
			assert.match(alreadyOff.calls.replies[0], /Yamete Kudasai/);
		} finally {
			restore();
		}
	});

	it("/plotarmor enables bot for owner, rejects non-owner, and reacts when already enabled", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";

		try {
			const client = createMockClient({ state: { isDisabled: true } });
			const nonOwner = createMockInteraction({
				client,
				user: createMockUser({ id: "stranger" }),
			});
			await plotarmorCommand.execute(nonOwner);
			assert.equal(client.state.isDisabled, true);
			assert.deepEqual(nonOwner.calls.replies, [
				"ERROR: User is too inexperienced to use this command.",
			]);

			const owner = createMockInteraction({
				client,
				user: createMockUser({ id: "owner-1" }),
			});
			await plotarmorCommand.execute(owner);
			assert.equal(client.state.isDisabled, false);
			assert.deepEqual(owner.calls.replies, [
				"*Summons inpenetrable shield*",
			]);

			const alreadyOn = createMockInteraction({
				client,
				user: createMockUser({ id: "owner-1" }),
			});
			await plotarmorCommand.execute(alreadyOn);
			assert.deepEqual(alreadyOn.calls.replies, [
				"HUH?! Did you __***SAY***__ something?!",
			]);
		} finally {
			restore();
		}
	});

	it("/pinging reports idle and active spam status with duration", async () => {
		const idle = createMockInteraction({
			client: createMockClient({ state: { spam: null } }),
		});
		await pingingCommand.execute(idle);
		assert.deepEqual(idle.calls.replies, [
			"PingBoi is currently not pinging someone",
		]);

		const active = createMockInteraction({
			client: createMockClient({ state: { spam: { count: 21 } } }),
		});
		await pingingCommand.execute(active);
		assert.equal(
			active.calls.replies[0],
			"PingBoi is currently pinging someone\nCurrently at: 21 pings\nPinging for 1 minutes, 3 seconds"
		);
	});

	it("/say posts message to channel and replies ephemerally, fetching channel if missing", async () => {
		const channel = createMockChannel({ id: "ch-1" });
		const direct = createMockInteraction({
			channel,
			strings: { input: "hello world" },
		});
		await sayCommand.execute(direct);
		assert.deepEqual(channel.sent, ["hello world"]);
		assert.deepEqual(direct.calls.replies, [
			{ content: "Sent!", flags: MessageFlags.Ephemeral },
		]);

		const fetchedChannel = createMockChannel({ id: "ch-2" });
		const client = createMockClient({
			channels: { "ch-2": fetchedChannel },
		});
		const fetched = createMockInteraction({
			client,
			channel: null,
			channelId: "ch-2",
			strings: { input: "from fetch" },
		});
		await sayCommand.execute(fetched);
		assert.deepEqual(fetchedChannel.sent, ["from fetch"]);
		assert.deepEqual(fetched.calls.replies, [
			{ content: "Sent!", flags: MessageFlags.Ephemeral },
		]);
	});

	it("/idiot pings caller on 0 and target user on 1", async () => {
		const caller = createMockUser({ id: "caller" });
		const target = createMockUser({ id: "target" });

		mock.method(Math, "random", () => 0);
		try {
			const i1 = createMockInteraction({
				user: caller,
				users: { user: target },
			});
			await idiotCommand.execute(i1);
			assert.deepEqual(i1.calls.replies, ["<@caller> is an idiot"]);
		} finally {
			mock.restoreAll();
		}

		mock.method(Math, "random", () => 0.99);
		try {
			const i2 = createMockInteraction({
				user: caller,
				users: { user: target },
			});
			await idiotCommand.execute(i2);
			assert.deepEqual(i2.calls.replies, ["<@target> is an idiot"]);
		} finally {
			mock.restoreAll();
		}
	});

	it("/ubw replies with the Unlimited Blade Works chant", async () => {
		const interaction = createMockInteraction({ commandName: "ubw" });
		await ubwCommand.execute(interaction);
		assert.match(
			interaction.calls.replies[0],
			/^I am the bone of my sword\./
		);
		assert.match(
			interaction.calls.replies[0],
			/So as I pray, Unlimited Blade Works$/
		);
	});

	it("/megumin replies with one of the chants ending in Explosion!", async () => {
		const picks = new Set();
		for (const r of [0, 0.4, 0.9]) {
			mock.method(Math, "random", () => r);
			try {
				const interaction = createMockInteraction({
					commandName: "megumin",
				});
				await meguminCommand.execute(interaction);
				const reply = interaction.calls.replies[0];
				assert.match(reply, /Explosion!$/);
				picks.add(reply);
			} finally {
				mock.restoreAll();
			}
		}
		assert.equal(picks.size, 3);
	});

	it("/random handles default min, explicit min including 0, equal bounds, and inverted bounds", async () => {
		const inverted = createMockInteraction({
			integers: { maximum: 5, minimum: 10 },
		});
		await randomCommand.execute(inverted);
		assert.deepEqual(inverted.calls.replies, [
			'Lookup the definitions of "maximum" and "minimum"',
		]);

		mock.method(Math, "random", () => 0.99999);
		try {
			const noMin = createMockInteraction({ integers: { maximum: 5 } });
			await randomCommand.execute(noMin);
			assert.deepEqual(noMin.calls.replies, ["5"]);

			const zeroMin = createMockInteraction({
				integers: { maximum: 5, minimum: 0 },
			});
			await randomCommand.execute(zeroMin);
			assert.deepEqual(zeroMin.calls.replies, ["5"]);

			const range = createMockInteraction({
				integers: { maximum: 10, minimum: 10 },
			});
			await randomCommand.execute(range);
			assert.deepEqual(range.calls.replies, ["10"]);
		} finally {
			mock.restoreAll();
		}

		mock.method(Math, "random", () => 0);
		try {
			const withMin = createMockInteraction({
				integers: { maximum: 10, minimum: 7 },
			});
			await randomCommand.execute(withMin);
			assert.deepEqual(withMin.calls.replies, ["7"]);
		} finally {
			mock.restoreAll();
		}
	});

	it("/rngball builds embed using member fallback and triggers anime easter egg", async () => {
		mock.method(Math, "random", () => 0);
		try {
			const user = createMockUser({
				displayName: "FallbackUser",
				avatarURL: "https://example.com/u.png",
			});
			const normal = createMockInteraction({
				user,
				member: {
					displayName: "GuildNick",
					displayAvatarURL: () => "https://example.com/m.png",
				},
				strings: { input: "Will I win?" },
			});
			await rngballCommand.execute(normal);
			const normalEmbed = normal.calls.replies[0].embeds[0].toJSON();
			assert.equal(normalEmbed.color, 0x000000);
			assert.equal(
				normalEmbed.author.name,
				'GuildNick asks, "Will I win?"'
			);
			assert.equal(
				normalEmbed.author.icon_url,
				"https://example.com/m.png"
			);
			assert.equal(normalEmbed.title, "RNGBall says...");
			assert.equal(normalEmbed.description, "Yes");

			const easterEgg = createMockInteraction({
				user,
				strings: { input: "Is Anime Good though?" },
			});
			await rngballCommand.execute(easterEgg);
			const eggEmbed = easterEgg.calls.replies[0].embeds[0].toJSON();
			assert.equal(
				eggEmbed.author.name,
				'FallbackUser asks, "Am I stupid?"'
			);
			assert.equal(eggEmbed.author.icon_url, "https://example.com/u.png");
			assert.equal(eggEmbed.description, "Yes");
		} finally {
			mock.restoreAll();
		}
	});

	it("/help replies with the command list embed", async () => {
		const interaction = createMockInteraction({ commandName: "help" });
		await helpCommand.execute(interaction);
		const embed = interaction.calls.replies[0].embeds[0].toJSON();
		assert.equal(embed.title, "Command List");
		assert.equal(embed.footer.text, "Copyright Probably PingBoi");
		assert.ok(embed.timestamp);
	});

	it("/burstspam sends a burst of 3 mentions with or without extra message", async () => {
		const target = createMockUser({ id: "victim-9" });

		const withMsg = createMockInteraction({
			users: { user: target },
			strings: { input: "wake up" },
		});
		await burstspamCommand.execute(withMsg);
		assert.deepEqual(withMsg.calls.replies, ["<@victim-9> wake up"]);
		assert.deepEqual(withMsg.calls.followUps, [
			"<@victim-9> wake up",
			"<@victim-9> wake up",
		]);

		const withoutMsg = createMockInteraction({
			users: { user: target },
		});
		await burstspamCommand.execute(withoutMsg);
		assert.deepEqual(withoutMsg.calls.replies, ["<@victim-9>"]);
		assert.deepEqual(withoutMsg.calls.followUps, [
			"<@victim-9>",
			"<@victim-9>",
		]);
	});

	it("/burstspam replies or follows up ephemerally when sending throws", async () => {
		const errMock = mock.method(console, "error", () => undefined);
		const target = createMockUser({ id: "victim-9" });

		try {
			const failFirst = createMockInteraction({
				users: { user: target },
				onReply: async () => {
					throw new Error("reply failed");
				},
			});
			// Replace reply on second invocation only
			let firstReply = true;
			failFirst.reply = async (payload) => {
				if (firstReply) {
					firstReply = false;
					throw new Error("reply failed");
				}
				failFirst.replied = true;
				failFirst.calls.replies.push(payload);
			};
			await burstspamCommand.execute(failFirst);
			assert.equal(failFirst.calls.replies.length, 1);
			assert.equal(
				failFirst.calls.replies[0].flags,
				MessageFlags.Ephemeral
			);

			let followUpCalls = 0;
			const failFollowUp = createMockInteraction({
				users: { user: target },
			});
			failFollowUp.followUp = async (payload) => {
				followUpCalls += 1;
				if (followUpCalls === 1) {
					throw new Error("followup failed");
				}
				failFollowUp.calls.followUps.push(payload);
			};
			await burstspamCommand.execute(failFollowUp);
			assert.equal(failFollowUp.calls.followUps.length, 1);
			assert.equal(
				failFollowUp.calls.followUps[0].flags,
				MessageFlags.Ephemeral
			);
		} finally {
			errMock.mock.restore();
		}
	});
});
