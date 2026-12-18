# iCare API

## Internal monitoring dashboard

`/dashboard` is enabled by default. Set `DASHBOARD_ENABLED=0` and restart the
app to disable it. The dashboard does not implement its own sign-in. On public
deployments, disable it or use an authenticated reverse proxy that restricts
`/dashboard` and all `/dashboard/*` paths to operators. Jinja2 renders it
server-side, and the bundled HTMX asset refreshes sections without a CDN.

- **Daily API traffic:** The last seven UTC calendar days, summed from existing
  hourly Redis counters for `APP_NAME` and only hosts `10.7.120.100` through
  `10.7.120.119` (inclusive). Click a date to see its route breakdown. Today is
  partial; the oldest day can also be partial because hourly keys expire seven
  days after their last write. Counts
  include only writes that have reached Redis, not in-memory pending counts.
- **Reservation quotas:** Current PostgreSQL capacity, reserved, and remaining
  counts for `RD2027`, grouped by quota type. Filter by status or refresh this
  section independently. It does not use the traffic date or store historical quotas.

Set `REQUEST_COUNTER_HOST` on each replica to its own IP (for example,
`10.7.120.100`) if its system hostname isn't already that IP. This is the
`host:` field in the Redis key, not `LOG_REDIS_HOST`. Restart after setting it.
For testing on `KORLWH000847`, set `REQUEST_COUNTER_HOST=KORLWH000847` if the
system hostname differs. When that is the request counter's host, the dashboard
also includes traffic recorded under `KORLWH000847`.

## Event catalog

Set `DATABASE_URL` to a PostgreSQL connection string for a role with `SELECT`
access to the catalog and `employee` tables. Without it, the catalog and
database-backed authentication routes return `503`; health does not depend on
PostgreSQL. The catalog routes do not require authentication.

| Endpoint | Response |
| --- | --- |
| `GET /api/quotas?event_code=EVENT[&name=NAME]` | All quota types, including inactive rows, optionally filtered by name and ordered by `id`. |
| `GET /api/serving-round-quotas?event_code=EVENT[&pickup_id=ID][&parent_id=ID]` | Serving-round quotas with linked quota details, optionally filtered by pickup ID and linked quota parent ID, ordered by `id`. |
| `GET /api/restaurants?event_code=EVENT` | Active `RESTAURANT` quotas, including sold-out restaurants, ordered by `id`. |
| `GET /api/restaurants/{id}/menu?event_code=EVENT` | Menu items ordered by `id`. Returns `[]` for a restaurant with no items, or `404` if the ID does not identify an active restaurant in the event. |

The quota and restaurant lists expose `id`, `name`, `total`, `reserved`,
`remaining` (`total - reserved`), and `is_active`. The quota list also exposes
`quota_type` and `metadata` (JSON, or `null` if unset). A database `NULL` in
`total` is returned as `0`, and `remaining`
is calculated from that value. Availability is a snapshot, not a reservation.

The optional `name` parameter matches a case-insensitive substring of the quota
name. Surrounding whitespace is trimmed, blank names return `422`, and `%` and
`_` are matched literally. No matches return `[]`.

Serving-round quotas use a separate table and response shape. The endpoint
returns `id`, `quota_id`, `quota_type`, `pickup_id`, `pickup_type`, `capacity`,
`reserved`, `remaining` (`capacity - reserved`), `is_provisional`, `metadata`,
`quota`, and `pool_members`. The nested `quota` has the same fields as an entry in `/api/quotas`,
including the overall quota counts. It is `null` if `quota_id` has no match
in the same event. Top-level availability counts are for the serving round.
For a `CAPACITY_POOL` row, `pool_members` lists same-event quotas whose
`capacity_pool_id` matches the row's `quota_id`. Each member includes `id`,
`name`, and `parent_id`, ordered by `id`. Members share the row's capacity.
Other rows return `pool_members: []`.
The optional `pickup_id` and `parent_id` query parameters accept positive
integers. `parent_id` matches the linked quota's parent or any pool member's
parent, and only members with that parent are listed. When both filters are
supplied, rows must match both. The endpoint returns `[]` when there are no
matching rows.
The query expects `serving_round_quotas` to provide `id` (`bigint`),
`event_code` (`text`), `quota_id` (`bigint`), `quota_type` (`text`),
`pickup_id` (`bigint` or `NULL`), `pickup_type` (`text` or `NULL`),
`capacity` and `reserved` (integers), `is_provisional` (boolean), and
`metadata` (JSON/JSONB). It calculates `remaining` in the query; that field
does not need to exist in the table.

