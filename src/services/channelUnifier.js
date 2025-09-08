const { PrismaClient } = require('@prisma/client');
const { WhatsAppService } = require('./whatsappService');
const { FacebookService } = require('./facebookService');
const { logger } = require('../utils/logger');

const prisma = new PrismaClient();

class ChannelUnifier {
    constructor() {
        this.whatsappService = new WhatsAppService();
        this.facebookService = new FacebookService();
        this.channels = {
            whatsapp: this.whatsappService,
            facebook: this.facebookService,
            web: null // El web chat se maneja directamente
        };
    }

    async getAllConversations(userId, filters = {}) {
        try {
            const where = {
                userId: userId,
                status: filters.status || 'active'
            };

            if (filters.channel) {
                where.channel = filters.channel;
            }

            const conversations = await prisma.conversation.findMany({
                where,
                include: {
                    messages: {
                        orderBy: { createdAt: 'desc' },
                        take: 1 // Solo el último mensaje para la lista
                    }
                },
                orderBy: { lastMessageAt: 'desc' }
            });

            return conversations.map(conv => ({
                id: conv.id,
                channel: conv.channel,
                channelId: conv.channelId,
                customerName: conv.customerName || this.getDefaultCustomerName(conv.channel, conv.channelId),
                customerPhone: conv.customerPhone,
                customerEmail: conv.customerEmail,
                status: conv.status,
                lastMessage: conv.messages[0]?.content || '',
                lastMessageAt: conv.lastMessageAt,
                unreadCount: 0, // TODO: Implementar conteo de no leídos
                avatar: this.getChannelAvatar(conv.channel),
                channelIcon: this.getChannelIcon(conv.channel)
            }));
        } catch (error) {
            logger.error('Error getting unified conversations:', error);
            throw error;
        }
    }

    async getConversationMessages(conversationId, limit = 50, offset = 0) {
        try {
            const messages = await prisma.message.findMany({
                where: { conversationId },
                orderBy: { createdAt: 'desc' },
                take: limit,
                skip: offset
            });

            return messages.reverse().map(msg => ({
                id: msg.id,
                role: msg.role,
                content: msg.content,
                messageType: msg.messageType,
                attachments: msg.attachments,
                timestamp: msg.createdAt,
                intent: msg.intent,
                confidence: msg.confidence
            }));
        } catch (error) {
            logger.error('Error getting conversation messages:', error);
            throw error;
        }
    }

    async sendMessage(conversationId, message, role = 'assistant') {
        try {
            const conversation = await prisma.conversation.findUnique({
                where: { id: conversationId }
            });

            if (!conversation) {
                throw new Error('Conversation not found');
            }

            // Guardar mensaje en la base de datos
            const savedMessage = await prisma.message.create({
                data: {
                    conversationId,
                    role,
                    content: message,
                    messageType: 'text'
                }
            });

            // Actualizar última actividad
            await prisma.conversation.update({
                where: { id: conversationId },
                data: { lastMessageAt: new Date() }
            });

            // Enviar por el canal correspondiente si es respuesta del asistente
            if (role === 'assistant' && conversation.channel !== 'web') {
                await this.sendToChannel(conversation, message);
            }

            return savedMessage;
        } catch (error) {
            logger.error('Error sending unified message:', error);
            throw error;
        }
    }

    async sendToChannel(conversation, message) {
        try {
            const channelService = this.channels[conversation.channel];
            if (!channelService) {
                logger.warn(`No service available for channel: ${conversation.channel}`);
                return;
            }

            const channelConfig = await prisma.channelConfig.findFirst({
                where: {
                    channel: conversation.channel,
                    isActive: true
                }
            });

            if (!channelConfig) {
                logger.warn(`No active config found for channel: ${conversation.channel}`);
                return;
            }

            switch (conversation.channel) {
                case 'whatsapp':
                    await channelService.sendMessage(
                        channelConfig.phoneNumberId,
                        channelConfig.accessToken,
                        conversation.channelId,
                        message
                    );
                    break;

                case 'facebook':
                    await channelService.sendMessage(
                        channelConfig.accessToken,
                        conversation.channelId,
                        message
                    );
                    break;

                default:
                    logger.warn(`Unknown channel: ${conversation.channel}`);
            }
        } catch (error) {
            logger.error('Error sending to channel:', error);
        }
    }

