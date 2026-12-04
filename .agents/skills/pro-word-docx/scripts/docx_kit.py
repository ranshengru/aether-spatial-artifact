#!/usr/bin/env python3
"""
docx_kit.py — Atomic, schema-safe, human-editable python-docx builder primitives.

Design principles:
1. Classic monochrome first (no default "AI blue").
2. Zero DengXian fallback: strips all *Theme font attrs and sets explicit ascii/hAnsi/eastAsia.
3. Strict OOXML child-element ordering so Microsoft Word opens with zero warnings.
4. Boring-is-Editable: standard paragraphs, native styles (Heading 1-3, TOC 1-3, Normal),
   single-layer tables, native paragraph-border callouts, native OMML math equations.
   No floating text boxes, no nested tables, no non-TOC content controls.
"""

from __future__ import annotations

import os
import re
import tempfile
from dataclasses import dataclass
from typing import Iterable, List, Optional, Sequence, Tuple

from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageChops

# ---------------------------------------------------------------------------
# Themes (Classic Monochrome is the default)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class DocTheme:
    name: str
    cn_heading: str
    cn_body: str
    en_heading: str
    en_body: str
    mono_font: str
    accent_hex: str          # Primary heading/border accent (black/charcoal by default)
    body_hex: str            # Body text color (soft charcoal)
    muted_hex: str           # Captions, headers, footers
    rule_hex: str            # Main horizontal rules (table top/bottom)
    inner_rule_hex: str      # Subtle inner table rules
    header_fill_hex: str     # Table header fill
    header_text_hex: str     # Table header text color
    zebra_fill_hex: str      # Optional zebra striping fill
    callout_fill_hex: str    # Callout background shading
    callout_border_hex: str  # Callout left border color
    code_fill_hex: str       # Code block background


THEMES = {
    "monochrome": DocTheme(
        name="monochrome",
        cn_heading="黑体",
        cn_body="宋体",
        en_heading="Times New Roman",
        en_body="Times New Roman",
        mono_font="Consolas",
        accent_hex="111111",
        body_hex="1F1F1F",
        muted_hex="555555",
        rule_hex="1A1A1A",
        inner_rule_hex="D9D9D9",
        header_fill_hex="F2F2F2",
        header_text_hex="111111",
        zebra_fill_hex="FAFAFA",
        callout_fill_hex="F7F7F7",
        callout_border_hex="262626",
        code_fill_hex="F6F6F6",
    ),
    "monochrome_modern": DocTheme(
        name="monochrome_modern",
        cn_heading="微软雅黑",
        cn_body="微软雅黑",
        en_heading="Arial",
        en_body="Arial",
        mono_font="Consolas",
        accent_hex="111111",
        body_hex="222222",
        muted_hex="595959",
        rule_hex="1A1A1A",
        inner_rule_hex="DFDFDF",
        header_fill_hex="F2F2F2",
        header_text_hex="111111",
        zebra_fill_hex="FAFAFA",
        callout_fill_hex="F7F7F7",
        callout_border_hex="262626",
        code_fill_hex="F6F6F6",
    ),
    "slate": DocTheme(
        name="slate",
        cn_heading="微软雅黑",
        cn_body="微软雅黑",
        en_heading="Arial",
        en_body="Arial",
        mono_font="Consolas",
        accent_hex="2F3E4E",
        body_hex="222222",
        muted_hex="5C6670",
        rule_hex="2F3E4E",
        inner_rule_hex="DCE1E6",
        header_fill_hex="F2F4F6",
        header_text_hex="1F2933",
        zebra_fill_hex="FAFBFB",
        callout_fill_hex="F5F6F8",
        callout_border_hex="2F3E4E",
        code_fill_hex="F6F7F8",
    ),
    "burgundy": DocTheme(
        name="burgundy",
        cn_heading="黑体",
        cn_body="宋体",
        en_heading="Times New Roman",
        en_body="Times New Roman",
        mono_font="Consolas",
        accent_hex="7A1C1C",
        body_hex="1F1F1F",
        muted_hex="555555",
        rule_hex="262626",
        inner_rule_hex="DCDCDC",
        header_fill_hex="F4F4F4",
        header_text_hex="111111",
        zebra_fill_hex="FAFAFA",
        callout_fill_hex="F8F6F6",
        callout_border_hex="7A1C1C",
        code_fill_hex="F6F6F6",
    ),
    "forest": DocTheme(
        name="forest",
        cn_heading="黑体",
        cn_body="宋体",
        en_heading="Times New Roman",
        en_body="Times New Roman",
        mono_font="Consolas",
        accent_hex="1E463A",
        body_hex="1F1F1F",
        muted_hex="555555",
        rule_hex="262626",
        inner_rule_hex="DCDCDC",
        header_fill_hex="F3F6F5",
        header_text_hex="111111",
        zebra_fill_hex="FAFAFA",
        callout_fill_hex="F4F7F6",
        callout_border_hex="1E463A",
        code_fill_hex="F6F6F6",
    ),
    "navy": DocTheme(
        name="navy",
        cn_heading="微软雅黑",
        cn_body="微软雅黑",
        en_heading="Arial",
        en_body="Arial",
        mono_font="Consolas",
        accent_hex="1B365D",
        body_hex="222222",
        muted_hex="595959",
        rule_hex="1B365D",
        inner_rule_hex="D9E1E8",
        header_fill_hex="F2F5F8",
        header_text_hex="1B365D",
        zebra_fill_hex="F9FBFD",
        callout_fill_hex="F4F6F9",
        callout_border_hex="1B365D",
        code_fill_hex="F6F8FA",
    ),
}

# ---------------------------------------------------------------------------
# Strict OOXML Schema Child Ordering
# ---------------------------------------------------------------------------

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


