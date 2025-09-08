const axios = require('axios');
const { logger } = require('../utils/logger');
const cache = require('../utils/cache');

class ShopifyService {
  constructor() {
    this.apiKey = process.env.SHOPIFY_API_KEY;
    this.apiSecret = process.env.SHOPIFY_API_SECRET;
    this.storeUrl = process.env.SHOPIFY_STORE_URL;
    this.accessToken = process.env.SHOPIFY_ACCESS_TOKEN;
    
    this.baseUrl = `https://${this.storeUrl}/admin/api/2023-10`;
    this.headers = {
      'X-Shopify-Access-Token': this.accessToken,
      'Content-Type': 'application/json'
    };
  }

  async searchProducts(query) {
    try {
      const searchTerm = typeof query === 'string' ? query : query.query || '';
      const limit = query.limit || 10;
      
      // Check cache first
      const cacheKey = `products:search:${searchTerm}:${limit}`;
      let cachedResult = cache.get(cacheKey);
      if (cachedResult) {
        logger.debug('Returning cached product search results');
        return cachedResult;
      }

      const params = {
        limit: Math.min(limit, 50), // Shopify limit
        status: 'active'
      };

      if (searchTerm) {
        params.title = searchTerm;
      }

      const response = await axios.get(`${this.baseUrl}/products.json`, {
        headers: this.headers,
        params
      });

      const products = response.data.products.map(this.formatProduct);
      
      // Cache for 5 minutes
      cache.set(cacheKey, products, 300);
      
      logger.info(`Found ${products.length} products for query: ${searchTerm}`);
      return products;

    } catch (error) {
      logger.error('Shopify search products error:', error.response?.data || error.message);
      
      // Return mock data for development if API fails
      if (process.env.NODE_ENV === 'development') {
        return this.getMockProducts(query);
      }
      
      throw new Error('Failed to search products');
    }
  }

  async getProduct(productId) {
    try {
      const cacheKey = `product:${productId}`;
      let cachedProduct = cache.get(cacheKey);
      if (cachedProduct) {
        return cachedProduct;
      }

      const response = await axios.get(`${this.baseUrl}/products/${productId}.json`, {
        headers: this.headers
      });

      const product = this.formatProduct(response.data.product);
      
      // Cache for 10 minutes
      cache.set(cacheKey, product, 600);
      
      return product;

    } catch (error) {
      logger.error('Shopify get product error:', error.response?.data || error.message);
      
      if (process.env.NODE_ENV === 'development') {
        return this.getMockProduct(productId);
      }
      
      throw new Error('Failed to get product');
    }
  }

  async getProducts(options = {}) {
    try {
      const { limit = 20, page = 1 } = options;
      
      const response = await axios.get(`${this.baseUrl}/products.json`, {
        headers: this.headers,
        params: {
          limit: Math.min(limit, 50),
          page,
          status: 'active'
        }
      });

      return response.data.products.map(this.formatProduct);

    } catch (error) {
      logger.error('Shopify get products error:', error.response?.data || error.message);
      
      if (process.env.NODE_ENV === 'development') {
        return this.getMockProducts();
      }
      
      throw new Error('Failed to get products');
    }
  }

  async getProductVariants(productId) {
    try {
      const response = await axios.get(`${this.baseUrl}/products/${productId}/variants.json`, {
        headers: this.headers
      });

      return response.data.variants.map(variant => ({
        id: variant.id,
        title: variant.title,
        price: parseFloat(variant.price),
        inventory_quantity: variant.inventory_quantity,
        sku: variant.sku,
        weight: variant.weight,
        option1: variant.option1,
        option2: variant.option2,
        option3: variant.option3
      }));

    } catch (error) {
      logger.error('Shopify get variants error:', error.response?.data || error.message);
      return [];
    }
  }

