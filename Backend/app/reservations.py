"""Employee reservations and transactional quota accounting."""

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated, Literal
from uuid import uuid4

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.catalog import EventCode
from app.database import reservation_connection
from app.session import require_employee

router = APIRouter(prefix="/api/reservations", tags=["reservations"])
coupon_router = APIRouter(prefix="/api/coupons", tags=["coupons"])
Employee = Annotated[str, Depends(require_employee)]
Database = Annotated[asyncpg.Connection, Depends(reservation_connection)]
ReservationId = Annotated[int, Path(gt=0, le=2**63 - 1)]
QuotaId = Annotated[int, Field(strict=True, gt=0, le=2**63 - 1)]
GID_PATTERN = r"^[A-Za-z0-9._-]{1,64}$"
EmployeeGidQuery = Annotated[str, Query(pattern=GID_PATTERN)]

SELECTION_FIELDS = ("restaurant_id", "food_set_id", "pickup_id")
QUOTA_TYPES = ("RESTAURANT", "FOOD_SET", "PICKUP")
MAX_CANCELLATIONS = 1
CANCEL_LIMIT_DETAIL = "You have reached the limit for changing your order. Sorry for the inconvenience."

SELECT_RESERVATION = """
SELECT r.id, r.event_code, r.employee_gid, r.employee_snapshot,
       CASE WHEN restaurant.id IS NOT NULL
            THEN jsonb_build_object('id', restaurant.id, 'name', restaurant.name) END AS restaurant,
       CASE WHEN food_set.id IS NOT NULL
            THEN jsonb_build_object('id', food_set.id, 'name', food_set.name) END AS food_set,
       CASE WHEN pickup.id IS NOT NULL
            THEN jsonb_build_object('id', pickup.id, 'name', pickup.name) END AS pickup,
       CASE WHEN r.redeemed_at IS NOT NULL THEN 'REDEEMED' ELSE r.status END AS status,
       r.redeemed_at, r.coupon_token::text AS coupon_token,
       r.snack_status, r.snack_redeemed_at,
       r.crispy_status, r.crispy_redeemed_at,
       r.fun_status, r.fun_redeemed_at,
       r.travel_in_mode, r.travel_out_mode, r.travel_snapshot,
       r.photo_consent,
       r.version, r.created_at, r.updated_at
FROM reservations r
LEFT JOIN quotas restaurant ON restaurant.event_code = r.event_code AND restaurant.id = r.restaurant_id
LEFT JOIN quotas food_set ON food_set.event_code = r.event_code AND food_set.id = r.food_set_id
LEFT JOIN quotas pickup ON pickup.event_code = r.event_code AND pickup.id = r.pickup_id
WHERE r.event_code = $1 AND r.employee_gid = $2
ORDER BY (r.status = 'CANCELLED'), r.id DESC
LIMIT 1
"""

LOCK_OWNED = """
SELECT *
FROM reservations
WHERE event_code = $1 AND employee_gid = $2 AND id = $3
FOR UPDATE
"""

LOCK_QUOTAS = """
SELECT id, quota_type, parent_id, is_active
FROM quotas
WHERE event_code = $1
  AND id = ANY($2::bigint[])
ORDER BY id
FOR NO KEY UPDATE
"""

LOCK_SERVING_ROUND_QUOTAS = """
SELECT sr.id, sr.quota_id, sr.quota_type, sr.pickup_id
FROM serving_round_quotas AS sr
JOIN unnest($2::bigint[], $3::text[], $4::bigint[])
     AS wanted(quota_id, quota_type, pickup_id)
  ON wanted.quota_id = sr.quota_id
 AND wanted.quota_type = sr.quota_type
 AND wanted.pickup_id = sr.pickup_id
WHERE sr.event_code = $1
ORDER BY sr.id
FOR NO KEY UPDATE OF sr
"""

INCREMENT_SERVING_ROUND_QUOTAS = """
UPDATE serving_round_quotas AS sr
SET reserved = sr.reserved + 1
FROM unnest($2::bigint[], $3::text[], $4::bigint[])
     AS wanted(quota_id, quota_type, pickup_id)
WHERE sr.event_code = $1
  AND wanted.quota_id = sr.quota_id
  AND wanted.quota_type = sr.quota_type
  AND wanted.pickup_id = sr.pickup_id
  AND sr.reserved < sr.capacity
RETURNING sr.id
"""

