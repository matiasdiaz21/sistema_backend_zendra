const express = require('express');
const router = express.Router();
const authService = require('../utils/auth');
const { authenticate } = require('../middleware/auth');
const { logger } = require('../utils/logger');

// Validation helpers
const validateEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

const validatePassword = (password) => {
  return password && password.length >= 8;
};

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;

    // Validation
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email y contraseña son requeridos'
      });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({
        success: false,
        error: 'Email inválido'
      });
    }

    if (!validatePassword(password)) {
      return res.status(400).json({
        success: false,
        error: 'La contraseña debe tener al menos 8 caracteres'
      });
    }

    // Register user
    const user = await authService.register(email, password, name);

    res.status(201).json({
      success: true,
      message: 'Usuario registrado exitosamente',
      user
    });

  } catch (error) {
    logger.error('Registration endpoint error:', error);
    
    if (error.message === 'El usuario ya existe') {
      return res.status(409).json({
        success: false,
        error: error.message
      });
    }

    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validation
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email y contraseña son requeridos'
      });
    }

    // Get client info
    const userAgent = req.get('User-Agent');
    const ipAddress = req.ip || req.connection.remoteAddress;

    // Login user
    const result = await authService.login(email, password, userAgent, ipAddress);

    // Set secure HTTP-only cookie
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: '/'
    };

    res.cookie('sessionToken', result.sessionToken, cookieOptions);

    res.json({
      success: true,
      message: 'Login exitoso',
      user: result.user
    });

  } catch (error) {
    logger.error('Login endpoint error:', error);
    
    if (error.message.includes('Credenciales inválidas') || 
        error.message.includes('Cuenta desactivada')) {
      return res.status(401).json({
        success: false,
        error: error.message
      });
    }

    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// POST /api/auth/logout
router.post('/logout', authenticate, async (req, res) => {
  try {
    const sessionToken = req.cookies?.sessionToken;
    
    if (sessionToken) {
      await authService.logout(sessionToken);
    }

    // Clear cookie
    res.clearCookie('sessionToken');

    res.json({
      success: true,
      message: 'Logout exitoso'
    });

  } catch (error) {
    logger.error('Logout endpoint error:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  try {
    res.json({
      success: true,
      user: req.user
    });
  } catch (error) {
    logger.error('Me endpoint error:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// PUT /api/auth/profile
router.put('/profile', authenticate, async (req, res) => {
  try {
    const { name, email } = req.body;
    const updates = {};

    if (name !== undefined) updates.name = name;
    if (email !== undefined) {
      if (!validateEmail(email)) {
        return res.status(400).json({
          success: false,
          error: 'Email inválido'
        });
      }
      updates.email = email;
    }

    const user = await authService.updateProfile(req.user.id, updates);

    res.json({
      success: true,
      message: 'Perfil actualizado exitosamente',
      user
    });

  } catch (error) {
    logger.error('Update profile endpoint error:', error);
    
    if (error.message === 'El email ya está en uso') {
      return res.status(409).json({
        success: false,
        error: error.message
      });
    }

    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// PUT /api/auth/password
router.put('/password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        error: 'Contraseña actual y nueva son requeridas'
      });
    }

    if (!validatePassword(newPassword)) {
      return res.status(400).json({
        success: false,
        error: 'La nueva contraseña debe tener al menos 8 caracteres'
      });
    }

    await authService.changePassword(req.user.id, currentPassword, newPassword);

    res.json({
      success: true,
      message: 'Contraseña cambiada exitosamente'
    });

  } catch (error) {
    logger.error('Change password endpoint error:', error);
    
    if (error.message === 'Contraseña actual incorrecta') {
      return res.status(400).json({
        success: false,
        error: error.message
      });
    }

    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// POST /api/auth/logout-all
router.post('/logout-all', authenticate, async (req, res) => {
  try {
    await authService.logoutAll(req.user.id);

    // Clear current cookie
    res.clearCookie('sessionToken');

    res.json({
      success: true,
      message: 'Todas las sesiones cerradas exitosamente'
    });

  } catch (error) {
    logger.error('Logout all endpoint error:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

// GET /api/auth/check
router.get('/check', async (req, res) => {
  try {
    const sessionToken = req.cookies?.sessionToken;
    
    if (!sessionToken) {
      return res.json({
        success: true,
        authenticated: false
      });
    }

    const user = await authService.verifySession(sessionToken);
    
    if (!user) {
      res.clearCookie('sessionToken');
      return res.json({
        success: true,
        authenticated: false
      });
    }

    res.json({
      success: true,
      authenticated: true,
      user
    });

  } catch (error) {
    logger.error('Auth check endpoint error:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
});

module.exports = router;
