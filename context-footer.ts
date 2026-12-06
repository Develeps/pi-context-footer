/**
 * context-footer — кастомный футер pi с контекстом в токенах + процент.
 *
 * Заменяет встроенный футер. Отличие от встроенного: контекст показывается
 * как `89k/1.0M (8.9%)` (токены + процент в скобках), а не `8.9%/1.0M`.
 * Остальное повторено как в встроенном футере: cwd (+git-ветка), статистика
 * токенов (↑ ↓ R W CH), стоимость, справа — модель и уровень размышлений.
 *
 * Цветовые пороги сохранены: >70% жёлтый, >90% красный.
 */
import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { isAbsolute, relative, resolve, sep } from "node:path";

type FooterData = {
	getGitBranch(): string | null;
	getExtensionStatuses(): ReadonlyMap<string, string>;
	getAvailableProviderCount(): number;
};

type Theme = {
	fg(color: string, text: string): string;
	bold(text: string): string;
};

function formatTokens(count: number): string {
	if (count < 1e3) return count.toString();
	if (count < 1e4) return `${(count / 1e3).toFixed(1)}k`;
	if (count < 1e6) return `${Math.round(count / 1e3)}k`;
	if (count < 1e7) return `${(count / 1e6).toFixed(1)}M`;
	return `${Math.round(count / 1e6)}M`;
}

function formatCwdForFooter(cwd: string, home?: string): string {
	if (!home) return cwd;
	const resolvedCwd = resolve(cwd);
	const resolvedHome = resolve(home);
	const rel = relative(resolvedHome, resolvedCwd);
	if (rel === "") return "~";
	if (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) return `~${sep}${rel}`;
	return cwd;
}

interface UsageTotals {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
}

function addUsage(totals: UsageTotals, usage: any): void {
	if (!usage) return;
	totals.input += usage.input ?? 0;
	totals.output += usage.output ?? 0;
	totals.cacheRead += usage.cacheRead ?? 0;
	totals.cacheWrite += usage.cacheWrite ?? 0;
	totals.cost += usage.cost?.total ?? 0;
}

class ContextFooterComponent {
	private cachedKey = "";
	private cachedStats: { totals: UsageTotals; hitRate?: number; entryCount: number } | null = null;

	constructor(
		private getCtx: () => ExtensionContext | undefined,
		private footerData: FooterData,
	) {}

	invalidate(): void {}
	dispose(): void {}

	private computeStats(): { totals: UsageTotals; hitRate?: number; entryCount: number } {
		const ctx = this.getCtx();
		if (!ctx) return { totals: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, entryCount: 0 };
		const entries = ctx.sessionManager.getEntries() as any[];
		const entryCount = entries.length;
		const key = `${entryCount}:${ctx.sessionManager.getSessionId?.() ?? ""}`;
		if (this.cachedKey === key && this.cachedStats) return this.cachedStats;

		const totals: UsageTotals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
		let hitRate: number | undefined;
		for (const entry of entries) {
			if (entry.type === "usage") {
				addUsage(totals, entry.usage);
			} else if (entry.type === "message" && entry.message.role === "assistant") {
				addUsage(totals, entry.message.usage);
				const promptTokens =
					(entry.message.usage?.input ?? 0) +
					(entry.message.usage?.cacheRead ?? 0) +
					(entry.message.usage?.cacheWrite ?? 0);
				hitRate = promptTokens > 0 ? ((entry.message.usage?.cacheRead ?? 0) / promptTokens) * 100 : undefined;
			} else if (entry.type === "message" && entry.message.role === "toolResult" && entry.message.usage) {
				addUsage(totals, entry.message.usage);
			} else if (
				(entry.type === "branch_summary" || entry.type === "compaction") &&
				entry.usage
			) {
				addUsage(totals, entry.usage);
			}
		}
		this.cachedKey = key;
		this.cachedStats = { totals, hitRate, entryCount };
		return this.cachedStats;
	}

