// Shared constants and helper functions

const { ActivityType, PresenceUpdateStatus } = require("discord.js");

const DEFAULT_STATUS = "the gacha system not giving me a S-Rank";

// Minimum inclusive, maximum exclusive
function getRandomIntMin(min, max) {
	const lo = Math.ceil(min);
	const hi = Math.floor(max);
	return Math.floor(Math.random() * (hi - lo) + lo);
}

// Minimum (0) inclusive, maximum exclusive
function getRandomInt(max) {
	return Math.floor(Math.random() * Math.floor(max));
}

// Outputs a valid 6-digit hex color code (without leading #)
function randomColor() {
	return Math.floor(Math.random() * 0x1000000)
		.toString(16)
		.padStart(6, "0");
}

function isOwner(userId) {
	return Boolean(process.env.OWNER_ID && userId === process.env.OWNER_ID);
}

function calculateSpamDuration(spamCount) {
	const totalSeconds = spamCount * 3;
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;

	const parts = [];
	if (hours !== 0) parts.push(`${hours} hours`);
	if (minutes !== 0) parts.push(`${minutes} minutes`);
	if (seconds !== 0) parts.push(`${seconds} seconds`);

	return parts.join(", ");
}

function setPresence(client, name, type = ActivityType.Watching) {
	client.user?.setPresence({
		activities: [{ name, type }],
		status: PresenceUpdateStatus.Online,
	});
}

function stopSpam(client) {
	const { spam } = client.state;
	if (spam?.interval) {
		clearInterval(spam.interval);
	}
	client.state.spam = null;
	setPresence(client, DEFAULT_STATUS, ActivityType.Watching);
}

module.exports = {
	DEFAULT_STATUS,
	getRandomIntMin,
	getRandomInt,
	randomColor,
	isOwner,
	calculateSpamDuration,
	setPresence,
	stopSpam,
};
