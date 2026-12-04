# OOXML 工程实现、可编辑性红线与避坑指南（OOXML Engineering Manual）

> 本文档解决程序化生成与修改 `.docx` 时最容易翻车的底层技术问题，确保产出的文件：**Microsoft Word 打开零报错、WPS 兼容、人类打开后编辑丝滑不崩。**

---

## 一、 原生朴素可编辑原则（严禁小众奇技淫巧）

**终极测试标准**：把生成的 `.docx` 发给普通同事用 Word 或 WPS 打开，他应该能光标点哪改哪、增删文字版面不塌、按回车样式不跳、全选复制不丢结构。

### 明文禁用清单（`audit_docx.py` 自动拦截/告警）
1. **禁止浮动文本框与图形叠字**（`<w:txbxContent>` / `<v:textbox>` / VML 形状）：难选中、易漂移、WPS 极易错位。
2. **禁止多层嵌套表格**（`<w:tbl>` 嵌套在 `<w:tc>` 内）：调整列宽和复制粘贴极易崩溃。
3. **禁止非目录用途的内容控件（`<w:sdt>`）**：普通用户经常删不掉、改不动。
4. **禁止绝对定位段落（`<w:framePr>`）与奇技负边距**：光标定位灾难。
5. **禁止把可编辑文字/表格/公式做成死图（PNG）贴进 Word**：改一个字就得重画。
6. **禁止宏（`.docm`）、ActiveX、需额外安装的冷门字体**。

### 推荐的朴素原生替代写法
- **强调框**：首选**段落左边框 + 段落底纹（`<w:pBdr><w:left .../></w:pBdr>` + `<w:shd>`）**——本质就是普通段落，打字、复制、回车完全自然；若需多段包在一起，用极简单层 1×1 表格。
- **封面、并排图、左图右文、带编号公式**：统一用**标准段落 + 制表位**或**单层无边框表格**。

---

## 二、 `python-docx` / OOXML 十大高频工程坑与标准解法

### 1. 中文字体不生效 / 偷偷回退为「等线」
- **根因**：`run.font.name` 只改 `w:ascii` 与 `w:hAnsi`；且默认样式残留 `w:asciiTheme` / `w:hAnsiTheme` / `w:eastAsiaTheme`，主题属性优先级更高。
- **标准解法**：先删除 `rFonts` 上所有 `*Theme` 属性，再同时设置 `w:ascii`、`w:hAnsi`、`w:cs`（西文字体）与 `w:eastAsia`（中文字体）。详见 [docx_kit.py](../scripts/docx_kit.py) 的 `set_rfonts()`。

### 2. OOXML XSD 子元素顺序错误（Word 弹窗“发现无法读取的内容”）
Word 严格校验 XML 子元素顺序，Python 不会报语法错，但 Word 会弹窗报错！手写 XML 时必须严格遵守以下顺序：
- **`<w:pPr>` 常用顺序**：
  `pStyle` → `keepNext` → `keepLines` → `pageBreakBefore` → `widowControl` → `numPr` → `pBdr` → `shd` → `tabs` → `spacing` → `ind` → `jc` → `outlineLvl` → `rPr`
- **`<w:rPr>` 常用顺序**：
  `rStyle` → `rFonts` → `b` → `bCs` → `i` → `iCs` → `strike` → `color` → `spacing` → `sz` → `szCs` → `highlight` → `u` → `shd` → `vertAlign`
- **`<w:tblPr>` 常用顺序**：
  `tblStyle` → `tblW` → `jc` → `tblBorders` → `shd` → `tblLayout` → `tblCellMar` → `tblLook`
- **`<w:tcPr>` 常用顺序**：
  `tcW` → `gridSpan` → `vMerge` → `tcBorders` → `shd` → `tcMar` → `vAlign`
- **`<w:sectPr>` 常用顺序**：
  `headerReference` → `footerReference` → `type` → `pgSz` → `pgMar` → `pgNumType` → `cols` → `titlePg` → `docGrid`

> **工程习惯**：不要无脑 `.append()` 往 `pPr/tcPr/tblPr` 末尾乱塞标签；使用 [docx_kit.py](../scripts/docx_kit.py) 里按 Schema 顺序插入的辅助函数，并跑 `audit_docx.py` 自动验证顺序！

### 3. 标题不进导航窗格、目录生成空白
- 必须使用内置英文样式名 `'Heading 1'` / `'Heading 2'` / `'Heading 3'`（不要写 `'标题 1'`），并设置 `heading_style.next_paragraph_style = doc.styles['Normal']`。
- 自动目录插入标准域代码 `TOC \o "1-3" \h \z \u`，并在 `word/settings.xml` 写入 `<w:updateFields w:val="true"/>`。
- **关键**：WPS 与部分 Word 设置不会自动刷新域，**交付前务必运行 `render_pages.sh` 让本机 Word 打开刷新域并验证渲染出的目录页有真实页码**。

### 4. 分节符、封面隐藏页眉页脚与页码重启
- 封面、目录、正文之间用 `doc.add_section(WD_SECTION.NEW_PAGE)` 隔离；
- 新节必须关闭 `section.header.is_linked_to_previous = False` 和 `section.footer.is_linked_to_previous = False`；
- 正文节在 `sectPr` 写入 `<w:pgNumType w:start="1"/>` 让页码从 1 重新起编；
- 页码用动态域 `PAGE`（及可选 `NUMPAGES`），绝不写死静态数字。

