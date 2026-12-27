const { EmbedBuilder, SlashCommandBuilder } = require("discord.js");

const data = new SlashCommandBuilder()
	.setName("help")
	.setDescription("Get help page");

async function execute(interaction) {
	const commandList = new EmbedBuilder()
		.setColor(0xffffff)
		.setTitle("Command List")
		.setAuthor({
			name: "It's not like I wanted to help you or anything",
			iconURL:
				"https://static.wikia.nocookie.net/doki-doki-literature-club/images/2/2b/Natsuki_Illustration.png/revision/latest/top-crop/width/360/height/360?cb=20190227205202",
		})
		.setDescription(
			"Confused on a command because every single command does something randomly weird?"
		)
		.addFields(
			{ name: "/help", value: "Receive a tsundere help page" },
			{ name: "Developer Commands", value: "\u200B" },
			{
				name: "/expurosion",
				value: "Cast Megumin's personal explosion spell on the bot, disabling it",
			},
			{
				name: "/plotarmor",
				value: "Summon Rho Aias to block literally anything, reviving the bot",
			},
			{ name: "/reload <command>", value: "Hot-reload a slash command" },
			{ name: "Status Commands", value: "\u200B" },
			{
				name: "/disabled",
				value: "Did Megumin frick up the bot? Find out here",
			},
			{
				name: "/pinging",
				value: "Is someone being abused? Find out here",
			},
			{ name: "/ping", value: "Check latency" },
			{ name: "Function Commands", value: "\u200B" },
			{
				name: "/spam <target> [message]",
				value: "Abuse a user's mental state",
			},
			{
				name: "/stop",
				value: "Save someone's mental state whether you started it or not",
			},
			{
				name: "/image <query>",
				value: '"Maybe I can finally find some ecchi pictures"',
			},
			{ name: "/say <input>", value: "Ever wanted to go incognito?" },
			{
				name: "/idiot <user>",
				value: "Take a risk, lose your pride or harm another's pride",
			},
			{ name: "/ubw", value: 'Receive the chant that "Archer" says' },
			{
				name: "/megumin",
				value: "Receive the chant that the almighty Megumin says to defeat her foes",
			},
			{ name: "/rngball <input>", value: "It's 100% RNG I swear" },
			{
				name: "/random <maximum> [minimum]",
				value: "It's still 100% RNG I swear",
			},
			{
				name: "/burstspam <user> [input]",
				value: "Abuse mental state in a burst",
			},
			{ name: "/ddlc <input>", value: "Talk to the DDLC Yuri chatbot" },
			{
				name: "/gacha pull [game]",
				value: "Pull on active banners (Genshin, HSR, ZZZ, Arknights)",
			},
			{
				name: "/gacha stats [game] [user]",
				value: "View global pity and pull statistics",
			},
			{
				name: "/gacha leaderboard [game] [metric] [banner]",
				value: "Compare gacha stats across this server",
			}
		)
		.setTimestamp()
		.setFooter({
			text: "Copyright Probably PingBoi",
			iconURL: "https://i.ytimg.com/vi/oPW3vVWcc8s/maxresdefault.jpg",
		});

	await interaction.reply({ embeds: [commandList] });
}

module.exports = {
	data,
	execute,
};
