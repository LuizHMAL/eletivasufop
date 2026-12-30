import base64
import binascii
import io
import re
import ssl
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
import zipfile
from fastapi import APIRouter, HTTPException, Query, Request
from typing import Optional
try:
    from components.materias_component import (
        get_materias,
        get_materia,
        calcular_disponibilidade,
        listar_grades
    )
    from components.ufop_pdf_parser import parse_ufop_curriculum_pdf
    from model.materias import (
        Materia,
        MateriasResponse,
        MateriaSimpleSelectResponse,
        DisponiveisRequest,
        DisponiveisResponse,
        GradesResponse,
        GradeImportadaResponse,
    )
except ImportError:
    from api.components.materias_component import (
        get_materias,
        get_materia,
        calcular_disponibilidade,
        listar_grades
    )
    from api.components.ufop_pdf_parser import parse_ufop_curriculum_pdf
    from api.model.materias import (
        Materia,
        MateriasResponse,
        MateriaSimpleSelectResponse,
        DisponiveisRequest,
        DisponiveisResponse,
        GradesResponse,
        GradeImportadaResponse,
    )

router = APIRouter()


@router.get("/grades", response_model=GradesResponse)
def obter_grades_disponiveis():
    return listar_grades()


@router.get("/materias", response_model=MateriasResponse)
def listar_todas_materias(grade: Optional[str] = Query(default="2024_1", description="Grade curricular (2023_2 ou 2024_1)")):
    materias_dict = get_materias("todas", grade=grade)
    return MateriasResponse(materias=list(materias_dict.values()))


@router.get("/materias/{tipo}", response_model=MateriasResponse)
def listar_materias(
    tipo: str = "todas",
    grade: Optional[str] = Query(default="2024_1", description="Grade curricular (2023_2 ou 2024_1)")
):
    if tipo not in ["todas", "obrigatorias", "eletivas"]:
        raise HTTPException(status_code=400, detail="Tipo inválido. Use 'todas', 'obrigatorias' ou 'eletivas'.")

    materias_dict = get_materias(tipo, grade=grade)
    return MateriasResponse(materias=list(materias_dict.values()))


@router.get("/materia/{codigo}", response_model=MateriaSimpleSelectResponse)
def obter_materia(
    codigo: str,
    grade: Optional[str] = Query(default="2024_1", description="Grade curricular (2023_2 ou 2024_1)")
):
    materia = get_materia(codigo, grade=grade)

    if not materia:
        raise HTTPException(status_code=404, detail="Matéria não encontrada nesta grade.")

    return MateriaSimpleSelectResponse(
        codigo=materia.codigo,
        nome=materia.nome,
        obrigatoria=materia.obrigatoria,
        prerequisitos=materia.prerequisitos,
        periodo=materia.periodo,
        chs=materia.chs,
        cha=materia.cha,
        horas_minimas=materia.horas_minimas,
    )


