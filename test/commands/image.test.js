const assert = require("node:assert/strict");
const { after, describe, it, mock } = require("node:test");
const { MessageFlags } = require("discord.js");
const {
	createMockInteraction,
	saveEnv,
} = require("../helpers/mock-interaction.js");

const serpapiPath = require.resolve("serpapi");
const imageCmdPath = require.resolve("../../commands/image.js");
const originalSerpapi = require.cache[serpapiPath];

let mockGetJson = async () => ({ images_results: [] });
require.cache[serpapiPath] = {
	id: serpapiPath,
	filename: serpapiPath,
	loaded: true,
	exports: {
		getJson: (params) => mockGetJson(params),
	},
};
delete require.cache[imageCmdPath];
const imageCommand = require(imageCmdPath);

after(() => {
	if (originalSerpapi) {
		require.cache[serpapiPath] = originalSerpapi;
	} else {
		delete require.cache[serpapiPath];
	}
	delete require.cache[imageCmdPath];
});

describe("/image command", () => {
	it("replies ephemerally when SERPAPI_KEY is missing", async () => {
		const restore = saveEnv(["SERPAPI_KEY"]);
		delete process.env.SERPAPI_KEY;
		try {
			const interaction = createMockInteraction({
				strings: { query: "cats" },
			});
			await imageCommand.execute(interaction);
			assert.deepEqual(interaction.calls.replies, [
				{
					content:
						"Image search is not configured (missing SERPAPI_KEY).",
					flags: MessageFlags.Ephemeral,
				},
			]);
		} finally {
			restore();
		}
	});

	it("defers, queries serpapi, and edits reply with selected image URL", async () => {
		const restore = saveEnv(["SERPAPI_KEY"]);
		process.env.SERPAPI_KEY = "test-key";
		let capturedParams = null;
		mockGetJson = async (params) => {
			capturedParams = params;
			return {
				images_results: [
					{ original: "https://example.com/1.png" },
					{ original: "https://example.com/2.png" },
				],
			};
		};
		mock.method(Math, "random", () => 0.9);

		try {
			const interaction = createMockInteraction({
				strings: { query: "anime" },
			});
			await imageCommand.execute(interaction);
			assert.equal(interaction.calls.deferReplies.length, 1);
			assert.equal(capturedParams.q, "anime");
			assert.equal(capturedParams.api_key, "test-key");
			assert.equal(capturedParams.tbm, "isch");
			assert.deepEqual(interaction.calls.editReplies, [
				"https://example.com/2.png",
			]);
		} finally {
			mock.restoreAll();
			restore();
		}
	});

	it("replies 'No images found.' when results are empty or missing", async () => {
		const restore = saveEnv(["SERPAPI_KEY"]);
		process.env.SERPAPI_KEY = "test-key";
		mockGetJson = async () => ({ images_results: [] });

		try {
			const interaction = createMockInteraction({
				strings: { query: "nothing" },
			});
			await imageCommand.execute(interaction);
			assert.deepEqual(interaction.calls.editReplies, [
				"No images found.",
			]);
		} finally {
			restore();
		}
	});

	it("handles serpapi errors gracefully", async () => {
		const restore = saveEnv(["SERPAPI_KEY"]);
		process.env.SERPAPI_KEY = "test-key";
		const errMock = mock.method(console, "error", () => undefined);
		mockGetJson = async () => {
			throw new Error("network down");
		};

		try {
			const interaction = createMockInteraction({
				strings: { query: "boom" },
			});
			await imageCommand.execute(interaction);
			assert.deepEqual(interaction.calls.editReplies, [
				"Uh oh something broke",
			]);
		} finally {
			errMock.mock.restore();
			restore();
		}
	});
});
