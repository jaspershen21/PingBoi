const { SlashCommandBuilder } = require("discord.js");
const { getRandomInt } = require("../helpers.js");

const CHANTS = [
	[
		"Darkness blacker than black and darker than dark,",
		"I beseech thee, combine with my deep crimson.",
		"The time of awakening cometh",
		"Justice, fallen upon the infallible boundary,",
		"appear now as an intangible distortions!",
		"I desire for my torrent of power a destructive force:",
		"a destructive force without equal!",
		"Return all creation to cinders,",
		"and come frome the abyss!",
		"Explosion!",
	].join("\n"),
	[
		"Oh, blackness shrouded in light,",
		"Frenzied blaze clad in night,",
		"In the name of the crimson demons,",
		"let the collapse of thine origin manifest.",
		"Summon before me the root of thy power hidden within the lands",
		"of the kingdom of demise!",
		"Explosion!",
	].join("\n"),
	[
		"Crimson-black blaze, king of myriad worlds,",
		"though I promulgate the laws of nature,",
		"I am the alias of destruction incarnate",
		"in accordance with the principles of all creation.",
		"Let the hammer of eternity descend unto me!",
		"Explosion!",
	].join("\n"),
];

const data = new SlashCommandBuilder()
	.setName("megumin")
	.setDescription("Get Megumin chants from Konosuba");

async function execute(interaction) {
	await interaction.reply(CHANTS[getRandomInt(CHANTS.length)]);
}

module.exports = {
	data,
	execute,
};
