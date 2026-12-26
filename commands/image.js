const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getJson } = require("serpapi");
const { getRandomInt } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("image")
	.setDescription("Search for image")
	.addStringOption((option) =>
		option
			.setName("query")
			.setDescription("Input Search Query")
			.setRequired(true)
	);

async function execute(interaction) {
	const apiKey = process.env.SERPAPI_KEY;
	if (!apiKey) {
		await interaction.reply({
			content: "Image search is not configured (missing SERPAPI_KEY).",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const params = {
		engine: "google",
		q: interaction.options.getString("query"),
		google_domain: "google.com",
		gl: "us",
		hl: "en",
		tbm: "isch",
		api_key: apiKey,
	};

	await interaction.deferReply();
	try {
		const resultsData = await getJson(params);
		const images = resultsData.images_results;
		if (!images || images.length === 0) {
			await interaction.editReply("No images found.");
			return;
		}
		await interaction.editReply(
			images[getRandomInt(images.length)].original
		);
	} catch (err) {
		console.error(err);
		await interaction.editReply("Uh oh something broke");
	}
}

module.exports = {
	data,
	execute,
};
