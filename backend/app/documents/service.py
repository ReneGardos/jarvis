"""Upload, indeksering, søgning og oprettelse af dokumenter."""
from __future__ import annotations

import base64
import hashlib
import logging
import re
import uuid
from pathlib import Path

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Document, DocumentChunk
from app.documents.parsers import IMAGE_EXT, SUPPORTED, _ext, chunk_text, parse_bytes
from app.memory.vectorstore import point_id, vectors

log = logging.getLogger("jarvis.docs")
_s = get_settings()
MAX_UPLOAD = 50 * 1024 * 1024


def safe_name(name: str) -> str:
    name = Path(name).name
    return re.sub(r"[^\w.\- æøåÆØÅ]", "_", name)[:200] or "fil"


async def ingest(db: AsyncSession, filename: str, data: bytes, mime: str, folder: str = "",
                 project_id: int | None = None) -> Document:
    if len(data) > MAX_UPLOAD:
        raise ValueError("Filen er større end 50 MB")
    if _ext(filename) not in SUPPORTED:
        raise ValueError(f"Filtypen {_ext(filename) or '(ukendt)'} understøttes ikke")
    sha = hashlib.sha256(data).hexdigest()
    dest_dir = _s.upload_dir / "documents"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{uuid.uuid4().hex}_{safe_name(filename)}"
    dest.write_bytes(data)
    doc = Document(filename=safe_name(filename), path=str(dest), mime=mime, size=len(data), sha256=sha,
                   folder=folder, project_id=project_id, status="processing")
    db.add(doc)
    await db.commit()
    await db.refresh(doc)
    try:
        text = parse_bytes(data, mime, filename)
        if _ext(filename) in IMAGE_EXT:
            text = await describe_image(data) or text
        doc.text_preview = text[:3000]
        chunks = chunk_text(text)
        db.add_all([DocumentChunk(document_id=doc.id, idx=i, content=c) for i, c in enumerate(chunks)])
        await db.flush()
        try:   # vektorindeks er en bonus (selvhostet); teksten i databasen er altid søgbar
            await vectors.upsert("documents", [
                (point_id("doc", f"{doc.id}:{i}"), c, {"document_id": doc.id, "chunk": i, "filename": doc.filename})
                for i, c in enumerate(chunks)], user_id=doc.user_id)
        except Exception as e:  # noqa: BLE001
            log.warning("Vektorindeksering sprunget over: %s", e)
        doc.chunk_count = len(chunks)
        doc.status = "ready"
    except Exception as e:
        log.exception("Indeksering fejlede")
        doc.status = f"fejl: {e}"[:20]
    await db.commit()
    return doc


async def describe_image(data: bytes) -> str:
    """Bruger en lokal vision-model (fx llava/qwen2.5vl) via Ollama hvis den er installeret."""
    import httpx
    try:
        async with httpx.AsyncClient(timeout=120) as c:
            tags = (await c.get(f"{_s.ollama_url}/api/tags")).json().get("models", [])
            vision = next((m["name"] for m in tags if any(v in m["name"] for v in ("llava", "vl", "vision", "moondream"))), None)
            if not vision:
                return ""
            r = await c.post(f"{_s.ollama_url}/api/generate", json={
                "model": vision, "stream": False, "images": [base64.b64encode(data).decode()],
                "prompt": "Beskriv billedet detaljeret på dansk, inkl. al synlig tekst."})
            return r.json().get("response", "")
    except Exception:
        return ""


async def search(user_id: int, query: str, limit: int = 6, document_id: int | None = None) -> list[dict]:
    """Søgning i ÉN brugers dokumenter: semantisk når vektordatabasen kører, ellers nøgleord i den gemte tekst."""
    flt = {"document_id": document_id} if document_id else None
    if vectors.available:
        try:
            return await vectors.search("documents", query, limit=limit, flt=flt, user_id=user_id)
        except Exception as e:  # noqa: BLE001
            log.warning("Vektorsøgning fejlede, bruger nøgleord: %s", e)
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.memory import textsearch
    terms = textsearch.search_terms(query)
    if not terms:
        return []
    async with user_session(SessionLocal, user_id) as db:
        q = (select(DocumentChunk, Document.filename).join(Document, Document.id == DocumentChunk.document_id)
             .where(or_(*[DocumentChunk.content.ilike(f"%{t}%") for t in terms])))
        if document_id:
            q = q.where(DocumentChunk.document_id == document_id)
        rows = (await db.execute(q.limit(400))).all()
    scored = [(textsearch.similarity(query, ch.content), ch, fn) for ch, fn in rows]
    scored = sorted((x for x in scored if x[0] >= 0.3), key=lambda x: x[0], reverse=True)[:limit]
    return [{"id": f"doc:{ch.document_id}:{ch.idx}", "score": round(sc, 3), "document_id": ch.document_id,
             "chunk": ch.idx, "filename": fn, "text": ch.content[:4000]} for sc, ch, fn in scored]


async def full_text(db: AsyncSession, doc: Document, limit: int = 24000) -> str:
    """Dokumentets tekst – fra originalfilen hvis den findes, ellers fra de gemte tekststykker (skyen)."""
    p = Path(doc.path)
    if p.exists():
        return parse_bytes(p.read_bytes(), doc.mime, doc.filename)[:limit]
    parts = (await db.scalars(select(DocumentChunk.content).where(DocumentChunk.document_id == doc.id)
                              .order_by(DocumentChunk.idx))).all()
    return "\n".join(parts)[:limit]


async def remove(db: AsyncSession, doc: Document) -> None:
    try:
        await vectors.delete("documents", flt={"document_id": doc.id}, user_id=doc.user_id)
    except Exception:
        pass
    Path(doc.path).unlink(missing_ok=True)
    await db.delete(doc)
    await db.commit()


def create_file(kind: str, title: str, content) -> Path:
    """Opretter docx (tekst med markdown-overskrifter), xlsx (liste af rækker) eller md/txt."""
    out_dir = _s.upload_dir / "generated"
    out_dir.mkdir(parents=True, exist_ok=True)
    base = out_dir / f"{safe_name(title)}_{uuid.uuid4().hex[:6]}"
    if kind == "docx":
        import docx
        d = docx.Document()
        d.add_heading(title, 0)
        for line in str(content).splitlines():
            m = re.match(r"^(#{1,3})\s+(.*)", line)
            if m:
                d.add_heading(m.group(2), len(m.group(1)))
            elif line.startswith(("- ", "* ")):
                d.add_paragraph(line[2:], style="List Bullet")
            elif line.strip():
                d.add_paragraph(line)
        path = base.with_suffix(".docx")
        d.save(path)
    elif kind == "xlsx":
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = title[:30]
        for row in content:
            ws.append(row if isinstance(row, list) else [row])
        path = base.with_suffix(".xlsx")
        wb.save(path)
    else:
        path = base.with_suffix(".md")
        path.write_text(str(content))
    return path
