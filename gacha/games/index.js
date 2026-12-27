const arknights = require("./arknights/index.js");
const genshin = require("./genshin/index.js");
const hsr = require("./hsr/index.js");
const zzz = require("./zzz/index.js");

const GAMES = new Map([
	[genshin.id, genshin],
	[hsr.id, hsr],
	[zzz.id, zzz],
	[arknights.id, arknights],
]);

function listGames() {
	return [...GAMES.values()].map((game) => ({
		id: game.id,
		displayName: game.displayName,
	}));
}

function getGame(id) {
	return GAMES.get(id) ?? null;
}

module.exports = {
	listGames,
	getGame,
};
