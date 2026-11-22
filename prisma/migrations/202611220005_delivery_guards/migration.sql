ALTER TABLE "EmailOutbox" ADD COLUMN "leasedUntil" TIMESTAMP(3), ADD COLUMN "retryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "Incident_one_active_per_rule" ON "Incident" ("ruleId") WHERE "ruleId" IS NOT NULL AND state <> 'RESOLVED';
ALTER TABLE "Telemetry" ADD CONSTRAINT "Telemetry_status_valid" CHECK (status BETWEEN 100 AND 599), ADD CONSTRAINT "Telemetry_duration_valid" CHECK ("durationMs" >= 0 AND "durationMs" <= 300000);
