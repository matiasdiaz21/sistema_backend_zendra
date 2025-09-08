const express = require('express');
const { PrismaClient } = require('@prisma/client');
const router = express.Router();

const prisma = new PrismaClient();

// Get dashboard statistics
router.get('/stats', async (req, res) => {
  try {
    // Get total conversations
    const totalConversations = await prisma.conversation.count();
    
    // Get active users (users with conversations in last 24 hours)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    
    const activeUsers = await prisma.conversation.count({
      where: {
        createdAt: {
          gte: yesterday
        }
      },
      distinct: ['userId']
    });

    // Get today's conversations
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const todayConversations = await prisma.conversation.count({
      where: {
        createdAt: {
          gte: today
        }
      }
    });

    // Get conversion events (mock data for now)
    const conversions = await prisma.analyticsEvent.count({
      where: {
        eventType: 'conversion',
        createdAt: {
          gte: today
        }
      }
    });

    // Calculate average response time from messages
    const avgResponseTime = await prisma.message.aggregate({
      where: {
        role: 'assistant',
        createdAt: {
          gte: yesterday
        }
      },
      _avg: {
        id: true // This is a placeholder - in real implementation, you'd track response times
      }
    });

    // Get user satisfaction from analytics events
    const satisfactionEvents = await prisma.analyticsEvent.findMany({
      where: {
        eventType: 'satisfaction_rating',
        createdAt: {
          gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) // Last 30 days
        }
      }
    });

    const avgSatisfaction = satisfactionEvents.length > 0 
      ? satisfactionEvents.reduce((sum, event) => sum + (event.metadata?.rating || 0), 0) / satisfactionEvents.length
      : 4.7; // Default value

    res.json({
      totalChats: totalConversations,
      activeUsers: activeUsers,
      conversions: conversions,
      responseTime: 1.2, // Mock value - implement proper tracking
      satisfaction: avgSatisfaction,
      todayChats: todayConversations
    });

  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard statistics' });
  }
});

// Get recent activity
router.get('/activity', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    
    // Get recent conversations
    const recentConversations = await prisma.conversation.findMany({
      take: limit,
      orderBy: {
        updatedAt: 'desc'
      },
      include: {
        user: true,
        integration: true,
        messages: {
          take: 1,
          orderBy: {
            createdAt: 'desc'
          }
        }
      }
    });

    // Get recent analytics events
    const recentEvents = await prisma.analyticsEvent.findMany({
      take: limit,
      orderBy: {
        createdAt: 'desc'
      }
    });

    // Combine and format activity
    const activity = [];
    
    recentConversations.forEach(conv => {
      activity.push({
        id: `conv-${conv.id}`,
        type: 'chat',
        message: 'Nueva conversación iniciada',
        time: getTimeAgo(conv.createdAt),
        user: conv.user?.name || `Usuario #${conv.userId}`,
        metadata: {
          conversationId: conv.id,
          store: conv.integration?.name || 'Tienda desconocida'
        }
      });
    });

    recentEvents.forEach(event => {
      let message = 'Evento registrado';
      if (event.eventType === 'conversion') message = 'Producto agregado al carrito';
      if (event.eventType === 'integration') message = 'Nueva tienda integrada';
      if (event.eventType === 'satisfaction_rating') message = 'Calificación recibida';

      activity.push({
        id: `event-${event.id}`,
        type: event.eventType,
        message,
        time: getTimeAgo(event.createdAt),
        user: event.userId || 'Sistema',
        metadata: event.metadata
      });
    });

    // Sort by time and limit
    activity.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    res.json(activity.slice(0, limit));

  } catch (error) {
    console.error('Error fetching recent activity:', error);
    res.status(500).json({ error: 'Failed to fetch recent activity' });
  }
});

// Helper function to calculate time ago
function getTimeAgo(date) {
  const now = new Date();
  const diff = now - new Date(date);
  const minutes = Math.floor(diff / 60000);
  
  if (minutes < 1) return 'Ahora';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

module.exports = router;
