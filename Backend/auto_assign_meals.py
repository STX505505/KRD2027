"""Auto-assign default meals to employees who have no reservation.

Standalone: needs only `asyncpg` (already a Backend dependency). It does not import
anything from `app/`, so it works against the unmodified master code and database.

Prerequisite (once): apply migrations/011_travel_mode_unspecified.sql, which allows the
travel mode UNSPECIFIED. The script refuses to run without it.

Who:    rows in `employee` with NO reservation row for the event. Anyone who confirmed,
        declined or cancelled is left alone, so running it twice is safe.
Where:  shift_type PG -> C rounds (checked first). Otherwise team: C -> C rounds,
        OFFICE -> OFFICE rounds, A/B -> A/B rounds. Rounds per group are read from each
        PICKUP quota's metadata.allowed_employee_groups. Other/empty teams are skipped.
How:    shuffle people; per person try the group's rounds in random order and, in each,
        the food sets that still have room in random order. "Room" = set-in-round, set,
        restaurant and pickup counters all have space (same rules as POST /api/reservations).
What:   a normal CONFIRMED reservation + coupon token, travel_in/out_mode = UNSPECIFIED,
        employee_snapshot.auto_assigned = true. One transaction per person.

Usage (from Backend/):
    uv run python scripts/auto_assign_meals.py --event-code KRD2027            # dry run
    uv run python scripts/auto_assign_meals.py --event-code KRD2027 --apply    # writes
Connection: --database-url or the DATABASE_URL environment variable.
"""

import argparse
import asyncio
import csv
import json
import os
import random
import secrets
import sys
from collections import Counter
from datetime import datetime, timezone
from uuid import uuid4

import asyncpg

KNOWN_GROUPS = ("A", "B", "C", "OFFICE")
TEAM_GROUP_ALIASES = {"TEAM A": "A", "TEAM B": "B", "TEAM C": "C"}
PREGNANT_SHIFT, PREGNANT_GROUP = "PG", "C"
MAX_CONSECUTIVE_BUSY = 20
BUSY_ERRORS = (asyncpg.LockNotAvailableError, asyncpg.QueryCanceledError, asyncpg.DeadlockDetectedError)

PEOPLE_SQL = """
SELECT lower(e.gid) AS gid, e.team, e.shift_type
FROM employee AS e
WHERE NOT EXISTS (
    SELECT 1 FROM reservations AS r
    WHERE r.event_code = $1 AND lower(r.employee_gid) = lower(e.gid))
ORDER BY lower(e.gid)
"""
QUOTAS_SQL = """
SELECT id, quota_type, parent_id, name, total, reserved, is_active, metadata
FROM quotas WHERE event_code = $1 AND quota_type IN ('RESTAURANT', 'FOOD_SET', 'PICKUP')
"""
ROUNDS_SQL = """
SELECT quota_id, pickup_id, capacity, reserved
FROM serving_round_quotas WHERE event_code = $1 AND quota_type = 'FOOD_SET'
"""
TRAVEL_CHECK_SQL = """
SELECT bool_or(pg_get_constraintdef(c.oid) LIKE '%UNSPECIFIED%')
FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
WHERE t.relname = 'reservations' AND c.contype = 'c'
  AND pg_get_constraintdef(c.oid) LIKE '%travel_in_mode%' AND pg_get_constraintdef(c.oid) NOT LIKE '%status%'
"""
HAS_RESERVATION_SQL = """
SELECT EXISTS (SELECT 1 FROM reservations WHERE event_code = $1 AND lower(employee_gid) = $2)
"""
LOCK_QUOTAS_SQL = """
SELECT id, quota_type, parent_id, is_active FROM quotas
WHERE event_code = $1 AND id = ANY($2::bigint[]) ORDER BY id FOR NO KEY UPDATE
"""
INCREMENT_QUOTAS_SQL = """
UPDATE quotas SET reserved = reserved + 1
WHERE event_code = $1 AND id = ANY($2::bigint[]) AND is_active AND reserved < total
RETURNING id
"""
LOCK_ROUND_SQL = """
SELECT id FROM serving_round_quotas
WHERE event_code = $1 AND quota_id = $2 AND quota_type = 'FOOD_SET' AND pickup_id = $3
FOR NO KEY UPDATE
"""
INCREMENT_ROUND_SQL = """
UPDATE serving_round_quotas SET reserved = reserved + 1
WHERE event_code = $1 AND quota_id = $2 AND quota_type = 'FOOD_SET' AND pickup_id = $3
  AND reserved < capacity
RETURNING id
"""
INSERT_SQL = """
INSERT INTO reservations (
    event_code, employee_gid, restaurant_id, food_set_id, pickup_id, status, coupon_token,
    serving_rounds_reserved, event_quotas_reserved,
    travel_in_mode, travel_out_mode, travel_snapshot, employee_snapshot)
VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', $6, TRUE, TRUE,
        'UNSPECIFIED', 'UNSPECIFIED', '{}'::jsonb, $7)
"""


