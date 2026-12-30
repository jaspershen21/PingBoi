const assert = require("node:assert/strict");
const { describe, it, mock } = require("node:test");
const { Events, MessageFlags } = require("discord.js");
const interactionCreate = require("../../events/interactionCreate.js");
const {
	createMockClient,
	createMockInteraction,
	createMockUser,
} = require("../helpers/mock-interaction.js");

describe("events/interactionCreate", () => {
	it("binds to Events.InteractionCreate", () => {
		assert.equal(interactionCreate.name, Events.InteractionCreate);
	});

	it("ignores non-chat-input interactions", async () => {
		const client = createMockClient();
		let ran = false;
		client.commands.set("ping", {
			data: { name: "ping" },
			execute: async () => {
				ran = true;
			},
		});

		const interaction = createMockInteraction({
			client,
			commandName: "ping",
			isChatInputCommand: false,
		});

		await interactionCreate.execute(interaction);
		assert.equal(ran, false);
		assert.equal(interaction.calls.replies.length, 0);
	});

	it("logs error and exits cleanly when command is missing", async () => {
		const errMock = mock.method(console, "error", () => undefined);
		const interaction = createMockInteraction({ commandName: "missing" });

		try {
			await interactionCreate.execute(interaction);
			assert.equal(errMock.mock.callCount(), 1);
			assert.match(
				errMock.mock.calls[0].arguments[0],
				/No command matching missing/
			);
			assert.equal(interaction.calls.replies.length, 0);
		} finally {
			errMock.mock.restore();
		}
	});

	it("executes command, enforces cooldowns per user/command, and allows after expiry", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000 });

		const client = createMockClient();
		let executions = 0;
		client.commands.set("demo", {
			data: { name: "demo" },
			cooldown: 5,
			execute: async (i) => {
				executions += 1;
				await i.reply("ok");
			},
		});

		const u1 = createMockUser({ id: "u1" });
		const u2 = createMockUser({ id: "u2" });

		const first = createMockInteraction({
			client,
			user: u1,
			commandName: "demo",
		});
		await interactionCreate.execute(first);
		assert.equal(executions, 1);
		assert.deepEqual(first.calls.replies, ["ok"]);

		// Same user within cooldown gets ephemeral warning
		t.mock.timers.tick(2_000);
		const second = createMockInteraction({
			client,
			user: u1,
			commandName: "demo",
		});
		await interactionCreate.execute(second);
		assert.equal(executions, 1);
		assert.equal(second.calls.replies.length, 1);
		assert.equal(second.calls.replies[0].flags, MessageFlags.Ephemeral);
		assert.match(second.calls.replies[0].content, /`demo`/);

		// Different user is not blocked
		const otherUser = createMockInteraction({
			client,
			user: u2,
			commandName: "demo",
		});
		await interactionCreate.execute(otherUser);
		assert.equal(executions, 2);

		// After cooldown expires, u1 can run again
		t.mock.timers.tick(3_000);
		const afterExpiry = createMockInteraction({
			client,
			user: u1,
			commandName: "demo",
		});
		await interactionCreate.execute(afterExpiry);
		assert.equal(executions, 3);
	});

	it("uses default 3-second cooldown when command.cooldown is omitted", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000 });

		const client = createMockClient();
		let runs = 0;
		client.commands.set("quick", {
			data: { name: "quick" },
			execute: async () => {
				runs += 1;
			},
		});

		const user = createMockUser({ id: "u1" });
		await interactionCreate.execute(
			createMockInteraction({ client, user, commandName: "quick" })
		);
		t.mock.timers.tick(2_999);
		const blocked = createMockInteraction({
			client,
			user,
			commandName: "quick",
		});
		await interactionCreate.execute(blocked);
		assert.equal(runs, 1);
		assert.equal(blocked.calls.replies[0].flags, MessageFlags.Ephemeral);

		t.mock.timers.tick(1);
		await interactionCreate.execute(
			createMockInteraction({ client, user, commandName: "quick" })
		);
		assert.equal(runs, 2);
	});

	it("replies ephemerally on command error before reply, and follows up after reply/defer", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000 });
		const errMock = mock.method(console, "error", () => undefined);
		const client = createMockClient();

		client.commands.set("fail-fresh", {
			data: { name: "fail-fresh" },
			execute: async () => {
				throw new Error("boom");
			},
		});
		client.commands.set("fail-replied", {
			data: { name: "fail-replied" },
			execute: async (i) => {
				await i.reply("partial");
				throw new Error("boom2");
			},
		});
		client.commands.set("fail-deferred", {
			data: { name: "fail-deferred" },
			execute: async (i) => {
				await i.deferReply();
				throw new Error("boom3");
			},
		});

		try {
			const fresh = createMockInteraction({
				client,
				commandName: "fail-fresh",
			});
			await interactionCreate.execute(fresh);
			assert.equal(fresh.calls.replies.length, 1);
			assert.equal(fresh.calls.replies[0].flags, MessageFlags.Ephemeral);
			assert.equal(fresh.calls.followUps.length, 0);

			const replied = createMockInteraction({
				client,
				commandName: "fail-replied",
			});
			await interactionCreate.execute(replied);
			assert.equal(replied.calls.followUps.length, 1);
			assert.equal(
				replied.calls.followUps[0].flags,
				MessageFlags.Ephemeral
			);

			const deferred = createMockInteraction({
				client,
				commandName: "fail-deferred",
			});
			await interactionCreate.execute(deferred);
			assert.equal(deferred.calls.followUps.length, 1);
			assert.equal(
				deferred.calls.followUps[0].flags,
				MessageFlags.Ephemeral
			);
		} finally {
			errMock.mock.restore();
		}
	});
});
