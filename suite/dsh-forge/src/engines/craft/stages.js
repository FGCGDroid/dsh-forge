/**
 * Craft pipeline aligned with FORGE 2.0 §5:
 * Requirements → Mode Selection → Study → Evidence Capture → Spec → Plan →
 * G1–G5 Gate → Build → Check → Review → Deliver.
 *
 * Pure/read-only: evaluates disk facts supplied by the caller, never writes.
 */

import { validateRequirements } from './requirements.js'
import { validatePlan } from './plan.js'
import { validateSpec } from './spec.js'

export const STAGES = Object.freeze([
  { id: 'requirements', title: '需求理解', engine: 'craft_requirements',
    produces: '结构化需求（goal/scope/inputs/outputs/environment/acceptance/open_questions）' },
  { id: 'mode', title: '模式选择（Clean Room / Deep Authorized）', engine: 'craft_mode',
    produces: 'craft.json.mode 与模式审计（深度模式需 authorize + reason）' },
  { id: 'study', title: '研究观测（Study）', engine: 'craft_explore',
    produces: 'capture/ 观测素材' },
  { id: 'capture', title: '证据捕获（Evidence Capture）', engine: 'craft_evidence',
    produces: 'investigation/evidence.jsonl（来源/时间/环境/限制/状态）' },
  { id: 'spec', title: '规格（Spec）', engine: 'craft_spec',
    produces: 'spec.md（十节且每节非空，引用可追踪证据）' },
  { id: 'plan', title: '计划（Plan）', engine: 'craft_plan',
    produces: 'plan.steps（九字段 + 无环 + 单步 ≤5 文件）' },
  { id: 'gates', title: 'G1–G5 门禁', engine: 'craft_gate',
    produces: 'craft_gate 结论（模式/规格/证据/边界/可检查性）' },
  { id: 'build', title: '构建（Build）', engine: 'craft_edit',
    produces: 'app/ 源码（改动范围须与 ticket 一致）' },
  { id: 'check', title: '检查（Check）', engine: 'craft_test',
    produces: '白名单测试结论' },
  { id: 'review', title: '评审（Review）', engine: 'craft_review',
    produces: '八问评审结论' },
  { id: 'deliver', title: '交付（Deliver）', engine: 'craft_checkpoint / report',
    produces: '检查点、交付报告与证据/许可证清单' },
])

const blocker = (reason, remedy) => ({ reason, remedy })
const modes = new Set(['clean-room', 'deep'])

