const { MessageFlags, SlashCommandBuilder } = require("discord.js");

const data = new SlashCommandBuilder()
	.setName("say")
	.setDescription("Force bot to say something")
	.addStringOption((option) =>
		option
			.setName("input")
			.setDescription("Repeated Text")
			.setRequired(true)
	);

async function execute(interaction) {
	const channel =
		interaction.channel ??
		(await interaction.client.channels.fetch(interaction.channelId));
	const repeatMessage = interaction.options.getString("input", true);

	await channel.send(repeatMessage);
	await interaction.reply({
		content: "Sent!",
		flags: MessageFlags.Ephemeral,
	});
}

module.exports = {
	data,
	execute,
};