def _local(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def insert_ordered(parent, child, order_list: Sequence[str], replace_existing: bool = True):
    """Insert child into OOXML parent respecting XSD child sequence order."""
    child_name = _local(child.tag)
    if replace_existing:
        for existing in list(parent):
            if _local(existing.tag) == child_name:
                parent.remove(existing)
    if child_name not in order_list:
        parent.append(child)
        return child
    target_idx = order_list.index(child_name)
    for i, existing in enumerate(parent):
        ename = _local(existing.tag)
        if ename in order_list and order_list.index(ename) > target_idx:
            parent.insert(i, child)
            return child
    parent.append(child)
    return child


def rgb(hex_str: str) -> RGBColor:
    h = hex_str.lstrip("#")
    return RGBColor(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def cm_to_dxa(cm: float) -> int:
    return int(round(cm * 566.929133858))


def get_theme(theme: str | DocTheme = "monochrome") -> DocTheme:
    if isinstance(theme, DocTheme):
        return theme
    if theme not in THEMES:
        raise ValueError(f"Unknown theme '{theme}'. Available: {list(THEMES.keys())}")
    return THEMES[theme]


# ---------------------------------------------------------------------------
# Font Hygiene (Zero DengXian, Strip *Theme Attributes)
# ---------------------------------------------------------------------------

def set_rfonts(rPr, east_asia: str, ascii_font: str, h_ansi: Optional[str] = None, cs: Optional[str] = None):
    """Set explicit eastAsia/ascii/hAnsi/cs fonts and strip all *Theme overrides."""
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        insert_ordered(rPr, rFonts, RPR_ORDER, replace_existing=False)
    for theme_attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        attr_q = qn(theme_attr)
        if attr_q in rFonts.attrib:
            del rFonts.attrib[attr_q]
    rFonts.set(qn("w:ascii"), ascii_font)
    rFonts.set(qn("w:hAnsi"), h_ansi or ascii_font)
    rFonts.set(qn("w:eastAsia"), east_asia)
    rFonts.set(qn("w:cs"), cs or ascii_font)


def style_run(
    run,
    east_asia: str,
    ascii_font: str,
    size_pt: Optional[float] = None,
    bold: Optional[bool] = None,
    italic: Optional[bool] = None,
    color_hex: Optional[str] = None,
    superscript: bool = False,
    subscript: bool = False,
):
    rPr = run._r.get_or_add_rPr()
    set_rfonts(rPr, east_asia=east_asia, ascii_font=ascii_font)
    if size_pt is not None:
        run.font.size = Pt(size_pt)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic
    if color_hex is not None:
        run.font.color.rgb = rgb(color_hex)
    if superscript:
        run.font.superscript = True
    if subscript:
        run.font.subscript = True
    return run


def _clean_doc_defaults(doc: Document, th: DocTheme):
    """Overwrite styles.xml docDefaults so no DengXian leaks through style inheritance."""
    styles_el = doc.styles.element
    doc_defaults = styles_el.find(qn("w:docDefaults"))
    if doc_defaults is not None:
        rPrDefault = doc_defaults.find(qn("w:rPrDefault"))
        if rPrDefault is not None:
            rPr = rPrDefault.find(qn("w:rPr"))
            if rPr is None:
                rPr = OxmlElement("w:rPr")
                rPrDefault.append(rPr)
            set_rfonts(rPr, east_asia=th.cn_body, ascii_font=th.en_body)


def _enable_update_fields(doc: Document):
    """Tell Word to auto-refresh TOC and page fields on open."""
    settings = doc.settings.element
    if settings.find(qn("w:updateFields")) is None:
        uf = OxmlElement("w:updateFields")
        uf.set(qn("w:val"), "true")
        settings.append(uf)


def _configure_toc_styles(doc: Document, th: DocTheme, content_width_cm: float):
    """Ensure built-in TOC 1/2/3 styles exist, use clean fonts (zero DengXian), and right-aligned dot leaders."""
    specs = [
        ("TOC 1", 10.5, True, 0.0, 4, 2),
        ("TOC 2", 10.0, False, 0.74, 2, 1),
        ("TOC 3", 9.5, False, 1.48, 1, 1),
    ]
    styles_el = doc.styles.element
    for name, sz, is_bold, indent_cm, sb, sa in specs:
        style_id = name.replace(" ", "")
        existing = None
        for st in styles_el.findall(qn("w:style")):
            if st.get(qn("w:styleId")) == style_id:
                existing = st
                break
        if existing is None:
            existing = OxmlElement("w:style")
            existing.set(qn("w:type"), "paragraph")
            existing.set(qn("w:styleId"), style_id)
            nm = OxmlElement("w:name")
            nm.set(qn("w:val"), name.lower())
            existing.append(nm)
            based = OxmlElement("w:basedOn")
            based.set(qn("w:val"), "Normal")
            existing.append(based)
            nxt = OxmlElement("w:next")
            nxt.set(qn("w:val"), "Normal")
            existing.append(nxt)
            styles_el.append(existing)
        pPr = existing.find(qn("w:pPr"))
        if pPr is None:
            pPr = OxmlElement("w:pPr")
            existing.append(pPr)
        tabs = OxmlElement("w:tabs")
        tab = OxmlElement("w:tab")
        tab.set(qn("w:val"), "right")
        tab.set(qn("w:leader"), "dot")
        tab.set(qn("w:pos"), str(cm_to_dxa(content_width_cm)))
        tabs.append(tab)
        insert_ordered(pPr, tabs, PPR_ORDER)
        sp = OxmlElement("w:spacing")
        sp.set(qn("w:before"), str(sb * 20))
        sp.set(qn("w:after"), str(sa * 20))
        sp.set(qn("w:line"), "276")
        sp.set(qn("w:lineRule"), "auto")
        insert_ordered(pPr, sp, PPR_ORDER)
        if indent_cm > 0:
            ind = OxmlElement("w:ind")
            ind.set(qn("w:left"), str(cm_to_dxa(indent_cm)))
            insert_ordered(pPr, ind, PPR_ORDER)
        rPr = existing.find(qn("w:rPr"))
        if rPr is None:
            rPr = OxmlElement("w:rPr")
            existing.append(rPr)
        set_rfonts(rPr, east_asia=th.cn_heading if is_bold else th.cn_body, ascii_font=th.en_heading if is_bold else th.en_body)
        sz_el = OxmlElement("w:sz")
        sz_el.set(qn("w:val"), str(int(sz * 2)))
        insert_ordered(rPr, sz_el, RPR_ORDER)
        szcs = OxmlElement("w:szCs")
        szcs.set(qn("w:val"), str(int(sz * 2)))
        insert_ordered(rPr, szcs, RPR_ORDER)
        col = OxmlElement("w:color")
        col.set(qn("w:val"), th.accent_hex if is_bold else th.body_hex)
        insert_ordered(rPr, col, RPR_ORDER)
        if is_bold:
            insert_ordered(rPr, OxmlElement("w:b"), RPR_ORDER)


# ---------------------------------------------------------------------------
# Document Initialization
# ---------------------------------------------------------------------------

def create_document(
    theme: str | DocTheme = "monochrome",
    title: str = "",
    author: str = "",
    subject: str = "",
    margin_cm: float = 2.5,
    left_margin_cm: Optional[float] = None,
    first_line_indent: bool = False,
    h1_page_break: bool = True,
) -> Document:
    """Create an A4 Word document with clean native styles, zero DengXian, and clean metadata."""
    th = get_theme(theme)
    doc = Document()

    # Clean metadata (never leave default 'python-docx')
    doc.core_properties.title = title
    doc.core_properties.author = author
    doc.core_properties.subject = subject
    doc.core_properties.comments = ""
    doc.core_properties.last_modified_by = author

    # A4 portrait setup
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.PORTRAIT
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(margin_cm)
    sec.bottom_margin = Cm(margin_cm)
    sec.left_margin = Cm(left_margin_cm if left_margin_cm is not None else margin_cm)
    sec.right_margin = Cm(margin_cm)
    sec.header_distance = Cm(1.4)
    sec.footer_distance = Cm(1.4)

    content_w = 21.0 - (left_margin_cm if left_margin_cm is not None else margin_cm) - margin_cm

    _clean_doc_defaults(doc, th)
    _enable_update_fields(doc)

    # Normal style
    normal = doc.styles["Normal"]
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = rgb(th.body_hex)
    set_rfonts(normal.element.get_or_add_rPr(), east_asia=th.cn_body, ascii_font=th.en_body)
    npf = normal.paragraph_format
    npf.line_spacing = 1.35
    npf.widow_control = True
    npf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    if first_line_indent:
        npf.space_after = Pt(2)
        npf.first_line_indent = Pt(21)  # 2 Chinese chars at 10.5pt
    else:
        npf.space_after = Pt(6)
        npf.first_line_indent = Pt(0)

    # Heading 1 / 2 / 3 styles (native English names for Navigation Pane + TOC)
    heading_specs = [
        ("Heading 1", 16.0, 16, 8, h1_page_break, th.accent_hex),
        ("Heading 2", 13.0, 12, 5, False, th.accent_hex),
        ("Heading 3", 11.5, 8, 3, False, th.body_hex),
    ]
    for hname, sz, sb, sa, pbb, col_hex in heading_specs:
        st = doc.styles[hname]
        st.font.size = Pt(sz)
        st.font.bold = True
        st.font.color.rgb = rgb(col_hex)
        set_rfonts(st.element.get_or_add_rPr(), east_asia=th.cn_heading, ascii_font=th.en_heading)
        pf = st.paragraph_format
        pf.space_before = Pt(sb)
        pf.space_after = Pt(sa)
        pf.line_spacing = 1.2
        pf.keep_with_next = True
        pf.keep_together = True
        pf.widow_control = True
        pf.page_break_before = pbb
        pf.first_line_indent = Pt(0)
        pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
        st.next_paragraph_style = normal

    # Subtle bottom divider rule on Heading 1 for classic editorial finish
    h1_pPr = doc.styles["Heading 1"].element.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bot = OxmlElement("w:bottom")
    bot.set(qn("w:val"), "single")
    bot.set(qn("w:sz"), "6")
    bot.set(qn("w:space"), "4")
    bot.set(qn("w:color"), th.inner_rule_hex)
    pBdr.append(bot)
    insert_ordered(h1_pPr, pBdr, PPR_ORDER)

    _configure_toc_styles(doc, th, content_w)
    return doc


# ---------------------------------------------------------------------------
# Sections, Headers, Footers & TOC
# ---------------------------------------------------------------------------

def _add_field(paragraph, instr: str, placeholder: str = "", font_cn: str = "宋体", font_en: str = "Times New Roman", size_pt: float = 9.0, color_hex: str = "555555"):
    r_begin = paragraph.add_run()
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    r_begin._r.append(fld_begin)

    r_instr = paragraph.add_run()
    instr_el = OxmlElement("w:instrText")
    instr_el.set(qn("xml:space"), "preserve")
    instr_el.text = f" {instr} "
    r_instr._r.append(instr_el)

    r_sep = paragraph.add_run()
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    r_sep._r.append(fld_sep)

    if placeholder:
        r_ph = paragraph.add_run(placeholder)
        style_run(r_ph, font_cn, font_en, size_pt=size_pt, color_hex=color_hex)

    r_end = paragraph.add_run()
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    r_end._r.append(fld_end)


def setup_header_footer(
    section,
    header_text: str = "",
    show_page_number: bool = True,
    total_pages: bool = False,
    restart_page_num: bool = False,
    page_num_format: str = "decimal",  # "decimal" or "upperRoman"
    theme: str | DocTheme = "monochrome",
):
    th = get_theme(theme)
    section.header.is_linked_to_previous = False
    section.footer.is_linked_to_previous = False

    # Header
    hp = section.header.paragraphs[0]
    hp.text = ""
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    hp.paragraph_format.space_before = Pt(0)
    hp.paragraph_format.space_after = Pt(2)
    hp.paragraph_format.first_line_indent = Pt(0)
    if header_text:
        r = hp.add_run(header_text)
        style_run(r, th.cn_body, th.en_body, size_pt=8.5, color_hex=th.muted_hex)
        pPr = hp._p.get_or_add_pPr()
        pBdr = OxmlElement("w:pBdr")
        bot = OxmlElement("w:bottom")
        bot.set(qn("w:val"), "single")
        bot.set(qn("w:sz"), "4")
        bot.set(qn("w:space"), "3")
        bot.set(qn("w:color"), th.inner_rule_hex)
        pBdr.append(bot)
        insert_ordered(pPr, pBdr, PPR_ORDER)

    # Footer
    fp = section.footer.paragraphs[0]
    fp.text = ""
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fp.paragraph_format.space_before = Pt(0)
    fp.paragraph_format.space_after = Pt(0)
    fp.paragraph_format.first_line_indent = Pt(0)
    if show_page_number:
        if total_pages:
            r1 = fp.add_run("第 ")
            style_run(r1, th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)
            _add_field(fp, "PAGE", "1", th.cn_body, th.en_body, 9.0, th.muted_hex)
            r2 = fp.add_run(" 页 / 共 ")
            style_run(r2, th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)
            _add_field(fp, "NUMPAGES", "1", th.cn_body, th.en_body, 9.0, th.muted_hex)
            r3 = fp.add_run(" 页")
            style_run(r3, th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)
        else:
            r1 = fp.add_run("— ")
            style_run(r1, th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)
            _add_field(fp, "PAGE", "1", th.cn_body, th.en_body, 9.0, th.muted_hex)
            r2 = fp.add_run(" —")
            style_run(r2, th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)

    if restart_page_num or page_num_format != "decimal":
        sectPr = section._sectPr
        pgNumType = OxmlElement("w:pgNumType")
        if page_num_format != "decimal":
            pgNumType.set(qn("w:fmt"), page_num_format)
        if restart_page_num:
            pgNumType.set(qn("w:start"), "1")
        insert_ordered(sectPr, pgNumType, SECTPR_ORDER)


def add_cover_page(
    doc: Document,
    title: str,
    subtitle: str = "",
    kicker: str = "",
    meta_rows: Optional[Sequence[Tuple[str, str]]] = None,
    note: str = "",
    theme: str | DocTheme = "monochrome",
):
    """Build a crisp, classic, 100% human-editable cover page (zero text boxes, zero blank-line padding)."""
    th = get_theme(theme)
    sec = doc.sections[0]
    sec.header.is_linked_to_previous = False
    sec.footer.is_linked_to_previous = False

    # Kicker
    if kicker:
        pk = doc.add_paragraph()
        pk.paragraph_format.space_before = Pt(36)
        pk.paragraph_format.space_after = Pt(14)
        pk.paragraph_format.first_line_indent = Pt(0)
        pk.alignment = WD_ALIGN_PARAGRAPH.LEFT
        rk = pk.add_run(kicker)
        style_run(rk, th.cn_heading, th.en_heading, size_pt=10.5, bold=True, color_hex=th.muted_hex)

    # Main Title with crisp top rule
    pt = doc.add_paragraph()
    pt.paragraph_format.space_before = Pt(18 if kicker else 64)
    pt.paragraph_format.space_after = Pt(10)
    pt.paragraph_format.line_spacing = 1.2
    pt.paragraph_format.first_line_indent = Pt(0)
    pt.alignment = WD_ALIGN_PARAGRAPH.LEFT
    pPr = pt._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    top = OxmlElement("w:top")
    top.set(qn("w:val"), "single")
    top.set(qn("w:sz"), "18")
    top.set(qn("w:space"), "12")
    top.set(qn("w:color"), th.accent_hex)
    pBdr.append(top)
    insert_ordered(pPr, pBdr, PPR_ORDER)
    rt = pt.add_run(title)
    style_run(rt, th.cn_heading, th.en_heading, size_pt=24.0, bold=True, color_hex=th.accent_hex)

    # Subtitle
    if subtitle:
        ps = doc.add_paragraph()
        ps.paragraph_format.space_before = Pt(0)
        ps.paragraph_format.space_after = Pt(18)
        ps.paragraph_format.line_spacing = 1.35
        ps.paragraph_format.first_line_indent = Pt(0)
        ps.alignment = WD_ALIGN_PARAGRAPH.LEFT
        rs = ps.add_run(subtitle)
        style_run(rs, th.cn_body, th.en_body, size_pt=13.0, color_hex=th.muted_hex)

    # Metadata table pushed cleanly downward via paragraph spacing (no empty carriage returns)
    if meta_rows:
        spacer = doc.add_paragraph()
        spacer.paragraph_format.space_before = Pt(140)
        spacer.paragraph_format.space_after = Pt(6)
        spacer.paragraph_format.first_line_indent = Pt(0)
        pPr2 = spacer._p.get_or_add_pPr()
        pBdr2 = OxmlElement("w:pBdr")
        bot2 = OxmlElement("w:bottom")
        bot2.set(qn("w:val"), "single")
        bot2.set(qn("w:sz"), "6")
        bot2.set(qn("w:space"), "2")
        bot2.set(qn("w:color"), th.rule_hex)
        pBdr2.append(bot2)
        insert_ordered(pPr2, pBdr2, PPR_ORDER)

        tbl = doc.add_table(rows=len(meta_rows), cols=2)
        tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
        _set_table_fixed_widths(tbl, [3.6, 12.4])
        _set_table_borders(tbl, top="none", bottom="single", inside_h="single", inside_v="none", left="none", right="none", outer_color=th.rule_hex, inner_color=th.inner_rule_hex, outer_sz="6", inner_sz="4")
        _set_table_cell_margins(tbl, top=80, bottom=80, left=60, right=60)
        for i, (k, v) in enumerate(meta_rows):
            _set_row_cant_split(tbl.rows[i])
            c0, c1 = tbl.rows[i].cells
            p0 = c0.paragraphs[0]
            p0.paragraph_format.space_after = Pt(0)
            p0.paragraph_format.first_line_indent = Pt(0)
            p0.alignment = WD_ALIGN_PARAGRAPH.LEFT
            style_run(p0.add_run(k), th.cn_heading, th.en_heading, size_pt=10.5, bold=True, color_hex=th.muted_hex)

            p1 = c1.paragraphs[0]
            p1.paragraph_format.space_after = Pt(0)
            p1.paragraph_format.first_line_indent = Pt(0)
            p1.alignment = WD_ALIGN_PARAGRAPH.LEFT
            style_run(p1.add_run(v), th.cn_body, th.en_body, size_pt=10.5, color_hex=th.body_hex)

    if note:
        pn = doc.add_paragraph()
        pn.paragraph_format.space_before = Pt(24)
        pn.paragraph_format.space_after = Pt(0)
        pn.paragraph_format.first_line_indent = Pt(0)
        pn.alignment = WD_ALIGN_PARAGRAPH.LEFT
        style_run(pn.add_run(note), th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)


def add_toc_section(
    doc: Document,
    title: str = "目  录",
    levels: str = "1-3",
    header_text: str = "",
    body_header_text: str = "",
    show_body_total_pages: bool = False,
    theme: str | DocTheme = "monochrome",
):
    """Add an isolated TOC section (Roman numerals or blank) followed by a fresh body section starting at page 1."""
    th = get_theme(theme)
    toc_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_header_footer(toc_sec, header_text=header_text, show_page_number=False, theme=th)

    tp = doc.add_paragraph()
    tp.paragraph_format.space_before = Pt(6)
    tp.paragraph_format.space_after = Pt(12)
    tp.paragraph_format.first_line_indent = Pt(0)
    tp.paragraph_format.keep_with_next = True
    tp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    style_run(tp.add_run(title), th.cn_heading, th.en_heading, size_pt=16.0, bold=True, color_hex=th.accent_hex)

    p_toc = doc.add_paragraph()
    p_toc.paragraph_format.space_before = Pt(0)
    p_toc.paragraph_format.space_after = Pt(6)
    p_toc.paragraph_format.first_line_indent = Pt(0)
    _add_field(
        p_toc,
        f'TOC \\o "{levels}" \\h \\z \\u',
        placeholder="（在 Word 中右键点击“更新域”以自动生成页码目录）",
        font_cn=th.cn_body,
        font_en=th.en_body,
        size_pt=9.0,
        color_hex=th.muted_hex,
    )

    body_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_header_footer(
        body_sec,
        header_text=body_header_text or header_text,
        show_page_number=True,
        total_pages=show_body_total_pages,
        restart_page_num=True,
        theme=th,
    )
    return body_sec


def add_landscape_section(doc: Document, margin_cm: float = 2.2, header_text: Optional[str] = None, theme: str | DocTheme = "monochrome"):
    """Switch to A4 Landscape section (content width ~25.3 cm) for wide tables/diagrams."""
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width = Cm(29.7)
    sec.page_height = Cm(21.0)
    sec.top_margin = Cm(margin_cm)
    sec.bottom_margin = Cm(margin_cm)
    sec.left_margin = Cm(margin_cm)
    sec.right_margin = Cm(margin_cm)
    if header_text is not None:
        setup_header_footer(sec, header_text=header_text, show_page_number=True, restart_page_num=False, theme=theme)
    return sec


def add_portrait_section(doc: Document, margin_cm: float = 2.5, left_margin_cm: Optional[float] = None, header_text: Optional[str] = None, theme: str | DocTheme = "monochrome"):
    """Return to A4 Portrait section."""
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    sec.orientation = WD_ORIENT.PORTRAIT
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(margin_cm)
    sec.bottom_margin = Cm(margin_cm)
    sec.left_margin = Cm(left_margin_cm if left_margin_cm is not None else margin_cm)
    sec.right_margin = Cm(margin_cm)
    if header_text is not None:
        setup_header_footer(sec, header_text=header_text, show_page_number=True, restart_page_num=False, theme=theme)
    return sec


# ---------------------------------------------------------------------------
# Headings, Prose, Callouts, Bullets, Code Blocks
# ---------------------------------------------------------------------------

def add_heading(doc: Document, text: str, level: int = 1, page_break_before: Optional[bool] = None):
    if level not in (1, 2, 3):
        raise ValueError("Heading level must be 1, 2, or 3")
    p = doc.add_paragraph(text, style=f"Heading {level}")
    if page_break_before is not None:
        p.paragraph_format.page_break_before = page_break_before
    return p


def add_body(doc: Document, text: str, bold_prefix: Optional[str] = None, theme: str | DocTheme = "monochrome"):
    th = get_theme(theme)
    p = doc.add_paragraph(style="Normal")
    if bold_prefix:
        style_run(p.add_run(bold_prefix), th.cn_heading, th.en_heading, size_pt=10.5, bold=True, color_hex=th.accent_hex)
    style_run(p.add_run(text), th.cn_body, th.en_body, size_pt=10.5, color_hex=th.body_hex)
    return p


def add_bullet(doc: Document, text: str, bold_prefix: Optional[str] = None, symbol: str = "•", level: int = 0, theme: str | DocTheme = "monochrome"):
    """Clean hanging-indent list item (human-editable, zero broken numbering)."""
    th = get_theme(theme)
    p = doc.add_paragraph(style="Normal")
    pf = p.paragraph_format
    pf.left_indent = Cm(0.65 + level * 0.55)
    pf.first_line_indent = Cm(-0.35)
    pf.space_after = Pt(4)
    style_run(p.add_run(f"{symbol} "), th.cn_heading, th.en_heading, size_pt=10.5, bold=True, color_hex=th.accent_hex)
    if bold_prefix:
        style_run(p.add_run(bold_prefix), th.cn_heading, th.en_heading, size_pt=10.5, bold=True, color_hex=th.accent_hex)
    style_run(p.add_run(text), th.cn_body, th.en_body, size_pt=10.5, color_hex=th.body_hex)
    return p


def add_callout(doc: Document, text: str, title: Optional[str] = None, theme: str | DocTheme = "monochrome"):
    """Native paragraph-border callout (NOT a text box, NOT a nested table; 100% editable)."""
    th = get_theme(theme)
    p = doc.add_paragraph(style="Normal")
    pf = p.paragraph_format
    pf.left_indent = Cm(0.35)
    pf.right_indent = Cm(0.25)
    pf.first_line_indent = Pt(0)
    pf.space_before = Pt(8)
    pf.space_after = Pt(8)
    pf.line_spacing = 1.35
    pf.keep_together = True

    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    left = OxmlElement("w:left")
    left.set(qn("w:val"), "single")
    left.set(qn("w:sz"), "20")  # 2.5pt
    left.set(qn("w:space"), "8")
    left.set(qn("w:color"), th.callout_border_hex)
    pBdr.append(left)
    for side in ("top", "bottom", "right"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:space"), "6" if side in ("top", "bottom") else "8")
        el.set(qn("w:color"), th.callout_fill_hex)
        pBdr.append(el)
    insert_ordered(pPr, pBdr, PPR_ORDER)

    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), th.callout_fill_hex)
    insert_ordered(pPr, shd, PPR_ORDER)

    if title:
        style_run(p.add_run(f"{title}："), th.cn_heading, th.en_heading, size_pt=10.5, bold=True, color_hex=th.accent_hex)
    style_run(p.add_run(text), th.cn_body, th.en_body, size_pt=10.5, color_hex=th.body_hex)
    return p


def add_code_block(doc: Document, code_text: str, theme: str | DocTheme = "monochrome"):
    """Readable monospace shaded paragraph block."""
    th = get_theme(theme)
    p = doc.add_paragraph(style="Normal")
    pf = p.paragraph_format
    pf.left_indent = Cm(0.25)
    pf.right_indent = Cm(0.25)
    pf.first_line_indent = Pt(0)
    pf.space_before = Pt(6)
    pf.space_after = Pt(8)
    pf.line_spacing = 1.15
    pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
    pf.keep_together = True

    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    for side in ("top", "bottom", "left", "right"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:space"), "6")
        el.set(qn("w:color"), th.inner_rule_hex)
        pBdr.append(el)
    insert_ordered(pPr, pBdr, PPR_ORDER)

    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), th.code_fill_hex)
    insert_ordered(pPr, shd, PPR_ORDER)

    lines = code_text.rstrip("\n").split("\n")
    for idx, line in enumerate(lines):
        if idx > 0:
            p.add_run().add_break()
        r = p.add_run(line)
        style_run(r, th.cn_body, th.mono_font, size_pt=8.5, color_hex=th.body_hex)
    return p


