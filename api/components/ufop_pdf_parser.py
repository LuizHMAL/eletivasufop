"""Parser for official UFOP PROGRAD curriculum grid PDFs.

Uses PyMuPDF when installed and falls back to a pure-Python PDF stream
extractor (zlib + text-matrix coordinates + ToUnicode CMap) so it runs in
lightweight serverless environments without native PDF dependencies.
"""

from __future__ import annotations

import re
import unicodedata
import zlib
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

try:
    import pymupdf  # type: ignore
except ImportError:  # pragma: no cover - tested explicitly in pure-python mode
    pymupdf = None  # type: ignore

CODE_RE = re.compile(r"\b([A-Z]{3}\d{3})\b")
HOURS_RE = re.compile(r"\b(\d{3,4})\s*horas?\b", re.IGNORECASE)
COURSE_LINE_RE = re.compile(
    r"CURSO\s+DE\s+(.+?)\s*-\s*(\d{4}/\d(?:\s*\([^)]+\))?)",
    re.IGNORECASE,
)
CAMPUS_LINE_RE = re.compile(r"(CAMPUS\s+.+)", re.IGNORECASE)


@dataclass
class _TextSpan:
    x: float
    y: float
    text: str


def _strip_accents(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")


_LOWERCASE_WORDS = {
    "a", "ao", "aos", "as", "com", "da", "das", "de", "do", "dos",
    "e", "em", "na", "nas", "no", "nos", "o", "os", "ou", "para", "por", "sob", "à", "às",
}
_UPPERCASE_TOKENS = {
    "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
    "IA", "TI", "SI", "TCC", "PCP", "SIG", "IOT",
}


def _format_course_name(raw_name: str) -> str:
    """Format ALL-CAPS UFOP discipline titles into readable Portuguese Title Case."""
    cleaned = _clean_cell(raw_name)
    if not cleaned or not cleaned.isupper():
        return cleaned
    words = cleaned.split(" ")
    out: List[str] = []
    for idx, word in enumerate(words):
        # Preserve punctuation around sub-tokens (e.g. "SISTEMAS:" or "HUMANO-COMPUTADOR")
        parts = re.split(r"([-/,:()])", word)
        formatted_parts: List[str] = []
        for p in parts:
            if not p or p in "-/,:()":
                formatted_parts.append(p)
                continue
            upper_p = p.upper()
            lower_p = p.lower()
            if upper_p in _UPPERCASE_TOKENS:
                formatted_parts.append(upper_p)
            elif idx > 0 and lower_p in _LOWERCASE_WORDS:
                formatted_parts.append(lower_p)
            else:
                formatted_parts.append(lower_p.capitalize())
        out.append("".join(formatted_parts))
    return " ".join(out)


def _clean_cell(value: Optional[str]) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", value).strip()


def _parse_int(value: str) -> Optional[int]:
    cleaned = _clean_cell(value)
    if not cleaned:
        return None
    m = re.search(r"\d+", cleaned)
    return int(m.group(0)) if m else None


def _parse_prerequisitos(raw_text: str) -> Tuple[List[str], Optional[int]]:
    if not raw_text:
        return [], None

    codes: List[str] = []
    for code in CODE_RE.findall(raw_text.upper()):
        if code not in codes:
            codes.append(code)

    horas_minimas: Optional[int] = None
    hours_match = HOURS_RE.search(raw_text)
    if hours_match:
        horas_minimas = int(hours_match.group(1))
    elif not codes:
        stripped = _clean_cell(raw_text)
        if stripped.isdigit():
            horas_minimas = int(stripped)

    return codes, horas_minimas


def _extract_metadata(first_page_text: str) -> Dict[str, str]:
    curso = "Curso UFOP"
    curriculo = ""
    campus = "UFOP"

    for raw_line in first_page_text.splitlines():
        line = _clean_cell(raw_line)
        if not line:
            continue
        course_match = COURSE_LINE_RE.search(line)
        if course_match:
            curso = f"{course_match.group(1).strip()} - {course_match.group(2).strip()}"
            curriculo_match = re.search(r"\d{4}/\d", course_match.group(2))
            curriculo = curriculo_match.group(0) if curriculo_match else course_match.group(2).strip()
            continue
        campus_match = CAMPUS_LINE_RE.search(line)
        if campus_match and "CAMPUS" in line.upper():
            campus = campus_match.group(1).strip()

    return {"curso": curso, "campus": campus, "curriculo": curriculo}


def _classify_table(rows: List[List[Optional[str]]]) -> Optional[str]:
    if not rows:
        return None
    header_text = _strip_accents(" ".join(_clean_cell(c) for c in rows[0])).upper()
    if "DISCIPLINAS OBRIGATORIAS" in header_text:
        return "obrigatorias"
    if "DISCIPLINAS ELETIVAS" in header_text:
        return "eletivas"
    if "ATIVIDADES" in header_text and "CARATER" in header_text:
        return "atividades"
    if "COMPONENTES CURRICULARES EXIGIDOS" in header_text:
        return "integralizacao"
    return None


def _is_subheader_row(row: List[Optional[str]]) -> bool:
    tokens = {_strip_accents(_clean_cell(c)).upper() for c in row if _clean_cell(c)}
    return bool(tokens) and tokens.issubset({"T", "P", "AULAS"})


def _build_col_map(
    header_row: List[Optional[str]],
    subheader_row: Optional[List[Optional[str]]] = None,
) -> Dict[str, int]:
    col_map: Dict[str, int] = {}
    for idx, cell in enumerate(header_row):
        norm = _strip_accents(_clean_cell(cell)).upper()
        if not norm:
            continue
        if "CODIGO" in norm:
            col_map["codigo"] = idx
        elif "DISCIPLINAS" in norm or "ATIVIDADES" in norm:
            col_map["nome"] = idx
        elif "PRE-REQUISITO" in norm or "PREREQUISITO" in norm:
            col_map["prerequisito"] = idx
        elif "CARATER" in norm:
            col_map["carater"] = idx
        elif "CHS" in norm:
            col_map["chs"] = idx
        elif "CHA" in norm:
            col_map["cha"] = idx
        elif "AULAS" in norm and "aulas_t" not in col_map:
            col_map["aulas_t"] = idx
            col_map["aulas_p"] = idx + 1
        elif norm == "PER" or "PERIODO" in norm:
            col_map["periodo"] = idx

    if subheader_row:
        for idx, cell in enumerate(subheader_row):
            norm = _strip_accents(_clean_cell(cell)).upper()
            if norm == "T":
                col_map["aulas_t"] = idx
            elif norm == "P":
                col_map["aulas_p"] = idx
    return col_map


def _cell_at(row: List[Optional[str]], idx: Optional[int]) -> str:
    if idx is None or idx < 0 or idx >= len(row):
        return ""
    return row[idx] or ""


def _parse_course_rows(
    rows: List[List[Optional[str]]],
    obrigatoria: bool,
    disciplinas: Dict[str, Dict[str, Any]],
) -> None:
    has_subheader = len(rows) > 1 and _is_subheader_row(rows[1])
    col_map = _build_col_map(rows[0], rows[1] if has_subheader else None)
    start_idx = 2 if has_subheader else 1

    for row in rows[start_idx:]:
        codigo = _clean_cell(_cell_at(row, col_map.get("codigo"))).upper()
        if not CODE_RE.fullmatch(codigo):
            continue

        nome = _format_course_name(_cell_at(row, col_map.get("nome")))
        prereqs, horas_minimas = _parse_prerequisitos(
            _cell_at(row, col_map.get("prerequisito"))
        )
        chs = _clean_cell(_cell_at(row, col_map.get("chs")))
        cha = _parse_int(_cell_at(row, col_map.get("cha")))
        periodo = _parse_int(_cell_at(row, col_map.get("periodo"))) if obrigatoria else None
        aulas_t = _parse_int(_cell_at(row, col_map.get("aulas_t")))
        aulas_p = _parse_int(_cell_at(row, col_map.get("aulas_p")))

        entry: Dict[str, Any] = {
            "nome": nome,
            "obrigatoria": obrigatoria,
            "prerequisitos": prereqs,
            "periodo": periodo,
            "chs": chs,
            "cha": cha,
        }
        if aulas_t is not None or aulas_p is not None:
            entry["aulas"] = {"t": aulas_t or 0, "p": aulas_p or 0}
        if horas_minimas is not None:
            entry["horas_minimas"] = horas_minimas

        disciplinas[codigo] = entry


def _parse_activity_rows(
    rows: List[List[Optional[str]]],
    atividades: List[Dict[str, Any]],
) -> None:
    col_map = _build_col_map(rows[0])
    for row in rows[1:]:
        codigo = _clean_cell(_cell_at(row, col_map.get("codigo"))).upper()
        if not CODE_RE.fullmatch(codigo):
            continue
        prereqs, horas_minimas = _parse_prerequisitos(
            _cell_at(row, col_map.get("prerequisito"))
        )
        entry: Dict[str, Any] = {
            "codigo": codigo,
            "nome": _clean_cell(_cell_at(row, col_map.get("nome"))),
            "carater": _clean_cell(_cell_at(row, col_map.get("carater"))),
            "chs": _clean_cell(_cell_at(row, col_map.get("chs"))),
            "prerequisitos": prereqs,
            "periodo": _parse_int(_cell_at(row, col_map.get("periodo"))),
        }
        if horas_minimas is not None:
            entry["horas_minimas"] = horas_minimas
        atividades.append(entry)


def _parse_integralizacao_rows(
    rows: List[List[Optional[str]]],
    integralizacao: Dict[str, int],
) -> None:
    for row in rows[1:]:
        cells = [_clean_cell(c) for c in row if _clean_cell(c)]
        if len(cells) < 2:
            continue
        hours = _parse_int(cells[-1])
        if hours is not None:
            integralizacao[cells[0]] = hours


# ---------------------------------------------------------------------------
# Pure-Python PDF fallback (stdlib only: zlib + re)
# ---------------------------------------------------------------------------

_OBJ_RE = re.compile(rb"(\d+)\s+\d+\s+obj\b(.*?)\bendobj\b", re.DOTALL)
_STREAM_RE = re.compile(rb"<<(.*?)>>\s*stream\r?\n(.*?)\r?\n?endstream", re.DOTALL)


def _decode_pdf_literal(raw: bytes, cmap: Optional[Dict[int, str]] = None) -> str:
    """Decode a PDF literal string (...) handling escapes and optional CMap."""
    out = bytearray()
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        if ch == 92 and i + 1 < n:  # backslash escape
            nxt = raw[i + 1]
            if nxt == ord("n"):
                out.append(10)
                i += 2
            elif nxt == ord("r"):
                out.append(13)
                i += 2
            elif nxt == ord("t"):
                out.append(9)
                i += 2
            elif nxt in (ord("("), ord(")"), ord("\\")):
                out.append(nxt)
                i += 2
            elif 48 <= nxt <= 55:
                oct_digits = raw[i + 1 : i + 4]
                m = re.match(rb"[0-7]{1,3}", oct_digits)
                if m:
                    out.append(int(m.group(0), 8) & 0xFF)
                    i += 1 + len(m.group(0))
                else:
                    i += 2
            else:
                out.append(nxt)
                i += 2
        else:
            out.append(ch)
            i += 1

    if cmap:
        return "".join(cmap.get(b, chr(b)) for b in out)
    try:
        return out.decode("utf-8")
    except UnicodeDecodeError:
        return out.decode("latin-1", errors="replace")


def _decode_pdf_hex(hex_bytes: bytes, cmap: Optional[Dict[int, str]] = None) -> str:
    cleaned = re.sub(rb"\s+", b"", hex_bytes)
    if len(cleaned) % 2 == 1:
        cleaned += b"0"
    data = bytes.fromhex(cleaned.decode("ascii", errors="ignore"))
    if data.startswith(b"\xfe\xff"):
        return data[2:].decode("utf-16-be", errors="replace")
    if cmap:
        if max(cmap.keys(), default=0) > 255 and len(data) % 2 == 0:
            chars = [
                cmap.get(int.from_bytes(data[j : j + 2], "big"), "")
                for j in range(0, len(data), 2)
            ]
            return "".join(chars)
        return "".join(cmap.get(b, chr(b)) for b in data)
    return data.decode("latin-1", errors="replace")


def _parse_tounicode_cmap(stream_bytes: bytes) -> Dict[int, str]:
    cmap: Dict[int, str] = {}
    text = stream_bytes.decode("latin-1", errors="ignore")
    for block in re.findall(r"beginbfchar\s*(.*?)\s*endbfchar", text, re.DOTALL):
        for src_hex, dst_hex in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block):
            cmap[int(src_hex, 16)] = bytes.fromhex(dst_hex).decode("utf-16-be", errors="replace")
    for block in re.findall(r"beginbfrange\s*(.*?)\s*endbfrange", text, re.DOTALL):
        for start_hex, end_hex, dst_hex in re.findall(
            r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block
        ):
            start_code = int(start_hex, 16)
            end_code = int(end_hex, 16)
            base_val = int(dst_hex, 16)
            for offset in range(end_code - start_code + 1):
                cmap[start_code + offset] = chr(base_val + offset)
    return cmap


