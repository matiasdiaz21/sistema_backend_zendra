const axios = require('axios');
const { PrismaClient } = require('@prisma/client');
const { logger } = require('../utils/logger');

const prisma = new PrismaClient();

class FacebookService {
    constructor() {
        this.baseURL = 'https://graph.facebook.com/v18.0';
    }

    async sendMessage(pageAccessToken, recipientId, message, messageType = 'text') {
        try {
            const payload = {
                recipient: { id: recipientId },
                message: {}
            };

            if (messageType === 'text') {
                payload.message.text = message;
            }

            const response = await axios.post(
                `${this.baseURL}/me/messages`,
                payload,
                {
                    headers: {
                        'Authorization': `Bearer ${pageAccessToken}`,
                        'Content-Type': 'application/json'
                    }
                }
            );

            logger.info('Facebook message sent successfully', {
                recipientId,
                messageId: response.data.message_id
            });

            return response.data;
        } catch (error) {
            logger.error('Error sending Facebook message:', error.response?.data || error.message);
            throw error;
        }
    }

    async processWebhook(body, signature) {
        try {
            if (body.object === 'page') {
                const entries = body.entry;
                
                for (const entry of entries) {
                    if (entry.messaging) {
                        for (const event of entry.messaging) {
                            await this.handleMessagingEvent(event, entry.id);
                        }
                    }
                }
            }
        } catch (error) {
            logger.error('Error processing Facebook webhook:', error);
            throw error;
        }
    }

    async handleMessagingEvent(event, pageId) {
        try {
            const senderId = event.sender.id;
            const pageId_str = pageId.toString();

            // Manejar diferentes tipos de eventos
            if (event.message) {
                await this.handleIncomingMessage(event, pageId_str);
            } else if (event.postback) {
                await this.handlePostback(event, pageId_str);
            }
        } catch (error) {
            logger.error('Error handling Facebook messaging event:', error);
        }
    }

    async handleIncomingMessage(event, pageId) {
        try {
            const senderId = event.sender.id;
            const messageText = event.message.text || '';
            const messageId = event.message.mid;
            const timestamp = event.timestamp;

            // Buscar o crear conversación
            let conversation = await prisma.conversation.findFirst({
                where: {
                    channel: 'facebook',
                    channelId: senderId,
                    status: 'active'
                }
            });

            if (!conversation) {
                // Obtener información del usuario
                const userInfo = await this.getUserInfo(senderId, pageId);
                
                conversation = await prisma.conversation.create({
                    data: {
                        channel: 'facebook',
                        channelId: senderId,
                        customerName: `${userInfo.first_name} ${userInfo.last_name}`,
                        sessionId: `facebook_${senderId}_${Date.now()}`,
                        status: 'active',
                        metadata: {
                            pageId: pageId,
                            userInfo: userInfo
                        }
                    }
                });
            }

            // Guardar mensaje del usuario
            await prisma.message.create({
                data: {
                    conversationId: conversation.id,
                    role: 'user',
                    content: messageText,
                    messageType: 'text',
                    externalId: messageId,
                    metadata: {
                        facebook: {
                            senderId: senderId,
                            timestamp: timestamp,
                            pageId: pageId
                        }
                    }
                }
            });

            // Actualizar última actividad
            await prisma.conversation.update({
                where: { id: conversation.id },
                data: { lastMessageAt: new Date() }
            });

            // Generar respuesta del bot
            await this.generateBotResponse(conversation, messageText, pageId);

        } catch (error) {
            logger.error('Error handling Facebook message:', error);
        }
    }

    async handlePostback(event, pageId) {
        try {
            const senderId = event.sender.id;
            const payload = event.postback.payload;
            const title = event.postback.title;

            // Tratar postback como mensaje de texto
            await this.handleIncomingMessage({
                sender: { id: senderId },
                message: { text: title || payload },
                timestamp: event.timestamp
            }, pageId);

        } catch (error) {
            logger.error('Error handling Facebook postback:', error);
        }
    }

    async generateBotResponse(conversation, userMessage, pageId) {
        try {
            // Integrar con Groq
            const { GroqService } = require('./groqService');
            const groqService = new GroqService();

            const intent = await groqService.classifyIntent(userMessage);
            const response = await groqService.generateResponse(userMessage, intent, {
                conversationId: conversation.id,
                channel: 'facebook'
            });

            // Guardar respuesta del bot
            await prisma.message.create({
                data: {
                    conversationId: conversation.id,
                    role: 'assistant',
                    content: response,
                    intent: intent.intent,
                    confidence: intent.confidence
                }
            });

            // Enviar respuesta por Facebook
            const channelConfig = await prisma.channelConfig.findFirst({
                where: {
                    channel: 'facebook',
                    pageId: pageId,
                    isActive: true
                }
            });

            if (channelConfig) {
                await this.sendMessage(
                    channelConfig.accessToken,
                    conversation.channelId,
                    response
                );
            }

        } catch (error) {
            logger.error('Error generating Facebook bot response:', error);
        }
    }

    async getUserInfo(userId, pageAccessToken) {
        try {
            const response = await axios.get(
                `${this.baseURL}/${userId}`,
                {
                    params: {
                        fields: 'first_name,last_name,profile_pic',
                        access_token: pageAccessToken
                    }
                }
            );

            return response.data;
        } catch (error) {
            logger.error('Error getting Facebook user info:', error);
            return {
                first_name: 'Usuario',
                last_name: 'Facebook'
            };
        }
    }

    async verifyWebhook(mode, token, challenge, verifyToken) {
        if (mode === 'subscribe' && token === verifyToken) {
            logger.info('Facebook webhook verified successfully');
            return challenge;
        } else {
            logger.warn('Facebook webhook verification failed');
            throw new Error('Webhook verification failed');
        }
    }

    async setWebhook(pageAccessToken, webhookUrl, verifyToken) {
        try {
            const response = await axios.post(
                `${this.baseURL}/me/subscribed_apps`,
                {},
                {
                    headers: {
                        'Authorization': `Bearer ${pageAccessToken}`
                    }
                }
            );

            logger.info('Facebook webhook configured successfully');
            return response.data;
        } catch (error) {
            logger.error('Error setting Facebook webhook:', error);
            throw error;
        }
    }

    async getPageInfo(pageAccessToken) {
        try {
            const response = await axios.get(
                `${this.baseURL}/me`,
                {
                    params: {
                        fields: 'name,id,category',
                        access_token: pageAccessToken
                    }
                }
            );

            return response.data;
        } catch (error) {
            logger.error('Error getting Facebook page info:', error);
            throw error;
        }
    }
}

module.exports = { FacebookService };
