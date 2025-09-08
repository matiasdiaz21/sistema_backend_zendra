const express = require('express');
const { body, validationResult } = require('express-validator');
const { PrismaClient } = require('@prisma/client');
const { GroqService } = require('../services/groqService');
const { ShopifyService } = require('../services/shopifyService');
const { QueryGenerator } = require('../services/queryGenerator');
const { logger } = require('../utils/logger');
const cache = require('../utils/cache');

const prisma = new PrismaClient();

const router = express.Router();
const groqService = new GroqService();
const shopifyService = new ShopifyService();
const queryGenerator = new QueryGenerator();

// Chat endpoint
router.post('/message', [
  body('message').trim().isLength({ min: 1, max: 1000 }).withMessage('Message must be between 1 and 1000 characters'),
  body('conversationId').optional().isUUID().withMessage('Invalid conversation ID'),
  body('storeUrl').optional().isURL().withMessage('Invalid store URL'),
  body('apiKey').optional().isString().withMessage('Invalid API key')
], async (req, res) => {
  try {
    // Validate input
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation error',
        details: errors.array()
      });
    }

    const { message, conversationId, storeUrl, apiKey } = req.body;

    // Validate API key if provided
    if (apiKey) {
      const origin = req.get('origin') || req.get('referer');
      if (origin) {
        try {
          const domain = new URL(origin).hostname;
          
          const validKey = await prisma.apiKey.findFirst({
            where: {
              keyValue: apiKey,
              domain: domain,
              isActive: true
            }
          });

          if (!validKey) {
            return res.status(401).json({ error: 'Invalid API key or unauthorized domain' });
          }

          // Update usage statistics
          await prisma.apiKey.update({
            where: { id: validKey.id },
            data: {
              lastUsed: new Date(),
              usageCount: {
                increment: 1
              }
            }
          });
        } catch (error) {
          logger.error('API key validation error:', error);
          return res.status(401).json({ error: 'API key validation failed' });
        }
      }
    }
    const startTime = Date.now();

    logger.info('Processing chat message', {
      messageLength: message.length,
      conversationId,
      storeUrl
    });

    // Step 1: Classify intent using Groq
    const intent = await groqService.classifyIntent(message);
    logger.debug('Intent classified', { intent });

    let response = {
      message: '',
      intent: intent.type,
      confidence: intent.confidence,
      data: null,
      conversationId: conversationId || generateConversationId(),
      timestamp: new Date().toISOString(),
      processingTime: 0
    };

    // Step 2: Handle different intents
    switch (intent.type) {
      case 'product_search':
        response = await handleProductSearch(intent, message, response);
        break;
      
      case 'product_info':
        response = await handleProductInfo(intent, message, response);
        break;
      
      case 'stock_check':
        response = await handleStockCheck(intent, message, response);
        break;
      
      case 'price_inquiry':
        response = await handlePriceInquiry(intent, message, response);
        break;
      
      case 'general_help':
        response = await handleGeneralHelp(intent, message, response);
        break;
      
      default:
        response.message = "Lo siento, no entendí tu consulta. ¿Puedes reformularla? Puedo ayudarte con búsquedas de productos, información de stock, precios y más.";
    }

    response.processingTime = Date.now() - startTime;
    logger.info('Chat response generated', {
      intent: response.intent,
      processingTime: response.processingTime
    });

    res.json(response);

  } catch (error) {
    logger.error('Chat endpoint error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'No pude procesar tu mensaje en este momento. Por favor, intenta de nuevo.'
    });
  }
});

// Handle product search
async function handleProductSearch(intent, message, response) {
  try {
    const searchQuery = intent.entities.product || intent.entities.query || message;
    
    // Check cache first
    const cacheKey = `search:${searchQuery.toLowerCase()}`;
    let products = cache.get(cacheKey);
    
    if (!products) {
      // Generate and execute Shopify query
      const query = await queryGenerator.generateProductSearchQuery(searchQuery);
      products = await shopifyService.searchProducts(query);
      
      // Cache results for 5 minutes
      cache.set(cacheKey, products, 300);
    }

    if (products && products.length > 0) {
      response.data = products.slice(0, 5); // Limit to 5 results
      response.message = await groqService.generateProductSearchResponse(searchQuery, products);
    } else {
      response.message = `No encontré productos que coincidan con "${searchQuery}". ¿Podrías intentar con otros términos de búsqueda?`;
    }

    return response;
  } catch (error) {
    logger.error('Product search error:', error);
    response.message = "Hubo un problema al buscar productos. Por favor, intenta de nuevo.";
    return response;
  }
}

// Handle product info
async function handleProductInfo(intent, message, response) {
  try {
    const productId = intent.entities.productId;
    const productName = intent.entities.product;
    
    let product;
    if (productId) {
      product = await shopifyService.getProduct(productId);
    } else if (productName) {
      const products = await shopifyService.searchProducts({ query: productName, limit: 1 });
      product = products[0];
    }

    if (product) {
      response.data = product;
      response.message = await groqService.generateProductInfoResponse(product);
    } else {
      response.message = "No pude encontrar información sobre ese producto. ¿Podrías ser más específico?";
    }

    return response;
  } catch (error) {
    logger.error('Product info error:', error);
    response.message = "No pude obtener la información del producto en este momento.";
    return response;
  }
}

// Handle stock check
async function handleStockCheck(intent, message, response) {
  try {
    const productName = intent.entities.product;
    const products = await shopifyService.searchProducts({ query: productName, limit: 1 });
    
    if (products && products.length > 0) {
      const product = products[0];
      response.data = {
        product: product,
        stock: product.inventory_quantity
      };
      response.message = await groqService.generateStockResponse(product);
    } else {
      response.message = `No encontré el producto "${productName}" para verificar su stock.`;
    }

    return response;
  } catch (error) {
    logger.error('Stock check error:', error);
    response.message = "No pude verificar el stock en este momento.";
    return response;
  }
}

// Handle price inquiry
async function handlePriceInquiry(intent, message, response) {
  try {
    const productName = intent.entities.product;
    const products = await shopifyService.searchProducts({ query: productName, limit: 3 });
    
    if (products && products.length > 0) {
      response.data = products;
      response.message = await groqService.generatePriceResponse(products);
    } else {
      response.message = `No encontré precios para "${productName}".`;
    }

    return response;
  } catch (error) {
    logger.error('Price inquiry error:', error);
    response.message = "No pude obtener información de precios en este momento.";
    return response;
  }
}

// Handle general help
async function handleGeneralHelp(intent, message, response) {
  response.message = `¡Hola! Soy tu asistente de e-commerce. Puedo ayudarte con:

🔍 **Búsqueda de productos**: "Busca camisetas rojas"
📦 **Información de stock**: "¿Hay disponibilidad de [producto]?"
💰 **Consulta de precios**: "¿Cuánto cuesta [producto]?"
ℹ️ **Detalles de productos**: "Cuéntame sobre [producto]"

¿En qué puedo ayudarte hoy?`;
  
  return response;
}

// Generate conversation ID
function generateConversationId() {
  return 'conv_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// Get conversation history
router.get('/conversation/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // TODO: Implement conversation history from database
    // For now, return empty history
    res.json({
      conversationId: id,
      messages: [],
      createdAt: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Get conversation error:', error);
    res.status(500).json({
      error: 'Could not retrieve conversation'
    });
  }
});

module.exports = router;
