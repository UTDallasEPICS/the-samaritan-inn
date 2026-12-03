-- AlterTable
ALTER TABLE "User" ADD COLUMN "salesforceContactId" TEXT;
ALTER TABLE "User" ADD COLUMN "salesforceEmail" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_salesforceContactId_key" ON "User"("salesforceContactId");
