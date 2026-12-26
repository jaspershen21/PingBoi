const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { calculateSpamDuration, isOwner, stopSpam } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("stop")
	.setDescription("Stop bullying");

async function execute(interaction) {
	const { client } = interaction;
	const { spam } = client.state;
	const messageAuthor = interaction.user.id;

	if (!spam) {
		await interaction.reply({
			content: 'What ever do you mean "stop"?',
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	if (
		messageAuthor !== spam.victim.id &&
		!isOwner(messageAuthor) &&
		messageAuthor !== spam.starterId
	) {
		await interaction.reply({
			content: "This does not concern you, go along now",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const { victim, count } = spam;
	const duration = calculateSpamDuration(count);
	stopSpam(client);

	await interaction.reply("https://i.redd.it/7rtkq25zvj751.jpg");

	const member = await interaction.guild?.members
		.fetch(victim.id)
		.catch(() => null);
	const displayName = member?.displayName ?? victim.displayName;
	const channel =
		interaction.channel ??
		(await client.channels.fetch(interaction.channelId));

	await channel.send(
		`${displayName} was pinged ${count} times\nPinged for ${duration}`
	);
}

module.exports = {
	data,
	execute,
};
