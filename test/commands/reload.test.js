const assert = require("node:assert/strict");
const { describe, it, mock } = require("node:test");
const { MessageFlags } = require("discord.js");
const reloadCommand = require("../../commands/reload.js");
const pingCommand = require("../../commands/ping.js");
const {
	createMockClient,
	createMockInteraction,
	createMockUser,
	saveEnv,
} = require("../helpers/mock-interaction.js");

describe("/reload command", () => {
	it("denies non-owners ephemerally", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";
		try {
			const interaction = createMockInteraction({
				user: createMockUser({ id: "not-owner" }),
				strings: { command: "ping" },
			});
			await reloadCommand.execute(interaction);
			assert.deepEqual(interaction.calls.replies, [
				{
					content: "Do you own this bot? That's what I thought.",
					flags: MessageFlags.Ephemeral,
				},
			]);
		} finally {
			restore();
		}
	});

	it("reports unknown command names ephemerally", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";
		try {
			const interaction = createMockInteraction({
				user: createMockUser({ id: "owner-1" }),
				strings: { command: "doesnotexist" },
			});
			await reloadCommand.execute(interaction);
			assert.deepEqual(interaction.calls.replies, [
				{
					content: "There is no command with name `doesnotexist`!",
					flags: MessageFlags.Ephemeral,
				},
			]);
		} finally {
			restore();
		}
	});

	it("reloads an existing command case-insensitively and updates client.commands", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";
		const client = createMockClient();
		client.commands.set("ping", { ...pingCommand, sentinel: true });

		try {
			const interaction = createMockInteraction({
				client,
				user: createMockUser({ id: "owner-1" }),
				strings: { command: "PING" },
			});
			await reloadCommand.execute(interaction);

			assert.deepEqual(interaction.calls.replies, [
				{
					content: "Command `ping` was reloaded!",
					flags: MessageFlags.Ephemeral,
				},
			]);
			assert.equal(client.commands.get("ping").sentinel, undefined);
			assert.equal(
				typeof client.commands.get("ping").execute,
				"function"
			);
		} finally {
			restore();
		}
	});

	it("reports reload errors ephemerally", async () => {
		const restore = saveEnv(["OWNER_ID"]);
		process.env.OWNER_ID = "owner-1";
		const errMock = mock.method(console, "error", () => undefined);
		const client = createMockClient();

		try {
			const pingPath = require.resolve("../../commands/ping.js");
			const originalCache = require.cache[pingPath];
			client.commands.set("ping", {
				data: { name: "ping" },
				execute: async () => undefined,
			});
			const origLoad = require("node:module")._load;
			require("node:module")._load = function mockLoad(
				req,
				parent,
				isMain
			) {
				if (req === pingPath) throw new Error("syntax boom");
				return origLoad.call(this, req, parent, isMain);
			};

			try {
				const errInteraction = createMockInteraction({
					client,
					user: createMockUser({ id: "owner-1" }),
					strings: { command: "ping" },
				});
				await reloadCommand.execute(errInteraction);
				assert.equal(errInteraction.calls.replies.length, 1);
				assert.equal(
					errInteraction.calls.replies[0].flags,
					MessageFlags.Ephemeral
				);
				assert.match(
					errInteraction.calls.replies[0].content,
					/syntax boom/
				);
			} finally {
				require("node:module")._load = origLoad;
				require.cache[pingPath] = originalCache;
			}
		} finally {
			errMock.mock.restore();
			restore();
		}
	});
});
