window.__ModuleLoader__.load({
  id: '@local/rea-workbench',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'rea-workbench'
    const PANEL_ID = 'rea-workbench'
    const API = '/rea-workbench/api'
    const UPLOAD_API = '/rea-workbench/upload'

    const zh = {
      nav: 'REA 工作台',
      title: 'REA 逆向分析工作台',
      subtitle: '打开二进制，审阅函数、字符串与调用关系，一键产出报告',
      target: '分析目标',
      pathPlaceholder: '输入路径、文件名，或把文件拖入分析区',
      browse: '浏览',
      localFile: '本地文件',
      open: '打开目标',
      opening: '正在打开…',
      close: '关闭目标',
      closing: '正在关闭…',
      format: '格式',
      provider: '提供器',
      architecture: '架构',
      entryPoint: '入口地址',
      advanced: '高级选项',
      hideAdvanced: '收起高级选项',
      auto: '自动',
      statusOpen: '已打开',
      statusClosed: '未打开目标',
      refresh: '刷新',
      retry: '重试',
      overview: '概览',
      functions: '函数',
      strings: '字符串',
      data: '数据',
      graph: '调用图',
      report: '报告',
      log: '活动',
      formatCard: '格式',
      architectureCard: '架构',
      proceduresCard: '函数',
      stringsCard: '字符串',
      segmentsCard: '段',
      imageBaseCard: '镜像基址',
      documentCard: 'REA 文档',
      shaCard: 'SHA-256',
      providerCard: '分析提供器',
      quickActions: '快捷动作',
      viewFunctions: '浏览函数',
      searchStrings: '搜索字符串',
      openGraph: '查看调用图',
      makeReport: '生成报告',
      segments: '内存段',
      name: '名称',
      start: '起始',
      end: '结束',
      length: '长度',
      permissions: '权限',
      emptyOverview: '先打开一个目标，概览会显示在这里。',
      searchFunctions: '按名称或地址搜索函数',
      searchStringsPlaceholder: '搜索字符串内容',
      searchNames: '搜索符号名称',
      literal: '字面量',
      regex: '正则',
      search: '搜索',
      loading: '加载中…',
      noFunctions: '没有匹配的函数。',
      noStrings: '没有匹配的字符串。',
      noNames: '没有匹配的符号。',
      address: '地址',
      type: '类型',
      external: '外部',
      local: '本地',
      thunk: 'thunk',
      total: '总计',
      prev: '上一页',
      next: '下一页',
      selectFunction: '从左侧选择一个函数查看反编译、汇编和引用。',
      detail: '函数详情',
      pseudocode: '伪代码',
      assembly: '汇编',
      cfg: 'CFG 控制流图',
      cfgHint: '按基本块后继关系自动布局；只画函数内边。',
      cfgEmpty: '这个函数没有返回基本块信息（提供器可能不支持 CFG）。',
      cfgBlocks: '基本块',
      cfgEdges: '边',
      cfgLoading: '正在取 CFG…',
      exportDossier: '导出档案',
      dossierTitle: '函数档案',
      proxyTab: '抓包',
      proxyTitle: '本机抓包代理',
      proxyStart: '启动代理',
      proxyStop: '停止代理',
      proxyCapture: '读取抓包',
      proxyPort: '端口',
      proxyCA: 'CA 证书',
      proxyHint: '只监听 127.0.0.1；需手动把客户端 HTTP 代理指到本机端口，并只在自己的设备上信任 CA。',
      proxyNotInstalled: '未安装 mitmproxy：先执行 pip install mitmproxy。',
      proxyNeedCreative: '启动代理需要先在工作台开启创造模式。',
      proxyRunning: '代理运行中',
      proxyStopped: '代理未运行',
      proxyNoFlows: '还没有抓到流量；让客户端走代理后再点“读取抓包”。',
      proxyStopFirst: '先停止代理，HAR 会在 mitmdump 退出时写完，再读取。',
      proxyResult: '抓包结果',
      info: '信息',
      refs: '引用',
      copy: '复制',
      copied: '已复制',
      signature: '签名',
      size: '大小',
      blocks: '基本块',
      body: '函数体',
      callers: '调用者',
      callees: '被调用者',
      xrefs: '交叉引用',
      noRefs: '没有可用的引用。',
      decompileEmpty: '该函数没有可反编译的函数体。',
      truncated: '内容过长，已截断显示。',
      encoding: '编码',
      value: '值',
      stringDetail: '字符串详情',
      noSelection: '尚未选择条目。',
      segmentsTab: '段',
      namesTab: '符号',
      allNames: '全部符号',
      bytesTab: '字节',
      byteAddress: '地址',
      byteLength: '读取长度',
      read: '读取',
      hexDump: '十六进制',
      ascii: 'ASCII',
      searchBytes: '字节搜索',
      pattern: '模式',
      mask: '掩码',
      startAddress: '起始地址',
      endAddress: '结束地址',
      noResults: '没有结果。',
      graphAddress: '起始函数或地址',
      direction: '方向',
      forward: '向下（callees）',
      backward: '向上（callers）',
      build: '生成调用图',
      noGraph: '还没有调用图。',
      nodes: '节点',
      edges: '边',
      clickNode: '点击节点可打开函数详情。',
      graphHint: '调用图只包含 REA 已解析的直接调用；间接调用与未解析目标仍是未知。',
      notes: '分析备注',
      notesPlaceholder: '记录假设、关键发现、待验证项…',
      includeFunctions: '包含函数清单',
      includeStrings: '包含字符串清单',
      generate: '生成 Markdown 报告',
      generating: '正在生成…',
      download: '下载 .md',
      reportEmpty: '点击“生成 Markdown 报告”后在这里预览。',
      exportEvidence: '导出 REA 证据包',
      evidencePath: '证据包保存路径（绝对路径）',
      overwrite: '允许覆盖',
      export: '导出',
      exported: '已导出',
      time: '时间',
      operation: '操作',
      duration: '耗时',
      result: '结果',
      error: '错误',
      clear: '清空',
      logEmpty: '还没有活动记录。',
      chooseFile: '选择目标文件',
      up: '上一级',
      emptyDir: '此目录为空。',
      useThisFile: '使用此文件',
      cancel: '取消',
      browserError: '无法读取目录',
      networkError: '请求失败',
      invalidJson: '服务返回了无效 JSON',
      noTarget: '尚未打开分析目标',
      noTargetHint: '直接拖入文件，或输入相对路径/文件名，也可以使用“浏览”选择本地文件。REA 会启动分析提供器并建立会话。',
      openHint: '相对路径会依次在当前目标目录、工作区、当前目录、HOME 和 PATH 中查找；支持 PE、ELF、Mach-O、APK、IPA、ASAR、原始二进制等。大型目标首次分析可能需要更久。',
      dropTitle: '松开鼠标，开始分析',
      dropHint: '也可以点击“本地文件”选择；浏览器会先把文件复制到临时目录再交给 REA。',
      uploading: '正在上传',
      pathRequired: '请输入路径、文件名，或拖入文件。',
      targetOpened: '目标已打开',
      statusLine: '会话',
      closeConfirm: '关闭当前目标会丢弃 REA 会话中的临时分析数据。继续？',
      path: '路径',
      file: '文件',
      dir: '目录',
      bytes: '字节',
      // 创造模式
      creative: '创造模式',
      creativeOn: '创造模式',
      creativeSubtitle: '全部 REA 能力已解锁 · 写操作需逐次确认',
      creativeTitle: '开启“创造模式”？',
      creativeIntro: '创造模式会解锁 REA 的全部工具，包括：',
      creativeRisk1: '写操作：重命名函数、写注释、书签、导入证据包',
      creativeRisk2: '系统操作：启动调试器/浏览器/进程、安装或卸载设备应用、向磁盘写出文件',
      creativeRisk3: '这些操作可能改变分析数据库、目标设备或本机文件，且无法自动撤销',
      creativeFooter: '只读工具随时可用。开启后，每个写操作或系统操作仍会单独弹出确认。建议只在副本或实验环境中使用。',
      creativeEnable: '开启创造模式',
      creativeDisable: '退出创造模式',
      creativeRequired: '该工具需要先开启创造模式。',
      creativeConfirmTitle: '确认执行有副作用的操作',
      creativeConfirmBody: '创造模式已开启，你正在执行一个会改变目标或宿主状态的操作。',
      rollbackHint: '此操作可能无法撤销。',
      confirmRun: '确认执行',
      riskRead: '只读',
      riskWrite: '写入',
      riskSystem: '系统',
      riskReadHint: '只读取分析结果，不改变目标。',
      riskWriteHint: '会修改 REA 分析数据库（名称、注释、书签、证据）。',
      riskSystemHint: '会启动外部进程、访问设备或写入文件。',
      palette: '物品栏',
      paletteHint: '这里列出 REA 的全部工具；点开任意工具，填参数即可运行。',
      toolSearch: '搜索工具名或说明…',
      allCategories: '全部',
      cat_target: '目标',
      cat_function: '函数',
      cat_string: '字符串',
      cat_graph: '调用图',
      cat_annotate: '注解',
      cat_platform: '格式',
      cat_runtime: '运行时',
      cat_device: '设备',
      cat_web: 'Web',
      cat_evidence: '证据',
      cat_other: '其他',
      noTools: '没有匹配的工具。',
      selectTool: '从左侧选择一个工具开始。',
      toolParams: '参数',
      noParams: '该工具不需要参数。',
      formMode: '表单',
      jsonMode: 'JSON',
      runTool: '运行工具',
      running: '正在运行…',
      toolResult: '结果',
      rawResult: '原始文本',
      limitations: '限制',
      toolEmptyResult: '工具没有返回内容。',
      schemaUnavailable: '读不到该工具的参数 schema，请改用 JSON 模式。',
      complexField: '复杂参数，请在 JSON 模式中编辑。',
      requiredMark: '必填',
      favorite: '收藏',
      unfavorite: '取消收藏',
      favorites: '收藏',
      recent: '最近',
      invalidArgs: '参数不是合法 JSON。',
      argsMustBeObject: '参数必须是 JSON 对象。',
      copyJson: '复制 JSON',
      closeTool: '关闭',
      toolsNeedTarget: '部分工具需要先打开目标；未打开时可能直接返回错误。',
      goEnableCreative: '去开启',
      creativeOnHint: '创造模式开启中',
      toolDetail: '工具详情',
      noSchema: '没有参数定义',
      catalogFallback: '未检测到已连接的 REA 工具，当前显示内置目录；请确认 REA MCP 已连接。',
      authorization: '授权范围',
      authNone: '未声明',
      authActive: '已声明',
      authExpired: '已过期',
      authTitle: '授权范围声明（补丁用）',
      authIntro: '只对你有权修改的软件做补丁/授权测试。这是范围记录与审计，不是法律证明；未声明时补丁流程只会停在分析层面。',
      authProduct: '产品 / 项目名称',
      authVersion: '版本（可选）',
      authBasis: '权利基础',
      authBasisOwn: '自有产品',
      authBasisOpenSource: '开源项目',
      authBasisLicense: '书面授权',
      authReference: '授权编号 / 链接（书面授权必填）',
      authScope: '允许的修改范围（可选）',
      authExpires: '到期时间（可选，YYYY-MM-DD）',
      authDeclare: '保存声明',
      authRevoke: '撤销声明',
      authInvalid: '请填写产品名称；书面授权需填授权编号。',
      authHint: '未声明时，补丁流程会停在“分析/说明”层面。',
      containerNote: '这是容器目标（APK/ZIP/…），原生函数/字符串视图不适用。APK 请到“物品栏”用 inspect_android_package / decode_android_resources / search_android_classes；要分析内部 .so，先解包再单独打开它。',
      containerList: '容器清单',
      containerEntries: '条目',
      containerFiles: '文件',
      containerEmpty: '容器为空或无法读取条目。',
      containerEntryError: '条目翻页失败（仍可用 Android/平台工具）：',
      evidenceTab: '证据',
      ledgerTool: '工具',
      ledgerEvidence: '证据 ID',
      ledgerLimits: '限制',
      ledgerUnknowns: '未解项',
      ledgerEmpty: '还没有证据记录；跑几次分析后再回来。',
      viewEvidence: '查看父证据',
      evidenceViewTitle: '父证据视图',
      readiness: '就绪诊断',
      readinessTitle: 'REA 就绪诊断',
      closeDialog: '关闭',
      analysisTab: '分析',
      recipes: '分析配方',
      recipeTriage: '快速分诊',
      recipeNetwork: '网络行为',
      recipePersistence: '持久化',
      recipeLicense: '授权机制',
      recipeAntidebug: '反调试',
      diffFunctions: '函数对比',
      diffLeft: '左侧函数',
      diffRight: '右侧函数',
      diffRun: '对比',
      batchAnalyze: '批量分析',
      batchCount: '数量',
      batchRun: '批量分析函数',
      annotatePlan: '批量改名计划',
      annotatePrefix: '命名前缀',
      annotateMake: '生成计划',
      annotateApply: '应用计划',
      annotateHint: '应用是写操作：需要创造模式并逐次确认。',
      unknowns: '未解问题',
      unknownQuestion: '问题描述',
      unknownSeverity: '严重级别',
      unknownDomain: '领域',
      unknownAdd: '登记',
      unknownEmpty: '暂无未解问题。',
      running: '执行中…',
      recipeResult: '配方结果',
      diffResult: '函数对比',
      batchResult: '批量分析结果',
      applyResult: '改名结果',
      creativeNeeded: '需要先开启创造模式。',
      planEmpty: '还没有计划。',
      reportTemplate: '报告模板',
      tplDefault: '标准',
      tplVuln: '漏洞评估',
      tplLicense: '授权机制',
      tplFeature: '功能追踪',
      tplDiff: '版本差异',
      tplMalware: '恶意样本',
      jumpPlaceholder: '跳转到地址/函数（0x…）',
      jump: '跳转',
      recent: '最近目标',
      recentEmpty: '暂无历史目标。',
      exportMermaid: '导出 Mermaid',
      copied: '已复制',
      containerAll: '全部',
      containerExec: '可执行/库',
      containerCopyPath: '复制路径',
      deepCoverage: '深度覆盖',
      deepScan: '扫描下一批',
      deepAnalyzed: '已分析',
      deepRemaining: '未分析',
      deepDone: '本地函数已全部扫描',
      deepStart: '开始深度扫描',
    }

    const en = {
      nav: 'REA Workbench',
      title: 'REA reverse-engineering workbench',
      subtitle: 'Open a binary, review functions, strings and call relations, then export a report',
      target: 'Target',
      pathPlaceholder: 'Enter a path or file name, or drop a file into the workspace',
      browse: 'Browse',
      localFile: 'Local file',
      open: 'Open target',
      opening: 'Opening…',
      close: 'Close target',
      closing: 'Closing…',
      format: 'Format',
      provider: 'Provider',
      architecture: 'Architecture',
      entryPoint: 'Entry point',
      advanced: 'Advanced',
      hideAdvanced: 'Hide advanced',
      auto: 'Auto',
      statusOpen: 'Open',
      statusClosed: 'No target',
      refresh: 'Refresh',
      retry: 'Retry',
      overview: 'Overview',
      functions: 'Functions',
      strings: 'Strings',
      data: 'Data',
      graph: 'Call graph',
      report: 'Report',
      log: 'Activity',
      formatCard: 'Format',
      architectureCard: 'Architecture',
      proceduresCard: 'Functions',
      stringsCard: 'Strings',
      segmentsCard: 'Segments',
      imageBaseCard: 'Image base',
      documentCard: 'REA document',
      shaCard: 'SHA-256',
      providerCard: 'Analysis provider',
      quickActions: 'Quick actions',
      viewFunctions: 'Browse functions',
      searchStrings: 'Search strings',
      openGraph: 'View call graph',
      makeReport: 'Generate report',
      segments: 'Memory segments',
      name: 'Name',
      start: 'Start',
      end: 'End',
      length: 'Length',
      permissions: 'Permissions',
      emptyOverview: 'Open a target to see its overview here.',
      searchFunctions: 'Search functions by name or address',
      searchStringsPlaceholder: 'Search string contents',
      searchNames: 'Search symbol names',
      literal: 'Literal',
      regex: 'Regex',
      search: 'Search',
      loading: 'Loading…',
      noFunctions: 'No matching functions.',
      noStrings: 'No matching strings.',
      noNames: 'No matching symbols.',
      address: 'Address',
      type: 'Type',
      external: 'External',
      local: 'Local',
      thunk: 'thunk',
      total: 'Total',
      prev: 'Previous',
      next: 'Next',
      selectFunction: 'Select a function to inspect pseudocode, assembly and references.',
      detail: 'Function detail',
      pseudocode: 'Pseudocode',
      assembly: 'Assembly',
      cfg: 'CFG',
      cfgHint: 'Auto-laid out from basic-block successors; only in-function edges.',
      cfgEmpty: 'No basic blocks were returned (provider may not support CFG).',
      cfgBlocks: 'Blocks',
      cfgEdges: 'Edges',
      cfgLoading: 'Loading CFG…',
      exportDossier: 'Export dossier',
      dossierTitle: 'Function dossier',
      proxyTab: 'Capture',
      proxyTitle: 'Local capture proxy',
      proxyStart: 'Start proxy',
      proxyStop: 'Stop proxy',
      proxyCapture: 'Read capture',
      proxyPort: 'Port',
      proxyCA: 'CA certificate',
      proxyHint: 'Listens on 127.0.0.1 only. Point your own client HTTP proxy at this port and trust the CA only on your own device.',
      proxyNotInstalled: 'mitmproxy is not installed: run pip install mitmproxy first.',
      proxyNeedCreative: 'Start the proxy after enabling creative mode in the workbench.',
      proxyRunning: 'Proxy running',
      proxyStopped: 'Proxy stopped',
      proxyNoFlows: 'No flows yet. Send client traffic through the proxy, then read the capture.',
      proxyStopFirst: 'Stop the proxy first; mitmdump writes the HAR on exit, then read it.',
      proxyResult: 'Capture result',
      info: 'Info',
      refs: 'References',
      copy: 'Copy',
      copied: 'Copied',
      signature: 'Signature',
      size: 'Size',
      blocks: 'Basic blocks',
      body: 'Body',
      callers: 'Callers',
      callees: 'Callees',
      xrefs: 'Cross references',
      noRefs: 'No references available.',
      decompileEmpty: 'This function has no analyzable body.',
      truncated: 'Content is long and was truncated.',
      encoding: 'Encoding',
      value: 'Value',
      stringDetail: 'String detail',
      noSelection: 'Nothing selected.',
      segmentsTab: 'Segments',
      namesTab: 'Symbols',
      allNames: 'All symbols',
      bytesTab: 'Bytes',
      byteAddress: 'Address',
      byteLength: 'Length',
      read: 'Read',
      hexDump: 'Hex',
      ascii: 'ASCII',
      searchBytes: 'Byte search',
      pattern: 'Pattern',
      mask: 'Mask',
      startAddress: 'Start address',
      endAddress: 'End address',
      noResults: 'No results.',
      graphAddress: 'Start function or address',
      direction: 'Direction',
      forward: 'Down (callees)',
      backward: 'Up (callers)',
      build: 'Build call graph',
      noGraph: 'No call graph yet.',
      nodes: 'Nodes',
      edges: 'Edges',
      clickNode: 'Click a node to open its function detail.',
      graphHint: 'The graph contains resolved direct calls only; indirect and unresolved targets remain unknown.',
      notes: 'Analyst notes',
      notesPlaceholder: 'Record assumptions, key findings and open questions…',
      includeFunctions: 'Include function inventory',
      includeStrings: 'Include string inventory',
      generate: 'Generate Markdown report',
      generating: 'Generating…',
      download: 'Download .md',
      reportEmpty: 'Generate a report to preview it here.',
      exportEvidence: 'Export REA evidence bundle',
      evidencePath: 'Destination path (absolute)',
      overwrite: 'Allow overwrite',
      export: 'Export',
      exported: 'Exported',
      time: 'Time',
      operation: 'Operation',
      duration: 'Duration',
      result: 'Result',
      error: 'Error',
      clear: 'Clear',
      logEmpty: 'No activity recorded yet.',
      chooseFile: 'Choose a target file',
      up: 'Up',
      emptyDir: 'This directory is empty.',
      useThisFile: 'Use this file',
      cancel: 'Cancel',
      browserError: 'Could not read the directory',
      networkError: 'Request failed',
      invalidJson: 'The service returned invalid JSON',
      noTarget: 'No analysis target is open',
      noTargetHint: 'Drop a file here, enter a relative path or file name, or use Browse. REA starts an analysis provider and opens a session.',
      openHint: 'Relative paths are resolved against the current target directory, the workspace, the process directory, HOME and PATH. PE, ELF, Mach-O, APK, IPA, ASAR, raw binaries and more are supported; the first analysis of a large target can take a while.',
      dropTitle: 'Drop to start analysis',
      dropHint: 'You can also use Local file; the browser copies the file to a temporary directory before REA opens it.',
      uploading: 'Uploading',
      pathRequired: 'Enter a path or file name, or drop a file.',
      targetOpened: 'Target opened',
      statusLine: 'Session',
      closeConfirm: 'Closing the target discards temporary analysis data held by the REA session. Continue?',
      path: 'Path',
      file: 'File',
      dir: 'Directory',
      bytes: 'bytes',
      // Creative mode
      creative: 'Creative mode',
      creativeOn: 'Creative mode',
      creativeSubtitle: 'Every REA capability is unlocked · side effects need a confirmation',
      creativeTitle: 'Enable creative mode?',
      creativeIntro: 'Creative mode unlocks every REA tool, including:',
      creativeRisk1: 'Write operations: rename functions, comments, bookmarks, evidence imports',
      creativeRisk2: 'System operations: start debuggers/browsers/processes, install or remove device apps, write files to disk',
      creativeRisk3: 'They can change the analysis database, the target device or local files, and cannot be undone automatically',
      creativeFooter: 'Read-only tools stay available. While creative mode is on, every write or system action still asks for its own confirmation. Prefer a copy or a lab environment.',
      creativeEnable: 'Enable creative mode',
      creativeDisable: 'Leave creative mode',
      creativeRequired: 'Enable creative mode before using this tool.',
      creativeConfirmTitle: 'Confirm a side-effecting action',
      creativeConfirmBody: 'Creative mode is on and you are about to change the target or the host state.',
      rollbackHint: 'This action may not be reversible.',
      confirmRun: 'Run anyway',
      riskRead: 'read',
      riskWrite: 'write',
      riskSystem: 'system',
      riskReadHint: 'Reads analysis results only; the target is unchanged.',
      riskWriteHint: 'Modifies the REA analysis database (names, comments, bookmarks, evidence).',
      riskSystemHint: 'Starts external processes, touches devices, or writes files.',
      palette: 'Toolbox',
      paletteHint: 'Every REA tool is listed here; open one, fill in its parameters and run it.',
      toolSearch: 'Search tools by name or description…',
      allCategories: 'All',
      cat_target: 'Target',
      cat_function: 'Functions',
      cat_string: 'Strings',
      cat_graph: 'Graph',
      cat_annotate: 'Annotations',
      cat_platform: 'Formats',
      cat_runtime: 'Runtime',
      cat_device: 'Devices',
      cat_web: 'Web',
      cat_evidence: 'Evidence',
      cat_other: 'Other',
      noTools: 'No matching tool.',
      selectTool: 'Pick a tool on the left to begin.',
      toolParams: 'Parameters',
      noParams: 'This tool takes no parameters.',
      formMode: 'Form',
      jsonMode: 'JSON',
      runTool: 'Run tool',
      running: 'Running…',
      toolResult: 'Result',
      rawResult: 'Raw text',
      limitations: 'Limitations',
      toolEmptyResult: 'The tool returned no content.',
      schemaUnavailable: 'Parameter schema is unavailable; switch to JSON mode.',
      complexField: 'Complex parameter — edit it in JSON mode.',
      requiredMark: 'required',
      favorite: 'Favorite',
      unfavorite: 'Remove favorite',
      favorites: 'Favorites',
      recent: 'Recent',
      invalidArgs: 'The parameters are not valid JSON.',
      argsMustBeObject: 'The parameters must be a JSON object.',
      copyJson: 'Copy JSON',
      closeTool: 'Close',
      toolsNeedTarget: 'Some tools need an open target and will fail without one.',
      goEnableCreative: 'Enable',
      creativeOnHint: 'Creative mode is on',
      toolDetail: 'Tool detail',
      noSchema: 'No parameter definition',
      catalogFallback: 'No connected REA tool was detected; showing the built-in catalog. Check that the REA MCP server is connected.',
      authorization: 'License scope',
      authNone: 'Not declared',
      authActive: 'Declared',
      authExpired: 'Expired',
      authTitle: 'License scope declaration (for patching)',
      authIntro: 'Patch or license-test only software you have the right to modify. This is a scope record and audit trail, not legal proof; without it the patching flow stops at analysis.',
      authProduct: 'Product / project name',
      authVersion: 'Version (optional)',
      authBasis: 'Basis',
      authBasisOwn: 'Own product',
      authBasisOpenSource: 'Open source',
      authBasisLicense: 'Written license',
      authReference: 'License id / URL (required for written license)',
      authScope: 'Allowed modification scope (optional)',
      authExpires: 'Expiry (optional, YYYY-MM-DD)',
      authDeclare: 'Save declaration',
      authRevoke: 'Revoke declaration',
      authInvalid: 'Enter a product name; a written license needs its reference.',
      authHint: 'Without a declaration the patching flow stops at analysis.',
      containerNote: 'This is a container target (APK/ZIP/…); native function and string views do not apply. For APK use the toolbox tools inspect_android_package / decode_android_resources / search_android_classes; to analyze an embedded .so, extract it and open it separately.',
      containerList: 'Container inventory',
      containerEntries: 'Entries',
      containerFiles: 'Files',
      containerEmpty: 'The container is empty or its entries cannot be read.',
      containerEntryError: 'Entry paging failed (Android/platform tools still work):',
      evidenceTab: 'Evidence',
      ledgerTool: 'Tool',
      ledgerEvidence: 'Evidence ID',
      ledgerLimits: 'Limits',
      ledgerUnknowns: 'Unknowns',
      ledgerEmpty: 'No evidence yet; run a few analyses and come back.',
      viewEvidence: 'View parent evidence',
      evidenceViewTitle: 'Parent evidence view',
      readiness: 'Readiness',
      readinessTitle: 'REA readiness',
      closeDialog: 'Close',
      analysisTab: 'Analysis',
      recipes: 'Recipes',
      recipeTriage: 'Quick triage',
      recipeNetwork: 'Network behavior',
      recipePersistence: 'Persistence',
      recipeLicense: 'Licensing',
      recipeAntidebug: 'Anti-debug',
      diffFunctions: 'Function diff',
      diffLeft: 'Left function',
      diffRight: 'Right function',
      diffRun: 'Compare',
      batchAnalyze: 'Batch analysis',
      batchCount: 'Count',
      batchRun: 'Analyze functions',
      annotatePlan: 'Batch rename plan',
      annotatePrefix: 'Name prefix',
      annotateMake: 'Build plan',
      annotateApply: 'Apply plan',
      annotateHint: 'Applying is a write: creative mode and per-action confirmation are required.',
      unknowns: 'Unknowns',
      unknownQuestion: 'Question',
      unknownSeverity: 'Severity',
      unknownDomain: 'Domain',
      unknownAdd: 'Record',
      unknownEmpty: 'No unresolved questions.',
      running: 'Running…',
      recipeResult: 'Recipe result',
      diffResult: 'Function diff',
      batchResult: 'Batch analysis',
      applyResult: 'Rename result',
      creativeNeeded: 'Enable creative mode first.',
      planEmpty: 'No plan yet.',
      reportTemplate: 'Report template',
      tplDefault: 'Standard',
      tplVuln: 'Vulnerability',
      tplLicense: 'Licensing',
      tplFeature: 'Feature trace',
      tplDiff: 'Version diff',
      tplMalware: 'Malware',
      jumpPlaceholder: 'Jump to address/function (0x…)',
      jump: 'Go',
      recent: 'Recent targets',
      recentEmpty: 'No recent targets.',
      exportMermaid: 'Export Mermaid',
      copied: 'Copied',
      containerAll: 'All',
      containerExec: 'Executables/libraries',
      containerCopyPath: 'Copy path',
      deepCoverage: 'Deep coverage',
      deepScan: 'Scan next batch',
      deepAnalyzed: 'Analyzed',
      deepRemaining: 'Remaining',
      deepDone: 'All local functions scanned',
      deepStart: 'Start deep scan',
    }

    const CSS = `
.rea-root{position:relative;box-sizing:border-box;height:100%;min-height:0;display:flex;flex-direction:column;padding-top:calc(28px + var(--dsh-frame-top-clearance,0px));background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:13px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
.rea-root *{box-sizing:border-box}
.rea-header{display:flex;align-items:flex-start;gap:12px;padding:16px 18px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base)}
.rea-logo{flex:none;width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);border:1px solid var(--dsw-alias-border-l1)}
.rea-headtext{min-width:0;flex:1}
.rea-title{margin:0;font-size:16px;line-height:1.3;font-weight:650;letter-spacing:.1px}
.rea-sub{margin:2px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.rea-headactions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;flex:none;max-width:64%}
.rea-jump{display:flex;align-items:center;gap:4px;flex:0 1 320px;margin-left:auto}
.rea-jump .rea-input{min-width:190px}
.rea-targetbar{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;padding:10px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.rea-grow{flex:1 1 340px;min-width:220px}
.rea-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.rea-label{font-size:11px;color:var(--dsw-alias-label-secondary);text-transform:uppercase;letter-spacing:.35px}
.rea-input,.rea-select,.rea-textarea{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:7px;padding:7px 9px;font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;outline:none}
.rea-textarea{font-family:inherit;resize:vertical;min-height:78px}
.rea-input:focus,.rea-select:focus,.rea-textarea:focus{border-color:var(--dsw-alias-brand-primary)}
.rea-select{font-family:inherit;padding-right:24px}
.rea-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:7px;padding:7px 11px;font:12px/1.2 inherit;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,opacity .12s}
.rea-btn:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay)}
.rea-btn:disabled{opacity:.45;cursor:default}
.rea-btn.primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-weight:600}
.rea-btn.primary:hover{opacity:.9;background:var(--dsw-alias-brand-primary)}
.rea-btn.ghost{background:transparent}
.rea-btn.small{padding:4px 7px;font-size:11px;border-radius:6px}
.rea-btn.danger{color:var(--dsw-alias-state-error-primary)}
.rea-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rea-pill .dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.rea-pill.on .dot{background:var(--dsw-alias-state-success-primary)}
.rea-pill.busy .dot{background:var(--dsw-alias-state-warn-primary)}
.rea-tabs{display:flex;align-items:center;gap:2px;padding:0 12px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);overflow-x:auto}
.rea-tab{position:relative;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:9px 10px 8px;font:12px/1.2 inherit;cursor:pointer;white-space:nowrap;border-bottom:2px solid transparent}
.rea-tab:hover{color:var(--dsw-alias-label-primary)}
.rea-tab.active{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary);font-weight:600}
.rea-tab .count{margin-left:5px;font-size:10px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border-radius:999px;padding:1px 5px}
.rea-body{flex:1;min-height:0;overflow:auto;padding:14px 18px 22px}
.rea-banner{display:flex;align-items:flex-start;gap:8px;margin:0 18px 0;padding:8px 10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-layer-1);font-size:12px}
.rea-banner .rea-grow{flex:1}
.rea-empty{max-width:720px;margin:26px auto;padding:22px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.rea-empty h3{margin:0 0 6px;font-size:15px}
.rea-empty p{margin:0 0 8px;color:var(--dsw-alias-label-secondary);font-size:12px}
.rea-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:14px}
.rea-card{border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:10px 11px;min-width:0}
.rea-card .k{font-size:10px;text-transform:uppercase;letter-spacing:.4px;color:var(--dsw-alias-label-secondary);margin-bottom:3px}
.rea-card .v{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.rea-card .v.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;font-weight:500}
.rea-section{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);margin-bottom:12px;overflow:hidden}
.rea-section-head{display:flex;align-items:center;gap:8px;padding:8px 11px;border-bottom:1px solid var(--dsw-alias-border-l1);font-weight:600;font-size:12px}
.rea-section-head .rea-grow{flex:1}
.rea-section-body{padding:10px 11px}
.rea-actions{display:flex;flex-wrap:wrap;gap:6px}
.rea-table{width:100%;border-collapse:collapse;font-size:12px}
.rea-table th{text-align:left;font-weight:600;color:var(--dsw-alias-label-secondary);font-size:10px;text-transform:uppercase;letter-spacing:.35px;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l1);position:sticky;top:0;background:var(--dsw-alias-bg-layer-1);z-index:1}
.rea-table td{padding:5px 8px;border-bottom:1px solid var(--dsw-alias-border-l1);vertical-align:top}
.rea-table tr:last-child td{border-bottom:0}
.rea-table tr:hover td{background:var(--dsw-alias-bg-layer-2)}
.rea-table .mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px}
.rea-table .ellipsis{max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rea-split{display:grid;grid-template-columns:minmax(250px,34%) minmax(0,1fr);gap:12px;height:100%;min-height:0}
@media(max-width:860px){.rea-split{grid-template-columns:1fr}}
.rea-panel{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);min-height:0;display:flex;flex-direction:column;overflow:hidden}
.rea-panel-head{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);font-weight:600;font-size:12px}
.rea-panel-head .rea-grow{flex:1}
.rea-panel-body{flex:1;min-height:0;overflow:auto;padding:8px}
.rea-list{display:flex;flex-direction:column;gap:1px}
.rea-list-item{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary);padding:6px 7px;border-radius:6px;cursor:pointer;text-align:left;font:12px/1.3 inherit}
.rea-list-item:hover{background:var(--dsw-alias-bg-layer-2)}
.rea-list-item.active{background:var(--dsw-alias-bg-layer-2);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary)}
.rea-list-item .addr{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;color:var(--dsw-alias-label-secondary);flex:none}
.rea-list-item .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rea-list-item .tag{font-size:9px;padding:1px 4px;border-radius:4px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);flex:none}
.rea-subtabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:0 8px;background:var(--dsw-alias-bg-layer-1);overflow-x:auto}
.rea-subtab{border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:7px 8px;font:11px/1.2 inherit;cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}
.rea-subtab.active{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary);font-weight:600}
.rea-code{margin:0;padding:10px 12px;font:11.5px/1.55 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;white-space:pre;overflow:auto;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border-radius:0 0 9px 9px;min-height:120px}
.rea-code.wrap{white-space:pre-wrap;overflow-wrap:anywhere}
.rea-meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:6px 10px;padding:2px}
.rea-meta .row{min-width:0}
.rea-meta .k{font-size:10px;text-transform:uppercase;color:var(--dsw-alias-label-secondary);letter-spacing:.3px}
.rea-meta .v{font-size:12px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rea-toolbar{display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px;margin-bottom:8px}
.rea-toolbar .rea-field{min-width:120px}
.rea-toolbar .wide{flex:1 1 240px}
.rea-pager{display:flex;align-items:center;gap:8px;padding:6px 2px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.rea-pager .rea-grow{flex:1}
.rea-hex{font:11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre;overflow:auto;padding:8px 10px;background:var(--dsw-alias-bg-base);border-radius:8px}
.rea-hex .off{color:var(--dsw-alias-label-secondary)}
.rea-note{color:var(--dsw-alias-label-secondary);font-size:11px;margin:4px 0 10px}
.rea-cfg{padding:8px}
.rea-cfg-head{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary);padding:2px 4px 8px}
.rea-cfg-canvas{overflow:auto;max-height:54vh;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base)}
.rea-cfg svg{display:block;min-width:100%}
.rea-cfg-edge{fill:none;stroke:var(--dsw-alias-border-l2);stroke-width:1.2;color:var(--dsw-alias-border-l2)}
.rea-cfg-edge.back{stroke-dasharray:4 3}
.rea-cfg-node rect{fill:var(--dsw-alias-bg-base);stroke:var(--dsw-alias-border-l2);stroke-width:1.1}
.rea-cfg-node text.addr{font:11px ui-monospace,SFMono-Regular,Consolas,monospace;fill:var(--dsw-alias-label-primary)}
.rea-cfg-node text.meta{font:10px ui-monospace,SFMono-Regular,Consolas,monospace;fill:var(--dsw-alias-label-secondary)}
.rea-graph{display:flex;gap:10px;align-items:flex-start;overflow:auto;padding-bottom:10px}
.rea-graph-level{min-width:180px;flex:0 0 auto;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.rea-graph-level h4{margin:0;padding:6px 8px;font-size:10px;text-transform:uppercase;letter-spacing:.4px;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1)}
.rea-graph-level .nodes{padding:6px;display:flex;flex-direction:column;gap:4px;max-height:520px;overflow:auto}
.rea-graph-node{display:flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);border-radius:5px;padding:4px 6px;font:10px/1.3 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left}
.rea-graph-node:hover{border-color:var(--dsw-alias-brand-primary)}
.rea-graph-node .calls{margin-left:auto;color:var(--dsw-alias-label-secondary)}
.rea-report-actions{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.rea-log{font-size:11px}
.rea-log td{white-space:nowrap}
.rea-log .err{color:var(--dsw-alias-state-error-primary)}
.rea-modal-mask{position:fixed;inset:0;background:var(--dsw-alias-bg-overlay);display:flex;align-items:center;justify-content:center;z-index:900;padding:24px}
.rea-modal{width:min(760px,94vw);max-height:82vh;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);box-shadow:0 12px 40px rgba(0,0,0,.18);overflow:hidden}
.rea-modal-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);font-weight:600}
.rea-modal-body{flex:1;min-height:0;overflow:auto;padding:8px 12px}
.rea-modal-foot{display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1)}
.rea-modal-foot .rea-grow{flex:1}
.rea-browser-list{display:flex;flex-direction:column;gap:1px}
.rea-browser-row{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary);padding:6px 7px;border-radius:6px;cursor:pointer;text-align:left;font:12px/1.3 inherit}
.rea-browser-row:hover{background:var(--dsw-alias-bg-layer-2)}
.rea-browser-row.selected{background:var(--dsw-alias-bg-layer-2);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary)}
.rea-browser-row .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rea-browser-row .sz{color:var(--dsw-alias-label-secondary);font-size:10px}
.rea-drop{position:absolute;inset:10px;z-index:60;border:2px dashed var(--dsw-alias-brand-primary);border-radius:14px;background:var(--dsw-alias-bg-overlay);display:flex;align-items:center;justify-content:center;pointer-events:none}
.rea-drop-card{max-width:440px;padding:22px 26px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);text-align:center}
.rea-drop-card strong{display:block;font-size:15px;margin:8px 0 4px}
.rea-drop-card span{display:block;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55}
.rea-upload{display:flex;align-items:center;gap:8px;padding:6px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);font-size:11px;color:var(--dsw-alias-label-secondary)}
.rea-upload .rea-progress{flex:1;height:4px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;max-width:320px}
.rea-upload .rea-progress i{display:block;height:100%;background:var(--dsw-alias-brand-primary);transition:width .15s linear}
.rea-spin{width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;display:inline-block;animation:rea-spin .8s linear infinite}
@keyframes rea-spin{to{transform:rotate(360deg)}}
.rea-inline{display:inline-flex;align-items:center;gap:5px}
.rea-kbd{font:10px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;border:1px solid var(--dsw-alias-border-l1);border-radius:4px;padding:1px 4px;color:var(--dsw-alias-label-secondary)}
.rea-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.rea-muted{color:var(--dsw-alias-label-secondary)}
.rea-right{text-align:right}
.rea-nowrap{white-space:nowrap}
.rea-creative{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border-radius:999px;padding:4px 9px;font:11px/1.2 inherit;cursor:pointer;white-space:nowrap;transition:border-color .12s,color .12s,background .12s}
.rea-creative:hover{border-color:var(--dsw-alias-border-l2)}
.rea-creative:disabled{opacity:.5;cursor:default}
.rea-creative .track{position:relative;display:inline-block;width:24px;height:13px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base)}
.rea-creative .track b{position:absolute;top:2px;left:2px;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .16s ease,background .16s ease}
.rea-creative.on{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}
.rea-creative.on .track{border-color:var(--dsw-alias-brand-primary)}
.rea-creative.on .track b{transform:translateX(11px);background:var(--dsw-alias-brand-primary)}
.rea-root.creative{box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary)}
.rea-auth-pill{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border-radius:999px;padding:4px 9px;font:11px/1.2 inherit;cursor:pointer;white-space:nowrap}
.rea-auth-pill:hover{border-color:var(--dsw-alias-border-l2)}
.rea-auth-pill.on{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.rea-root.creative .rea-header{border-top:3px solid var(--dsw-alias-brand-primary);padding-top:13px}
.rea-creative-banner{display:flex;align-items:center;gap:8px;padding:6px 18px;font-size:11px;color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1);border-bottom:1px solid var(--dsw-alias-border-l1)}
.rea-creative-banner .rea-grow{flex:1}
.rea-tool-list{display:flex;flex-direction:column;gap:2px}
.rea-tool-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary);text-align:left;padding:7px 8px;border-radius:7px;cursor:pointer;font:12px/1.35 inherit}
.rea-tool-row:hover{background:var(--dsw-alias-bg-layer-2)}
.rea-tool-row.active{background:var(--dsw-alias-bg-layer-2);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary)}
.rea-tool-row .nm{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rea-tool-row .ds{grid-column:1/-1;color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.rea-risk{font-size:9px;padding:1px 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);white-space:nowrap;align-self:start;margin-top:1px}
.rea-risk.read{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.rea-risk.write{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.rea-risk.system{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.rea-chips{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px}
.rea-chip{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:3px 8px;font:11px/1.2 inherit;cursor:pointer;white-space:nowrap}
.rea-chip:hover{border-color:var(--dsw-alias-border-l2)}
.rea-chip.active{color:var(--dsw-alias-bg-base);background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.rea-runner-head{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.rea-runner-head .nm{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rea-runner-head .rea-grow{flex:1}
.rea-runner-body{flex:1;min-height:0;overflow:auto;padding:10px}
.rea-runner-desc{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.55;margin:0 0 10px}
.rea-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}
.rea-form .rea-field{min-width:0}
.rea-form .rea-field.full{grid-column:1/-1}
.rea-form .hint{font-size:10px;color:var(--dsw-alias-label-secondary);line-height:1.35}
.rea-required{color:var(--dsw-alias-state-error-primary);margin-left:3px}
.rea-runner-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:10px 0 4px}
.rea-result-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:2px 0 8px;border-bottom:1px solid var(--dsw-alias-border-l1);margin-bottom:8px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.rea-code.inline{max-height:46vh;border-radius:8px;border:1px solid var(--dsw-alias-border-l1)}
.rea-dialog{width:min(560px,92vw)}
.rea-dialog-body{padding:2px 2px 10px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.rea-dialog-body ul{margin:6px 0;padding-left:18px}
.rea-dialog-body li{margin:3px 0}
.rea-dialog-warn{color:var(--dsw-alias-state-warn-primary)}
.rea-dialog-args{margin-top:8px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);font:10.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;max-height:180px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.rea-empty-inline{padding:12px;color:var(--dsw-alias-label-secondary);font-size:12px}
.rea-star{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:4px;border-radius:6px;display:inline-flex}
.rea-star:hover{color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.rea-star.on{color:var(--dsw-alias-brand-primary)}
`

    function Icon(props) {
      const s = props.size || 16
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, props.children)
    }

    function SearchIcon(props) {
      return h(Icon, props, h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }), h('path', { d: 'm15.5 15.5 4 4' }))
    }
    function FolderIcon(props) {
      return h(Icon, props, h('path', { d: 'M3 7.5h6l2 2h10v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }), h('path', { d: 'M3 7.5V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1.5' }))
    }
    function FileIcon(props) {
      return h(Icon, props, h('path', { d: 'M6 3h8l4 4v14H6z' }), h('path', { d: 'M14 3v5h5' }))
    }
    function PlayIcon(props) {
      return h(Icon, props, h('path', { d: 'M8 5l11 7-11 7z' }))
    }
    function RefreshIcon(props) {
      return h(Icon, props, h('path', { d: 'M20 11a8 8 0 1 0-2.3 5.7' }), h('path', { d: 'M20 4v7h-7' }))
    }
    function CloseIcon(props) {
      return h(Icon, props, h('path', { d: 'M6 6l12 12M18 6 6 18' }))
    }
    function CopyIcon(props) {
      return h(Icon, props, h('rect', { x: 8, y: 8, width: 11, height: 12, rx: 1.5 }), h('path', { d: 'M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3' }))
    }
    function DownloadIcon(props) {
      return h(Icon, props, h('path', { d: 'M12 3v11' }), h('path', { d: 'm7.5 10 4.5 4.5L16.5 10' }), h('path', { d: 'M4 18v2h16v-2' }))
    }
    function WarningIcon(props) {
      return h(Icon, props, h('path', { d: 'M12 4 2.8 20h18.4z' }), h('path', { d: 'M12 9v4.5' }), h('circle', { cx: 12, cy: 17, r: .8, fill: 'currentColor', stroke: 'none' }))
    }
    function GraphIcon(props) {
      return h(Icon, props, h('circle', { cx: 6, cy: 6, r: 2.2 }), h('circle', { cx: 18, cy: 7, r: 2.2 }), h('circle', { cx: 11, cy: 18, r: 2.2 }), h('path', { d: 'M8.1 6.6 15.8 6.9M7.2 7.9l2.7 8M16.6 8.8l-3.8 6.8' }))
    }
    function CodeIcon(props) {
      return h(Icon, props, h('path', { d: 'm8 7-4 5 4 5M16 7l4 5-4 5M13 4l-2 16' }))
    }
    function DatabaseIcon(props) {
      return h(Icon, props, h('ellipse', { cx: 12, cy: 5.5, rx: 7, ry: 3 }), h('path', { d: 'M5 5.5v13c0 1.7 3.1 3 7 3s7-1.3 7-3v-13' }), h('path', { d: 'M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3' }))
    }
    function BracesIcon(props) {
      return h(Icon, props, h('path', { d: 'M8 3H6a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h2M16 3h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-2' }))
    }
    function ClockIcon(props) {
      return h(Icon, props, h('circle', { cx: 12, cy: 12, r: 8.5 }), h('path', { d: 'M12 7v5l3.5 2' }))
    }
    function ArrowUpIcon(props) {
      return h(Icon, props, h('path', { d: 'M12 19V5' }), h('path', { d: 'm6 11 6-6 6 6' }))
    }
    function CheckIcon(props) {
      return h(Icon, props, h('path', { d: 'm4.5 12.5 5 5 10-11' }))
    }
    function BoltIcon(props) {
      return h(Icon, props, h('path', { d: 'M13 2 4 14h6l-1 8 9-12h-6z' }))
    }
    function WrenchIcon(props) {
      return h(Icon, props, h('path', { d: 'M21 6.5a5 5 0 0 1-6.6 6.6L7 20.5a2.1 2.1 0 0 1-3-3l7.4-7.4A5 5 0 0 1 18 3.5l-3 3 1.5 1.5 3-3z' }))
    }
    function ShieldIcon(props) {
      return h(Icon, props, h('path', { d: 'M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6z' }))
    }
    function StarIcon(props) {
      const size = props.size || 14
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24',
        fill: props.filled ? 'currentColor' : 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z' }))
    }

    function Btn(props) {
      return h('button', {
        type: 'button',
        className: 'rea-btn' + (props.kind ? ' ' + props.kind : '') + (props.small ? ' small' : ''),
        onClick: props.onClick,
        disabled: props.disabled,
        title: props.title,
      }, props.icon ? props.icon : null, props.children)
    }

    function Field(props) {
      return h('label', { className: 'rea-field' + (props.className ? ' ' + props.className : '') },
        h('span', { className: 'rea-label' }, props.label),
        props.children)
    }

    function CopyButton({ t, text, small }) {
      const [done, setDone] = React.useState(false)
      const timer = React.useRef(null)
      React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
      return h('button', {
        type: 'button',
        className: 'rea-btn ghost' + (small ? ' small' : ''),
        title: t('copy'),
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(String(text ?? ''))
            setDone(true)
            if (timer.current) clearTimeout(timer.current)
            timer.current = setTimeout(() => setDone(false), 1200)
          } catch { /* 剪贴板不可用时保持静默 */ }
        },
      }, done ? h(CheckIcon, { size: 13 }) : h(CopyIcon, { size: 13 }), h('span', null, done ? t('copied') : t('copy')))
    }

    function jsonPretty(value) {
      try { return JSON.stringify(value, null, 2) } catch { return String(value) }
    }

    function zhSummary(value) {
      if (value === null || value === undefined) return '没有可显示的摘要。'
      if (typeof value !== 'object') return `结果：${String(value).slice(0, 400)}`
      const lines = []
      if (value.ok === false) lines.push(`执行失败：${value.error ?? '未知错误'}`)
      if (value.kind === 'summary') lines.push('这是父证据的摘要视图。')
      if (value.parent_operation) lines.push(`父证据操作：${value.parent_operation}。`)
      const overview = value.overview
      if (overview && typeof overview === 'object') {
        if (overview.container) {
          lines.push(`容器目标：${overview.format ?? '—'}；条目 ${overview.entry_count ?? '—'}，文件 ${overview.file_count ?? '—'}。`)
        } else {
          lines.push(`目标概览：格式 ${overview.format ?? '—'}；函数 ${overview.procedure_count ?? '—'}，字符串 ${overview.string_count ?? '—'}，段 ${overview.segment_count ?? '—'}。`)
        }
      }
      if (value.target && typeof value.target === 'object') {
        const sha = value.target.sha256 ? `（SHA-256 ${String(value.target.sha256).slice(0, 12)}…）` : ''
        lines.push(`目标：${value.target.path ?? '—'}${sha}`)
      }
      if (Array.isArray(value.rows)) {
        const okRows = value.rows.filter((row) => row && row.ok !== false)
        lines.push(`批量分析：共 ${value.rows.length} 个，成功 ${okRows.length} 个。`)
        for (const row of value.rows.slice(0, 3)) {
          lines.push(`- ${row.name ?? row.procedure ?? '?'}：大小 ${row.size ?? '—'}，块 ${row.blocks ?? '—'}，调用者 ${row.callers ?? '—'}，被调用者 ${row.callees ?? '—'}`)
        }
      }
      if (Array.isArray(value.keywords)) {
        lines.push(`配方「${value.label ?? value.id ?? ''}」命中：`)
        for (const group of value.keywords) {
          const hits = Array.isArray(group.hits) ? group.hits : []
          lines.push(`- 关键词 ${group.keyword}：${hits.length} 条${hits[0] ? `，例：${hits[0].value ?? ''}` : ''}`)
        }
      }
      const data = value.data
      if (data && typeof data === 'object') {
        if (typeof data.overall === 'string') {
          lines.push(`对比结论：${data.overall}${Array.isArray(data.differences) ? `，差异 ${data.differences.length} 项` : ''}。`)
        }
        if (Array.isArray(data.items)) lines.push(`列表结果：${data.items.length} 条。`)
        if (Array.isArray(data.unknowns)) lines.push(`未解问题：${data.unknowns.length} 条。`)
      }
      if (Array.isArray(value.items)) lines.push(`条目：${value.items.length} 条。`)
      if (Array.isArray(value.entries)) lines.push(`证据台账：${value.entries.length} 条。`)
      if (value.authorization) {
        lines.push(`授权范围：${value.authorization.product}（${value.authorization.basis}）${value.active === false ? '，已过期/未生效' : ''}`)
      }
      if (Array.isArray(value.candidates)) {
        lines.push(`分析引擎候选：${value.candidates.map((item) => `${item.provider}(${item.status})`).join('、')}`)
      }
      if (value.toolAvailability && typeof value.toolAvailability === 'object') {
        lines.push(`工具可用：${value.toolAvailability.availableOperations ?? '—'} / ${value.toolAvailability.totalOperations ?? '—'}；不可用组 ${value.toolAvailability.unavailableTotal ?? '—'}。`)
      }
      const limits = Array.isArray(value.limitations) ? value.limitations : []
      const zhLimits = Array.isArray(value.limitationsZh) ? value.limitationsZh : []
      if (limits.length > 0) {
        lines.push(`限制：${limits.length} 条${zhLimits.length > 0 ? '（中文节选）' : ''}。`)
        for (const item of zhLimits.slice(0, 3)) lines.push(`- ${item}`)
      }
      if (Array.isArray(value.unknowns) && value.unknowns.length > 0) {
        lines.push(`未解项：${value.unknowns.length} 条。`)
        for (const item of value.unknowns.slice(0, 3)) lines.push(`- ${item.id ? `${item.id} ` : ''}${item.question ?? ''}`)
      }
      if (lines.length === 0) {
        const keys = Object.keys(value).filter((key) => !['ok', 'op', 'limitations', 'limitationsZh', 'evidenceId'].includes(key)).slice(0, 10)
        lines.push(`结果字段：${keys.join('、') || '无'}。`)
      }
      return lines.join('\n')
    }

    function listOf(value) {
      if (Array.isArray(value)) return value
      if (value && Array.isArray(value.items)) return value.items
      if (value && Array.isArray(value.values)) return value.values
      if (value && Array.isArray(value.xrefs)) return value.xrefs
      if (value && Array.isArray(value.callers)) return value.callers
      if (value && Array.isArray(value.callees)) return value.callees
      return []
    }

    function hexDump(hex, baseAddress) {
      const clean = String(hex ?? '').replace(/[^0-9a-fA-F]/g, '')
      if (clean === '') return []
      const bytes = []
      for (let i = 0; i + 1 < clean.length; i += 2) bytes.push(Number.parseInt(clean.slice(i, i + 2), 16))
      let base = 0
      try { base = Number.parseInt(String(baseAddress ?? '0'), 16) } catch { base = 0 }
      if (!Number.isFinite(base)) base = 0
      const lines = []
      for (let offset = 0; offset < bytes.length; offset += 16) {
        const chunk = bytes.slice(offset, offset + 16)
        const hexPart = chunk.map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ')
        const ascii = chunk.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')
        const addr = (base + offset).toString(16).padStart(8, '0')
        lines.push({ addr, hexPart, ascii })
      }
      return lines
    }

    function formatBytes(n) {
      if (!Number.isFinite(Number(n))) return '—'
      const v = Number(n)
      if (v < 1024) return `${v} B`
      if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
      return `${(v / (1024 * 1024)).toFixed(1)} MB`
    }

    function permissionsText(segment) {
      if (!segment || typeof segment !== 'object') return ''
      const permissions = segment.permissions
      if (typeof permissions === 'string') return permissions
      if (Array.isArray(permissions)) return permissions.join('')
      const readable = segment.readable === true || (permissions && permissions.readable === true)
      const writable = segment.writable === true || (permissions && permissions.writable === true)
      const executable = segment.executable === true || (permissions && permissions.executable === true)
      return `${readable ? 'r' : '-'}${writable ? 'w' : '-'}${executable ? 'x' : '-'}`
    }

    function MarkdownBlock({ t, value, filename, onDownload }) {
      return h('div', { className: 'rea-panel' },
        h('div', { className: 'rea-panel-head' },
          h(CodeIcon, { size: 14 }),
          h('span', null, t('report')),
          h('span', { className: 'rea-grow' }),
          h(CopyButton, { t, text: value, small: true }),
          h(Btn, { small: true, icon: h(DownloadIcon, { size: 13 }), onClick: () => onDownload(filename, value) }, t('download'))),
        h('pre', { className: 'rea-code wrap', style: { minHeight: '360px', maxHeight: '62vh' } }, value))
    }

    function InfoModal({ t, title, loading, error, value, onClose }) {
      const [raw, setRaw] = React.useState(false)
      const text = value === undefined ? '' : (typeof value === 'string' ? value : jsonPretty(value))
      const summary = value === undefined || value === null ? '' : zhSummary(value)
      return h('div', {
        className: 'rea-modal-mask',
        onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: 'rea-modal rea-dialog', role: 'dialog', 'aria-modal': 'true', onMouseDown: (event) => event.stopPropagation() },
          h('div', { className: 'rea-modal-head' },
            h(ShieldIcon, { size: 15 }),
            h('span', null, title),
            h('span', { className: 'rea-grow' }),
            h('button', { type: 'button', className: 'rea-btn ghost small', onClick: onClose, title: t('closeDialog') }, h(CloseIcon, { size: 14 }))),
          h('div', { className: 'rea-modal-body' },
            loading
              ? h('div', { className: 'rea-muted' }, h('span', { className: 'rea-inline' }, h('span', { className: 'rea-spin' }), t('loading')))
              : error
                ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, error)
                : h('div', null,
                  h('pre', { className: 'rea-code', style: { maxHeight: '52vh', overflow: 'auto', whiteSpace: 'pre-wrap' } }, summary),
                  h('div', { className: 'rea-actions', style: { marginTop: '8px' } },
                    h(Btn, { small: true, onClick: () => setRaw((current) => !current) }, raw ? '收起原文' : '查看原文'),
                    h(CopyButton, { t, text: summary, small: true })),
                  raw
                    ? h('pre', { className: 'rea-code', style: { maxHeight: '46vh', overflow: 'auto', whiteSpace: 'pre-wrap', marginTop: '8px' } }, text.slice(0, 40000))
                    : null)),
          h('div', { className: 'rea-modal-foot' },
            h('span', { className: 'rea-grow' }),
            h(Btn, { small: true, onClick: onClose }, t('closeDialog')))))
    }

    function EvidenceTab({ t, ledger, onView, onRefresh }) {
      const entries = Array.isArray(ledger?.entries) ? ledger.entries : []
      return h('div', null,
        h('div', { className: 'rea-toolbar' },
          h('span', { className: 'rea-muted' }, `${entries.length} / ${ledger?.total ?? 0}`),
          h('span', { className: 'rea-grow' }),
          h(Btn, { small: true, icon: h(RefreshIcon, { size: 13 }), onClick: () => { void onRefresh() } }, t('refresh'))),
        entries.length === 0
          ? h('div', { className: 'rea-empty' }, h('p', null, t('ledgerEmpty')))
          : h('div', { className: 'rea-section', style: { marginTop: '8px' } },
            h('div', { className: 'rea-section-body', style: { padding: 0, maxHeight: '64vh', overflow: 'auto' } },
              h('table', { className: 'rea-table' },
                h('thead', null, h('tr', null,
                  h('th', null, t('time')),
                  h('th', { title: '工具：调用的 REA 工具名。' }, t('ledgerTool')),
                  h('th', { title: '证据编号：每条结论的出处编号。' }, t('ledgerEvidence')),
                  h('th', { className: 'rea-right', title: '限制：这次结果没有覆盖到的部分。' }, t('ledgerLimits')),
                  h('th', { className: 'rea-right', title: '未解问题：还没有证据回答的问题。' }, t('ledgerUnknowns')),
                  h('th', null, ''))),
                h('tbody', null, entries.map((entry, index) => h('tr', { key: index },
                  h('td', { className: 'mono' }, String(entry.at ?? '').replace('T', ' ').slice(0, 19)),
                  h('td', { className: 'mono' }, String(entry.tool ?? '').replace('mcp__rea__', '')),
                  h('td', { className: 'mono' }, entry.evidenceId
                    ? h('span', { className: 'rea-inline' },
                      h('span', { style: { fontSize: '10px' }, title: entry.evidenceId }, `${entry.evidenceId.slice(0, 16)}…`),
                      h(CopyButton, { t, text: entry.evidenceId, small: true }))
                    : '—'),
                  h('td', { className: 'rea-right' }, String(Array.isArray(entry.limitations) ? entry.limitations.length : 0)),
                  h('td', { className: 'rea-right' }, String(Array.isArray(entry.unknowns) ? entry.unknowns.length : 0)),
                  h('td', null, canExpandEvidence(entry)
                    ? h(Btn, { small: true, onClick: () => { void onView(entry.viewEvidenceId || entry.evidenceId) } }, t('viewEvidence'))
                    : null))))))))
    }

    function AnalysisTab({ t, api, run, status, creative, onConfirm }) {
      const [modal, setModal] = React.useState(null)
      const [left, setLeft] = React.useState('')
      const [right, setRight] = React.useState('')
      const [count, setCount] = React.useState(10)
      const [prefix, setPrefix] = React.useState('sub_')
      const [plan, setPlan] = React.useState(null)
      const [unknowns, setUnknowns] = React.useState(null)
      const [question, setQuestion] = React.useState('')
      const [severity, setSeverity] = React.useState('medium')
      const [domain, setDomain] = React.useState('general')
      const [busyKey, setBusyKey] = React.useState('')
      const [coverage, setCoverage] = React.useState(null)

      const show = (title, value) => setModal({ title, value })
      const exec = async (key, fn) => {
        setBusyKey(key)
        try {
          return await run(key, fn)
        } finally {
          setBusyKey('')
        }
      }

      const loadUnknowns = async () => {
        try {
          const data = await api('unknowns', { limit: 50 })
          setUnknowns(data)
        } catch {
          /* 错误由调用点展示 */
        }
      }

      React.useEffect(() => {
        if (status?.open) void loadUnknowns()
      }, [status?.open])

      const loadCoverage = async () => {
        try {
          const data = await api('coverage')
          setCoverage(data)
        } catch {
          /* 未打开目标时忽略 */
        }
      }

      React.useEffect(() => {
        if (status?.open) void loadCoverage()
      }, [status?.open])

      const deepScan = async () => {
        try {
          const data = await exec('deep_scan', () => api('deep_scan', { limit: 4 }))
          setCoverage({
            analyzed: data.analyzed,
            total: data.total,
            remaining: data.remaining,
            done: data.done,
          })
          show(t('deepCoverage'), data)
          await loadCoverage()
        } catch {
          /* run 已显示 */
        }
      }

      const runRecipe = async (id) => {
        try {
          const data = await exec(`recipe:${id}`, () => api('recipe', { id }))
          show(t('recipeResult'), data)
        } catch {
          /* run 已显示 */
        }
      }

      const runDiff = async () => {
        if (left.trim() === '' || right.trim() === '') return
        try {
          const data = await exec('diff_functions', () => api('diff_functions', { left: left.trim(), right: right.trim() }))
          show(t('diffResult'), data)
        } catch {
          /* run 已显示 */
        }
      }

      const runBatch = async () => {
        const size = Math.max(1, Math.min(12, Number(count) || 10))
        try {
          const page = await exec('procedures', () => api('procedures', { query: '', limit: size }))
          const procedures = (Array.isArray(page.items) ? page.items : []).map((item) => item.address).filter(Boolean)
          if (procedures.length === 0) return
          const data = await exec('analyze_batch', () => api('analyze_batch', { procedures }))
          show(t('batchResult'), data)
        } catch {
          /* run 已显示 */
        }
      }

      const makePlan = async () => {
        try {
          const data = await exec('annotate_plan', () => api('annotate_plan', {
            prefix,
            limit: Math.max(1, Math.min(100, Number(count) || 20)),
          }))
          setPlan(data)
        } catch {
          /* run 已显示 */
        }
      }

      const applyPlan = async () => {
        if (!plan || !Array.isArray(plan.items) || plan.items.length === 0) return
        if (!creative?.enabled) {
          show(t('applyResult'), { error: t('creativeNeeded') })
          return
        }
        const confirmed = await onConfirm({ tool: 'set_addresses_names', risk: 'write', args: { count: plan.items.length } })
        if (!confirmed) return
        try {
          const data = await exec('annotate_apply', () => api('annotate_apply', { items: plan.items, confirm: true }))
          show(t('applyResult'), data)
        } catch {
          /* run 已显示 */
        }
      }

      const recordUnknown = async () => {
        if (question.trim() === '') return
        try {
          await exec('unknown_record', () => api('unknown_record', { question: question.trim(), severity, domain: domain.trim() || 'general' }))
          setQuestion('')
          await loadUnknowns()
        } catch {
          /* run 已显示 */
        }
      }

      const unknownItems = unknowns === null
        ? []
        : Array.isArray(unknowns.data)
          ? unknowns.data
          : (unknowns.data?.unknowns ?? unknowns.data?.items ?? [])
      const planItems = plan && Array.isArray(plan.items) ? plan.items : []
      const busy = busyKey !== ''

      return h('div', null,
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('recipes'))),
          h('div', { className: 'rea-section-body rea-actions' },
            ['triage', 'network', 'persistence', 'license', 'antidebug'].map((id) => h(Btn, {
              key: id,
              small: true,
              disabled: busy || !status?.open,
              onClick: () => { void runRecipe(id) },
            }, t(`recipe${id.charAt(0).toUpperCase()}${id.slice(1)}`))),
            busy ? h('span', { className: 'rea-muted' }, t('running')) : null)),
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' },
            h('span', null, t('deepCoverage')),
            h('span', { className: 'rea-grow' }),
            h(Btn, { small: true, icon: h(RefreshIcon, { size: 13 }), onClick: () => { void loadCoverage() } }, t('refresh'))),
          h('div', { className: 'rea-section-body' },
            coverage
              ? h('div', null,
                h('div', { className: 'rea-muted' }, `${t('deepAnalyzed')} ${coverage.analyzed ?? '—'} / ${coverage.total ?? '—'}；${t('deepRemaining')} ${coverage.remaining ?? '—'}`),
                coverage.done ? h('div', { className: 'rea-note' }, t('deepDone')) : null,
                h('div', { className: 'rea-actions', style: { marginTop: '6px' } },
                  h(Btn, {
                    small: true,
                    kind: 'primary',
                    disabled: busy || !status?.open || coverage.remaining === 0,
                    onClick: () => { void deepScan() },
                  }, t('deepScan'))))
              : h('div', { className: 'rea-muted' }, t('loading')))),
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('diffFunctions'))),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-inline', style: { flexWrap: 'wrap' } },
              h('input', { className: 'rea-input', style: { minWidth: '140px' }, value: left, placeholder: t('diffLeft'), onChange: (event) => setLeft(event.target.value) }),
              h('input', { className: 'rea-input', style: { minWidth: '140px' }, value: right, placeholder: t('diffRight'), onChange: (event) => setRight(event.target.value) }),
              h(Btn, { small: true, disabled: busy || !status?.open || left.trim() === '' || right.trim() === '', onClick: () => { void runDiff() } }, t('diffRun'))))),
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('batchAnalyze'))),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-inline' },
              h('span', { className: 'rea-label' }, t('batchCount')),
              h('input', { className: 'rea-input', style: { width: '70px' }, type: 'number', min: 1, max: 12, value: count, onChange: (event) => setCount(Number(event.target.value)) }),
              h(Btn, { small: true, disabled: busy || !status?.open, onClick: () => { void runBatch() } }, t('batchRun'))))),
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('annotatePlan'))),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-inline', style: { flexWrap: 'wrap' } },
              h('span', { className: 'rea-label' }, t('annotatePrefix')),
              h('input', { className: 'rea-input', style: { width: '120px' }, value: prefix, onChange: (event) => setPrefix(event.target.value) }),
              h(Btn, { small: true, disabled: busy || !status?.open, onClick: () => { void makePlan() } }, t('annotateMake')),
              h(Btn, { small: true, kind: 'primary', disabled: busy || planItems.length === 0 || !creative?.enabled, onClick: () => { void applyPlan() } }, t('annotateApply'))),
            h('div', { className: 'rea-muted', style: { marginTop: '6px' } }, t('annotateHint')),
            planItems.length > 0
              ? h('div', { className: 'rea-muted', style: { marginTop: '4px' } }, `${planItems.length} × ${plan?.prefix ?? ''}…`)
              : h('div', { className: 'rea-muted', style: { marginTop: '4px' } }, t('planEmpty')))),
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' },
            h('span', null, t('unknowns')),
            h('span', { className: 'rea-grow' }),
            h(Btn, { small: true, icon: h(RefreshIcon, { size: 13 }), onClick: () => { void loadUnknowns() } }, t('refresh'))),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-inline', style: { flexWrap: 'wrap', marginBottom: '8px' } },
              h('input', { className: 'rea-input', style: { minWidth: '200px' }, value: question, placeholder: t('unknownQuestion'), onChange: (event) => setQuestion(event.target.value) }),
              h('select', { className: 'rea-select', value: severity, onChange: (event) => setSeverity(event.target.value) },
                ['low', 'medium', 'high', 'critical'].map((value) => h('option', { key: value, value }, value))),
              h('input', { className: 'rea-input', style: { width: '100px' }, value: domain, placeholder: t('unknownDomain'), onChange: (event) => setDomain(event.target.value) }),
              h(Btn, { small: true, disabled: busy || question.trim() === '' || !status?.open, onClick: () => { void recordUnknown() } }, t('unknownAdd'))),
            unknownItems.length === 0
              ? h('div', { className: 'rea-muted' }, t('unknownEmpty'))
              : h('table', { className: 'rea-table' },
                h('thead', null, h('tr', null,
                  h('th', null, 'ID'), h('th', null, t('unknownQuestion')), h('th', null, t('unknownSeverity')), h('th', null, 'status'))),
                h('tbody', null, unknownItems.slice(0, 40).map((item, index) => h('tr', { key: index },
                  h('td', { className: 'mono', style: { fontSize: '10px' } }, String(item.unknown_id ?? item.id ?? '').slice(0, 14)),
                  h('td', null, item.question ?? item.summary ?? ''),
                  h('td', null, item.severity ?? ''),
                  h('td', null, item.status ?? ''))))))),
        modal ? h(InfoModal, { t, title: modal.title, value: modal.value, onClose: () => setModal(null) }) : null)
    }

    function ProxyTab({ t, api, run, status, creative, onConfirm }) {
      const [proxy, setProxy] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [result, setResult] = React.useState(null)
      const [error, setError] = React.useState('')

      const load = async () => {
        try {
          setProxy(await api('proxy_status'))
          setError('')
        } catch (e) {
          setError(String(e?.message || e))
        }
      }

      React.useEffect(() => { void load() }, [])

      const start = async () => {
        if (!creative?.enabled) {
          setError(t('proxyNeedCreative'))
          return
        }
        if (typeof onConfirm === 'function') {
          const ok = await onConfirm({ tool: 'proxy_start', risk: 'system', args: {} })
          if (!ok) return
        }
        setBusy(true)
        try {
          setProxy(await run('proxy_start', () => api('proxy_start', { confirm: true })))
          setError('')
        } catch (e) {
          setError(String(e?.message || e))
        } finally {
          setBusy(false)
        }
      }

      const stop = async () => {
        if (typeof onConfirm === 'function') {
          const ok = await onConfirm({ tool: 'proxy_stop', risk: 'system', args: {} })
          if (!ok) return
        }
        setBusy(true)
        try {
          setProxy(await run('proxy_stop', () => api('proxy_stop', { confirm: true })))
          setError('')
        } catch (e) {
          setError(String(e?.message || e))
        } finally {
          setBusy(false)
        }
      }

      const capture = async () => {
        setBusy(true)
        try {
          setResult(await run('proxy_capture', () => api('proxy_capture')))
          setError('')
        } catch (e) {
          setError(String(e?.message || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', null,
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' },
            h('span', null, t('proxyTitle')),
            h('span', { className: 'rea-grow' }),
            h('span', { className: 'rea-muted' }, proxy?.running ? t('proxyRunning') : t('proxyStopped'))),
          h('div', { className: 'rea-section-body' },
            h('div', null,
              proxy === null
                ? h('div', { className: 'rea-muted' }, t('loading'))
                : h('div', null,
                  h('div', { className: 'rea-meta', style: { marginBottom: '8px' } },
                    h('div', { className: 'row' }, h('div', { className: 'k' }, t('proxyPort')), h('div', { className: 'v mono' }, proxy.port ?? '—')),
                    h('div', { className: 'row' }, h('div', { className: 'k' }, t('proxyCA')), h('div', { className: 'v mono', style: { overflowWrap: 'anywhere' } }, proxy.caPath ?? '—'))),
                  proxy.available === false ? h('div', { className: 'rea-note' }, t('proxyNotInstalled')) : null,
                  h('div', { className: 'rea-actions', style: { flexWrap: 'wrap' } },
                    h(Btn, { small: true, kind: 'primary', disabled: busy || proxy.running || !proxy.available, onClick: () => { void start() } }, t('proxyStart')),
                    h(Btn, { small: true, disabled: busy || !proxy.running, onClick: () => { void stop() } }, t('proxyStop')),
                    h(Btn, { small: true, disabled: busy || proxy.running, onClick: () => { void capture() } }, t('proxyCapture')),
                    proxy.caPath ? h(CopyButton, { t, text: proxy.caPath, small: true }) : null),
                  proxy.running ? h('div', { className: 'rea-muted', style: { marginTop: '6px' } }, t('proxyStopFirst')) : null,
                  h('div', { className: 'rea-muted', style: { marginTop: '8px' } }, t('proxyHint'))),
              error ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, error) : null))),
        result ? h('div', { className: 'rea-section', style: { marginTop: '10px' } },
          h('div', { className: 'rea-section-head' }, h('span', null, t('proxyResult')), h('span', { className: 'rea-grow' }), h(CopyButton, { t, text: jsonPretty(result.data ?? result), small: true })),
          h('div', { className: 'rea-section-body' },
            h('pre', { className: 'rea-code', style: { maxHeight: '50vh', overflow: 'auto' } }, jsonPretty(result.data ?? result))))
          : null)
    }

    function OverviewTab({ t, overview, status, target, container, recent, onOpenRecent, onNavigate, onReport, onReadiness }) {
      if (!overview) {
        return h('div', { className: 'rea-empty' },
          h('h3', null, t('noTarget')),
          h('p', null, t('emptyOverview')),
          Array.isArray(recent) && recent.length > 0
            ? h('div', { style: { marginTop: '10px' } },
              h('div', { className: 'rea-label' }, t('recent')),
              h('div', { className: 'rea-actions', style: { justifyContent: 'center', marginTop: '6px' } },
                recent.map((item) => h(Btn, {
                  key: item,
                  small: true,
                  title: item,
                  onClick: () => { void onOpenRecent(item) },
                }, String(item).split(/[\\/]/).pop()))))
            : h('p', { className: 'rea-muted' }, t('recentEmpty')))
      }
      if (overview.container) {
        const entries = Array.isArray(container?.entries) ? container.entries : []
        const sha = target?.sha256 ?? container?.sha256 ?? ''
        const cards = [
          [t('formatCard'), target?.format ?? overview.format ?? '—', false],
          [t('containerEntries'), String(container?.counts?.occurrences ?? overview.entry_count ?? '—'), false],
          [t('containerFiles'), String(container?.counts?.files ?? overview.file_count ?? '—'), false],
          [t('documentCard'), overview.document ?? '—', true],
        ]
        return h('div', null,
          h('div', { className: 'rea-cards' }, cards.map(([key, value, mono]) => h('div', { className: 'rea-card', key },
            h('div', { className: 'k' }, key),
            h('div', { className: 'v' + (mono ? ' mono' : ''), title: String(value) }, String(value))))),
          sha ? h('div', { className: 'rea-section' },
            h('div', { className: 'rea-section-head' }, h('span', null, t('shaCard')), h('span', { className: 'rea-grow' }), h(CopyButton, { t, text: sha, small: true })),
            h('div', { className: 'rea-section-body mono', style: { fontSize: '11px', overflowWrap: 'anywhere' } }, sha)) : null,
          h('div', { className: 'rea-note', style: { marginTop: '10px' } }, t('containerNote')),
          container?.entryError
            ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } },
              `${t('containerEntryError')} ${container.entryError}`)
            : null,
          h('div', { className: 'rea-section' },
            h('div', { className: 'rea-section-head' },
              h('span', null, t('containerList')),
              h('span', { className: 'rea-grow' }),
              h('span', { className: 'rea-muted' }, String(entries.length))),
            h('div', { className: 'rea-section-body', style: { padding: 0 } },
              entries.length === 0
                ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('containerEmpty'))
                : h('div', { style: { maxHeight: '52vh', overflow: 'auto' } },
                  h('table', { className: 'rea-table' },
                    h('thead', null, h('tr', null,
                      h('th', null, t('name')),
                      h('th', null, t('type')),
                      h('th', { className: 'rea-right' }, t('size')),
                      h('th', null, t('formatCard')))),
                    h('tbody', null, entries.map((entry, index) => h('tr', { key: index },
                      h('td', { className: 'mono', title: entry.path }, entry.path),
                      h('td', null, entry.kind),
                      h('td', { className: 'mono rea-right' }, entry.size === null ? '' : formatBytes(entry.size)),
                      h('td', { className: 'mono' }, entry.format ?? '')))))))),
          (() => {
            const interesting = entries.filter((entry) => /\.(so|dll|dex|elf|exe)$/i.test(entry.path) || ['elf', 'pe', 'mach-o'].includes(entry.format))
            return h('div', { className: 'rea-section' },
              h('div', { className: 'rea-section-head' },
                h('span', null, t('containerExec')),
                h('span', { className: 'rea-grow' }),
                h('span', { className: 'rea-muted' }, String(interesting.length))),
              h('div', { className: 'rea-section-body', style: { padding: 0 } },
                interesting.length === 0
                  ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('noResults'))
                  : h('div', { style: { maxHeight: '28vh', overflow: 'auto' } }, h('table', { className: 'rea-table' },
                    h('tbody', null, interesting.slice(0, 120).map((entry, index) => h('tr', { key: index },
                      h('td', { className: 'mono', title: entry.path }, entry.path),
                      h('td', { className: 'mono rea-right' }, entry.size === null ? '' : formatBytes(entry.size)),
                      h('td', null, h(CopyButton, { t, text: entry.path, small: true })))))))))
          })(),
          h('div', { className: 'rea-section' },
            h('div', { className: 'rea-section-head' }, h('span', null, t('quickActions'))),
            h('div', { className: 'rea-section-body rea-actions' },
              h(Btn, { small: true, icon: h(WrenchIcon, { size: 13 }), onClick: () => onNavigate('palette') }, t('palette')),
              h(Btn, { small: true, icon: h(ShieldIcon, { size: 13 }), onClick: onReadiness }, t('readiness')))))
      }
      const segments = Array.isArray(overview.segments) ? overview.segments : []
      const sha = target?.sha256 ?? overview.sha256 ?? ''
      const provider = status?.providerName || status?.provider || '—'
      const cards = [
        [t('formatCard'), target?.format ?? overview.format ?? '—', false],
        [t('architectureCard'), target?.architecture ?? overview.architecture ?? '—', false],
        [t('proceduresCard'), String(overview.procedure_count ?? '—'), false],
        [t('stringsCard'), String(overview.string_count ?? '—'), false],
        [t('segmentsCard'), String(overview.segment_count ?? segments.length), false],
        [t('imageBaseCard'), overview.image_base ?? '—', true],
        [t('providerCard'), provider, false],
        [t('documentCard'), overview.document ?? '—', true],
      ]
      return h('div', null,
        h('div', { className: 'rea-cards' }, cards.map(([k, v, mono]) => h('div', { className: 'rea-card', key: k },
          h('div', { className: 'k' }, k),
          h('div', { className: 'v' + (mono ? ' mono' : ''), title: String(v) }, String(v))))),
        sha ? h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('shaCard')), h('span', { className: 'rea-grow' }), h(CopyButton, { t, text: sha, small: true })),
          h('div', { className: 'rea-section-body mono', style: { fontSize: '11px', overflowWrap: 'anywhere' } }, sha)) : null,
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('quickActions'))),
          h('div', { className: 'rea-section-body rea-actions' },
            h(Btn, { small: true, icon: h(WrenchIcon, { size: 13 }), onClick: () => onNavigate('palette') }, t('palette')),
            h(Btn, { small: true, icon: h(BracesIcon, { size: 13 }), onClick: () => onNavigate('functions') }, t('viewFunctions')),
            h(Btn, { small: true, icon: h(SearchIcon, { size: 13 }), onClick: () => onNavigate('strings') }, t('searchStrings')),
            h(Btn, { small: true, icon: h(GraphIcon, { size: 13 }), onClick: () => onNavigate('graph') }, t('openGraph')),
            h(Btn, { small: true, icon: h(DownloadIcon, { size: 13 }), onClick: onReport }, t('makeReport')),
            h(Btn, { small: true, icon: h(ShieldIcon, { size: 13 }), onClick: onReadiness }, t('readiness')))),
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('segments')), h('span', { className: 'rea-grow' }), h('span', { className: 'rea-muted' }, String(segments.length))),
          h('div', { className: 'rea-section-body', style: { padding: 0 } },
            segments.length === 0
              ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('noResults'))
              : h('table', { className: 'rea-table' },
                h('thead', null, h('tr', null,
                  h('th', null, t('name')), h('th', null, t('start')), h('th', null, t('end')), h('th', { className: 'rea-right' }, t('length')), h('th', null, t('permissions')))),
                h('tbody', null, segments.slice(0, 80).map((segment, index) => h('tr', { key: index },
                  h('td', { className: 'mono' }, segment.name ?? ''),
                  h('td', { className: 'mono' }, segment.start ?? ''),
                  h('td', { className: 'mono' }, segment.end ?? ''),
                  h('td', { className: 'mono rea-right' }, segment.length !== undefined ? formatBytes(segment.length) : ''),
                  h('td', { className: 'mono' }, permissionsText(segment))))))))
      )
    }

    function RefSection({ t, title, value, error, onOpen }) {
      const rows = listOf(value)
      let body
      if (error) {
        body = h('div', { className: 'rea-muted' }, error)
      } else if (rows.length === 0) {
        body = h('div', { className: 'rea-muted' }, t('noRefs'))
      } else {
        body = h('div', { className: 'rea-list' }, rows.map((item, index) => {
          const label = typeof item === 'string' ? item : (item.address ?? item.name ?? jsonPretty(item))
          const target = typeof item === 'string' ? item : (item.address ?? item.name)
          const clickable = typeof onOpen === 'function' && typeof target === 'string' && /^0x[0-9a-fA-F]+$/.test(target)
          return h('div', {
            className: 'rea-list-item' + (clickable ? ' clickable' : ''),
            key: index,
            title: clickable ? target : undefined,
            onClick: clickable ? () => onOpen(target) : undefined,
          }, h('span', { className: 'mono' }, label))
        }))
      }
      return h('div', { className: 'rea-section', style: { marginBottom: '8px' } },
        h('div', { className: 'rea-section-head' },
          h('span', null, title),
          h('span', { className: 'rea-grow' }),
          h('span', { className: 'rea-muted' }, String(rows.length))),
        h('div', { className: 'rea-section-body' }, body))
    }

    function CfgView({ t, cfg, loading, error }) {
      if (loading) {
        return h('div', { className: 'rea-muted', style: { padding: '14px' } },
          h('span', { className: 'rea-inline' }, h('span', { className: 'rea-spin' }), t('cfgLoading')))
      }
      if (error) return h('div', { className: 'rea-muted', style: { padding: '14px', color: 'var(--dsw-alias-state-error-primary)' } }, error)
      if (!cfg) return h('div', { className: 'rea-muted', style: { padding: '14px' } }, t('cfgEmpty'))
      const blocks = Array.isArray(cfg.blocks) ? cfg.blocks.filter((block) => block && block.start) : []
      if (blocks.length === 0) return h('div', { className: 'rea-muted', style: { padding: '14px' } }, t('cfgEmpty'))

      const byStart = new Map()
      for (const block of blocks) byStart.set(block.start, block)
      const level = new Map()
      const entry = cfg.entry && byStart.has(cfg.entry) ? cfg.entry : blocks[0].start
      const queue = [entry]
      level.set(entry, 0)
      while (queue.length > 0) {
        const current = queue.shift()
        const block = byStart.get(current)
        for (const next of block.successors ?? []) {
          if (byStart.has(next) && !level.has(next)) {
            level.set(next, (level.get(current) ?? 0) + 1)
            queue.push(next)
          }
        }
      }
      let maxLevel = 0
      for (const value of level.values()) maxLevel = Math.max(maxLevel, value)
      for (const block of blocks) {
        if (!level.has(block.start)) {
          maxLevel += 1
          level.set(block.start, maxLevel)
        }
      }

      const groups = new Map()
      for (const block of blocks) {
        const l = level.get(block.start) ?? 0
        if (!groups.has(l)) groups.set(l, [])
        groups.get(l).push(block)
      }
      const W = 190
      const H = 40
      const GX = 26
      const GY = 58
      const PAD = 24
      const maxCount = Math.max(...[...groups.values()].map((list) => list.length))
      const width = PAD * 2 + maxCount * (W + GX) - GX
      const height = PAD * 2 + (maxLevel + 2) * (H + GY) - GY
      const positions = new Map()
      for (const [row, list] of groups) {
        const rowWidth = list.length * (W + GX) - GX
        const startX = (width - rowWidth) / 2
        list.forEach((block, index) => {
          positions.set(block.start, { x: startX + index * (W + GX), y: PAD + row * (H + GY) })
        })
      }

      const edges = []
      for (const block of blocks) {
        const from = positions.get(block.start)
        if (!from) continue
        for (const next of block.successors ?? []) {
          const to = positions.get(next)
          if (!to) continue
          const x1 = from.x + W / 2
          const y1 = from.y + H
          const x2 = to.x + W / 2
          const y2 = to.y
          const back = y2 <= y1
          const d = back
            ? `M ${x1} ${y1} C ${x1 + 80} ${y1 + 34}, ${x2 + 80} ${y2 - 34}, ${x2} ${y2}`
            : `M ${x1} ${y1} C ${x1} ${y1 + 30}, ${x2} ${y2 - 30}, ${x2} ${y2}`
          edges.push({ key: `${block.start}->${next}`, d, back })
        }
      }

      const sizeOf = (block) => {
        try {
          const size = Number.parseInt(block.end, 16) - Number.parseInt(block.start, 16)
          return Number.isFinite(size) ? `${size} B` : ''
        } catch {
          return ''
        }
      }

      return h('div', { className: 'rea-cfg' },
        h('div', { className: 'rea-cfg-head' },
          `${t('cfgBlocks')} ${blocks.length} · ${t('cfgEdges')} ${edges.length}`,
          h('span', { className: 'rea-grow' }),
          h('span', { className: 'rea-muted' }, t('cfgHint'))),
        h('div', { className: 'rea-cfg-canvas' },
          h('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': t('cfg') },
            h('defs', null,
              h('marker', { id: 'rea-cfg-arrow', markerWidth: '8', markerHeight: '8', refX: '6', refY: '3', orient: 'auto' },
                h('path', { d: 'M0,0 L6,3 L0,6 Z', fill: 'currentColor' }))),
            edges.map((edge) => h('path', {
              key: edge.key,
              d: edge.d,
              className: 'rea-cfg-edge' + (edge.back ? ' back' : ''),
              markerEnd: 'url(#rea-cfg-arrow)',
            })),
            blocks.map((block) => {
              const position = positions.get(block.start)
              return h('g', { key: block.start, className: 'rea-cfg-node', transform: `translate(${position.x},${position.y})` },
                h('rect', { width: W, height: H, rx: 7, ry: 7 }),
                h('text', { x: 10, y: 16, className: 'addr' }, block.start),
                h('text', { x: 10, y: 31, className: 'meta' }, sizeOf(block)))
            }))))
    }

    function FunctionDetailBody({ t, detail, sub, onOpenAddress, cfg, cfgLoading, cfgError }) {
      if (!detail) return h('div', { className: 'rea-muted', style: { padding: '14px' } }, t('selectFunction'))
      if (detail.loading) {
        return h('div', { className: 'rea-muted', style: { padding: '14px' } },
          h('span', { className: 'rea-inline' }, h('span', { className: 'rea-spin' }), t('loading')))
      }
      if (detail.error) {
        return h('div', { className: 'rea-muted', style: { padding: '14px', color: 'var(--dsw-alias-state-error-primary)' } }, detail.error)
      }
      if (sub === 'pseudocode') {
        return detail.pseudocode
          ? h('pre', { className: 'rea-code' }, detail.pseudocode + (detail.pseudocodeTruncated ? `\n\n/* ${t('truncated')} */` : ''))
          : h('div', { className: 'rea-muted', style: { padding: '14px' } }, detail.pseudocodeError || t('decompileEmpty'))
      }
      if (sub === 'assembly') {
        return detail.assembly
          ? h('pre', { className: 'rea-code' }, detail.assembly + (detail.assemblyTruncated ? `\n\n/* ${t('truncated')} */` : ''))
          : h('div', { className: 'rea-muted', style: { padding: '14px' } }, detail.assemblyError || t('noResults'))
      }
      if (sub === 'info') {
        const info = detail.info
        return h('div', { style: { padding: '10px' } },
          h('div', { className: 'rea-meta' },
            info?.signature ? h('div', { className: 'row', style: { gridColumn: '1/-1' } },
              h('div', { className: 'k' }, t('signature')), h('div', { className: 'v' }, info.signature)) : null,
            info?.entrypoint ? h('div', { className: 'row' },
              h('div', { className: 'k' }, t('address')), h('div', { className: 'v' }, info.entrypoint)) : null,
            info?.length !== undefined ? h('div', { className: 'row' },
              h('div', { className: 'k' }, t('size')), h('div', { className: 'v' }, `${info.length} ${t('bytes')}`)) : null,
            info?.basicblock_count !== undefined ? h('div', { className: 'row' },
              h('div', { className: 'k' }, t('blocks')), h('div', { className: 'v' }, String(info.basicblock_count))) : null,
            info?.classification ? h('div', { className: 'row' },
              h('div', { className: 'k' }, t('type')),
              h('div', { className: 'v' }, info.classification.external ? t('external') : info.classification.thunk ? t('thunk') : t('local'))) : null,
            detail.xrefs ? h('div', { className: 'row' },
              h('div', { className: 'k' }, t('xrefs')), h('div', { className: 'v' }, String(listOf(detail.xrefs).length))) : null),
          h('pre', { className: 'rea-code wrap', style: { marginTop: '8px', borderRadius: '8px' } }, jsonPretty(info)))
      }
      if (sub === 'cfg') {
        return h(CfgView, { t, cfg, loading: cfgLoading, error: cfgError })
      }
      return h('div', { style: { padding: '10px' } },
        h(RefSection, { t, title: t('callers'), value: detail.callers, error: detail.callersError, onOpen: onOpenAddress }),
        h(RefSection, { t, title: t('callees'), value: detail.callees, error: detail.calleesError, onOpen: onOpenAddress }),
        h(RefSection, { t, title: t('xrefs'), value: detail.xrefs, error: detail.xrefsError, onOpen: onOpenAddress }))
    }

    function FunctionsTab({ t, api, run, status, onReport, onCount, seed, onOpenProcedure }) {
      const [query, setQuery] = React.useState('')
      const [mode, setMode] = React.useState('literal')
      const [data, setData] = React.useState(null)
      const [selected, setSelected] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      const [sub, setSub] = React.useState('pseudocode')
      const [cfg, setCfg] = React.useState(null)
      const [cfgLoading, setCfgLoading] = React.useState(false)
      const [cfgError, setCfgError] = React.useState('')
      const [localError, setLocalError] = React.useState('')
      const onCountRef = React.useRef(onCount)
      onCountRef.current = onCount

      const load = React.useCallback(async (offset = 0, q = query) => {
        try {
          const result = await run('procedures', () => api('procedures', { query: q, mode, offset, limit: 80 }))
          setData(result)
          setLocalError('')
          if (typeof onCountRef.current === 'function') onCountRef.current(result.total)
          return result
        } catch (error) {
          setLocalError(String(error?.message || error))
          return null
        }
      }, [api, query, mode, run])

      const select = React.useCallback(async (item) => {
        setSelected(item)
        setDetail({ loading: true, item })
        setSub('pseudocode')
        setCfg(null)
        setCfgError('')
        setCfgLoading(false)
        try {
          const result = await run('function_detail', () => api('function_detail', { procedure: item.name || item.address }))
          setDetail({ ...result, loading: false, item })
        } catch (error) {
          setDetail({ loading: false, item, error: String(error?.message || error) })
        }
      }, [api, run])

      React.useEffect(() => {
        if (status?.open && data === null) void load(0, '')
      }, [status?.open, data, load])

      React.useEffect(() => {
        if (seed && status?.open) void select({ address: seed, name: seed })
      }, [seed])

      React.useEffect(() => {
        if (sub !== 'cfg' || !selected || !status?.open) return undefined
        let alive = true
        setCfgLoading(true)
        setCfgError('')
        run('cfg', () => api('cfg', { procedure: selected.name || selected.address }))
          .then((result) => { if (alive) setCfg(result) })
          .catch((error) => { if (alive) setCfgError(String(error?.message || error)) })
          .finally(() => { if (alive) setCfgLoading(false) })
        return () => { alive = false }
      }, [sub, selected, status?.open, api, run])

      const downloadDossier = () => {
        if (!detail) return
        const info = detail.info ?? {}
        const lines = [
          `# ${t('dossierTitle')} · ${info.name || selected?.name || ''}`,
          '',
          `- ${t('address')}: ${info.entrypoint || detail.address || ''}`,
          info.signature ? `- ${t('signature')}: ${info.signature}` : '',
          info.length !== undefined ? `- ${t('size')}: ${info.length} ${t('bytes')}` : '',
          info.basicblock_count !== undefined ? `- ${t('blocks')}: ${info.basicblock_count}` : '',
          '',
          `## ${t('pseudocode')}`,
          '```c',
          detail.pseudocode || '',
          '```',
          '',
          `## ${t('assembly')}`,
          '```asm',
          detail.assembly || '',
          '```',
          '',
          `## ${t('refs')}`,
          `- ${t('callers')}: ${listOf(detail.callers).length}`,
          `- ${t('callees')}: ${listOf(detail.callees).length}`,
          `- ${t('xrefs')}: ${listOf(detail.xrefs).length}`,
          '',
          `## ${t('info')}`,
          '```json',
          jsonPretty(info),
          '```',
        ]
        const name = String(info.name || selected?.name || 'function').replace(/[^\w.-]+/g, '_')
        downloadText(`${name}-dossier.md`, lines.join('\n'), 'text/markdown;charset=utf-8')
      }

      const submit = (event) => { if (event.key === 'Enter') void load(0) }
      const pages = data ? { total: data.total, offset: data.offset, limit: data.limit } : null
      const detailTitle = selected ? (selected.name || selected.address) : t('detail')

      const listBody = !data
        ? h('div', { className: 'rea-muted' }, t('loading'))
        : data.items.length === 0
          ? h('div', { className: 'rea-muted' }, t('noFunctions'))
          : h('div', { className: 'rea-list' }, data.items.map((item) => h('button', {
            type: 'button',
            key: item.address + ':' + item.name,
            className: 'rea-list-item' + (selected?.address === item.address && selected?.name === item.name ? ' active' : ''),
            onClick: () => void select(item),
            title: item.name,
          },
            h('span', { className: 'addr' }, item.address),
            h('span', { className: 'nm' }, item.name || item.address),
            item.external ? h('span', { className: 'tag' }, t('external')) : null,
            item.thunk ? h('span', { className: 'tag' }, t('thunk')) : null)))

      const pager = pages ? h('div', { className: 'rea-pager' },
        h('button', { type: 'button', className: 'rea-btn small', disabled: pages.offset <= 0, onClick: () => void load(Math.max(0, pages.offset - pages.limit)) }, t('prev')),
        h('span', null, `${pages.offset + 1}–${Math.min(pages.offset + pages.limit, pages.total)} / ${pages.total}`),
        h('button', { type: 'button', className: 'rea-btn small', disabled: pages.offset + pages.limit >= pages.total, onClick: () => void load(pages.offset + pages.limit) }, t('next'))) : null

      const left = h('div', { className: 'rea-panel' },
        h('div', { className: 'rea-panel-head' },
          h(BracesIcon, { size: 14 }),
          h('span', null, t('functions')),
          h('span', { className: 'rea-grow' }),
          h('span', { className: 'rea-muted' }, pages ? `${pages.total}` : '')),
        h('div', { className: 'rea-panel-body' },
          h('div', { className: 'rea-toolbar' },
            h('div', { className: 'rea-field wide' },
              h('span', { className: 'rea-label' }, t('functions')),
              h('input', { className: 'rea-input', value: query, placeholder: t('searchFunctions'), onChange: (e) => setQuery(e.target.value), onKeyDown: submit })),
            h('select', { className: 'rea-select', value: mode, onChange: (e) => setMode(e.target.value) },
              h('option', { value: 'literal' }, t('literal')), h('option', { value: 'regex' }, t('regex'))),
            h(Btn, { small: true, icon: h(SearchIcon, { size: 13 }), onClick: () => void load(0) }, t('search'))),
          localError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, localError) : null,
          data && data.queryError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, data.queryError) : null,
          listBody,
          pager))

      const right = h('div', { className: 'rea-panel' },
        h('div', { className: 'rea-panel-head' },
          h('span', null, detailTitle),
          h('span', { className: 'rea-grow' }),
          detail?.address ? h('span', { className: 'rea-muted mono' }, detail.address) : null,
          detail?.pseudocode ? h(Btn, { small: true, icon: h(DownloadIcon, { size: 13 }), onClick: downloadDossier }, t('exportDossier')) : null,
          detail?.pseudocode ? h(CopyButton, { t, text: sub === 'assembly' ? (detail.assembly || '') : (detail.pseudocode || ''), small: true }) : null),
        detail ? h('div', { className: 'rea-subtabs' },
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'pseudocode' ? ' active' : ''), onClick: () => setSub('pseudocode') }, t('pseudocode')),
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'assembly' ? ' active' : ''), onClick: () => setSub('assembly') }, t('assembly')),
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'cfg' ? ' active' : ''), onClick: () => setSub('cfg') }, t('cfg')),
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'info' ? ' active' : ''), onClick: () => setSub('info') }, t('info')),
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'refs' ? ' active' : ''), onClick: () => setSub('refs') }, t('refs'))) : null,
        h(FunctionDetailBody, { t, detail, sub, onOpenAddress: onOpenProcedure, cfg, cfgLoading, cfgError }),
        h('div', { className: 'rea-panel-head', style: { borderTop: '1px solid var(--dsw-alias-border-l1)', borderBottom: 0 } },
          h('span', { className: 'rea-muted' }, t('clickNode')),
          h('span', { className: 'rea-grow' }),
          h(Btn, { small: true, icon: h(DownloadIcon, { size: 13 }), onClick: onReport }, t('makeReport'))))

      return h('div', { className: 'rea-split' }, left, right)
    }

    function StringsTab({ t, api, run, status, onCount }) {
      const [query, setQuery] = React.useState('')
      const [mode, setMode] = React.useState('literal')
      const [data, setData] = React.useState(null)
      const [selected, setSelected] = React.useState(null)
      const [refs, setRefs] = React.useState(null)
      const [localError, setLocalError] = React.useState('')
      const onCountRef = React.useRef(onCount)
      onCountRef.current = onCount

      const load = React.useCallback(async (offset = 0, q = query) => {
        try {
          const result = await run('strings', () => api('strings', { query: q, mode, offset, limit: 100 }))
          setData(result)
          setLocalError('')
          if (typeof onCountRef.current === 'function') onCountRef.current(result.total)
        } catch (error) {
          setLocalError(String(error?.message || error))
        }
      }, [api, query, mode, run])

      React.useEffect(() => {
        if (status?.open && data === null) void load(0, '')
      }, [status?.open, data, load])

      const select = async (item) => {
        setSelected(item)
        setRefs(null)
        try {
          const result = await run('xrefs', () => api('xrefs', { address: item.address }))
          setRefs(result.xrefs ?? [])
        } catch (error) {
          setRefs({ error: String(error?.message || error) })
        }
      }

      const submit = (event) => { if (event.key === 'Enter') void load(0) }
      const pages = data ? { total: data.total, offset: data.offset, limit: data.limit } : null

      return h('div', { className: 'rea-split' },
        h('div', { className: 'rea-panel' },
          h('div', { className: 'rea-panel-head' },
            h(SearchIcon, { size: 14 }), h('span', null, t('strings')),
            h('span', { className: 'rea-grow' }),
            h('span', { className: 'rea-muted' }, pages ? `${pages.total}` : '')),
          h('div', { className: 'rea-panel-body' },
            h('div', { className: 'rea-toolbar' },
              h('div', { className: 'rea-field wide' },
                h('span', { className: 'rea-label' }, t('strings')),
                h('input', { className: 'rea-input', value: query, placeholder: t('searchStringsPlaceholder'), onChange: (e) => setQuery(e.target.value), onKeyDown: submit })),
              h('select', { className: 'rea-select', value: mode, onChange: (e) => setMode(e.target.value) },
                h('option', { value: 'literal' }, t('literal')), h('option', { value: 'regex' }, t('regex'))),
              h(Btn, { small: true, icon: h(SearchIcon, { size: 13 }), onClick: () => void load(0) }, t('search'))),
            localError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, localError) : null,
            data && data.queryError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, data.queryError) : null,
            !data ? h('div', { className: 'rea-muted' }, t('loading'))
              : data.items.length === 0 ? h('div', { className: 'rea-muted' }, t('noStrings'))
                : h('div', { className: 'rea-list' }, data.items.map((item, index) => h('button', {
                  type: 'button', key: item.address + ':' + index,
                  className: 'rea-list-item' + (selected?.address === item.address && selected?.value === item.value ? ' active' : ''),
                  onClick: () => void select(item),
                  title: item.value,
                },
                  h('span', { className: 'addr' }, item.address),
                  h('span', { className: 'nm mono' }, item.value || ''),
                  item.encoding ? h('span', { className: 'tag' }, item.encoding) : null))),
            pages ? h('div', { className: 'rea-pager' },
              h('button', { type: 'button', className: 'rea-btn small', disabled: pages.offset <= 0, onClick: () => void load(Math.max(0, pages.offset - pages.limit)) }, t('prev')),
              h('span', null, `${pages.offset + 1}–${Math.min(pages.offset + pages.limit, pages.total)}`),
              h('button', { type: 'button', className: 'rea-btn small', disabled: pages.offset + pages.limit >= pages.total, onClick: () => void load(pages.offset + pages.limit) }, t('next'))) : null)),
        h('div', { className: 'rea-panel' },
          h('div', { className: 'rea-panel-head' },
            h('span', null, t('stringDetail')),
            h('span', { className: 'rea-grow' }),
            selected ? h('span', { className: 'rea-muted mono' }, selected.address) : null),
          h('div', { className: 'rea-panel-body' },
            !selected ? h('div', { className: 'rea-muted' }, t('noSelection'))
              : h('div', null,
                h('div', { className: 'rea-card' },
                  h('div', { className: 'k' }, t('value')),
                  h('div', { className: 'v mono', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, selected.value)),
                h('div', { className: 'rea-meta', style: { marginTop: '8px' } },
                  h('div', { className: 'row' }, h('div', { className: 'k' }, t('encoding')), h('div', { className: 'v' }, selected.encoding || '—')),
                  h('div', { className: 'row' }, h('div', { className: 'k' }, t('length')), h('div', { className: 'v' }, selected.byteLength !== null ? `${selected.byteLength} ${t('bytes')}` : '—'))),
                h('div', { className: 'rea-section', style: { marginTop: '10px' } },
                  h('div', { className: 'rea-section-head' }, h('span', null, t('xrefs')), h('span', { className: 'rea-grow' }), refs && Array.isArray(refs) ? h('span', { className: 'rea-muted' }, String(refs.length)) : null),
                  h('div', { className: 'rea-section-body' },
                    refs === null ? h('div', { className: 'rea-muted' }, t('loading'))
                      : refs && !Array.isArray(refs) ? h('div', { className: 'rea-muted' }, refs.error || t('noRefs'))
                        : refs.length === 0 ? h('div', { className: 'rea-muted' }, t('noRefs'))
                          : h('div', { className: 'rea-list' }, refs.map((address, i) => h('div', { className: 'rea-list-item', key: i }, h('span', { className: 'mono' }, typeof address === 'string' ? address : jsonPretty(address))))))))))
      )
    }

    function DataTab({ t, api, run, status }) {
      const [sub, setSub] = React.useState('segments')
      const [segments, setSegments] = React.useState(null)
      const [names, setNames] = React.useState(null)
      const [nameQuery, setNameQuery] = React.useState('')
      const [nameScope, setNameScope] = React.useState('all')
      const [byteAddress, setByteAddress] = React.useState('')
      const [byteLength, setByteLength] = React.useState(256)
      const [byteResult, setByteResult] = React.useState(null)
      const [pattern, setPattern] = React.useState('')
      const [mask, setMask] = React.useState('')
      const [searchStart, setSearchStart] = React.useState('')
      const [searchEnd, setSearchEnd] = React.useState('')
      const [searchResult, setSearchResult] = React.useState(null)
      const [localError, setLocalError] = React.useState('')

      React.useEffect(() => {
        if (!status?.open) return
        if (sub === 'segments' && segments === null) {
          run('segments', () => api('segments')).then((r) => setSegments(Array.isArray(r.segments) ? r.segments : [])).catch((e) => setLocalError(String(e.message || e)))
        }
        if (sub === 'names' && names === null) {
          run('names', () => api('names', { offset: 0, limit: 100 })).then((r) => setNames({
            ...r,
            items: Array.isArray(r.items) ? r.items : [],
          })).catch((e) => setLocalError(String(e.message || e)))
        }
      }, [sub, status?.open, segments, names, api, run])

      const loadNames = async (offset = 0, scope = nameScope) => {
        try {
          const r = await run('names', () => api('names', { query: nameQuery, scope, offset, limit: 100 }))
          setNames({ ...r, items: Array.isArray(r.items) ? r.items : [] })
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }

      const readBytes = async () => {
        try {
          const r = await run('bytes', () => api('bytes', { address: byteAddress.trim(), length: Number(byteLength) || 256 }))
          setByteResult(r)
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }

      const doSearchBytes = async () => {
        try {
          const r = await run('search_bytes', () => api('search_bytes', { pattern: pattern.trim(), mask: mask.trim(), start: searchStart.trim(), end: searchEnd.trim(), limit: 300 }))
          setSearchResult(r)
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }

      const rawBytes = byteResult?.data
      const hex = typeof rawBytes === 'string'
        ? rawBytes
        : (rawBytes?.bytes_hex ?? rawBytes?.hex ?? rawBytes?.bytes ?? rawBytes?.value ?? '')
      const dump = hexDump(hex, byteResult?.address)
      const matches = searchResult?.data?.matches ?? searchResult?.data?.results ?? searchResult?.data

      return h('div', null,
        h('div', { className: 'rea-subtabs', style: { marginBottom: '10px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l1)' } },
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'segments' ? ' active' : ''), onClick: () => setSub('segments') }, t('segmentsTab')),
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'names' ? ' active' : ''), onClick: () => setSub('names') }, t('namesTab')),
          h('button', { type: 'button', className: 'rea-subtab' + (sub === 'bytes' ? ' active' : ''), onClick: () => setSub('bytes') }, t('bytesTab'))),
        localError ? h('div', { className: 'rea-banner', style: { margin: '0 0 8px' } }, h(WarningIcon, { size: 14 }), h('span', { className: 'rea-grow' }, localError)) : null,
        sub === 'segments' ? h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h('span', null, t('segments')), h('span', { className: 'rea-grow' }), h('span', { className: 'rea-muted' }, String(segments?.length ?? ''))),
          h('div', { className: 'rea-section-body', style: { padding: 0 } },
            !segments ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('loading'))
              : segments.length === 0 ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('noResults'))
                : h('table', { className: 'rea-table' },
                  h('thead', null, h('tr', null, h('th', null, t('name')), h('th', null, t('start')), h('th', null, t('end')), h('th', { className: 'rea-right' }, t('length')), h('th', null, t('permissions')))),
                  h('tbody', null, segments.map((segment, i) => h('tr', { key: i },
                    h('td', { className: 'mono' }, segment.name ?? ''),
                    h('td', { className: 'mono' }, segment.start ?? ''),
                    h('td', { className: 'mono' }, segment.end ?? ''),
                    h('td', { className: 'mono rea-right' }, segment.length !== undefined ? formatBytes(segment.length) : ''),
                    h('td', { className: 'mono' }, permissionsText(segment))))))))
          : sub === 'names' ? h('div', { className: 'rea-section' },
            h('div', { className: 'rea-section-head' },
              h('span', null, t('namesTab')),
              h('span', { className: 'rea-grow' }),
              h('div', { style: { display: 'flex', gap: '4px' } },
                h('select', { className: 'rea-select', style: { width: '110px' }, value: nameScope, onChange: (e) => { const next = e.target.value; setNameScope(next); void loadNames(0, next) } },
                  h('option', { value: 'all' }, t('allNames')),
                  h('option', { value: 'local' }, t('local')),
                  h('option', { value: 'external' }, t('external'))),
                h('input', { className: 'rea-input', style: { width: '200px' }, value: nameQuery, placeholder: t('searchNames'), onChange: (e) => setNameQuery(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') void loadNames(0) } }),
                h(Btn, { small: true, onClick: () => void loadNames(0) }, t('search')))),
            h('div', { className: 'rea-section-body', style: { padding: 0 } },
              !names ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('loading'))
                : names.items.length === 0 ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('noNames'))
                  : h('table', { className: 'rea-table' },
                    h('thead', null, h('tr', null, h('th', null, t('address')), h('th', null, t('name')))),
                    h('tbody', null, names.items.map((item, i) => h('tr', { key: i }, h('td', { className: 'mono' }, item.address), h('td', { className: 'mono' }, item.name))))),
              names ? h('div', { className: 'rea-pager' },
                h('button', { type: 'button', className: 'rea-btn small', disabled: names.offset <= 0, onClick: () => void loadNames(Math.max(0, names.offset - names.limit)) }, t('prev')),
                h('span', null, `${names.offset + 1}–${Math.min(names.offset + names.limit, names.total)} / ${names.total}`),
                h('button', { type: 'button', className: 'rea-btn small', disabled: names.offset + names.limit >= names.total, onClick: () => void loadNames(names.offset + names.limit) }, t('next'))) : null))
            : h('div', null,
              h('div', { className: 'rea-section' },
                h('div', { className: 'rea-section-head' }, h('span', null, t('bytesTab'))),
                h('div', { className: 'rea-section-body' },
                  h('div', { className: 'rea-toolbar' },
                    h('div', { className: 'rea-field', style: { flex: '1 1 200px' } }, h('span', { className: 'rea-label' }, t('byteAddress')), h('input', { className: 'rea-input', value: byteAddress, placeholder: '0x140001000', onChange: (e) => setByteAddress(e.target.value) })),
                    h('div', { className: 'rea-field', style: { width: '120px' } }, h('span', { className: 'rea-label' }, t('byteLength')), h('input', { className: 'rea-input', type: 'number', min: 1, max: 4096, value: byteLength, onChange: (e) => setByteLength(e.target.value) })),
                    h(Btn, { small: true, icon: h(PlayIcon, { size: 12 }), onClick: () => void readBytes() }, t('read'))),
                  dump.length === 0 ? (byteResult ? h('div', { className: 'rea-muted' }, t('noResults')) : null)
                    : h('div', { className: 'rea-hex' }, dump.map((line) => h('div', { key: line.addr }, h('span', { className: 'off' }, line.addr + '  '), line.hexPart, '  ', line.ascii))))),
              h('div', { className: 'rea-section' },
                h('div', { className: 'rea-section-head' }, h('span', null, t('searchBytes'))),
                h('div', { className: 'rea-section-body' },
                  h('div', { className: 'rea-toolbar' },
                    h('div', { className: 'rea-field', style: { flex: '2 1 240px' } }, h('span', { className: 'rea-label' }, t('pattern')), h('input', { className: 'rea-input', value: pattern, placeholder: '48 8B ?? 89', onChange: (e) => setPattern(e.target.value) })),
                    h('div', { className: 'rea-field', style: { flex: '1 1 150px' } }, h('span', { className: 'rea-label' }, t('mask')), h('input', { className: 'rea-input', value: mask, placeholder: 'FF FF 00 FF', onChange: (e) => setMask(e.target.value) })),
                    h('div', { className: 'rea-field', style: { flex: '1 1 130px' } }, h('span', { className: 'rea-label' }, t('startAddress')), h('input', { className: 'rea-input', value: searchStart, placeholder: '0x...', onChange: (e) => setSearchStart(e.target.value) })),
                    h('div', { className: 'rea-field', style: { flex: '1 1 130px' } }, h('span', { className: 'rea-label' }, t('endAddress')), h('input', { className: 'rea-input', value: searchEnd, placeholder: '0x...', onChange: (e) => setSearchEnd(e.target.value) })),
                    h(Btn, { small: true, icon: h(SearchIcon, { size: 12 }), onClick: () => void doSearchBytes() }, t('search'))),
                  searchResult ? h('pre', { className: 'rea-code wrap', style: { borderRadius: '8px', maxHeight: '260px' } }, jsonPretty(matches)) : null))))
    }

    function GraphTab({ t, api, run, status, onOpenProcedure }) {
      const [address, setAddress] = React.useState('entry')
      const [direction, setDirection] = React.useState('forward')
      const [data, setData] = React.useState(null)
      const [localError, setLocalError] = React.useState('')

      React.useEffect(() => { if (!status?.open) setData(null) }, [status?.open])

      const build = async () => {
        try {
          const r = await run('graph', () => api('graph', { address: address.trim(), direction }))
          setData(r)
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }

      const exportMermaid = async () => {
        if (!data) return
        const lines = ['flowchart TD']
        const ids = new Map()
        let index = 0
        const idOf = (value) => {
          const key = String(value)
          if (!ids.has(key)) {
            ids.set(key, `n${index}`)
            index += 1
          }
          return ids.get(key)
        }
        for (const level of data.levels) {
          for (const node of level.nodes) {
            const source = idOf(node.address)
            lines.push(`  ${source}["${String(node.address).replace(/"/g, '')}"]`)
            for (const call of Array.isArray(node.calls) ? node.calls : []) {
              const target = typeof call === 'string' ? call : (call.address ?? call.target ?? '')
              if (target !== '') lines.push(`  ${source} --> ${idOf(target)}`)
            }
          }
        }
        try {
          await navigator.clipboard.writeText(lines.join('\n'))
          setLocalError('')
        } catch {
          setLocalError('clipboard unavailable')
        }
      }

      return h('div', null,
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h(GraphIcon, { size: 14 }), h('span', null, t('graph'))),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-toolbar' },
              h('div', { className: 'rea-field wide' }, h('span', { className: 'rea-label' }, t('graphAddress')), h('input', { className: 'rea-input', value: address, onChange: (e) => setAddress(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') void build() } })),
              h('div', { className: 'rea-field' }, h('span', { className: 'rea-label' }, t('direction')), h('select', { className: 'rea-select', value: direction, onChange: (e) => setDirection(e.target.value) }, h('option', { value: 'forward' }, t('forward')), h('option', { value: 'backward' }, t('backward')))),
              h(Btn, { small: true, icon: h(PlayIcon, { size: 12 }), onClick: () => void build() }, t('build')),
              h(Btn, { small: true, disabled: !data, onClick: () => { void exportMermaid() } }, t('exportMermaid'))),
            localError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, localError) : null,
            data ? h('div', { className: 'rea-note' }, `${t('nodes')}: ${data.nodeCount} · ${t('edges')}: ${data.edgeCount} · ${t('graphHint')}`) : h('div', { className: 'rea-muted' }, t('noGraph')))),
        data && data.levels.length > 0 ? h('div', { className: 'rea-graph' }, data.levels.map((level) => h('div', { className: 'rea-graph-level', key: level.depth },
          h('h4', null, `L${level.depth} · ${level.nodes.length}`),
          h('div', { className: 'nodes' }, level.nodes.map((node) => h('button', {
            type: 'button', className: 'rea-graph-node', key: node.address,
            title: node.address,
            onClick: () => { if (!String(node.address).startsWith('EXTERNAL:')) onOpenProcedure(node.address) },
          }, h('span', null, node.address), h('span', { className: 'calls' }, Array.isArray(node.calls) ? String(node.calls.length) : '0')))))))
          : data ? h('div', { className: 'rea-muted', style: { padding: '12px' } }, t('noResults')) : null)
    }

    function ReportTab({ t, api, run, status }) {
      const [notes, setNotes] = React.useState('')
      const [includeFunctions, setIncludeFunctions] = React.useState(true)
      const [includeStrings, setIncludeStrings] = React.useState(true)
      const [template, setTemplate] = React.useState('default')
      const [report, setReport] = React.useState(null)
      const [evidencePath, setEvidencePath] = React.useState('')
      const [overwrite, setOverwrite] = React.useState(false)
      const [exported, setExported] = React.useState('')
      const [localError, setLocalError] = React.useState('')

      const generate = async () => {
        try {
          const result = await run('report', () => api('report', { notes, includeFunctions, includeStrings, template }))
          setReport(result)
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }

      const download = (filename, text) => {
        const blob = new Blob([text || ''], { type: 'text/markdown;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = filename || 'rea-report.md'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
      }

      const exportEvidence = async () => {
        try {
          const result = await run('export_evidence', () => api('export_evidence', { path: evidencePath.trim(), overwrite }))
          setExported(String(result.evidenceId || result.data || evidencePath))
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }

      return h('div', null,
        h('div', { className: 'rea-section' },
          h('div', { className: 'rea-section-head' }, h(CodeIcon, { size: 14 }), h('span', null, t('report')), h('span', { className: 'rea-grow' }), status?.open ? h('span', { className: 'rea-muted' }, t('statusOpen')) : null),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-field', style: { marginBottom: '8px' } }, h('span', { className: 'rea-label' }, t('notes')), h('textarea', { className: 'rea-textarea', value: notes, placeholder: t('notesPlaceholder'), onChange: (e) => setNotes(e.target.value) })),
            h('div', { className: 'rea-actions', style: { marginBottom: '8px' } },
              h('span', { className: 'rea-label' }, t('reportTemplate')),
              h('select', { className: 'rea-select', value: template, onChange: (e) => setTemplate(e.target.value) },
                ['default', 'vuln', 'license', 'feature', 'diff', 'malware'].map((value) => h('option', { key: value, value },
                  t(`tpl${value.charAt(0).toUpperCase()}${value.slice(1)}`)))),
              h('label', { className: 'rea-inline' }, h('input', { type: 'checkbox', checked: includeFunctions, onChange: (e) => setIncludeFunctions(e.target.checked) }), t('includeFunctions')),
              h('label', { className: 'rea-inline' }, h('input', { type: 'checkbox', checked: includeStrings, onChange: (e) => setIncludeStrings(e.target.checked) }), t('includeStrings'))),
            h('div', { className: 'rea-actions' }, h(Btn, { kind: 'primary', icon: h(DownloadIcon, { size: 13 }), onClick: () => void generate(), disabled: !status?.open }, t('generate'))),
            localError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, localError) : null)),
        report ? h('div', { style: { marginTop: '10px' } }, h(MarkdownBlock, { t, value: report.markdown, filename: report.filename, onDownload: download }))
          : h('div', { className: 'rea-empty', style: { margin: '10px 0' } }, h('p', null, t('reportEmpty'))),
        h('div', { className: 'rea-section', style: { marginTop: '12px' } },
          h('div', { className: 'rea-section-head' }, h('span', null, t('exportEvidence'))),
          h('div', { className: 'rea-section-body' },
            h('div', { className: 'rea-toolbar' },
              h('div', { className: 'rea-field wide' }, h('span', { className: 'rea-label' }, t('evidencePath')), h('input', { className: 'rea-input', value: evidencePath, placeholder: 'C:\\analysis\\evidence.json', onChange: (e) => setEvidencePath(e.target.value) })),
              h('label', { className: 'rea-inline', style: { paddingBottom: '6px' } }, h('input', { type: 'checkbox', checked: overwrite, onChange: (e) => setOverwrite(e.target.checked) }), t('overwrite')),
              h(Btn, { small: true, onClick: () => void exportEvidence(), disabled: !status?.open || evidencePath.trim() === '' }, t('export'))),
            exported ? h('div', { className: 'rea-note' }, `${t('exported')}: ${exported}`) : null)))
    }

    function LogTab({ t, api, run, status }) {
      const [entries, setEntries] = React.useState(null)
      const [localError, setLocalError] = React.useState('')
      const load = async () => {
        try {
          const r = await run('activity', () => api('activity'))
          setEntries(r.entries ?? [])
          setLocalError('')
        } catch (e) { setLocalError(String(e.message || e)) }
      }
      React.useEffect(() => { void load() }, [])
      return h('div', { className: 'rea-section' },
        h('div', { className: 'rea-section-head' }, h(ClockIcon, { size: 14 }), h('span', null, t('log')), h('span', { className: 'rea-grow' }), h(Btn, { small: true, icon: h(RefreshIcon, { size: 12 }), onClick: () => void load() }, t('refresh'))),
        h('div', { className: 'rea-section-body', style: { padding: 0 } },
          localError ? h('div', { className: 'rea-note', style: { padding: '10px' } }, localError) : null,
          !entries ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('loading'))
            : entries.length === 0 ? h('div', { className: 'rea-muted', style: { padding: '10px' } }, t('logEmpty'))
              : h('table', { className: 'rea-table rea-log' },
                h('thead', null, h('tr', null, h('th', null, t('time')), h('th', null, t('operation')), h('th', { className: 'rea-right' }, t('duration')), h('th', null, t('result')), h('th', null, t('error')))),
                h('tbody', null, entries.slice().reverse().map((entry, i) => h('tr', { key: i },
                  h('td', { className: 'mono' }, new Date(entry.at).toLocaleTimeString()),
                  h('td', { className: 'mono' }, entry.op || entry.tool || ''),
                  h('td', { className: 'mono rea-right' }, `${entry.ms ?? '—'} ms`),
                  h('td', null, entry.ok ? 'OK' : 'FAIL'),
                  h('td', { className: 'mono err', title: entry.error || '' }, entry.error || '')))))))
    }

    function BrowserModal({ t, api, run, initialPath, onPick, onClose }) {
      const [path, setPath] = React.useState(initialPath || '')
      const [data, setData] = React.useState(null)
      const [selected, setSelected] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [localError, setLocalError] = React.useState('')

      const load = async (targetPath) => {
        setLoading(true)
        setLocalError('')
        try {
          const result = await api('browse', { path: targetPath })
          setData(result)
          setPath(result.path)
          setSelected(null)
        } catch (e) {
          setLocalError(String(e.message || e))
        } finally { setLoading(false) }
      }

      React.useEffect(() => { void load(initialPath || '') }, [])

      const up = () => { if (data?.parent && data.parent !== data.path) void load(data.parent) }

      return h('div', { className: 'rea-modal-mask', onMouseDown: (e) => { if (e.target === e.currentTarget) onClose() } },
        h('div', { className: 'rea-modal', onMouseDown: (e) => e.stopPropagation() },
          h('div', { className: 'rea-modal-head' }, h(FolderIcon, { size: 15 }), h('span', null, t('chooseFile')), h('span', { className: 'rea-grow' }), h('button', { type: 'button', className: 'rea-btn ghost small', onClick: onClose, title: t('cancel') }, h(CloseIcon, { size: 14 }))),
          h('div', { className: 'rea-modal-body' },
            h('div', { className: 'rea-toolbar' },
              h('div', { className: 'rea-field wide' }, h('span', { className: 'rea-label' }, t('path')), h('input', { className: 'rea-input', value: path, onChange: (e) => setPath(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') void load(path) } })),
              h(Btn, { small: true, icon: h(ArrowUpIcon, { size: 12 }), onClick: up }, t('up')),
              h(Btn, { small: true, onClick: () => void load(path) }, t('refresh'))),
            localError ? h('div', { className: 'rea-banner', style: { margin: '0 0 8px' } }, h(WarningIcon, { size: 14 }), h('span', { className: 'rea-grow' }, localError)) : null,
            loading ? h('div', { className: 'rea-muted' }, h('span', { className: 'rea-inline' }, h('span', { className: 'rea-spin' }), t('loading')))
              : !data ? h('div', { className: 'rea-muted' }, t('browserError'))
                : data.selectedFile ? h('div', { className: 'rea-muted' }, `${t('file')}: ${data.path}`)
                  : data.entries.length === 0 ? h('div', { className: 'rea-muted' }, t('emptyDir'))
                    : h('div', { className: 'rea-browser-list' }, data.entries.map((entry) => h('button', {
                      type: 'button', key: entry.path,
                      className: 'rea-browser-row' + (selected?.path === entry.path ? ' selected' : ''),
                      onClick: () => { if (entry.type === 'directory') void load(entry.path); else setSelected(entry) },
                      onDoubleClick: () => { if (entry.type === 'file') onPick(entry.path) },
                    },
                      entry.type === 'directory' ? h(FolderIcon, { size: 14 }) : h(FileIcon, { size: 14 }),
                      h('span', { className: 'nm' }, entry.name),
                      h('span', { className: 'sz' }, entry.type === 'directory' ? t('dir') : formatBytes(entry.size)))))),
          h('div', { className: 'rea-modal-foot' },
            h('span', { className: 'rea-muted mono', title: data?.path }, data?.path || ''),
            h('span', { className: 'rea-grow' }),
            h(Btn, { small: true, onClick: onClose }, t('cancel')),
            h(Btn, { small: true, kind: 'primary', disabled: !selected, onClick: () => { if (selected) onPick(selected.path) } }, t('useThisFile')))))
    }

    const RISK_I18N = { read: 'riskRead', write: 'riskWrite', system: 'riskSystem' }
    const RISK_HINT = { read: 'riskReadHint', write: 'riskWriteHint', system: 'riskSystemHint' }
    const CATEGORY_I18N = {
      target: 'cat_target', function: 'cat_function', string: 'cat_string', graph: 'cat_graph',
      annotate: 'cat_annotate', platform: 'cat_platform', runtime: 'cat_runtime',
      device: 'cat_device', web: 'cat_web', evidence: 'cat_evidence', other: 'cat_other',
    }
    const FAVORITES_KEY = 'rea-workbench.favorites'
    const RECENT_KEY = 'rea-workbench.recent'

    function RiskBadge({ t, risk }) {
      const id = risk === 'write' || risk === 'system' ? risk : 'read'
      return h('span', { className: 'rea-risk ' + id, title: t(RISK_HINT[id]) }, t(RISK_I18N[id]))
    }

    function CreativeSwitch({ t, enabled, busy, onToggle }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': enabled,
        className: 'rea-creative' + (enabled ? ' on' : ''),
        title: enabled ? t('creativeOnHint') : t('creativeTitle'),
        disabled: busy,
        onClick: onToggle,
      },
        h(BoltIcon, { size: 13 }),
        h('span', null, t('creative')),
        h('span', { className: 'track' }, h('b', null)))
    }

    function ConfirmDialog({ t, title, body, confirmLabel, cancelLabel, danger, onConfirm, onCancel }) {
      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onCancel])
      return h('div', {
        className: 'rea-modal-mask',
        onMouseDown: (event) => { if (event.target === event.currentTarget) onCancel() },
      },
        h('div', {
          className: 'rea-modal rea-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          onMouseDown: (event) => event.stopPropagation(),
        },
          h('div', { className: 'rea-modal-head' },
            danger ? h(WarningIcon, { size: 15 }) : h(ShieldIcon, { size: 15 }),
            h('span', null, title),
            h('span', { className: 'rea-grow' }),
            h('button', { type: 'button', className: 'rea-btn ghost small', onClick: onCancel, title: t('cancel') }, h(CloseIcon, { size: 14 }))),
          h('div', { className: 'rea-modal-body' }, body),
          h('div', { className: 'rea-modal-foot' },
            h('span', { className: 'rea-grow' }),
            h(Btn, { small: true, onClick: onCancel }, cancelLabel || t('cancel')),
            h(Btn, { small: true, kind: danger ? 'danger' : 'primary', onClick: onConfirm }, confirmLabel || t('confirmRun')))))
    }

    function CreativeConfirmBody({ t }) {
      return h('div', { className: 'rea-dialog-body' },
        h('p', { style: { marginTop: 0 } }, t('creativeIntro')),
        h('ul', null,
          h('li', null, t('creativeRisk1')),
          h('li', null, t('creativeRisk2')),
          h('li', null, t('creativeRisk3'))),
        h('p', { className: 'rea-dialog-warn' }, t('creativeFooter')))
    }

    function InvokeConfirmBody({ t, tool, risk, args }) {
      return h('div', { className: 'rea-dialog-body' },
        h('p', { style: { marginTop: 0 } }, t('creativeConfirmBody')),
        h('div', { className: 'rea-inline', style: { marginBottom: '4px' } },
          h('span', { className: 'mono' }, tool),
          h(RiskBadge, { t, risk })),
        h('div', { className: 'rea-dialog-args' }, jsonPretty(args ?? {})),
        h('p', { className: 'rea-dialog-warn' }, t('rollbackHint')))
    }

    function AuthorizationButton({ t, authorization, onOpen }) {
      const active = clientAuthorizationActive(authorization)
      const label = authorization === null ? t('authNone') : active ? t('authActive') : t('authExpired')
      return h('button', {
        type: 'button',
        className: 'rea-auth-pill' + (active ? ' on' : ''),
        title: authorization === null ? t('authHint') : `${label} · ${authorization.product}`,
        onClick: onOpen,
      },
        h(ShieldIcon, { size: 13 }),
        h('span', null, t('authorization')),
        h('span', { className: 'rea-muted', style: { fontSize: '10px' } }, label))
    }

    function clientAuthorizationActive(value) {
      if (value === null || value === undefined) return false
      if (!value.expiresAt) return true
      const time = Date.parse(value.expiresAt)
      return Number.isFinite(time) && time > Date.now()
    }

    const EVIDENCE_VIEW_PARENTS = new Set([
      'inspect_artifact',
      'inspect_binary_layout',
      'analyze_javascript_application',
      'analyze_function',
      'inspect_wasm_artifact',
      'inspect_macho',
      'decode_interface_builder',
      'inspect_evm_interface',
      'inspect_managed_artifact',
      'inspect_managed_members',
      'inspect_android_package',
      'inspect_dart_aot',
      'inspect_web_network_capture',
    ])

    function canExpandEvidence(entry) {
      if (!entry || typeof entry !== 'object' || typeof entry.evidenceId !== 'string' || entry.evidenceId === '') return false
      if (entry.viewableEvidence === true) return true
      if (entry.viewableEvidence === false) return false
      return EVIDENCE_VIEW_PARENTS.has(String(entry.tool ?? '').replace('mcp__rea__', ''))
    }

    const AUTH_BASIS_KEYS = { own: 'authBasisOwn', 'open-source': 'authBasisOpenSource', 'written-license': 'authBasisLicense' }

    function AuthorizationModal({ t, authorization, onSave, onRevoke, onClose }) {
      const [product, setProduct] = React.useState(authorization?.product ?? '')
      const [version, setVersion] = React.useState(authorization?.version ?? '')
      const [basis, setBasis] = React.useState(authorization?.basis ?? 'own')
      const [reference, setReference] = React.useState(authorization?.reference ?? '')
      const [scope, setScope] = React.useState(authorization?.scope ?? '')
      const [expiresAt, setExpiresAt] = React.useState(authorization?.expiresAt ?? '')
      const [error, setError] = React.useState('')
      const [busy, setBusy] = React.useState(false)

      const submit = async () => {
        if (String(product).trim() === '' || (basis === 'written-license' && String(reference).trim() === '')) {
          setError(t('authInvalid'))
          return
        }
        setBusy(true)
        setError('')
        try {
          await onSave({ product, version, basis, reference, scope, expiresAt })
        } catch (failure) {
          setError(String(failure?.message || failure))
        } finally {
          setBusy(false)
        }
      }

      const revoke = async () => {
        setBusy(true)
        setError('')
        try {
          await onRevoke()
        } catch (failure) {
          setError(String(failure?.message || failure))
        } finally {
          setBusy(false)
        }
      }

      return h('div', {
        className: 'rea-modal-mask',
        onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: 'rea-modal rea-dialog', role: 'dialog', 'aria-modal': 'true', onMouseDown: (event) => event.stopPropagation() },
          h('div', { className: 'rea-modal-head' },
            h(ShieldIcon, { size: 15 }),
            h('span', null, t('authTitle')),
            h('span', { className: 'rea-grow' }),
            h('button', { type: 'button', className: 'rea-btn ghost small', onClick: onClose, title: t('cancel') }, h(CloseIcon, { size: 14 }))),
          h('div', { className: 'rea-modal-body' },
            h('p', { className: 'rea-dialog-body', style: { marginTop: 0 } }, t('authIntro')),
            h('div', { className: 'rea-form' },
              h('label', { className: 'rea-field' },
                h('span', { className: 'rea-label' }, t('authProduct')),
                h('input', { className: 'rea-input', value: product, onChange: (event) => setProduct(event.target.value) })),
              h('label', { className: 'rea-field' },
                h('span', { className: 'rea-label' }, t('authVersion')),
                h('input', { className: 'rea-input', value: version, onChange: (event) => setVersion(event.target.value) })),
              h('label', { className: 'rea-field' },
                h('span', { className: 'rea-label' }, t('authBasis')),
                h('select', {
                  className: 'rea-select',
                  value: basis,
                  onChange: (event) => setBasis(event.target.value),
                }, ['own', 'open-source', 'written-license'].map((id) => h('option', { key: id, value: id }, t(AUTH_BASIS_KEYS[id]))))),
              h('label', { className: 'rea-field' },
                h('span', { className: 'rea-label' }, t('authExpires')),
                h('input', { className: 'rea-input', value: expiresAt, placeholder: '2026-12-31', onChange: (event) => setExpiresAt(event.target.value) })),
              h('label', { className: 'rea-field full' },
                h('span', { className: 'rea-label' }, t('authReference')),
                h('input', { className: 'rea-input', value: reference, onChange: (event) => setReference(event.target.value) })),
              h('label', { className: 'rea-field full' },
                h('span', { className: 'rea-label' }, t('authScope')),
                h('input', { className: 'rea-input', value: scope, onChange: (event) => setScope(event.target.value) }))),
            error ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, error) : null),
          h('div', { className: 'rea-modal-foot' },
            authorization ? h(Btn, { small: true, kind: 'danger', disabled: busy, onClick: () => { void revoke() } }, t('authRevoke')) : null,
            h('span', { className: 'rea-grow' }),
            h(Btn, { small: true, onClick: onClose }, t('cancel')),
            h(Btn, { small: true, kind: 'primary', disabled: busy, onClick: () => { void submit() } }, t('authDeclare')))))
    }

    function fieldsOf(schema) {
      if (!schema || typeof schema !== 'object') return []
      const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {}
      const required = Array.isArray(schema.required) ? schema.required : []
      return Object.entries(properties).map(([key, raw]) => {
        const spec = raw && typeof raw === 'object' ? raw : {}
        const enumValues = Array.isArray(spec.enum) ? spec.enum : null
        let kind = 'json'
        if (enumValues !== null) kind = 'enum'
        else if (spec.type === 'boolean') kind = 'boolean'
        else if (spec.type === 'integer' || spec.type === 'number') kind = 'number'
        else if (spec.type === 'string') kind = 'string'
        else if (spec.type === 'array' && spec.items && spec.items.type === 'string') kind = 'list'
        const description = typeof spec.description === 'string' ? spec.description : ''
        return {
          key,
          kind,
          required: required.includes(key),
          title: typeof spec.title === 'string' && spec.title !== '' ? spec.title : key,
          description,
          enumValues,
          minimum: Number.isFinite(Number(spec.minimum)) && spec.minimum !== undefined ? Number(spec.minimum) : null,
          maximum: Number.isFinite(Number(spec.maximum)) && spec.maximum !== undefined ? Number(spec.maximum) : null,
          multiline: kind === 'string' && /(text|comment|note|script|source|code|pattern|query|path|json|content)/i.test(key + ' ' + description),
        }
      })
    }

    function toolTable(data) {
      if (!Array.isArray(data) || data.length === 0 || data.length > 5000) return null
      const sample = data.slice(0, 60)
      if (!sample.every((row) => row !== null && typeof row === 'object' && !Array.isArray(row))) return null
      const keys = []
      for (const row of sample) {
        for (const key of Object.keys(row)) {
          if (!keys.includes(key)) keys.push(key)
        }
      }
      if (keys.length === 0 || keys.length > 8) return null
      for (const row of sample) {
        for (const key of keys) {
          const value = row[key]
          if (value !== null && typeof value === 'object') return null
        }
      }
      return { keys, rows: data.slice(0, 300), total: data.length }
    }

    function downloadText(filename, text, type) {
      try {
        const blob = new Blob([text || ''], { type: type || 'application/json;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = filename || 'rea-result.json'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
      } catch { /* 下载不可用时保持静默 */ }
    }

    function readLocalList(key) {
      try {
        const raw = localStorage.getItem(key)
        if (!raw) return []
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
      } catch {
        return []
      }
    }

    function writeLocalList(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* 存储不可用 */ }
    }

    function SmartResult({ t, result }) {
      const text = String(result?.text ?? '')
      const [rawView, setRawView] = React.useState(false)
      const [zhView, setZhView] = React.useState(false)
      const parsed = React.useMemo(() => {
        if (text === '') return null
        try { return JSON.parse(text) } catch { return undefined }
      }, [text])
      const table = parsed !== undefined && parsed !== null ? toolTable(parsed) : null
      const pretty = parsed === undefined ? text : jsonPretty(parsed)
      const showTable = table !== null && !rawView

      const body = showTable
        ? h('div', { style: { maxHeight: '46vh', overflow: 'auto', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '8px' } },
          h('table', { className: 'rea-table' },
            h('thead', null, h('tr', null, table.keys.map((key) => h('th', { key }, key)))),
            h('tbody', null, table.rows.map((row, index) => h('tr', { key: index }, table.keys.map((key) => {
              const value = row[key]
              const display = value === null || value === undefined
                ? ''
                : typeof value === 'object' ? JSON.stringify(value) : String(value)
              return h('td', { key, className: 'ellipsis', title: display }, display)
            }))))))
        : h('pre', { className: 'rea-code inline' }, pretty === '' ? t('toolEmptyResult') : pretty)

      return h('div', null,
        h('div', { className: 'rea-result-meta' },
          h(RiskBadge, { t, risk: result?.risk }),
          h('span', null, `${t('duration')} ${result?.ms ?? 0} ms`),
          result?.evidenceId ? h('span', { className: 'mono', title: '证据编号：每条结论的出处编号，可用于追溯或查看父证据。' }, result.evidenceId) : null,
          result?.evidenceId ? h(CopyButton, { t, text: result.evidenceId, small: true }) : null,
          result?.evidenceId && typeof onViewEvidence === 'function' && tool && EVIDENCE_VIEW_PARENTS.has(String(tool.name ?? '').replace('mcp__rea__', ''))
            ? h(Btn, {
              small: true,
              onClick: () => {
                const parent = result?.data && typeof result.data.parent_evidence_id === 'string' ? result.data.parent_evidence_id : null
                void onViewEvidence(parent || result.evidenceId)
              },
            }, t('viewEvidence'))
            : null,
          h('span', { className: 'rea-grow' }),
          h(Btn, { small: true, onClick: () => setZhView((current) => !current) }, zhView ? '隐藏中文摘要' : '中文摘要'),
          table !== null
            ? h('button', {
              type: 'button',
              className: 'rea-chip' + (rawView ? ' active' : ''),
              onClick: () => setRawView((value) => !value),
            }, t('rawResult'))
            : null,
          h(CopyButton, { t, text: pretty, small: true }),
          h(Btn, {
            small: true,
            icon: h(DownloadIcon, { size: 12 }),
            onClick: () => downloadText(`rea-${result?.tool || 'result'}.json`, pretty),
          }, t('download'))),
        zhView
          ? h('pre', { className: 'rea-code inline', style: { maxHeight: '300px', overflow: 'auto', whiteSpace: 'pre-wrap', marginBottom: '8px' } },
            zhSummary(parsed === undefined ? result : parsed))
          : null,
        result?.truncated ? h('div', { className: 'rea-note' }, t('truncated')) : null,
        body,
        showTable && table.total > table.rows.length
          ? h('div', { className: 'rea-note' }, `${table.rows.length} / ${table.total}`)
          : null,
        Array.isArray(result?.limitations) && result.limitations.length > 0
          ? h('div', { className: 'rea-section', style: { marginTop: '10px' } },
            h('div', { className: 'rea-section-head' }, h('span', null, t('limitations'))),
            h('div', { className: 'rea-section-body' },
              Array.isArray(result?.limitationsZh) && result.limitationsZh.length > 0
                ? h('div', null,
                  h('div', { className: 'rea-muted' }, '限制（中文）'),
                  h('ul', { style: { margin: '4px 0 8px', paddingLeft: '18px' } },
                    result.limitationsZh.map((item, index) => h('li', { key: index }, String(item)))))
                : null,
              h('div', { className: 'rea-muted' }, '英文原文'),
              h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } },
                result.limitations.map((item, index) => h('li', { key: index }, String(item))))))
          : null)
    }

    function ToolRunner({ t, api, tool, status, creative, onClose, onConfirm, onEnableCreative, onUsed, favorite, onToggleFavorite, onViewEvidence }) {
      const [meta, setMeta] = React.useState(null)
      const [metaError, setMetaError] = React.useState('')
      const [mode, setMode] = React.useState('form')
      const [args, setArgs] = React.useState({})
      const [fieldText, setFieldText] = React.useState({})
      const [jsonText, setJsonText] = React.useState('{}')
      const [localError, setLocalError] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [result, setResult] = React.useState(null)

      React.useEffect(() => {
        let alive = true
        setMeta(null)
        setMetaError('')
        setMode('form')
        setArgs({})
        setFieldText({})
        setJsonText('{}')
        setLocalError('')
        setResult(null)
        api('tool_schema', { tool: tool.name }).then((data) => {
          if (alive) setMeta(data)
        }).catch((error) => {
          if (!alive) return
          setMetaError(String(error?.message || error))
          setMode('json')
        })
        return () => { alive = false }
      }, [api, tool.name])

      const fields = meta ? fieldsOf(meta.parameters) : []
      const needsCreative = tool.risk !== 'read'
      const blocked = needsCreative && !creative.enabled

      const setArg = (key, value) => {
        setArgs((prev) => {
          const next = { ...prev }
          if (value === undefined || value === '') delete next[key]
          else next[key] = value
          return next
        })
      }

      const distribute = (parsed) => {
        const nextArgs = {}
        const nextText = {}
        for (const [key, value] of Object.entries(parsed)) {
          const field = fields.find((item) => item.key === key)
          if (field && field.kind === 'json') nextText[key] = jsonPretty(value)
          else if (field && field.kind === 'list' && Array.isArray(value)) nextArgs[key] = value.map((item) => String(item))
          else nextArgs[key] = value
        }
        setArgs(nextArgs)
        setFieldText(nextText)
      }

      const switchMode = (next) => {
        if (next === mode) return
        if (next === 'json') {
          const payload = {}
          for (const field of fields) {
            if (field.kind === 'json') {
              const raw = String(fieldText[field.key] ?? '').trim()
              if (raw !== '') {
                try { payload[field.key] = JSON.parse(raw) } catch { /* 忽略未完成的 JSON */ }
              }
            } else if (args[field.key] !== undefined) {
              payload[field.key] = args[field.key]
            }
          }
          setJsonText(jsonPretty(payload))
        } else {
          try {
            const parsed = jsonText.trim() === '' ? {} : JSON.parse(jsonText)
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) distribute(parsed)
          } catch { /* 保留表单现值 */ }
        }
        setMode(next)
      }

      const buildArgs = () => {
        if (mode === 'json') {
          let parsed
          try {
            parsed = jsonText.trim() === '' ? {} : JSON.parse(jsonText)
          } catch {
            throw new Error(t('invalidArgs'))
          }
          if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(t('argsMustBeObject'))
          return parsed
        }
        const payload = {}
        for (const field of fields) {
          if (field.kind === 'json') {
            const raw = String(fieldText[field.key] ?? '').trim()
            if (raw === '') {
              if (field.required) throw new Error(`${field.key}: ${t('requiredMark')}`)
              continue
            }
            try {
              payload[field.key] = JSON.parse(raw)
            } catch {
              throw new Error(`${field.key}: ${t('invalidArgs')}`)
            }
            continue
          }
          const value = args[field.key]
          if (value === undefined || value === '') {
            if (field.required) throw new Error(`${field.key}: ${t('requiredMark')}`)
            continue
          }
          if (field.kind === 'number') {
            const number = Number(value)
            if (!Number.isFinite(number)) throw new Error(`${field.key}: ${t('invalidArgs')}`)
            payload[field.key] = number
            continue
          }
          payload[field.key] = value
        }
        return payload
      }

      const execute = async () => {
        let payload
        try {
          payload = buildArgs()
        } catch (error) {
          setLocalError(String(error?.message || error))
          return
        }
        if (blocked) {
          setLocalError(t('creativeRequired'))
          return
        }
        let confirmed = true
        if (needsCreative) confirmed = await onConfirm({ tool: tool.name, risk: tool.risk, args: payload })
        if (!confirmed) return
        setBusy(true)
        setLocalError('')
        try {
          const data = await api('invoke', {
            tool: tool.name,
            args: payload,
            confirm: needsCreative ? true : undefined,
          })
          setResult(data)
          if (typeof onUsed === 'function') onUsed(tool.name)
        } catch (error) {
          setLocalError(String(error?.message || error))
        } finally {
          setBusy(false)
        }
      }

      const renderField = (field) => {
        if (field.kind === 'boolean') {
          return h('label', { key: field.key, className: 'rea-inline', style: { paddingTop: '16px' } },
            h('input', {
              type: 'checkbox',
              checked: args[field.key] === true,
              onChange: (event) => setArg(field.key, event.target.checked),
            }),
            h('span', null, field.title + (field.required ? ` ${t('requiredMark')}` : '')))
        }
        let control
        if (field.kind === 'enum') {
          control = h('select', {
            className: 'rea-select',
            value: args[field.key] === undefined ? '' : String(args[field.key]),
            onChange: (event) => setArg(field.key, event.target.value === '' ? undefined : event.target.value),
          },
            h('option', { value: '' }, '—'),
            field.enumValues.map((value) => h('option', { key: String(value), value: String(value) }, String(value))))
        } else if (field.kind === 'number') {
          control = h('input', {
            className: 'rea-input',
            type: 'number',
            min: field.minimum === null ? undefined : field.minimum,
            max: field.maximum === null ? undefined : field.maximum,
            value: args[field.key] === undefined ? '' : String(args[field.key]),
            onChange: (event) => setArg(field.key, event.target.value),
          })
        } else if (field.kind === 'list') {
          control = h('textarea', {
            className: 'rea-textarea',
            value: Array.isArray(args[field.key]) ? args[field.key].join('\n') : '',
            placeholder: 'one per line',
            onChange: (event) => setArg(field.key, event.target.value.split('\n').map((item) => item.trim()).filter(Boolean)),
          })
        } else if (field.kind === 'json') {
          control = h('textarea', {
            className: 'rea-textarea',
            value: fieldText[field.key] ?? '',
            placeholder: '{ }',
            spellCheck: false,
            onChange: (event) => setFieldText((prev) => ({ ...prev, [field.key]: event.target.value })),
          })
        } else if (field.multiline) {
          control = h('textarea', {
            className: 'rea-textarea',
            value: args[field.key] === undefined ? '' : String(args[field.key]),
            onChange: (event) => setArg(field.key, event.target.value),
          })
        } else {
          control = h('input', {
            className: 'rea-input',
            value: args[field.key] === undefined ? '' : String(args[field.key]),
            spellCheck: false,
            onChange: (event) => setArg(field.key, event.target.value),
          })
        }
        return h('label', { key: field.key, className: 'rea-field' + (field.kind === 'json' || field.multiline ? ' full' : '') },
          h('span', { className: 'rea-label' }, field.title, field.required ? h('span', { className: 'rea-required' }, '*') : null),
          control,
          field.description ? h('span', { className: 'hint' }, field.description) : null)
      }

      const paramsBody = mode === 'json'
        ? h('div', null,
          h('div', { className: 'rea-field' },
            h('span', { className: 'rea-label' }, t('toolParams')),
            h('textarea', {
              className: 'rea-textarea',
              style: { minHeight: '150px' },
              value: jsonText,
              spellCheck: false,
              onChange: (event) => setJsonText(event.target.value),
            })),
          metaError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, metaError) : null)
        : metaError
          ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, `${metaError} ${t('schemaUnavailable')}`)
          : meta === null
            ? h('div', { className: 'rea-note' }, t('loading'))
            : fields.length === 0
              ? h('div', { className: 'rea-note' }, t('noParams'))
              : h('div', { className: 'rea-form' }, fields.map(renderField))

      return h('div', { className: 'rea-panel' },
        h('div', { className: 'rea-runner-head' },
          h(WrenchIcon, { size: 14 }),
          h('span', { className: 'nm', title: tool.name }, tool.name),
          h(RiskBadge, { t, risk: tool.risk }),
          h('span', { className: 'rea-grow' }),
          h('button', {
            type: 'button',
            className: 'rea-star' + (favorite ? ' on' : ''),
            title: favorite ? t('unfavorite') : t('favorite'),
            onClick: () => onToggleFavorite(tool.name),
          }, h(StarIcon, { size: 14, filled: favorite })),
          h('button', { type: 'button', className: 'rea-btn ghost small', onClick: onClose, title: t('closeTool') }, h(CloseIcon, { size: 14 }))),
        h('div', { className: 'rea-runner-body' },
          h('p', { className: 'rea-runner-desc' }, tool.description || t('toolDetail')),
          !status?.open ? h('div', { className: 'rea-note' }, t('toolsNeedTarget')) : null,
          h('div', { className: 'rea-subtabs', style: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '8px', marginBottom: '10px' } },
            h('button', { type: 'button', className: 'rea-subtab' + (mode === 'form' ? ' active' : ''), onClick: () => switchMode('form') }, t('formMode')),
            h('button', { type: 'button', className: 'rea-subtab' + (mode === 'json' ? ' active' : ''), onClick: () => switchMode('json') }, t('jsonMode'))),
          paramsBody,
          h('div', { className: 'rea-runner-actions' },
            h(Btn, {
              kind: 'primary',
              icon: h(PlayIcon, { size: 13 }),
              disabled: busy || blocked,
              onClick: () => { void execute() },
            }, busy ? t('running') : t('runTool')),
            blocked ? h(Btn, { small: true, icon: h(BoltIcon, { size: 12 }), onClick: onEnableCreative }, t('goEnableCreative')) : null,
            h('span', { className: 'rea-grow' }),
            h('span', { className: 'rea-muted' }, t(RISK_HINT[tool.risk]))),
          blocked ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, t('creativeRequired')) : null,
          localError ? h('div', { className: 'rea-banner', style: { margin: '8px 0' } },
            h(WarningIcon, { size: 14 }),
            h('span', { className: 'rea-grow' }, localError)) : null,
          result ? h('div', { style: { marginTop: '10px' } }, h(SmartResult, { t, result })) : null))
    }

    function PaletteTab({ t, api, status, creative, onConfirm, onEnableCreative, onViewEvidence }) {
      const [catalog, setCatalog] = React.useState(null)
      const [loadError, setLoadError] = React.useState('')
      const [query, setQuery] = React.useState('')
      const [category, setCategory] = React.useState('all')
      const [selected, setSelected] = React.useState(null)
      const [favorites, setFavorites] = React.useState(() => readLocalList(FAVORITES_KEY))
      const [recent, setRecent] = React.useState(() => readLocalList(RECENT_KEY))

      const load = React.useCallback(async (refresh = false) => {
        try {
          const data = await api('catalog', refresh ? { refresh: true } : {})
          setCatalog(data)
          setLoadError('')
        } catch (error) {
          setLoadError(String(error?.message || error))
        }
      }, [api])

      React.useEffect(() => { void load() }, [load])

      const tools = catalog?.tools ?? []
      const categories = catalog?.categories ?? []
      const needle = query.trim().toLowerCase()
      let filtered = tools
      if (category === 'fav') filtered = filtered.filter((tool) => favorites.includes(tool.name))
      else if (category !== 'all') filtered = filtered.filter((tool) => tool.category === category)
      if (needle !== '') {
        filtered = filtered.filter((tool) => tool.name.toLowerCase().includes(needle) || String(tool.description || '').toLowerCase().includes(needle))
      }
      const active = selected === null ? null : tools.find((tool) => tool.name === selected) ?? null

      const markUsed = (name) => {
        setRecent((prev) => {
          const next = [name, ...prev.filter((item) => item !== name)].slice(0, 10)
          writeLocalList(RECENT_KEY, next)
          return next
        })
      }

      const toggleFavorite = (name) => {
        setFavorites((prev) => {
          const next = prev.includes(name) ? prev.filter((item) => item !== name) : [name, ...prev]
          writeLocalList(FAVORITES_KEY, next)
          return next
        })
      }

      const left = h('div', { className: 'rea-panel' },
        h('div', { className: 'rea-panel-head' },
          h(WrenchIcon, { size: 14 }),
          h('span', null, t('palette')),
          h('span', { className: 'rea-grow' }),
          catalog ? h('span', { className: 'rea-muted' }, String(tools.length)) : null,
          h(Btn, { small: true, icon: h(RefreshIcon, { size: 12 }), onClick: () => { void load(true) } }, t('refresh'))),
        h('div', { className: 'rea-panel-body' },
          h('div', { className: 'rea-toolbar' },
            h('div', { className: 'rea-field wide' },
              h('input', {
                className: 'rea-input',
                value: query,
                placeholder: t('toolSearch'),
                onChange: (event) => setQuery(event.target.value),
              }))),
          h('div', { className: 'rea-chips' },
            h('button', { type: 'button', className: 'rea-chip' + (category === 'all' ? ' active' : ''), onClick: () => setCategory('all') }, t('allCategories')),
            favorites.length > 0
              ? h('button', { type: 'button', className: 'rea-chip' + (category === 'fav' ? ' active' : ''), onClick: () => setCategory('fav') }, `★ ${t('favorites')}`)
              : null,
            categories.map((item) => h('button', {
              type: 'button',
              key: item.id,
              className: 'rea-chip' + (category === item.id ? ' active' : ''),
              onClick: () => setCategory(item.id),
            }, `${t(CATEGORY_I18N[item.id] || 'cat_other')} ${item.count}`))),
          recent.length > 0
            ? h('div', { style: { marginBottom: '8px' } },
              h('div', { className: 'rea-label', style: { marginBottom: '4px' } }, t('recent')),
              h('div', { className: 'rea-chips', style: { marginBottom: 0 } },
                recent.map((name) => h('button', {
                  type: 'button',
                  key: name,
                  className: 'rea-chip' + (selected === name ? ' active' : ''),
                  onClick: () => setSelected(name),
                }, name))))
            : null,
          loadError ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-error-primary)' } }, loadError) : null,
          catalog && catalog.source === 'fallback'
            ? h('div', { className: 'rea-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, t('catalogFallback'))
            : null,
          !catalog
            ? h('div', { className: 'rea-empty-inline' }, t('loading'))
            : filtered.length === 0
              ? h('div', { className: 'rea-empty-inline' }, t('noTools'))
              : h('div', { className: 'rea-tool-list' }, filtered.map((tool) => h('button', {
                type: 'button',
                key: tool.name,
                className: 'rea-tool-row' + (selected === tool.name ? ' active' : ''),
                onClick: () => setSelected(tool.name),
              },
                h('span', { className: 'nm', title: tool.name }, tool.name),
                h(RiskBadge, { t, risk: tool.risk }),
                tool.description ? h('span', { className: 'ds' }, tool.description) : null)))))

      const right = h('div', { className: 'rea-panel' },
        active
          ? h(ToolRunner, {
            key: active.name,
            t, api, tool: active, status, creative,
            favorite: favorites.includes(active.name),
            onToggleFavorite: toggleFavorite,
            onUsed: markUsed,
            onConfirm,
            onEnableCreative,
            onViewEvidence,
            onClose: () => setSelected(null),
          })
          : h('div', { className: 'rea-panel-body' },
            h('div', { className: 'rea-empty', style: { margin: '10px auto' } },
              h('h3', null, t('palette')),
              h('p', null, t('paletteHint')),
              !status?.open ? h('p', { className: 'rea-muted' }, t('toolsNeedTarget')) : null)))

      return h('div', { className: 'rea-split' }, left, right)
    }

    class ErrorBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        try { console.error('[rea-workbench] render error', error, info) } catch { /* ignore */ }
      }

      render() {
        if (this.state.error) {
          return h('div', { className: 'rea-empty' },
            h('h3', null, '面板渲染出错'),
            h('p', null, '这是插件显示层的错误，不是分析结果本身。请把下面的错误信息发给开发者；点“重试”可以恢复。'),
            h('pre', {
              className: 'rea-code',
              style: { maxWidth: '92%', maxHeight: '40vh', overflow: 'auto', whiteSpace: 'pre-wrap' },
            }, String(this.state.error?.stack || this.state.error)),
            h('div', { className: 'rea-actions' },
              h(Btn, { small: true, onClick: () => this.setState({ error: null }) }, '重试')))
        }
        return this.props.children
      }
    }

    function Workbench({ t }) {
      const [tab, setTab] = React.useState('overview')
      const [status, setStatus] = React.useState(null)
      const [target, setTarget] = React.useState(null)
      const [overview, setOverview] = React.useState(null)
      const [path, setPath] = React.useState('')
      const [format, setFormat] = React.useState('auto')
      const [provider, setProvider] = React.useState('')
      const [architecture, setArchitecture] = React.useState('')
      const [entryPoint, setEntryPoint] = React.useState('')
      const [advanced, setAdvanced] = React.useState(false)
      const [busy, setBusy] = React.useState('')
      const [error, setError] = React.useState('')
      const [browserOpen, setBrowserOpen] = React.useState(false)
      const [pendingProcedure, setPendingProcedure] = React.useState(null)
      const [tabCounts, setTabCounts] = React.useState({})
      const [functionSeed, setFunctionSeed] = React.useState(null)
      const [dragActive, setDragActive] = React.useState(false)
      const [upload, setUpload] = React.useState(null)
      const [creative, setCreative] = React.useState({ enabled: false, since: null })
      const [confirmState, setConfirmState] = React.useState(null)
      const [authorization, setAuthorization] = React.useState(null)
      const [authOpen, setAuthOpen] = React.useState(false)
      const [container, setContainer] = React.useState(null)
      const [ledger, setLedger] = React.useState({ entries: [], total: 0 })
      const [evidenceView, setEvidenceView] = React.useState(null)
      const [readiness, setReadiness] = React.useState(null)
      const [jump, setJump] = React.useState('')
      const [recent, setRecent] = React.useState([])
      const dragDepth = React.useRef(0)
      const fileInputRef = React.useRef(null)
      const confirmResolver = React.useRef(null)

      const askConfirm = React.useCallback((payload) => new Promise((resolve) => {
        if (confirmResolver.current) confirmResolver.current(false)
        confirmResolver.current = resolve
        setConfirmState(payload)
      }), [])

      const settleConfirm = React.useCallback((value) => {
        setConfirmState(null)
        const resolve = confirmResolver.current
        confirmResolver.current = null
        if (resolve) resolve(value)
      }, [])

      const api = React.useCallback(async (op, body = {}) => {
        const response = await fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ op, ...body }),
        })
        let data
        try { data = await response.json() } catch { throw new Error(t('invalidJson')) }
        if (!data || data.ok !== true) {
          const error = new Error(data?.error || `${t('networkError')} (HTTP ${response.status})`)
          error.code = typeof data?.code === 'string' ? data.code : null
          throw error
        }
        return data
      }, [t])

      const run = React.useCallback(async (key, fn) => {
        setBusy(key)
        setError('')
        try {
          return await fn()
        } catch (err) {
          setError(String(err?.message || err))
          throw err
        } finally {
          setBusy('')
        }
      }, [])

      const loadAuthorization = React.useCallback(async () => {
        try {
          const data = await api('authorization')
          setAuthorization(data.authorization ?? null)
        } catch {
          /* 未声明或服务不可用时保持空 */
        }
      }, [api])

      React.useEffect(() => { void loadAuthorization() }, [loadAuthorization])

      React.useEffect(() => {
        try {
          const raw = localStorage.getItem('rea-workbench.recent')
          const list = raw === null ? [] : JSON.parse(raw)
          if (Array.isArray(list)) setRecent(list.filter((item) => typeof item === 'string').slice(0, 8))
        } catch { /* ignore */ }
      }, [])

      const saveAuthorization = async (values) => {
        const data = await api('authorize', values)
        setAuthorization(data.authorization)
        setAuthOpen(false)
      }

      const revokeAuthorization = async () => {
        await api('revoke-authorization')
        setAuthorization(null)
        setAuthOpen(false)
      }

      const refreshLedger = React.useCallback(async () => {
        const data = await api('ledger', { limit: 200 })
        setLedger({ entries: Array.isArray(data.entries) ? data.entries : [], total: Number(data.total) || 0 })
      }, [api])

      React.useEffect(() => {
        if (tab !== 'evidence') return
        void refreshLedger().catch(() => {})
      }, [tab, refreshLedger])

      const openEvidence = React.useCallback(async (evidenceId) => {
        if (typeof evidenceId !== 'string' || evidenceId === '') return
        setEvidenceView({ evidenceId, loading: true })
        try {
          const data = await api('evidence_view', { evidenceId })
          setEvidenceView({ evidenceId, data: data.data, limitations: data.limitations })
        } catch (error) {
          setEvidenceView({ evidenceId, error: String(error?.message || error) })
        }
      }, [api])

      const checkReadiness = async () => {
        try {
          const data = await run('readiness', () => api('readiness'))
          setReadiness(data)
        } catch {
          /* 错误已由 run 显示 */
        }
      }

      const applyOverview = (result) => {
        setOverview(result.overview)
        if (result.target) setTarget(result.target)
        setContainer(result.container ?? null)
      }

      React.useEffect(() => {
        try {
          const saved = localStorage.getItem('rea-workbench.path')
          if (saved) setPath(saved)
        } catch { /* ignore */ }
        let alive = true
        run('status', () => api('status')).then((data) => {
          if (!alive) return
          setStatus(data.status)
          setTarget(data.target)
          if (data.creative) setCreative(data.creative)
          if (data.status?.open) {
            run('overview', () => api('overview')).then((result) => { if (alive) applyOverview(result) }).catch(() => {})
          }
        }).catch(() => {})
        return () => { alive = false }
      }, [api, run])

      React.useEffect(() => {
        if (pendingProcedure === null) return
        setFunctionSeed(pendingProcedure)
        setTab('functions')
        setPendingProcedure(null)
      }, [pendingProcedure])

      const openPath = async (targetPath) => {
        const value = String(targetPath ?? '').trim()
        if (value === '') {
          setError(t('pathRequired'))
          return false
        }
        try {
          const data = await run('open', () => api('open', {
            path: value, format, provider, architecture, entryPoint,
          }))
          setTarget(data.target)
          setStatus(data.session)
          setOverview(null)
          setTabCounts({})
          const resolved = data.target?.path || value
          setPath(resolved)
          try { localStorage.setItem('rea-workbench.path', resolved) } catch { /* ignore */ }
          try {
            const raw = localStorage.getItem('rea-workbench.recent')
            const previous = Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : []
            const next = [resolved, ...previous.filter((item) => item !== resolved)].slice(0, 8)
            localStorage.setItem('rea-workbench.recent', JSON.stringify(next))
            setRecent(next)
          } catch { /* ignore */ }
          void run('overview', () => api('overview')).then(applyOverview).catch(() => {})
          return true
        } catch {
          return false
        }
      }

      const openTarget = () => openPath(path)

      const jumpTo = async () => {
        const value = jump.trim()
        if (value === '' || !status?.open) return
        if (/^0x[0-9a-fA-F]+$/.test(value)) {
          setFunctionSeed(value)
          setTab('functions')
          return
        }
        try {
          const page = await run('procedures', () => api('procedures', { query: value, limit: 5 }))
          const item = Array.isArray(page.items) ? page.items[0] : null
          if (item) {
            setFunctionSeed(item.address)
            setTab('functions')
          }
        } catch {
          /* 错误已由 run 显示 */
        }
      }

      const localPathOf = (file) => {
        try {
          if (file && typeof file.path === 'string' && file.path !== '') return file.path
        } catch { /* Electron 旧版 File.path */ }
        try {
          const bridge = window.dsh || window.__DSH__ || window.dshAPI
          if (bridge && typeof bridge.getPathForFile === 'function') return bridge.getPathForFile(file)
          if (bridge && bridge.webUtils && typeof bridge.webUtils.getPathForFile === 'function') return bridge.webUtils.getPathForFile(file)
        } catch { /* 没有 Electron 文件桥时走上传 */ }
        return null
      }

      const uploadFile = (file) => new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', `${UPLOAD_API}?name=${encodeURIComponent(file.name || 'sample.bin')}`)
        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable) return
          setUpload({ name: file.name, progress: Math.max(1, Math.round((event.loaded / event.total) * 100)) })
        }
        xhr.onload = () => {
          let data
          try { data = JSON.parse(xhr.responseText || '{}') } catch { reject(new Error(t('invalidJson'))); return }
          if (xhr.status >= 200 && xhr.status < 300 && data.ok === true && typeof data.path === 'string') resolve(data)
          else reject(new Error(data.error || `${t('networkError')} (HTTP ${xhr.status})`))
        }
        xhr.onerror = () => reject(new Error(t('networkError')))
        xhr.onabort = () => reject(new Error(t('networkError')))
        xhr.send(file)
      })

      const handleFile = async (file) => {
        if (!file) return
        if (file.size === 0) {
          setError('文件为空，无法分析。')
          return
        }
        try {
          let targetPath = localPathOf(file)
          if (!targetPath) {
            setBusy('upload')
            setUpload({ name: file.name || 'sample.bin', progress: 0 })
            const uploaded = await uploadFile(file)
            targetPath = uploaded.path
          }
          setPath(targetPath)
          await openPath(targetPath)
        } catch (err) {
          setError(String(err?.message || err))
        } finally {
          setBusy('')
          setUpload(null)
        }
      }

      const onDragEnter = (event) => {
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current += 1
        setDragActive(true)
      }
      const onDragOver = (event) => {
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      }
      const onDragLeave = (event) => {
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragActive(false)
      }
      const onDrop = (event) => {
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current = 0
        setDragActive(false)
        const file = event.dataTransfer?.files?.[0]
        if (file) void handleFile(file)
        else setError(t('pathRequired'))
      }

      const closeTarget = async () => {
        if (!window.confirm(t('closeConfirm'))) return
        try {
          await run('close', () => api('close'))
          setTarget(null)
          setStatus({ open: false })
          setOverview(null)
          setTabCounts({})
          setTab('overview')
        } catch { /* 错误已显示 */ }
      }

      const refreshStatus = async () => {
        try {
          const data = await run('status', () => api('status'))
          setStatus(data.status)
          setTarget(data.target)
          if (data.creative) setCreative(data.creative)
          if (data.status?.open && overview === null) {
            const result = await run('overview', () => api('overview'))
            applyOverview(result)
          }
        } catch { /* 错误已显示 */ }
      }

      const toggleCreative = async () => {
        if (busy === 'creative') return
        if (creative.enabled) {
          try {
            const data = await run('creative', () => api('creative', { enabled: false }))
            setCreative(data.creative)
          } catch { /* 错误已显示 */ }
          return
        }
        const confirmed = await askConfirm({ kind: 'creative' })
        if (!confirmed) return
        try {
          const data = await run('creative', () => api('creative', { enabled: true }))
          setCreative(data.creative)
        } catch { /* 错误已显示 */ }
      }

      const openProcedure = (address) => {
        setPendingProcedure(address)
      }

      const tabs = [
        ['overview', t('overview')],
        ['analysis', t('analysisTab')],
        ['palette', t('palette')],
        ['functions', t('functions'), tabCounts.functions],
        ['strings', t('strings'), tabCounts.strings],
        ['data', t('data')],
        ['proxy', t('proxyTab')],
        ['graph', t('graph')],
        ['evidence', t('evidenceTab'), ledger.total || undefined],
        ['report', t('report')],
        ['log', t('log')],
      ]
      const busyLabel = upload
        ? `${t('uploading')} ${upload.progress}%`
        : busy === 'open'
          ? t('opening')
          : busy === 'close'
            ? t('closing')
            : busy
              ? t('loading')
              : ''

      return h('div', {
        className: 'rea-root' + (creative.enabled ? ' creative' : ''),
        onDragEnter,
        onDragOver,
        onDragLeave,
        onDrop,
      },
        h('style', null, CSS),
        h('input', {
          ref: fileInputRef,
          type: 'file',
          style: { display: 'none' },
          onChange: (event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void handleFile(file)
          },
        }),
        h('header', { className: 'rea-header' },
          h('div', { className: 'rea-logo' }, creative.enabled ? h(BoltIcon, { size: 19 }) : h(BracesIcon, { size: 19 })),
          h('div', { className: 'rea-headtext' },
            h('h1', { className: 'rea-title' }, t('title')),
            h('p', { className: 'rea-sub' }, creative.enabled ? t('creativeSubtitle') : t('subtitle'))),
          h('div', { className: 'rea-jump' },
            h('input', {
              className: 'rea-input',
              value: jump,
              placeholder: t('jumpPlaceholder'),
              onChange: (event) => setJump(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') void jumpTo() },
            }),
            h(Btn, { small: true, disabled: !status?.open, onClick: () => { void jumpTo() } }, t('jump'))),
          h('div', { className: 'rea-headactions' },
            h(AuthorizationButton, { t, authorization, onOpen: () => setAuthOpen(true) }),
            h(CreativeSwitch, {
              t,
              enabled: creative.enabled,
              busy: busy === 'creative',
              onToggle: () => { void toggleCreative() },
            }),
            h('span', { className: 'rea-pill ' + (status?.open ? 'on' : '') + (busy ? ' busy' : '') },
              h('span', { className: 'dot' }),
              busyLabel ? h('span', null, busyLabel) : h('span', null, status?.open ? t('statusOpen') : t('statusClosed'))),
            h(Btn, { small: true, icon: h(RefreshIcon, { size: 13 }), onClick: () => void refreshStatus(), disabled: !!busy }, t('refresh')),
            status?.open ? h(Btn, { small: true, kind: 'danger', icon: h(CloseIcon, { size: 13 }), onClick: () => void closeTarget(), disabled: !!busy }, t('close')) : null)),
        creative.enabled
          ? h('div', { className: 'rea-creative-banner' },
            h(BoltIcon, { size: 13 }),
            h('span', null, t('creativeOnHint')),
            h('span', { className: 'rea-grow' }),
            h('span', { className: 'rea-muted' }, `${t('riskWrite')} · ${t('riskSystem')}`),
            h('button', { type: 'button', className: 'rea-btn ghost small', onClick: () => { void toggleCreative() } }, t('creativeDisable')))
          : null,
        h('section', { className: 'rea-targetbar' },
          h('div', { className: 'rea-field rea-grow' },
            h('span', { className: 'rea-label' }, t('target')),
            h('div', { style: { display: 'flex', gap: '6px' } },
              h('input', { className: 'rea-input', value: path, placeholder: t('pathPlaceholder'), onChange: (e) => setPath(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && !busy) void openTarget() }, spellCheck: false }),
              h(Btn, { small: true, icon: h(FolderIcon, { size: 13 }), onClick: () => setBrowserOpen(true) }, t('browse')),
              h(Btn, { small: true, icon: h(FileIcon, { size: 13 }), onClick: () => fileInputRef.current?.click() }, t('localFile')))),
          h('div', { className: 'rea-field', style: { flex: '0 0 132px' } },
            h('span', { className: 'rea-label' }, t('format')),
            h('select', { className: 'rea-select', value: format, onChange: (e) => setFormat(e.target.value) },
              ['auto', 'pe', 'elf', 'mach-o', 'mach-o-universal', 'apk', 'ipa', 'asar', 'zip', 'javascript', 'source-map', 'raw-binary', 'dos-com', 'plist', 'directory', 'file'].map((value) => h('option', { key: value, value }, value === 'auto' ? t('auto') : value)))),
          h(Btn, { kind: 'primary', icon: h(PlayIcon, { size: 13 }), onClick: () => void openTarget(), disabled: !!busy || path.trim() === '' }, busy === 'open' ? t('opening') : t('open')),
          h('button', { type: 'button', className: 'rea-btn ghost small', onClick: () => setAdvanced(!advanced) }, advanced ? t('hideAdvanced') : t('advanced'))),
        advanced ? h('section', { className: 'rea-targetbar', style: { paddingTop: 0 } },
          h('div', { className: 'rea-field', style: { flex: '1 1 180px' } }, h('span', { className: 'rea-label' }, t('provider')), h('input', { className: 'rea-input', value: provider, placeholder: 'auto / ghidra / hopper', onChange: (e) => setProvider(e.target.value) })),
          h('div', { className: 'rea-field', style: { flex: '0 0 150px' } }, h('span', { className: 'rea-label' }, t('architecture')), h('input', { className: 'rea-input', value: architecture, placeholder: 'x86_64', onChange: (e) => setArchitecture(e.target.value) })),
          h('div', { className: 'rea-field', style: { flex: '0 0 150px' } }, h('span', { className: 'rea-label' }, t('entryPoint')), h('input', { className: 'rea-input', value: entryPoint, placeholder: '0x140001000', onChange: (e) => setEntryPoint(e.target.value) }))) : null,
        upload ? h('div', { className: 'rea-upload' },
          h('span', { className: 'rea-inline' }, h('span', { className: 'rea-spin' }), `${t('uploading')} ${upload.progress}%`),
          h('span', { className: 'mono', style: { maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, upload.name || ''),
          h('div', { className: 'rea-progress' }, h('i', { style: { width: `${upload.progress}%` } }))) : null,
        error ? h('div', { className: 'rea-banner' }, h(WarningIcon, { size: 14 }), h('span', { className: 'rea-grow' }, error), h('button', { type: 'button', className: 'rea-btn ghost small', onClick: () => setError('') }, h(CloseIcon, { size: 12 }))) : null,
        h('nav', { className: 'rea-tabs' }, tabs.map(([id, label, count]) => h('button', {
          type: 'button', key: id, className: 'rea-tab' + (tab === id ? ' active' : ''),
          onClick: () => setTab(id),
        }, label, count !== undefined ? h('span', { className: 'count' }, String(count)) : null))),
        h(ErrorBoundary, null,
          h('main', { className: 'rea-body' },
          !status?.open && tab !== 'log' && tab !== 'palette'
            ? h('div', { className: 'rea-empty' },
              h('h3', null, t('noTarget')),
              h('p', null, t('noTargetHint')),
              h('p', { className: 'rea-muted' }, t('openHint')),
              h('div', { className: 'rea-actions', style: { marginTop: '12px' } },
                h(Btn, { small: true, icon: h(FileIcon, { size: 13 }), onClick: () => fileInputRef.current?.click() }, t('localFile')),
                h(Btn, { small: true, icon: h(FolderIcon, { size: 13 }), onClick: () => setBrowserOpen(true) }, t('browse'))))
            : tab === 'overview'
              ? (overview ? h(OverviewTab, { t, overview, status, target, container, recent, onOpenRecent: openPath, onNavigate: setTab, onReport: () => setTab('report'), onReadiness: checkReadiness })
                : h('div', { className: 'rea-empty' }, h('p', null, busy ? t('loading') : t('emptyOverview'))))
              : tab === 'analysis'
                ? h(AnalysisTab, { t, api, run, status, creative, onConfirm: (payload) => askConfirm({ kind: 'invoke', ...payload }) })
                : tab === 'palette'
                ? h(PaletteTab, {
                  t, api, status, creative,
                  onConfirm: (payload) => askConfirm({ kind: 'invoke', ...payload }),
                  onEnableCreative: () => { void toggleCreative() },
                  onViewEvidence: openEvidence,
                })
                : tab === 'functions'
                ? h(FunctionsTab, {
                  t, api, run, status, seed: functionSeed, onOpenProcedure: openProcedure,
                  onReport: () => setTab('report'),
                  onCount: (n) => setTabCounts((prev) => (prev.functions === n ? prev : { ...prev, functions: n })),
                })
                : tab === 'strings'
                  ? h(StringsTab, {
                    t, api, run, status,
                    onCount: (n) => setTabCounts((prev) => (prev.strings === n ? prev : { ...prev, strings: n })),
                  })
                  : tab === 'data'
                    ? h(DataTab, { t, api, run, status })
                    : tab === 'proxy'
                      ? h(ProxyTab, { t, api, run, status, creative, onConfirm: (payload) => askConfirm({ kind: 'invoke', ...payload }) })
                      : tab === 'graph'
                      ? h(GraphTab, { t, api, run, status, onOpenProcedure: openProcedure })
                      : tab === 'evidence'
                        ? h(EvidenceTab, { t, ledger, onView: openEvidence, onRefresh: refreshLedger })
                        : tab === 'report'
                          ? h(ReportTab, { t, api, run, status })
                          : h(LogTab, { t, api, run, status }))),
        dragActive ? h('div', { className: 'rea-drop' },
          h('div', { className: 'rea-drop-card' },
            h(FolderIcon, { size: 30 }),
            h('strong', null, t('dropTitle')),
            h('span', null, t('dropHint')))) : null,
        browserOpen ? h(BrowserModal, {
          t, api, run,
          initialPath: path.trim() || '',
          onPick: (picked) => { setPath(picked); setBrowserOpen(false) },
          onClose: () => setBrowserOpen(false),
        }) : null,
        authOpen
          ? h(AuthorizationModal, {
            t,
            authorization,
            onSave: saveAuthorization,
            onRevoke: revokeAuthorization,
            onClose: () => setAuthOpen(false),
          })
          : null,
        evidenceView
          ? h(InfoModal, {
            t,
            title: `${t('evidenceViewTitle')} · ${String(evidenceView.evidenceId).slice(0, 20)}…`,
            loading: evidenceView.loading === true,
            error: evidenceView.error,
            value: evidenceView.data,
            onClose: () => setEvidenceView(null),
          })
          : null,
        readiness
          ? h(InfoModal, {
            t,
            title: t('readinessTitle'),
            value: readiness,
            onClose: () => setReadiness(null),
          })
          : null,
        confirmState
          ? h(ConfirmDialog, {
            t,
            danger: confirmState.kind !== 'creative',
            title: confirmState.kind === 'creative' ? t('creativeTitle') : t('creativeConfirmTitle'),
            confirmLabel: confirmState.kind === 'creative' ? t('creativeEnable') : t('confirmRun'),
            cancelLabel: t('cancel'),
            body: confirmState.kind === 'creative'
              ? h(CreativeConfirmBody, { t })
              : h(InvokeConfirmBody, { t, tool: confirmState.tool, risk: confirmState.risk, args: confirmState.args }),
            onConfirm: () => settleConfirm(true),
            onCancel: () => settleConfirm(false),
          })
          : null)
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'rea-workbench: client dictionaries')
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 6,
        label: () => t('nav'),
        locale: NS,
      }, (owner) => h(Icon, { size: owner?.size ?? 16 },
        h('path', { d: 'M4 7h7M4 12h4M4 17h7' }),
        h('circle', { cx: 15.5, cy: 13.5, r: 4.5 }),
        h('path', { d: 'm19 17 3 3' })))), 'rea-workbench: sidebar icon')
      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      }, () => h(ErrorBoundary, null, h(Workbench, { t })))), 'rea-workbench: main panel')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