@router.post("/grades/importar-pdf", response_model=GradeImportadaResponse)
async def importar_grade_pdf(request: Request):
    content_type = (request.headers.get("content-type") or "").lower()
    pdf_bytes = b""

    if "application/json" in content_type:
        body = await request.json()
        raw_b64 = (body.get("content_base64") or "").strip()
        if "," in raw_b64 and raw_b64.startswith("data:"):
            raw_b64 = raw_b64.split(",", 1)[1]
        try:
            pdf_bytes = base64.b64decode(raw_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(status_code=400, detail="Conteúdo base64 inválido.") from exc
    else:
        pdf_bytes = await request.body()

    if len(pdf_bytes) > 12 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PDF excede o limite de 12 MB.")

    try:
        parsed = parse_ufop_curriculum_pdf(pdf_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    materias_lista = [
        Materia(
            codigo=codigo,
            nome=info["nome"],
            obrigatoria=info.get("obrigatoria", False),
            prerequisitos=info.get("prerequisitos", []),
            periodo=info.get("periodo"),
            chs=info.get("chs"),
            cha=info.get("cha"),
            horas_minimas=info.get("horas_minimas"),
        )
        for codigo, info in parsed["disciplinas"].items()
    ]
    materias_lista.sort(key=lambda m: (m.periodo if m.periodo is not None else 99, m.codigo))

    slug = re.sub(r"[^a-z0-9]+", "_", parsed["curso"].lower()).strip("_")[:48]
    grade_id = f"custom_{slug}" if slug else "custom_ufop"
    total_obrig = sum(1 for m in materias_lista if m.obrigatoria)
    total_elet = len(materias_lista) - total_obrig

    return GradeImportadaResponse(
        id=grade_id,
        curso=parsed["curso"],
        campus=parsed["campus"],
        curriculo=parsed["curriculo"],
        materias=materias_lista,
        atividades=parsed.get("atividades", []),
        integralizacao=parsed.get("integralizacao", {}),
        total_materias=len(materias_lista),
        total_obrigatorias=total_obrig,
        total_eletivas=total_elet,
    )


@router.post("/materias/disponiveis", response_model=DisponiveisResponse)
def calcular_materias_disponiveis(payload: DisponiveisRequest):
    return calcular_disponibilidade(
        cursadas_input=payload.cursadas,
        grade=payload.grade or "2024_1",
        auto_incluir_prerequisitos=payload.auto_incluir_prerequisitos,
        materias_custom=payload.materias_custom,
    )


@router.get("/materias/disponiveis/calc", response_model=DisponiveisResponse)
def calcular_materias_disponiveis_get(
    cursadas: Optional[str] = Query(default="", description="Códigos separados por vírgula"),
    grade: Optional[str] = Query(default="2024_1", description="Grade curricular (2023_2 ou 2024_1)"),
    auto_incluir: bool = True
):
    lista_cursadas = [c.strip().upper() for c in cursadas.split(",") if c.strip()]
    return calcular_disponibilidade(
        cursadas_input=lista_cursadas,
        grade=grade,
        auto_incluir_prerequisitos=auto_incluir
    )


@router.post("/historico/importar-sheets")
async def importar_google_sheets(request: Request):
    body = await request.json()
    raw_url = (body.get("url") or "").strip()
    if not raw_url:
        raise HTTPException(status_code=400, detail="Informe o link do Google Sheets.")

    m_id = re.search(r"/spreadsheets/d/([a-zA-Z0-9-_]+)", raw_url)
    if not m_id:
        raise HTTPException(
            status_code=400,
            detail="Link inválido. Cole a URL completa de uma planilha do Google Sheets (docs.google.com/spreadsheets/d/...).",
        )
    sheet_id = m_id.group(1)
    m_gid = re.search(r"[?&#]gid=(\d+)", raw_url)
    gid_param = f"&gid={m_gid.group(1)}" if m_gid else ""
    export_url = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv{gid_param}"

    try:
        ctx = ssl.create_default_context()
        req = urllib.request.Request(export_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=12, context=ctx) as resp:
            raw_bytes = resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise HTTPException(
                status_code=400,
                detail="Planilha privada. No Google Sheets, clique em Compartilhar e libere 'Qualquer pessoa com o link (Leitor)'.",
            ) from exc
        raise HTTPException(status_code=400, detail=f"Não foi possível acessar a planilha (HTTP {exc.code}).") from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Erro ao baixar a planilha do Google Sheets. Verifique o link e o compartilhamento.") from exc

    csv_text = raw_bytes.decode("utf-8-sig", errors="replace")
    if "<html" in csv_text[:400].lower() and "accounts.google.com" in csv_text.lower():
        raise HTTPException(
            status_code=400,
            detail="A planilha exige login. Altere o compartilhamento no Google Sheets para 'Qualquer pessoa com o link pode ver'.",
        )

    return {"csv_text": csv_text, "filename": f"google_sheets_{sheet_id[:8]}.csv"}


def _xlsx_bytes_to_csv(xlsx_bytes: bytes) -> str:
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    lines = []
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes)) as zf:
        shared_strings = []
        if "xl/sharedStrings.xml" in zf.namelist():
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(f"{ns}si"):
                parts = [t.text or "" for t in si.iter(f"{ns}t")]
                shared_strings.append("".join(parts))

        sheet_names = sorted(
            [n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")]
        )
        for sname in sheet_names:
            root = ET.fromstring(zf.read(sname))
            for row in root.iter(f"{ns}row"):
                cells = []
                for c in row.findall(f"{ns}c"):
                    t_attr = c.get("t")
                    v_el = c.find(f"{ns}v")
                    val = ""
                    if t_attr == "s" and v_el is not None and v_el.text is not None:
                        idx = int(v_el.text)
                        if 0 <= idx < len(shared_strings):
                            val = shared_strings[idx]
                    elif t_attr == "inlineStr":
                        val = "".join(t.text or "" for t in c.iter(f"{ns}t"))
                    elif v_el is not None and v_el.text is not None:
                        val = v_el.text
                    cells.append(val.replace(";", ",").replace("\n", " ").strip())
                if any(cells):
                    lines.append(";".join(cells))
    return "\n".join(lines)


@router.post("/historico/importar-xlsx")
async def importar_xlsx(request: Request):
    body = await request.json()
    raw_b64 = (body.get("content_base64") or "").strip()
    filename = (body.get("filename") or "planilha.xlsx").strip()
    if "," in raw_b64 and raw_b64.startswith("data:"):
        raw_b64 = raw_b64.split(",", 1)[1]
    try:
        xlsx_bytes = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Arquivo XLSX inválido.") from exc

    if len(xlsx_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Planilha excede o limite de 10 MB.")

    try:
        csv_text = _xlsx_bytes_to_csv(xlsx_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Não foi possível ler o arquivo .xlsx enviado.") from exc

    return {"csv_text": csv_text, "filename": filename}


@router.post("/historico/detectar-grade")
async def detectar_grade_por_codigos(request: Request):
    body = await request.json()
    raw_codes = body.get("codigos") or []
    hint_grade = (body.get("grade_id") or "").strip().lower()
    current_grade = (body.get("grade_atual") or "2024_1").strip().lower()

    codigos_set = {str(c).strip().upper() for c in raw_codes if str(c).strip()}
    grades_info = listar_grades().grades
    valid_ids = [g.id for g in grades_info]

    # 1. Se o arquivo já informou explicitamente um grade_id válido (JSON ou CSV exportado pelo sistema)
    if hint_grade in valid_ids:
        mats = get_materias("todas", grade=hint_grade)
        matched = len(codigos_set.intersection(mats.keys()))
        return {
            "grade_id": hint_grade,
            "matched_count": matched,
            "total_codes": len(codigos_set),
            "materias": list(mats.values()),
        }

    if not codigos_set:
        raise HTTPException(
            status_code=400,
            detail="Nenhum código de disciplina da UFOP encontrado na planilha. Verifique se o formato contém códigos como CSI101, CEA050, ELT552, etc.",
        )

    # 2. Pontua cada grade pelo número de códigos compatíveis (desempate: grade atual > currículos mais novos)
    best_id = current_grade if current_grade in valid_ids else "2024_1"
    best_score = (-1, -1)

    for gid in valid_ids:
        mats = get_materias("todas", grade=gid)
        mat_keys = set(mats.keys())
        matched_codes = codigos_set.intersection(mat_keys)
        if not matched_codes:
            continue
        # Peso extra para códigos específicos (ex.: ELT, CSIA, ENP) que pertencem a menos grades
        is_current = 1 if gid == current_grade else 0
        # Prefere maior quantidade de códigos reconhecidos; em empate exato, prefere a grade atual
        score = (len(matched_codes), is_current)
        if score > best_score:
            best_score = score
            best_id = gid

    if best_score[0] <= 0:
        raise HTTPException(
            status_code=400,
            detail="Os códigos encontrados não correspondem a nenhuma grade integrada do ICEA/UFOP.",
        )

    mats_best = get_materias("todas", grade=best_id)
    return {
        "grade_id": best_id,
        "matched_count": best_score[0],
        "total_codes": len(codigos_set),
        "materias": list(mats_best.values()),
    }