DECREMENT_SERVING_ROUND_QUOTAS = """
UPDATE serving_round_quotas AS sr
SET reserved = sr.reserved - 1
FROM unnest($2::bigint[], $3::text[], $4::bigint[])
     AS wanted(quota_id, quota_type, pickup_id)
WHERE sr.event_code = $1
  AND wanted.quota_id = sr.quota_id
  AND wanted.quota_type = sr.quota_type
  AND wanted.pickup_id = sr.pickup_id
  AND sr.reserved > 0
RETURNING sr.id
"""

INCREMENT_QUOTAS = """
UPDATE quotas SET reserved = reserved + 1
WHERE event_code = $1 AND id = ANY($2::bigint[])
  AND is_active AND reserved < total
RETURNING id
"""

DECREMENT_QUOTAS = """
UPDATE quotas SET reserved = reserved - 1
WHERE event_code = $1 AND id = ANY($2::bigint[]) AND reserved > 0
RETURNING id
"""


TravelMode = Literal[
    "SELF",
    "PRIVATE_CAR",
    "MOTORCYCLE_OR_BICYCLE",
    "CARPOOL",
    "COMPANY_BUS",
    "WALKING",
    "NOT_TRAVELING",
]
TravelCode = Annotated[str, Field(min_length=1, max_length=128, pattern=r"\S")]
CouponStatus = Literal["R", "Y"]


class BusTrip(BaseModel):
    model_config = ConfigDict(extra="forbid")

    routeCode: TravelCode | None = None
    stopCode: TravelCode | None = None
    tripCode: TravelCode


class TravelSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    inbound: BusTrip | None = None
    outbound: BusTrip | None = None


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    restaurant_id: QuotaId
    food_set_id: QuotaId
    pickup_id: QuotaId
    travel_in_mode: TravelMode | None = None
    travel_out_mode: TravelMode | None = None
    travel_snapshot: TravelSnapshot | None = None
    photo_consent: Annotated[bool, Field(strict=True)] | None = None

    def ids(self) -> tuple[int | None, ...]:
        return tuple(getattr(self, key) for key in SELECTION_FIELDS)


class EmployeeSelection(Selection):
    employee_gid: Annotated[str, Field(pattern=GID_PATTERN)]


class CreateSelection(EmployeeSelection):
    employee_snapshot: dict = Field(default_factory=dict)


class QuotaChoice(BaseModel):
    id: int
    name: str


class Reservation(BaseModel):
    id: int
    event_code: str
    employee_gid: str
    employee_snapshot: dict
    restaurant: QuotaChoice | None
    food_set: QuotaChoice | None
    pickup: QuotaChoice | None
    travel_in_mode: TravelMode | None
    travel_out_mode: TravelMode | None
    travel_snapshot: dict
    photo_consent: bool | None = None
    version: int
    created_at: datetime
    updated_at: datetime
    status: str
    redeemed_at: datetime | None
    snack_status: CouponStatus | None = None
    snack_redeemed_at: datetime | None = None
    crispy_status: CouponStatus | None = None
    crispy_redeemed_at: datetime | None = None
    fun_status: CouponStatus | None = None
    fun_redeemed_at: datetime | None = None


class CreatedReservation(Reservation):
    coupon_token: str


class Coupon(BaseModel):
    reservation_id: int
    employee_gid: str
    coupon_token: str
    status: str
    redeemed_at: datetime | None


ExtraCouponType = Literal["fill", "crisp", "game"]
EXTRA_COUPONS: dict[ExtraCouponType, tuple[str, str, str]] = {
    "fill": ("117", "snack_status", "snack_redeemed_at"),
    "crisp": ("118", "crispy_status", "crispy_redeemed_at"),
    "game": ("119", "fun_status", "fun_redeemed_at"),
}


class RedeemChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: QuotaId
    name: str | None = None