def tighten_paragraph_for_widow(paragraph, val_twentieths_pt: int = -4):
    """Slightly tighten character spacing (e.g. -0.2pt) as last-resort fix for 1-2 char widow lines."""
    for run in paragraph.runs:
        rPr = run._r.get_or_add_rPr()
        sp = OxmlElement("w:spacing")
        sp.set(qn("w:val"), str(val_twentieths_pt))
        insert_ordered(rPr, sp, RPR_ORDER)


# ---------------------------------------------------------------------------
# Tables (Classic Monochrome Three-Line Tables, Fixed Grid, Safe Wrapping)
# ---------------------------------------------------------------------------

_LONG_TOKEN_RE = re.compile(r"[A-Za-z0-9_./:?&=%-]{18,}")


def soft_wrap_tokens(text: str) -> str:
    """Insert zero-width spaces after / _ . ? & inside long unbroken tokens so narrow table columns never explode."""
    def _wrap(match: re.Match) -> str:
        tok = match.group(0)
        return re.sub(r"([/_?&.])", lambda m: m.group(1) + "\u200b", tok)
    return _LONG_TOKEN_RE.sub(_wrap, text)


def _set_table_fixed_widths(table, col_widths_cm: Sequence[float]):
    total_dxa = sum(cm_to_dxa(w) for w in col_widths_cm)
    tblPr = table._tbl.tblPr
    tblW = OxmlElement("w:tblW")
    tblW.set(qn("w:w"), str(total_dxa))
    tblW.set(qn("w:type"), "dxa")
    insert_ordered(tblPr, tblW, TBLPR_ORDER)

    tblLayout = OxmlElement("w:tblLayout")
    tblLayout.set(qn("w:type"), "fixed")
    insert_ordered(tblPr, tblLayout, TBLPR_ORDER)

    # Sync tblGrid
    tblGrid = table._tbl.tblGrid
    if tblGrid is None:
        tblGrid = OxmlElement("w:tblGrid")
        table._tbl.insert(1, tblGrid)
    for el in list(tblGrid):
        tblGrid.remove(el)
    for w in col_widths_cm:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(cm_to_dxa(w)))
        tblGrid.append(gc)

    # Sync each cell tcW
    for row in table.rows:
        for idx, cell in enumerate(row.cells):
            if idx < len(col_widths_cm):
                tcPr = cell._tc.get_or_add_tcPr()
                tcW = OxmlElement("w:tcW")
                tcW.set(qn("w:w"), str(cm_to_dxa(col_widths_cm[idx])))
                tcW.set(qn("w:type"), "dxa")
                insert_ordered(tcPr, tcW, TCPR_ORDER)