def _decompress_streams(pdf_bytes: bytes) -> Tuple[Dict[int, bytes], Dict[int, bytes], List[int]]:
    objects: Dict[int, bytes] = {}
    streams: Dict[int, bytes] = {}
    for m in _OBJ_RE.finditer(pdf_bytes):
        obj_id = int(m.group(1))
        body = m.group(2)
        objects[obj_id] = body
        sm = _STREAM_RE.search(body)
        if sm:
            header, raw_stream = sm.group(1), sm.group(2)
            if b"/FlateDecode" in header:
                try:
                    streams[obj_id] = zlib.decompress(raw_stream)
                except zlib.error:
                    try:
                        streams[obj_id] = zlib.decompress(raw_stream.rstrip(b"\r\n"))
                    except zlib.error:
                        streams[obj_id] = raw_stream
            else:
                streams[obj_id] = raw_stream

    page_content_ids: List[int] = []
    for obj_id, body in objects.items():
        if re.search(rb"/Type\s*/Page\b", body) and not re.search(rb"/Type\s*/Pages\b", body):
            single = re.search(rb"/Contents\s+(\d+)\s+\d+\s+R", body)
            if single:
                page_content_ids.append(int(single.group(1)))
            else:
                arr = re.search(rb"/Contents\s*\[(.*?)\]", body, re.DOTALL)
                if arr:
                    ids = [int(x) for x in re.findall(rb"(\d+)\s+\d+\s+R", arr.group(1))]
                    if ids:
                        streams[ids[0]] = b"\n".join(streams.get(i, b"") for i in ids)
                        page_content_ids.append(ids[0])
    return objects, streams, page_content_ids


