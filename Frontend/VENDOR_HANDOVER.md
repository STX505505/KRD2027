# Vendor Portal — Handover

Scope: `Frontend/src-new/vendor/` (opened at `#/vendor`) and how it lines up with the employee web app and the Backend.
Event code used everywhere: `KRD2027`. Vendors: Rising Together (restaurant id 1), Beyond Zettabyte (restaurant id 2).

## 1. What the vendor portal does

A shared-device staff tool for food counters. Staff sign in, scan an employee's coupon QR, and the system marks the coupon redeemed.

| Screen | File | Purpose | Data source |
|---|---|---|---|
| Login | `pages/VLogin.tsx` | Sign in as vendor (C001 / C002) | **Real** `POST /api/authenticate` |
| Home | `pages/VHome.tsx` | Redeemed vs reserved, current pickup round, "prep this round" list, scan button | **Mock** |
| Scan | `pages/VScan.tsx` | Camera QR scan (`BarcodeDetector`) or paste payload manually | **Real** `POST /api/coupons/redeem` |
| Result | `pages/VResult.tsx` | OK / already redeemed / not ready / invalid / offline / re-login | Result of the scan |
| Menu stats | `pages/VMenuStats.tsx` | Per-menu-item reserved / quota / redeemed, low and sold-out flags | **Mock** |
| Search by code | `pages/VSearch.tsx` | Look up a coupon by `KRD-0001` code and redeem manually | **Mock, and unreachable** (not in `SCREENS` in `VendorApp.tsx`) |

State is in memory only (`VendorContext.tsx`): refresh the page and the session is gone. This is deliberate (shared device).
Language TH/EN via `useVT()` + `vendorStrings.ts`. Styles: `styles/vendor.css`.

## 2. Status at a glance

### Connected to real APIs (2 calls)
1. `POST /api/authenticate` — `vendorApi.ts › vendorLogin`
2. `POST /api/coupons/redeem?event_code=KRD2027` — `vendorApi.ts › redeemCoupon` (used only by `VScan`)

### Still mock (everything else)
- `vendorMockApi.ts`: `getOverview` (Home), `getMenuStats` (Menu stats), `lookupCoupon` / `scanCoupon` / `currentSlotId` (Search)
- `vendorConfig.ts`: `useMock: true` is **not read by anything**. It is a dead flag. Pages import the mock module directly.
- `pointName: 'จุดแจก 1'` — hardcoded distribution-point name, not used by the real scan path.
- `VENDOR_SEEDS` (`data/menu.ts`) — logos/names are fine, but its menu lists (`r-m1`, `z-s1` ...) are mock and do not exist in the DB.

## 3. How a scan works end to end (real path)

1. Employee app builds the QR in `data/couponRows.ts › couponQrPayload` (main coupon) or `data/couponTypes.ts › couponTypeQrPayload` (extra coupons).
2. `VScan` reads the QR text, `parsePayload` validates shape, then POSTs the JSON unchanged with the vendor's bearer token.
3. Backend `app/reservations.py › redeem_coupon` locks the reservation row and updates it.
4. `redeemCoupon` maps HTTP status to a `ScanCode`, `VResult` shows it.
5. Employee app (`pages/MyCoupon.tsx`) re-fetches `GET /api/reservations` when the tab regains focus and shows the coupon as used.

Payloads (both sides agree on these fields; the backend uses `extra="forbid"`, so **any extra key in the QR gives 422**):
```jsonc
// main meal coupon
{ "id": 123, "employee_gid": "505505",
  "restaurant": {"id": 1, "name": "..."}, "food_set": {"id": 15, "name": "..."}, "pickup": {"id": 31, "name": "12:30-13:30"} }
// extra coupon
{ "id": 123, "employee_gid": "505505", "coupon": {"type": "fill|crisp|game", "code": "117|118|119"} }
```
Backend redeem rules: main → reservation must be CONFIRMED and not redeemed, and restaurant/food_set/pickup **ids** must equal the stored ones (names are ignored). Extra → status column must be `R` (set to `Y`); `NULL` means not released yet. Extra coupons are released by admin via `POST /admin/api/coupons/release` (column `snack_status`, `crispy_status`, `fun_status`).

