/**
 * 审计（规格 §6.1「保留足够审计信息以便复盘，同时避免记录秘密」+ §4.2）。
 *
 * 只追加、不修改。每条记录经过 §12.1 的字段规范与脱敏。
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { record } from '../logging/logger.js'

export const AUDIT_FILE = 'audit/audit.jsonl'

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''

/**
 * 追加一条审计事件。
 * @param {string} root 工程根目录
 * @param {{event: string, level?: string, component?: string, fields?: object, now?: number}} input
 */
export async function appendAudit(root, input = {}) {
  if (!nonEmpty(input.event)) {
    return { ok: false, error: 'event 不能为空（审计要能被检索）' }
  }
  const entry = record({
    level: input.level ?? 'INFO',
    component: input.component ?? 'security/audit',
    event: input.event,
    fields: input.fields,
    now: input.now,
  })
  const target = join(root, AUDIT_FILE)
  try {
    await mkdir(dirname(target), { recursive: true })
    await appendFile(target, `${JSON.stringify(entry)}\n`, 'utf8')
  } catch (error) {
    return { ok: false, error: `审计写入失败：${error instanceof Error ? error.message : String(error)}`, entry }
  }
  return { ok: true, path: target, entry }
}

/** 读全部审计（坏行单独计数，不吞掉） */
export async function readAudit(root) {
  let text
  try {
    text = await readFile(join(root, AUDIT_FILE), 'utf8')
  } catch {
    return { present: false, entries: [], malformed: 0 }
  }
  const entries = []
  let malformed = 0
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      entries.push(JSON.parse(line))
    } catch {
      malformed += 1
    }
  }
  return { present: true, entries, malformed }
}

/** 按事件名过滤（复盘用） */
export function filterByEvent(entries, event) {
  return entries.filter((entry) => entry.event === event)
}

/** 按决策过滤（复盘"哪些被拒绝"） */
export function filterByDecision(entries, decision) {
  return entries.filter((entry) => entry.decision === decision)
}