def _set_table_borders(
    table,
    top="single",
    bottom="single",
    left="none",
    right="none",
    inside_h="single",
    inside_v="none",
    outer_color="1A1A1A",
    inner_color="D9D9D9",
    outer_sz="12",
    inner_sz="4",
):
    tblPr = table._tbl.tblPr
    tblBorders = OxmlElement("w:tblBorders")
    spec = [
        ("top", top, outer_sz, outer_color),
        ("left", left, inner_sz, inner_color),
        ("bottom", bottom, outer_sz, outer_color),
        ("right", right, inner_sz, inner_color),
        ("insideH", inside_h, inner_sz, inner_color),
        ("insideV", inside_v, inner_sz, inner_color),
    ]
    for name, val, sz, col in spec:
        el = OxmlElement(f"w:{name}")
        el.set(qn("w:val"), val)
        if val != "none":
            el.set(qn("w:sz"), sz)
            el.set(qn("w:space"), "0")
            el.set(qn("w:color"), col)
        tblBorders.append(el)
    insert_ordered(tblPr, tblBorders, TBLPR_ORDER)


def _set_table_cell_margins(table, top=100, bottom=100, left=140, right=140):
    tblPr = table._tbl.tblPr
    mar = OxmlElement("w:tblCellMar")
    for side, val in (("top", top), ("left", left), ("bottom", bottom), ("right", right)):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    insert_ordered(tblPr, mar, TBLPR_ORDER)


