"""Read-only admin console for quotas, serving-round quotas, and reservations.

Access: a valid employee bearer token (from POST /api/authenticate) whose GID is
listed in ICARE_ADMIN_GIDS. The HTML shell holds no data; every number comes from
the JSON endpoints below, which read one consistent database snapshot.
"""

import csv
import io
import json
import logging
import os
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

import asyncpg
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field

from app.database import RESERVATION_DATABASE_UNAVAILABLE, get_database
from app.reservations import SELECTION_FIELDS, quota_ids, reserved_serving_round_keys
from app.session import require_employee

logger = logging.getLogger(__name__)
APP_DIR = Path(__file__).resolve().parent
templates = Jinja2Templates(directory=APP_DIR / "dashboard_templates")
LOCAL_TZ = ZoneInfo(os.getenv("ICARE_ADMIN_TIMEZONE", "Asia/Bangkok"))
NO_STORE = {"Cache-Control": "no-store"}
LOW_RATIO = 0.10  # Same "low capacity" threshold as the monitoring dashboard.
FOOD_TYPES = ("FOOD_SET",)
StatusFilter = Literal["ACTIVE", "CONFIRMED", "REDEEMED", "CANCELLED", "DECLINED"]
CouponType = Literal["snack", "crispy", "fun"]
COUPON_COLUMNS: dict[CouponType, str] = {
    "snack": "snack_status",
    "crispy": "crispy_status",
    "fun": "fun_status",
}
QuotaIdQuery = Annotated[int | None, Query(gt=0, le=2**63 - 1)]
EventQuery = Annotated[str | None, Query(min_length=1, max_length=64)]


class ReleaseCouponRequest(BaseModel):
    event_code: Annotated[str, Field(min_length=1, max_length=64)]
    coupon: CouponType

EVENTS_SQL = """
SELECT event_code, count(*) AS quotas
FROM quotas
GROUP BY event_code
ORDER BY max(id) DESC
"""

QUOTAS_SQL = """
SELECT id, name, quota_type, parent_id, total, reserved, is_active
FROM quotas
WHERE event_code = $1
ORDER BY id
"""

ROUNDS_SQL = """
SELECT id, quota_id, quota_type, pickup_id, pickup_type, capacity, reserved, is_provisional
FROM serving_round_quotas
WHERE event_code = $1
ORDER BY id
"""

HOLDINGS_SQL = """
SELECT id, employee_gid, status, redeemed_at IS NOT NULL AS redeemed,
       restaurant_id, food_set_id, pickup_id,
       event_quotas_reserved, serving_rounds_reserved,
       travel_in_mode, travel_out_mode, travel_snapshot, photo_consent, created_at,
       snack_status, crispy_status, fun_status
FROM reservations
WHERE event_code = $1
"""

STATUS_SQL = "CASE WHEN r.redeemed_at IS NOT NULL THEN 'REDEEMED' ELSE r.status END"
RESERVATIONS_SQL = f"""
SELECT r.id, r.employee_gid,
       r.employee_snapshot->>'name' AS name,
       r.employee_snapshot->>'department' AS department,
       r.employee_snapshot->>'mail' AS mail,
       r.restaurant_id, r.food_set_id, r.pickup_id,
       {STATUS_SQL} AS status, r.redeemed_at,
       r.travel_in_mode, r.travel_out_mode, r.travel_snapshot, r.photo_consent,
       r.version, r.created_at, r.updated_at,
       count(*) OVER () AS matched
FROM reservations AS r
WHERE r.event_code = $1
  AND ($2::text IS NULL
       OR ($2 = 'ACTIVE' AND r.status = 'CONFIRMED')
       OR {STATUS_SQL} = $2)
  AND ($3::text IS NULL OR strpos(lower(concat_ws(' ',
        r.employee_gid,
        r.employee_snapshot->>'name',
        r.employee_snapshot->>'mail',
        r.employee_snapshot->>'department')), lower($3)) > 0)
  AND ($4::bigint IS NULL
       OR $4 IN (r.restaurant_id, r.food_set_id, r.pickup_id))
  AND ($5::bigint IS NULL OR r.pickup_id = $5)
ORDER BY r.updated_at DESC, r.id DESC
LIMIT $6 OFFSET $7
"""

