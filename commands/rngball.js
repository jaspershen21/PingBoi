const { EmbedBuilder, SlashCommandBuilder } = require("discord.js");
const { getRandomInt, randomColor } = require("../helpers.js");

const PHRASES = [
	// Yes statements
	"Yes",
	'The answer is the same to this: "Is anime good?"',
	"*Nods head*",
	"As sure as telling you Aidan won't come back",
	"I guess",
	"I suppose",
	"Does 1+1=2?",
	"Sure why not",
	"Yellow \nEmeralds \nSuck",
	":thumbsup:",
	"Obviously",
	"Indeed",

	// No statements
	"No",
	"Obviously not",
	"*Shakes head*",
	"You better not",
	"Did you say you're stupid? No? Well I guess there's your answer",
	"No lol xD",
	"How about ***no***",
	"Negative \nOperation",
	":thumbsdown:",
	"Denied",
	"Nah",

	// Other statements
	"Uhm...",
	"Hah, hah, did you say something?",
	"Sorry, too busy snorting crushed up anime figures",
	"I don't know man. But your waifu kinda trash ngl",
	"How about you **DON'T** ask me a pointless question",
	"Currently dividing by zero, please wait",
	"You're kidding, right?",
	"Look! Squirrel! *Runs away*",
	"It is but in my greatest knowledge that I must beseech you upon my answer that currently stands unknown",
	"Did you know that the age of consent is 18 years old?",
	"No! It's not an ecchi anime, how many times have I told you this? The story is god-tier so watch it",
	"Bruh",
];

const data = new SlashCommandBuilder()
	.setName("rngball")
	.setDescription("8Ball but better")
	.addStringOption((option) =>
		option
			.setName("input")
			.setDescription("Ask a question")
			.setRequired(true)
	);

async function execute(interaction) {
	const input = interaction.options.getString("input", true);
	const displayName =
		interaction.member?.displayName ?? interaction.user.displayName;
	const iconURL =
		interaction.member?.displayAvatarURL() ??
		interaction.user.displayAvatarURL();

	const reply = new EmbedBuilder()
		.setColor(`#${randomColor()}`)
		.setAuthor({
			name: `${displayName} asks, "${input}"`,
			iconURL,
		})
		.setTitle("RNGBall says...")
		.setDescription(PHRASES[getRandomInt(PHRASES.length)]);

	if (input.toLowerCase().includes("is anime good")) {
		reply
			.setAuthor({
				name: `${displayName} asks, "Am I stupid?"`,
				iconURL,
			})
			.setDescription("Yes");
	}

	await interaction.reply({ embeds: [reply] });
}

module.exports = {
	data,
	execute,
};