class RedeemMainCoupon(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: QuotaId
    employee_gid: Annotated[str, Field(pattern=GID_PATTERN)]
    restaurant: RedeemChoice
    food_set: RedeemChoice
    pickup: RedeemChoice


class ExtraCouponRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: ExtraCouponType
    code: Annotated[str, Field(min_length=1, max_length=32)]

    @model_validator(mode="after")
    def validate_code(self) -> "ExtraCouponRef":
        expected_code = EXTRA_COUPONS[self.type][0]
        if self.code != expected_code:
            raise ValueError(f"Invalid code for coupon type '{self.type}'")
        return self


class RedeemExtraCoupon(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: QuotaId
    employee_gid: Annotated[str, Field(pattern=GID_PATTERN)]
    coupon: ExtraCouponRef


RedeemCoupon = RedeemMainCoupon | RedeemExtraCoupon


def reservation_travel(
    selection: Selection, existing: asyncpg.Record | None = None,
) -> tuple[TravelMode, TravelMode, dict]:
    inbound = selection.travel_in_mode or (existing["travel_in_mode"] if existing else None) or "SELF"
    outbound = selection.travel_out_mode or (existing["travel_out_mode"] if existing else None) or "SELF"
    if selection.travel_snapshot is not None:
        snapshot = selection.travel_snapshot.model_dump(exclude_none=True)
    else:
        snapshot = json.loads(existing["travel_snapshot"]) if existing else {}
    for direction, mode in (("inbound", inbound), ("outbound", outbound)):
        if mode != "COMPANY_BUS" and direction in snapshot:
            if selection.travel_snapshot is not None:
                raise HTTPException(422, f"{direction} bus details require COMPANY_BUS travel")
            snapshot.pop(direction)
    return inbound, outbound, snapshot


@asynccontextmanager
async def write_transaction(connection: asyncpg.Connection) -> AsyncIterator[None]:
    async with connection.transaction(isolation="read_committed"):
        await connection.execute("SET LOCAL lock_timeout = '1s'; SET LOCAL statement_timeout = '2s'")
        yield


def quota_ids(selections: tuple[int | None, ...]) -> set[int]:
    return {value for value in selections if value is not None}


ServingRoundKey = tuple[int, str, int]


def serving_round_keys(selections: tuple[int | None, ...]) -> set[ServingRoundKey]:
    """Get the selected food set counter for the chosen pickup."""
    food_set_id = selections[1]
    pickup_id = selections[2]
    assert food_set_id is not None and pickup_id is not None
    return {(food_set_id, "FOOD_SET", pickup_id)}


def reserved_serving_round_keys(
    existing: asyncpg.Record, selections: tuple[int | None, ...]
) -> set[ServingRoundKey]:
    if not existing["serving_rounds_reserved"]:
        return set()
    return serving_round_keys(selections)


async def adjust_serving_round_quotas(
    connection: asyncpg.Connection,
    event: str,
    *,
    release: set[ServingRoundKey],
    reserve: set[ServingRoundKey],
) -> None:
    """Atomically release/reserve selected serving-round and shared-pool rows."""
    ordered = sorted(release | reserve)
    if not ordered:
        return

    quota_ids_arg = [key[0] for key in ordered]
    quota_types_arg = [key[1] for key in ordered]
    pickup_ids_arg = [key[2] for key in ordered]
    rows = await connection.fetch(
        LOCK_SERVING_ROUND_QUOTAS,
        event,
        quota_ids_arg,
        quota_types_arg,
        pickup_ids_arg,
    )
    found = {
        (row["quota_id"], row["quota_type"], row["pickup_id"])
        for row in rows
    }
    if len(rows) != len(found):
        raise RuntimeError("Serving-round quota configuration is ambiguous")
    missing = set(ordered) - found
    if missing:
        if missing & release:
            raise RuntimeError("Serving-round quota counter is missing")
        raise HTTPException(409, "Selected options are not configured for this pickup")

    if release:
        release_ordered = sorted(release)
        released = await connection.fetch(
            DECREMENT_SERVING_ROUND_QUOTAS,
            event,
            [key[0] for key in release_ordered],
            [key[1] for key in release_ordered],
            [key[2] for key in release_ordered],
        )
        if len(released) != len(release_ordered):
            raise RuntimeError("Serving-round quota counter is inconsistent")

    if reserve:
        reserve_ordered = sorted(reserve)
        reserved = await connection.fetch(
            INCREMENT_SERVING_ROUND_QUOTAS,
            event,
            [key[0] for key in reserve_ordered],
            [key[1] for key in reserve_ordered],
            [key[2] for key in reserve_ordered],
        )
        if len(reserved) != len(reserve_ordered):
            raise HTTPException(409, "Selected options are sold out for this pickup")


async def lock_quotas(
    connection: asyncpg.Connection, event: str, ids: set[int]
) -> dict[int, asyncpg.Record]:
    if not ids:
        return {}
    rows = await connection.fetch(LOCK_QUOTAS, event, sorted(ids))
    return {row["id"]: row for row in rows}


def validate_selection(selections: tuple[int | None, ...], rows: dict[int, asyncpg.Record]) -> None:
    # Food set belongs to the restaurant; restaurant and pickup are event-level.
    restaurant = selections[0]
    parent_ids = (None, restaurant, None)
    for value, quota_type, parent in zip(selections, QUOTA_TYPES, parent_ids, strict=True):
        if value is None:
            continue
        row = rows.get(value)
        if row is None or not row["is_active"] or row["quota_type"] != quota_type or row["parent_id"] != parent:
            raise HTTPException(422, f"Invalid {quota_type} quota selection")


async def adjust_quotas(
    connection: asyncpg.Connection, event: str, *, release: set[int], reserve: set[int]
) -> None:
    if release:
        rows = await connection.fetch(DECREMENT_QUOTAS, event, sorted(release))
        if len(rows) != len(release):
            # This is a data invariant violation, not a normal booking conflict.
            raise RuntimeError("Reserved quota counter is inconsistent")
    if reserve:
        rows = await connection.fetch(INCREMENT_QUOTAS, event, sorted(reserve))
        if len(rows) != len(reserve):
            raise HTTPException(409, "Selected quota is sold out")


async def read_reservation(
    connection: asyncpg.Connection, event: str, employee: str
) -> dict:
    row = await connection.fetchrow(SELECT_RESERVATION, event, employee)
    if row is None:
        raise HTTPException(404, "Reservation not found")
    result = dict(row)
    for name in ("restaurant", "food_set", "pickup", "employee_snapshot", "travel_snapshot"):
        if result[name] is not None:
            result[name] = json.loads(result[name])
    return result


async def lock_employee_event(
    connection: asyncpg.Connection, event: str, employee: str
) -> None:
    await connection.execute(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))",
        json.dumps((event, employee)),
    )