RESERVATIONS_EXPORT_SQL = f"""
SELECT r.id, r.event_code, r.employee_gid,
       r.employee_snapshot->>'name' AS name,
       r.employee_snapshot->>'department' AS department,
       r.employee_snapshot->>'mail' AS mail,
       restaurant.name AS restaurant,
       food_set.name AS food_set,
       pickup.name AS pickup,
       {STATUS_SQL} AS status,
       r.redeemed_at,
       r.travel_in_mode, r.travel_out_mode, r.travel_snapshot,
       r.photo_consent,
       r.version, r.created_at, r.updated_at
FROM reservations AS r
LEFT JOIN quotas AS restaurant ON restaurant.event_code = r.event_code AND restaurant.id = r.restaurant_id
LEFT JOIN quotas AS food_set ON food_set.event_code = r.event_code AND food_set.id = r.food_set_id
LEFT JOIN quotas AS pickup ON pickup.event_code = r.event_code AND pickup.id = r.pickup_id
WHERE r.event_code = $1
  AND ($2::text IS NULL
       OR ($2 = 'ACTIVE' AND r.status = 'CONFIRMED')
       OR {STATUS_SQL} = $2)
ORDER BY r.id ASC
"""

CSV_COLUMNS = (
    "id",
    "event_code",
    "employee_gid",
    "name",
    "department",
    "mail",
    "status",
    "restaurant",
    "food_set",
    "pickup",
    "travel_in_mode",
    "bus_in_route",
    "bus_in_stop",
    "bus_in_trip",
    "travel_out_mode",
    "bus_out_route",
    "bus_out_stop",
    "bus_out_trip",
    "photo_consent",
    "redeemed_at",
    "version",
    "created_at",
    "updated_at",
)

UNBOOKED_EMPLOYEES_SQL = """
SELECT e.gid, e.team
FROM employee AS e
WHERE NOT EXISTS (
    SELECT 1
    FROM reservations AS r
    WHERE r.event_code = $1
      AND LOWER(r.employee_gid) = LOWER(e.gid)
      AND r.status = 'CONFIRMED'
)
ORDER BY e.team NULLS LAST, e.gid ASC
"""

UNBOOKED_CSV_COLUMNS = ("gid", "team")


# --------------------------------------------------------------------------- access


def admin_gids() -> frozenset[str]:
    raw = os.getenv("ICARE_ADMIN_GIDS", "")
    return frozenset(gid.strip().lower() for gid in raw.replace(";", ",").split(",") if gid.strip())


async def require_admin(employee: Annotated[str, Depends(require_employee)]) -> str:
    allowed = admin_gids()
    if not allowed:
        raise HTTPException(503, "Admin access is not configured (set ICARE_ADMIN_GIDS)")
    if employee.lower() not in allowed:
        raise HTTPException(403, "This account is not an iCare admin")
    return employee


Admin = Annotated[str, Depends(require_admin)]
Pool = Annotated[asyncpg.Pool, Depends(get_database)]


async def read_snapshot(pool: asyncpg.Pool, queries: list[tuple[str, tuple]]) -> list[list[asyncpg.Record]]:
    """Run reads in one REPEATABLE READ snapshot so counters and reservations agree."""
    try:
        async with pool.acquire(timeout=5) as connection:
            async with connection.transaction(isolation="repeatable_read", readonly=True):
                await connection.execute("SET LOCAL statement_timeout = '10s'")
                return [await connection.fetch(sql, *args) for sql, args in queries]
    except RESERVATION_DATABASE_UNAVAILABLE as exc:
        logger.warning("Admin console database unavailable: %s", type(exc).__name__)
        raise HTTPException(503, "Database is busy or unavailable", headers={"Retry-After": "2"}) from exc


# ------------------------------------------------------------------ pure analysis


def as_json(value: Any) -> Any:
    return json.loads(value) if isinstance(value, str) else value


def recount(
    holdings: list[dict],
) -> tuple[Counter, Counter, Counter, Counter, list[int]]:
    """Recompute every counter from reservations, using the booking code's own rules."""
    quota_held, quota_served = Counter(), Counter()
    round_held, round_served = Counter(), Counter()
    broken = []
    for row in holdings:
        selections = tuple(row[field] for field in SELECTION_FIELDS)
        try:
            ids = quota_ids(selections) if row["event_quotas_reserved"] else set()
            keys = reserved_serving_round_keys(row, selections)
        except (KeyError, AssertionError, TypeError):
            broken.append(row["id"])
            continue
        quota_held.update(ids)
        round_held.update(keys)
        if row["redeemed"]:
            quota_served.update(ids)
            round_served.update(keys)
    return quota_held, quota_served, round_held, round_served, broken


