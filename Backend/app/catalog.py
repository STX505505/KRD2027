"""Read-only event quotas, serving-round quotas, restaurants, and menus."""

import json
from typing import Annotated, Any

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from pydantic import BaseModel, StringConstraints

from app.database import fetch_rows, get_database

router = APIRouter(prefix="/api", tags=["catalog"])

EventCode = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1), Query()]
QuotaName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
RestaurantId = Annotated[int, Path(gt=0, le=2**63 - 1)]
QuotaIdQuery = Annotated[int | None, Query(gt=0, le=2**63 - 1)]
Database = Annotated[asyncpg.Pool, Depends(get_database)]

QUOTAS_SQL = """
SELECT id, name, quota_type, COALESCE(total, 0) AS total, reserved,
       COALESCE(total, 0) - reserved AS remaining, is_active, metadata
FROM quotas
WHERE event_code = $1
  AND ($2::text IS NULL OR strpos(lower(name), lower($2)) > 0)
ORDER BY id
"""

SERVING_ROUND_QUOTAS_SQL = """
SELECT sr.id, sr.quota_id, sr.quota_type, sr.pickup_id, sr.pickup_type,
       sr.capacity, sr.reserved, sr.capacity - sr.reserved AS remaining,
       sr.is_provisional, sr.metadata,
       CASE WHEN q.id IS NOT NULL THEN json_build_object(
           'id', q.id,
           'name', q.name,
           'quota_type', q.quota_type,
           'total', COALESCE(q.total, 0),
           'reserved', q.reserved,
           'remaining', COALESCE(q.total, 0) - q.reserved,
           'is_active', q.is_active,
           'metadata', q.metadata
        ) END AS quota,
        '[]'::json AS pool_members
FROM serving_round_quotas AS sr
LEFT JOIN quotas AS q ON q.event_code = sr.event_code AND q.id = sr.quota_id
WHERE sr.event_code = $1
  AND ($2::bigint IS NULL OR sr.pickup_id = $2)
  AND ($3::bigint IS NULL OR q.parent_id = $3)
ORDER BY sr.id
"""

RESTAURANTS_SQL = """
SELECT id, name, COALESCE(total, 0) AS total, reserved,
       COALESCE(total, 0) - reserved AS remaining, is_active
FROM quotas
WHERE event_code = $1
  AND quota_type = 'RESTAURANT'
  AND is_active = TRUE
ORDER BY id
"""

# A LEFT JOIN distinguishes a valid restaurant with no items from a restaurant
# that is missing, inactive, or belongs to another event.
MENU_SQL = """
SELECT m.id, m.name
FROM quotas AS q
LEFT JOIN restaurant_menu_items AS m ON m.restaurant_quota_id = q.id
WHERE q.event_code = $1
  AND q.id = $2::bigint
  AND q.quota_type = 'RESTAURANT'
  AND q.is_active = TRUE
ORDER BY m.id
"""


class RestaurantAvailability(BaseModel):
    id: int
    name: str
    total: int
    reserved: int
    remaining: int
    is_active: bool


class QuotaAvailability(RestaurantAvailability):
    quota_type: str
    metadata: Any | None


class PoolMember(BaseModel):
    id: int
    name: str
    parent_id: int | None


class ServingRoundQuotaAvailability(BaseModel):
    id: int
    quota_id: int
    quota_type: str
    pickup_id: int | None
    pickup_type: str | None
    capacity: int
    reserved: int
    remaining: int
    is_provisional: bool
    metadata: Any | None
    quota: QuotaAvailability | None
    pool_members: list[PoolMember]


class MenuItem(BaseModel):
    id: int
    name: str


def quota_with_metadata(row: asyncpg.Record) -> dict[str, Any]:
    item = dict(row)
    if isinstance(item["metadata"], str):
        item["metadata"] = json.loads(item["metadata"])
    return item


@router.get("/quotas", response_model=list[QuotaAvailability])
async def list_quotas(
    event_code: EventCode,
    database: Database,
    name: Annotated[QuotaName | None, Query()] = None,
):
    rows = await fetch_rows(database, QUOTAS_SQL, event_code, name)
    return [quota_with_metadata(row) for row in rows]


@router.get(
    "/serving-round-quotas",
    response_model=list[ServingRoundQuotaAvailability],
)
async def list_serving_round_quotas(
    event_code: EventCode,
    database: Database,
    pickup_id: QuotaIdQuery = None,
    parent_id: QuotaIdQuery = None,
):
    rows = await fetch_rows(
        database,
        SERVING_ROUND_QUOTAS_SQL,
        event_code,
        pickup_id,
        parent_id,
    )
    items = []
    for row in rows:
        item = quota_with_metadata(row)
        if item["quota"] is not None:
            item["quota"] = json.loads(item["quota"])
        item["pool_members"] = json.loads(item["pool_members"])
        items.append(item)
    return items


@router.get("/restaurants", response_model=list[RestaurantAvailability])
async def list_restaurants(event_code: EventCode, database: Database):
    return [
        dict(row) for row in await fetch_rows(database, RESTAURANTS_SQL, event_code)
    ]


@router.get("/restaurants/{id}/menu", response_model=list[MenuItem])
async def get_restaurant_menu(id: RestaurantId, event_code: EventCode, database: Database):
    rows = await fetch_rows(database, MENU_SQL, event_code, id)
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found",
        )
    return [dict(row) for row in rows if row["id"] is not None]
