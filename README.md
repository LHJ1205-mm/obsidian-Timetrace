# Timetrace

> 把你的日记和笔记按日期铺成月历网格，格子里显示摘要，点击即看即写。

[![Obsidian](https://img.shields.io/badge/Obsidian-1.5+-4b8?style=flat-square&logo=obsidian&logoColor=white)](https://obsidian.md)
[![Version](https://img.shields.io/github/v/release/LHJ1205-mm/obsidian-Timetrace?style=flat-square)](https://github.com/LHJ1205-mm/obsidian-Timetrace/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)](LICENSE)

一个 Obsidian 第三方插件，把散落的日记和笔记按日期汇总到一个月历视图里。桌面和手机端都能流畅使用。

## 📸 预览

**桌面端（浅色）：**

![screenshot-desktop-empty](doc/screenshot-desktop-empty.png)

**桌面端（有数据时）：**

![screenshot-desktop-filled](doc/screenshot-desktop-filled.png)

**手机端：**

<div align="center">
  <img src="doc/screenshot-mobile-1.jpg" alt="screenshot-mobile-1" width="260" style="display:inline-block;margin-right:16px;" />
  <img src="doc/screenshot-mobile-2.jpg" alt="screenshot-mobile-2" width="260" style="display:inline-block;" />
</div>

## ✨ 功能

- **月历网格视图**：7 列网格展示当月日历，每个日期格子里直接显示当天的日记/笔记摘要
- **多文件夹汇总**：可配置多个母文件夹（如 `我的日记`、`读书摘录`），自动扫描其下一级子文件夹
- **按日期联动**：
  - 同一天有多篇日记/笔记 → 格子里按 `1. 2. 3.` 依次列出
  - 日记文件 → 显示前 N 字摘要
  - 其他笔记 → 显示文件标题
- **点开即看即写**：
  - 点击已有内容的格子 → 直接打开对应文件
  - 点击空格子 → 自动创建当天的日记文件并打开
- **文件夹筛选下拉**：顶部工具条可快速切换查看某个文件夹的内容
- **手机端适配**：格子固定 140px 宽，超出屏幕时整体左右滑动；自动避让状态栏安全区

## 📦 安装

### 方式一：BRAT（推荐）

1. 在 Obsidian 安装 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 插件
2. BRAT 里选择 `Add Beta plugin`
3. 填入本仓库地址：`https://github.com/LHJ1205-mm/obsidian-Timetrace`
4. 启用 Timetrace

### 方式二：手动安装

1. 下载本仓库最新 Release 的 `main.js`、`manifest.json`、`styles.css`
2. 放到你的 vault 下：`<vault>/.obsidian/plugins/time-trace/`
3. 在 Obsidian 设置 → 第三方插件里启用 Timetrace

## ⚙️ 配置

打开 设置 → 第三方插件 → Timetrace：

| 配置项 | 说明 | 默认值 |
|---|---|---|
| 新建日记的保存文件夹 | 点击空格子新建日记时，文件保存到哪个路径 | `我的日记` |
| 日历展示的文件夹（母文件夹） | 要在日历上展示的文件夹路径，多个用换行分隔；留空则不展示 | 空 |
| 摘要字数 | 每条日记在格子里显示多少字 | `20` |
| 每周起始 | 周一 / 周日 | 周一 |
| 显示星期表头 | 是否在月历上方显示「一 二 三 四 五 六 日」 | 是 |

## 🚀 使用

1. 启用插件后，点击左侧 ribbon 上的日历图标，或命令面板搜「打开 Timetrace」
2. 顶部工具条：`[ 全部 ▾ ] | ‹ 2026年12月 › 今天 ... ↻ 刷新`
3. 点击格子查看/创建当天的日记

## 🛠 开发

本插件为纯 JavaScript，无需打包工具：