def _extract_spans_from_content(
    content_bytes: bytes,
    cmap: Optional[Dict[int, str]] = None,
) -> List[_TextSpan]:
    """Parse PDF content stream text operators into positioned spans."""
    spans: List[_TextSpan] = []
    # Tokenize content stream within BT...ET blocks
    num_re = rb"[-+]?(?:\d*\.\d+|\d+)"
    for bt_match in re.finditer(rb"\bBT\b(.*?)\bET\b", content_bytes, re.DOTALL):
        block = bt_match.group(1)
        tx, ty = 0.0, 0.0
        leading = 12.0
        pos = 0
        n = len(block)
        operands: List[Tuple[str, Any]] = []

        while pos < n:
            ch = block[pos]
            if ch in b" \t\r\n\x00\x0c":
                pos += 1
                continue
            if ch == ord("%"):
                nl = block.find(b"\n", pos)
                pos = n if nl == -1 else nl + 1
                continue
            if ch == ord("("):
                depth = 1
                start = pos + 1
                pos += 1
                while pos < n and depth > 0:
                    if block[pos] == 92:
                        pos += 2
                        continue
                    if block[pos] == ord("("):
                        depth += 1
                    elif block[pos] == ord(")"):
                        depth -= 1
                    pos += 1
                operands.append(("str", block[start : pos - 1]))
                continue
            if ch == ord("<") and (pos + 1 >= n or block[pos + 1] != ord("<")):
                end = block.find(b">", pos + 1)
                if end == -1:
                    break
                operands.append(("hex", block[pos + 1 : end]))
                pos = end + 1
                continue
            if ch == ord("["):
                arr_items: List[Tuple[str, bytes]] = []
                pos += 1
                while pos < n and block[pos] != ord("]"):
                    if block[pos] == ord("("):
                        depth = 1
                        start = pos + 1
                        pos += 1
                        while pos < n and depth > 0:
                            if block[pos] == 92:
                                pos += 2
                                continue
                            if block[pos] == ord("("):
                                depth += 1
                            elif block[pos] == ord(")"):
                                depth -= 1
                            pos += 1
                        arr_items.append(("str", block[start : pos - 1]))
                    elif block[pos] == ord("<"):
                        end = block.find(b">", pos + 1)
                        if end == -1:
                            break
                        arr_items.append(("hex", block[pos + 1 : end]))
                        pos = end + 1
                    else:
                        pos += 1
                pos += 1
                operands.append(("arr", arr_items))
                continue
            if ch == ord("/"):
                m = re.match(rb"/[^\s\[\]()<>/{}%]+", block[pos:])
                tok = m.group(0).decode("latin-1") if m else "/"
                operands.append(("name", tok))
                pos += len(tok)
                continue

            m_num = re.match(num_re + rb"(?=[\s\[\]()<>/{}%]|$)", block[pos:])
            if m_num:
                operands.append(("num", float(m_num.group(0))))
                pos += len(m_num.group(0))
                continue

            m_op = re.match(rb"[A-Za-z*'\"]+", block[pos:])
            if not m_op:
                pos += 1
                continue
            op = m_op.group(0).decode("latin-1")
            pos += len(op)

            if op == "Tm" and len(operands) >= 6:
                tx = float(operands[-2][1])
                ty = float(operands[-1][1])
            elif op in ("Td", "TD") and len(operands) >= 2:
                dx = float(operands[-2][1])
                dy = float(operands[-1][1])
                tx += dx
                ty += dy
                if op == "TD":
                    leading = -dy
            elif op == "TL" and len(operands) >= 1:
                leading = float(operands[-1][1])
            elif op == "T*":
                ty -= leading
            elif op in ("Tj", "'") and len(operands) >= 1:
                if op == "'":
                    ty -= leading
                kind, val = operands[-1]
                txt = (
                    _decode_pdf_literal(val, cmap)
                    if kind == "str"
                    else _decode_pdf_hex(val, cmap)
                    if kind == "hex"
                    else ""
                )
                if txt.strip():
                    spans.append(_TextSpan(x=tx, y=ty, text=txt))
            elif op == "TJ" and len(operands) >= 1 and operands[-1][0] == "arr":
                parts: List[str] = []
                for kind, val in operands[-1][1]:
                    if kind == "str":
                        parts.append(_decode_pdf_literal(val, cmap))
                    elif kind == "hex":
                        parts.append(_decode_pdf_hex(val, cmap))
                joined = "".join(parts)
                if joined.strip():
                    spans.append(_TextSpan(x=tx, y=ty, text=joined))

            operands.clear()

    return spans