async def lock_reservation(
    connection: asyncpg.Connection, event: str, employee: str, id: int
) -> asyncpg.Record:
    row = await connection.fetchrow(LOCK_OWNED, event, employee, id)
    if row is None:
        raise HTTPException(404, "Reservation not found")
    return row


def require_confirmed(row: asyncpg.Record) -> None:
    if row["status"] == "DECLINED":
        raise HTTPException(409, "Reservation was declined")
    if row["status"] != "CONFIRMED" or row["redeemed_at"] is not None:
        raise HTTPException(409, "Reservation is cancelled or redeemed")


def require_matching_gid(employee_gid: str, employee: str) -> None:
    if employee_gid.lower() != employee:
        raise HTTPException(403, "Employee GID must match the authenticated employee")


@router.get("", response_model=Reservation)
async def get_reservation(
    event_code: EventCode, employee_gid: EmployeeGidQuery, employee: Employee, connection: Database,
):
    require_matching_gid(employee_gid, employee)
    return await read_reservation(connection, event_code, employee)


@router.get("/me/coupon", response_model=Coupon)
async def get_coupon(
    event_code: EventCode, employee_gid: EmployeeGidQuery, employee: Employee,
    connection: Database,
):
    require_matching_gid(employee_gid, employee)
    row = await connection.fetchrow(
        """
        SELECT id AS reservation_id, employee_gid, coupon_token::text AS coupon_token,
               CASE WHEN redeemed_at IS NOT NULL THEN 'REDEEMED' ELSE status END AS status,
               redeemed_at
        FROM reservations
        WHERE event_code = $1 AND employee_gid = $2
        ORDER BY (status = 'CANCELLED'), id DESC
        LIMIT 1
        """,
        event_code, employee,
    )
    if row is None:
        raise HTTPException(404, "Coupon not found")
    if row["status"] == "CANCELLED":
        raise HTTPException(409, "Reservation is cancelled")
    if row["coupon_token"] is None:
        raise HTTPException(404, "Coupon not found")
    return dict(row)