def health_checks(quotas: list[dict], rounds: list[dict], missing_keys: Counter, broken: list[int]) -> list[dict]:
    checks: list[dict] = []
    by_id = {quota["id"]: quota for quota in quotas}

    def name(quota_id: int | None) -> str:
        quota = by_id.get(quota_id)
        return quota["name"] if quota else f"#{quota_id}"

    def add(level: str, code: str, title: str, detail: str, **ref: Any) -> None:
        checks.append({"level": level, "code": code, "title": title, "detail": detail, **ref})

    # Errors: the numbers themselves are wrong.
    for quota in quotas:
        if quota["reserved"] != quota["recount"]:
            add("error", "QUOTA_DRIFT", f"{quota['name']}: counter out of sync",
                f"Counter says {quota['reserved']}, reservations say {quota['recount']}.", quota_id=quota["id"])
        if quota["total"] is not None and quota["reserved"] > quota["total"]:
            add("error", "OVERBOOKED", f"{quota['name']}: overbooked",
                f"{quota['reserved']} reserved of {quota['total']}.", quota_id=quota["id"])
    for item in rounds:
        label = f"{name(item['quota_id'])} @ {name(item['pickup_id'])}"
        if item["reserved"] != item["recount"]:
            add("error", "ROUND_DRIFT", f"{label}: counter out of sync",
                f"Counter says {item['reserved']}, reservations say {item['recount']}.",
                quota_id=item["quota_id"], pickup_id=item["pickup_id"])
        if item["capacity"] is not None and item["reserved"] > item["capacity"]:
            add("error", "ROUND_OVERBOOKED", f"{label}: overbooked",
                f"{item['reserved']} reserved of {item['capacity']}.",
                quota_id=item["quota_id"], pickup_id=item["pickup_id"])
    for (quota_id, quota_type, pickup_id), count in sorted(missing_keys.items()):
        add("error", "ROUND_MISSING", f"{name(quota_id)} @ {name(pickup_id)}: no pickup-round row",
            f"{count} reservation(s) hold a {quota_type} pickup-round slot that does not exist.",
            quota_id=quota_id, pickup_id=pickup_id)
    if broken:
        add("error", "BROKEN_RESERVATION", f"{len(broken)} reservation(s) reference missing quotas",
            "IDs: " + ", ".join(map(str, broken[:20])) + (" …" if len(broken) > 20 else ""))

    # Warnings: booking will fail for employees.
    round_keys = {(r["quota_id"], r["quota_type"], r["pickup_id"]) for r in rounds}
    pickups = [q for q in quotas if q["quota_type"] == "PICKUP" and q["is_active"]]
    gaps: dict[tuple[int, str], list[str]] = defaultdict(list)
    for quota in quotas:
        restaurant = by_id.get(quota["parent_id"])
        if quota["quota_type"] not in FOOD_TYPES or not quota["is_active"] or not (restaurant and restaurant["is_active"]):
            continue
        key = (quota["id"], quota["quota_type"])
        for pickup in pickups:
            if (*key, pickup["id"]) not in round_keys and pickup["name"] not in gaps[key]:
                gaps[key].append(pickup["name"])
    for (quota_id, _), pickup_names in gaps.items():
        add("warn", "NOT_BOOKABLE", f"{name(quota_id)}: not bookable at {len(pickup_names)} pickup(s)",
            "No pickup-round row for: " + ", ".join(pickup_names), quota_id=quota_id)
    for quota in quotas:
        if quota["is_active"] and quota["total"] is None:
            add("warn", "TOTAL_NOT_SET", f"{quota['name']}: total not set",
                "Bookings are refused until a total is set.", quota_id=quota["id"])
        if not quota["is_active"] and quota["recount"]:
            add("warn", "INACTIVE_HELD", f"{quota['name']}: inactive but still held",
                f"{quota['recount']} reservation(s) still hold it.", quota_id=quota["id"])

    # Info: capacity signals.
    for quota in quotas:
        total = quota["total"]
        if not quota["is_active"] or not total:
            continue
        remaining = total - quota["reserved"]
        if remaining <= 0:
            add("info", "SOLD_OUT", f"{quota['name']}: sold out", f"All {total} taken.", quota_id=quota["id"])
        elif remaining <= total * LOW_RATIO:
            add("info", "LOW", f"{quota['name']}: running low", f"{remaining} of {total} left.", quota_id=quota["id"])
    provisional = sum(1 for r in rounds if r["is_provisional"])
    if provisional:
        add("info", "PROVISIONAL", f"{provisional} provisional pickup-round row(s)",
            "Capacity on these rows is not final yet.")
    return checks


