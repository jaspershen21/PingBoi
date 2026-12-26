const { SlashCommandBuilder } = require("discord.js");
const { getRandomInt } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("idiot")
	.setDescription("Bully or get bullied")
	.addUserOption((option) =>
		option.setName("user").setDescription("Target User").setRequired(true)
	);

async function execute(interaction) {
	const targetId =
		getRandomInt(2) === 0
			? interaction.user.id
			: interaction.options.getUser("user", true).id;

	await interaction.reply(`<@${targetId}> is an idiot`);
}

module.exports = {
	data,
	execute,
};
