"""Aktier og krypto: analyse med testet signal og nyheder. Ikke investeringsrådgivning."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.session import get_db
from app.services import markets as M

router = APIRouter(prefix="/api/markets", tags=["markets"], dependencies=[Depends(require_feature("firma"))])


@router.get("/analyze")
async def analyze(symbol: str, type: str = "", db: AsyncSession = Depends(get_db)):  # noqa: A002
    s = symbol.strip()[:40]
    if not s:
        raise HTTPException(400, "Skriv et symbol, fx AAPL, novo eller btc")
    try:
        return await M.analyze(db, s, type if type in ("aktie", "krypto") else "")
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Datakilden svarede ikke: {e}"[:300]) from e


async def _safe(coro):
    try:
        return await coro
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Datakilden svarede ikke: {e}"[:300]) from e


def _list(symbols: str) -> list[str]:
    return [x.strip()[:40] for x in (symbols or "").split(",") if x.strip()][: M.MAX_QUOTES]


@router.get("/quotes")
async def quotes(symbols: str, db: AsyncSession = Depends(get_db)):
    """Kurser lige nu for en kommasepareret liste (højst 30)."""
    lst = _list(symbols)
    if not lst:
        raise HTTPException(400, "Angiv mindst ét symbol")
    return await _safe(M.quotes(db, lst))


@router.get("/overview")
async def overview(db: AsyncSession = Depends(get_db)):
    return await _safe(M.overview(db))


@router.get("/chart")
async def chart(symbol: str, range: str = "1mo", db: AsyncSession = Depends(get_db)):  # noqa: A002
    if not symbol.strip():
        raise HTTPException(400, "Skriv et symbol")
    from app.services import ideas as I
    return await _safe(I.chart(db, symbol.strip()[:40], range if range in M.RANGES else "1mo"))


@router.get("/news")
async def market_news(limit: int = 14, db: AsyncSession = Depends(get_db)):
    return {"nyheder": await _safe(M.market_news(db, max(5, min(40, limit))))}


@router.get("/brief")
async def brief(symbols: str = "", db: AsyncSession = Depends(get_db)):
    return await _safe(M.brief(db, _list(symbols)[:12]))


@router.get("/fundamentals")
async def fundamentals(symbol: str, db: AsyncSession = Depends(get_db)):
    return await _safe(M.fundamentals(db, symbol.strip()[:40]))


@router.get("/ideas")
async def ideas(symbols: str = "", db: AsyncSession = Depends(get_db)):
    """Jarvis' bud: målt rangliste over et fast univers + brugerens liste (30 min cache). Ikke rådgivning."""
    from app.services import ideas as I
    return await _safe(I.ideas(db, _list(symbols)[:12]))


class RiskIn(BaseModel):
    positioner: list[dict] = Field(default_factory=list, max_length=30)


@router.post("/risk")
async def risk(body: RiskIn, db: AsyncSession = Depends(get_db)):
    """Risiko i en beholdning: udsving, værste dag, største fald, beta og hvad der følges ad."""
    from app.services import ideas as I
    return await _safe(I.portfolio_risk(db, body.positioner))


@router.get("/digest")
async def digest(db: AsyncSession = Depends(get_db)):
    """Dagens temaer i markedsnyhederne (grupperet efter emne, evt. med en AI-sætning pr. tema)."""
    from app.services import ideas as I
    return await _safe(I.digest(db))


@router.get("/thesis")
async def thesis(symbol: str, db: AsyncSession = Depends(get_db)):
    """For og imod for ét papir – ud fra målte tal og overskrifter."""
    from app.services import ideas as I
    return await _safe(I.thesis(db, symbol))
