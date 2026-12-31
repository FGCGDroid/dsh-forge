/**
 * 路径边界（规格 §6.4：用规范化后的真实路径做边界校验，考虑符号链接与竞态）。
 *
 * 本模块提供判定函数；**不代替 OS 权限**。规格 §6.1 要求隔离由 OS/容器提供，
 * 这里只是让上层能在动手前拒绝明显越界的路径。
 */

import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'

/** 规范化成真实路径（解析符号链接）；目标不存在时解析最近的已存在祖先，防止父级链接逃逸 */
export function realPath(path, base = process.cwd()) {
  const absolute = isAbsolute(path) ? path : resolve(base, path)
  try {
    return realpathSync(absolute)
  } catch (error) {
    if (error?.code !== 'ENOENT') return absolute
    let cursor = absolute
    const suffix = []
    for (let depth = 0; depth < 64; depth++) {
      const parent = dirname(cursor)
      if (parent === cursor) return absolute
      suffix.unshift(basename(cursor))
      cursor = parent
      try {
        return resolve(realpathSync(cursor), ...suffix)
      } catch (ancestorError) {
        if (ancestorError?.code !== 'ENOENT') return absolute
      }
    }
    return absolute
  }
}

/**
 * target 是否在 root 内（root 本身不算）。
 * @returns {{ok: boolean, resolved?: string, reason?: string}}
 */
export function withinRoot(root, target) {
  const rootReal = realPath(root)
  const targetReal = realPath(target, rootReal)
  const rel = relative(rootReal, targetReal)

  if (rel === '') return { ok: false, resolved: targetReal, reason: '目标就是根目录本身' }
  if (rel.startsWith('..') || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return { ok: false, resolved: targetReal, reason: `越界：${targetReal} 不在 ${rootReal} 内` }
  }
  return { ok: true, resolved: targetReal }
}

/**
 * 多根白名单判定（例如同时允许 build 目录与 reports 目录）。
 * @param {string[]} roots
 * @param {string} target
 */
export function withinAnyRoot(roots, target) {
  const reasons = []
  for (const root of roots) {
    const verdict = withinRoot(root, target)
    if (verdict.ok) return { ok: true, resolved: verdict.resolved, root }
    reasons.push(verdict.reason)
  }
  return { ok: false, reason: reasons.join('；') }
}