class NoRoom(Exception):
    """The database counters had no space (our in-memory view was stale)."""


# --------------------------------------------------------------------------- planning


def round_group(team, shift_type):
    """Return (group, skip_reason). PG is checked first; the team does not matter for PG."""
    if (shift_type or "").strip().upper() == PREGNANT_SHIFT:
        return PREGNANT_GROUP, None
    cleaned = (team or "").strip().upper()
    cleaned = TEAM_GROUP_ALIASES.get(cleaned, cleaned)
    if cleaned in KNOWN_GROUPS:
        return cleaned, None
    return None, f"unknown_team:{cleaned}" if cleaned else "no_team"


class Capacity:
    """In-memory copy of the counters used to choose where someone fits.

    The database stays the authority: every booking re-checks and locks the real counters.
    """

    def __init__(self, quota_rows, round_rows):
        self.quotas = {}
        self.pickups_by_group = {}
        for row in quota_rows:
            quota = dict(row)
            quota["total"] = quota["total"] or 0
            quota["reserved"] = quota["reserved"] or 0
            self.quotas[quota["id"]] = quota
            if quota["quota_type"] == "PICKUP" and quota["is_active"]:
                meta = quota["metadata"]
                meta = json.loads(meta) if isinstance(meta, str) else (meta or {})
                for group in meta.get("allowed_employee_groups") or []:
                    self.pickups_by_group.setdefault(str(group).upper(), []).append(quota["id"])
        self.rounds, self.sets_by_pickup = {}, {}
        for row in round_rows:
            self.rounds[(row["quota_id"], row["pickup_id"])] = [row["capacity"] or 0, row["reserved"] or 0]
            self.sets_by_pickup.setdefault(row["pickup_id"], []).append(row["quota_id"])
        for pickups in self.pickups_by_group.values():
            pickups.sort()

    def _chain(self, set_id, pickup_id):
        food_set, pickup = self.quotas.get(set_id), self.quotas.get(pickup_id)
        restaurant = self.quotas.get(food_set["parent_id"]) if food_set else None
        if not (food_set and pickup and restaurant):
            return None
        if food_set["quota_type"] != "FOOD_SET" or restaurant["quota_type"] != "RESTAURANT":
            return None
        return food_set, restaurant, pickup

    def has_room(self, set_id, pickup_id):
        slot, chain = self.rounds.get((set_id, pickup_id)), self._chain(set_id, pickup_id)
        if slot is None or chain is None or slot[0] - slot[1] < 1:
            return False
        return all(q["is_active"] and q["total"] - q["reserved"] >= 1 for q in chain)

    def take(self, set_id, pickup_id):
        for quota in self._chain(set_id, pickup_id) or ():
            quota["reserved"] += 1
        self.rounds[(set_id, pickup_id)][1] += 1

    def restaurant_of(self, set_id):
        return self.quotas[set_id]["parent_id"]

    def name(self, quota_id):
        return self.quotas[quota_id]["name"]


def candidates(capacity, group, rng, blocked):
    """Yield (restaurant_id, food_set_id, pickup_id): random round, then random set."""
    pickups = list(capacity.pickups_by_group.get(group, ()))
    rng.shuffle(pickups)
    for pickup_id in pickups:
        sets = [s for s in capacity.sets_by_pickup.get(pickup_id, ())
                if (s, pickup_id) not in blocked and capacity.has_room(s, pickup_id)]
        rng.shuffle(sets)
        for set_id in sets:
            yield capacity.restaurant_of(set_id), set_id, pickup_id


