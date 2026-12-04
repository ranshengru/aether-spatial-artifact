# pro-word-docx

面向中文及中英双语 Word（`.docx`）文档的 Agent Skill——产出读起来像人写的正稿，发给别人用 Microsoft Word 或 WPS 打开也能顺手修改。

> **环境速览**：静态体检零依赖（纯 Python 标准库）｜新建 `.docx` 需 `python-docx` + `pillow`｜视觉渲染完整路径支持 macOS + 本机 Word + `pdftoppm`，Linux 与 Windows（WSL / Git Bash）可降级至 LibreOffice + `pdftoppm`。

---

## 为什么做这个 Skill

直接让通用 AI 写或改一份正式 `.docx` 文档，常见四类问题：

1. **文案像免责声明，改稿不敢动结构**：正文充斥“值得注意的是”“赋能”和反复找补的长括号。拿到结构跑偏的旧稿，模型只敢顺着原段落换近义词，很少指出硬伤或推倒重写。
2. **版面破绽明显**：打开是默认等线字体配高饱和蓝标题，正文里漏出 `**加粗**` 或 `` `代码` `` 残片。目录不会自动刷新，文件属性里的作者栏还留着 `python-docx`。
3. **图表与公式将就**：配图带着宽白边占掉半页，图内字号小到难以辨认。数学符号写成 `<=`、`+/-`、`x^2`，或者直接把公式截成不可编辑的模糊图片。
4. **发给别人改不动**：为了凑版面塞入浮动文本框、多层嵌套表或锁死的内容控件，在 Word 或 WPS 里光标难选中、一删字就整页错位；章末和末页也常挂着一两行孤立尾行。

### 文风对照（改前 vs 改后）

- **常见 AI 原稿**：`值得注意的是，针对紧凑宿舍场景下的静态杂波干扰痛点，本系统致力于打造四层质量门控闭环（非临床替代，不含研发与认证费用），显著提升了系统鲁棒性。`
- **本技能改后**：`宿舍上铺净高 60–75 cm，金属床架会产生持续静态回波，容易把空床误判为深睡。我们在端云之间设了四级过滤，实测空床误判率从 100% 降至 0%。`（具体数值回填自原始实验记录，合规与成本口径集中写入文首说明，正文不再重复找补。）

### 排版成品实拍（Microsoft Word 导出渲染）

下图由 `docx_kit.py` 直接生成 `.docx`，经本机 Microsoft Word 刷新自动目录并导出 PDF 后转为 PNG（经典黑白灰、段落左边框强调块、Word 原生 OMML 编号公式、无竖线三线表、代码画图裁白边双图并排、左图右文与等宽代码块）：

![Microsoft Word 成品双页实拍](./sample-preview.png)

<details>
<summary>展开查看封面与 Word 自动目录页（page-1 / page-2）</summary>

| 封面（无页眉页脚、无浮动文本框） | Word 原生自动目录（右键更新域直接出页码） |
| :---: | :---: |
| ![封面实拍](./page-1.png) | ![自动目录实拍](./page-2.png) |

</details>

---

## 快速开始

### 1. 零依赖 10 秒体验静态体检

`audit_docx.py` 仅使用 Python 标准库，无需安装任何第三方包，克隆仓库后即可体检现有 `.docx` 文档：

```bash
git clone https://github.com/ranshengru/pro-word-docx.git /tmp/pro-word-docx
python3 /tmp/pro-word-docx/scripts/audit_docx.py path/to/your.docx
```

真实终端输出格式示例：

