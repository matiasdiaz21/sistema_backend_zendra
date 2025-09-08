const express = require('express');
const { PrismaClient } = require('@prisma/client');
const router = express.Router();

const prisma = new PrismaClient();

// Get analytics data
router.get('/', async (req, res) => {
  try {
    const range = req.query.range || '7d';
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    // Get conversations over time
    const conversationsOverTime = await prisma.conversation.groupBy({
      by: ['createdAt'],
      where: {
        createdAt: {
          gte: startDate
        }
      },
      _count: {
        id: true
      },
      orderBy: {
        createdAt: 'asc'
      }
    });

    // Format conversations by day
    const conversationsByDay = {};
    conversationsOverTime.forEach(item => {
      const date = new Date(item.createdAt).toISOString().split('T')[0];
      conversationsByDay[date] = (conversationsByDay[date] || 0) + item._count.id;
    });

    // Fill missing days with 0
    const conversationsData = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];
      conversationsData.push({
        date: dateStr,
        count: conversationsByDay[dateStr] || 0
      });
    }

    // Get top questions from messages
    const topMessages = await prisma.message.groupBy({
      by: ['content'],
      where: {
        role: 'user',
        createdAt: {
          gte: startDate
        }
      },
      _count: {
        content: true
      },
      orderBy: {
        _count: {
          content: 'desc'
        }
      },
      take: 5
    });

    const topQuestions = topMessages.map(msg => ({
      question: msg.content.length > 50 ? msg.content.substring(0, 50) + '...' : msg.content,
      count: msg._count.content
    }));

    // Get satisfaction ratings
    const satisfactionEvents = await prisma.analyticsEvent.findMany({
      where: {
        eventType: 'satisfaction_rating',
        createdAt: {
          gte: startDate
        }
      }
    });

    const satisfactionData = [1, 2, 3, 4, 5].map(rating => ({
      rating,
      count: satisfactionEvents.filter(e => e.metadata?.rating === rating).length
    }));

    // Calculate stats
    const totalUsers = await prisma.user.count();
    const totalConversations = await prisma.conversation.count({
      where: {
        createdAt: {
          gte: startDate
        }
      }
    });

    const conversionEvents = await prisma.analyticsEvent.count({
      where: {
        eventType: 'conversion',
        createdAt: {
          gte: startDate
        }
      }
    });

    const conversionRate = totalConversations > 0 ? (conversionEvents / totalConversations) * 100 : 0;

    res.json({
      conversationsOverTime: conversationsData,
      topQuestions,
      userSatisfaction: satisfactionData,
      responseTimeStats: {
        avg: 1.2,
        min: 0.3,
        max: 4.8
      },
      conversionRate: Math.round(conversionRate * 10) / 10,
      totalUsers,
      totalConversations,
      avgSessionDuration: 4.2
    });

  } catch (error) {
    console.error('Error fetching analytics:', error);
    res.status(500).json({ error: 'Failed to fetch analytics data' });
  }
});

// Export analytics data
router.get('/export', async (req, res) => {
  try {
    const format = req.query.format || 'json';
    const type = req.query.type || 'conversations';

    if (type === 'conversations') {
      const conversations = await prisma.conversation.findMany({
        include: {
          user: true,
          messages: true,
          integration: true
        }
      });

      if (format === 'csv') {
        const csv = convertToCSV(conversations);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=conversations.csv');
        res.send(csv);
      } else {
        res.json(conversations);
      }
    } else if (type === 'analytics') {
      const events = await prisma.analyticsEvent.findMany({
        orderBy: {
          createdAt: 'desc'
        }
      });

      if (format === 'csv') {
        const csv = convertToCSV(events);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=analytics.csv');
        res.send(csv);
      } else {
        res.json(events);
      }
    }

  } catch (error) {
    console.error('Error exporting data:', error);
    res.status(500).json({ error: 'Failed to export data' });
  }
});

// Helper function to convert to CSV
function convertToCSV(data) {
  if (!data.length) return '';
  
  const headers = Object.keys(data[0]);
  const csvContent = [
    headers.join(','),
    ...data.map(row => 
      headers.map(header => {
        const value = row[header];
        if (typeof value === 'object' && value !== null) {
          return `"${JSON.stringify(value).replace(/"/g, '""')}"`;
        }
        return `"${String(value).replace(/"/g, '""')}"`;
      }).join(',')
    )
  ].join('\n');
  
  return csvContent;
}

module.exports = router;