def _group_spans_into_lines(spans: List[_TextSpan], y_tol: float = 2.5) -> List[Tuple[float, List[_TextSpan]]]:
    if not spans:
        return []
    ordered = sorted(spans, key=lambda s: (-s.y, s.x))
    lines: List[Tuple[float, List[_TextSpan]]] = []
    for span in ordered:
        if lines and abs(lines[-1][0] - span.y) <= y_tol:
            lines[-1][1].append(span)
        else:
            lines.append((span.y, [span]))
    for _, line_spans in lines:
        line_spans.sort(key=lambda s: s.x)
    return lines


def _extract_vertical_x_borders(content_bytes: bytes) -> List[float]:
    """Extract sorted unique vertical table border x-coordinates from m/l and re ops."""
    xs: List[float] = []
    # Match vertical segments: x1 y1 m x2 y2 l (where x1 ~= x2 and |y2 - y1| >= 8)
    seg_re = re.compile(
        rb"([-+]?(?:\d*\.\d+|\d+))\s+([-+]?(?:\d*\.\d+|\d+))\s+m\s+"
        rb"([-+]?(?:\d*\.\d+|\d+))\s+([-+]?(?:\d*\.\d+|\d+))\s+l\b"
    )
    for m in seg_re.finditer(content_bytes):
        x1, y1, x2, y2 = (
            float(m.group(1)),
            float(m.group(2)),
            float(m.group(3)),
            float(m.group(4)),
        )
        if abs(x1 - x2) <= 0.6 and abs(y2 - y1) >= 8.0:
            xs.append(x1)

    # Match rectangles: x y w h re
    rect_re = re.compile(
        rb"([-+]?(?:\d*\.\d+|\d+))\s+([-+]?(?:\d*\.\d+|\d+))\s+"
        rb"([-+]?(?:\d*\.\d+|\d+))\s+([-+]?(?:\d*\.\d+|\d+))\s+re\b"
    )
    for m in rect_re.finditer(content_bytes):
        rx, _, rw, rh = (
            float(m.group(1)),
            float(m.group(2)),
            float(m.group(3)),
            float(m.group(4)),
        )
        if abs(rh) >= 8.0 and abs(rw) >= 10.0:
            xs.append(rx)
            xs.append(rx + rw)

    if not xs:
        return []
    xs.sort()
    dedup: List[float] = [xs[0]]
    for val in xs[1:]:
        if val - dedup[-1] > 4.0:
            dedup.append(val)
    return dedup