Status mapping in `redeemCoupon`: 200 OK · 401 AUTH_REQUIRED · 404/422 INVALID · 409 with "redeemed" in detail → ALREADY_REDEEMED · other 409 → NOT_READY · network/other → OFFLINE.

## 4. Aligned with the main web app (works together)

- QR payload shape, field names and extra-coupon codes (117/118/119) match between `couponQrPayload`, `couponTypeQrPayload`, `vendorApi.parsePayload` and Backend `RedeemMainCoupon` / `RedeemExtraCoupon`.
- Restaurant ids 1 = rising, 2 = zettabyte are the same on both sides.
- After a scan the employee side reflects it (status `REDEEMED`, `redeemed_at`, `snack/crispy/fun_status` = `Y`) via `GET /api/reservations`.
- `NOT_READY` for extra coupons lines up with the admin release flow (`NULL` → `R` → `Y`).
- Same Language and Theme providers, same `/api` proxy (the `location /api/` catch-all in `nginx.conf.template` and `/api` in `vite.config.ts` already cover `/api/coupons/redeem`).

## 5. Conflicts and gaps (read before changing anything)

### A. Backend does not tie a redeem to a vendor (security / correctness)
`redeem_coupon` takes `_employee` and **ignores it**. Any valid bearer token (any employee) can redeem any coupon, and the restaurant of the coupon is never compared with the restaurant of the person scanning. So Rising staff can redeem a Zettabyte coupon and nothing stops it. `WRONG_VENDOR` exists in the UI but is never produced by the real path. Needs a backend rule (e.g. vendor GIDs mapped to a restaurant id) plus a `WRONG_VENDOR` response the frontend can recognise.

### B. Vendor accounts are the synthetic subcontractor logins
`C001` / `C002` match the subcontractor pattern in `app/auth.py › _subcontractor_profile` (`[ABC]0(01–10)`), so with `ALLOW_SUBCONTRACTOR_LOGIN=1` the password is **equal to the username** and the profile is "TEAM C". They are also valid employee accounts, i.e. a vendor token is a normal employee token. The vendor↔restaurant mapping (`VENDOR_ACCOUNTS` in `vendorApi.ts`) is hardcoded in the browser. If the flag is off, login falls through to the `employee` table.

### C. Error mapping is wrong for cancelled reservations
Backend returns `409 "Reservation is cancelled or redeemed"` for a cancelled main coupon. It contains the word "redeemed", so the UI shows **ALREADY_REDEEMED** for a cancelled coupon. Other 409s (declined, details mismatch, cancelled extra coupon) fall into NOT_READY, which also hides the real reason. The frontend should not match on English text; ask backend for a stable error code.

### D. Token lifetime 1 hour
Tokens expire after 3600 s (`app/session.py`). Mid-shift the next scan returns 401 → `AUTH_REQUIRED` → staff must log in again, and a page refresh also logs out. There is no refresh token. Decide if the lifetime or flow needs to change for event day.

### E. No audit trail / distribution point
The DB records only `redeemed_at` (and `*_redeemed_at` for extras). There is no column for who or which point redeemed. So "redeemed at point X" (`pointName`, `redeemedPoint`, `rUsedSub` text) cannot be real until backend adds it.

### F. Pickup round is not enforced anywhere
Neither backend nor frontend rejects a coupon scanned outside its pickup round. `WRONG_SLOT` is mock-only. Also the vendor mock uses `PICKUP_SLOTS` ids in `data/schedule.ts` (`AB-1`, `C-2` ...) and legacy ids, while the real pickup is a quota id (e.g. 31) with a time string as name. The two are not mapped.

### G. Menu model mismatch (blocks Home prep list and Menu stats)
The mock thinks in menu items by course (main / side / dessert, ids `r-m1` ...). The real data is **food sets** (`quotas.quota_type = FOOD_SET`, e.g. A1..F2 for BEYOND, G1..L2 for RISING) whose `metadata` has `main`, `side`, `dessert` text, with capacity per pickup round in `serving_round_quotas`. Per-item "reserved / redeemed" would have to be derived from food sets (or shown per food set). `VMenuStats` and `types.ts › MenuStat / VendorOverview` need redesign for this. `VMenuStats` also divides by `m.quota` with no zero check. `menuName.ts` looks names up in the mock seeds, so it returns the raw id for real data.

