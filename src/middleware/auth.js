const authService = require('../utils/auth');
const { logger } = require('../utils/logger');

// Authentication middleware
const authenticate = async (req, res, next) => {
  try {
    // Get session token from cookie
    const sessionToken = req.cookies?.sessionToken;
    
    if (!sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'No autenticado',
        code: 'NO_SESSION'
      });
    }

    // Verify session
    const user = await authService.verifySession(sessionToken);
    
    if (!user) {
      // Clear invalid cookie
      res.clearCookie('sessionToken');
      return res.status(401).json({
        success: false,
        error: 'Sesión inválida o expirada',
        code: 'INVALID_SESSION'
      });
    }

    // Add user to request
    req.user = user;
    next();

  } catch (error) {
    logger.error('Authentication middleware error:', error);
    res.status(500).json({
      success: false,
      error: 'Error de autenticación'
    });
  }
};

// Optional authentication middleware (doesn't fail if no auth)
const optionalAuth = async (req, res, next) => {
  try {
    const sessionToken = req.cookies?.sessionToken;
    
    if (sessionToken) {
      const user = await authService.verifySession(sessionToken);
      if (user) {
        req.user = user;
      }
    }
    
    next();
  } catch (error) {
    logger.error('Optional auth middleware error:', error);
    next(); // Continue without auth
  }
};

// Role-based authorization middleware
const authorize = (roles = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'No autenticado'
      });
    }

    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: 'No autorizado',
        code: 'INSUFFICIENT_PERMISSIONS'
      });
    }

    next();
  };
};

// Admin only middleware
const adminOnly = authorize(['admin', 'super_admin']);

// Super admin only middleware
const superAdminOnly = authorize(['super_admin']);

module.exports = {
  authenticate,
  optionalAuth,
  authorize,
  adminOnly,
  superAdminOnly
};
