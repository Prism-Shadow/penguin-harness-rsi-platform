/**
 * What an optimization tells the user (PRFC-0061), in English and Chinese: the scores on the
 * held-back cases, or that no better version was found, and what changed in the Agent. It is whole,
 * so the optimizer, which has not seen the held-back cases, has nothing to add about them. A score from the practice cases appears
 * only where nothing could be held back, and says so itself.
 */
import type { OptimizationRecord } from "../api.js";
import { MIN_UNITS } from "./accept.js";

const points = (value: number) => value.toFixed(1);
/** At least 1: no lead is ever beyond chance. */
const inHundred = (luck: number) => Math.max(1, Math.round(luck * 100));

/** The changes that led to the version the Agent is at now. */
function changesOf(r: OptimizationRecord, zh: boolean): string[] {
  const last = r.steps.map((step) => step.version).lastIndexOf(r.version);
  const made = r.steps.slice(0, last + 1).filter((step) => step.kept);
  if (made.length === 0) return [];
  return [
    zh ? "Agent 的改动：" : "What changed in the Agent:",
    ...made.map((step) => {
      if (step.kind === "change") return `- ${step.change}`;
      return zh
        ? "- 写入了练习案例与它们的正确答案。"
        : "- The practice cases and their right answers were written into it.";
    }),
  ];
}

export function reportOf(r: OptimizationRecord, language: "en" | "zh"): string {
  const zh = language === "zh";
  const lines: string[] = [];
  const { result, startVersion: from, version: to } = r;
  const units = result?.units ?? 0;
  if (r.outcome === "better" && result !== undefined) {
    lines.push(
      zh
        ? `留出案例上的得分：之前 ${points(result.before)}，现在 ${points(result.after)}（满分 100）。`
        : `Score on the held-back cases: ${points(result.before)} before, ${points(result.after)} after (of 100).`,
      zh
        ? `留出的 ${r.heldBack.length} 个案例共 ${units} 个答案，优化时没有用过；新旧版本各测了 ${r.runs} 遍。这样的领先，100 次里约有 ${inHundred(result.luck)} 次只是运气。`
        : `The ${r.heldBack.length} held-back cases hold ${units} answers that were not used for the changes; the old and the new version each did them ${r.runs === 1 ? "once" : `${r.runs} times`}. A lead like this comes by luck in about ${inHundred(result.luck)} of 100 tries.`,
      zh
        ? `遇到新案例时，提升通常比留出案例上的得分显示的小。`
        : `New cases usually gain less than the held-back score says.`,
      zh
        ? `Agent 现在是版本 ${to}（原为 ${from}）。`
        : `The Agent is now at version ${to} (it was ${from}).`,
      ...changesOf(r, zh),
    );
  } else if (r.outcome === "unchecked" && result !== undefined) {
    lines.push(
      zh
        ? `案例太少，无法检验是否真的变好：留不出 10 个答案作验收。`
        : `Too few cases to check whether it is really better: 10 answers could not be held back.`,
      zh
        ? `下面的分数来自它练习过的案例，说明不了它遇到新案例会怎样：之前 ${points(result.before)}，现在 ${points(result.after)}（满分 100）。`
        : `This score comes from the cases it practised on and says little about new ones: ${points(result.before)} before, ${points(result.after)} after (of 100).`,
      zh
        ? `Agent 现在是版本 ${to}（原为 ${from}）。约 20 个案例起才能检验。`
        : `The Agent is now at version ${to} (it was ${from}). About 20 cases make a check possible.`,
      ...changesOf(r, zh),
    );
  } else {
    lines.push(
      zh
        ? `没有找到更好的版本。Agent 保持不变，仍是版本 ${from}。`
        : `No better version found. The Agent is unchanged, at version ${from}.`,
    );
    if (result !== undefined && units < MIN_UNITS) {
      lines.push(
        zh
          ? `留出的案例只有 ${units} 个答案可比，少于 ${MIN_UNITS} 个，无法检验。`
          : `The held-back cases gave only ${units} answers to compare; fewer than ${MIN_UNITS} decide nothing.`,
      );
    } else if (result !== undefined) {
      lines.push(
        zh
          ? `最接近的一版在留出案例上得 ${points(result.after)}，原版本 ${points(result.before)}：没有更高，或领先太小、可能只是运气。`
          : `The closest one scored ${points(result.after)} on the held-back cases, the present one ${points(result.before)}: not higher, or a lead that may well be luck.`,
      );
    }
  }
  if (r.lookups !== undefined) {
    const { repeated, wrong } = r.lookups;
    lines.push(
      zh
        ? `Agent 有 ${repeated} 次测试翻看了 Benchmark 的答案，已作废重测${wrong > 0 ? `；另有 ${wrong} 次重测后仍然翻看，按答错计` : ""}。`
        : `The Agent opened the Benchmark's answers in ${repeated} test ${repeated === 1 ? "run" : "runs"}, which ${repeated === 1 ? "was" : "were"} thrown away and made again${wrong > 0 ? `; ${wrong} more did so even then and ${wrong === 1 ? "counts" : "count"} as wrong` : ""}.`,
    );
  }
  if (r.ended === "cut_short") {
    const disk = r.stoppedBy === "disk";
    lines.push(
      zh
        ? `这次优化${disk ? "因磁盘剩余空间不足 1 GB，" : ""}没有做完就停下了，以上是停下时的结果。`
        : `The run stopped before it was finished${disk ? ", with less than 1 GB free on the disk" : ""}; this is where it stood.`,
    );
  }
  return lines.join("\n");
}