The API expects `quotas` to have a positive integer primary key `id`, text
`event_code`, `name` and `quota_type`, integer `reserved`, boolean `is_active`,
and nullable integer `capacity_pool_id`. Both quota endpoints also require a
JSON/JSONB `metadata` column on `quotas`. Apply `migrations/007_quota_metadata.sql` before
deploying this API version if the column does not exist. Reservation writes use
`capacity_pool_id` to find the shared `CAPACITY_POOL` quota for the event and
the selected serving round. No menu schema was provided;
the menu route assumes `restaurant_menu_items` has an integer primary key `id`,
a non-null foreign key `restaurant_quota_id` referencing `quotas.id`, and a
non-null text `name`. It returns `id` and `name` for each item. Provision that
table or adapt the query in `app/catalog.py` to the deployed menu schema.

Run the tests with `uv run python -m unittest discover -s tests`.

## Integration test authentication

The fake login route is disabled by default (`404`). In an isolated test
deployment, set `ICARE_TEST_AUTH_ENABLED=1` and `ICARE_TEST_SESSION_SECRET` to a
separate cryptographically random secret (at least 32 bytes), then restart
the app. Use the same test secret on every test worker and replica. Without
it, valid test credentials return `503`. Do not enable this feature in
production or expose it publicly: the credentials are predictable.

Send `POST /api/authenticate-test` with JSON such as
`{"username":"TY00001","password":"TY00001"}`. Usernames must be uppercase `TY`
followed by five ASCII digits, from `TY00000` through `TY20000` inclusive. The
password must exactly match the username. Invalid credentials return `401`.
A successful request returns the synthetic `ICARE-TESTER` profile (`gid`, `team`,
`shift_type`) and a signed `test-v1` access token valid for one hour, without
querying the `employee` table.
To call reservations in the test deployment, send `Authorization: Bearer
<access_token>` and the matching `employee_gid` as usual. The API rejects test
tokens when test authentication is disabled.

Use the tester CLI to print the full response, including the token:

```sh
uv run python client-tester.py --username TY00001
```

The password defaults to the username. Use `--password WRONG` to test rejection
or `--url https://test.example.com/api/authenticate-test` to target another
test deployment. The CLI exits with a nonzero status on failure.

## Subcontractor login

`POST /api/authenticate` can optionally authenticate the configured synthetic
subcontractor IDs without querying the `employee` table. Enable this with
`ALLOW_SUBCONTRACTOR_LOGIN=1`; it is disabled by default. The accepted IDs are
`A001`–`A010`, `B001`–`B010`, and `C001`–`C010`, and the password must exactly
match the username. Profiles use `TEAM A` for A IDs, `TEAM B` for B IDs, and
`TEAM C` for C IDs, with `shift_type` set to `PG` for `009`–`010` and `NA` for
`001`–`008`. A successful login receives the standard signed
employee token when `RESERVATION_SESSION_SECRET` is configured. These
predictable credentials are not suitable for public or production deployments;
enable them only in a trusted environment. Invalid passwords for supported IDs
are rejected without falling back to the `employee` table.

## Employee reservations

1. Apply `migrations/001_reservations.sql` with a migration role to a catalog
   database **without** a `reservations` table, then apply
   `migrations/002_reservation_serving_rounds.sql` through
   `migrations/006_reservation_employee_snapshot.sql` in order. If the
   event database already has a `reservations` table with the `KRD2027`
   schema, start at `002`. Restart the API after migrating so it opens fresh
   database connections. `005` treats imported UUID reservations without API
   tracking as uncounted; reconcile tracking before rollout if another writer
   has already counted those rows.
   Grant the API role `SELECT, UPDATE` on `quotas` and `serving_round_quotas`,
   `SELECT, INSERT, UPDATE` on `reservations`, and access to its identity sequence.
2. Populate `quotas.parent_id`: `MAIN`, `SIDE`, and `DESSERT` must point to their
   restaurant quota in the same event. `RESTAURANT` and `PICKUP` are
   event-level and must have a null parent. Confirm that this matches your
   catalog before launch.
3. Set `RESERVATION_SESSION_SECRET` to the same cryptographically random secret
   (at least 32 bytes) on every worker and replica. Use HTTPS. Successful
   `POST /api/authenticate` now also returns an `access_token` valid for one hour
   when the secret is configured. Send `Authorization: Bearer <access_token>`
   on reservation requests. Rotating the secret invalidates existing tokens.

All routes require `?event_code=EVENT`. `POST` and `PUT` take `restaurant_id`,
`main_id`, `side_id`, `dessert_id`, and `pickup_id` as positive integer IDs.
`travel_in_mode` and `travel_out_mode` can each be `SELF`, `PRIVATE_CAR`,
`MOTORCYCLE_OR_BICYCLE`, `CARPOOL`, `COMPANY_BUS`, `WALKING`, or `NOT_TRAVELING`. On create, omitted
modes default to `SELF`.
For `KRD2027`, send bus details as `travel_snapshot` with `inbound` and/or
`outbound` objects containing `routeCode`, `stopCode`, and `tripCode`. The
matching direction must be `COMPANY_BUS`. These codes are stored as a
snapshot without reserving bus capacity. On update, omitted travel fields
are preserved. Changing a direction away from `COMPANY_BUS` clears the bus
details for that direction; send `{}` to clear the whole snapshot.
All four routes require `employee_gid`: pass it in the JSON body for `POST`
and `PUT`, or as a query parameter for `GET` and `DELETE`. It must match the
bearer token's employee case-insensitively; a mismatch returns `403`.
`POST` also accepts an optional `employee_snapshot` JSON object, for example
`{"shift":"A","is_mock":false}`. It defaults to `{}`, is returned with the
reservation, and is preserved when the reservation is edited. It does not
determine employee identity or permissions.

