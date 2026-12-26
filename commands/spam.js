const {
	ActivityType,
	MessageFlags,
	SlashCommandBuilder,
} = require("discord.js");
const { setPresence, stopSpam } = require("../helpers.js");

const SPAM_INTERVAL_MS = 3_000;

const data = new SlashCommandBuilder()
	.setName("spam")
	.setDescription("Bully someone")
	.addUserOption((option) =>
		option
			.setName("target")
			.setDescription("Set target user")
			.setRequired(true)
	)
	.addStringOption((option) =>
		option.setName("message").setDescription("Set spam message")
	);

async function execute(interaction) {
	const { client } = interaction;

	if (client.state.spam) {
		await interaction.reply({
			content: "The transmutation circle is currently being used.",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const victim = interaction.options.getUser("target", true);
	const starterId = interaction.user.id;
	const extraMessage = interaction.options.getString("message") ?? "";
	const mentionMessage = `<@${starterId}> ${extraMessage}`.trim();

	try {
		await victim.send(mentionMessage);
	} catch (err) {
		console.error(err);
		stopSpam(client);
		await interaction.reply({
			content: "I am unable to bully them",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const member = await interaction.guild?.members
		.fetch(victim.id)
		.catch(() => null);
	const displayName = member?.displayName ?? victim.displayName;

	await interaction.reply(`Now pinging ${displayName}`);
	setPresence(client, "bully simulator", ActivityType.Playing);

	const session = {
		victim,
		starterId,
		mentionMessage,
		count: 1,
		interval: null,
	};

	session.interval = setInterval(() => {
		victim
			.send(mentionMessage)
			.then(() => {
				session.count += 1;
			})
			.catch((err) => {
				console.error(err);
				stopSpam(client);
				const ownerId = process.env.OWNER_ID;
				if (ownerId) {
					client.users
						.fetch(ownerId)
						.then((owner) => owner.send(`error: ${err}`))
						.catch(console.error);
				}
			});
	}, SPAM_INTERVAL_MS);

	client.state.spam = session;
}

module.exports = {
	data,
	execute,
};
