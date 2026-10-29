/* ============================================================
 * ArkWork — 运行环境简报（v0.48.3 · D236 · F3 / W1）
 * 设计文档 docs/versions/v0.48.3/00-release-goal.md §三 F3
 *
 * 提示词平台感知的单一事实源：模型此前不知道自己在哪个 OS 上，
 * 在 Windows 照发 ls/cat/grep（全被 cmd 回「不是内部或外部命令」），
 * 在错误重试里烧轮次（D236）。本纯函数生成一段「运行环境」文本，
 * 由 prompt/sections.ts 注入 system（两端都注入——mac 如实写 darwin
 * 属于信息增强而非行为变更）。
 *
 * 纯函数（platform 参数可注入）保证 mac 单测可密闭断言 win32 / darwin
 * 两种文案，无需真机。
 * ============================================================ */

/**
 * 生成「运行环境」简报文本（OS / shell 形态 / 路径分隔符 / 命令等价提示）。
 * @param platform 可注入平台（默认 process.platform；测试注入 'win32'/'darwin'）
 * @returns 简报文本；无法识别的平台返回 null（sections 层静默跳过）
 */
export function platformBrief(platform: NodeJS.Platform = process.platform): string | null {
  if (platform === 'win32') {
    return (
      '## 运行环境\n' +
      '当前操作系统：**Windows**；shell 为 `cmd /c`；路径分隔符为 `\\`（如 `src\\main\\x.ts`，也接受 `src/main/x.ts`）。\n' +
      '注意 Unix 命令不可用。常用等价：`ls`→`dir`、`cat`→`type`、`grep`→`findstr`、`which`→`where`、' +
      '`pwd`→`cd`（无参）、`env`→`set`。' +
      '读文件内容请直接用 file-reader 工具，不要用 shell。'
    )
  }
  if (platform === 'darwin') {
    return (
      '## 运行环境\n' +
      '当前操作系统：**macOS**；shell 为 `sh -c`；路径分隔符为 `/`（如 `src/main/x.ts`）。'
    )
  }
  if (platform === 'linux') {
    return (
      '## 运行环境\n' +
      '当前操作系统：**Linux**；shell 为 `sh -c`；路径分隔符为 `/`（如 `src/main/x.ts`）。'
    )
  }
  return null
}
