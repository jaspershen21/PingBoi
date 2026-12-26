const fs = require("node:fs/promises");
const path = require("node:path");
const { ApiError, GoogleGenAI, ThinkingLevel } = require("@google/genai");
const {
	EmbedBuilder,
	MessageFlags,
	SlashCommandBuilder,
} = require("discord.js");

const MODELS = [
	{ name: "gemini-helium", thinkingLevel: ThinkingLevel.MINIMAL },
	{ name: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW },
	{ name: "gemini-3.8-flash", thinkingLevel: ThinkingLevel.LOW },
	{ name: "gemini-3.5-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL },
];
const SYSTEM_PROMPT_PATH = path.join(__dirname, "..", "prompts", "ddlc.txt");
const MAX_HISTORY_TURNS = 10;
const MAX_HISTORY_MESSAGES = MAX_HISTORY_TURNS * 2;
const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_AUTHOR_LENGTH = 256;
const MAX_DESCRIPTION_LENGTH = 4096;

let cachedClient = null;
let cachedApiKey = null;

const data = new SlashCommandBuilder()
	.setName("ddlc")
	.setDescription("DDLC Yuri Chatbot")
	.addStringOption((option) =>
		option
			.setName("input")
			.setDescription("Send message to chatbot")
			.setRequired(true)
	);

function truncate(text, maxLength) {
	if (text.length <= maxLength) return text;
	return `${text.slice(0, maxLength - 3)}...`;
}

function getClient(apiKey) {
	if (!cachedClient || cachedApiKey !== apiKey) {
		cachedClient = new GoogleGenAI({
			apiKey,
			httpOptions: {
				// Disable SDK-level retries so fallback moves immediately to the next model
				retryOptions: {
					attempts: 1,
				},
			},
		});
		cachedApiKey = apiKey;
	}
	return cachedClient;
}

function getHistoryMap(client) {
	if (!client.state.ddlcHistory) {
		client.state.ddlcHistory = new Map();
	}
	return client.state.ddlcHistory;
}

async function loadSystemPrompt() {
	try {
		const content = await fs.readFile(SYSTEM_PROMPT_PATH, "utf8");
		return content.trim();
	} catch (error) {
		if (error.code === "ENOENT") return "";
		throw error;
	}
}

function isRetryableError(error) {
	if (!(error instanceof ApiError)) return false;
	return (
		RETRYABLE_HTTP_STATUSES.has(error.status) ||
		error.message.includes("RESOURCE_EXHAUSTED") ||
		error.message.includes("UNAVAILABLE")
	);
}

async function generateWithFallback(apiKey, systemPrompt, contents) {
	const ai = getClient(apiKey);
	let lastRetryableError = null;

	for (const { name: model, thinkingLevel } of MODELS) {
		try {
			const response = await ai.models.generateContent({
				model,
				contents,
				config: {
					systemInstruction: systemPrompt,
					thinkingConfig: {
						thinkingLevel,
					},
				},
			});

			return {
				model,
				text: response.text?.trim() ?? "",
				response,
			};
		} catch (error) {
			if (isRetryableError(error)) {
				console.warn(
					`DDLC chatbot: ${model} failed (${error.status}: ${error.message}), falling back to next model.`
				);
				lastRetryableError = error;
				continue;
			}
			throw error;
		}
	}

	const exhaustedError = new Error(
		`All Gemini models failed or were rate-limited. Last error: ${lastRetryableError?.message ?? "unknown"}`
	);
	exhaustedError.code = "ALL_MODELS_UNAVAILABLE";
	throw exhaustedError;
}

async function execute(interaction) {
	const apiKey = process.env.GEMINI_API_KEY;
	if (!apiKey) {
		await interaction.reply({
			content: "DDLC chatbot is not configured (missing GEMINI_API_KEY).",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const systemPrompt = await loadSystemPrompt();
	if (!systemPrompt) {
		await interaction.reply({
			content:
				"DDLC chatbot is not configured (missing or empty prompts/ddlc.txt).",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	const input = interaction.options.getString("input", true);
	await interaction.deferReply();

	const historyMap = getHistoryMap(interaction.client);
	const channelId = interaction.channelId;
	const history = historyMap.get(channelId) ?? [];
	const contents = [...history, { role: "user", parts: [{ text: input }] }];

	try {
		const { text: botResponse, response } = await generateWithFallback(
			apiKey,
			systemPrompt,
			contents
		);

		if (!botResponse) {
			console.warn(
				"DDLC chatbot: empty response from Gemini.",
				response?.promptFeedback ??
					response?.candidates?.[0]?.finishReason ??
					"no details"
			);
			await interaction.editReply(
				"I couldn't generate a response for that message."
			);
			return;
		}

		const latestHistory = historyMap.get(channelId) ?? [];
		historyMap.set(
			channelId,
			[
				...latestHistory,
				{ role: "user", parts: [{ text: input }] },
				{ role: "model", parts: [{ text: botResponse }] },
			].slice(-MAX_HISTORY_MESSAGES)
		);

		const reply = new EmbedBuilder()
			.setColor(0x34003d)
			.setAuthor({
				name: truncate(`"${input}"`, MAX_AUTHOR_LENGTH),
				iconURL:
					interaction.member?.displayAvatarURL() ??
					interaction.user.displayAvatarURL(),
			})
			.setDescription(truncate(botResponse, MAX_DESCRIPTION_LENGTH));

		await interaction.editReply({ embeds: [reply] });
	} catch (error) {
		console.error(error);
		if (error.code === "ALL_MODELS_UNAVAILABLE") {
			await interaction.editReply(
				"All chatbot models are currently rate-limited or unavailable. Please try again later."
			);
			return;
		}
		await interaction.editReply("Failed to reach the chatbot API.");
	}
}

module.exports = {
	data,
	execute,
};