# ------------------------------------------------------------------------------ database


async def check_migration(connection):
    if not await connection.fetchval(TRAVEL_CHECK_SQL):
        raise SystemExit(
            "Travel mode UNSPECIFIED is not allowed yet. Apply "
            "migrations/011_travel_mode_unspecified.sql first, then run this again."
        )


async def load_state(connection, event):
    people, seen = [], set()
    for row in await connection.fetch(PEOPLE_SQL, event):
        if row["gid"] not in seen:
            seen.add(row["gid"])
            people.append(dict(row))
    capacity = Capacity(await connection.fetch(QUOTAS_SQL, event), await connection.fetch(ROUNDS_SQL, event))
    return people, capacity


async def book(connection, event, gid, restaurant_id, set_id, pickup_id, snapshot):
    """Reserve the counters and insert the reservation. Returns False if they already have one."""
    async with connection.transaction():
        await connection.execute("SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '5s'")
        # Same per-employee lock key as the API, so live registrations stay consistent.
        await connection.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", json.dumps((event, gid))
        )
        if await connection.fetchval(HAS_RESERVATION_SQL, event, gid):
            return False
        ids = sorted({restaurant_id, set_id, pickup_id})
        rows = {row["id"]: row for row in await connection.fetch(LOCK_QUOTAS_SQL, event, ids)}
        expected = ((restaurant_id, "RESTAURANT", None), (set_id, "FOOD_SET", restaurant_id), (pickup_id, "PICKUP", None))
        for quota_id, quota_type, parent in expected:
            row = rows.get(quota_id)
            if row is None or not row["is_active"] or row["quota_type"] != quota_type or row["parent_id"] != parent:
                raise NoRoom(f"invalid {quota_type} {quota_id}")
        if len(await connection.fetch(INCREMENT_QUOTAS_SQL, event, ids)) != len(ids):
            raise NoRoom("quota sold out")
        if await connection.fetchrow(LOCK_ROUND_SQL, event, set_id, pickup_id) is None:
            raise NoRoom("round not configured")
        if await connection.fetchrow(INCREMENT_ROUND_SQL, event, set_id, pickup_id) is None:
            raise NoRoom("round sold out")
        await connection.execute(
            INSERT_SQL, event, gid, restaurant_id, set_id, pickup_id, str(uuid4()), json.dumps(snapshot)
        )
        return True


# ----------------------------------------------------------------------------- the run


async def run_auto_assign(connection, event, admin, *, apply, seed=None, progress=None):
    """Plan (apply=False) or perform (apply=True) the assignment and return a report dict."""
    seed = seed or secrets.token_hex(8)
    rng = random.Random(seed)
    started = datetime.now(timezone.utc)
    lock_key = f"auto-assign:{event}"
    if apply:
        if not await connection.fetchval("SELECT pg_try_advisory_lock(hashtextextended($1::text, 0))", lock_key):
            raise SystemExit("Another auto-assign run is already in progress for this event.")
    try:
        people, capacity = await load_state(connection, event)
        rng.shuffle(people)
        assigned, skipped, blocked, busy_streak = [], [], set(), 0
        for index, person in enumerate(people, start=1):
            gid = person["gid"]
            info = {"gid": gid, "team": person["team"], "shift_type": person["shift_type"]}
            group, reason = round_group(person["team"], person["shift_type"])
            if group is None:
                skipped.append({**info, "reason": reason})
                continue
            reason = "no_capacity"
            for restaurant_id, set_id, pickup_id in candidates(capacity, group, rng, blocked):
                if apply:
                    snapshot = {"auto_assigned": True, "auto_assigned_at": started.isoformat(),
                                "auto_assigned_by": admin, "team": person["team"],
                                "shift_type": person["shift_type"]}
                    try:
                        if not await book(connection, event, gid, restaurant_id, set_id, pickup_id, snapshot):
                            reason = "already_has_reservation"
                            break
                    except NoRoom:
                        blocked.add((set_id, pickup_id))  # our view was stale; try another option
                        continue
                    except BUSY_ERRORS:
                        reason = "busy"
                        break
                capacity.take(set_id, pickup_id)
                assigned.append({**info, "restaurant_id": restaurant_id, "food_set_id": set_id, "pickup_id": pickup_id})
                reason = None
                break
            if reason is not None:
                skipped.append({**info, "reason": reason})
            busy_streak = busy_streak + 1 if reason == "busy" else 0
            if busy_streak >= MAX_CONSECUTIVE_BUSY:
                raise SystemExit(f"Stopped after {MAX_CONSECUTIVE_BUSY} lock timeouts in a row; run again later.")
            if progress:
                progress(index, len(people))
    finally:
        if apply:
            await connection.execute("SELECT pg_advisory_unlock(hashtextextended($1::text, 0))", lock_key)
    return {
        "event_code": event, "applied": apply, "seed": seed, "run_by": admin,
        "started_at": started.isoformat(), "finished_at": datetime.now(timezone.utc).isoformat(),
        "people": len(people), "assigned": len(assigned), "skipped": len(skipped),
        "skipped_by_reason": dict(Counter(item["reason"].split(":")[0] for item in skipped)),
        "assigned_by_pickup": dict(Counter(capacity.name(i["pickup_id"]) for i in assigned)),
        "assigned_by_restaurant": dict(Counter(capacity.name(i["restaurant_id"]) for i in assigned)),
        "skipped_people": skipped,
    }


