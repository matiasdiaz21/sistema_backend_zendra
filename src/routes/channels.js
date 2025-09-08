const express = require('express');
const { body, validationResult } = require('express-validator');
const { PrismaClient } = require('@prisma/client');
const { WhatsAppService } = require('../services/whatsappService');
const { FacebookService } = require('../services/facebookService');
const { ChannelUnifier } = require('../services/channelUnifier');
const { logger } = require('../utils/logger');

const router = express.Router();
const prisma = new PrismaClient();
const whatsappService = new WhatsAppService();
const facebookService = new FacebookService();
const channelUnifier = new ChannelUnifier();

// Obtener todas las conversaciones unificadas
router.get('/conversations', async (req, res) => {
  try {
    const userId = req.query.userId || 'demo-user';
    const { channel, status } = req.query;

    const conversations = await channelUnifier.getAllConversations(userId, {
      channel,
      status
    });

    res.json({
      success: true,
      conversations
    });
  } catch (error) {
    logger.error('Error getting unified conversations:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener conversaciones'
    });
  }
});

// Obtener mensajes de una conversación específica
router.get('/conversations/:id/messages', async (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 50, offset = 0 } = req.query;

    const messages = await channelUnifier.getConversationMessages(
      id, 
      parseInt(limit), 
      parseInt(offset)
    );

    res.json({
      success: true,
      messages
    });
  } catch (error) {
    logger.error('Error getting conversation messages:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener mensajes'
    });
  }
});

// Enviar mensaje a una conversación
router.post('/conversations/:id/messages', [
  body('message').trim().isLength({ min: 1 }).withMessage('Message is required'),
  body('role').optional().isIn(['user', 'assistant']).withMessage('Invalid role')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Datos inválidos',
        details: errors.array()
      });
    }

    const { id } = req.params;
    const { message, role = 'assistant' } = req.body;

    const savedMessage = await channelUnifier.sendMessage(id, message, role);

    res.json({
      success: true,
      message: savedMessage
    });
  } catch (error) {
    logger.error('Error sending message:', error);
    res.status(500).json({
      success: false,
      error: 'Error al enviar mensaje'
    });
  }
});

// Configurar canal de WhatsApp
router.post('/config/whatsapp', [
  body('accessToken').notEmpty().withMessage('Access token is required'),
  body('phoneNumberId').notEmpty().withMessage('Phone number ID is required'),
  body('verifyToken').notEmpty().withMessage('Verify token is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Datos inválidos',
        details: errors.array()
      });
    }

    const userId = req.body.userId || 'demo-user';
    const { accessToken, phoneNumberId, verifyToken, webhookUrl } = req.body;

    const config = await prisma.channelConfig.upsert({
      where: {
        userId_channel: {
          userId,
          channel: 'whatsapp'
        }
      },
      update: {
        accessToken,
        phoneNumberId,
        verifyToken,
        webhookUrl,
        isActive: true,
        config: {
          accessToken,
          phoneNumberId,
          verifyToken
        }
      },
      create: {
        userId,
        channel: 'whatsapp',
        accessToken,
        phoneNumberId,
        verifyToken,
        webhookUrl,
        isActive: true,
        config: {
          accessToken,
          phoneNumberId,
          verifyToken
        }
      }
    });

    res.json({
      success: true,
      config: {
        id: config.id,
        channel: config.channel,
        isActive: config.isActive,
        webhookUrl: config.webhookUrl
      }
    });
  } catch (error) {
    logger.error('Error configuring WhatsApp:', error);
    res.status(500).json({
      success: false,
      error: 'Error al configurar WhatsApp'
    });
  }
});

// Configurar canal de Facebook
router.post('/config/facebook', [
  body('accessToken').notEmpty().withMessage('Access token is required'),
  body('pageId').notEmpty().withMessage('Page ID is required'),
  body('verifyToken').notEmpty().withMessage('Verify token is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Datos inválidos',
        details: errors.array()
      });
    }

    const userId = req.body.userId || 'demo-user';
    const { accessToken, pageId, verifyToken, webhookUrl } = req.body;

    const config = await prisma.channelConfig.upsert({
      where: {
        userId_channel: {
          userId,
          channel: 'facebook'
        }
      },
      update: {
        accessToken,
        pageId,
        verifyToken,
        webhookUrl,
        isActive: true,
        config: {
          accessToken,
          pageId,
          verifyToken
        }
      },
      create: {
        userId,
        channel: 'facebook',
        accessToken,
        pageId,
        verifyToken,
        webhookUrl,
        isActive: true,
        config: {
          accessToken,
          pageId,
          verifyToken
        }
      }
    });

    res.json({
      success: true,
      config: {
        id: config.id,
        channel: config.channel,
        isActive: config.isActive,
        webhookUrl: config.webhookUrl
      }
    });
  } catch (error) {
    logger.error('Error configuring Facebook:', error);
    res.status(500).json({
      success: false,
      error: 'Error al configurar Facebook'
    });
  }
});

