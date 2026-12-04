#!/usr/bin/env python3
"""
audit_docx.py — Comprehensive static OOXML, typography, editability, cross-reference,
Markdown-residue, and AI-slop tone auditor for Word (.docx) files.

Usage:
    python3 audit_docx.py <path/to/file.docx> [--json] [--strict]

Exit code:
    0 if 0 errors (and 0 warnings if --strict)
    1 otherwise
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import zipfile
from collections import Counter
from typing import Dict, List, Set, Tuple
from xml.etree import ElementTree as ET

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
V_NS = "urn:schemas-microsoft-com:vml"
NS = {"w": W_NS, "r": R_NS, "v": V_NS}

PPR_ORDER = [
    "pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr",
    "widowControl", "numPr", "suppressLineNumbers", "pBdr", "shd", "tabs",
    "suppressAutoHyphens", "kinsoku", "wordWrap", "overflowPunct",
    "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd",
    "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents",
    "suppressOverlap", "jc", "textDirection", "textAlignment", "textboxTightWrap",
    "outlineLvl", "divId", "cnfStyle", "rPr", "sectPr", "pPrChange",
]
RPR_ORDER = [
    "rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike",
    "dstrike", "outline", "shadow", "emboss", "imprint", "noProof", "snapToGrid",
    "vanish", "webHidden", "color", "spacing", "w", "kern", "position", "sz",
    "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign",
    "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath",
]
TBLPR_ORDER = [
    "tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize",
    "tblStyleColBandSize", "tblW", "jc", "tblCellSpacing", "tblInd",
    "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook", "tblCaption",
    "tblDescription",
]
TCPR_ORDER = [
    "cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd",
    "noWrap", "tcMar", "textDirection", "tcFitText", "vAlign", "hideMark",
]
SECTPR_ORDER = [
    "headerReference", "footerReference", "footnotePr", "endnotePr", "type",
    "pgSz", "pgMar", "paperSrc", "pgBorders", "lnNumType", "pgNumType",
    "cols", "formProt", "vAlign", "noEndnote", "titlePg", "textDirection",
    "bidi", "rtlGutter", "docGrid", "printerSettings",
]

# Markdown / raw LaTeX residue patterns (ZERO tolerance)
MD_PATTERNS = [
    ("Markdown 粗体 (**...**)", re.compile(r"\*\*[^*\n]{1,80}\*\*")),
    ("Markdown 下划线粗体 (__...__)", re.compile(r"__[^_\n]{2,60}__")),
    ("Markdown 行内代码 (`...`)", re.compile(r"`[^`\n]{1,80}`")),
    ("Markdown 标题符号 (###)", re.compile(r"(?m)^\s*#{1,6}\s+\S")),
    ("Markdown 链接 ([text](url))", re.compile(r"\[[^\]\n]{1,60}\]\(https?://[^)\s]+\)")),
    ("Markdown 分割线 (---)", re.compile(r"(?m)^\s*[-*_]{3,}\s*$")),
    ("原始 LaTeX 公式 ($...$)", re.compile(r"\$[^$\n]{2,80}\$")),
    ("原始 LaTeX 命令", re.compile(r"\\(frac|sum|prod|int|sqrt|alpha|beta|gamma|delta|sigma|theta|lambda|leq|geq|neq|times|cdot)\b")),
]

# Ugly ASCII math in prose (warnings)
ASCII_MATH_PATTERNS = [
    ("ASCII 比较符 (<= / >= / !=)", re.compile(r"(?<![A-Za-z0-9_])(<=|>=|!=)(?![A-Za-z0-9_])")),
    ("ASCII 正负号 (+/-)", re.compile(r"\+/-")),
    ("ASCII 幂次写法 (x^2)", re.compile(r"(?<![A-Za-z0-9_])[A-Za-z0-9]+\^[0-9-]+")),
]

# AI slop / GPT defensive prose patterns
DEFENSIVE_PHRASES = re.compile(
    r"(值得注意的是|需要指出的是|需要强调的是|并非旨在|在某种程度上|不可否认|"
    r"综上所述|由此可见|尽管.{1,20}但仍|在不涉及.{1,20}前提下|受限于.{1,15}客观条件)"
)
BUZZWORDS = re.compile(
    r"(赋能|抓手|有机统一|全方位|多维度|全链路|深度融合|显著提升|有效缓解|"
    r"极致普惠|强力支撑|致力于打造|随着.{1,24}(快速|飞速|不断)发展)"
)
HYPE_CLICHES = re.compile(
    r"(眼里有光|有血肉|有锋芒|降维打击|一站式|颠覆性|重新点燃|舍得拿在手里)"
)
NOT_BUT_PATTERN = re.compile(r"(不是[^。！？；\n]{2,24}?而是|不把[^。！？；\n]{2,24}?也不|不仅[^。！？；\n]{1,24}?更)")
LONG_PAREN_PATCH = re.compile(r"（[^）]{10,}）")
STRAIGHT_QUOTE_CN = re.compile(r'"[^"\n]{1,30}[\u4e00-\u9fff][^"\n]{0,30}"')
EN_ELLIPSIS_CN = re.compile(r"[\u4e00-\u9fff]\s*\.\.\.")
DOUBLE_HYPHEN_CN = re.compile(r"[\u4e00-\u9fff]\s*--\s*[\u4e00-\u9fff]")

CAPTION_FIG_RE = re.compile(r"^\s*图\s*(\d+(?:[-.]\d+)?)")
CAPTION_TBL_RE = re.compile(r"^\s*表\s*(\d+(?:[-.]\d+)?)")
REF_FIG_RE = re.compile(r"图\s*(\d+(?:[-.]\d+)?)")
REF_TBL_RE = re.compile(r"表\s*(\d+(?:[-.]\d+)?)")

AI_BLUE_HEXES = {"0078D4", "1F4E78", "2E75B6", "4472C4", "4F81BD", "0070C0"}


def _local(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def _check_element_order(parent, order_list: List[str], container_name: str, errors: List[str], seen_set: Set[str]):
    last_idx = -1
    last_name = ""
    for child in parent:
        name = _local(child.tag)
        if name not in order_list:
            continue
        idx = order_list.index(name)
        if idx < last_idx:
            key = f"{container_name}:{name}<{last_name}"
            if key not in seen_set:
                seen_set.add(key)
                errors.append(f"OOXML 元素顺序错误: <w:{container_name}> 中 <w:{name}> 出现在 <w:{last_name}> 之后（可能导致 Word 弹窗报错）")
        else:
            last_idx = idx
            last_name = name


def audit_docx(path: str) -> Dict:
    errors: List[str] = []
    warnings: List[str] = []
    infos: List[str] = []
    stats: Dict = {}

    if not os.path.isfile(path):
        return {"errors": [f"文件不存在: {path}"], "warnings": [], "infos": [], "stats": {}}

    size_mb = os.path.getsize(path) / (1024 * 1024)
    stats["file_size_mb"] = round(size_mb, 2)
    if size_mb > 25:
        errors.append(f"文件体积过大 ({size_mb:.2f} MB > 25 MB)，可能超出投稿/赛事系统上传红线，请压缩图片")
    elif size_mb > 10:
        warnings.append(f"文件体积偏大 ({size_mb:.2f} MB > 10 MB)，建议检查并压缩高分辨率图片")

    if path.lower().endswith(".docm"):
        errors.append("禁用含宏格式 (.docm)，请输出标准 .docx")

    try:
        zf = zipfile.ZipFile(path, "r")
    except zipfile.BadZipFile:
        return {"errors": ["无效的 ZIP / .docx 文件"], "warnings": [], "infos": [], "stats": stats}

    with zf:
        names = set(zf.namelist())
        if "word/document.xml" not in names:
            return {"errors": ["缺少 word/document.xml"], "warnings": [], "infos": [], "stats": stats}

        if any("vbaProject" in n for n in names):
            errors.append("检测到 VBA 宏部件 (vbaProject)，违反原生安全可编辑规范")

        # Parse all XML files and verify rels integrity
        xml_trees: Dict[str, ET.Element] = {}
        for name in names:
            if name.endswith(".xml") or name.endswith(".rels"):
                try:
                    xml_trees[name] = ET.fromstring(zf.read(name))
                except ET.ParseError as exc:
                    errors.append(f"XML 解析失败 ({name}): {exc}")

        if errors:
            return {"errors": errors, "warnings": warnings, "infos": infos, "stats": stats}

        # Check internal relationships target existence
        for rname, root in xml_trees.items():
            if not rname.endswith(".rels"):
                continue
            base_dir = os.path.dirname(os.path.dirname(rname)) if "_rels/" in rname else ""
            for rel in root:
                if rel.attrib.get("TargetMode") == "External":
                    continue
                target = rel.attrib.get("Target", "")
                if not target or target.startswith("#"):
                    continue
                resolved = os.path.normpath(os.path.join(base_dir, target)).replace("\\", "/")
                if resolved.startswith("/"):
                    resolved = resolved.lstrip("/")
                if resolved not in names:
                    errors.append(f"悬空内部引用 ({rname} -> {target}，解析路径 {resolved} 不存在)")

        doc = xml_trees["word/document.xml"]
        styles = xml_trees.get("word/styles.xml")
        core = xml_trees.get("docProps/core.xml")

        # 1. Metadata check
        if core is not None:
            creator = ""
            for el in core.iter():
                if _local(el.tag) == "creator" and el.text:
                    creator = el.text.strip()
            stats["author"] = creator
            if creator.lower() == "python-docx":
                errors.append("docProps/core.xml 中作者仍为默认 'python-docx'，请写入真实作者或留空")

        # 2. Schema element order check
        seen_order: Set[str] = set()
        for el in doc.iter():
            ln = _local(el.tag)
            if ln == "pPr":
                _check_element_order(el, PPR_ORDER, "pPr", errors, seen_order)
            elif ln == "rPr":
                _check_element_order(el, RPR_ORDER, "rPr", errors, seen_order)
            elif ln == "tblPr":
                _check_element_order(el, TBLPR_ORDER, "tblPr", errors, seen_order)
            elif ln == "tcPr":
                _check_element_order(el, TCPR_ORDER, "tcPr", errors, seen_order)
            elif ln == "sectPr":
                _check_element_order(el, SECTPR_ORDER, "sectPr", errors, seen_order)

        # 3. Exotic / uneditable construct checks
        if doc.findall(".//w:txbxContent", NS) or doc.findall(".//v:textbox", NS):
            errors.append("检测到浮动文本框 (<w:txbxContent> / <v:textbox>)，违反原生可编辑规范（易漂移、WPS 错位）")
        if doc.findall(".//w:framePr", NS):
            errors.append("检测到绝对定位段落 (<w:framePr>)，违反原生可编辑规范")
        nested_tbls = doc.findall(".//w:tc//w:tbl", NS)
        if nested_tbls:
            errors.append(f"检测到 {len(nested_tbls)} 处多层嵌套表格，违反原生可编辑规范")
        # Non-TOC SDT check
        non_toc_sdt = 0
        for sdt in doc.findall(".//w:sdt", NS):
            gallery = sdt.find(".//w:docPartGallery", NS)
            val = gallery.attrib.get(f"{{{W_NS}}}val", "") if gallery is not None else ""
            if "Table of Contents" not in val:
                non_toc_sdt += 1
        if non_toc_sdt:
            warnings.append(f"检测到 {non_toc_sdt} 处非目录内容控件 (<w:sdt>)，可能导致用户难以直接删除或编辑")

        # 4. Fonts & DengXian check
        used_fonts: Set[str] = set()
        theme_leaks = 0
        dengxian_hits = 0
        for root_name, root in [("document.xml", doc)] + ([("styles.xml", styles)] if styles is not None else []):
            for rf in root.findall(".//w:rFonts", NS):
                for k, v in rf.attrib.items():
                    lk = _local(k)
                    if lk in ("ascii", "hAnsi", "eastAsia", "cs"):
                        used_fonts.add(v)
                        if "dengxian" in v.lower() or "等线" in v:
                            dengxian_hits += 1
                    elif root_name == "document.xml" and lk.endswith("Theme"):
                        theme_leaks += 1
        stats["fonts"] = sorted(used_fonts)
        if dengxian_hits > 0:
            errors.append(f"检测到 {dengxian_hits} 处默认字体 '等线 / DengXian'，请显式指定正式中文字体并清除 *Theme 属性")
        if theme_leaks > 0:
            warnings.append(f"document.xml 中存在 {theme_leaks} 处残留 *Theme 字体属性，可能静默覆盖所设字体")

        # 5. Headings, empty paragraphs, font sizes, AI-blue check
        all_paras = doc.findall(".//w:p", NS)
        body_paras = doc.findall("./w:body/w:p", NS)
        stats["total_paragraphs"] = len(all_paras)
        heading_counts = Counter()
        consec_empty = 0
        max_consec_empty = 0
        total_empty = 0
        sizes: Set[str] = set()
        colors = Counter()
        callout_count = 0

        for p in body_paras:
            txt = "".join(t.text or "" for t in p.findall(".//w:t", NS)).strip()
            has_drawing = bool(p.findall(".//w:drawing", NS))
            has_br = bool(p.findall(".//w:br", NS))
            has_fld = bool(p.findall(".//w:fldChar", NS))
            has_math = any(_local(el.tag) in ("oMath", "oMathPara") for el in p.iter())
            pStyle = p.find("./w:pPr/w:pStyle", NS)
            st_val = pStyle.attrib.get(f"{{{W_NS}}}val", "") if pStyle is not None else ""
            if re.match(r"^(Heading|TOC)[1-9]|^Heading [1-9]", st_val, re.I):
                heading_counts[st_val] += 1

            # Detect callout-like left border + shading
            pBdr_l = p.find("./w:pPr/w:pBdr/w:left", NS)
            pShd = p.find("./w:pPr/w:shd", NS)
            if pBdr_l is not None and pShd is not None:
                callout_count += 1

            if not txt and not has_drawing and not has_br and not has_fld and not has_math:
                # Ignore tiny spacer paragraphs (<=6pt) placed right after tables
                sp_el = p.find("./w:pPr/w:spacing", NS)
                line_v = int(sp_el.attrib.get(f"{{{W_NS}}}line", "240")) if sp_el is not None else 240
                if line_v > 120:
                    total_empty += 1
                    consec_empty += 1
                    max_consec_empty = max(max_consec_empty, consec_empty)
            else:
                consec_empty = 0

        for rpr in doc.findall(".//w:rPr", NS):
            sz = rpr.find("w:sz", NS)
            if sz is not None:
                sizes.add(sz.attrib.get(f"{{{W_NS}}}val", ""))
            col = rpr.find("w:color", NS)
            if col is not None:
                cval = col.attrib.get(f"{{{W_NS}}}val", "").upper()
                if cval and cval != "AUTO":
                    colors[cval] += 1

        stats["headings"] = dict(heading_counts)
        stats["distinct_sizes_pt"] = sorted(round(int(s) / 2, 1) for s in sizes if s.isdigit())
        stats["empty_filler_paragraphs"] = total_empty
        stats["callout_paragraphs"] = callout_count

        total_headings = sum(v for k, v in heading_counts.items() if k.lower().startswith("heading"))
        if len(body_paras) >= 15 and total_headings == 0:
            errors.append("正文未检测到任何内置标题样式 (Heading 1/2/3)，Word 导航窗格和自动目录将无法工作")
        if max_consec_empty >= 2:
            warnings.append(f"存在连续 {max_consec_empty} 个空回车段落（共 {total_empty} 个空段），请改用段前/段后距或分页符")
        elif total_empty > 6:
            warnings.append(f"存在 {total_empty} 个空回车段落，请检查是否用回车撑版面")
        if len(stats["distinct_sizes_pt"]) > 8:
            warnings.append(f"全篇混用了 {len(stats['distinct_sizes_pt'])} 种字号 ({stats['distinct_sizes_pt']})，建议收敛到 5–6 档")

        ai_blue_hits = sum(v for c, v in colors.items() if c in AI_BLUE_HEXES)
        if ai_blue_hits >= 15:
            infos.append(f"提示：检测到较多典型蓝色文字/装饰 ({ai_blue_hits} 处)，如无明确品牌要求建议采用经典黑白灰")

        # 6. Tables health check (skip borderless layout tables like 1-row figure/equation grids)
        tbls = doc.findall(".//w:tbl", NS)
        stats["tables_total"] = len(tbls)
        data_tbls = 0
        tbl_missing_cantsplit = 0
        tbl_missing_header = 0
        tbl_missing_margins = 0
        tbl_has_vert_lines = 0
        for t in tbls:
            rows = t.findall("./w:tr", NS)
            if len(rows) <= 1:
                continue  # 1-row layout/equation/subfigure table
            # Skip borderless layout tables or top-borderless cover metadata tables
            tb = t.find("./w:tblPr/w:tblBorders", NS)
            if tb is not None:
                top_v = tb.find("w:top", NS)
                if top_v is not None and top_v.attrib.get(f"{{{W_NS}}}val") == "none":
                    continue
            data_tbls += 1
            if any(r.find("./w:trPr/w:cantSplit", NS) is None for r in rows):
                tbl_missing_cantsplit += 1
            if rows[0].find("./w:trPr/w:tblHeader", NS) is None and len(rows) >= 3:
                tbl_missing_header += 1
            if t.find(".//w:tblCellMar", NS) is None and t.find(".//w:tcMar", NS) is None:
                tbl_missing_margins += 1
            if tb is not None:
                iv = tb.find("w:insideV", NS)
                if iv is not None and iv.attrib.get(f"{{{W_NS}}}val", "none") != "none":
                    tbl_has_vert_lines += 1

        stats["data_tables"] = data_tbls
        if tbl_missing_cantsplit:
            warnings.append(f"{tbl_missing_cantsplit}/{data_tbls} 张数据表未对所有行开启 cantSplit（可能跨页拦腰断行）")
        if tbl_missing_header:
            warnings.append(f"{tbl_missing_header}/{data_tbls} 张多行数据表未开启 tblHeader（跨页不重复表头）")
        if tbl_missing_margins:
            warnings.append(f"{tbl_missing_margins}/{data_tbls} 张数据表未设置单元格内边距 (tblCellMar/tcMar)")
        if tbl_has_vert_lines:
            infos.append(f"{tbl_has_vert_lines}/{data_tbls} 张数据表含竖向内框线 (insideV)，通常无竖线经典三线表更耐看")

        # 7. Text extraction for Markdown, LaTeX, cross-refs, punctuation, and AI tone
        fig_captions: List[str] = []
        tbl_captions: List[str] = []
        fig_refs: Set[str] = set()
        tbl_refs: Set[str] = set()
        md_hits: List[str] = []
        ascii_math_hits: List[str] = []
        defensive_hits: List[str] = []
        buzzword_hits: List[str] = []
        hype_hits: List[str] = []
        not_but_hits = 0
        packed_enum_walls = 0
        long_parens = 0
        straight_quotes = 0
        en_ellipsis = 0
        double_hyphens = 0
        long_sentences = 0
        wall_paras = 0

        for p in all_paras:
            # Skip field instruction text (like TOC \o "1-3")
            txt = "".join(t.text or "" for t in p.findall(".//w:t", NS)).strip()
            if not txt:
                continue

            # Detect monospace code paragraph (skip ASCII math / punctuation checks for code)
            is_code = False
            rfs = p.findall(".//w:rPr/w:rFonts", NS)
            if rfs and all(
                any(m in (rf.attrib.get(f"{{{W_NS}}}ascii", "").lower()) for m in ("consolas", "courier", "menlo"))
                for rf in rfs
            ):
                is_code = True

            # Zero-tolerance Markdown / LaTeX residue (even inside tables, skip pure code blocks for backticks)
            if not is_code:
                for label, pat in MD_PATTERNS:
                    m = pat.search(txt)
                    if m and len(md_hits) < 12:
                        md_hits.append(f"{label}: 「{m.group(0)[:40]}」")

                for label, pat in ASCII_MATH_PATTERNS:
                    m = pat.search(txt)
                    if m and len(ascii_math_hits) < 8:
                        ascii_math_hits.append(f"{label}: 「{txt[:50]}」")

            # Cross-reference extraction
            m_fc = CAPTION_FIG_RE.match(txt)
            m_tc = CAPTION_TBL_RE.match(txt)
            if m_fc and len(txt) <= 80:
                fig_captions.append(m_fc.group(1))
            elif m_tc and len(txt) <= 80:
                tbl_captions.append(m_tc.group(1))
            else:
                for m in REF_FIG_RE.finditer(txt):
                    fig_refs.add(m.group(1))
                for m in REF_TBL_RE.finditer(txt):
                    tbl_refs.add(m.group(1))

            if is_code:
                continue

            # Punctuation & Tone checks
            for m in DEFENSIVE_PHRASES.finditer(txt):
                if len(defensive_hits) < 10:
                    defensive_hits.append(m.group(0))
            for m in BUZZWORDS.finditer(txt):
                if len(buzzword_hits) < 10:
                    buzzword_hits.append(m.group(0))
            for m in HYPE_CLICHES.finditer(txt):
                if len(hype_hits) < 10:
                    hype_hits.append(m.group(0))
            not_but_hits += len(NOT_BUT_PATTERN.findall(txt))
            long_parens += len(LONG_PAREN_PATCH.findall(txt))
            straight_quotes += len(STRAIGHT_QUOTE_CN.findall(txt))
            en_ellipsis += len(EN_ELLIPSIS_CN.findall(txt))
            double_hyphens += len(DOUBLE_HYPHEN_CN.findall(txt))

            # Sentence length, packed enumeration walls & paragraph wall checks (body prose)
            if len(txt) > 220:
                wall_paras += 1
            for sent in re.split(r"[。！？!?；;]", txt):
                cjk_len = len(re.findall(r"[\u4e00-\u9fff]", sent))
                if cjk_len > 65:
                    long_sentences += 1
                if sent.count("、") + sent.count("/") >= 6 and len(sent) >= 60:
                    packed_enum_walls += 1

        if md_hits:
            errors.append(f"检测到 Markdown / 原始 LaTeX 残留 ({len(md_hits)}+ 处): " + "; ".join(md_hits[:5]))
        if ascii_math_hits:
            warnings.append(f"检测到不规范 ASCII 数学符号 ({len(ascii_math_hits)} 处，应改用真符号或 OMML): " + "; ".join(ascii_math_hits[:4]))

        # Cross-ref audit
        fig_set, tbl_set = set(fig_captions), set(tbl_captions)
        dup_figs = [k for k, v in Counter(fig_captions).items() if v > 1]
        dup_tbls = [k for k, v in Counter(tbl_captions).items() if v > 1]
        if dup_figs:
            errors.append(f"图编号重复: {dup_figs}")
        if dup_tbls:
            errors.append(f"表编号重复: {dup_tbls}")
        broken_figs = sorted(fig_refs - fig_set)
        broken_tbls = sorted(tbl_refs - tbl_set)
        if broken_figs:
            errors.append(f"正文引用了不存在的图编号: {['图 ' + x for x in broken_figs]}")
        if broken_tbls:
            errors.append(f"正文引用了不存在的表编号: {['表 ' + x for x in broken_tbls]}")
        orphan_figs = sorted(fig_set - fig_refs)
        orphan_tbls = sorted(tbl_set - tbl_refs)
        if orphan_figs:
            warnings.append(f"存在正文未引用的孤儿图: {['图 ' + x for x in orphan_figs]}")
        if orphan_tbls:
            warnings.append(f"存在正文未引用的孤儿表: {['表 ' + x for x in orphan_tbls]}")

        # Tone & punctuation warnings
        if defensive_hits:
            warnings.append(f"AI 防御性话术命中 {len(defensive_hits)} 处: {defensive_hits[:6]}")
        if buzzword_hits:
            warnings.append(f"空洞汇报大词命中 {len(buzzword_hits)} 处: {buzzword_hits[:6]}")
        if hype_hits:
            warnings.append(f"AI 宣发情绪套话命中 {len(hype_hits)} 处: {hype_hits[:6]}")
        if not_but_hits >= 4:
            warnings.append(f"“不是…而是… / 不仅…更…”类排比句式偏密 ({not_but_hits} 处)，易显 AI 宣发味")
        if packed_enum_walls:
            warnings.append(f"存在 {packed_enum_walls} 处顿号/斜杠高频堆叠的功能压缩长句（≥6 处分隔且 ≥60 字），建议拆表或分项")
        if long_parens >= 5:
            warnings.append(f"长解释/防杠括号较多 ({long_parens} 处 ≥10字)，请检查是否可删除或集中到边界说明")
        if straight_quotes:
            warnings.append(f"中文语境混用英文直引号 {straight_quotes} 处，建议改为中文弯引号 “...”")
        if en_ellipsis or double_hyphens:
            warnings.append(f"中文语境混用英文省略号 ({en_ellipsis}) 或双连字符 ({double_hyphens})，建议改为 …… / ——")
        if wall_paras:
            warnings.append(f"存在 {wall_paras} 段超过 220 字的长段落（文字墙风险），建议拆分或转为图表")
        if long_sentences:
            warnings.append(f"存在 {long_sentences} 个超过 65 汉字无句号的超长难句，建议拆短句")

        stats.update({
            "figure_captions": fig_captions,
            "table_captions": tbl_captions,
            "defensive_phrase_hits": len(defensive_hits),
            "buzzword_hits": len(buzzword_hits),
            "long_paren_patches": long_parens,
            "wall_paragraphs_gt220": wall_paras,
            "overlong_sentences_gt65": long_sentences,
        })

    return {"errors": errors, "warnings": warnings, "infos": infos, "stats": stats}


def main():
    parser = argparse.ArgumentParser(description="Audit Word (.docx) quality, OOXML validity, and AI-slop tone.")
    parser.add_argument("docx_path", help="Path to .docx file")
    parser.add_argument("--json", action="store_true", help="Output JSON report")
    parser.add_argument("--strict", action="store_true", help="Treat warnings as non-zero exit")
    args = parser.parse_args()

    res = audit_docx(args.docx_path)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(f"=== DOCX 静态体检报告: {os.path.basename(args.docx_path)} ===")
        st = res["stats"]
        hd = st.get("headings") or {}
        hd_str = ", ".join(f"{k}: {v}" for k, v in hd.items()) if hd else "无"
        print(f"体积: {st.get('file_size_mb')} MB | 段落: {st.get('total_paragraphs')} | 数据表: {st.get('data_tables')} | 标题: {hd_str}")
        print(f"字体: {st.get('fonts')} | 字号(pt): {st.get('distinct_sizes_pt')}")
        print(f"\n[ERRORS: {len(res['errors'])}]")
        for e in res["errors"]:
            print(f"  ❌ {e}")
        print(f"\n[WARNINGS: {len(res['warnings'])}]")
        for w in res["warnings"]:
            print(f"  ⚠️  {w}")
        if res["infos"]:
            print(f"\n[INFOS: {len(res['infos'])}]")
            for inf in res["infos"]:
                print(f"  ℹ️  {inf}")
        verdict = "PASS" if not res["errors"] else "FAIL"
        print(f"\n>>> 静态门禁结果: {verdict} (Errors={len(res['errors'])}, Warnings={len(res['warnings'])})")

    if res["errors"] or (args.strict and res["warnings"]):
        sys.exit(1)


if __name__ == "__main__":
    main()