| Method and path | Behavior |
| --- | --- |
| `GET /api/reservations` | `200` with named selections, travel, version, timestamps, and status. Existing declined rows have null selections and travel modes. `404` if none. |
| `POST /api/reservations` | `201` with the reservation and coupon token; `200` for an identical confirmed booking. A different booking or a booking after cancellation returns `409`. |
| `PUT /api/reservations/{id}` | `200` with replaced selections. Concurrent edits are serialized; the last successful edit wins. |
| `DELETE /api/reservations/{id}` | `204` after cancellation, including repeat cancellations by the owner. A redeemed booking cannot be cancelled. |
| `GET /api/reservations/me/coupon` | `200` with the employee's coupon and redemption status; `404` when no coupon exists. Pass `employee_gid` in the query. |
| `POST /api/coupons/redeem` | `200` with the updated reservation. Accepts the main meal QR payload (`id`, `employee_gid`, `restaurant`, `food_set`, `pickup`) or an extra coupon payload (`id`, `employee_gid`, `coupon: {type, code}` for `fill`/`117`, `crisp`/`118`, or `game`/`119`). |

An unknown or non-owned reservation ID returns `404`, sold-out quotas or
non-editable reservations return `409`, and invalid selections return `422`.
The API validates and stores the selected item IDs. For each main, side, or
dessert with `capacity_pool_id`, both the event quota and the serving-round
quota for the chosen pickup use that shared pool. Without `capacity_pool_id`,
both use the item's own ID. A reservation uses each shared pool once.
All counter changes and the reservation write commit together.
Redemption leaves counters unchanged.
Other writers that update multiple quotas must lock in ID order.

`GET /api/reservations/me/coupon` requires the owner's bearer token and
`event_code` query parameter, returning `reservation_id`, `employee_gid`,
`coupon_token`, `status`, and `redeemed_at` (`null` before redemption).
`POST /api/coupons/redeem` accepts any valid bearer token (e.g. a scanner
account) with `event_code` and returns the updated reservation (`404` if not
found, `409` if cancelled, declined, mismatched, not yet released, or already
redeemed).

### Reservation CLI

Run `uv run python client.py --username YOUR_GID` to log in and print the full
JSON response, including `access_token` and `token_type` when the backend has
`RESERVATION_SESSION_SECRET` configured. The reservation commands prompt you
to paste that token without echoing it, or read it from `ICARE_ACCESS_TOKEN`
if set.

```sh
uv run python client.py --reservation --event-code EVENT --employee-gid YOUR_GID
uv run python client.py --create-reservation --event-code EVENT
uv run python client.py --create-reservation --event-code EVENT --employee-gid YOUR_GID --restaurant-id 1 --main-id 2 --side-id 3 --dessert-id 4 --pickup-id 5
uv run python client.py --change-reservation 42 --event-code EVENT --employee-gid YOUR_GID --restaurant-id 1 --main-id 2 --side-id 3 --dessert-id 4 --pickup-id 5 --travel-out-mode CARPOOL
uv run python client.py --cancel-reservation 42 --event-code EVENT --employee-gid YOUR_GID
```

With no selection, travel, or snapshot flags, `--create-reservation` reads
`input.json` from the current directory. Put the POST request body there,
including `employee_gid` and the five selection IDs. Keep `--event-code` on
the command line.

Use the reservation `id` returned by create or get in place of `42`. Use
`--travel-in-mode`, `--travel-out-mode`, and `--travel-snapshot` (a JSON
object) for directional travel details. Use `--employee-snapshot` to send a
JSON object when creating a booking.

### Burst settings

`DATABASE_POOL_MAX_SIZE` defaults to 10 **per process**.
`RESERVATION_IN_FLIGHT_LIMIT` caps work admitted per process (default: three
times the pool size). Excess requests and database timeouts return `503` with
`Retry-After`; clients should retry with backoff and jitter. Budget the sum of
pool sizes across all processes below the PostgreSQL session limit. Validate
latency and lock waits for both typical and single-hot-quota scenarios before
launch; the pool settings do not guarantee a 10,000-request latency target.

Set `RESERVATION_TEST_DATABASE_URL` to a disposable PostgreSQL database whose
role can create schemas to run the reservation integration tests. They create
and remove their own schema and are skipped when the variable is unset.