def _set_cell_shading(cell, fill_hex: str):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill_hex)
    insert_ordered(tcPr, shd, TCPR_ORDER)


def _set_cell_bottom_border(cell, sz: str = "6", color: str = "1A1A1A"):
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = tcPr.find(qn("w:tcBorders"))
    if tcBorders is None:
        tcBorders = OxmlElement("w:tcBorders")
        insert_ordered(tcPr, tcBorders, TCPR_ORDER, replace_existing=False)
    for ex in list(tcBorders):
        if _local(ex.tag) == "bottom":
            tcBorders.remove(ex)
    bot = OxmlElement("w:bottom")
    bot.set(qn("w:val"), "single")
    bot.set(qn("w:sz"), sz)
    bot.set(qn("w:space"), "0")
    bot.set(qn("w:color"), color)
    tcBorders.append(bot)


def _set_row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    if trPr.find(qn("w:cantSplit")) is None:
        trPr.append(OxmlElement("w:cantSplit"))


def _set_row_header(row):
    trPr = row._tr.get_or_add_trPr()
    if trPr.find(qn("w:tblHeader")) is None:
        trPr.append(OxmlElement("w:tblHeader"))


def add_table(
    doc: Document,
    headers: Sequence[str],
    rows: Sequence[Sequence[str]],
    col_widths_cm: Optional[Sequence[float]] = None,
    alignments: Optional[Sequence[str]] = None,  # list of 'left' | 'center' | 'right'
    caption: Optional[str] = None,
    total_width_cm: float = 15.8,
    theme: str | DocTheme = "monochrome",
    zebra: bool = False,
    inner_lines: bool = True,
    auto_wrap_tokens: bool = True,
):
    """Create a classic borderless-vertical three-line table with caption ABOVE, cantSplit, tblHeader, and safe padding."""
    th = get_theme(theme)
    ncols = len(headers)
    if col_widths_cm is None:
        col_widths_cm = [round(total_width_cm / ncols, 2)] * ncols

    if caption:
        cp = doc.add_paragraph(style="Normal")
        cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cp.paragraph_format.space_before = Pt(8)
        cp.paragraph_format.space_after = Pt(4)
        cp.paragraph_format.first_line_indent = Pt(0)
        cp.paragraph_format.keep_with_next = True
        style_run(cp.add_run(caption), th.cn_heading, th.en_heading, size_pt=9.0, bold=True, color_hex=th.body_hex)

    tbl = doc.add_table(rows=1 + len(rows), cols=ncols)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_fixed_widths(tbl, col_widths_cm)
    _set_table_borders(
        tbl,
        top="single",
        bottom="single",
        left="none",
        right="none",
        inside_h="single" if inner_lines else "none",
        inside_v="none",
        outer_color=th.rule_hex,
        inner_color=th.inner_rule_hex,
        outer_sz="12",
        inner_sz="4",
    )
    _set_table_cell_margins(tbl, top=95, bottom=95, left=130, right=130)

    align_map = {
        "left": WD_ALIGN_PARAGRAPH.LEFT,
        "center": WD_ALIGN_PARAGRAPH.CENTER,
        "right": WD_ALIGN_PARAGRAPH.RIGHT,
    }

    # Header row
    hrow = tbl.rows[0]
    _set_row_cant_split(hrow)
    _set_row_header(hrow)
    for j, htxt in enumerate(headers):
        cell = hrow.cells[j]
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        _set_cell_shading(cell, th.header_fill_hex)
        _set_cell_bottom_border(cell, sz="6", color=th.rule_hex)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.15
        p.paragraph_format.first_line_indent = Pt(0)
        al = alignments[j] if alignments and j < len(alignments) else "left"
        p.alignment = align_map.get(al, WD_ALIGN_PARAGRAPH.LEFT)
        style_run(p.add_run(str(htxt)), th.cn_heading, th.en_heading, size_pt=9.0, bold=True, color_hex=th.header_text_hex)

    # Data rows
    for i, rdata in enumerate(rows):
        row = tbl.rows[i + 1]
        _set_row_cant_split(row)
        for j, val in enumerate(rdata):
            cell = row.cells[j]
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            if zebra and i % 2 == 1:
                _set_cell_shading(cell, th.zebra_fill_hex)
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.18
            p.paragraph_format.first_line_indent = Pt(0)
            al = alignments[j] if alignments and j < len(alignments) else "left"
            p.alignment = align_map.get(al, WD_ALIGN_PARAGRAPH.LEFT)
            s = str(val)
            if auto_wrap_tokens:
                s = soft_wrap_tokens(s)
            style_run(p.add_run(s), th.cn_body, th.en_body, size_pt=9.0, color_hex=th.body_hex)

    # Subtle spacing after table
    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(4)
    sp.paragraph_format.line_spacing = Pt(4)
    sp.paragraph_format.first_line_indent = Pt(0)
    return tbl


