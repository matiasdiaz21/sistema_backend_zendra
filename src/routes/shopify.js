const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { ShopifyService } = require('../services/shopifyService');
const { logger } = require('../utils/logger');
const cache = require('../utils/cache');

const router = express.Router();
const shopifyService = new ShopifyService();

// Get products with optional search
router.get('/products', [
  query('q').optional().isLength({ min: 1, max: 100 }).withMessage('Search query must be between 1 and 100 characters'),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50'),
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation error',
        details: errors.array()
      });
    }

    const { q, limit = 10, page = 1 } = req.query;
    
    let products;
    if (q) {
      products = await shopifyService.searchProducts({ query: q, limit: parseInt(limit) });
    } else {
      products = await shopifyService.getProducts({ 
        limit: parseInt(limit), 
        page: parseInt(page) 
      });
    }

    res.json({
      products,
      count: products.length,
      query: q || null,
      page: parseInt(page),
      limit: parseInt(limit)
    });

  } catch (error) {
    logger.error('Get products error:', error);
    res.status(500).json({
      error: 'Failed to retrieve products',
      message: 'Unable to fetch products at this time'
    });
  }
});

// Get single product by ID
router.get('/products/:id', [
  param('id').isNumeric().withMessage('Product ID must be numeric')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation error',
        details: errors.array()
      });
    }

    const { id } = req.params;
    const product = await shopifyService.getProduct(id);

    if (!product) {
      return res.status(404).json({
        error: 'Product not found',
        message: `Product with ID ${id} does not exist`
      });
    }

    res.json({ product });

  } catch (error) {
    logger.error('Get product error:', error);
    res.status(500).json({
      error: 'Failed to retrieve product',
      message: 'Unable to fetch product details at this time'
    });
  }
});

// Search products (dedicated endpoint)
router.post('/search', [
  body('query').trim().isLength({ min: 1, max: 200 }).withMessage('Search query must be between 1 and 200 characters'),
  body('filters').optional().isObject().withMessage('Filters must be an object'),
  body('limit').optional().isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation error',
        details: errors.array()
      });
    }

    const { query, filters = {}, limit = 10 } = req.body;
    
    const searchParams = {
      query,
      limit,
      ...filters
    };

    const products = await shopifyService.searchProducts(searchParams);

    res.json({
      products,
      count: products.length,
      query,
      filters,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Search products error:', error);
    res.status(500).json({
      error: 'Search failed',
      message: 'Unable to search products at this time'
    });
  }
});

// Get product variants
router.get('/products/:id/variants', [
  param('id').isNumeric().withMessage('Product ID must be numeric')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation error',
        details: errors.array()
      });
    }

    const { id } = req.params;
    const variants = await shopifyService.getProductVariants(id);

    res.json({
      variants,
      count: variants.length,
      productId: id
    });

  } catch (error) {
    logger.error('Get variants error:', error);
    res.status(500).json({
      error: 'Failed to retrieve variants',
      message: 'Unable to fetch product variants at this time'
    });
  }
});

// Test Shopify connection
router.get('/test', async (req, res) => {
  try {
    const isConnected = await shopifyService.testConnection();
    
    res.json({
      connected: isConnected,
      timestamp: new Date().toISOString(),
      store: process.env.SHOPIFY_STORE_URL || 'not_configured'
    });

  } catch (error) {
    logger.error('Shopify test error:', error);
    res.status(500).json({
      connected: false,
      error: 'Connection test failed',
      timestamp: new Date().toISOString()
    });
  }
});

// Get cache statistics (development only)
router.get('/cache/stats', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Not found' });
  }

  const stats = cache.getStats();
  res.json(stats);
});

// Clear cache (development only)
router.delete('/cache', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Not found' });
  }

  cache.clear();
  res.json({ message: 'Cache cleared successfully' });
});

// Warm up cache
router.post('/cache/warmup', async (req, res) => {
  try {
    await cache.warmUp(shopifyService);
    res.json({ message: 'Cache warm-up completed' });
  } catch (error) {
    logger.error('Cache warm-up error:', error);
    res.status(500).json({
      error: 'Cache warm-up failed',
      message: error.message
    });
  }
});

module.exports = router;