	render(width: number): string[] {
		const ctx = this.getCtx();
		const theme = this.theme;
		if (!ctx || !theme) return [];

		const { totals, hitRate } = this.computeStats();

		// Line 1: cwd (+ branch)
		let pwd = formatCwdForFooter(ctx.cwd, process.env.HOME || process.env.USERPROFILE);
		const branch = this.footerData.getGitBranch();
		if (branch) pwd = `${pwd} (${branch})`;

		// Line 2: stats left + model right
		const statsParts: string[] = [];
		if (totals.input) statsParts.push(`↑${formatTokens(totals.input)}`);
		if (totals.output) statsParts.push(`↓${formatTokens(totals.output)}`);
		if (totals.cacheRead) statsParts.push(`R${formatTokens(totals.cacheRead)}`);
		if (totals.cacheWrite) statsParts.push(`W${formatTokens(totals.cacheWrite)}`);
		if ((totals.cacheRead > 0 || totals.cacheWrite > 0) && hitRate !== undefined) {
			statsParts.push(`CH${hitRate.toFixed(1)}%`);
		}
		if (totals.cost) statsParts.push(`$${totals.cost.toFixed(3)}`);

		// Context: tokens / window (percent)
		const usage = ctx.getContextUsage();
		const contextWindow = usage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
		const percentValue = usage?.percent ?? 0;
		const percentStr = usage?.percent != null ? usage.percent.toFixed(1) : "?";
		let contextDisplay: string;
		if (usage?.percent == null) {
			contextDisplay = `?/${formatTokens(contextWindow)}`;
		} else {
			contextDisplay = `${formatTokens(usage.tokens ?? 0)}/${formatTokens(contextWindow)} (${percentStr}%)`;
		}
		if (percentValue > 90) contextDisplay = theme.fg("error", contextDisplay);
		else if (percentValue > 70) contextDisplay = theme.fg("warning", contextDisplay);
		statsParts.push(contextDisplay);

		let statsLeft = statsParts.join(" ");
		let statsLeftWidth = visibleWidth(statsLeft);
		if (statsLeftWidth > width) {
			statsLeft = truncateToWidth(statsLeft, width, "...");
			statsLeftWidth = visibleWidth(statsLeft);
		}

		// Right side: (provider) model • thinking
		let rightSide = ctx.model?.id || "no-model";
		if (ctx.model?.reasoning) {
			const level = ctx.thinkingLevel || "off";
			rightSide = level === "off" ? `${rightSide} • thinking off` : `${rightSide} • ${level}`;
		}
		if (this.footerData.getAvailableProviderCount() > 1 && ctx.model) {
			rightSide = `(${ctx.model.provider}) ${rightSide}`;
			if (statsLeftWidth + 2 + visibleWidth(rightSide) > width) {
				rightSide = ctx.model.id || "no-model";
			}
		}

		const rightSideWidth = visibleWidth(rightSide);
		const minPadding = 2;
		let statsLine: string;
		if (statsLeftWidth + minPadding + rightSideWidth <= width) {
			statsLine = statsLeft + " ".repeat(width - statsLeftWidth - rightSideWidth) + rightSide;
		} else {
			const availableForRight = width - statsLeftWidth - minPadding;
			if (availableForRight > 0) {
				const truncatedRight = truncateToWidth(rightSide, availableForRight, "");
				statsLine =
					statsLeft +
					" ".repeat(Math.max(0, width - statsLeftWidth - visibleWidth(truncatedRight))) +
					truncatedRight;
			} else {
				statsLine = statsLeft;
			}
		}

		const lines = [
			truncateToWidth(theme.fg("dim", pwd), width, theme.fg("dim", "...")),
			theme.fg("dim", statsLine),
		];

		// Line 3: extension statuses
		const statuses = this.footerData.getExtensionStatuses();
		if (statuses.size > 0) {
			const statusLine = Array.from(statuses.entries())
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([, text]) => String(text).replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim())
				.join(" ");
			lines.push(truncateToWidth(statusLine, width, theme.fg("dim", "...")));
		}

		return lines;
	}

	private theme: Theme | undefined;
	setTheme(theme: Theme): void {
		this.theme = theme;
	}
}

export default function (pi: ExtensionAPI) {
	const applyFooter = (_event: unknown, ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		let component: ContextFooterComponent | undefined;
		ctx.ui.setFooter((tui, theme, footerData) => {
			component ??= new ContextFooterComponent(() => ctx, footerData as FooterData);
			component.setTheme(theme as Theme);
			return component;
		});
	};

	pi.on("session_start", applyFooter);
	// /reload и горячая перезагрузка тоже переключают футер
	pi.on("before_agent_start", applyFooter);

	pi.registerCommand("footer", {
		description: "Переключить кастомный футер (токены + процент) вкл/выкл",
		handler: async (_args, ctx) => {
			// Простейший переключатель: команда выводит статус; выкл — через setFooter(undefined)
			ctx.ui.notify(
				"Кастомный футер активен. Чтобы вернуть встроенный — раскомментируйте setFooter в context-footer.ts.",
				"info",
			);
		},
	});
}