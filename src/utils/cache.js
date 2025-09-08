const NodeCache = require('node-cache');
const { logger } = require('./logger');

// Create cache instance with default TTL of 5 minutes
const cache = new NodeCache({
  stdTTL: 300, // 5 minutes default
  checkperiod: 60, // Check for expired keys every 60 seconds
  useClones: false // Better performance, but be careful with object mutations
});

// Cache statistics
let stats = {
  hits: 0,
  misses: 0,
  sets: 0,
  deletes: 0
};

// Override get method to track statistics
const originalGet = cache.get.bind(cache);
cache.get = function(key) {
  const value = originalGet(key);
  if (value !== undefined) {
    stats.hits++;
    logger.debug(`Cache HIT for key: ${key}`);
  } else {
    stats.misses++;
    logger.debug(`Cache MISS for key: ${key}`);
  }
  return value;
};

// Override set method to track statistics
const originalSet = cache.set.bind(cache);
cache.set = function(key, value, ttl) {
  const result = originalSet(key, value, ttl);
  if (result) {
    stats.sets++;
    logger.debug(`Cache SET for key: ${key}, TTL: ${ttl || 'default'}`);
  }
  return result;
};

// Override del method to track statistics
const originalDel = cache.del.bind(cache);
cache.del = function(key) {
  const result = originalDel(key);
  stats.deletes++;
  logger.debug(`Cache DELETE for key: ${key}`);
  return result;
};

// Add utility methods
cache.getStats = function() {
  const keys = cache.keys();
  return {
    ...stats,
    totalKeys: keys.length,
    hitRate: stats.hits / (stats.hits + stats.misses) || 0,
    keys: keys
  };
};

cache.clear = function() {
  const result = cache.flushAll();
  stats = { hits: 0, misses: 0, sets: 0, deletes: 0 };
  logger.info('Cache cleared');
  return result;
};

// Cache warming for common queries
cache.warmUp = async function(shopifyService) {
  try {
    logger.info('Starting cache warm-up...');
    
    // Warm up with popular products
    const products = await shopifyService.getProducts({ limit: 20 });
    cache.set('products:popular', products, 600); // 10 minutes
    
    // Warm up common search terms
    const commonSearches = ['camiseta', 'pantalon', 'zapatos', 'vestido'];
    for (const term of commonSearches) {
      const results = await shopifyService.searchProducts(term);
      cache.set(`search:${term}`, results, 300); // 5 minutes
    }
    
    logger.info('Cache warm-up completed');
  } catch (error) {
    logger.error('Cache warm-up failed:', error);
  }
};

// Event listeners
cache.on('set', (key, value) => {
  logger.debug(`Cache event: SET ${key}`);
});

cache.on('del', (key, value) => {
  logger.debug(`Cache event: DELETE ${key}`);
});

cache.on('expired', (key, value) => {
  logger.debug(`Cache event: EXPIRED ${key}`);
});

// Periodic stats logging
setInterval(() => {
  const cacheStats = cache.getStats();
  if (cacheStats.hits + cacheStats.misses > 0) {
    logger.info('Cache statistics:', cacheStats);
  }
}, 300000); // Every 5 minutes

module.exports = cache;
