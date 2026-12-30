import base64
import zlib
import pytest
from fastapi.testclient import TestClient
try:
    from index import app
    from components.materias_component import (
        get_materias,
        expandir_prerequisitos,
        calcular_disponibilidade,
        listar_grades
    )
except ImportError:
    from api.index import app
    from api.components.materias_component import (
        get_materias,
        expandir_prerequisitos,
        calcular_disponibilidade,
        listar_grades
    )

client = TestClient(app)


def test_grades_endpoint():
    response = client.get("/grades")
    assert response.status_code == 200
    data = response.json()
    assert len(data["grades"]) == 7
    ids = {g["id"] for g in data["grades"]}
    assert {
        "2023_2",
        "2024_1",
        "enp_2023_1",
        "enp_2019_1",
        "ee_2026_2",
        "si_2024_1",
        "si_2023_2",
    }.issubset(ids)


def test_grade_2023_2_carregamento():
    materias = get_materias("todas", grade="2023_2")
    assert len(materias) == 108
    obrig = [m for m in materias.values() if m.obrigatoria]
    elet = [m for m in materias.values() if not m.obrigatoria]
    assert len(obrig) == 52
    assert len(elet) == 56

    # Na grade 2023/2, Programação 1 é CSI030 e AEDs 1 é CSI488
    assert "CSI030" in materias
    assert "CSI488" in materias
    assert materias["CSI030"].obrigatoria
    assert materias["CSI030"].periodo == 1


def test_grade_2024_1_carregamento():
    materias = get_materias("todas", grade="2024_1")
    assert len(materias) == 130
    obrig = [m for m in materias.values() if m.obrigatoria]
    elet = [m for m in materias.values() if not m.obrigatoria]
    assert len(obrig) == 51
    assert len(elet) == 79

    # Na grade 2024/1, Programação 1 é CSI101 e AEDs 1 é CSI103
    assert "CSI101" in materias
    assert "CSI103" in materias
    assert materias["CSI101"].obrigatoria
    assert materias["CSI101"].periodo == 1


def test_periodos_obrigatorias_todas_grades_icea():
    expected_counts = {
        "2023_2": (52, 56),
        "2024_1": (51, 79),
        "enp_2023_1": (53, 93),
        "enp_2019_1": (47, 55),
        "ee_2026_2": (51, 42),
        "si_2024_1": (39, 56),
        "si_2023_2": (38, 45),
    }
    for g, (exp_obrig, exp_elet) in expected_counts.items():
        todas = get_materias("todas", grade=g)
        obrig = [m for m in todas.values() if m.obrigatoria]
        elet = [m for m in todas.values() if not m.obrigatoria]
        assert len(obrig) == exp_obrig, f"Obrigatórias divergentes em {g}"
        assert len(elet) == exp_elet, f"Eletivas divergentes em {g}"
        for m in obrig:
            assert m.periodo is not None
            assert 1 <= m.periodo <= 10, f"{m.codigo} na grade {g} tem período inválido: {m.periodo}"


def test_expandir_prerequisitos_recursivo_ambas_grades():
    # Grade 2023/2: CEA052 -> CEA051 -> CEA049, CEA050
    expanded_23 = expandir_prerequisitos({"CEA052"}, grade="2023_2")
    assert "CEA052" in expanded_23
    assert "CEA051" in expanded_23
    assert "CEA050" in expanded_23

    # Grade 2024/1: CSI104 -> CSI102, CSI103 -> CSI101
    expanded_24 = expandir_prerequisitos({"CSI104"}, grade="2024_1")
    assert "CSI104" in expanded_24
    assert "CSI102" in expanded_24
    assert "CSI103" in expanded_24
    assert "CSI101" in expanded_24


def test_api_disponiveis_endpoint_com_grade():
    # Teste com todas as 7 grades nativas do ICEA via HTTP GET /materias e POST /materias/disponiveis
    expected_totals = {
        "2023_2": 108,
        "2024_1": 130,
        "enp_2023_1": 146,
        "enp_2019_1": 102,
        "ee_2026_2": 93,
        "si_2024_1": 95,
        "si_2023_2": 83,
    }
    for gid, total in expected_totals.items():
        res_mat = client.get("/materias", params={"grade": gid})
        assert res_mat.status_code == 200
        materias = res_mat.json()["materias"]
        assert len(materias) == total, f"Total divergente em GET /materias?grade={gid}"

    # Teste com grade 2023/2
    res_23 = client.post(
        "/materias/disponiveis",
        json={"cursadas": ["CEA052"], "grade": "2023_2", "auto_incluir_prerequisitos": True}
    )
    assert res_23.status_code == 200
    data_23 = res_23.json()
    assert data_23["grade"] == "2023_2"
    assert "CEA050" in data_23["cursadas"]

    # Teste com Engenharia de Produção 2023/1 (ENP012 -> CEA049, CSI002, CSI003)
    res_enp = client.post(
        "/materias/disponiveis",
        json={"cursadas": ["ENP012"], "grade": "enp_2023_1", "auto_incluir_prerequisitos": True}
    )
    assert res_enp.status_code == 200
    data_enp = res_enp.json()
    assert data_enp["grade"] == "enp_2023_1"
    assert {"CEA049", "CSI002", "CSI003"}.issubset(set(data_enp["cursadas"]))

    # Teste com grade 2024/1
    res_24 = client.post(
        "/materias/disponiveis",
        json={"cursadas": ["CSI104"], "grade": "2024_1", "auto_incluir_prerequisitos": True}
    )
    assert res_24.status_code == 200
    data_24 = res_24.json()
    assert data_24["grade"] == "2024_1"
    assert "CSI101" in data_24["cursadas"]


