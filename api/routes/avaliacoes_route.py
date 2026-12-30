import json
import os
import urllib.request
import urllib.error
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
LOCAL_STORE = DATA_DIR / "avaliacoes.json"
TMP_STORE = Path("/tmp/avaliacoes_ufop.json")
REDIS_KEY = "eletivasufop:avaliacoes:v1"

LOCAL_METRICS_STORE = DATA_DIR / "metricas.json"
TMP_METRICS_STORE = Path("/tmp/metricas_ufop.json")
REDIS_METRICS_KEY = "eletivasufop:metricas:v1"


class AvaliacaoCreate(BaseModel):
    email: str = Field(..., min_length=5, max_length=180)
    nome: Optional[str] = Field(default=None, max_length=120)
    compartilhar_nome: bool = False
    estrelas: int = Field(..., ge=1, le=5)
    mensagem: Optional[str] = Field(default="", max_length=800)
    curso: Optional[str] = Field(default="", max_length=160)
    formato_exportacao: Optional[str] = Field(default="pdf", max_length=30)
    total_cursadas: int = Field(default=0, ge=0)
    total_planejadas: int = Field(default=0, ge=0)


class AvaliacaoItem(BaseModel):
    id: str
    email: str
    nome: str
    compartilhar_nome: bool
    estrelas: int
    mensagem: str
    curso: str
    formato_exportacao: str
    total_cursadas: int
    total_planejadas: int
    criado_em: str


class AvaliacoesListResponse(BaseModel):
    avaliacoes: List[AvaliacaoItem]
    total: int
    media_estrelas: float
    armazenamento: str


def _get_admin_key() -> str:
    return (os.getenv("ADMIN_PANEL_KEY") or "ufop-luiz-2026").strip()


def _get_redis_config():
    url = (os.getenv("UPSTASH_REDIS_REST_URL") or os.getenv("KV_REST_API_URL") or "").strip().rstrip("/")
    token = (os.getenv("UPSTASH_REDIS_REST_TOKEN") or os.getenv("KV_REST_API_TOKEN") or "").strip()
    if url and token:
        return url, token
    return None, None