  formatProduct(product) {
    const firstVariant = product.variants?.[0] || {};
    
    return {
      id: product.id,
      title: product.title,
      description: product.body_html?.replace(/<[^>]*>/g, '') || '', // Strip HTML
      price: firstVariant.price ? parseFloat(firstVariant.price) : null,
      compare_at_price: firstVariant.compare_at_price ? parseFloat(firstVariant.compare_at_price) : null,
      inventory_quantity: firstVariant.inventory_quantity || 0,
      sku: firstVariant.sku || '',
      vendor: product.vendor,
      product_type: product.product_type,
      tags: product.tags ? product.tags.split(',').map(tag => tag.trim()) : [],
      images: product.images?.map(img => ({
        id: img.id,
        src: img.src,
        alt: img.alt
      })) || [],
      variants: product.variants?.length || 0,
      available: firstVariant.inventory_quantity > 0,
      url: `https://${this.storeUrl}/products/${product.handle}`,
      created_at: product.created_at,
      updated_at: product.updated_at
    };
  }

  // Mock data for development
  getMockProducts(query = '') {
    const mockProducts = [
      {
        id: 1,
        title: 'Camiseta Básica Blanca',
        description: 'Camiseta de algodón 100% en color blanco, perfecta para uso diario.',
        price: 25.99,
        compare_at_price: 35.99,
        inventory_quantity: 15,
        sku: 'CAM-BLA-001',
        vendor: 'Fashion Store',
        product_type: 'Camisetas',
        tags: ['básica', 'algodón', 'blanca', 'casual'],
        images: [{
          id: 1,
          src: 'https://via.placeholder.com/300x300/ffffff/000000?text=Camiseta+Blanca',
          alt: 'Camiseta Básica Blanca'
        }],
        variants: 3,
        available: true,
        url: `https://example.myshopify.com/products/camiseta-basica-blanca`,
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z'
      },
      {
        id: 2,
        title: 'Jeans Azul Clásico',
        description: 'Jeans de mezclilla azul clásico, corte regular, muy cómodos.',
        price: 89.99,
        compare_at_price: null,
        inventory_quantity: 8,
        sku: 'JEA-AZU-002',
        vendor: 'Denim Co',
        product_type: 'Pantalones',
        tags: ['jeans', 'azul', 'clásico', 'mezclilla'],
        images: [{
          id: 2,
          src: 'https://via.placeholder.com/300x300/4169e1/ffffff?text=Jeans+Azul',
          alt: 'Jeans Azul Clásico'
        }],
        variants: 5,
        available: true,
        url: `https://example.myshopify.com/products/jeans-azul-clasico`,
        created_at: '2024-01-02T00:00:00Z',
        updated_at: '2024-01-02T00:00:00Z'
      },
      {
        id: 3,
        title: 'Zapatillas Deportivas',
        description: 'Zapatillas deportivas cómodas para running y uso casual.',
        price: 129.99,
        compare_at_price: 149.99,
        inventory_quantity: 0,
        sku: 'ZAP-DEP-003',
        vendor: 'Sports Brand',
        product_type: 'Calzado',
        tags: ['zapatillas', 'deportivas', 'running', 'cómodas'],
        images: [{
          id: 3,
          src: 'https://via.placeholder.com/300x300/ff6347/ffffff?text=Zapatillas',
          alt: 'Zapatillas Deportivas'
        }],
        variants: 4,
        available: false,
        url: `https://example.myshopify.com/products/zapatillas-deportivas`,
        created_at: '2024-01-03T00:00:00Z',
        updated_at: '2024-01-03T00:00:00Z'
      }
    ];

    // Filter by query if provided
    if (query && typeof query === 'string') {
      const searchTerm = query.toLowerCase();
      return mockProducts.filter(product => 
        product.title.toLowerCase().includes(searchTerm) ||
        product.description.toLowerCase().includes(searchTerm) ||
        product.tags.some(tag => tag.toLowerCase().includes(searchTerm))
      );
    }

    return mockProducts;
  }

  getMockProduct(productId) {
    const mockProducts = this.getMockProducts();
    return mockProducts.find(p => p.id == productId) || mockProducts[0];
  }

  // Test connection
  async testConnection() {
    try {
      const response = await axios.get(`${this.baseUrl}/shop.json`, {
        headers: this.headers
      });
      
      logger.info('Shopify connection successful', {
        shop: response.data.shop.name,
        domain: response.data.shop.domain
      });
      
      return true;
    } catch (error) {
      logger.error('Shopify connection failed:', error.response?.data || error.message);
      return false;
    }
  }
}

module.exports = { ShopifyService };
