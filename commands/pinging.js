const { SlashCommandBuilder } = require("discord.js");
const { calculateSpamDuration } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("pinging")
	.setDescription("Check pinging status of bot");

async function execute(interaction) {
	const { spam } = interaction.client.state;

	const status = spam
		? `PingBoi is currently pinging someone\nCurrently at: ${spam.count} pings\nPinging for ${calculateSpamDuration(spam.count)}`
		: "PingBoi is currently not pinging someone";

	await interaction.reply(status);
}

module.exports = {
	data,
	execute,
};
