const { SlashCommandBuilder } = require("discord.js");

const UBW_CHANT = [
	"I am the bone of my sword.",
	"Steel is my body and fire is my blood.",
	"I have created over a thousand blades.",
	"Unknown to Death,",
	"Nor known to Life.",
	"Have withstood pain to create many weapons",
	"Yet, those hands will never hold anything",
	"So as I pray, Unlimited Blade Works",
].join("\n");

const data = new SlashCommandBuilder()
	.setName("ubw")
	.setDescription("Get Archer chant from Fate/stay night");

async function execute(interaction) {
	await interaction.reply(UBW_CHANT);
}

module.exports = {
	data,
	execute,
};
