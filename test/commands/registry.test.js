const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");
const helpCommand = require("../../commands/help.js");
const { createMockInteraction } = require("../helpers/mock-interaction.js");

const COMMANDS_DIR = path.join(__dirname, "..", "..", "commands");

describe("commands registry contract", () => {
	it("loads every command file with valid slash command data and unique names", () => {
		const files = fs
			.readdirSync(COMMANDS_DIR)
			.filter((file) => file.endsWith(".js"));
		assert.ok(files.length > 0);

		const seen = new Set();
		for (const file of files) {
			const command = require(path.join(COMMANDS_DIR, file));
			assert.ok(command.data, `${file} must export data`);
			assert.equal(
				typeof command.execute,
				"function",
				`${file} must export execute function`
			);
			assert.equal(
				typeof command.data.toJSON,
				"function",
				`${file}.data must support toJSON()`
			);

			const json = command.data.toJSON();
			assert.ok(json.name, `${file} must have a command name`);
			assert.ok(json.description, `${file} must have a description`);
			assert.equal(
				seen.has(json.name),
				false,
				`Duplicate command name: ${json.name}`
			);
			assert.equal(
				`${json.name}.js`,
				file,
				`Command file ${file} should match command name ${json.name}`
			);
			seen.add(json.name);
		}
	});

	it("lists every registered command in /help embed", async () => {
		const interaction = createMockInteraction({ commandName: "help" });
		await helpCommand.execute(interaction);

		const embed = interaction.calls.replies[0].embeds[0].toJSON();
		const text = embed.fields.map((f) => f.name).join("\n");
		const files = fs
			.readdirSync(COMMANDS_DIR)
			.filter((file) => file.endsWith(".js"));

		for (const file of files) {
			const name = path.basename(file, ".js");
			assert.ok(
				text.includes(`/${name}`),
				`/help should document /${name}`
			);
		}
	});
});
