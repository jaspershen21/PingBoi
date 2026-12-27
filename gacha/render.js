const { createCanvas } = require("@napi-rs/canvas");
const { loadItemIcon } = require("./assets.js");

const RARITY_STYLES = Object.freeze({
	6: {
		primary: "#FF7A18",
		glow: "#FFD09E",
		dark: "#4A1B04",
		border: "#FFA452",
		label: "6-STAR",
	},
	5: {
		primary: "#F5C542",
		glow: "#FFF1A8",
		dark: "#473208",
		border: "#FFE074",
		label: "5-STAR",
	},
	4: {
		primary: "#A855F7",
		glow: "#E9D5FF",
		dark: "#2C104A",
		border: "#D8B4FE",
		label: "4-STAR",
	},
	3: {
		primary: "#3B82F6",
		glow: "#BFDBFE",
		dark: "#102247",
		border: "#93C5FD",
		label: "3-STAR",
	},
});

function getStyle(rarity) {
	return RARITY_STYLES[rarity] ?? RARITY_STYLES[3];
}

function drawRoundedRect(ctx, x, y, w, h, r) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}

function drawStar(ctx, cx, cy, outerR, innerR, color) {
	ctx.save();
	ctx.beginPath();
	const spikes = 5;
	let rot = (Math.PI / 2) * 3;
	const step = Math.PI / spikes;
	ctx.moveTo(cx, cy - outerR);
	for (let i = 0; i < spikes; i++) {
		ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
		rot += step;
		ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
		rot += step;
	}
	ctx.lineTo(cx, cy - outerR);
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
	ctx.restore();
}

function drawStarRow(ctx, cx, cy, count, radius, gap, color) {
	const totalWidth = count * radius * 2 + (count - 1) * gap;
	let x = cx - totalWidth / 2 + radius;
	for (let i = 0; i < count; i++) {
		drawStar(ctx, x, cy, radius, radius * 0.46, color);
		x += radius * 2 + gap;
	}
}

function drawBackdrop(ctx, width, height) {
	const bg = ctx.createLinearGradient(0, 0, 0, height);
	bg.addColorStop(0, "#0B1021");
	bg.addColorStop(0.55, "#111A36");
	bg.addColorStop(1, "#090D1A");
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, width, height);

	// Deterministic subtle starfield
	let seed = 1337;
	const nextRand = () => {
		seed = (seed * 16807) % 2147483647;
		return (seed - 1) / 2147483646;
	};
	for (let i = 0; i < 90; i++) {
		const sx = nextRand() * width;
		const sy = nextRand() * height;
		const sr = 0.6 + nextRand() * 1.6;
		const alpha = 0.12 + nextRand() * 0.42;
		ctx.fillStyle = `rgba(226, 236, 255, ${alpha.toFixed(2)})`;
		ctx.beginPath();
		ctx.arc(sx, sy, sr, 0, Math.PI * 2);
		ctx.fill();
	}
}

function drawMonogram(ctx, cx, cy, radius, item, style) {
	ctx.save();
	ctx.beginPath();
	ctx.arc(cx, cy, radius, 0, Math.PI * 2);
	const grad = ctx.createRadialGradient(
		cx,
		cy - radius * 0.25,
		radius * 0.1,
		cx,
		cy,
		radius
	);
	grad.addColorStop(0, style.primary);
	grad.addColorStop(1, style.dark);
	ctx.fillStyle = grad;
	ctx.fill();
	ctx.lineWidth = 2.5;
	ctx.strokeStyle = style.glow;
	ctx.stroke();

	const initial =
		(item.itemName ?? "?").trim().charAt(0).toUpperCase() || "?";
	ctx.fillStyle = "#FFFFFF";
	ctx.font = `bold ${Math.round(radius * 0.85)}px sans-serif`;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(initial, cx, cy + 2);
	ctx.restore();
}