def summarize(event_code: str, events: list, quota_rows: list, round_rows: list, holding_rows: list,
              route_names: dict[str, str]) -> dict:
    quotas = [dict(row) for row in quota_rows]
    holdings = [dict(row) for row in holding_rows]
    quota_held, quota_served, round_held, round_served, broken = recount(holdings)

    # "Picked" = active bookings that chose it.
    picked, served_picks = Counter(), Counter()
    for row in holdings:
        if row["status"] != "CONFIRMED":
            continue
        chosen = {row[field] for field in SELECTION_FIELDS} - {None}
        picked.update(chosen)
        if row["redeemed"]:
            served_picks.update(chosen)

    for quota in quotas:
        quota["recount"] = quota_held[quota["id"]]
        quota["served"] = quota_served[quota["id"]]
        quota["picked"] = picked[quota["id"]]
        quota["served_picks"] = served_picks[quota["id"]]
    rounds = []
    for row in round_rows:
        item = dict(row)
        key = (item["quota_id"], item["quota_type"], item["pickup_id"])
        item["recount"], item["served"] = round_held[key], round_served[key]
        rounds.append(item)
    known = {(r["quota_id"], r["quota_type"], r["pickup_id"]) for r in rounds}
    missing = Counter({key: count for key, count in round_held.items() if key not in known})

    status, by_day, travel_in, travel_out, bus, consent = Counter(), Counter(), Counter(), Counter(), Counter(), Counter()
    coupon_counts: dict[str, Counter] = {key: Counter() for key in COUPON_COLUMNS}
    coupon_any_released = {key: False for key in COUPON_COLUMNS}
    people = set()
    for row in holdings:
        for key, col in COUPON_COLUMNS.items():
            val = row.get(col)
            if val in ("R", "Y"):
                coupon_any_released[key] = True
        status["REDEEMED" if row["redeemed"] else row["status"]] += 1
        created = row["created_at"]
        if created is not None:
            created = created if created.tzinfo else created.replace(tzinfo=timezone.utc)
            by_day[created.astimezone(LOCAL_TZ).date().isoformat()] += 1
        if row["status"] != "CONFIRMED":
            continue
        people.add(row["employee_gid"])
        for key, col in COUPON_COLUMNS.items():
            val = row.get(col)
            bucket = "ready" if val == "R" else "redeemed" if val == "Y" else "closed"
            coupon_counts[key][bucket] += 1
        travel_in[row["travel_in_mode"] or "UNKNOWN"] += 1
        travel_out[row["travel_out_mode"] or "UNKNOWN"] += 1
        consent[{True: "yes", False: "no"}.get(row["photo_consent"], "unknown")] += 1
        snapshot = as_json(row["travel_snapshot"]) or {}
        for direction in ("inbound", "outbound"):
            trip = snapshot.get(direction) if isinstance(snapshot, dict) else None
            if isinstance(trip, dict) and trip.get("routeCode"):
                bus[(direction, trip["routeCode"], trip.get("tripCode") or "")] += 1

    confirmed_total = status["CONFIRMED"] + status["REDEEMED"]
    coupons = {
        key: {
            "column": col,
            "total": confirmed_total,
            "closed": coupon_counts[key]["closed"],
            "ready": coupon_counts[key]["ready"],
            "redeemed": coupon_counts[key]["redeemed"],
            "released": coupon_any_released[key],
        }
        for key, col in COUPON_COLUMNS.items()
    }

    return {
        "event_code": event_code,
        "events": [dict(row) for row in events],
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "quotas": quotas,
        "rounds": rounds,
        "reservations": {
            "rows": len(holdings),
            "by_status": {key: status[key] for key in ("CONFIRMED", "REDEEMED", "CANCELLED", "DECLINED")},
            "people": len(people),
            "by_day": sorted(by_day.items()),
            "photo_consent": dict(consent),
        },
        "coupons": coupons,
        "travel": {
            "inbound": dict(travel_in.most_common()),
            "outbound": dict(travel_out.most_common()),
            "bus": [
                {"direction": d, "route": r, "route_name": route_names.get(r, r), "trip": t, "count": n}
                for (d, r, t), n in sorted(bus.items(), key=lambda item: (-item[1], item[0]))
            ],
        },
        "checks": health_checks(quotas, rounds, missing, broken),
    }


