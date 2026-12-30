ALTER TABLE "Payment"
  ADD COLUMN "reversedAt" TIMESTAMP(3),
  ADD COLUMN "reversedById" TEXT,
  ADD COLUMN "reversalReason" TEXT;
CREATE INDEX "Payment_organizationId_reversedAt_idx" ON "Payment"("organizationId","reversedAt");
