const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { after, describe, it, mock } = require("node:test");
const { MessageFlags } = require("discord.js");
const {
	createMockClient,
	createMockInteraction,
	createMockUser,
	saveEnv,
} = require("../helpers/mock-interaction.js");

const genaiPath = require.resolve("@google/genai");
const realGenai = require(genaiPath);
const originalGenaiCache = require.cache[genaiPath];
const ddlcCmdPath = require.resolve("../../commands/ddlc.js");

let mockGenerateContent = async () => ({ text: "Hello from Yuri." });

class FakeGoogleGenAI {
	constructor() {
		this.models = {
			generateContent: (args) => mockGenerateContent(args),
		};
	}
}

require.cache[genaiPath] = {
	id: genaiPath,
	filename: genaiPath,
	loaded: true,
	exports: {
		...realGenai,
		GoogleGenAI: FakeGoogleGenAI,
	},
};
delete require.cache[ddlcCmdPath];
const ddlcCommand = require(ddlcCmdPath);

after(() => {
	if (originalGenaiCache) {
		require.cache[genaiPath] = originalGenaiCache;
	} else {
		delete require.cache[genaiPath];
	}
	delete require.cache[ddlcCmdPath];
});

describe("/ddlc command", () => {
	it("replies ephemerally when GEMINI_API_KEY is missing", async () => {
		const restore = saveEnv(["GEMINI_API_KEY"]);
		delete process.env.GEMINI_API_KEY;
		try {
			const interaction = createMockInteraction({
				strings: { input: "hi" },
			});
			await ddlcCommand.execute(interaction);
			assert.deepEqual(interaction.calls.replies, [
				{
					content:
						"DDLC chatbot is not configured (missing GEMINI_API_KEY).",
					flags: MessageFlags.Ephemeral,
				},
			]);
		} finally {
			restore();
		}
	});

	it("replies ephemerally when system prompt file is missing or empty", async () => {
		const restore = saveEnv(["GEMINI_API_KEY"]);
		process.env.GEMINI_API_KEY = "test-key";
		const readMock = mock.method(fs, "readFile", async () => {
			const err = new Error("missing");
			err.code = "ENOENT";
			throw err;
		});

		try {
			const interaction = createMockInteraction({
				strings: { input: "hi" },
			});
			await ddlcCommand.execute(interaction);
			assert.deepEqual(interaction.calls.replies, [
				{
					content:
						"DDLC chatbot is not configured (missing or empty prompts/ddlc.txt).",
					flags: MessageFlags.Ephemeral,
				},
			]);
		} finally {
			readMock.mock.restore();
			restore();
		}
	});

	it("stores per-channel history capped at 10 turns (20 messages) and truncates long embeds", async () => {
		const restore = saveEnv(["GEMINI_API_KEY"]);
		process.env.GEMINI_API_KEY = "test-key";
		const readMock = mock.method(
			fs,
			"readFile",
			async () => "You are Yuri."
		);
		const seenContents = [];
		mockGenerateContent = async ({ contents }) => {
			seenContents.push(contents);
			return { text: "R".repeat(4500) };
		};

		try {
			const client = createMockClient();
			const user = createMockUser({
				avatarURL: "https://example.com/u.png",
			});

			for (let i = 0; i < 12; i++) {
				const interaction = createMockInteraction({
					client,
					user,
					channelId: "ch-history",
					strings: { input: `msg-${i}-${"x".repeat(300)}` },
				});
				await ddlcCommand.execute(interaction);
				if (i === 0) {
					const embed =
						interaction.calls.editReplies[0].embeds[0].toJSON();
					assert.equal(embed.color, 0x34003d);
					assert.equal(embed.author.name.length, 256);
					assert.ok(embed.author.name.endsWith("..."));
					assert.equal(embed.description.length, 4096);
					assert.ok(embed.description.endsWith("..."));
				}
			}

			assert.equal(client.state.ddlcHistory.get("ch-history").length, 20);
			assert.equal(seenContents[0].length, 1);
			// Turn 12 includes 20 history messages + 1 new user message
			assert.equal(seenContents[11].length, 21);
		} finally {
			readMock.mock.restore();
			restore();
		}
	});

	it("falls back to next model on retryable ApiError and succeeds", async () => {
		const restore = saveEnv(["GEMINI_API_KEY"]);
		process.env.GEMINI_API_KEY = "test-key";
		const readMock = mock.method(
			fs,
			"readFile",
			async () => "System prompt"
		);
		const warnMock = mock.method(console, "warn", () => undefined);
		const tried = [];
		mockGenerateContent = async ({ model }) => {
			tried.push(model);
			if (tried.length === 1) {
				throw new realGenai.ApiError({
					status: 429,
					message: "RESOURCE_EXHAUSTED",
				});
			}
			return { text: "Recovered reply" };
		};

		try {
			const interaction = createMockInteraction({
				strings: { input: "hello" },
			});
			await ddlcCommand.execute(interaction);
			assert.equal(tried.length, 2);
			assert.equal(
				interaction.calls.editReplies[0].embeds[0].toJSON().description,
				"Recovered reply"
			);
		} finally {
			warnMock.mock.restore();
			readMock.mock.restore();
			restore();
		}
	});

	it("reports unavailable when all models fail with retryable errors", async () => {
		const restore = saveEnv(["GEMINI_API_KEY"]);
		process.env.GEMINI_API_KEY = "test-key";
		const readMock = mock.method(
			fs,
			"readFile",
			async () => "System prompt"
		);
		const warnMock = mock.method(console, "warn", () => undefined);
		const errMock = mock.method(console, "error", () => undefined);
		mockGenerateContent = async () => {
			throw new realGenai.ApiError({
				status: 503,
				message: "UNAVAILABLE",
			});
		};

		try {
			const interaction = createMockInteraction({
				strings: { input: "hello" },
			});
			await ddlcCommand.execute(interaction);
			assert.deepEqual(interaction.calls.editReplies, [
				"All chatbot models are currently rate-limited or unavailable. Please try again later.",
			]);
		} finally {
			errMock.mock.restore();
			warnMock.mock.restore();
			readMock.mock.restore();
			restore();
		}
	});

	it("stops immediately on non-retryable errors and handles empty text", async () => {
		const restore = saveEnv(["GEMINI_API_KEY"]);
		process.env.GEMINI_API_KEY = "test-key";
		const readMock = mock.method(
			fs,
			"readFile",
			async () => "System prompt"
		);
		const warnMock = mock.method(console, "warn", () => undefined);
		const errMock = mock.method(console, "error", () => undefined);
		let calls = 0;
		mockGenerateContent = async () => {
			calls += 1;
			throw new realGenai.ApiError({
				status: 400,
				message: "INVALID_ARGUMENT",
			});
		};

		try {
			const badReq = createMockInteraction({ strings: { input: "bad" } });
			await ddlcCommand.execute(badReq);
			assert.equal(calls, 1);
			assert.deepEqual(badReq.calls.editReplies, [
				"Failed to reach the chatbot API.",
			]);

			mockGenerateContent = async () => ({ text: "   " });
			const empty = createMockInteraction({
				strings: { input: "empty" },
			});
			await ddlcCommand.execute(empty);
			assert.deepEqual(empty.calls.editReplies, [
				"I couldn't generate a response for that message.",
			]);
		} finally {
			errMock.mock.restore();
			warnMock.mock.restore();
			readMock.mock.restore();
			restore();
		}
	});
});
