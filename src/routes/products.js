const express = require('express');
const router = express.Router();
const { logger } = require('../utils/logger');

// Mock product data for demo
const mockProducts = [
  {
    id: 1,
    name: 'Smartphone Pro Max',
    price: 999.99,
    description: 'El último smartphone con tecnología avanzada',
    category: 'Electronics',
    stock: 25,
    image: 'https://via.placeholder.com/300x300?text=Smartphone'
  },
  {
    id: 2,
    name: 'Laptop Gaming Ultra',
    price: 1299.99,
    description: 'Laptop para gaming de alto rendimiento',
    category: 'Electronics',
    stock: 15,
    image: 'https://via.placeholder.com/300x300?text=Laptop'
  },
  {
    id: 3,
    name: 'Auriculares Inalámbricos',
    price: 199.99,
    description: 'Auriculares con cancelación de ruido',
    category: 'Audio',
    stock: 50,
    image: 'https://via.placeholder.com/300x300?text=Headphones'
  },
  {
    id: 4,
    name: 'Smartwatch Fitness',
    price: 299.99,
    description: 'Reloj inteligente para fitness y salud',
    category: 'Wearables',
    stock: 30,
    image: 'https://via.placeholder.com/300x300?text=Smartwatch'
  },
  {
    id: 5,
    name: 'Tablet Pro 12"',
    price: 799.99,
    description: 'Tablet profesional con pantalla de 12 pulgadas',
    category: 'Electronics',
    stock: 20,
    image: 'https://via.placeholder.com/300x300?text=Tablet'
  }
];

// GET /api/products - Get all products
router.get('/', async (req, res) => {
  try {
    const { category, search, limit = 10, offset = 0 } = req.query;
    
    let filteredProducts = [...mockProducts];
    
    // Filter by category
    if (category) {
      filteredProducts = filteredProducts.filter(
        product => product.category.toLowerCase() === category.toLowerCase()
      );
    }
    
    // Filter by search term
    if (search) {
      const searchTerm = search.toLowerCase();
      filteredProducts = filteredProducts.filter(
        product => 
          product.name.toLowerCase().includes(searchTerm) ||
          product.description.toLowerCase().includes(searchTerm)
      );
    }
    
    // Apply pagination
    const startIndex = parseInt(offset);
    const endIndex = startIndex + parseInt(limit);
    const paginatedProducts = filteredProducts.slice(startIndex, endIndex);
    
    logger.info(`Products fetched: ${paginatedProducts.length} products`, {
      category,
      search,
      limit,
      offset,
      total: filteredProducts.length
    });
    
    res.json({
      success: true,
      products: paginatedProducts,
      total: filteredProducts.length,
      limit: parseInt(limit),
      offset: parseInt(offset)
    });
    
  } catch (error) {
    logger.error('Error fetching products:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener productos'
    });
  }
});

// GET /api/products/:id - Get product by ID
router.get('/:id', async (req, res) => {
  try {
    const productId = parseInt(req.params.id);
    const product = mockProducts.find(p => p.id === productId);
    
    if (!product) {
      return res.status(404).json({
        success: false,
        error: 'Producto no encontrado'
      });
    }
    
    logger.info(`Product fetched: ${product.name}`, { productId });
    
    res.json({
      success: true,
      product
    });
    
  } catch (error) {
    logger.error('Error fetching product:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener producto'
    });
  }
});

// GET /api/products/search/:query - Search products
router.get('/search/:query', async (req, res) => {
  try {
    const query = req.params.query.toLowerCase();
    const { limit = 5 } = req.query;
    
    const searchResults = mockProducts.filter(product => 
      product.name.toLowerCase().includes(query) ||
      product.description.toLowerCase().includes(query) ||
      product.category.toLowerCase().includes(query)
    ).slice(0, parseInt(limit));
    
    logger.info(`Product search: "${query}" - ${searchResults.length} results`);
    
    res.json({
      success: true,
      products: searchResults,
      query,
      total: searchResults.length
    });
    
  } catch (error) {
    logger.error('Error searching products:', error);
    res.status(500).json({
      success: false,
      error: 'Error en búsqueda de productos'
    });
  }
});

// GET /api/products/category/:category - Get products by category
router.get('/category/:category', async (req, res) => {
  try {
    const category = req.params.category;
    const { limit = 10 } = req.query;
    
    const categoryProducts = mockProducts.filter(
      product => product.category.toLowerCase() === category.toLowerCase()
    ).slice(0, parseInt(limit));
    
    logger.info(`Products by category: ${category} - ${categoryProducts.length} results`);
    
    res.json({
      success: true,
      products: categoryProducts,
      category,
      total: categoryProducts.length
    });
    
  } catch (error) {
    logger.error('Error fetching products by category:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener productos por categoría'
    });
  }
});

module.exports = router;
