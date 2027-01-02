---
name: rea-platform-routing
description: 【平台】按目标类型选对工具：PE/ELF/Mach-O/APK/IPA/JS/托管/WASM/固件/抓包/数据库/崩溃转储
whenToUse: 分诊确认了目标格式，或 REA 的通用函数工具解释不了目标结构时
category: 平台
tags: [rea, formats, pe, macho, apk, javascript, managed, firmware]
enabled: true
---

# 按格式选工具

先用 `inspect_artifact` 看容器（zip/apk/ipa/asar/dmg/pkg 等）的完整清单、哈希与完整性矛盾；
`detail=summary` 先看身份与计数，再用 `inspect_analysis_view` 分页看具体条目。

## PE / Windows

| 需求 | 工具 |
| --- | --- |
| 资源树（图标/版本/清单） | `inspect_pe_resources { "path": "<exe>" }` |
| 段/节/重定位/入口 | `inspect_binary_layout { "path": "<exe>" }` |
| 导入/导出/节表 | `inspect_with_objdump { "path": "...", "operation": "file_headers" \| "section_headers" \| "symbols" }` |
| 签名/清单 | `inspect_signature`（需作为当前 Mach-O 目标） |

## ELF / Linux

`inspect_binary_layout` 看段/节/符号/REL/RELA/RELR；`inspect_with_objdump` 做补充（objdump 是需要单独配置的工具，属于系统操作）。
Go 二进制看 `inspect_go_binary`，Rust 看 `inspect_rust_binary`（.dep-v0 依赖树）。

## Mach-O / Apple

| 需求 | 工具 |
| --- | --- |
| 架构切片、加载命令、依赖、导入导出 | `inspect_macho`（大目标用 summary + 分页） |
| dyld 解析 @rpath/@loader_path | `trace_dylib_resolution { "roots": [...] }` |
| 代码签名/entitlements/hardened runtime | `inspect_signature` |
| Storyboard/NIB 连接 | `decode_interface_builder` |
| Assets.car | `inspect_asset_catalog` |
| NSKeyedArchiver | `inspect_keyed_archive { "path": "<相对 bundle 的路径>" }` |
| Swift 类型/符号 | `analyze_swift_types`、`demangle_swift`、`get_objc_classes`、`get_objc_protocols` |

## Android / APK

| 需求 | 工具 |
| --- | --- |
| 包名/SDK/权限/组件 | `inspect_android_package { "path": "<apk>" }` |
| 解码 manifest 与字符串资源 | `decode_android_resources` |
| 类清单/类结构/方法反编译 | `search_android_classes` → `inspect_android_class` → `inspect_android_method` |
| Flutter | `identify_flutter_build`、`inspect_dart_aot` |
| 方法引用 | `trace_android_references` |
| 动态设备 | 见 `rea-runtime`（adb 工具，系统操作） |

> APK 是容器：`open` 后 `overview` 返回容器清单，原生函数/字符串动作会报 `CONTAINER_TARGET`；要看 `lib/<abi>/*.so`，先用 `extract_artifact` 解包（系统操作），再对解出的 `.so` 单独 `open`。

## 其他 REA 目标（按需）

| 目标 | 工具 |
| --- | --- |
| Go 二进制元数据 | `inspect_go_binary`（无需 Go） |
| Rust cargo-auditable | `inspect_rust_binary`（无需 Rust） |
| SQLite 数据库 | `inspect_sqlite_database`（默认只读 schema；选表取样） |
| WebAssembly | `inspect_wasm_artifact`（需 WABT） |
| EVM 字节码 | `inspect_evm_interface`（raw/hex，不出网） |
| 固件 | `inspect_firmware_regions` / `extract_firmware`（Linux + Binwalk/Unblob） |
| 抓包字段/摘要/回放 | `inspect_packet_fields` → `inspect_packet_capture` / `inspect_pcap_capture` |
| 逻辑信号 | `inspect_signal_decoders` → `decode_signal_recording` |
| PE 证书/资源 | `inspect_pe_certificates` / `inspect_pe_resources` |
| 离线 ELF 布局/加固 | `inspect_binary_layout`（pwntools，Linux x64） |
| 记录的崩溃 | `inspect_recorded_crash` |
| APK 签名 | `inspect_apk_signature` |

平台提示：Windows 上 Hopper 不受支持；Ghidra 可用（Windows P0）；IDA/Kuna 需要在本机配置后用 `provider_id` 选择；APK/JS/.NET 不需要原生提供器。打不开时先跑 `rea_workbench action=readiness` 看提供器与工具可用性。

## JavaScript / Electron

`analyze_javascript_application` 建应用图；`analyze_web_bundle` 从已捕获页面推导 chunk/路由；
`inspect_electron_fuses` 看 fuse 状态；`export_web_scripts` / `recover_javascript_sources` 落盘源码（系统操作）；
运行时用 `observe_javascript_runtime` / `reconcile_javascript_runtime`。打包成 asar 的先用 `inspect_artifact` 展开。

## .NET / 托管

`inspect_managed_artifact`（身份/MVID）→ `inspect_managed_members`（类型/方法/字段/调用边，可 `type_names` 限定范围）→
`inspect_managed_native_boundaries`（P/Invoke 声明）；重建用 `import_managed_reconstruction`（写操作）。

## WASM / EVM / 数据库 / 抓包 / 崩溃

- WASM：`inspect_wasm_artifact`（summary 先看，再分页 imports/exports/wat）。
- EVM：`inspect_evm_interface`（纯静态，不连链）。
- SQLite：`inspect_sqlite_database`（指定 table/columns 才有行样本）。
- HAR/SAZ/qlog：`inspect_web_network_capture`；PCAP：`inspect_pcap_capture` 或 `inspect_packet_capture`。
- Core dump：`inspect_recorded_crash`。
- 固件：`inspect_firmware_regions` 找签名候选 → `extract_firmware` 解包（系统操作）→ 对解出的 ELF/文件再走上面。

## 约束

- 这些 inspect 工具是**只读解析**，不会提供运行时行为；结论只能到“文件里有什么”。
- 需要外部工具（objdump、tshark、sigrok、wine 等）的工具属于系统操作，需创造模式；工具缺失时如实报告，不要假装成功。
- 平台解析失败先看 limitations：不支持的容器、加密、截断、未安装工具是不同原因。
