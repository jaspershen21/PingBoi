const { Collection } = require("discord.js");

function createMockUser(overrides = {}) {
	const sent = [];
	const {
		id = "user-1",
		displayName = overrides.username ?? "TestUser",
		username = displayName,
		avatarURL = "https://example.com/avatar.png",
		onSend,
		...rest
	} = overrides;

	return {
		id,
		username,
		displayName,
		tag: overrides.tag ?? `${displayName}#0001`,
		displayAvatarURL: () => avatarURL,
		send: async (message) => {
			if (onSend) return onSend(message);
			sent.push(message);
			return message;
		},
		sent,
		...rest,
	};
}

function createMockChannel(overrides = {}) {
	const sent = [];
	const { id = "channel-1", onSend, ...rest } = overrides;
	return {
		id,
		send: async (message) => {
			if (onSend) return onSend(message);
			sent.push(message);
			return message;
		},
		sent,
		...rest,
	};
}

function createMockClient(overrides = {}) {
	const presences = [];
	const {
		users: initialUsers = {},
		channels: initialChannels = {},
		state: stateOverrides = {},
		onFetchUser,
		onFetchChannel,
		...rest
	} = overrides;
	const userMap = new Map(Object.entries(initialUsers));
	const channelMap = new Map(Object.entries(initialChannels));

	const client = {
		commands: new Collection(),
		cooldowns: new Collection(),
		ws: { ping: 42 },
		user: {
			tag: "PingBoi#0001",
			setPresence: (presence) => {
				presences.push(presence);
			},
		},
		users: {
			cache: userMap,
			fetch: async (id) => {
				if (onFetchUser) return onFetchUser(id);
				if (userMap.has(id)) return userMap.get(id);
				throw new Error(`Unknown user ${id}`);
			},
		},
		channels: {
			cache: channelMap,
			fetch: async (id) => {
				if (onFetchChannel) {
					return onFetchChannel(id);
				}
				if (channelMap.has(id)) return channelMap.get(id);
				throw new Error(`Unknown channel ${id}`);
			},
		},
		state: {
			isDisabled: false,
			spam: null,
			ddlcHistory: new Map(),
			...stateOverrides,
		},
		presences,
		...rest,
	};

	return client;
}

function createMockInteraction(overrides = {}) {
	const client = overrides.client ?? createMockClient();
	const user = overrides.user ?? createMockUser();
	const channel =
		"channel" in overrides ? overrides.channel : createMockChannel();
	const stringOpts = overrides.strings ?? {};
	const intOpts = overrides.integers ?? {};
	const userOpts = overrides.users ?? {};
	const calls = {
		replies: [],
		followUps: [],
		deferReplies: [],
		editReplies: [],
	};

	const interaction = {
		client,
		user,
		member: "member" in overrides ? overrides.member : null,
		guild: "guild" in overrides ? overrides.guild : null,
		guildId: overrides.guildId ?? null,
		channel,
		channelId: overrides.channelId ?? channel?.id ?? "channel-1",
		commandName: overrides.commandName ?? "test",
		replied: overrides.replied ?? false,
		deferred: overrides.deferred ?? false,
		isChatInputCommand: () => overrides.isChatInputCommand ?? true,
		options: {
			getString: (name, required) => {
				const value = stringOpts[name] ?? null;
				if (required && value === null) {
					throw new Error(`Missing required string option: ${name}`);
				}
				return value;
			},
			getInteger: (name, required) => {
				const value = name in intOpts ? intOpts[name] : null;
				if (required && value === null) {
					throw new Error(`Missing required integer option: ${name}`);
				}
				return value;
			},
			getUser: (name, required) => {
				const value = userOpts[name] ?? null;
				if (required && value === null) {
					throw new Error(`Missing required user option: ${name}`);
				}
				return value;
			},
			getSubcommand: () => overrides.subcommand ?? null,
		},
		reply: async (payload) => {
			if (overrides.onReply) return overrides.onReply(payload);
			interaction.replied = true;
			calls.replies.push(payload);
			return payload;
		},
		followUp: async (payload) => {
			if (overrides.onFollowUp) return overrides.onFollowUp(payload);
			interaction.replied = true;
			calls.followUps.push(payload);
			return payload;
		},
		deferReply: async (payload) => {
			interaction.deferred = true;
			calls.deferReplies.push(payload);
			return payload;
		},
		editReply: async (payload) => {
			if (overrides.onEditReply) return overrides.onEditReply(payload);
			interaction.replied = true;
			calls.editReplies.push(payload);
			return payload;
		},
		calls,
	};

	return interaction;
}

function saveEnv(keys) {
	const snapshot = new Map();
	for (const key of keys) {
		snapshot.set(key, process.env[key]);
	}
	return () => {
		for (const [key, value] of snapshot.entries()) {
			if (value === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = value;
			}
		}
	};
}

module.exports = {
	createMockChannel,
	createMockClient,
	createMockInteraction,
	createMockUser,
	saveEnv,
};