def _build_minimal_compressed_ufop_pdf() -> bytes:
    """Build a valid multi-column FlateDecode PDF mimicking PROGRAD/UFOP layout."""
    commands = [
        "BT /F1 10 Tf 1 0 0 1 50 780 Tm (CURSO DE ENGENHARIA DE PRODUCAO \\(BACHARELADO\\) - 2023/1\\(curriculo 3\\)) Tj ET",
        "BT /F1 9 Tf 1 0 0 1 50 765 Tm (CAMPUS JOAO MONLEVADE) Tj ET",
        # Obrigatorias header
        "BT /F1 8 Tf 1 0 0 1 40 730 Tm (CODIGO) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 95 730 Tm (DISCIPLINAS OBRIGATORIAS) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 280 730 Tm (PRE-REQUISITO) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 400 730 Tm (CHS/CHE) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 450 730 Tm (CHA) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 485 730 Tm (AULAS) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 530 730 Tm (PER) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 485 718 Tm (T) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 505 718 Tm (P) Tj ET",
        # Obrigatorias rows
        "BT /F1 8 Tf 1 0 0 1 40 700 Tm (CEA049) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 95 700 Tm (GEOMETRIA ANALITICA E ALGEBRA LINEAR) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 400 700 Tm (60/0) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 450 700 Tm (72) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 485 700 Tm (4) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 505 700 Tm (0) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 530 700 Tm (1) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 40 682 Tm (ENP154) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 95 682 Tm (PLANEJAMENTO ESTRATEGICO) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 280 682 Tm (1050 horas) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 400 682 Tm (60/0) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 450 682 Tm (72) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 485 682 Tm (4) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 505 682 Tm (0) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 530 682 Tm (7) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 280 670 Tm (ENP015) Tj ET",
        # Eletivas header
        "BT /F1 8 Tf 1 0 0 1 40 640 Tm (CODIGO) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 95 640 Tm (DISCIPLINAS ELETIVAS) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 280 640 Tm (PRE-REQUISITO) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 400 640 Tm (CHS/CHE) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 450 640 Tm (CHA) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 485 640 Tm (T) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 505 640 Tm (P) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 530 640 Tm (PER) Tj ET",
        # Eletiva row
        "BT /F1 8 Tf 1 0 0 1 40 620 Tm (CEA040) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 95 620 Tm (REDES COMPLEXAS) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 280 620 Tm (CEA049 ENP015) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 400 620 Tm (60/0) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 450 620 Tm (72) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 485 620 Tm (4) Tj ET",
        "BT /F1 8 Tf 1 0 0 1 505 620 Tm (0) Tj ET",
    ]
    stream_raw = "\n".join(commands).encode("latin-1")
    compressed = zlib.compress(stream_raw)

    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(compressed)} /Filter /FlateDecode >>\nstream\n".encode("ascii")
        + compressed
        + b"\nendstream\nendobj\n",
    ]
    pdf = b"%PDF-1.4\n" + b"".join(objs) + b"%%EOF"
    return pdf


def test_api_importar_grade_pdf_endpoint():
    pdf_bytes = _build_minimal_compressed_ufop_pdf()
    b64 = base64.b64encode(pdf_bytes).decode("ascii")

    res = client.post(
        "/api/grades/importar-pdf",
        json={"filename": "eng_prod_2023_1.pdf", "content_base64": b64},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["curriculo"] == "2023/1"
    assert data["campus"] == "CAMPUS JOAO MONLEVADE"
    assert data["total_materias"] == 3
    assert data["total_obrigatorias"] == 2
    assert data["total_eletivas"] == 1

    by_code = {m["codigo"]: m for m in data["materias"]}
    assert by_code["CEA049"]["periodo"] == 1
    assert by_code["ENP154"]["prerequisitos"] == ["ENP015"]
    assert by_code["ENP154"]["horas_minimas"] == 1050
    assert by_code["CEA040"]["obrigatoria"] is False
    assert by_code["CEA040"]["prerequisitos"] == ["CEA049", "ENP015"]

    # Also validate /materias/disponiveis with custom imported materias
    disp = client.post(
        "/api/materias/disponiveis",
        json={
            "cursadas": ["CEA049"],
            "grade": data["id"],
            "materias_custom": data["materias"],
        },
    )
    assert disp.status_code == 200
    assert disp.json()["total_cursadas"] == 1