@router.post("", response_model=CreatedReservation, status_code=201, responses={200: {"model": CreatedReservation}})
async def create_reservation(
    selection: CreateSelection, response: Response, event_code: EventCode, employee: Employee,
    connection: Database,
):
    require_matching_gid(selection.employee_gid, employee)
    selected = selection.ids()
    async with write_transaction(connection):
        await lock_employee_event(connection, event_code, employee)
        existing_rows = await connection.fetch(
            """
            SELECT * FROM reservations
            WHERE event_code = $1 AND employee_gid = $2
            ORDER BY (status = 'CANCELLED'), id DESC
            FOR UPDATE
            """,
            event_code, employee,
        )
        active = next((row for row in existing_rows if row["status"] != "CANCELLED"), None)
        cancelled_count = sum(1 for row in existing_rows if row["status"] == "CANCELLED")
        if active is not None:
            require_confirmed(active)
            travel_in, travel_out, snapshot = reservation_travel(selection, active)
            if (
                selected != tuple(active[field] for field in SELECTION_FIELDS)
                or (selection.travel_in_mode is not None and travel_in != active["travel_in_mode"])
                or (selection.travel_out_mode is not None and travel_out != active["travel_out_mode"])
                or (selection.travel_snapshot is not None and snapshot != json.loads(active["travel_snapshot"]))
                or (
                    "employee_snapshot" in selection.model_fields_set
                    and selection.employee_snapshot != json.loads(active["employee_snapshot"])
                )
                or (
                    "photo_consent" in selection.model_fields_set
                    and selection.photo_consent != active["photo_consent"]
                )
            ):
                raise HTTPException(409, "Reservation already exists")
            response.status_code = 200
        elif cancelled_count > MAX_CANCELLATIONS:
            raise HTTPException(409, CANCEL_LIMIT_DETAIL)
        else:
            travel_in, travel_out, snapshot = reservation_travel(selection)
            selected_ids = quota_ids(selected)
            quota_rows = await lock_quotas(connection, event_code, selected_ids)
            validate_selection(selected, quota_rows)
            await adjust_quotas(connection, event_code, release=set(), reserve=selected_ids)
            await adjust_serving_round_quotas(
                connection,
                event_code,
                release=set(),
                reserve=serving_round_keys(selected),
            )
            await connection.execute(
                """
                INSERT INTO reservations (
                    event_code, employee_gid, restaurant_id, food_set_id,
                    pickup_id, status, coupon_token,
                    serving_rounds_reserved, event_quotas_reserved,
                    travel_in_mode, travel_out_mode, travel_snapshot, employee_snapshot,
                    photo_consent
                )
                VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', $6, TRUE,
                        TRUE, $7, $8, $9, $10, $11)
                """,
                event_code, employee, *selected, str(uuid4()), travel_in, travel_out,
                json.dumps(snapshot), json.dumps(selection.employee_snapshot),
                selection.photo_consent,
            )
        return await read_reservation(connection, event_code, employee)


@router.put("/{id}", response_model=Reservation)
async def change_reservation(
    id: ReservationId, selection: EmployeeSelection, event_code: EventCode, employee: Employee,
    connection: Database,
):
    require_matching_gid(selection.employee_gid, employee)
    async with write_transaction(connection):
        existing = await lock_reservation(connection, event_code, employee, id)
        require_confirmed(existing)
        selected = selection.ids()
        old = tuple(existing[field] for field in SELECTION_FIELDS)
        travel_in, travel_out, snapshot = reservation_travel(selection, existing)
        photo_consent = (
            selection.photo_consent
            if "photo_consent" in selection.model_fields_set
            else existing["photo_consent"]
        )
        old_ids = quota_ids(old) if existing["event_quotas_reserved"] else set()
        new_ids = quota_ids(selected)
        quota_rows = await lock_quotas(connection, event_code, old_ids | new_ids)
        validate_selection(selected, quota_rows)
        if old != selected:
            await adjust_quotas(connection, event_code, release=old_ids - new_ids, reserve=new_ids - old_ids)
            old_serving_rounds = reserved_serving_round_keys(existing, old)
            new_serving_rounds = serving_round_keys(selected)
            await adjust_serving_round_quotas(
                connection,
                event_code,
                release=old_serving_rounds - new_serving_rounds,
                reserve=new_serving_rounds - old_serving_rounds,
            )
        if (
            old != selected
            or travel_in != existing["travel_in_mode"]
            or travel_out != existing["travel_out_mode"]
            or snapshot != json.loads(existing["travel_snapshot"])
            or photo_consent != existing["photo_consent"]
        ):
            await connection.execute(
                """
                UPDATE reservations
                SET restaurant_id = $2, food_set_id = $3, pickup_id = $4,
                    travel_in_mode = $5, travel_out_mode = $6, travel_snapshot = $7,
                    serving_rounds_reserved = serving_rounds_reserved OR $8,
                    event_quotas_reserved = event_quotas_reserved OR $8,
                    photo_consent = $9,
                    version = version + 1, updated_at = now()
                WHERE id = $1
                """,
                id, *selected, travel_in, travel_out, json.dumps(snapshot), old != selected,
                photo_consent,
            )
        return await read_reservation(connection, event_code, employee)


