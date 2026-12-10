/**
 * 已声明的适配器清单（规格 §7.3 首批适配器顺序）。
 *
 * 重要：这些清单**只声明能力与约束**，`status` 全部是 `not-implemented`。
 * 规格明确要求"适配器排序是建议，不代表当前仓库已具备相应接口"，
 * 所以本模块不提供任何 execute 实现，`execute` 字段恒为 null。
 */

export const DECLARED_ADAPTERS = Object.freeze([
  {
    id: 'jadx',
    name: 'JADX',
    version: '1.5.x',
    capabilities: ['READ', 'EXECUTE'],
    permissions: ['READ'],
    inputs: { type: 'object', required: ['apk_path'] },
    outputs: { type: 'object', properties: { sources_dir: { type: 'string' } } },
    timeouts: { execute_ms: 600000 },
    license: 'Apache-2.0',
    source: 'https://github.com/skylot/jadx',
    order: 1,
    status: 'not-implemented',
    execute: null,
    note: '需要 JDK 与 jadx CLI；未实现调用层，当前只登记能力。',
  },
  {
    id: 'ghidra',
    name: 'Ghidra',
    version: '11.x',
    capabilities: ['READ', 'EXECUTE'],
    permissions: ['READ'],
    inputs: { type: 'object', required: ['binary_path'] },
    outputs: { type: 'object', properties: { project_dir: { type: 'string' } } },
    timeouts: { execute_ms: 1800000 },
    license: 'Apache-2.0',
    source: 'https://github.com/NationalSecurityAgency/ghidra',
    order: 2,
    status: 'not-implemented',
    execute: null,
    note: '需要 JDK 与 headless analyzer；未实现。',
  },
  {
    id: 'adb',
    name: 'Android Debug Bridge',
    version: 'platform-tools',
    capabilities: ['READ', 'EXECUTE', 'NETWORK'],
    permissions: ['READ', 'EXECUTE'],
    inputs: { type: 'object', required: ['serial'] },
    outputs: { type: 'object', properties: { package: { type: 'string' } } },
    timeouts: { execute_ms: 120000 },
    license: 'Apache-2.0',
    source: 'https://developer.android.com/tools/adb',
    order: 3,
    status: 'not-implemented',
    execute: null,
    note: '设备交互属于受控动态分析，需要显式授权后才会设计；当前不实现。',
  },
  {
    id: 'frida',
    name: 'Frida',
    version: '16.x',
    capabilities: ['READ', 'EXECUTE', 'SYSTEM'],
    permissions: ['READ'],
    inputs: { type: 'object', required: ['pid', 'script'] },
    outputs: { type: 'object', properties: { messages: { type: 'array' } } },
    timeouts: { execute_ms: 300000 },
    license: 'wxWindows/LGPL',
    source: 'https://github.com/frida/frida',
    order: 4,
    status: 'not-implemented',
    execute: null,
    note: '运行时插桩风险最高，规格要求作为独立受控模块；当前不实现。',
  },
  {
    id: 'playwright',
    name: 'Playwright',
    version: '1.x',
    capabilities: ['READ', 'EXECUTE', 'NETWORK'],
    permissions: ['READ', 'NETWORK'],
    inputs: { type: 'object', required: ['url'] },
    outputs: { type: 'object', properties: { screenshots: { type: 'array' } } },
    timeouts: { execute_ms: 180000 },
    license: 'Apache-2.0',
    source: 'https://github.com/microsoft/playwright',
    order: 5,
    status: 'not-implemented',
    execute: null,
    note: '对应 CRAFT-F-005（P1）；无浏览器管线，未实现。',
  },
])

/** 校验所有声明都有 status 且为 not-implemented（防止有人偷偷改成"已实现"） */
export function auditDeclared() {
  const problems = []
  for (const adapter of DECLARED_ADAPTERS) {
    if (adapter.status !== 'not-implemented') problems.push(`${adapter.id}: status 必须为 not-implemented，实际 ${adapter.status}`)
    if (adapter.execute !== null) problems.push(`${adapter.id}: 不得提供 execute 实现`)
  }
  return { ok: problems.length === 0, problems }
}