function drawIconOrFallback(ctx, icon, cx, cy, size, item, style) {
	if (!icon) {
		drawMonogram(ctx, cx, cy, size * 0.45, item, style);
		return;
	}
	ctx.save();
	ctx.beginPath();
	ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
	ctx.clip();
	const aspect = icon.width / Math.max(1, icon.height);
	let drawW = size;
	let drawH = size;
	if (aspect > 1) {
		drawH = size / aspect;
	} else if (aspect < 1) {
		drawW = size * aspect;
	}
	ctx.drawImage(icon, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
	ctx.restore();

	ctx.save();
	ctx.beginPath();
	ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
	ctx.lineWidth = 2.5;
	ctx.strokeStyle = style.glow;
	ctx.stroke();
	ctx.restore();
}

function drawPill(ctx, text, x, y, bgColor, textColor, fontSize = 11) {
	ctx.save();
	ctx.font = `bold ${fontSize}px sans-serif`;
	const padX = 9;
	const metrics = ctx.measureText(text);
	const w = metrics.width + padX * 2;
	const h = fontSize + 10;
	drawRoundedRect(ctx, x, y, w, h, h / 2);
	ctx.fillStyle = bgColor;
	ctx.fill();
	ctx.fillStyle = textColor;
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.fillText(text, x + padX, y + h / 2 + 0.5);
	ctx.restore();
	return w;
}

function wrapText(ctx, text, maxWidth, maxLines) {
	const words = String(text ?? "").split(/\s+/);
	const lines = [];
	let current = "";

	for (const word of words) {
		const candidate = current ? `${current} ${word}` : word;
		if (ctx.measureText(candidate).width <= maxWidth) {
			current = candidate;
		} else {
			if (current) lines.push(current);
			current = word;
			if (lines.length === maxLines - 1) break;
		}
	}

	if (current && lines.length < maxLines) {
		lines.push(current);
	}

	const lastIdx = lines.length - 1;
	if (lastIdx >= 0) {
		let line = lines[lastIdx];
		while (ctx.measureText(line).width > maxWidth && line.length > 3) {
			line = `${line.slice(0, -2)}…`;
		}
		lines[lastIdx] = line;
	}
	return lines;
}

async function renderSingleCard(item, banner, icon) {
	const width = 800;
	const height = 420;
	const canvas = createCanvas(width, height);
	const ctx = canvas.getContext("2d");
	const style = getStyle(item.rarity);

	drawBackdrop(ctx, width, height);

	// Central glowing showcase frame
	const cardX = 36;
	const cardY = 30;
	const cardW = width - 72;
	const cardH = height - 60;

	const cardGrad = ctx.createLinearGradient(
		cardX,
		cardY,
		cardX + cardW,
		cardY + cardH
	);
	cardGrad.addColorStop(0, style.dark);
	cardGrad.addColorStop(0.5, "#151D36");
	cardGrad.addColorStop(1, style.dark);
	drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
	ctx.fillStyle = cardGrad;
	ctx.fill();
	ctx.lineWidth = 3;
	ctx.strokeStyle = style.border;
	ctx.stroke();

	// Aura behind icon
	const iconCx = 195;
	const iconCy = height / 2;
	const aura = ctx.createRadialGradient(
		iconCx,
		iconCy,
		10,
		iconCx,
		iconCy,
		165
	);
	aura.addColorStop(0, `${style.glow}AA`);
	aura.addColorStop(0.45, `${style.primary}44`);
	aura.addColorStop(1, "rgba(0,0,0,0)");
	ctx.fillStyle = aura;
	ctx.beginPath();
	ctx.arc(iconCx, iconCy, 165, 0, Math.PI * 2);
	ctx.fill();

	drawIconOrFallback(ctx, icon, iconCx, iconCy, 200, item, style);

	// Right column text
	const textX = 345;
	const textMaxW = width - textX - 70;

	let pillX = textX;
	if (item.wasSpecialWin) {
		pillX +=
			drawPill(
				ctx,
				"CAPTURING RADIANCE",
				pillX,
				82,
				"#FF6BCE",
				"#1F0621",
				12
			) + 8;
	} else if (item.isFeatured) {
		pillX +=
			drawPill(ctx, "FEATURED", pillX, 82, style.primary, "#14100A", 12) +
			8;
	}
	drawPill(
		ctx,
		`PITY #${item.pityCount}`,
		pillX,
		82,
		"rgba(255,255,255,0.14)",
		"#F8FAFC",
		12
	);

	ctx.fillStyle = style.glow;
	ctx.font = "bold 14px sans-serif";
	ctx.textAlign = "left";
	ctx.textBaseline = "top";
	ctx.fillText(
		`${item.itemType === "character" ? "CHARACTER" : "WEAPON"} • ${style.label}`,
		textX,
		122
	);

	ctx.fillStyle = "#FFFFFF";
	ctx.font = "bold 36px sans-serif";
	const nameLines = wrapText(ctx, item.itemName, textMaxW, 2);
	let nameY = 150;
	for (const line of nameLines) {
		ctx.fillText(line, textX, nameY);
		nameY += 44;
	}

	// Stars
	const starRadius = 14;
	const starGap = 8;
	const starStartX = textX + starRadius;
	for (let i = 0; i < item.rarity; i++) {
		drawStar(
			ctx,
			starStartX + i * (starRadius * 2 + starGap),
			nameY + 26,
			starRadius,
			starRadius * 0.46,
			style.primary
		);
	}

	// Banner footer
	ctx.fillStyle = "rgba(226, 232, 240, 0.72)";
	ctx.font = "15px sans-serif";
	ctx.textAlign = "left";
	ctx.textBaseline = "bottom";
	ctx.fillText(banner?.name ?? "Event Wish", textX, cardY + cardH - 32);

	return canvas.toBuffer("image/png");
}

async function renderTenPullStrip(results, banner, icons) {
	const width = 1280;
	const height = 680;
	const canvas = createCanvas(width, height);
	const ctx = canvas.getContext("2d");

	drawBackdrop(ctx, width, height);

	// Header strip
	ctx.fillStyle = "#F8FAFC";
	ctx.font = "bold 24px sans-serif";
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.fillText(banner?.name ?? "Event Wish", 36, 40);

	ctx.fillStyle = "rgba(203, 213, 225, 0.8)";
	ctx.font = "16px sans-serif";
	ctx.textAlign = "right";
	ctx.fillText(`${results.length}-Pull Results`, width - 36, 40);

	const padX = 28;
	const gap = 10;
	const count = results.length;
	const cardW = (width - padX * 2 - gap * (count - 1)) / count;
	const cardY = 76;
	const cardH = height - 112;

	for (let i = 0; i < count; i++) {
		const item = results[i];
		const icon = icons[i];
		const style = getStyle(item.rarity);
		const x = padX + i * (cardW + gap);
		const cx = x + cardW / 2;

		// Vertical rarity beam card
		const beam = ctx.createLinearGradient(x, cardY, x, cardY + cardH);
		beam.addColorStop(0, `${style.dark}EE`);
		beam.addColorStop(0.28, `${style.primary}38`);
		beam.addColorStop(0.5, `${style.glow}2E`);
		beam.addColorStop(0.75, `${style.primary}33`);
		beam.addColorStop(1, `${style.dark}F2`);

		drawRoundedRect(ctx, x, cardY, cardW, cardH, 12);
		ctx.fillStyle = beam;
		ctx.fill();
		ctx.lineWidth = item.rarity >= 5 ? 3 : item.rarity === 4 ? 2 : 1.5;
		ctx.strokeStyle = style.border;
		ctx.stroke();

		// Top rarity light bar
		drawRoundedRect(ctx, x + 6, cardY + 6, cardW - 12, 8, 4);
		ctx.fillStyle = style.primary;
		ctx.fill();

		// Optional badge pill at top
		if (item.wasSpecialWin) {
			drawPill(
				ctx,
				"RADIANCE",
				x + 10,
				cardY + 26,
				"#FF6BCE",
				"#1F0621",
				9
			);
		} else if (item.isFeatured && item.rarity >= 4) {
			drawPill(
				ctx,
				"RATE UP",
				x + 10,
				cardY + 26,
				style.primary,
				"#14100A",
				9
			);
		}

		// Central glow behind icon
		const iconCy = cardY + cardH * 0.43;
		const aura = ctx.createRadialGradient(
			cx,
			iconCy,
			6,
			cx,
			iconCy,
			cardW * 0.56
		);
		aura.addColorStop(0, `${style.glow}99`);
		aura.addColorStop(1, "rgba(0,0,0,0)");
		ctx.fillStyle = aura;
		ctx.beginPath();
		ctx.arc(cx, iconCy, cardW * 0.56, 0, Math.PI * 2);
		ctx.fill();

		drawIconOrFallback(
			ctx,
			icon,
			cx,
			iconCy,
			Math.min(cardW * 0.84, 98),
			item,
			style
		);

		// Stars below icon (slightly tighter for 6★ so 6 stars fit neatly)
		drawStarRow(
			ctx,
			cx,
			cardY + cardH * 0.67,
			item.rarity,
			item.rarity >= 6 ? 6 : 7,
			item.rarity >= 6 ? 2 : 3,
			style.primary
		);

		// Item name wrapped to max 3 lines
		ctx.fillStyle = "#F8FAFC";
		ctx.font = "bold 12px sans-serif";
		ctx.textAlign = "center";
		ctx.textBaseline = "top";
		const nameLines = wrapText(ctx, item.itemName, cardW - 14, 3);
		let ly = cardY + cardH * 0.72;
		for (const line of nameLines) {
			ctx.fillText(line, cx, ly);
			ly += 16;
		}

		// Subtle item type label at bottom
		ctx.fillStyle = "rgba(226, 232, 240, 0.7)";
		ctx.font = "10px sans-serif";
		ctx.textBaseline = "bottom";
		ctx.fillText(
			item.itemType === "character" ? "CHAR" : "WEAPON",
			cx,
			cardY + cardH - 12
		);
	}

	return canvas.toBuffer("image/png");
}

async function renderPullImage({
	results,
	banner,
	iconLoader = (item) => loadItemIcon(item),
}) {
	if (!Array.isArray(results) || results.length === 0) {
		throw new Error("Cannot render pull image with empty results.");
	}

	const icons = await Promise.all(
		results.map((item) =>
			Promise.resolve()
				.then(() =>
					iconLoader({ id: item.itemId, iconUrl: item.iconUrl })
				)
				.catch(() => null)
		)
	);

	if (results.length === 1) {
		return renderSingleCard(results[0], banner, icons[0]);
	}
	return renderTenPullStrip(results, banner, icons);
}

module.exports = {
	RARITY_STYLES,
	renderPullImage,
};
