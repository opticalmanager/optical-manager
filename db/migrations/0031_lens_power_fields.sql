-- Migration 0031: Add structured optical power columns (sphere, cylinder, axis, add_power) to lens_details
-- Strictly additive & nullable so all existing lens rows and queries remain 100% backwards-compatible.

ALTER TABLE "lens_details"
  ADD COLUMN IF NOT EXISTS "sphere" varchar(50),
  ADD COLUMN IF NOT EXISTS "cylinder" varchar(50),
  ADD COLUMN IF NOT EXISTS "axis" varchar(50),
  ADD COLUMN IF NOT EXISTS "add_power" varchar(50);
