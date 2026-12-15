const { Plugin, PluginSettingTab, Setting, ItemView, Notice } = require("obsidian");

const VIEW_TYPE = "diary-timeline-view";
const ICON = "calendar-range";

const WEEKDAY_NAMES_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

const DEFAULT_SETTINGS = {
  folder: "我的日记",          // 写入位置（创建新日记时用）
  readFolders: "",            // 读取展示的文件夹，默认空（需用户自己配置）
  previewLength: 20,
  weekStartsOn: 1, // 0 = 周日, 1 = 周一
  showWeekdayHeader: true,
};

function normalizeFolderPath(folderPath) {
  return (folderPath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

// 把用户输入的字符串拆成多个文件夹路径
function parseFolderList(input) {
  if (!input) return [];
  return input
    .split(/[\n,;，；]+/)
    .map((s) => normalizeFolderPath(s.trim()))
    .filter((s) => s.length > 0);
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function getDaysInMonth(y, m) {
  switch (m) {
    case 2: return isLeapYear(y) ? 29 : 28;
    case 4: case 6: case 9: case 11: return 30;
    default: return 31;
  }
}

function todayDate() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

// 兼容：2026-04-22 / 2026_04_22 / 2026.04.22 / 4月22日 / 04-22
function parseDateFromBasename(basename) {
  let m = basename.match(/(\d{4})\s*[-_/.年]\s*(\d{1,2})\s*[-_/.月]\s*(\d{1,2})\s*日?/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y >= 1970 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return { year: y, month: mo, day: d };
    }
  }
  return null;
}

// 从 frontmatter 里提取 date 字段
function parseDateFromFrontmatter(markdown) {
  const m = markdown.match(/^---[\s\S]*?---/);
  if (!m) return null;
  const fm = m[0];
  // date: 2026-05-15
  let dm = fm.match(/date\s*:\s*["']?(\d{4})[-/_/.年](\d{1,2})[-/_/.月](\d{1,2})/);
  if (dm) {
    const y = Number(dm[1]), mo = Number(dm[2]), d = Number(dm[3]);
    if (y >= 1970 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return { year: y, month: mo, day: d };
    }
  }
  return null;
}

// 从 Date 对象拆出年月日
function dateToYMD(date) {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

function weekdayIndex(y, m, d, weekStartsOn) {
  const base = new Date(y, m - 1, d).getDay(); // 0=周日
  return (base + 7 - weekStartsOn) % 7;
}

function extractPreview(markdown, maxLen) {
  let s = markdown || "";
  s = s.replace(/^---[\s\S]*?---\s*/, "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/^\s*\|.*\|\s*$/gm, "");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/!\[\[[^\]]*\]\]/g, "");
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  s = s.replace(/\[\[([^\]]+)\]\]/g, "$1");
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  s = s.replace(/^\s{0,3}[-*+]\s+\[[ xX]\]\s*/gm, "");
  s = s.replace(/^\s{0,3}#+\s*/gm, "");
  s = s.replace(/[*_~`]{1,3}([^*_~`]+)[*_~`]{1,3}/g, "$1");
  s = s.replace(/\s+/g, " ").trim();
  if (s.length > maxLen) s = s.slice(0, maxLen).replace(/\s+$/u, "") + "…";
  return s;
}

class TimelineView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf, plugin);
    this.plugin = plugin;
    const t = todayDate();
    this.state = { year: t.year, month: t.month, activeFolder: "" };
    this.diaryMap = new Map();
    this.availableFolders = [];
    this.folderLabels = {};
    this.loading = false;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return "Timetrace"; }
  getIcon() { return ICON; }

  async onOpen() {
    // 先同步渲染骨架，保证即使异步读取失败也能看到 grid
    this.render();
    await this.refresh();
  }

  async onClose() {}

  async refresh() {
    if (this.loading) return;
    this.loading = true;
    try {
      await this.loadDiaries();
      console.log("[Diary Timeline] loaded", this.diaryMap.size, "entries");
    } catch (e) {
      console.error("[Diary Timeline] load failed", e);
      new Notice("Diary Timeline: 加载日记失败 " + (e?.message || e));
    } finally {
      this.loading = false;
    }
    // 无论成功失败，都重渲染一次（grid 至少会出来）
    this.render();
  }

  // 把配置里的每个「母文件夹」展开成 [母文件夹本身 + 它所有一级子文件夹]
  // 返回 [{ path, label }]，label 是最后一段路径名
  expandFolders(roots) {
    const result = [];
    const seen = new Set();
    for (const root of roots) {
      // 母文件夹本身
      if (!seen.has(root)) {
        seen.add(root);
        result.push({ path: root, label: root.split("/").pop() || root });
      }
      // 它的一级子文件夹
      const folder = this.app.vault.getAbstractFileByPath(root);
      if (folder && folder.children) {
        for (const child of folder.children) {
          if (child.children && !seen.has(child.path)) {
            seen.add(child.path);
            result.push({ path: child.path, label: child.path.split("/").pop() || child.path });
          }
        }
      }
    }
    return result;
  }

  async loadDiaries() {
    const settings = this.plugin.settings;
    const roots = parseFolderList(settings.readFolders);
    const expanded = this.expandFolders(roots); // [{path, label}]
    this.availableFolders = expanded.map((f) => f.path);
    this.folderLabels = {}; // path -> label
    for (const f of expanded) this.folderLabels[f.path] = f.label;

    // 如果当前激活的文件夹不在展开列表里，回退到「全部」
    if (this.state.activeFolder && !this.availableFolders.includes(this.state.activeFolder)) {
      this.state.activeFolder = "";
    }

    // 实际要扫描的路径前缀
    const scanPrefixes = this.state.activeFolder
      ? [this.state.activeFolder]
      : roots;

    const all = this.app.vault.getMarkdownFiles();
    let files;
    if (scanPrefixes.length === 0) {
      files = all;
    } else {
      files = all.filter((f) =>
        scanPrefixes.some((p) => f.path === p || f.path.startsWith(p + "/"))
      );
    }
    console.log("[Diary Timeline] activeFolder =", JSON.stringify(this.state.activeFolder),
      "| scan =", JSON.stringify(scanPrefixes),
      "| matched =", files.length);

    const map = new Map();
    const diaryRoot = normalizeFolderPath(settings.folder);

    for (const file of files) {
      try {
        const content = await this.app.vault.cachedRead(file);

        // 判断是否是「日记文件夹」里的文件
        const isDiary = diaryRoot && (file.path === diaryRoot || file.path.startsWith(diaryRoot + "/"));

        // 日记 → 展示内容摘要；其他文件 → 展示标题（文件名）
        const preview = isDiary
          ? extractPreview(content, settings.previewLength)
          : file.basename;

        // 解析日期：1) 文件名 → 2) frontmatter date → 3) 文件创建时间
        let d = parseDateFromBasename(file.basename);
        if (!d) d = parseDateFromFrontmatter(content);
        if (!d && file.stat && file.stat.ctime) d = dateToYMD(new Date(file.stat.ctime));
        if (!d) continue;

        // 找出这个文件属于哪个可筛选项
        let sourceFolder = "";
        for (const p of this.availableFolders) {
          if (file.path === p || file.path.startsWith(p + "/")) {
            sourceFolder = p;
            break;
          }
        }
        const key = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push({
          file,
          preview,
          sourceFolder,
          isDiary,
        });
      } catch (e) {
        console.warn("[Diary Timeline] skip", file.path, e?.message || e);
      }
    }
    // 同一天的多条按 sourceFolder 排序，保证顺序稳定
    for (const arr of map.values()) {
      arr.sort((a, b) => (a.sourceFolder || "").localeCompare(b.sourceFolder || ""));
    }
    this.diaryMap = map;
  }

  shiftYear(delta) {
    this.state.year += delta;
    this.render();
  }

  shiftMonth(delta) {
    let m = this.state.month + delta;
    let y = this.state.year;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    this.state.month = m;
    this.state.year = y;
    this.render();
  }

  goToday() {
    const t = todayDate();
    this.state.year = t.year;
    this.state.month = t.month;
    this.render();
  }

  render() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("dt-root");

    this.renderToolbar(containerEl);
    this.renderGrid(containerEl);
    this.renderFooter(containerEl);
  }

  renderToolbar(root) {
    const bar = root.createDiv("dt-toolbar");

    // 文件夹筛选下拉（始终显示）
    const select = bar.createEl("select", { cls: "dt-select" });
    const allOpt = select.createEl("option", { value: "" });
    allOpt.setText(this.availableFolders.length > 0 ? "全部" : "全部（未配置）");
    for (const f of this.availableFolders) {
      const opt = select.createEl("option", { value: f });
      opt.setText(this.folderLabels[f] || f);
    }
    select.value = this.state.activeFolder;
    select.addEventListener("change", async () => {
      this.state.activeFolder = select.value;
      await this.refresh();
    });
    bar.createDiv("dt-toolbar-sep");

    // 未配置展示文件夹时，在工具条下方显示引导提示
    if (this.availableFolders.length === 0) {
      const tip = bar.createDiv("dt-toolbar-tip");
      tip.setText("💡 可在 设置 → Timetrace → 「日历展示的文件夹」 里配置要展示哪些目录");
    }

    // 单一日期块：左箭头(-1月) + "2026年9月" + 右箭头(+1月)
    bar.createEl("button", { text: "‹", cls: "dt-btn dt-nav-btn" })
      .addEventListener("click", () => this.shiftMonth(-1));
    const dateLabel = bar.createDiv("dt-date-label");
    dateLabel.setText(`${this.state.year}年${this.state.month}月`);
    bar.createEl("button", { text: "›", cls: "dt-btn dt-nav-btn" })
      .addEventListener("click", () => this.shiftMonth(1));

    // 今天
    bar.createEl("button", { text: "今天", cls: "dt-btn dt-today-btn" })
      .addEventListener("click", () => this.goToday());

    // 右侧间隔
    bar.createDiv("dt-toolbar-spacer");

    // 刷新
    bar.createEl("button", { text: "↻ 刷新", cls: "dt-btn" })
      .addEventListener("click", () => this.refresh());
  }

  renderGrid(root) {
    const settings = this.plugin.settings;
    const weekStartsOn = settings.weekStartsOn;

    // 单独的滚动容器：周表头 + 月历一起放在这里
    // 工具条（上）和 footer（下）保持不动
    const scrollArea = root.createDiv("dt-scroll-area");

    // 周表头
    if (settings.showWeekdayHeader) {
      const head = scrollArea.createDiv("dt-week-header");
      for (let i = 0; i < 7; i++) {
        const wdIndex = (weekStartsOn + i) % 7;
        const label = WEEKDAY_NAMES_ZH[wdIndex].replace("周", "");
        const labelEl = head.createDiv("dt-week-label");
        labelEl.setText(label);
      }
    }

    const grid = scrollArea.createDiv("dt-grid");

    const { year, month } = this.state;
    const daysInMonth = getDaysInMonth(year, month);
    const offset = weekdayIndex(year, month, 1, weekStartsOn);
    const t = todayDate();

    // 月首空占位（不显示上一月日期）
    for (let i = 0; i < offset; i++) {
      grid.createDiv("dt-cell is-empty");
    }

    // 只画当月格子
    for (let d = 1; d <= daysInMonth; d++) {
      const cell = grid.createDiv("dt-cell");
      if (year === t.year && month === t.month && d === t.day) {
        cell.addClass("is-today");
      }
      this.fillCell(cell, year, month, d, true);
    }
  }

  fillCell(cell, y, m, d, inCurrentMonth) {
    const key = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const entries = this.diaryMap.get(key) || [];

    // 顶部：日期数字
    const top = cell.createDiv("dt-cell-top");
    const numEl = top.createDiv("dt-day-num");
    numEl.setText(String(d));

    if (entries.length === 0) {
      // 占位
      const phEl = cell.createDiv("dt-cell-placeholder");
      phEl.setText(inCurrentMonth ? "记点什么…" : "");
      cell.addEventListener("click", () => {
        this.createOrOpenDiary(y, m, d);
      });
      return;
    }

    cell.addClass("is-filled");

    // 内容滚动容器（让多条标题在格子内独立滚动）
    const body = cell.createDiv("dt-cell-body");

    // 多条按 1、2、3 序号展示（序号和文字同一行）
    entries.forEach((entry, idx) => {
      const line = body.createDiv("dt-cell-entry");
      if (!entry.isDiary) line.addClass("is-title");
      line.setText(`${idx + 1}. ${entry.preview || "(空)"}`);
      line.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.app.workspace.openLinkText(entry.file.path, "", false);
      });
    });
  }

  async createOrOpenDiary(y, m, d) {
    const settings = this.plugin.settings;
    const prefix = normalizeFolderPath(settings.folder);

    // 未配置「新建日记的保存文件夹」→ 弹提示让用户去设置
    if (!prefix) {
      new Notice("请先到 设置 → Timetrace → 配置「新建日记的保存文件夹」", 6000);
      this.app.setting.open();
      this.app.setting.openTabById("diary-timeline");
      return;
    }

    const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const filename = `${dateStr}.md`;
    const targetPath = prefix ? `${prefix}/${filename}` : filename;

    // 检查是否已存在
    const existing = this.app.vault.getAbstractFileByPath(targetPath);
    if (existing) {
      this.app.workspace.openLinkText(targetPath, "", false);
      return;
    }

    // 创建新日记文件
    try {
      const content = `---
date: ${dateStr}
---

# ${dateStr}

`;
      await this.app.vault.create(targetPath, content);
      new Notice(`已创建 ${filename}`);
      await this.refresh();
      this.app.workspace.openLinkText(targetPath, "", false);
    } catch (e) {
      console.error("[Diary Timeline] create failed", e);
      new Notice("创建日记失败: " + (e?.message || e));
    }
  }

  renderFooter(root) {
    let total = 0;
    let monthCount = 0;
    const monthPrefix = `${this.state.year}-${String(this.state.month).padStart(2, "0")}-`;
    for (const [k, arr] of this.diaryMap) {
      total += arr.length;
      if (k.startsWith(monthPrefix)) monthCount += arr.length;
    }
    const footer = root.createDiv("dt-footer");
    const statsEl = footer.createSpan("dt-footer-stats");
    statsEl.setText(`累计已记 ${total} 篇 · 当前月已记 ${monthCount} 篇`);
  }
}

class TimelineSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("新建日记的保存文件夹")
      .setDesc("点击空格子新建日记时，文件会保存到这个路径（例如 05 我的日记）。")
      .addText((text) =>
        text.setPlaceholder("05 我的日记")
          .setValue(this.plugin.settings.folder)
          .onChange(async (value) => {
            this.plugin.settings.folder = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("日历展示的文件夹（母文件夹）")
      .setDesc("填一个或多个母文件夹（用逗号或换行分隔）。插件会自动把它和它的所有一级子文件夹都列到筛选下拉里。留空则扫描整个 vault。")
      .addTextArea((text) => {
        text.inputEl.rows = 3;
        text.setPlaceholder("05 我的日记\n10 工作日记")
          .setValue(this.plugin.settings.readFolders)
          .onChange(async (value) => {
            this.plugin.settings.readFolders = value;
            await this.plugin.saveSettings();
            // 配置变化后，刷新所有已打开的视图
            for (const leaf of this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)) {
              if (leaf.view instanceof TimelineView) leaf.view.refresh();
            }
          });
      });

    new Setting(containerEl)
      .setName("摘要字数")
      .setDesc("格子里展示的开头文字数量，默认 20。")
      .addText((text) =>
        text.setPlaceholder("20")
          .setValue(String(this.plugin.settings.previewLength))
          .onChange(async (value) => {
            const n = Number.parseInt(value, 10);
            if (Number.isInteger(n) && n > 0 && n <= 120) {
              this.plugin.settings.previewLength = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("每周起始日")
      .setDesc("选择日历第一列是周一还是周日。")
      .addDropdown((drop) =>
        drop.addOption("1", "周一")
          .addOption("0", "周日")
          .setValue(String(this.plugin.settings.weekStartsOn))
          .onChange(async (value) => {
            this.plugin.settings.weekStartsOn = Number(value);
            await this.plugin.saveSettings();
          })
      );
  }
}

class DiaryTimelinePlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.registerView(VIEW_TYPE, (leaf) => new TimelineView(leaf, this));

    this.addRibbonIcon(ICON, "Timetrace", () => this.activateView());

    this.addCommand({
      id: "open-diary-timeline",
      name: "打开 Timetrace",
      callback: () => this.activateView(),
    });

    this.addSettingTab(new TimelineSettingTab(this.app, this));

    const refresh = () => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view instanceof TimelineView) leaf.view.refresh();
      }
    };
    this.registerEvent(this.app.vault.on("modify", refresh));
    this.registerEvent(this.app.vault.on("create", refresh));
    this.registerEvent(this.app.vault.on("delete", refresh));
  }

  async onunload() {}

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async activateView() {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
    const leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(
      this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]
    );
  }
}

module.exports = DiaryTimelinePlugin;