def load_route_names() -> dict[str, str]:
    path = Path(os.getenv("ICARE_BUS_ROUTES_FILE", APP_DIR.parent / "busRoutes.json"))
    try:
        routes = json.loads(path.read_text(encoding="utf-8"))["routes"]
        return {route["id"]: f"{route['group'].title()} {route['code']} · {route['name']}" for route in routes}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


# ------------------------------------------------------------------------ routes


def setup_admin(app: FastAPI) -> None:
    if os.getenv("ADMIN_ENABLED", "1").lower() not in {"1", "true"}:
        return
    route_names = load_route_names()
    page = APIRouter(prefix="/admin", include_in_schema=False)
    api = APIRouter(prefix="/admin/api", tags=["admin"])

    @page.get("", response_class=HTMLResponse)
    async def admin_page(request: Request):
        # Static shell only; data is fetched with the admin's bearer token.
        static_dir = APP_DIR / "admin_static"
        asset_v = max(
            int((static_dir / name).stat().st_mtime)
            for name in ("admin.js", "admin.css")
            if (static_dir / name).exists()
        )
        headers = {
            **NO_STORE,
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        }
        return templates.TemplateResponse(request, "admin.html", {"asset_v": asset_v}, headers=headers)

    @api.get("/whoami")
    async def whoami(admin: Admin):
        return {"gid": admin}

    @api.get("/summary")
    async def admin_summary(admin: Admin, pool: Pool, event_code: EventQuery = None):
        (events,) = await read_snapshot(pool, [(EVENTS_SQL, ())])
        codes = [row["event_code"] for row in events]
        event = event_code or os.getenv("ICARE_ADMIN_EVENT_CODE") or (codes[0] if codes else None)
        if event is None:
            raise HTTPException(404, "No events found")
        quota_rows, round_rows, holding_rows = await read_snapshot(
            pool, [(QUOTAS_SQL, (event,)), (ROUNDS_SQL, (event,)), (HOLDINGS_SQL, (event,))]
        )
        result = summarize(event, events, quota_rows, round_rows, holding_rows, route_names)
        return _no_store(result)

    @api.get("/reservations")
    async def admin_reservations(
        admin: Admin, pool: Pool, event_code: Annotated[str, Query(min_length=1, max_length=64)],
        status: StatusFilter | None = None,
        q: Annotated[str | None, Query(min_length=1, max_length=100)] = None,
        quota_id: QuotaIdQuery = None, pickup_id: QuotaIdQuery = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
    ):
        (rows,) = await read_snapshot(
            pool, [(RESERVATIONS_SQL, (event_code, status, q and q.strip() or None, quota_id, pickup_id, limit, offset))]
        )
        items = []
        for row in rows:
            item = dict(row)
            item.pop("matched")
            item["travel_snapshot"] = as_json(item["travel_snapshot"]) or {}
            items.append(item)
        return _no_store({"total": rows[0]["matched"] if rows else None, "rows": items})

    @api.get("/reservations.csv")
    async def admin_reservations_csv(
        admin: Admin,
        pool: Pool,
        event_code: Annotated[str, Query(min_length=1, max_length=64)],
        status: StatusFilter | None = None,
    ):
        (rows,) = await read_snapshot(pool, [(RESERVATIONS_EXPORT_SQL, (event_code, status))])
        payload = reservations_to_csv(rows)
        return _csv_response(payload, "reservations", event_code)

    @api.get("/unbooked-employees.csv")
    async def admin_unbooked_employees_csv(
        admin: Admin,
        pool: Pool,
        event_code: Annotated[str, Query(min_length=1, max_length=64)],
    ):
        (rows,) = await read_snapshot(pool, [(UNBOOKED_EMPLOYEES_SQL, (event_code,))])
        payload = unbooked_employees_to_csv(rows)
        return _csv_response(payload, "unbooked-employees", event_code)

    @api.post("/coupons/release")
    async def admin_release_coupon(admin: Admin, pool: Pool, body: ReleaseCouponRequest):
        column = COUPON_COLUMNS[body.coupon]
        check_sql = f"SELECT EXISTS (SELECT 1 FROM reservations WHERE event_code = $1 AND {column} IN ('R', 'Y'))"
        update_sql = f"""
        WITH updated AS (
            UPDATE reservations
            SET {column} = 'R', updated_at = now()
            WHERE event_code = $1
              AND status = 'CONFIRMED'
              AND {column} IS NULL
            RETURNING 1
        )
        SELECT count(*) FROM updated
        """
        try:
            async with pool.acquire(timeout=5) as connection:
                async with connection.transaction():
                    await connection.execute("SET LOCAL statement_timeout = '10s'")
                    already_released = await connection.fetchval(check_sql, body.event_code)
                    if already_released:
                        raise HTTPException(
                            409,
                            f"{column} already has records with status R or Y and cannot be released again",
                        )
                    updated = await connection.fetchval(update_sql, body.event_code)
        except RESERVATION_DATABASE_UNAVAILABLE as exc:
            logger.warning("Admin console database unavailable: %s", type(exc).__name__)
            raise HTTPException(503, "Database is busy or unavailable", headers={"Retry-After": "2"}) from exc
        logger.info("Admin %s released %s for %s (%s rows)", admin, column, body.event_code, updated)
        return _no_store({"event_code": body.event_code, "coupon": body.coupon, "column": column, "updated": int(updated or 0)})

    app.include_router(page)
    app.include_router(api)
    app.mount("/admin/assets", StaticFiles(directory=APP_DIR / "admin_static"), name="admin_assets")


