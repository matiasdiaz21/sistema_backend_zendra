const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting database seeding...');

  // Create demo user
  const hashedPassword = await require('bcryptjs').hash('demo123', 12);
  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@chatbot-mvp.com' },
    update: {},
    create: {
      email: 'demo@chatbot-mvp.com',
      name: 'Demo User',
      password: hashedPassword,
      role: 'admin',
      isActive: true,
      isVerified: true
    },
  });

  console.log('✅ Created demo user:', demoUser.email);

  // Create demo integration
  const demoIntegration = await prisma.integration.upsert({
    where: { 
      id: 'demo-shopify-integration'
    },
    update: {},
    create: {
      id: 'demo-shopify-integration',
      userId: demoUser.id,
      platform: 'shopify',
      storeUrl: 'demo-store.myshopify.com',
      isActive: true,
    },
  });

  console.log('✅ Created demo integration:', demoIntegration.platform);

  // Create demo conversation
  const demoConversation = await prisma.conversation.upsert({
    where: { id: 'demo-conversation' },
    update: {},
    create: {
      id: 'demo-conversation',
      userId: demoUser.id,
      integrationId: demoIntegration.id,
      title: 'Demo Conversation',
      isActive: true,
    },
  });

  console.log('✅ Created demo conversation');

  // Create sample products
  const sampleProducts = [
    {
      externalId: '1',
      integrationId: demoIntegration.id,
      title: 'Camiseta Básica Algodón',
      description: 'Camiseta de algodón 100% orgánico, perfecta para uso diario. Disponible en varios colores.',
      vendor: 'EcoFashion',
      productType: 'Ropa',
      price: 25.99,
      compareAtPrice: 35.99,
      inventoryQuantity: 150,
      sku: 'TSHIRT-BASIC-001',
      available: true,
      tags: ['algodón', 'orgánico', 'básico', 'unisex'],
      images: ['https://via.placeholder.com/300x300?text=Camiseta+Básica']
    },
    {
      externalId: '2',
      integrationId: demoIntegration.id,
      title: 'Jeans Slim Fit Azul',
      description: 'Jeans de corte slim fit en denim de alta calidad. Cómodos y duraderos.',
      vendor: 'DenimCo',
      productType: 'Pantalones',
      price: 79.99,
      compareAtPrice: 99.99,
      inventoryQuantity: 75,
      sku: 'JEANS-SLIM-002',
      available: true,
      tags: ['jeans', 'slim fit', 'denim', 'azul'],
      images: ['https://via.placeholder.com/300x300?text=Jeans+Slim']
    },
    {
      externalId: '3',
      integrationId: demoIntegration.id,
      title: 'Zapatillas Running Pro',
      description: 'Zapatillas profesionales para running con tecnología de amortiguación avanzada.',
      vendor: 'SportTech',
      productType: 'Calzado',
      price: 129.99,
      inventoryQuantity: 45,
      sku: 'SHOES-RUN-003',
      available: true,
      tags: ['zapatillas', 'running', 'deporte', 'profesional'],
      images: ['https://via.placeholder.com/300x300?text=Zapatillas+Pro']
    },
    {
      externalId: '4',
      integrationId: demoIntegration.id,
      title: 'Chaqueta Impermeable',
      description: 'Chaqueta ligera e impermeable, ideal para actividades al aire libre.',
      vendor: 'OutdoorGear',
      productType: 'Abrigos',
      price: 89.99,
      compareAtPrice: 120.00,
      inventoryQuantity: 30,
      sku: 'JACKET-WATER-004',
      available: true,
      tags: ['chaqueta', 'impermeable', 'outdoor', 'ligera'],
      images: ['https://via.placeholder.com/300x300?text=Chaqueta+Impermeable']
    },
    {
      externalId: '5',
      integrationId: demoIntegration.id,
      title: 'Mochila Urbana 25L',
      description: 'Mochila urbana con compartimento para laptop y múltiples bolsillos organizadores.',
      vendor: 'UrbanStyle',
      productType: 'Accesorios',
      price: 59.99,
      inventoryQuantity: 0,
      sku: 'BAG-URBAN-005',
      available: false,
      tags: ['mochila', 'urbana', 'laptop', 'organizador'],
      images: ['https://via.placeholder.com/300x300?text=Mochila+Urbana']
    }
  ];

  for (const product of sampleProducts) {
    await prisma.product.upsert({
      where: {
        externalId_integrationId: {
          externalId: product.externalId,
          integrationId: product.integrationId
        }
      },
      update: product,
      create: product,
    });
  }

  console.log('✅ Created sample products:', sampleProducts.length);

  // Create sample analytics events
  const sampleEvents = [
    {
      eventType: 'message_sent',
      eventData: { intent: 'search', query: 'camisetas' },
      timestamp: new Date(Date.now() - 86400000) // 1 day ago
    },
    {
      eventType: 'product_view',
      eventData: { productId: '1', productTitle: 'Camiseta Básica Algodón' },
      timestamp: new Date(Date.now() - 43200000) // 12 hours ago
    },
    {
      eventType: 'search',
      eventData: { query: 'zapatillas running', results: 3 },
      timestamp: new Date(Date.now() - 21600000) // 6 hours ago
    }
  ];

  for (const event of sampleEvents) {
    await prisma.analyticsEvent.create({
      data: event
    });
  }

  console.log('✅ Created sample analytics events:', sampleEvents.length);

  console.log('🎉 Database seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
