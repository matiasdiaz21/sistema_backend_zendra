const axios = require('axios');
const { PrismaClient } = require('@prisma/client');
const { logger } = require('../utils/logger');

const prisma = new PrismaClient();

class WhatsAppService {
    constructor() {
        this.baseURL = 'https://graph.facebook.com/v18.0';
    }

    async sendMessage(phoneNumberId, accessToken, to, message, messageType = 'text') {
        try {
            const payload = {
                messaging_product: 'whatsapp',
                to: to,
                type: messageType
            };

            if (messageType === 'text') {
                payload.text = { body: message };
            }

            const response = await axios.post(
                `${this.baseURL}/${phoneNumberId}/messages`,
                payload,
                {
                    headers: {
                        'Authorization': `Bearer ${accessToken}`,
                        'Content-Type': 'application/json'
                    }
                }
            );

            logger.info('WhatsApp message sent successfully', {
                to,
                messageId: response.data.messages[0].id
            });

            return response.data;
        } catch (error) {
            logger.error('Error sending WhatsApp message:', error.response?.data || error.message);
            throw error;
        }
    }

    async processWebhook(body, signature) {
        try {
            // Verificar webhook signature si es necesario
            if (body.object === 'whatsapp_business_account') {
                const changes = body.entry[0].changes;
                
                for (const change of changes) {
                    if (change.field === 'messages') {
                        await this.processMessages(change.value);
                    }
                }
            }
        } catch (error) {
            logger.error('Error processing WhatsApp webhook:', error);
            throw error;
        }
    }

    async processMessages(value) {
        const { messages, contacts, metadata } = value;

        if (messages) {
            for (const message of messages) {
                await this.handleIncomingMessage(message, contacts, metadata);
            }
        }
    }

    async handleIncomingMessage(message, contacts, metadata) {
        try {
            const phoneNumber = message.from;
            const messageText = message.text?.body || '';
            const messageType = message.type;
            const messageId = message.id;

            // Buscar o crear conversación
            let conversation = await prisma.conversation.findFirst({
                where: {
                    channel: 'whatsapp',
                    channelId: phoneNumber,
                    status: 'active'
                }
            });

            if (!conversation) {
                // Obtener información del contacto
                const contact = contacts?.find(c => c.wa_id === phoneNumber);
                
                conversation = await prisma.conversation.create({
                    data: {
                        channel: 'whatsapp',
                        channelId: phoneNumber,
                        customerName: contact?.profile?.name || phoneNumber,
                        customerPhone: phoneNumber,
                        sessionId: `whatsapp_${phoneNumber}_${Date.now()}`,
                        status: 'active'
                    }
                });
            }

            // Guardar mensaje del usuario
            await prisma.message.create({
                data: {
                    conversationId: conversation.id,
                    role: 'user',
                    content: messageText,
                    messageType: messageType,
                    externalId: messageId,
                    metadata: {
                        whatsapp: {
                            from: phoneNumber,
                            timestamp: message.timestamp
                        }
                    }
                }
            });

            // Actualizar última actividad de la conversación
            await prisma.conversation.update({
                where: { id: conversation.id },
                data: { lastMessageAt: new Date() }
            });

            // Procesar respuesta del chatbot
            await this.generateBotResponse(conversation, messageText, metadata);

        } catch (error) {
            logger.error('Error handling WhatsApp message:', error);
        }
    }

    async generateBotResponse(conversation, userMessage, metadata) {
        try {
            // Aquí integraremos con el servicio de Groq existente
            const { GroqService } = require('./groqService');
            const groqService = new GroqService();

            // Clasificar intención
            const intent = await groqService.classifyIntent(userMessage);
            
            // Generar respuesta
            const response = await groqService.generateResponse(userMessage, intent, {
                conversationId: conversation.id,
                channel: 'whatsapp'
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

            // Enviar respuesta por WhatsApp
            const channelConfig = await prisma.channelConfig.findFirst({
                where: {
                    channel: 'whatsapp',
                    isActive: true
                }
            });

            if (channelConfig) {
                await this.sendMessage(
                    channelConfig.phoneNumberId,
                    channelConfig.accessToken,
                    conversation.channelId,
                    response
                );
            }

        } catch (error) {
            logger.error('Error generating WhatsApp bot response:', error);
        }
    }

    async verifyWebhook(mode, token, challenge, verifyToken) {
        if (mode === 'subscribe' && token === verifyToken) {
            logger.info('WhatsApp webhook verified successfully');
            return challenge;
        } else {
            logger.warn('WhatsApp webhook verification failed');
            throw new Error('Webhook verification failed');
        }
    }

    async getPhoneNumbers(accessToken, businessAccountId) {
        try {
            const response = await axios.get(
                `${this.baseURL}/${businessAccountId}/phone_numbers`,
                {
                    headers: {
                        'Authorization': `Bearer ${accessToken}`
                    }
                }
            );

            return response.data.data;
        } catch (error) {
            logger.error('Error getting WhatsApp phone numbers:', error);
            throw error;
        }
    }
}

module.exports = { WhatsAppService };
