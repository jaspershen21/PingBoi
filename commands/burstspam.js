const { MessageFlags, SlashCommandBuilder } = require("discord.js");

const data = new SlashCommandBuilder()
	.setName("burstspam")
	.setDescription("Ping in a burst")
	.addUserOption((option) =>
		option.setName("user").setDescription("Target User").setRequired(true)
	)
	.addStringOption((option) =>
		option.setName("input").setDescription("Add a message")
	);

async function execute(interaction) {
	const targetUser = interaction.options.getUser("user", true);
	const inputMessage = interaction.options.getString("input") ?? "";
	const mentionMessage = `<@${targetUser.id}> ${inputMessage}`.trim();

	try {
		// Burst of three
		await interaction.reply(mentionMessage);
		await interaction.followUp(mentionMessage);
		await interaction.followUp(mentionMessage);
	} catch (error) {
		console.error("Error sending burst messages:", error);
		const errorPayload = {
			content: "An error occurred while sending the messages.",
			flags: MessageFlags.Ephemeral,
		};

		if (interaction.replied || interaction.deferred) {
			await interaction.followUp(errorPayload);
		} else {
			await interaction.reply(errorPayload);
		}
	}
}

module.exports = {
	cooldown: 5,
	data,
	execute,
};