```text
=== DOCX 静态体检报告: proposal-v10.docx ===
体积: 6.47 MB | 段落: 689 | 数据表: 17 | 标题: 无
字体: ['Times New Roman', '仿宋'] | 字号(pt): [8.0, 9.5, 10.5, 12.0, 14.0, 18.0, 24.0]

[ERRORS: 4]
  ❌ OOXML 元素顺序错误: <w:tblPr> 中 <w:tblBorders> 出现在 <w:tblLook> 之后（可能导致 Word 弹窗报错）
  ❌ 正文未检测到任何内置标题样式 (Heading 1/2/3)，Word 导航窗格和自动目录将无法工作
  ❌ 检测到 Markdown / 原始 LaTeX 残留 (1+ 处): Markdown 行内代码 (`...`): 「`deploy_config`」
  ❌ 正文引用了不存在的图编号: ['图 7']

[WARNINGS: 3]
  ⚠️  存在连续 3 个空回车段落（共 26 个空段），请改用段前/段后距或分页符
  ⚠️  长解释/防杠括号较多 (171 处 ≥10字)，请检查是否可删除或集中到边界说明
  ⚠️  存在 16 段超过 220 字的长段落（文字墙风险），建议拆分或转为图表

>>> 静态门禁结果: FAIL (Errors=4, Warnings=3)
```

### 2. 安装为 Agent Skill 并触发使用

**第一步：克隆到对应宿主的 skills 目录**（安装后新开对话即可自动发现；支持项目级目录的宿主也可直接克隆到当前仓库的 `.agents/skills/pro-word-docx`）：

| Agent 宿主 | 常见全局安装路径 | 独立审稿子代理支持 |
| :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/config/skills/pro-word-docx` | 支持多路并行子代理（完整体验） |
| **Claude Code** | `~/.claude/skills/pro-word-docx` | 支持独立子代理（完整体验） |
| **Codex** | `~/.codex/skills/pro-word-docx` | 支持子代理时完整运行，否则降级同上下文自查 |
| **Cursor** | `~/.cursor/skills/pro-word-docx`（或项目 `.cursor/skills/`） | 视版本降级为同上下文按清单自查 |

```bash
git clone https://github.com/ranshengru/pro-word-docx.git <上表对应路径>
```

**第二步：安装生成文档所需依赖**

```bash
# 新建或重建 .docx 文档（必装）
pip install python-docx pillow