# ---------------------------------------------------------------------------
# Images: Auto-Crop Whitespace, Compress, Single / Side-by-Side / With-Text
# ---------------------------------------------------------------------------

def prepare_image(
    src_path: str,
    out_path: Optional[str] = None,
    target_width_cm: float = 14.0,
    dpi: int = 300,
    pad_px: int = 8,
    bg_tol: int = 12,
) -> str:
    """Auto-crop uniform outer whitespace and cap oversampled pixels to keep docx crisp and lean."""
    im = Image.open(src_path)
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        bg = Image.new("RGB", im.size, (255, 255, 255))
        rgba = im.convert("RGBA")
        bg.paste(rgba, mask=rgba.split()[3])
        im = bg
    else:
        im = im.convert("RGB")

    # Auto-crop based on top-left corner background color
    corner = im.getpixel((0, 0))
    bg_img = Image.new("RGB", im.size, corner)
    diff = ImageChops.difference(im, bg_img).convert("L")
    mask = diff.point(lambda x: 255 if x > bg_tol else 0)
    bbox = mask.getbbox()
    if bbox:
        l, t, r, b = bbox
        l = max(0, l - pad_px)
        t = max(0, t - pad_px)
        r = min(im.width, r + pad_px)
        b = min(im.height, b + pad_px)
        im = im.crop((l, t, r, b))

    # Cap oversampled width to target physical width * dpi
    max_w = int(round((target_width_cm / 2.54) * dpi))
    if im.width > max_w and max_w > 200:
        new_h = int(round(im.height * (max_w / im.width)))
        im = im.resize((max_w, new_h), Image.Resampling.LANCZOS)

    if out_path is None:
        fd, out_path = tempfile.mkstemp(suffix=".png", prefix="docx_kit_img_")
        os.close(fd)
    im.save(out_path, format="PNG", optimize=True)
    return out_path


def add_figure(
    doc: Document,
    img_path: str,
    caption: str = "",
    width_cm: float = 14.0,
    auto_crop: bool = True,
    theme: str | DocTheme = "monochrome",
):
    """Insert a crisp centered inline figure with keep_with_next and caption BELOW."""
    th = get_theme(theme)
    actual_path = prepare_image(img_path, target_width_cm=width_cm) if auto_crop else img_path

    p_img = doc.add_paragraph()
    p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img.paragraph_format.space_before = Pt(6)
    p_img.paragraph_format.space_after = Pt(3)
    p_img.paragraph_format.first_line_indent = Pt(0)
    p_img.paragraph_format.keep_with_next = bool(caption)
    p_img.add_run().add_picture(actual_path, width=Cm(width_cm))

    if caption:
        p_cap = doc.add_paragraph()
        p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_cap.paragraph_format.space_before = Pt(0)
        p_cap.paragraph_format.space_after = Pt(8)
        p_cap.paragraph_format.first_line_indent = Pt(0)
        style_run(p_cap.add_run(caption), th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)