export function evaluatePipeline(input = {}) {
  const facts = input.facts ?? {}
  const stages = []
  const status = Object.create(null)
  const push = (id, computed, blockers = [], notes = []) => {
    status[id] = computed
    stages.push({ id, computed, blockers, notes })
  }

  if (input.requirements === undefined || input.requirements === null) {
    push('requirements', 'blocked', [blocker('没有结构化需求单',
      '调用 craft_requirements 生成并校验需求，再把结果传进来（或写入 craft.json.requirements）')])
  } else {
    const verdict = validateRequirements(input.requirements)
    if (verdict.canProceed) push('requirements', 'done')
    else if (verdict.status === 'needs_clarification') {
      push('requirements', 'blocked', [blocker('需求还有未澄清的歧义', `先问用户：${verdict.blockers.join('；')}`)])
    } else {
      push('requirements', 'blocked', [blocker(`需求不合格：${verdict.errors.slice(0, 3).join('；')}`,
        '补齐缺失字段后重新校验')])
    }
  }

  if (modes.has(facts.craftMode)) {
    push('mode', 'done', [], [`mode=${facts.craftMode}`])
  } else {
    push('mode', 'blocked', [blocker('模式未锁定：必须先选择 clean-room 或 deep',
      '调用 craft_mode action=lock；deep 还需要 authorize:true 与 reason')])
  }

  const captures = Number.isFinite(facts.captures) ? facts.captures : 0
  if (captures > 0) push('study', 'done', [], [`capture ${captures} 个`])
  else push('study', 'blocked', [blocker('capture/ 为空', '先用 craft_explore 观察目标并把截图/文本/布局/状态写入 capture/')])

  const claims = Number.isFinite(facts.claims) ? facts.claims : 0
  const malformed = Array.isArray(facts.malformedEvidenceLines) ? facts.malformedEvidenceLines.length : 0
  if (claims > 0 && malformed === 0) push('capture', 'done', [], [`evidence ${claims} 条`])
  else if (malformed > 0) {
    push('capture', 'blocked', [blocker(`evidence.jsonl 有 ${malformed} 条无法解析/校验`,
      '修复或移除损坏证据，坏行不能当作通过')])
  } else {
    push('capture', 'blocked', [blocker('investigation/evidence.jsonl 没有记录',
      '把观测写入带来源/时间/环境/限制/状态的证据记录')])
  }

  if (typeof input.specText !== 'string' || input.specText.trim() === '') {
    push('spec', 'blocked', [blocker(facts.found?.spec === true ? 'spec.md 存在但没读到内容' : '没有 spec.md',
      '用 craft_spec action=template 生成骨架，补完后 action=validate')])
  } else {
    const verdict = validateSpec(input.specText)
    if (verdict.ok) push('spec', 'done')
    else push('spec', 'blocked', [blocker(`规格十节不全：缺 ${verdict.missing.length} 节、空 ${verdict.empty.length} 节`,
      '补齐后重新 validate（注释占位不算写）')])
  }

  if (input.plan === undefined || input.plan === null) {
    push('plan', 'blocked', [blocker('没有执行计划', '按 §31 拆步骤（每步九字段、单步输出 ≤5 个文件）后用 craft_plan 校验')])
  } else {
    const verdict = validatePlan(input.plan)
    if (verdict.ok) push('plan', 'done', [], verdict.warnings ?? [])
    else push('plan', 'blocked', [blocker(`计划不合格：${verdict.errors.slice(0, 3).join('；')}`,
      '修正依赖关系与字段后重新校验')])
  }

  if (input.gate === null || input.gate === undefined) {
    push('gates', 'blocked', [blocker('还没有 G1–G5 门禁结论', '用 craft_gate action=evaluate 读取磁盘事实评估门禁')])
  } else if (input.gate.passed === true) {
    push('gates', 'done', [], ['G1–G5 门禁通过'])
  } else {
    push('gates', 'blocked', [blocker(`G1–G5 门禁未通过：${(input.gate.failed ?? []).join(', ') || '见 craft_gate 输出'}`,
      '按 craft_gate 的 remedy 修正后重新评估')])
  }

  const appFiles = Number.isFinite(facts.appFiles) ? facts.appFiles : 0
  if (appFiles > 0) push('build', 'done', [], ['改动前先 craft_edit action=preflight（必须先有检查点）'])
  else push('build', 'ready', [], ['改动前先 craft_edit action=preflight（必须先有检查点）'])

  const testsOk = input.testsRun !== null && input.testsRun !== undefined && input.testsRun.ok === true
  if (!testsOk) push('check', 'blocked', [blocker('没有通过的测试结论', '用 craft_test action=run 跑白名单内命令')])
  else push('check', 'done', [], [input.testsRun.summary ?? 'tests passed'])

  const reviewDone = input.review !== null && input.review !== undefined
  if (!reviewDone) {
    push('review', 'ready', [blocker('还没做八问评审', '用 craft_review 传入 testsRun 与 scanFindings')])
  } else {
    const failed = Number.isFinite(input.review.counts?.fail) ? input.review.counts.fail : 0
    if (failed > 0) push('review', 'blocked', [blocker(`评审有 ${failed} 项失败`, '按评审结论修正后重跑测试与评审')])
    else push('review', 'done', [], [`unknown ${input.review.counts?.unknown ?? 0} 项需人工确认`])
  }

  push('deliver', 'done', [], ['交付报告与检查点由 craft_checkpoint/craft_report 生成；未验证项不得写成已确认'])

  let frontier = null
  for (const item of stages) {
    const definition = STAGES.find((stage) => stage.id === item.id)
    const title = definition?.title ?? item.id
    if (frontier !== null) {
      item.computed = 'blocked'
      item.blockers = [
        blocker(`需要先完成「${frontier.title}」`, '流水线不允许跳步：按 stages 顺序逐个推进'),
        ...item.blockers,
      ]
      continue
    }
    if (item.computed !== 'done') frontier = { id: item.id, title }
  }
  for (const item of stages) status[item.id] = item.computed

  const nextStage = STAGES.find((stage) => status[stage.id] !== 'done') ?? null
  const allDone = nextStage === null
  return {
    stages: STAGES.map((stage) => ({
      id: stage.id, title: stage.title, engine: stage.engine, produces: stage.produces,
      status: status[stage.id],
      blockers: stages.find((item) => item.id === stage.id)?.blockers ?? [],
      notes: stages.find((item) => item.id === stage.id)?.notes ?? [],
    })),
    next: nextStage === null ? null : { id: nextStage.id, title: nextStage.title, engine: nextStage.engine },
    allDone,
    counts: {
      done: Object.values(status).filter((value) => value === 'done').length,
      ready: Object.values(status).filter((value) => value === 'ready').length,
      blocked: Object.values(status).filter((value) => value === 'blocked').length,
    },
    note: allDone
      ? '十一个阶段全部完成。'
      : '这是**只读**评估：本模块不推进阶段、不改你的工程文件。按 next 给出的引擎继续。',
  }
}