    async getChannelStats(userId) {
        try {
            const stats = await prisma.conversation.groupBy({
                by: ['channel'],
                where: {
                    userId,
                    createdAt: {
                        gte: new Date(Date.now() - 24 * 60 * 60 * 1000) // Últimas 24 horas
                    }
                },
                _count: {
                    id: true
                }
            });

            const totalMessages = await prisma.message.count({
                where: {
                    conversation: {
                        userId
                    },
                    createdAt: {
                        gte: new Date(Date.now() - 24 * 60 * 60 * 1000)
                    }
                }
            });

            return {
                conversationsByChannel: stats.reduce((acc, stat) => {
                    acc[stat.channel] = stat._count.id;
                    return acc;
                }, {}),
                totalMessages,
                totalConversations: stats.reduce((sum, stat) => sum + stat._count.id, 0)
            };
        } catch (error) {
            logger.error('Error getting channel stats:', error);
            throw error;
        }
    }

    async markAsRead(conversationId, userId) {
        try {
            // TODO: Implementar sistema de mensajes leídos/no leídos
            await prisma.conversation.update({
                where: { 
                    id: conversationId,
                    userId
                },
                data: { 
                    updatedAt: new Date() 
                }
            });
        } catch (error) {
            logger.error('Error marking conversation as read:', error);
            throw error;
        }
    }

    async closeConversation(conversationId, userId) {
        try {
            await prisma.conversation.update({
                where: { 
                    id: conversationId,
                    userId
                },
                data: { 
                    status: 'closed',
                    updatedAt: new Date()
                }
            });
        } catch (error) {
            logger.error('Error closing conversation:', error);
            throw error;
        }
    }

    getDefaultCustomerName(channel, channelId) {
        switch (channel) {
            case 'whatsapp':
                return `WhatsApp ${channelId.slice(-4)}`;
            case 'facebook':
                return `Facebook User`;
            case 'web':
                return `Visitante Web`;
            default:
                return `Usuario ${channel}`;
        }
    }

    getChannelAvatar(channel) {
        const avatars = {
            whatsapp: '/icons/whatsapp-avatar.png',
            facebook: '/icons/facebook-avatar.png',
            web: '/icons/web-avatar.png'
        };
        return avatars[channel] || '/icons/default-avatar.png';
    }

    getChannelIcon(channel) {
        const icons = {
            whatsapp: '📱',
            facebook: '📘',
            web: '🌐'
        };
        return icons[channel] || '💬';
    }

    async searchConversations(userId, query, filters = {}) {
        try {
            const where = {
                userId,
                OR: [
                    {
                        customerName: {
                            contains: query,
                            mode: 'insensitive'
                        }
                    },
                    {
                        messages: {
                            some: {
                                content: {
                                    contains: query,
                                    mode: 'insensitive'
                                }
                            }
                        }
                    }
                ]
            };

            if (filters.channel) {
                where.channel = filters.channel;
            }

            if (filters.status) {
                where.status = filters.status;
            }

            const conversations = await prisma.conversation.findMany({
                where,
                include: {
                    messages: {
                        orderBy: { createdAt: 'desc' },
                        take: 1
                    }
                },
                orderBy: { lastMessageAt: 'desc' }
            });

            return conversations.map(conv => ({
                id: conv.id,
                channel: conv.channel,
                customerName: conv.customerName || this.getDefaultCustomerName(conv.channel, conv.channelId),
                lastMessage: conv.messages[0]?.content || '',
                lastMessageAt: conv.lastMessageAt,
                channelIcon: this.getChannelIcon(conv.channel)
            }));
        } catch (error) {
            logger.error('Error searching conversations:', error);
            throw error;
        }
    }
}

module.exports = { ChannelUnifier };
