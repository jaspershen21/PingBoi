const assert = require("node:assert/strict");
const { describe, it, mock } = require("node:test");
const { ActivityType, PresenceUpdateStatus } = require("discord.js");
const {
	DEFAULT_STATUS,
	calculateSpamDuration,
	getRandomInt,
	getRandomIntMin,
	isOwner,
	randomColor,
	setPresence,
	stopSpam,
} = require("../helpers.js");
const { createMockClient, saveEnv } = require("./helpers/mock-interaction.js");

describe("helpers", () => {
	it("getRandomInt returns integer in [0, max)", () => {
		mock.method(Math, "random", () => 0);
		assert.equal(getRandomInt(5), 0);

		mock.restoreAll();
		mock.method(Math, "random", () => 0.99999);
		assert.equal(getRandomInt(5), 4);

		mock.restoreAll();
	});

	it("getRandomIntMin returns integer in [ceil(min), floor(max))", () => {
		mock.method(Math, "random", () => 0);
		assert.equal(getRandomIntMin(2.2, 7.9), 3);

		mock.restoreAll();
		mock.method(Math, "random", () => 0.99999);
		assert.equal(getRandomIntMin(2.2, 7.9), 6);

		mock.restoreAll();
		mock.method(Math, "random", () => 0.5);
		assert.equal(getRandomIntMin(4, 5), 4);

		mock.restoreAll();
	});

	it("randomColor outputs a zero-padded 6-digit hex string without #", () => {
		mock.method(Math, "random", () => 0);
		assert.equal(randomColor(), "000000");

		mock.restoreAll();
		mock.method(Math, "random", () => 0.000001);
		const low = randomColor();
		assert.match(low, /^[0-9a-f]{6}$/);

		mock.restoreAll();
		mock.method(Math, "random", () => 0.99999999);
		assert.equal(randomColor(), "ffffff");

		mock.restoreAll();
	});

	it("isOwner checks exact match against non-empty OWNER_ID", () => {
		const restore = saveEnv(["OWNER_ID"]);
		try {
			process.env.OWNER_ID = "owner-123";
			assert.equal(isOwner("owner-123"), true);
			assert.equal(isOwner("other-456"), false);
			assert.equal(isOwner(""), false);

			delete process.env.OWNER_ID;
			assert.equal(isOwner("owner-123"), false);
			assert.equal(isOwner(undefined), false);
		} finally {
			restore();
		}
	});

	it("calculateSpamDuration formats count * 3 seconds cleanly", () => {
		assert.equal(calculateSpamDuration(0), "");
		assert.equal(calculateSpamDuration(1), "3 seconds");
		assert.equal(calculateSpamDuration(20), "1 minutes");
		assert.equal(calculateSpamDuration(21), "1 minutes, 3 seconds");
		assert.equal(calculateSpamDuration(1200), "1 hours");
		assert.equal(
			calculateSpamDuration(1221),
			"1 hours, 1 minutes, 3 seconds"
		);
	});

	it("setPresence sets activity and online status safely", () => {
		const client = createMockClient();
		setPresence(client, "something");
		assert.deepEqual(client.presences, [
			{
				activities: [
					{ name: "something", type: ActivityType.Watching },
				],
				status: PresenceUpdateStatus.Online,
			},
		]);

		setPresence(client, "a game", ActivityType.Playing);
		assert.deepEqual(client.presences[1], {
			activities: [{ name: "a game", type: ActivityType.Playing }],
			status: PresenceUpdateStatus.Online,
		});

		assert.doesNotThrow(() => setPresence({ user: null }, "nope"));
	});

	it("stopSpam clears interval, nulls state.spam, and resets presence", () => {
		const cleared = [];
		const originalClear = global.clearInterval;
		global.clearInterval = (handle) => cleared.push(handle);

		try {
			const client = createMockClient({
				state: {
					spam: { interval: "fake-handle", count: 5 },
				},
			});

			stopSpam(client);
			assert.deepEqual(cleared, ["fake-handle"]);
			assert.equal(client.state.spam, null);
			assert.deepEqual(client.presences[0], {
				activities: [
					{ name: DEFAULT_STATUS, type: ActivityType.Watching },
				],
				status: PresenceUpdateStatus.Online,
			});

			// Safe to call again when spam is already null
			assert.doesNotThrow(() => stopSpam(client));
			assert.equal(client.state.spam, null);
		} finally {
			global.clearInterval = originalClear;
		}
	});
});
