const { SlashCommandBuilder } = require("discord.js");

const data = new SlashCommandBuilder()
	.setName("disabled")
	.setDescription("Check disabled status of bot");

async function execute(interaction) {
	await interaction.reply(
		interaction.client.state.isDisabled
			? "PingBoi is currently disabled"
			: "PingBoi is currently enabled"
	);
}

module.exports = {
	data,
	execute,
};
