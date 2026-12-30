const assert = require("node:assert/strict");
const { describe, it, mock } = require("node:test");
const { ActivityType, MessageFlags } = require("discord.js");
const spamCommand = require("../../commands/spam.js");
const stopCommand = require("../../commands/stop.js");
const { DEFAULT_STATUS, stopSpam } = require("../../helpers.js");
const {
	createMockChannel,
	createMockClient,
	createMockInteraction,
	createMockUser,
} = require("../helpers/mock-interaction.js");
const { saveEnv } = require("../helpers/mock-interaction.js");

describe("/spam and /stop commands", () => {
	it("/spam refuses when a spam session is already active", async () => {
		const client = createMockClient({ state: { spam: { count: 2 } } });
		const interaction = createMockInteraction({
			client,
			users: { target: createMockUser({ id: "v1" }) },
		});

		await spamCommand.execute(interaction);
		assert.deepEqual(interaction.calls.replies, [
			{
				content: "The transmutation circle is currently being used.",
				flags: MessageFlags.Ephemeral,
			},
		]);
	});

	it("/spam stops cleanly and replies ephemerally if initial DM fails", async () => {
		const errMock = mock.method(console, "error", () => undefined);
		const client = createMockClient();
		const victim = createMockUser({
			id: "v1",
			onSend: async () => {
				throw new Error("Cannot DM user");
			},
		});

		try {
			const interaction = createMockInteraction({
				client,
				users: { target: victim },
			});
			await spamCommand.execute(interaction);
			assert.equal(client.state.spam, null);
			assert.deepEqual(interaction.calls.replies, [
				{
					content: "I am unable to bully them",
					flags: MessageFlags.Ephemeral,
				},
			]);
			assert.equal(
				client.presences.at(-1).activities[0].name,
				DEFAULT_STATUS
			);
		} finally {
			errMock.mock.restore();
		}
	});

	it("/spam starts session, sends repeated DMs on interval, and stops cleanly on /stop", async (t) => {
		t.mock.timers.enable({ apis: ["setInterval"] });

		const client = createMockClient();
		const starter = createMockUser({ id: "starter-1" });
		const victim = createMockUser({
			id: "victim-1",
			displayName: "Victim",
		});
		const channel = createMockChannel();
		const guild = {
			members: {
				fetch: async () => ({ displayName: "VictimNick" }),
			},
		};

		const startInteraction = createMockInteraction({
			client,
			user: starter,
			guild,
			channel,
			users: { target: victim },
			strings: { message: "hey" },
		});

		await spamCommand.execute(startInteraction);
		try {
			assert.deepEqual(victim.sent, ["<@starter-1> hey"]);
			assert.deepEqual(startInteraction.calls.replies, [
				"Now pinging VictimNick",
			]);
			assert.equal(
				client.presences[0].activities[0].name,
				"bully simulator"
			);
			assert.equal(
				client.presences[0].activities[0].type,
				ActivityType.Playing
			);
			assert.equal(client.state.spam.count, 1);

			// Advance two 3-second ticks
			t.mock.timers.tick(6_000);
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(victim.sent.length, 3);
			assert.equal(client.state.spam.count, 3);

			// Stop as starter
			const stopInteraction = createMockInteraction({
				client,
				user: starter,
				guild,
				channel,
			});
			await stopCommand.execute(stopInteraction);
			assert.equal(client.state.spam, null);
			assert.equal(stopInteraction.calls.replies.length, 1);
			assert.equal(
				channel.sent[0],
				"VictimNick was pinged 3 times\nPinged for 9 seconds"
			);
			assert.equal(
				client.presences.at(-1).activities[0].name,
				DEFAULT_STATUS
			);
		} finally {
			stopSpam(client);
		}
	});

	it("/spam interval failure stops session and notifies owner", async (t) => {
		t.mock.timers.enable({ apis: ["setInterval"] });
		const errMock = mock.method(console, "error", () => undefined);
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";

		const owner = createMockUser({ id: "owner-1" });
		const client = createMockClient({ users: { "owner-1": owner } });
		let sends = 0;
		const victim = createMockUser({
			id: "v1",
			onSend: async () => {
				sends += 1;
				if (sends > 1) throw new Error("DM blocked");
			},
		});

		try {
			const interaction = createMockInteraction({
				client,
				users: { target: victim },
			});
			await spamCommand.execute(interaction);
			assert.ok(client.state.spam);

			t.mock.timers.tick(3_000);
			// Flush promise microtasks for victim.send().catch() -> users.fetch().then()
			await new Promise((resolve) => setImmediate(resolve));

			assert.equal(client.state.spam, null);
			assert.equal(owner.sent.length, 1);
			assert.match(owner.sent[0], /DM blocked/);
		} finally {
			stopSpam(client);
			restore();
			errMock.mock.restore();
		}
	});

	it("/stop enforces idle check and victim/starter/owner permissions", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";

		try {
			// Nothing running
			const emptyClient = createMockClient();
			const nothingRunning = createMockInteraction({
				client: emptyClient,
			});
			await stopCommand.execute(nothingRunning);
			assert.deepEqual(nothingRunning.calls.replies, [
				{
					content: 'What ever do you mean "stop"?',
					flags: MessageFlags.Ephemeral,
				},
			]);

			// Unauthorized third party
			const victim = createMockUser({
				id: "victim-1",
				displayName: "Vic",
			});
			const makeActiveClient = () =>
				createMockClient({
					state: {
						spam: {
							victim,
							starterId: "starter-1",
							count: 2,
							interval: null,
						},
					},
				});

			const activeClient = makeActiveClient();
			const stranger = createMockInteraction({
				client: activeClient,
				user: createMockUser({ id: "stranger" }),
			});
			await stopCommand.execute(stranger);
			assert.ok(activeClient.state.spam);
			assert.deepEqual(stranger.calls.replies, [
				{
					content: "This does not concern you, go along now",
					flags: MessageFlags.Ephemeral,
				},
			]);

			// Victim can stop
			const victimChannel = createMockChannel();
			await stopCommand.execute(
				createMockInteraction({
					client: activeClient,
					user: victim,
					channel: victimChannel,
				})
			);
			assert.equal(activeClient.state.spam, null);
			assert.match(victimChannel.sent[0], /Vic was pinged 2 times/);

			// Owner can stop (with channels.fetch fallback)
			const ownerChannel = createMockChannel({ id: "ch-owner" });
			const ownerClient = makeActiveClient();
			ownerClient.channels.cache.set("ch-owner", ownerChannel);
			await stopCommand.execute(
				createMockInteraction({
					client: ownerClient,
					user: createMockUser({ id: "owner-1" }),
					channel: null,
					channelId: "ch-owner",
				})
			);
			assert.equal(ownerClient.state.spam, null);
			assert.match(ownerChannel.sent[0], /Vic was pinged 2 times/);
		} finally {
			restore();
		}
	});
});
