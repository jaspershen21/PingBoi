const {
	EmbedBuilder,
	MessageFlags,
	SlashCommandBuilder,
} = require("discord.js");

const API_URL =
	"https://api-inference.huggingface.co/models/Creepton/DDLCYuri-DialoGPT-small";

const data = new SlashCommandBuilder()
	.setName("ddlc")
	.setDescription("DDLC Yuri Chatbot")
	.addStringOption((option) =>
		option
			.setName("input")
			.setDescription("Send message to chatbot")
			.setRequired(true)
	);

async function execute(interaction) {
	const token = process.env.YuriChatbotToken;
	if (!token) {
		await interaction.reply({
			content:
				"DDLC chatbot is not configured (missing YuriChatbotToken).",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const input = interaction.options.getString("input", true);
	await interaction.deferReply();

	try {
		const response = await fetch(API_URL, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ inputs: { text: input } }),
		});
		const responseData = await response.json();

		let botResponse = "";
		if (Object.hasOwn(responseData, "generated_text")) {
			botResponse = responseData.generated_text;
		} else if (Object.hasOwn(responseData, "error")) {
			botResponse = responseData.error;
		} else if (!response.ok) {
			botResponse = `Chatbot API returned status ${response.status}.`;
		}

		const reply = new EmbedBuilder()
			.setColor(0x34003d)
			.setAuthor({
				name: `"${input}"`,
				iconURL:
					interaction.member?.displayAvatarURL() ??
					interaction.user.displayAvatarURL(),
			})
			.setDescription(botResponse || "...");

		await interaction.editReply({ embeds: [reply] });
	} catch (error) {
		console.error(error);
		await interaction.editReply("Failed to reach the chatbot API.");
	}
}

module.exports = {
	data,
	execute,
};
