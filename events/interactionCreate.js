const { Collection, Events, MessageFlags } = require("discord.js");

const DEFAULT_COOLDOWN_SECONDS = 3;

async function execute(interaction) {
	if (!interaction.isChatInputCommand()) return;

	const command = interaction.client.commands.get(interaction.commandName);
	if (!command) {
		console.error(
			`No command matching ${interaction.commandName} was found.`
		);
		return;
	}

	const { cooldowns } = interaction.client;
	if (!cooldowns.has(command.data.name)) {
		cooldowns.set(command.data.name, new Collection());
	}

	const now = Date.now();
	const timestamps = cooldowns.get(command.data.name);
	const cooldownAmount =
		(command.cooldown ?? DEFAULT_COOLDOWN_SECONDS) * 1_000;

	if (timestamps.has(interaction.user.id)) {
		const expirationTime =
			timestamps.get(interaction.user.id) + cooldownAmount;

		if (now < expirationTime) {
			const expiredTimestamp = Math.round(expirationTime / 1_000);
			await interaction.reply({
				content: `Chill out bro. You can't use \`${command.data.name}\` for another <t:${expiredTimestamp}:R>.`,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
	}

	timestamps.set(interaction.user.id, now);
	setTimeout(() => timestamps.delete(interaction.user.id), cooldownAmount);

	try {
		await command.execute(interaction);
	} catch (error) {
		console.error(`Error executing /${interaction.commandName}:`, error);
		const errorPayload = {
			content: "There was an error while executing this command!",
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
	name: Events.InteractionCreate,
	execute,
};
