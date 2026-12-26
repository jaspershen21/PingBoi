const fs = require("node:fs");
const path = require("node:path");
const { REST, Routes } = require("discord.js");

require("dotenv").config();

const { CLIENT_ID, TESTING_GUILD_ID, TOKEN } = process.env;
if (!CLIENT_ID || !TESTING_GUILD_ID || !TOKEN) {
	console.error(
		"Missing one or more required environment variables: CLIENT_ID, TESTING_GUILD_ID, TOKEN."
	);
	process.exit(1);
}

const commands = [];
const commandsPath = path.join(__dirname, "commands");
const commandFiles = fs
	.readdirSync(commandsPath)
	.filter((file) => file.endsWith(".js"));

for (const file of commandFiles) {
	const filePath = path.join(commandsPath, file);
	const command = require(filePath);

	if ("data" in command && "execute" in command) {
		commands.push(command.data.toJSON());
	} else {
		console.warn(
			`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`
		);
	}
}

const rest = new REST().setToken(TOKEN);

async function deployCommands() {
	try {
		console.log(
			`Started refreshing ${commands.length} application (/) commands.`
		);

		const data = await rest.put(
			Routes.applicationGuildCommands(CLIENT_ID, TESTING_GUILD_ID),
			{ body: commands }
		);

		console.log(
			`Successfully reloaded ${data.length} application (/) commands.`
		);
	} catch (error) {
		console.error("Failed to deploy commands:", error);
		process.exitCode = 1;
	}
}

deployCommands();