// Webhook para WhatsApp
router.get('/webhook/whatsapp', async (req, res) => {
  try {
    const { 'hub.mode': mode, 'hub.token': token, 'hub.challenge': challenge } = req.query;
    
    const config = await prisma.channelConfig.findFirst({
      where: {
        channel: 'whatsapp',
        isActive: true
      }
    });

    if (!config) {
      return res.status(404).send('WhatsApp not configured');
    }

    const challengeResponse = await whatsappService.verifyWebhook(
      mode, 
      token, 
      challenge, 
      config.verifyToken
    );

    res.status(200).send(challengeResponse);
  } catch (error) {
    logger.error('WhatsApp webhook verification failed:', error);
    res.status(403).send('Verification failed');
  }
});

router.post('/webhook/whatsapp', async (req, res) => {
  try {
    await whatsappService.processWebhook(req.body, req.headers['x-hub-signature-256']);
    res.status(200).send('OK');
  } catch (error) {
    logger.error('WhatsApp webhook processing failed:', error);
    res.status(500).send('Error processing webhook');
  }
});

// Webhook para Facebook
router.get('/webhook/facebook', async (req, res) => {
  try {
    const { 'hub.mode': mode, 'hub.token': token, 'hub.challenge': challenge } = req.query;
    
    const config = await prisma.channelConfig.findFirst({
      where: {
        channel: 'facebook',
        isActive: true
      }
    });

    if (!config) {
      return res.status(404).send('Facebook not configured');
    }

    const challengeResponse = await facebookService.verifyWebhook(
      mode, 
      token, 
      challenge, 
      config.verifyToken
    );

    res.status(200).send(challengeResponse);
  } catch (error) {
    logger.error('Facebook webhook verification failed:', error);
    res.status(403).send('Verification failed');
  }
});

router.post('/webhook/facebook', async (req, res) => {
  try {
    await facebookService.processWebhook(req.body, req.headers['x-hub-signature']);
    res.status(200).send('OK');
  } catch (error) {
    logger.error('Facebook webhook processing failed:', error);
    res.status(500).send('Error processing webhook');
  }
});

// Obtener estadísticas de canales
router.get('/stats', async (req, res) => {
  try {
    const userId = req.query.userId || 'demo-user';
    const stats = await channelUnifier.getChannelStats(userId);

    res.json({
      success: true,
      stats
    });
  } catch (error) {
    logger.error('Error getting channel stats:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener estadísticas'
    });
  }
});

// Buscar conversaciones
router.get('/search', async (req, res) => {
  try {
    const userId = req.query.userId || 'demo-user';
    const { q: query, channel, status } = req.query;

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Query parameter is required'
      });
    }

    const results = await channelUnifier.searchConversations(userId, query, {
      channel,
      status
    });

    res.json({
      success: true,
      results
    });
  } catch (error) {
    logger.error('Error searching conversations:', error);
    res.status(500).json({
      success: false,
      error: 'Error en la búsqueda'
    });
  }
});

// Marcar conversación como leída
router.put('/conversations/:id/read', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.body.userId || 'demo-user';

    await channelUnifier.markAsRead(id, userId);

    res.json({
      success: true,
      message: 'Conversación marcada como leída'
    });
  } catch (error) {
    logger.error('Error marking as read:', error);
    res.status(500).json({
      success: false,
      error: 'Error al marcar como leída'
    });
  }
});

// Cerrar conversación
router.put('/conversations/:id/close', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.body.userId || 'demo-user';

    await channelUnifier.closeConversation(id, userId);

    res.json({
      success: true,
      message: 'Conversación cerrada'
    });
  } catch (error) {
    logger.error('Error closing conversation:', error);
    res.status(500).json({
      success: false,
      error: 'Error al cerrar conversación'
    });
  }
});

// Obtener configuraciones de canales
router.get('/config', async (req, res) => {
  try {
    const userId = req.query.userId || 'demo-user';

    const configs = await prisma.channelConfig.findMany({
      where: { userId },
      select: {
        id: true,
        channel: true,
        isActive: true,
        webhookUrl: true,
        createdAt: true,
        updatedAt: true
      }
    });

    res.json({
      success: true,
      configs
    });
  } catch (error) {
    logger.error('Error getting channel configs:', error);
    res.status(500).json({
      success: false,
      error: 'Error al obtener configuraciones'
    });
  }
});

module.exports = router;
