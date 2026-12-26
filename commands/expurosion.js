const { SlashCommandBuilder } = require("discord.js");
const { isOwner } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("expurosion")
	.setDescription("Disables bot (Owner Only)");

async function execute(interaction) {
	if (interaction.client.state.isDisabled) {
		await interaction.reply(
			"https://steamcdn-a.akamaihd.net/steamcommunity/public/images/avatars/b8/b806e5833e5aba0969ea9ea24c8515fd7cbceb93_full.jpg\nYamete Kudasai"
		);
	} else if (isOwner(interaction.user.id)) {
		interaction.client.state.isDisabled = true;
		await interaction.reply("Seeyanara");
	} else {
		await interaction.reply("Do you own this bot? That's what I thought.");
	}
}

module.exports = {
	data,
	execute,
};