def add_side_by_side_figures(
    doc: Document,
    items: Sequence[Tuple[str, str]],  # [(img_path, subcaption), ...]
    caption: str = "",
    total_width_cm: float = 15.6,
    gap_cm: float = 0.4,
    auto_crop: bool = True,
    theme: str | DocTheme = "monochrome",
):
    """Place 2 or 3 related figures side by side in a clean borderless layout table."""
    th = get_theme(theme)
    n = len(items)
    if n < 2 or n > 3:
        raise ValueError("Side-by-side figures supports 2 or 3 items.")
    col_w = round((total_width_cm - gap_cm * (n - 1)) / n, 2)
    img_w = round(col_w - 0.15, 2)

    tbl = doc.add_table(rows=1, cols=n)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_fixed_widths(tbl, [round(total_width_cm / n, 2)] * n)
    _set_table_borders(tbl, top="none", bottom="none", left="none", right="none", inside_h="none", inside_v="none")
    _set_table_cell_margins(tbl, top=40, bottom=40, left=60, right=60)
    _set_row_cant_split(tbl.rows[0])

    for j, (path, subcap) in enumerate(items):
        actual = prepare_image(path, target_width_cm=img_w) if auto_crop else path
        cell = tbl.rows[0].cells[j]
        cell.vertical_alignment = WD_ALIGN_VERTICAL.BOTTOM
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.first_line_indent = Pt(0)
        p.add_run().add_picture(actual, width=Cm(img_w))
        if subcap:
            ps = cell.add_paragraph()
            ps.alignment = WD_ALIGN_PARAGRAPH.CENTER
            ps.paragraph_format.space_before = Pt(1)
            ps.paragraph_format.space_after = Pt(0)
            ps.paragraph_format.first_line_indent = Pt(0)
            style_run(ps.add_run(subcap), th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)

    if caption:
        p_cap = doc.add_paragraph()
        p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_cap.paragraph_format.space_before = Pt(3)
        p_cap.paragraph_format.space_after = Pt(8)
        p_cap.paragraph_format.first_line_indent = Pt(0)
        style_run(p_cap.add_run(caption), th.cn_body, th.en_body, size_pt=9.0, color_hex=th.muted_hex)


def add_image_with_text(
    doc: Document,
    img_path: str,
    paragraphs: Sequence[str],
    img_width_cm: float = 5.8,
    img_side: str = "left",  # "left" or "right"
    img_caption: str = "",
    total_width_cm: float = 15.6,
    auto_crop: bool = True,
    theme: str | DocTheme = "monochrome",
):
    """Cross-platform stable side-by-side image + prose layout (never drifts in Word or WPS)."""
    th = get_theme(theme)
    text_col_w = round(total_width_cm - img_width_cm - 0.5, 2)
    widths = [img_width_cm + 0.5, text_col_w] if img_side == "left" else [text_col_w, img_width_cm + 0.5]

    tbl = doc.add_table(rows=1, cols=2)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_fixed_widths(tbl, widths)
    _set_table_borders(tbl, top="none", bottom="none", left="none", right="none", inside_h="none", inside_v="none")
    _set_table_cell_margins(tbl, top=40, bottom=40, left=80, right=80)
    _set_row_cant_split(tbl.rows[0])

    img_cell = tbl.rows[0].cells[0] if img_side == "left" else tbl.rows[0].cells[1]
    txt_cell = tbl.rows[0].cells[1] if img_side == "left" else tbl.rows[0].cells[0]
    img_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    txt_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER

    actual = prepare_image(img_path, target_width_cm=img_width_cm) if auto_crop else img_path
    pi = img_cell.paragraphs[0]
    pi.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pi.paragraph_format.space_after = Pt(2)
    pi.paragraph_format.first_line_indent = Pt(0)
    pi.add_run().add_picture(actual, width=Cm(img_width_cm))
    if img_caption:
        pc = img_cell.add_paragraph()
        pc.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pc.paragraph_format.space_after = Pt(0)
        pc.paragraph_format.first_line_indent = Pt(0)
        style_run(pc.add_run(img_caption), th.cn_body, th.en_body, size_pt=8.5, color_hex=th.muted_hex)

    for idx, txt in enumerate(paragraphs):
        pt = txt_cell.paragraphs[0] if idx == 0 else txt_cell.add_paragraph()
        pt.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        pt.paragraph_format.line_spacing = 1.32
        pt.paragraph_format.space_after = Pt(4 if idx < len(paragraphs) - 1 else 0)
        pt.paragraph_format.first_line_indent = Pt(0)
        style_run(pt.add_run(txt), th.cn_body, th.en_body, size_pt=10.0, color_hex=th.body_hex)


# ---------------------------------------------------------------------------
# Native Word Math Equations (OMML <m:oMath> / <m:oMathPara>)
# ---------------------------------------------------------------------------

_LATEX_SYMBOLS = {
    r"\alpha": "α", r"\beta": "β", r"\gamma": "γ", r"\delta": "δ", r"\epsilon": "ε",
    r"\varepsilon": "ε", r"\zeta": "ζ", r"\eta": "η", r"\theta": "θ", r"\lambda": "λ",
    r"\mu": "μ", r"\nu": "ν", r"\xi": "ξ", r"\pi": "π", r"\rho": "ρ", r"\sigma": "σ",
    r"\tau": "τ", r"\phi": "φ", r"\varphi": "φ", r"\chi": "χ", r"\psi": "ψ", r"\omega": "ω",
    r"\Gamma": "Γ", r"\Delta": "Δ", r"\Theta": "Θ", r"\Lambda": "Λ", r"\Pi": "Π",
    r"\Sigma": "Σ", r"\Phi": "Φ", r"\Psi": "Ψ", r"\Omega": "Ω",
    r"\le": "≤", r"\leq": "≤", r"\ge": "≥", r"\geq": "≥", r"\ne": "≠", r"\neq": "≠",
    r"\approx": "≈", r"\equiv": "≡", r"\pm": "±", r"\mp": "∓", r"\times": "×",
    r"\cdot": "·", r"\div": "÷", r"\in": "∈", r"\notin": "∉", r"\subset": "⊂",
    r"\subseteq": "⊆", r"\cup": "∪", r"\cap": "∩", r"\infty": "∞", r"\partial": "∂",
    r"\nabla": "∇", r"\forall": "∀", r"\exists": "∃", r"\to": "→", r"\rightarrow": "→",
    r"\Rightarrow": "⇒", r"\leftrightarrow": "↔", r"\ldots": "…", r"\cdots": "⋯",
    r"\sum": "∑", r"\prod": "∏", r"\int": "∫",
}

M_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _xml_esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _m_run(text: str, normal: bool = False) -> str:
    nor = "<m:rPr><m:nor/></m:rPr>" if normal else ""
    return f'<m:r>{nor}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">{_xml_esc(text)}</m:t></m:r>'


