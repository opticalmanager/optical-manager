-- Add structured clinical metadata (Contact Lens BC/DIA/KRDV/KRDH, Spectacles Prism/Base, raw anomalies)
ALTER TABLE "prescriptions"
ADD COLUMN IF NOT EXISTS "clinical_meta" jsonb;
