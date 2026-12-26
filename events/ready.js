const { ActivityType, Events } = require("discord.js");
const { DEFAULT_STATUS, setPresence } = require("../helpers.js");

module.exports = {
	name: Events.ClientReady,
	once: true,
	execute(client) {
		console.log(`Ready! Logged in as ${client.user.tag}`);
		setPresence(client, DEFAULT_STATUS, ActivityType.Watching);
	},
};