def _redis_cmd(command_parts: list):
    url, token = _get_redis_config()
    if not url:
        return None
    req = urllib.request.Request(
        url,
        data=json.dumps(command_parts).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
        return payload.get("result")


def _active_file_path() -> Path:
    if os.getenv("VERCEL"):
        return TMP_STORE
    return LOCAL_STORE


def _load_all() -> tuple[List[dict], str]:
    url, _ = _get_redis_config()
    if url:
        try:
            raw = _redis_cmd(["GET", REDIS_KEY])
            if raw:
                data = json.loads(raw)
                if isinstance(data, list):
                    return data, "redis_cloud"
            return [], "redis_cloud"
        except Exception:
            pass

    store = _active_file_path()
    if store.exists():
        try:
            data = json.loads(store.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data, "arquivo_local" if not os.getenv("VERCEL") else "tmp_serverless"
        except Exception:
            pass
    return [], "arquivo_local" if not os.getenv("VERCEL") else "tmp_serverless"


def _save_all(items: List[dict]) -> str:
    url, _ = _get_redis_config()
    if url:
        try:
            _redis_cmd(["SET", REDIS_KEY, json.dumps(items, ensure_ascii=False)])
            return "redis_cloud"
        except Exception:
            pass

    store = _active_file_path()
    store.parent.mkdir(parents=True, exist_ok=True)
    store.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    return "arquivo_local" if not os.getenv("VERCEL") else "tmp_serverless"


def _forward_to_google_sheets(item: dict) -> bool:
    webhook_url = (os.getenv("GOOGLE_SHEETS_WEBHOOK_URL") or "").strip()
    if not webhook_url:
        return False
    estrelas_num = int(item.get("estrelas", 5))
    payload = {
        "data_hora": item.get("criado_em", ""),
        "status_identidade": "Nome Autorizado" if item.get("compartilhar_nome") else "Anônimo",
        "nome_exibicao": item.get("nome") if item.get("compartilhar_nome") and item.get("nome") else "Estudante UFOP (Anônimo)",
        "email": item.get("email", ""),
        "nota_texto": f"{estrelas_num}/5",
        "estrelas_texto": ("★" * estrelas_num) + ("☆" * (5 - estrelas_num)),
        "nota_num": estrelas_num,
        "mensagem": item.get("mensagem", ""),
        "curso": item.get("curso", ""),
        "formato": (item.get("formato_exportacao") or "pdf").upper(),
        "progresso": f"{item.get('total_cursadas', 0)} cursadas · {item.get('total_planejadas', 0)} planejadas",
    }
    try:
        req = urllib.request.Request(
            webhook_url,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            return 200 <= resp.status < 400
    except Exception:
        return False


@router.post("/avaliacoes")
def criar_avaliacao(payload: AvaliacaoCreate):
    email_clean = payload.email.strip().lower()
    if "@" not in email_clean or "." not in email_clean.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Informe um e-mail válido.")

    nome_clean = (payload.nome or "").strip()
    item = {
        "id": str(uuid.uuid4())[:12],
        "email": email_clean,
        "nome": nome_clean if (payload.compartilhar_nome and nome_clean) else "",
        "compartilhar_nome": bool(payload.compartilhar_nome and nome_clean),
        "estrelas": int(payload.estrelas),
        "mensagem": (payload.mensagem or "").strip(),
        "curso": (payload.curso or "").strip(),
        "formato_exportacao": (payload.formato_exportacao or "pdf").strip().lower(),
        "total_cursadas": int(payload.total_cursadas),
        "total_planejadas": int(payload.total_planejadas),
        "criado_em": datetime.now(timezone.utc).isoformat(),
    }

    items, _ = _load_all()
    items.insert(0, item)
    # Mantém até 1000 avaliações mais recentes
    items = items[:1000]
    storage = _save_all(items)
    enviado_sheets = _forward_to_google_sheets(item)
    return {"ok": True, "id": item["id"], "armazenamento": storage, "google_sheets": enviado_sheets}


@router.get("/avaliacoes", response_model=AvaliacoesListResponse)
def listar_avaliacoes(x_admin_key: Optional[str] = Header(default=None)):
    expected = _get_admin_key()
    if not x_admin_key or x_admin_key.strip() != expected:
        raise HTTPException(status_code=401, detail="Chave de administrador inválida.")

    items, storage = _load_all()
    total = len(items)
    media = round(sum(int(i.get("estrelas", 5)) for i in items) / total, 2) if total > 0 else 0.0
    return AvaliacoesListResponse(
        avaliacoes=[AvaliacaoItem(**i) for i in items],
        total=total,
        media_estrelas=media,
        armazenamento=storage,
    )


@router.delete("/avaliacoes/{item_id}")
def remover_avaliacao(item_id: str, x_admin_key: Optional[str] = Header(default=None)):
    expected = _get_admin_key()
    if not x_admin_key or x_admin_key.strip() != expected:
        raise HTTPException(status_code=401, detail="Chave de administrador inválida.")

    items, _ = _load_all()
    novos = [i for i in items if i.get("id") != item_id]
    if len(novos) == len(items):
        raise HTTPException(status_code=404, detail="Avaliação não encontrada.")
    _save_all(novos)
    return {"ok": True, "removido": item_id}


# ==================== MÉTRICAS DE USO / ANALYTICS PRÓPRIO ====================
class MetricaEventoCreate(BaseModel):
    tipo: str = Field(..., min_length=2, max_length=60)
    visitor_id: str = Field(default="anon", max_length=80)
    session_id: str = Field(default="sess", max_length=80)
    dispositivo: str = Field(default="desktop", max_length=20)
    curso: Optional[str] = Field(default="", max_length=120)
    alvo: Optional[str] = Field(default="", max_length=120)
    formato: Optional[str] = Field(default="", max_length=40)


def _metrics_file_path() -> Path:
    if os.getenv("VERCEL"):
        return TMP_METRICS_STORE
    return LOCAL_METRICS_STORE


def _load_metrics() -> List[dict]:
    url, _ = _get_redis_config()
    if url:
        try:
            raw = _redis_cmd(["GET", REDIS_METRICS_KEY])
            if raw:
                data = json.loads(raw)
                if isinstance(data, list):
                    return data
            return []
        except Exception:
            pass
    store = _metrics_file_path()
    if store.exists():
        try:
            data = json.loads(store.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data
        except Exception:
            pass
    return []


def _save_metrics(events: List[dict]) -> None:
    url, _ = _get_redis_config()
    if url:
        try:
            _redis_cmd(["SET", REDIS_METRICS_KEY, json.dumps(events, ensure_ascii=False)])
            return
        except Exception:
            pass
    store = _metrics_file_path()
    store.parent.mkdir(parents=True, exist_ok=True)
    store.write_text(json.dumps(events, ensure_ascii=False), encoding="utf-8")


@router.post("/metricas/evento")
def registrar_evento_metrica(payload: MetricaEventoCreate):
    events = _load_metrics()
    events.insert(
        0,
        {
            "tipo": payload.tipo.strip().lower(),
            "visitor_id": payload.visitor_id.strip()[:80],
            "session_id": payload.session_id.strip()[:80],
            "dispositivo": "mobile" if payload.dispositivo == "mobile" else "desktop",
            "curso": (payload.curso or "").strip()[:120],
            "alvo": (payload.alvo or "").strip()[:120],
            "formato": (payload.formato or "").strip().lower()[:40],
            "criado_em": datetime.now(timezone.utc).isoformat(),
        },
    )
    # Mantém até 10.000 eventos recentes
    _save_metrics(events[:10000])
    return {"ok": True}


@router.get("/metricas/resumo")
def obter_resumo_metricas(x_admin_key: Optional[str] = Header(default=None)):
    expected = _get_admin_key()
    if not x_admin_key or x_admin_key.strip() != expected:
        raise HTTPException(status_code=401, detail="Chave de administrador inválida.")

    events = _load_metrics()
    visitantes = {e.get("visitor_id") for e in events if e.get("visitor_id")}
    sessoes = {e.get("session_id") for e in events if e.get("session_id")}
    page_views = sum(1 for e in events if e.get("tipo") == "page_view")
    mobile_views = sum(1 for e in events if e.get("tipo") == "page_view" and e.get("dispositivo") == "mobile")
    downloads = sum(1 for e in events if e.get("tipo") == "download")
    importacoes = sum(1 for e in events if e.get("tipo") == "importacao")

    cursos_count: dict[str, int] = {}
    acoes_count: dict[str, int] = {}
    for e in events:
        t = e.get("tipo") or "outro"
        acoes_count[t] = acoes_count.get(t, 0) + 1
        c = (e.get("curso") or "").strip()
        if c:
            cursos_count[c] = cursos_count.get(c, 0) + 1

    top_cursos = sorted(
        [{"curso": k, "total": v} for k, v in cursos_count.items()],
        key=lambda x: x["total"],
        reverse=True,
    )[:8]
    top_acoes = sorted(
        [{"acao": k, "total": v} for k, v in acoes_count.items()],
        key=lambda x: x["total"],
        reverse=True,
    )[:8]

    return {
        "total_eventos": len(events),
        "visitantes_unicos": len(visitantes),
        "sessoes": len(sessoes),
        "page_views": page_views,
        "percentual_mobile": round((mobile_views / page_views) * 100, 1) if page_views > 0 else 0.0,
        "downloads": downloads,
        "importacoes": importacoes,
        "top_cursos": top_cursos,
        "top_acoes": top_acoes,
    }