# 用 Python 代码绘制数据图或函数图时安装（按需）
pip install matplotlib
```

**第三步：在对话中直接用中文触发**

- **新建**：`“帮我写一份给评委 3 分钟速审的 Word 版技术方案书，默认经典黑白灰，带自动目录和实验对比表。”`
- **重构旧稿**：`“先帮我诊断这份 .docx 的结构和 AI 味，需要推倒重写就直接说，不要只润色字句。”`
- **模板与批注**：`“保留这份官方模板的所有格式，把导师的 Word 批注逐条改完并输出修订痕迹。”`

> 安全约定：改稿与模板精修默认输出新文件，不覆盖你的原 `.docx`。

---

## 三项核心设计

### 1. 先定内容与文风，再碰排版代码
- **遇疑即问**：资料里查不到的数字、实验条件和口径冲突，先打包向用户确认，不估算也不脑补。
- **按病症决定修还是拆**：改旧稿先做分级诊断。局部错漏原位精修；骨架成立但官腔重则整段重写。若结构倒置或反复打补丁导致失焦，就抽离纯事实清单，隔离旧稿从空白文档重写。
- **平实克制的书面语**：全篇保持同一口吻，结论和硬事实先行，边界声明集中写一次。正文提前正面回应读者最可能追问的 3–5 个问题，不用长解释括号、汇报大词和情绪排比。

### 2. 作者与审稿人隔离，三路并行把关
同一上下文刚写完稿子，模型很难挑出自己的问题。写重要文档时，本技能会并行启动 **3 个干净上下文的独立审稿代理**，职责互不重叠。挑剔读者查逻辑与信息顺序，事实核查员对数据与代码真相，文风编辑查 AI 腔与清晰度。

出现分歧时按固定顺序仲裁：**事实准确 > 读者逻辑 > 语言精炼**。排版完成后再过视觉关。成品需同时满足 5 项准出条件：

1. 读者 30 秒扫完摘要与目录能复述核心主张，章节标题与正文严格对齐；
2. 行文平实克制、全篇口吻统一，正文无 Markdown 或原始 LaTeX 残留；
3. 正文与原始事实清单中的数字、实验条件和适用边界完全一致，不擅自改口径；
4. 静态脚本 `audit_docx.py` 0 Error（XML 元素顺序合法，无等线字体、无浮动文本框和多层嵌套表、图表引用无断链；非目录内容控件触发 Warning 需逐项核查）；
5. 逐页看图确认无空白页、孤标题、末行单字或末页单行。

### 3. 模板优先，结构朴素，方便他人接手
- 已有企业、高校或政府官方模板时，优先沿用原格式并支持批注与修订。
- 无现成模板时默认经典黑白灰与无竖线三线表，另提供石板灰、酒红、墨绿、藏青按需选用。
- 全篇只用原生标题与目录样式、单层固定列宽表、段落左边框强调块、自动裁边插图和 Word 原生公式（OMML），避免跨软件打开错位。

---

## 目录索引

| 路径 | 职责 |
| :--- | :--- |
| `SKILL.md` | 8 条红线、按体量分档（正式长文档六阶段完整流程 / 轻文档精简流） |
| `references/writing-and-editing.md` | 自然书面语标准、五类文风病症（含四种写法对照）、四级改稿诊断与三路审稿模板 |
| `references/typography-and-layout.md` | 模板优先与黑白灰规范、Windows/macOS Word 双端安全字体、目录分页与代码画图规范 |
| `references/ooxml-engineering.md` | 可编辑红线、OOXML Schema 顺序、10 类常见兼容陷阱、官方模板 XML 精修与批注修订 |
| `scripts/docx_kit.py` | 文档构建库：清除主题字体绑定（`*Theme`）以禁等线，生成原生标题目录、三线表与横向宽表，通过 Pillow（`PIL`）裁白边与排并排图，并将常用 LaTeX 转为 Word 原生公式（OMML） |
| `scripts/audit_docx.py` | 零依赖静态体检脚本，负责 XML 合法性、版式红线、Markdown 残留、交叉引用与高频 AI 腔扫描 |
| `scripts/render_pages.sh` | 视觉渲染脚本，调用 Word 或 LibreOffice 导出 PDF 并转为逐页 PNG |

---

## 适用边界与环境限制

使用前需注意四项限制：

1. **耗时预期与轻量模式开关**：完整的六阶段流程包含打包问清、分章起草、三路并行文本审稿、成稿构建与视觉审稿，长方案书通常耗时数分钟到十余分钟。1–3 页会议纪要或简短说明会自动切入轻量模式；若长文档赶时间，可在提示词中直接指定“走轻量模式，跳过独立审稿”。
2. **渲染脚本的平台与工具依赖**：`render_pages.sh` 为 Bash 脚本，调用本机 Microsoft Word 刷新目录并导出 PDF 依赖 AppleScript，目前仅支持 **macOS + Microsoft Word + `pdftoppm`（`brew install poppler`）**。Linux 或 Windows（需 WSL / Git Bash）可降级调用 LibreOffice（`soffice`），但**同样硬依赖 `pdftoppm`**（Linux 装 `poppler-utils`）。需注意 LibreOffice 不会显式刷新目录，分页也可能与 Word 略有差异。若两者均不可用，则只运行 `audit_docx.py`，并在交付时注明未经视觉验收。
3. **公式转换范围**：`docx_kit.py` 内置的 OMML 转换器支持常用数学 LaTeX 子集（分式、根号、求和积分、上下标、希腊字母与常见算符），**暂不支持矩阵、分段函数与多行 `align`**。
4. **模板精修的实现方式**：官方模板填空、回应批注与生成修订痕迹由 Agent 参照 `references/ooxml-engineering.md` 直接修改解压后的 XML 完成，脚本库未封装固定 Python API。

手动运行逐页渲染（将 `<SKILL_DIR>` 替换为实际安装目录；macOS 下加 `--update-in-place` 可将刷新后的目录页码写回原 `.docx`）：

```bash
bash "<SKILL_DIR>/scripts/render_pages.sh" path/to/doc.docx ./preview_pages 150
```

---

## License

[MIT](./LICENSE)
