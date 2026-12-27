// Create (or reset) the SUPER_ADMIN account without demo data.
// Usage on the server:
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-password' npm run admin:create
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = process.env.ADMIN_NAME || 'مدیرفروش - مدیریت سیستم';
  const ownerName = process.env.ADMIN_OWNER || 'مدیر کل';

  if (!email || !email.includes('@')) {
    throw new Error('ADMIN_EMAIL is required (a valid email).');
  }
  if (password.length < 10) {
    throw new Error('ADMIN_PASSWORD is required and must be at least 10 characters.');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await prisma.shop.upsert({
    where: { email },
    update: { passwordHash, role: 'SUPER_ADMIN', plan: 'PRO' },
    create: {
      name,
      ownerName,
      email,
      passwordHash,
      role: 'SUPER_ADMIN',
      plan: 'PRO',
      planExpiresAt: new Date('2030-12-31'),
    },
  });
  console.log(`SUPER_ADMIN ready: ${admin.email}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