@router.delete("/{id}", status_code=204)
async def cancel_reservation(
    id: ReservationId, event_code: EventCode, employee_gid: EmployeeGidQuery,
    employee: Employee, connection: Database,
):
    require_matching_gid(employee_gid, employee)
    async with write_transaction(connection):
        await lock_employee_event(connection, event_code, employee)
        existing = await lock_reservation(connection, event_code, employee, id)
        if existing["status"] != "CANCELLED":
            require_confirmed(existing)
            has_cancelled = await connection.fetchval(
                """
                SELECT EXISTS (
                    SELECT 1 FROM reservations
                    WHERE event_code = $1 AND employee_gid = $2
                      AND status = 'CANCELLED' AND id <> $3
                )
                """,
                event_code, employee, id,
            )
            if has_cancelled:
                raise HTTPException(409, CANCEL_LIMIT_DETAIL)
            old_selection = tuple(existing[field] for field in SELECTION_FIELDS)
            ids = quota_ids(old_selection) if existing["event_quotas_reserved"] else set()
            await lock_quotas(connection, event_code, ids)
            await adjust_quotas(connection, event_code, release=ids, reserve=set())
            await adjust_serving_round_quotas(
                connection,
                event_code,
                release=reserved_serving_round_keys(existing, old_selection),
                reserve=set(),
            )
            await connection.execute(
                """
                UPDATE reservations
                SET status = 'CANCELLED', event_quotas_reserved = FALSE, serving_rounds_reserved = FALSE,
                    version = version + 1, updated_at = now()
                WHERE id = $1
                """,
                id,
            )
    return Response(status_code=204)


@coupon_router.post("/redeem", response_model=Reservation)
async def redeem_coupon(
    coupon: RedeemCoupon, event_code: EventCode, _employee: Employee, connection: Database,
):
    target_gid = coupon.employee_gid.lower()
    async with write_transaction(connection):
        existing = await connection.fetchrow(
            """
            SELECT id, employee_gid, status, redeemed_at,
                   restaurant_id, food_set_id, pickup_id,
                   snack_status, crispy_status, fun_status
            FROM reservations
            WHERE event_code = $1 AND LOWER(employee_gid) = $2 AND id = $3
            FOR UPDATE
            """,
            event_code, target_gid, coupon.id,
        )
        if existing is None:
            raise HTTPException(404, "Reservation not found")

        if isinstance(coupon, RedeemMainCoupon):
            require_confirmed(existing)
            if (
                existing["restaurant_id"] != coupon.restaurant.id
                or existing["food_set_id"] != coupon.food_set.id
                or existing["pickup_id"] != coupon.pickup.id
            ):
                raise HTTPException(409, "Reservation details do not match")
            await connection.execute(
                """
                UPDATE reservations
                SET redeemed_at = now(), version = version + 1, updated_at = now()
                WHERE id = $1
                """,
                existing["id"],
            )
        else:
            if existing["status"] == "DECLINED":
                raise HTTPException(409, "Reservation was declined")
            if existing["status"] != "CONFIRMED":
                raise HTTPException(409, "Reservation is cancelled")
            _, status_col, redeemed_col = EXTRA_COUPONS[coupon.coupon.type]
            current_status = existing[status_col]
            if current_status == "Y":
                raise HTTPException(409, "Coupon already redeemed")
            if current_status != "R":
                raise HTTPException(409, "Coupon is not open for redemption yet")
            await connection.execute(
                f"""
                UPDATE reservations
                SET {status_col} = 'Y', {redeemed_col} = now(),
                    version = version + 1, updated_at = now()
                WHERE id = $1
                """,
                existing["id"],
            )
        return await read_reservation(connection, event_code, existing["employee_gid"])