# -------------------------------------------------------------------------------- CLI


def print_report(report):
    verb = "Assigned" if report["applied"] else "Would assign"
    print(f"\nEvent {report['event_code']} | seed {report['seed']} | "
          f"{'APPLIED' if report['applied'] else 'DRY RUN (nothing written)'}")
    print(f"People without a reservation: {report['people']}")
    print(f"{verb}: {report['assigned']}    Skipped: {report['skipped']}")
    for label, key in (("By pickup round", "assigned_by_pickup"), ("By restaurant", "assigned_by_restaurant"),
                       ("Skipped by reason", "skipped_by_reason")):
        if report[key]:
            print(f"{label}: " + ", ".join(f"{k}={v}" for k, v in sorted(report[key].items())))


def write_csv(path, report):
    with open(path, "w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["gid", "team", "shift_type", "reason"])
        writer.writeheader()
        writer.writerows(report["skipped_people"])
    print(f"Skipped people written to {path}")


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Auto-assign default meals to employees with no reservation.")
    parser.add_argument("--event-code", required=True)
    parser.add_argument("--database-url", default=os.getenv("DATABASE_URL"), help="default: $DATABASE_URL")
    parser.add_argument("--apply", action="store_true", help="write reservations (default is a dry run)")
    parser.add_argument("--yes", action="store_true", help="skip the confirmation prompt with --apply")
    parser.add_argument("--seed", help="repeat a previous random order")
    parser.add_argument("--admin", default=os.getenv("USERNAME") or os.getenv("USER") or "script",
                        help="name recorded in employee_snapshot.auto_assigned_by")
    parser.add_argument("--skipped-csv", help="write the skipped people to this CSV file")
    return parser.parse_args(argv)


async def main(argv=None):
    args = parse_args(argv)
    if not args.database_url:
        raise SystemExit("Set DATABASE_URL or pass --database-url.")
    connection = await asyncpg.connect(args.database_url, command_timeout=30)
    try:
        await check_migration(connection)
        preview = await run_auto_assign(connection, args.event_code, args.admin, apply=False, seed=args.seed)
        print_report(preview)
        report = preview
        if args.apply:
            if not args.yes:
                answer = input(f"\nWrite {preview['assigned']} reservations for {args.event_code}? Type 'yes': ")
                if answer.strip().lower() != "yes":
                    raise SystemExit("Cancelled. Nothing was written.")
            report = await run_auto_assign(
                connection, args.event_code, args.admin, apply=True, seed=preview["seed"],
                progress=lambda done, total: print(f"\r{done}/{total}", end="", flush=True) if done % 200 == 0 or done == total else None,
            )
            print()
            print_report(report)
        if args.skipped_csv:
            write_csv(args.skipped_csv, report)
    finally:
        await connection.close()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
