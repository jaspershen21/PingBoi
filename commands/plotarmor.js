const { SlashCommandBuilder } = require("discord.js");
const { isOwner } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("plotarmor")
	.setDescription("Enables the bot (Owner Only)");

async function execute(interaction) {
	if (!interaction.client.state.isDisabled) {
		await interaction.reply("HUH?! Did you __***SAY***__ something?!");
	} else if (isOwner(interaction.user.id)) {
		interaction.client.state.isDisabled = false;
		await interaction.reply("*Summons inpenetrable shield*");
	} else {
		await interaction.reply(
			"ERROR: User is too inexperienced to use this command."
		);
	}
}

module.exports = {
	data,
	execute,
};
