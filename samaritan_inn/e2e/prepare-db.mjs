// Rebuilds prisma/e2e.db from scratch before every test run: applies every
// migration, then adds the demo accounts plus a few fixtures the tests rely on.
// Refuses to run against any database other than e2e.db.
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

if (process.env.DATABASE_URL !== 'file:./e2e.db') {
  console.error(`prepare-db: refusing to run with DATABASE_URL=${process.env.DATABASE_URL}`);
  process.exit(1);
}

for (const f of ['prisma/e2e.db', 'prisma/e2e.db-journal']) rmSync(f, { force: true });
execSync('npx prisma migrate deploy', { stdio: 'ignore' });
execSync('node prisma/seed.js', { stdio: 'ignore' });

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const prisma = new PrismaClient();

const extraUsers = [
  { email: 'lead1@example.com', name: 'Lee Lead', role: 'lead_lifecoach', password: 'lead123' },
  { email: 'resident3@example.com', name: 'Sam Rivera', role: 'resident', password: 'resident123' },
];
for (const { password, ...u } of extraUsers) {
  await prisma.user.create({ data: { ...u, password: await bcrypt.hash(password, 10) } });
}

const cw1 = await prisma.user.findUniqueOrThrow({ where: { email: 'caseworker1@example.com' } });
await prisma.caseworker.create({
  data: {
    name: 'Case Worker 1',
    email: 'caseworker1@example.com',
    title: 'Empowerment Coach',
    phone: '(214) 555-0101',
    room: 'B-101',
    availability: 'Mon-Fri 9am-5pm',
    bookingUrl: 'https://outlook.office.com/book/CaseWorker1@saminn.org/',
    userId: cw1.id,
  },
});
await prisma.caseworker.create({
  data: { name: 'Jordan Rivers', email: 'jordan.rivers@example.com', title: 'Senior Coach', room: 'C-12' },
});
await prisma.appSetting.create({
  data: { key: 'classes.calendlyUrl', value: 'https://calendly.com/samaritan-inn-test/life-skills' },
});
await prisma.announcement.create({
  data: { title: 'Seeded welcome note', content: 'Fixture announcement for e2e tests.', author: 'Demo Admin', date: '2026-12-01' },
});

await prisma.$disconnect();
console.log('prepare-db: e2e.db ready');