def _extract_tables_from_spans(
    spans: List[_TextSpan],
    v_borders: Optional[List[float]] = None,
) -> Tuple[str, List[List[List[Optional[str]]]]]:
    """Reconstruct UFOP section tables from positioned spans on a single page."""
    lines = _group_spans_into_lines(spans)
    plain_text = "\n".join(" ".join(s.text.strip() for s in row) for _, row in lines)
    tables: List[List[List[Optional[str]]]] = []

    i = 0
    while i < len(lines):
        _, row_spans = lines[i]
        row_text = _strip_accents(" ".join(s.text for s in row_spans)).upper()

        is_course_hdr = "CODIGO" in row_text and (
            "DISCIPLINAS OBRIGATORIAS" in row_text or "DISCIPLINAS ELETIVAS" in row_text
        )
        is_atv_hdr = "CODIGO" in row_text and "ATIVIDADES" in row_text and "CARATER" in row_text
        is_int_hdr = "COMPONENTES CURRICULARES EXIGIDOS" in row_text

        if is_course_hdr or is_atv_hdr:
            header_spans = list(row_spans)
            subheader_spans: List[_TextSpan] = []
            i += 1
            if i < len(lines):
                cand_txt = _strip_accents(" ".join(s.text for s in lines[i][1])).upper()
                if set(cand_txt.split()).issubset({"T", "P", "AULAS"}):
                    subheader_spans = list(lines[i][1])
                    i += 1

            col_anchors: List[Tuple[str, float]] = []
            for hs in header_spans:
                col_anchors.append((hs.text.strip(), hs.x))
            if subheader_spans:
                for sh in subheader_spans:
                    tok = _strip_accents(sh.text.strip()).upper()
                    if tok in ("T", "P"):
                        col_anchors.append((tok, sh.x))
            col_anchors.sort(key=lambda item: item[1])

            labels_set = {_strip_accents(lbl).upper() for lbl, _ in col_anchors}
            if "T" in labels_set and "P" in labels_set:
                col_anchors = [
                    (lbl, x)
                    for lbl, x in col_anchors
                    if _strip_accents(lbl).upper() != "AULAS"
                ]

            # Build left x-threshold for each column using actual vertical grid lines
            # when available (handles centered headers vs left-aligned data cleanly).
            col_left_bounds: List[float] = []
            if v_borders and len(v_borders) >= len(col_anchors):
                for _, ax in col_anchors:
                    left_candidates = [b for b in v_borders if b <= ax + 2.0]
                    col_left_bounds.append(left_candidates[-1] if left_candidates else ax - 4.0)
            else:
                for idx, (_, ax) in enumerate(col_anchors):
                    if idx == 0:
                        col_left_bounds.append(0.0)
                    else:
                        col_left_bounds.append(ax - 8.0)

            table_rows: List[List[Optional[str]]] = [[lbl for lbl, _ in col_anchors]]

            def _col_for_x(x_val: float) -> int:
                best_idx = 0
                for idx, lb in enumerate(col_left_bounds):
                    if x_val + 1.5 >= lb:
                        best_idx = idx
                return best_idx

            current_row: Optional[List[str]] = None
            while i < len(lines):
                _, cur_spans = lines[i]
                joined_upper = _strip_accents(" ".join(s.text for s in cur_spans)).upper()
                if (
                    "CHS -" in joined_upper
                    or "DISCIPLINAS OBRIGATORIAS" in joined_upper
                    or "DISCIPLINAS ELETIVAS" in joined_upper
                    or ("ATIVIDADES" in joined_upper and "CARATER" in joined_upper)
                    or "COMPONENTES CURRICULARES EXIGIDOS" in joined_upper
                ):
                    break

                # Check if first column starts a new course/activity code
                first_col_texts = [
                    s.text.strip() for s in cur_spans if _col_for_x(s.x) == 0
                ]
                has_code = any(CODE_RE.fullmatch(t.upper()) for t in first_col_texts)
                if has_code:
                    if current_row is not None:
                        table_rows.append(current_row)
                    current_row = [""] * len(col_anchors)
                    for sp in cur_spans:
                        cidx = _col_for_x(sp.x)
                        current_row[cidx] = (
                            f"{current_row[cidx]} {sp.text.strip()}".strip()
                        )
                elif current_row is not None:
                    for sp in cur_spans:
                        cidx = _col_for_x(sp.x)
                        current_row[cidx] = (
                            f"{current_row[cidx]} {sp.text.strip()}".strip()
                        )
                i += 1

            if current_row is not None:
                table_rows.append(current_row)
            tables.append(table_rows)
            continue

        if is_int_hdr:
            int_rows: List[List[Optional[str]]] = [
                ["Componentes Curriculares Exigidos para Integralização no Curso", "Carga Horária"]
            ]
            i += 1
            while i < len(lines):
                _, cur_spans = lines[i]
                joined_upper = _strip_accents(" ".join(s.text for s in cur_spans)).upper()
                if "CHS -" in joined_upper:
                    break
                if len(cur_spans) >= 2:
                    label = " ".join(s.text.strip() for s in cur_spans[:-1]).strip()
                    val = cur_spans[-1].text.strip()
                    int_rows.append([label, val])
                i += 1
            tables.append(int_rows)
            continue

        i += 1

    return plain_text, tables


