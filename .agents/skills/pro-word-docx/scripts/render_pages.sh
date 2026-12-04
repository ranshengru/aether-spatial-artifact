#!/usr/bin/env bash
# render_pages.sh — Refresh TOC/fields via Microsoft Word (macOS) -> Export PDF -> Render PNGs per page.
# Falls back to LibreOffice (soffice) if Word is unavailable.
#
# Usage:
#   bash render_pages.sh <input.docx> <output_dir> [dpi=150] [--update-in-place]

set -euo pipefail

if [ $# -lt 2 ]; then
  echo "Usage: $0 <input.docx> <output_dir> [dpi=150] [--update-in-place]" >&2
  exit 2
fi

INPUT_DOCX="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
OUT_DIR="$2"
DPI="${3:-150}"
UPDATE_IN_PLACE="false"
if [ "${4:-}" = "--update-in-place" ] || [ "${3:-}" = "--update-in-place" ]; then
  UPDATE_IN_PLACE="true"
  if [ "${3:-}" = "--update-in-place" ]; then
    DPI="150"
  fi
fi

mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"
BASE_NAME="$(basename "$INPUT_DOCX" .docx)"
PDF_PATH="$OUT_DIR/${BASE_NAME}.pdf"

# Clean previous page renders
rm -f "$OUT_DIR"/page-*.png "$PDF_PATH"

RENDER_ENGINE="none"

if [ -d "/Applications/Microsoft Word.app" ] && command -v osascript >/dev/null 2>&1; then
  echo "[render_pages] Using Microsoft Word.app to update TOC/fields and export PDF..."
  WORK_DOCX="$INPUT_DOCX"
  if [ "$UPDATE_IN_PLACE" != "true" ]; then
    WORK_DOCX="$OUT_DIR/${BASE_NAME}.rendered.docx"
    cp "$INPUT_DOCX" "$WORK_DOCX"
  fi

  osascript <<EOF
set docxPath to POSIX file "$WORK_DOCX" as text
set pdfPath to POSIX file "$PDF_PATH" as text
tell application "Microsoft Word"
  activate
  open file name docxPath
  delay 1.2
  set theDoc to active document
  try
    repeat with tocObj in (tables of contents of theDoc)
      update tocObj
    end repeat
  end try
  try
    repeat with fldObj in (fields of theDoc)
      update field fldObj
    end repeat
  end try
  if "$UPDATE_IN_PLACE" is "true" then
    save theDoc
  end if
  save as theDoc file name pdfPath file format format PDF
  close theDoc saving no
end tell
EOF
  if [ -f "$PDF_PATH" ]; then
    RENDER_ENGINE="Microsoft Word"
  fi
fi

if [ "$RENDER_ENGINE" = "none" ] && command -v soffice >/dev/null 2>&1; then
  echo "[render_pages] Word unavailable; falling back to LibreOffice (note: pagination may differ slightly from Word)..."
  soffice --headless --convert-to pdf --outdir "$OUT_DIR" "$INPUT_DOCX"
  if [ -f "$PDF_PATH" ]; then
    RENDER_ENGINE="LibreOffice"
  fi
fi

if [ "$RENDER_ENGINE" = "none" ]; then
  echo "[render_pages] ERROR: Neither Microsoft Word.app automation nor soffice succeeded in creating PDF." >&2
  echo "  Tip: If running inside a sandbox, retry with BypassSandbox=true so osascript can talk to Microsoft Word." >&2
  exit 1
fi

if ! command -v pdftoppm >/dev/null 2>&1; then
  echo "[render_pages] ERROR: pdftoppm not found. PDF was generated at: $PDF_PATH" >&2
  exit 1
fi

pdftoppm -png -r "$DPI" "$PDF_PATH" "$OUT_DIR/page"
PAGE_COUNT=$(ls -1 "$OUT_DIR"/page-*.png 2>/dev/null | wc -l | tr -d ' ')
echo "[render_pages] Engine: $RENDER_ENGINE | PDF: $PDF_PATH | Pages rendered: $PAGE_COUNT"
ls -1 "$OUT_DIR"/page-*.png
