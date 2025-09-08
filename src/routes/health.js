const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { logger } = require('../utils/logger');

const router = express.Router();
const prisma = new PrismaClient();

// Health check endpoint
router.get('/', async (req, res) => {
  try {
    const health = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV || 'development',
      version: '1.0.0'
    };

    // Check database connection
    try {
      await prisma.$queryRaw`SELECT 1`;
      health.database = 'connected';
    } catch (error) {
      health.database = 'disconnected';
      health.status = 'degraded';
      logger.error('Database health check failed:', error);
    }

    // Check Groq API
    try {
      if (process.env.GROQ_API_KEY) {
        health.groq = 'configured';
      } else {
        health.groq = 'not_configured';
        health.status = 'degraded';
      }
    } catch (error) {
      health.groq = 'error';
      health.status = 'degraded';
    }

    // Check Shopify configuration
    try {
      if (process.env.SHOPIFY_API_KEY && process.env.SHOPIFY_API_SECRET) {
        health.shopify = 'configured';
      } else {
        health.shopify = 'not_configured';
        health.status = 'degraded';
      }
    } catch (error) {
      health.shopify = 'error';
      health.status = 'degraded';
    }

    const statusCode = health.status === 'ok' ? 200 : 503;
    res.status(statusCode).json(health);

  } catch (error) {
    logger.error('Health check error:', error);
    res.status(500).json({
      status: 'error',
      timestamp: new Date().toISOString(),
      error: 'Health check failed'
    });
  }
});

// Detailed system info (development only)
router.get('/info', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Not found' });
  }

  const info = {
    node_version: process.version,
    platform: process.platform,
    arch: process.arch,
    memory: process.memoryUsage(),
    cpu_usage: process.cpuUsage(),
    env_vars: {
      NODE_ENV: process.env.NODE_ENV,
      PORT: process.env.PORT,
      DATABASE_URL: process.env.DATABASE_URL ? '***configured***' : 'not_set',
      GROQ_API_KEY: process.env.GROQ_API_KEY ? '***configured***' : 'not_set',
      SHOPIFY_API_KEY: process.env.SHOPIFY_API_KEY ? '***configured***' : 'not_set'
    }
  };

  res.json(info);
});

module.exports = router;