def parse_ufop_curriculum_pdf(pdf_bytes: bytes) -> Dict[str, Any]:
    """Parse a UFOP PROGRAD curriculum PDF into the eletivasufop JSON schema."""
    if not pdf_bytes:
        raise ValueError("Arquivo PDF vazio.")

    disciplinas: Dict[str, Dict[str, Any]] = {}
    atividades: List[Dict[str, Any]] = []
    integralizacao: Dict[str, int] = {}

    if pymupdf is not None:
        with pymupdf.open(stream=pdf_bytes, filetype="pdf") as doc:
            if doc.page_count == 0:
                raise ValueError("O PDF não possui páginas.")

            metadata = _extract_metadata(doc[0].get_text("text"))

            for page in doc:
                finder = page.find_tables()
                for table in finder.tables:
                    rows = table.extract()
                    section = _classify_table(rows)
                    if section == "obrigatorias":
                        _parse_course_rows(rows, obrigatoria=True, disciplinas=disciplinas)
                    elif section == "eletivas":
                        _parse_course_rows(rows, obrigatoria=False, disciplinas=disciplinas)
                    elif section == "atividades":
                        _parse_activity_rows(rows, atividades=atividades)
                    elif section == "integralizacao":
                        _parse_integralizacao_rows(rows, integralizacao=integralizacao)
    else:
        _, streams, page_ids = _decompress_streams(pdf_bytes)
        if not page_ids:
            raise ValueError("Nenhuma página legível encontrada no PDF.")

        merged_cmap: Dict[int, str] = {}
        for stream_data in streams.values():
            if b"beginbfchar" in stream_data or b"beginbfrange" in stream_data:
                merged_cmap.update(_parse_tounicode_cmap(stream_data))
        cmap = merged_cmap or None

        metadata: Dict[str, str] = {"curso": "Curso UFOP", "campus": "UFOP", "curriculo": ""}
        for page_idx, pid in enumerate(page_ids):
            raw_content = streams.get(pid, b"")
            spans = _extract_spans_from_content(raw_content, cmap=cmap)
            v_borders = _extract_vertical_x_borders(raw_content)
            plain_text, tables = _extract_tables_from_spans(spans, v_borders=v_borders)
            if page_idx == 0:
                metadata = _extract_metadata(plain_text)
            for rows in tables:
                section = _classify_table(rows)
                if section == "obrigatorias":
                    _parse_course_rows(rows, obrigatoria=True, disciplinas=disciplinas)
                elif section == "eletivas":
                    _parse_course_rows(rows, obrigatoria=False, disciplinas=disciplinas)
                elif section == "atividades":
                    _parse_activity_rows(rows, atividades=atividades)
                elif section == "integralizacao":
                    _parse_integralizacao_rows(rows, integralizacao=integralizacao)

    if not disciplinas:
        raise ValueError(
            "Nenhuma disciplina encontrada. Verifique se o PDF segue o modelo oficial da PROGRAD/UFOP."
        )

    return {
        "curso": metadata["curso"],
        "campus": metadata["campus"],
        "curriculo": metadata["curriculo"],
        "disciplinas": disciplinas,
        "atividades": atividades,
        "integralizacao": integralizacao,
    }
