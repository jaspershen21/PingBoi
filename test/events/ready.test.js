const assert = require("node:assert/strict");
const { describe, it, mock } = require("node:test");
const { ActivityType, Events, PresenceUpdateStatus } = require("discord.js");
const readyEvent = require("../../events/ready.js");
const { DEFAULT_STATUS } = require("../../helpers.js");
const { createMockClient } = require("../helpers/mock-interaction.js");

describe("events/ready", () => {
	it("registers as a once listener for ClientReady", () => {
		assert.equal(readyEvent.name, Events.ClientReady);
		assert.equal(readyEvent.once, true);
	});

	it("logs the bot tag and sets default watching presence", () => {
		const logMock = mock.method(console, "log", () => undefined);
		const client = createMockClient();

		try {
			readyEvent.execute(client);
			assert.equal(logMock.mock.callCount(), 1);
			assert.match(
				logMock.mock.calls[0].arguments[0],
				/Ready! Logged in as PingBoi#0001/
			);
			assert.deepEqual(client.presences, [
				{
					activities: [
						{ name: DEFAULT_STATUS, type: ActivityType.Watching },
					],
					status: PresenceUpdateStatus.Online,
				},
			]);
		} finally {
			logMock.mock.restore();
		}
	});
});