### H. No vendor-readable aggregate endpoint
Reserved / redeemed counts exist only behind admin auth (`/admin/api/summary`, `/admin/api/reservations`, gated by `ICARE_ADMIN_GIDS`). `/api/quotas` and `/api/serving-round-quotas` give capacity and reserved, but **no redeemed counts and no per-restaurant filtered redeemed list**. Home and Menu stats need a new backend endpoint (or vendor accounts added to an allowed list).

### I. Dead / duplicated code in the result screen
`VResult` carries two models: the old mock `CouponView` (`r.coupon`, `items`, `maskedGid`, WRONG_VENDOR/SLOT branches) and the real `payload` branch. The real scan never sets `coupon`, so the old branches are dead for production. `ScanCode` `WRONG_VENDOR` / `WRONG_SLOT` also only come from the mock.

### J. Smaller items
- `VSearch` is orphaned (not routed, no link) and its code format (`KRD-0001`) does not exist in the real system. Real equivalent would be "look up by employee GID" through a new vendor-safe endpoint.
- "Report mistake" button on `VResult` is permanently disabled ("pending confirmation"). Backend has no un-redeem API.
- For extra coupons `redeemCoupon` shows `result.redeemed_at ?? now`; backend's `redeemed_at` is the **main** coupon's timestamp, so the shown time is the client clock for extras (use `snack/crispy/fun_redeemed_at`).
- Comment in `couponTypes.ts` says the extra-coupon QR is "MOCK", but the backend accepts it. Comment is stale.
- `BarcodeDetector` is Chrome/Android only. iOS Safari falls back to pasting the payload text. A JS QR decoder would be needed for iPhones.
- `VScan` recursion (`requestAnimationFrame` loop) stops after one successful scan; the camera stream is stopped only on unmount.
- No offline queue: OFFLINE just asks the user to retry.
- `Frontend/README.md` still says "mock data" and is outdated.

## 6. Suggested next steps for whoever takes over

1. **Decide the vendor identity model with backend** (fixes A, B, E): vendor GID → restaurant id on the server, check on redeem, return `WRONG_VENDOR`, store `redeemed_by` and point.
2. **Replace error-text matching with error codes** (C): backend returns e.g. `{"code": "ALREADY_REDEEMED" | "CANCELLED" | "DECLINED" | "MISMATCH" | "NOT_OPEN"}`; update `redeemCoupon` and `VResult`.
3. **Add a vendor stats endpoint** (H, G): per restaurant, per food set (and per pickup round): reserved, redeemed. Then rebuild `getOverview` and `getMenuStats` to use it and drop `vendorMockApi.ts`.
4. **Decide the round rule** (F): enforce on server, or warn only on client, and map real pickup quota ids to round times.
5. **Clean up**: delete or rebuild `VSearch`, remove the `useMock` flag and dead `CouponView` branches, fix the zero-division, refresh the README.
6. Test on the real device mix (iOS camera, token expiry mid-shift, double scan race: the backend uses `FOR UPDATE`, so a second scan returns 409).

## 7. File map

```
Frontend/src-new/vendor/
  VendorApp.tsx        router (login guard)           VendorContext.tsx   in-memory session + screen stack
  VendorShell.tsx      page frame, slotLabel()        ConfirmSheet.tsx    confirm dialog (used by VSearch only)
  vendorApi.ts         REAL: login + redeem           vendorMockApi.ts    MOCK: overview, menu stats, code search
  vendorConfig.ts      pointName, lowThreshold (useMock unused)
  pickupSlots.ts       mock-now helpers               menuName.ts         id -> name from mock seeds, fmtTime
  types.ts             ScanCode, payload, mock views  vendorStrings.ts    TH/EN copy       useVT.ts
  pages/               VLogin VHome VScan VResult VSearch(orphan) VMenuStats
Related outside the folder:
  data/couponRows.ts (main QR payload) · data/couponTypes.ts (extra QR payload) · pages/MyCoupon.tsx (employee reflects redemption)
  Backend/app/reservations.py (redeem_coupon) · Backend/app/auth.py (login) · Backend/app/session.py (token) · Backend/app/admin.py (coupon release, aggregates)
```
