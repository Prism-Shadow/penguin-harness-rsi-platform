import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Everything this plugin carries, declared for the plugin library. Data only: the class has no
 * body and the package no entry point; `build` writes this literal into `ifaces.json`.
 */
@Component({
  contributes: {
    "PluginLibraryModule.cards": [
      {
        id: "fusion-gate-rsi-toolkit.card",
        title: "Fusion-Gate RSI Toolkit",
        titleZh: "Fusion-Gate 自进化工具包",
        descriptionZh:
          "Fusion-Gate RSI 工具包：基于接受规则的指令进化——提出候选指令，每个候选作为完整的 Case × runs 矩阵测量，由统计接受门（对 incumbent 的配对符号翻转精确置换检验、由每个 fixture 的试验离散度得出的噪声带、以及阻止任何 fixture 退化的记录锚点）决定保留或回滚。除非候选自己证明更强，否则保留 incumbent；这里从不使用 argmax 选择。自成一体：自行创建 Target 的指令槽、自行评测每个单元、写入评估中心的记分板。",
        shortDescription: "Fusion-Gate RSI Toolkit: an acceptance gate selects, not argmax.",
        shortDescriptionZh: "Fusion-Gate RSI 工具包：由接受门而非 argmax 做选择。",
        category: "rsi",
        icon: "icon.svg",
        quickStart: {
          prompt:
            "Use the `fusion-gate-rsi-toolkit` Skill to run its gate-sanity demo: decide three synthetic score matrices (a clearly better candidate, a pure-noise candidate, and a record-eroding candidate) through the acceptance gate and report the three verdicts — keep, inconclusive, anchor_violation.",
          promptZh:
            "使用 `fusion-gate-rsi-toolkit` 技能运行它自带的 gate-sanity 演示：让接受门判定三个合成分数矩阵（明显更强的候选、纯噪声候选、侵蚀记录的候选），报告三个判定——keep、inconclusive、anchor_violation。",
          skills: ["fusion-gate-rsi-toolkit"],
        },
        references: ["https://pypi.org/project/fusion-harness/"],
      },
    ],
    "PluginLibraryModule.skills": [
      {
        id: "fusion-gate-rsi-toolkit.skill.fusion-gate-rsi-toolkit",
        name: "fusion-gate-rsi-toolkit",
        path: "skills/fusion-gate-rsi-toolkit",
      },
    ],
  },
})
export class FusionGateRsiToolkitPlugin {}

export default { modules: [FusionGateRsiToolkitPlugin] } satisfies Plugin;
