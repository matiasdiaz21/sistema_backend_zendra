const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const { logger } = require('./logger');

const prisma = new PrismaClient();

class AuthService {
  constructor() {
    this.JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-key';
    this.SALT_ROUNDS = 12;
    this.SESSION_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days
  }

  // Hash password
  async hashPassword(password) {
    return await bcrypt.hash(password, this.SALT_ROUNDS);
  }

  // Verify password
  async verifyPassword(password, hashedPassword) {
    return await bcrypt.compare(password, hashedPassword);
  }

  // Generate secure session token
  generateSessionToken() {
    return crypto.randomBytes(32).toString('hex');
  }

  // Create JWT token
  createJWT(payload) {
    return jwt.sign(payload, this.JWT_SECRET, { expiresIn: '7d' });
  }

  // Verify JWT token
  verifyJWT(token) {
    try {
      return jwt.verify(token, this.JWT_SECRET);
    } catch (error) {
      return null;
    }
  }

  // Register new user
  async register(email, password, name = null) {
    try {
      // Check if user already exists
      const existingUser = await prisma.user.findUnique({
        where: { email }
      });

      if (existingUser) {
        throw new Error('El usuario ya existe');
      }

      // Hash password
      const hashedPassword = await this.hashPassword(password);

      // Create user
      const user = await prisma.user.create({
        data: {
          email,
          password: hashedPassword,
          name,
          role: 'user',
          isActive: true,
          isVerified: false
        }
      });

      logger.info(`New user registered: ${email}`, { userId: user.id });

      // Return user without password
      const { password: _, ...userWithoutPassword } = user;
      return userWithoutPassword;

    } catch (error) {
      logger.error('Registration error:', error);
      throw error;
    }
  }

  // Login user
  async login(email, password, userAgent = null, ipAddress = null) {
    try {
      // Find user
      const user = await prisma.user.findUnique({
        where: { email }
      });

      if (!user) {
        throw new Error('Credenciales inválidas');
      }

      if (!user.isActive) {
        throw new Error('Cuenta desactivada');
      }

      // Verify password
      const isValidPassword = await this.verifyPassword(password, user.password);
      if (!isValidPassword) {
        throw new Error('Credenciales inválidas');
      }

      // Generate session token
      const sessionToken = this.generateSessionToken();
      const expiresAt = new Date(Date.now() + this.SESSION_DURATION);

      // Create session
      const session = await prisma.session.create({
        data: {
          userId: user.id,
          token: sessionToken,
          expiresAt,
          userAgent,
          ipAddress
        }
      });

      // Update last login
      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() }
      });

      logger.info(`User logged in: ${email}`, { 
        userId: user.id, 
        sessionId: session.id 
      });

      // Return user without password and session token
      const { password: _, ...userWithoutPassword } = user;
      return {
        user: userWithoutPassword,
        sessionToken,
        expiresAt
      };

    } catch (error) {
      logger.error('Login error:', error);
      throw error;
    }
  }

  // Verify session
  async verifySession(sessionToken) {
    try {
      if (!sessionToken) {
        return null;
      }

      const session = await prisma.session.findUnique({
        where: { token: sessionToken },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              name: true,
              role: true,
              isActive: true,
              isVerified: true,
              lastLoginAt: true,
              createdAt: true,
              updatedAt: true
            }
          }
        }
      });

      if (!session) {
        return null;
      }

      // Check if session is expired
      if (session.expiresAt < new Date()) {
        await this.logout(sessionToken);
        return null;
      }

      // Check if user is active
      if (!session.user.isActive) {
        await this.logout(sessionToken);
        return null;
      }

      return session.user;

    } catch (error) {
      logger.error('Session verification error:', error);
      return null;
    }
  }

  // Logout user
  async logout(sessionToken) {
    try {
      if (!sessionToken) {
        return;
      }

      await prisma.session.delete({
        where: { token: sessionToken }
      });

      logger.info('User logged out', { sessionToken: sessionToken.substring(0, 8) + '...' });

    } catch (error) {
      logger.error('Logout error:', error);
      // Don't throw error for logout
    }
  }

  // Logout all sessions for user
  async logoutAll(userId) {
    try {
      await prisma.session.deleteMany({
        where: { userId }
      });

      logger.info('All sessions logged out', { userId });

    } catch (error) {
      logger.error('Logout all error:', error);
      throw error;
    }
  }

  // Clean expired sessions
  async cleanExpiredSessions() {
    try {
      const result = await prisma.session.deleteMany({
        where: {
          expiresAt: {
            lt: new Date()
          }
        }
      });

      logger.info(`Cleaned ${result.count} expired sessions`);
      return result.count;

    } catch (error) {
      logger.error('Clean expired sessions error:', error);
      return 0;
    }
  }

  // Update user profile
  async updateProfile(userId, updates) {
    try {
      const allowedUpdates = ['name', 'email'];
      const filteredUpdates = {};

      for (const key of allowedUpdates) {
        if (updates[key] !== undefined) {
          filteredUpdates[key] = updates[key];
        }
      }

      if (Object.keys(filteredUpdates).length === 0) {
        throw new Error('No hay campos válidos para actualizar');
      }

      // If email is being updated, check if it's already taken
      if (filteredUpdates.email) {
        const existingUser = await prisma.user.findUnique({
          where: { email: filteredUpdates.email }
        });

        if (existingUser && existingUser.id !== userId) {
          throw new Error('El email ya está en uso');
        }
      }

      const user = await prisma.user.update({
        where: { id: userId },
        data: filteredUpdates,
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          isVerified: true,
          lastLoginAt: true,
          createdAt: true,
          updatedAt: true
        }
      });

      logger.info(`User profile updated: ${user.email}`, { userId });
      return user;

    } catch (error) {
      logger.error('Update profile error:', error);
      throw error;
    }
  }

  // Change password
  async changePassword(userId, currentPassword, newPassword) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId }
      });

      if (!user) {
        throw new Error('Usuario no encontrado');
      }

      // Verify current password
      const isValidPassword = await this.verifyPassword(currentPassword, user.password);
      if (!isValidPassword) {
        throw new Error('Contraseña actual incorrecta');
      }

      // Hash new password
      const hashedNewPassword = await this.hashPassword(newPassword);

      // Update password
      await prisma.user.update({
        where: { id: userId },
        data: { password: hashedNewPassword }
      });

      // Logout all other sessions
      await this.logoutAll(userId);

      logger.info(`Password changed for user: ${user.email}`, { userId });

    } catch (error) {
      logger.error('Change password error:', error);
      throw error;
    }
  }
}

module.exports = new AuthService();
