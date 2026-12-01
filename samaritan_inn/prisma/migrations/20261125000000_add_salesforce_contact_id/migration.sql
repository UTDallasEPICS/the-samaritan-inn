ALTER TABLE "User" ADD COLUMN "salesforceContactId" TEXT;

CREATE UNIQUE INDEX "User_salesforceContactId_key" ON "User"("salesforceContactId");