def _read_group(expr: str, pos: int) -> Tuple[str, int]:
    while pos < len(expr) and expr[pos].isspace():
        pos += 1
    if pos >= len(expr):
        return "", pos
    if expr[pos] == "{":
        depth = 1
        start = pos + 1
        i = start
        while i < len(expr) and depth > 0:
            if expr[i] == "{":
                depth += 1
            elif expr[i] == "}":
                depth -= 1
            i += 1
        return expr[start:i - 1], i
    if expr[pos] == "\\":
        m = re.match(r"\\[A-Za-z]+", expr[pos:])
        if m:
            return m.group(0), pos + len(m.group(0))
    return expr[pos], pos + 1


def _parse_latex_nodes(expr: str) -> str:
    """Convert common math LaTeX (frac, sqrt, sup, sub, nary sum/prod/int, Greek, operators, text) into OMML inner XML."""
    out: List[str] = []
    i = 0
    n = len(expr)
    while i < n:
        ch = expr[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "{":
            grp, i = _read_group(expr, i)
            out.append(_parse_latex_nodes(grp))
            continue
        if expr.startswith(r"\frac", i):
            num, i = _read_group(expr, i + 5)
            den, i = _read_group(expr, i)
            out.append(f"<m:f><m:num>{_parse_latex_nodes(num)}</m:num><m:den>{_parse_latex_nodes(den)}</m:den></m:f>")
            continue
        if expr.startswith(r"\sqrt", i):
            arg, i = _read_group(expr, i + 5)
            out.append(f"<m:rad><m:radPr><m:degHide m:val=\"1\"/></m:radPr><m:deg/><m:e>{_parse_latex_nodes(arg)}</m:e></m:rad>")
            continue
        if expr.startswith(r"\text", i) or expr.startswith(r"\mathrm", i):
            cmd_len = 5 if expr.startswith(r"\text", i) else 7
            arg, i = _read_group(expr, i + cmd_len)
            out.append(_m_run(arg, normal=True))
            continue
        # N-ary operators (\sum, \prod, \int) with optional _ and ^
        nary_match = re.match(r"\\(sum|prod|int)\b", expr[i:])
        if nary_match:
            sym = _LATEX_SYMBOLS["\\" + nary_match.group(1)]
            i += len(nary_match.group(0))
            sub_s, sup_s = "", ""
            for _ in range(2):
                while i < n and expr[i].isspace():
                    i += 1
                if i < n and expr[i] == "_":
                    sub_s, i = _read_group(expr, i + 1)
                elif i < n and expr[i] == "^":
                    sup_s, i = _read_group(expr, i + 1)
            sub_hide = "" if sub_s else '<m:subHide m:val="1"/>'
            sup_hide = "" if sup_s else '<m:supHide m:val="1"/>'
            lim_loc = '<m:limLoc m:val="undOvr"/>' if nary_match.group(1) in ("sum", "prod") else '<m:limLoc m:val="subSup"/>'
            out.append(
                f'<m:nary><m:naryPr><m:chr m:val="{sym}"/>{lim_loc}{sub_hide}{sup_hide}</m:naryPr>'
                f'<m:sub>{_parse_latex_nodes(sub_s)}</m:sub>'
                f'<m:sup>{_parse_latex_nodes(sup_s)}</m:sup><m:e/></m:nary>'
            )
            continue
        # Commands / symbols
        if ch == "\\":
            m = re.match(r"\\[A-Za-z]+", expr[i:])
            if m:
                cmd = m.group(0)
                i += len(cmd)
                if cmd in (r"\left", r"\right"):
                    continue
                if cmd in _LATEX_SYMBOLS:
                    tok_xml = _m_run(_LATEX_SYMBOLS[cmd], normal=False)
                else:
                    tok_xml = _m_run(cmd[1:], normal=True)
            else:
                i += 1
                tok_xml = _m_run(expr[i - 1], normal=True)
        else:
            # Consume token
            tok_xml = _m_run(ch, normal=(not ch.isalpha()))
            i += 1

        # Check trailing _ and ^ on this atom
        sub_s, sup_s = None, None
        while True:
            j = i
            while j < n and expr[j].isspace():
                j += 1
            if j < n and expr[j] == "_" and sub_s is None:
                sub_s, i = _read_group(expr, j + 1)
            elif j < n and expr[j] == "^" and sup_s is None:
                sup_s, i = _read_group(expr, j + 1)
            else:
                break
        if sub_s is not None and sup_s is not None:
            out.append(
                f"<m:sSubSup><m:e>{tok_xml}</m:e>"
                f"<m:sub>{_parse_latex_nodes(sub_s)}</m:sub>"
                f"<m:sup>{_parse_latex_nodes(sup_s)}</m:sup></m:sSubSup>"
            )
        elif sub_s is not None:
            out.append(f"<m:sSub><m:e>{tok_xml}</m:e><m:sub>{_parse_latex_nodes(sub_s)}</m:sub></m:sSub>")
        elif sup_s is not None:
            out.append(f"<m:sSup><m:e>{tok_xml}</m:e><m:sup>{_parse_latex_nodes(sup_s)}</m:sup></m:sSup>")
        else:
            out.append(tok_xml)
    return "".join(out)


def latex_to_omml_element(latex_expr: str, display: bool = False):
    inner = _parse_latex_nodes(latex_expr.strip().strip("$"))
    if display:
        xml = f'<m:oMathPara xmlns:m="{M_NS}" xmlns:w="{W_NS}"><m:oMath>{inner}</m:oMath></m:oMathPara>'
    else:
        xml = f'<m:oMath xmlns:m="{M_NS}" xmlns:w="{W_NS}">{inner}</m:oMath>'
    return parse_xml(xml)


def add_inline_math(paragraph, latex_expr: str):
    """Append a native editable Word inline OMML formula into a paragraph."""
    paragraph._p.append(latex_to_omml_element(latex_expr, display=False))
    return paragraph


def add_numbered_equation(
    doc: Document,
    latex_expr: str,
    number_label: str = "",
    total_width_cm: float = 15.8,
    theme: str | DocTheme = "monochrome",
):
    """Centered native Word OMML display equation with clean right-aligned equation number (e.g. (2-1))."""
    th = get_theme(theme)
    w_side = round(total_width_cm * 0.12, 2)
    w_mid = round(total_width_cm - 2 * w_side, 2)
    tbl = doc.add_table(rows=1, cols=3)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_fixed_widths(tbl, [w_side, w_mid, w_side])
    _set_table_borders(tbl, top="none", bottom="none", left="none", right="none", inside_h="none", inside_v="none")
    _set_table_cell_margins(tbl, top=50, bottom=50, left=20, right=20)
    _set_row_cant_split(tbl.rows[0])

    c0, c1, c2 = tbl.rows[0].cells
    for c in (c0, c1, c2):
        c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER

    c0.paragraphs[0].paragraph_format.space_after = Pt(0)
    p_eq = c1.paragraphs[0]
    p_eq.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_eq.paragraph_format.space_before = Pt(2)
    p_eq.paragraph_format.space_after = Pt(2)
    p_eq.paragraph_format.first_line_indent = Pt(0)
    p_eq._p.append(latex_to_omml_element(latex_expr, display=True))

    p_num = c2.paragraphs[0]
    p_num.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_num.paragraph_format.space_before = Pt(0)
    p_num.paragraph_format.space_after = Pt(0)
    p_num.paragraph_format.first_line_indent = Pt(0)
    if number_label:
        style_run(p_num.add_run(number_label), th.cn_body, th.en_body, size_pt=10.5, color_hex=th.body_hex)
    return tbl
