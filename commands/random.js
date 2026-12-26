const { SlashCommandBuilder } = require("discord.js");
const { getRandomInt, getRandomIntMin } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("random")
	.setDescription("Gives a random integer")
	.addIntegerOption((option) =>
		option
			.setName("maximum")
			.setDescription("Maximum Value")
			.setRequired(true)
	)
	.addIntegerOption((option) =>
		option.setName("minimum").setDescription("Minimum Value")
	);

async function execute(interaction) {
	const maximum = interaction.options.getInteger("maximum", true);
	const minimum = interaction.options.getInteger("minimum");

	if (minimum !== null && minimum > maximum) {
		await interaction.reply(
			'Lookup the definitions of "maximum" and "minimum"'
		);
		return;
	}

	const value =
		minimum === null
			? getRandomInt(maximum + 1)
			: getRandomIntMin(minimum, maximum + 1);

	await interaction.reply(value.toString());
}

module.exports = {
	data,
	execute,
};
