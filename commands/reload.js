const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { isOwner } = require("../helpers.js");

const data = new SlashCommandBuilder()
	.setName("reload")
	.setDescription("Reloads a command (Owner Only)")
	.addStringOption((option) =>
		option
			.setName("command")
			.setDescription("The command to reload.")
			.setRequired(true)
	);

async function execute(interaction) {
	if (!isOwner(interaction.user.id)) {
		await interaction.reply({
			content: "Do you own this bot? That's what I thought.",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const commandName = interaction.options
		.getString("command", true)
		.toLowerCase();
	const command = interaction.client.commands.get(commandName);

	if (!command) {
		await interaction.reply({
			content: `There is no command with name \`${commandName}\`!`,
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const commandPath = require.resolve(`./${command.data.name}.js`);
	delete require.cache[commandPath];

	try {
		const newCommand = require(commandPath);
		interaction.client.commands.set(newCommand.data.name, newCommand);
		await interaction.reply({
			content: `Command \`${newCommand.data.name}\` was reloaded!`,
			flags: MessageFlags.Ephemeral,
		});
	} catch (error) {
		console.error(error);
		await interaction.reply({
			content: `There was an error while reloading command \`${command.data.name}\`:\n\`${error.message}\``,
			flags: MessageFlags.Ephemeral,
		});
	}
}

module.exports = {
	data,
	execute,
};