def _csv_response(payload: str, prefix: str, event_code: str) -> Response:
    safe_event = re.sub(r"[^A-Za-z0-9._-]", "_", event_code)
    stamp = datetime.now(LOCAL_TZ).strftime("%Y%m%d")
    filename = f"{prefix}-{safe_event}-{stamp}.csv"
    headers = {
        **NO_STORE,
        "Content-Disposition": f'attachment; filename="{filename}"',
        "X-Content-Type-Options": "nosniff",
    }
    return Response(content=payload.encode("utf-8-sig"), media_type="text/csv; charset=utf-8", headers=headers)


def unbooked_employees_to_csv(rows: list) -> str:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(UNBOOKED_CSV_COLUMNS)
    for row in rows:
        writer.writerow([_csv_cell(row["gid"]), _csv_cell(row["team"])])
    return buffer.getvalue()


def _csv_cell(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return dt.astimezone(LOCAL_TZ).isoformat(timespec="seconds")
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str) and value and value[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{value}"
    return value


def reservations_to_csv(rows: list) -> str:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(CSV_COLUMNS)
    for row in rows:
        snapshot = as_json(row["travel_snapshot"]) or {}
        inbound = snapshot.get("inbound") if isinstance(snapshot, dict) else None
        outbound = snapshot.get("outbound") if isinstance(snapshot, dict) else None
        inbound = inbound if isinstance(inbound, dict) else {}
        outbound = outbound if isinstance(outbound, dict) else {}
        values = (
            row["id"],
            row["event_code"],
            row["employee_gid"],
            row["name"],
            row["department"],
            row["mail"],
            row["status"],
            row["restaurant"],
            row["food_set"],
            row["pickup"],
            row["travel_in_mode"],
            inbound.get("routeCode"),
            inbound.get("stopCode"),
            inbound.get("tripCode"),
            row["travel_out_mode"],
            outbound.get("routeCode"),
            outbound.get("stopCode"),
            outbound.get("tripCode"),
            row["photo_consent"],
            row["redeemed_at"],
            row["version"],
            row["created_at"],
            row["updated_at"],
        )
        writer.writerow([_csv_cell(v) for v in values])
    return buffer.getvalue()


def _no_store(payload: dict) -> JSONResponse:
    return JSONResponse(jsonable_encoder(payload), headers=NO_STORE)