### 5. 表格列宽失控、跨页断行与丢表头
- 固定布局：`<w:tblLayout w:type="fixed"/>`，设置总宽 `<w:tblW>`，且保证 `<w:tblGrid><w:gridCol w:w="..."/></w:tblGrid>` 与每行单元格 `<w:tcW>` 宽度之和严格相等（单位 `dxa`，`1 cm ≈ 567 dxa`，`1 pt = 20 dxa`）；
- 防拦腰断行：每一行 `<w:trPr>` 必须写入 `<w:cantSplit/>`；
- 跨页重复表头：表头行 `<w:trPr>` 必须写入 `<w:tblHeader/>`；
- 单元格内边距：在 `tblCellMar` 统一设置上下 `90–120 dxa`（4.5–6 pt）、左右 `140–180 dxa`（7–9 pt）。

### 6. 长无空格英文/代码/API 路径撑爆窄表格
- Word 默认不在无空格长串内部折行（如 `/api/v1/sleep-sessions/{session_id}/evidence` 或 `radar_presence_confirmed_ratio`）。
- 解法：在窄表格单元格写入前，调用 `docx_kit.soft_wrap_tokens(text)`，在 `/`、`_`、`.`、`?`、`&` 后插入零宽空格 `\u200b`，视觉无痕但能优雅折行。

### 7. 宽表自动切单页横向节（Landscape Section）
- 列数 ≥ 6 且每列信息较长时，不要强塞进竖版 16 cm 版心挤成竖条。
- 用 `docx_kit.add_landscape_section(doc)` 切出横向 A4 节（版心宽 `24.7 cm`），放完宽表后再调用 `add_portrait_section(doc)` 切回竖版。

### 8. Word 原生数学公式（OMML）
- 使用 `docx_kit.add_omml_equation()` 或 `add_numbered_equation()` 生成标准 `<m:oMath>` / `<m:oMathPara>`，命名空间 `xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`。
- 避免将公式渲染成图片插入，保证Word内双击可编辑。

### 9. 清理 `docProps` 元数据
- `python-docx` 默认把 `doc.core_properties.author` 设为 `'python-docx'`！
- 必须在生成结束前显式设置 `title`、`author`（留空 `""` 或写入真实作者/团队名）、`subject`、`comments=""`。

### 10. 列表缩进与编号一致性
- 简短无编号要点：使用规范的悬挂缩进段落（`left_indent = 0.65 cm`，`first_line_indent = -0.35 cm`）+ 统一项目符号，不要用空格手动对齐；
- 章节编号：若用手动编号（如 `1.1 `）确保标题换行悬挂对齐；若需自动递增的多级列表，基于含干净 `numbering.xml` 的母版生成。

---

## 三、 模式 B：在现有官方模板上精准改稿 / 填空 / 批注与修订（Unpack → Edit → Pack）

当用户要求**“不要破坏这个官方 `.docx` 模板的格式，只帮我填内容/改局部文案/回应导师批注”**时，**不要用 `python-docx` 从空白重建**，走原生 XML 手术流程：

### 1. 解压检查（Unpack）
`.docx` 本质是 ZIP 压缩包：
```bash
mkdir -p /tmp/docx_work && unzip -q "<input.docx>" -d /tmp/docx_work
```
关键文件说明：
- `word/document.xml`：正文与表格
- `word/styles.xml`：样式定义（改全局字体/间距时看这里）
- `word/comments.xml`：Word 批注内容（与正文中 `<w:commentRangeStart w:id="..."/>` 对应）
- `word/header*.xml` / `word/footer*.xml`：页眉页脚
- `docProps/core.xml`：作者/标题元数据

### 2. 读取与回应导师批注（Comments）
- 解析 `word/comments.xml` 提取每条 `<w:comment w:id="..." w:author="..." w:date="...">`，结合 `document.xml` 中对应 `commentRangeStart` 到 `commentRangeEnd` 之间的原文，逐条列出批注意见并制定修改清单。

### 3. 保留模板精准编辑与修订痕迹（Tracked Changes）
- **直接填空/修改**：保留原 `<w:pPr>` 和 `<w:rPr>`，只替换 `<w:t>` 文本（注意 Word 常把一句占位符拆成多个 `<w:r>`，替换时合并到第一个 `<w:r>` 并删除多余残片，同时保留 `xml:space="preserve"` 以防前后空格丢失）。
- **需要输出带修订痕迹（Redline）的改稿**：
  - 删除文本包裹为：`<w:del w:id="1" w:author="Editor" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>旧文本</w:delText></w:r></w:del>`
  - 新增文本包裹为：`<w:ins w:id="2" w:author="Editor" w:date="2026-01-01T00:00:00Z"><w:r><w:t>新文本</w:t></w:r></w:ins>`
  - 并在 `word/settings.xml` 加入 `<w:trackRevisions/>`。

### 4. 重新打包与强制校验（Pack & Validate）
```bash
(cd /tmp/docx_work && zip -qr "<output.docx>" .)
python3 "<SKILL_DIR>/scripts/audit_docx.py" "<output.docx>"
```
必须用 `audit_docx.py` 检查 XML 语法合法性、关系文件 `_rels` 无悬空引用、无元素顺序错误，再用 `render_pages.sh` 真实渲染确认零报错、零错位！
