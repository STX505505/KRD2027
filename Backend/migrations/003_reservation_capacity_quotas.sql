-- Keep the quota IDs actually charged for main, side, and dessert, in that order.
-- NULL identifies earlier bookings that charged the original event quotas.
ALTER TABLE reservations
    ADD COLUMN IF NOT EXISTS food_capacity_quota_ids bigint[];
