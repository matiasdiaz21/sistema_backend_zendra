const Groq = require('groq-sdk');
const { logger } = require('../utils/logger');

class GroqService {
  constructor() {
    this.client = new Groq({
      apiKey: process.env.GROQ_API_KEY
    });
    this.model = 'llama3-70b-8192'; // Free tier model
  }

  async classifyIntent(message) {
    try {
      const prompt = `Analiza el siguiente mensaje de un usuario en una tienda e-commerce y clasifica su intención.

Mensaje: "${message}"

Clasifica en una de estas categorías:
- product_search: Buscar productos
- product_info: Información detallada de un producto
- stock_check: Verificar disponibilidad/stock
- price_inquiry: Consultar precios
- general_help: Ayuda general o saludo

Extrae también entidades relevantes como nombres de productos, colores, tallas, etc.

Responde SOLO en formato JSON:
{
  "type": "categoria",
  "confidence": 0.95,
  "entities": {
    "product": "nombre del producto si aplica",
    "color": "color si aplica",
    "size": "talla si aplica",
    "query": "términos de búsqueda"
  }
}`;

      const completion = await this.client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        temperature: 0.1,
        max_tokens: 200
      });

      const response = completion.choices[0]?.message?.content;
      return JSON.parse(response);

    } catch (error) {
      logger.error('Groq intent classification error:', error);
      return {
        type: 'general_help',
        confidence: 0.5,
        entities: {}
      };
    }
  }

  async generateProductSearchResponse(query, products) {
    try {
      const prompt = `Genera una respuesta natural y concisa para mostrar los resultados de búsqueda de productos.

Búsqueda: "${query}"
Productos encontrados: ${JSON.stringify(products.slice(0, 3))}

Instrucciones:
- Sé conciso y directo
- Menciona cuántos productos se encontraron
- Destaca 2-3 productos principales
- Incluye precios si están disponibles
- Usa un tono amigable y profesional
- Máximo 150 palabras

Responde solo el texto de la respuesta:`;

      const completion = await this.client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        temperature: 0.3,
        max_tokens: 200
      });

      return completion.choices[0]?.message?.content || 
        `Encontré ${products.length} productos relacionados con "${query}". Aquí tienes los mejores resultados.`;

    } catch (error) {
      logger.error('Groq product search response error:', error);
      return `Encontré ${products.length} productos para "${query}". ¡Echa un vistazo a las opciones!`;
    }
  }

  async generateProductInfoResponse(product) {
    try {
      const prompt = `Genera una descripción concisa y atractiva del siguiente producto:

Producto: ${JSON.stringify(product)}

Instrucciones:
- Destaca las características principales
- Menciona el precio si está disponible
- Incluye información de disponibilidad
- Usa un tono profesional pero amigable
- Máximo 100 palabras

Responde solo el texto de la descripción:`;

      const completion = await this.client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        temperature: 0.3,
        max_tokens: 150
      });

      return completion.choices[0]?.message?.content || 
        `${product.title} - ${product.price ? `$${product.price}` : 'Precio disponible en tienda'}`;

    } catch (error) {
      logger.error('Groq product info response error:', error);
      return `${product.title} - Información disponible en la tienda.`;
    }
  }

  async generateStockResponse(product) {
    try {
      const inStock = product.inventory_quantity > 0;
      const stockLevel = product.inventory_quantity;

      const prompt = `Genera una respuesta sobre disponibilidad de stock:

Producto: ${product.title}
Stock disponible: ${stockLevel}
En stock: ${inStock}

Instrucciones:
- Informa claramente sobre la disponibilidad
- Si hay poco stock (menos de 5), menciona urgencia
- Si no hay stock, sugiere alternativas
- Sé conciso y claro
- Máximo 80 palabras

Responde solo el texto:`;

      const completion = await this.client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        temperature: 0.2,
        max_tokens: 120
      });

      return completion.choices[0]?.message?.content || 
        (inStock ? 
          `${product.title} está disponible (${stockLevel} unidades).` : 
          `${product.title} está agotado actualmente.`);

    } catch (error) {
      logger.error('Groq stock response error:', error);
      const inStock = product.inventory_quantity > 0;
      return inStock ? 
        `${product.title} está disponible.` : 
        `${product.title} está agotado.`;
    }
  }

  async generatePriceResponse(products) {
    try {
      const prompt = `Genera una respuesta sobre precios de productos:

Productos: ${JSON.stringify(products)}

Instrucciones:
- Muestra los precios de forma clara
- Si hay múltiples productos, compáralos brevemente
- Menciona si hay ofertas o descuentos
- Sé conciso y directo
- Máximo 120 palabras

Responde solo el texto:`;

      const completion = await this.client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        temperature: 0.3,
        max_tokens: 150
      });

      return completion.choices[0]?.message?.content || 
        `Aquí tienes los precios de los productos encontrados.`;

    } catch (error) {
      logger.error('Groq price response error:', error);
      return `Información de precios disponible para ${products.length} productos.`;
    }
  }

  async generateQuery(intent, entities) {
    try {
      const prompt = `Genera una consulta de búsqueda optimizada para Shopify basada en:

Intención: ${intent}
Entidades: ${JSON.stringify(entities)}

Instrucciones:
- Genera términos de búsqueda efectivos
- Considera sinónimos y variaciones
- Optimiza para encontrar productos relevantes
- Responde solo los términos de búsqueda separados por espacios

Términos de búsqueda:`;

      const completion = await this.client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        temperature: 0.2,
        max_tokens: 50
      });

      return completion.choices[0]?.message?.content?.trim() || 
        (entities.product || entities.query || '');

    } catch (error) {
      logger.error('Groq query generation error:', error);
      return entities.product || entities.query || '';
    }
  }
}

module.exports = { GroqService };
