const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({
  log: ['query', 'info', 'warn', 'error'],
});

async function testConnection() {
  try {
    await prisma.$connect();
    console.log('✅ Connected to database successfully');
    
    // Try a simple query
    const users = await prisma.user.findMany();
    console.log(`📊 Found ${users.length} users in the database`);
    
    // Show database version
    const result = await prisma.$queryRaw`SELECT VERSION() as version`;
    console.log('🔍 Database version:', result[0].version);
    
  } catch (error) {
    console.error('❌ Database connection error:', error);
  } finally {
    await prisma.$disconnect();
  }
}

testConnection();
