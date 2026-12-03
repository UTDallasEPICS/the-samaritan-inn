-- CreateTable
CREATE TABLE "SalesforceShiftEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "salesforceEventId" TEXT NOT NULL,
    "workScheduleId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SalesforceShiftEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesforceShiftEvent_salesforceEventId_key" ON "SalesforceShiftEvent"("salesforceEventId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesforceShiftEvent_userId_dateKey_key" ON "SalesforceShiftEvent"("userId", "dateKey");
