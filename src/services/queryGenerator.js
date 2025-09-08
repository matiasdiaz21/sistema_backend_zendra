const { logger } = require('../utils/logger');

class QueryGenerator {
  constructor() {
    this.queryTemplates = {
      product_search: {
        basic: (terms) => ({ query: terms, limit: 10 }),
        advanced: (terms, filters) => ({
          query: terms,
          limit: filters.limit || 10,
          product_type: filters.category,
          vendor: filters.brand
        })
      },
      stock_check: {
        basic: (productName) => ({ query: productName, limit: 1 }),
        by_id: (productId) => ({ id: productId })
      },
      price_inquiry: {
        basic: (terms) => ({ query: terms, limit: 5 }),
        comparison: (terms) => ({ query: terms, limit: 10 })
      }
    };
  }

  async generateProductSearchQuery(searchTerms, filters = {}) {
    try {
      logger.debug('Generating product search query', { searchTerms, filters });

      // Clean and optimize search terms
      const cleanTerms = this.cleanSearchTerms(searchTerms);
      
      // Generate base query
      let query = {
        query: cleanTerms,
        limit: filters.limit || 10
      };

      // Add filters if provided
      if (filters.category) {
        query.product_type = filters.category;
      }
      
      if (filters.brand) {
        query.vendor = filters.brand;
      }
      
      if (filters.minPrice || filters.maxPrice) {
        // Note: Shopify API doesn't support price filtering directly
        // This would need to be handled post-query
        query._priceFilter = {
          min: filters.minPrice,
          max: filters.maxPrice
        };
      }

      logger.debug('Generated search query', query);
      return query;

    } catch (error) {
      logger.error('Query generation error:', error);
      return { query: searchTerms, limit: 10 };
    }
  }

  async generateStockQuery(productIdentifier) {
    try {
      // Check if it's a product ID (numeric) or product name
      if (this.isProductId(productIdentifier)) {
        return { id: productIdentifier };
      } else {
        return { query: productIdentifier, limit: 1 };
      }
    } catch (error) {
      logger.error('Stock query generation error:', error);
      return { query: productIdentifier, limit: 1 };
    }
  }

  async generatePriceQuery(searchTerms, options = {}) {
    try {
      return {
        query: this.cleanSearchTerms(searchTerms),
        limit: options.compareMultiple ? 10 : 3
      };
    } catch (error) {
      logger.error('Price query generation error:', error);
      return { query: searchTerms, limit: 3 };
    }
  }

  cleanSearchTerms(terms) {
    if (!terms || typeof terms !== 'string') {
      return '';
    }

    return terms
      .toLowerCase()
      .trim()
      // Remove special characters but keep spaces and hyphens
      .replace(/[^\w\s\-]/g, '')
      // Replace multiple spaces with single space
      .replace(/\s+/g, ' ')
      // Remove common stop words that don't help in product search
      .replace(/\b(el|la|los|las|un|una|de|del|y|o|para|con|en|por|que|es|son|tiene|hay)\b/g, '')
      // Clean up extra spaces
      .replace(/\s+/g, ' ')
      .trim();
  }

  isProductId(identifier) {
    // Check if it's a numeric ID or Shopify's gid format
    return /^\d+$/.test(identifier) || identifier.startsWith('gid://');
  }

  // Generate advanced queries based on intent and entities
  async generateAdvancedQuery(intent, entities) {
    try {
      const queryBuilder = {
        product_search: () => this.buildProductSearchQuery(entities),
        stock_check: () => this.buildStockCheckQuery(entities),
        price_inquiry: () => this.buildPriceInquiryQuery(entities),
        product_info: () => this.buildProductInfoQuery(entities)
      };

      const builder = queryBuilder[intent.type];
      if (builder) {
        return await builder();
      }

      // Fallback to basic search
      return this.generateProductSearchQuery(entities.product || entities.query || '');

    } catch (error) {
      logger.error('Advanced query generation error:', error);
      return { query: '', limit: 10 };
    }
  }

  buildProductSearchQuery(entities) {
    let query = {
      query: '',
      limit: 10
    };

    // Build search terms from entities
    const searchParts = [];
    
    if (entities.product) searchParts.push(entities.product);
    if (entities.color) searchParts.push(entities.color);
    if (entities.size) searchParts.push(entities.size);
    if (entities.material) searchParts.push(entities.material);
    if (entities.brand) query.vendor = entities.brand;
    if (entities.category) query.product_type = entities.category;

    query.query = this.cleanSearchTerms(searchParts.join(' '));

    return query;
  }

  buildStockCheckQuery(entities) {
    if (entities.productId) {
      return { id: entities.productId };
    }
    
    const searchTerms = entities.product || entities.query || '';
    return {
      query: this.cleanSearchTerms(searchTerms),
      limit: 1
    };
  }

  buildPriceInquiryQuery(entities) {
    const searchTerms = entities.product || entities.query || '';
    return {
      query: this.cleanSearchTerms(searchTerms),
      limit: entities.compareMultiple ? 10 : 3
    };
  }

  buildProductInfoQuery(entities) {
    if (entities.productId) {
      return { id: entities.productId };
    }
    
    return {
      query: this.cleanSearchTerms(entities.product || entities.query || ''),
      limit: 1
    };
  }

  // Optimize query based on previous results
  optimizeQuery(originalQuery, previousResults) {
    try {
      if (!previousResults || previousResults.length === 0) {
        // If no results, try broader search terms
        return {
          ...originalQuery,
          query: this.broadenSearchTerms(originalQuery.query)
        };
      }

      if (previousResults.length > 20) {
        // If too many results, try to narrow down
        return {
          ...originalQuery,
          query: this.narrowSearchTerms(originalQuery.query),
          limit: Math.min(originalQuery.limit, 10)
        };
      }

      // Results are good, return original query
      return originalQuery;

    } catch (error) {
      logger.error('Query optimization error:', error);
      return originalQuery;
    }
  }

  broadenSearchTerms(terms) {
    // Remove very specific terms, keep general ones
    return terms
      .split(' ')
      .filter(term => term.length > 2) // Remove very short terms
      .slice(0, 2) // Keep only first 2 terms
      .join(' ');
  }

  narrowSearchTerms(terms) {
    // Add more specific requirements
    return terms; // For now, return as-is. Could add logic to make more specific
  }

  // Generate GraphQL queries for more advanced Shopify operations
  generateGraphQLQuery(operation, variables = {}) {
    const queries = {
      searchProducts: `
        query searchProducts($query: String!, $first: Int!) {
          products(query: $query, first: $first) {
            edges {
              node {
                id
                title
                description
                handle
                vendor
                productType
                tags
                variants(first: 1) {
                  edges {
                    node {
                      id
                      price
                      compareAtPrice
                      inventoryQuantity
                      sku
                    }
                  }
                }
                images(first: 3) {
                  edges {
                    node {
                      id
                      url
                      altText
                    }
                  }
                }
              }
            }
          }
        }
      `,
      getProduct: `
        query getProduct($id: ID!) {
          product(id: $id) {
            id
            title
            description
            handle
            vendor
            productType
            tags
            variants(first: 10) {
              edges {
                node {
                  id
                  title
                  price
                  compareAtPrice
                  inventoryQuantity
                  sku
                  selectedOptions {
                    name
                    value
                  }
                }
              }
            }
            images(first: 5) {
              edges {
                node {
                  id
                  url
                  altText
                }
              }
            }
          }
        }
      `
    };

    return {
      query: queries[operation],
      variables
    };
  }
}

module.exports = { QueryGenerator };
