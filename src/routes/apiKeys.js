const express = require('express');
const { PrismaClient } = require('@prisma/client');
const crypto = require('crypto');
const router = express.Router();
const { authenticate } = require('../middleware/auth');

const prisma = new PrismaClient();

// Generate a secure API key
function generateApiKey() {
  return 'cb_' + crypto.randomBytes(32).toString('hex');
}

// Validate domain format
function isValidDomain(domain) {
  if (domain === 'localhost' || domain.includes('localhost:')) return true;
  const domainRegex = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/i;
  return domainRegex.test(domain);
}

// Get all API keys for the authenticated user
router.get('/', authenticate, async (req, res) => {
  try {
    const apiKeys = await prisma.apiKey.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(apiKeys);
  } catch (error) {
    console.error('Error fetching API keys:', error);
    res.status(500).json({ error: 'Failed to fetch API keys' });
  }
});

// Get API key by domain
router.get('/domain/:domain', authenticate, async (req, res) => {
  try {
    const { domain } = req.params;
    const apiKey = await prisma.apiKey.findFirst({
      where: { userId: req.user.id, domain }
    });
    
    if (!apiKey) {
      return res.status(404).json({ error: 'API key not found for this domain' });
    }
    
    res.json(apiKey);
  } catch (error) {
    console.error('Error fetching API key by domain:', error);
    res.status(500).json({ error: 'Failed to fetch API key' });
  }
});

// Create a new API key for a domain
router.post('/', authenticate, async (req, res) => {
  try {
    const { domain, name } = req.body;
    
    if (!domain) {
      return res.status(400).json({ error: 'Domain is required' });
    }

    // Clean up domain format
    let cleanDomain = domain.toLowerCase().trim();
    
    // Remove protocol if present
    cleanDomain = cleanDomain.replace(/^https?:\/\//, '');
    
    // Remove path and query parameters
    cleanDomain = cleanDomain.split('/')[0];
    
    // Remove port if present
    cleanDomain = cleanDomain.split(':')[0];
    
    // Validate domain format
    if (!isValidDomain(cleanDomain)) {
      return res.status(400).json({ 
        error: 'Invalid domain format. Please enter a valid domain (e.g., example.com)' 
      });
    }
    
    // Check if API key already exists for this domain
    const existingKey = await prisma.apiKey.findFirst({
      where: {
        userId: req.user.id,
        domain: cleanDomain
      }
    });

    if (existingKey) {
      return res.status(400).json({ 
        error: 'An API key already exists for this domain. Please update the existing key instead.' 
      });
    }

    // Create new API key
    const apiKey = await prisma.apiKey.create({
      data: {
        userId: req.user.id,
        keyValue: generateApiKey(),
        domain: cleanDomain,
        name: name || `API Key for ${cleanDomain}`,
        isActive: true,
        usageCount: 0
      }
    });

    // Return the API key (only shown once)
    const response = {
      ...apiKey,
      keyValue: `cb_${apiKey.keyValue}`, // Add prefix for display
      message: 'Please save this API key securely. It will not be shown again.'
    };

    res.status(201).json(response);
  } catch (error) {
    console.error('Error creating API key:', error);
    res.status(500).json({ error: 'Failed to create API key' });
  }
});

// Update an API key
router.put('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, isActive, domain } = req.body;
    
    // Check if the API key exists and belongs to the user
    const existingKey = await prisma.apiKey.findFirst({
      where: { id, userId: req.user.id }
    });
    
    if (!existingKey) {
      return res.status(404).json({ error: 'API key not found' });
    }
    
    const updateData = { updatedAt: new Date() };
    
    // Only update name if provided
    if (name !== undefined) updateData.name = name;
    
    // Only update isActive if provided
    if (isActive !== undefined) updateData.isActive = isActive;
    
    // If domain is being updated, validate it
    if (domain && domain !== existingKey.domain) {
      let cleanDomain = domain.toLowerCase().trim();
      cleanDomain = cleanDomain.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      
      if (!isValidDomain(cleanDomain)) {
        return res.status(400).json({ 
          error: 'Invalid domain format. Please enter a valid domain (e.g., example.com)' 
        });
      }
      
      // Check if another key already uses this domain
      const domainInUse = await prisma.apiKey.findFirst({
        where: {
          userId: req.user.id,
          domain: cleanDomain,
          NOT: { id }
        }
      });
      
      if (domainInUse) {
        return res.status(400).json({ 
          error: 'Another API key already exists for this domain' 
        });
      }
      
      updateData.domain = cleanDomain;
    }
    
    const updatedKey = await prisma.apiKey.update({
      where: { id },
      data: updateData
    });
    
    // Don't return the full key value for security
    const { keyValue, ...safeKey } = updatedKey;
    
    res.json({
      ...safeKey,
      message: 'API key updated successfully'
    });
  } catch (error) {
    console.error('Error updating API key:', error);
    res.status(500).json({ error: 'Failed to update API key' });
  }
});

// Delete an API key
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verify the API key exists and belongs to the user
    const key = await prisma.apiKey.findFirst({
      where: { id, userId: req.user.id }
    });
    
    if (!key) {
      return res.status(404).json({ error: 'API key not found' });
    }
    
    await prisma.apiKey.delete({
      where: { id }
    });
    
    res.json({ 
      success: true,
      message: `API key for ${key.domain} has been deleted`
    });
  } catch (error) {
    console.error('Error deleting API key:', error);
    res.status(500).json({ error: 'Failed to delete API key' });
  }
});

// Validate API key and domain
router.post('/validate', async (req, res) => {
  try {
    const { apiKey: apiKeyWithPrefix, domain } = req.body;

    if (!apiKeyWithPrefix || !domain) {
      return res.status(400).json({ 
        valid: false,
        error: 'API key and domain are required' 
      });
    }
    
    // Remove the 'cb_' prefix if present
    const apiKey = apiKeyWithPrefix.startsWith('cb_') 
      ? apiKeyWithPrefix.substring(3) 
      : apiKeyWithPrefix;
      
    // Clean and validate domain
    let cleanDomain = domain.toLowerCase().trim();
    cleanDomain = cleanDomain.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
    
    if (!isValidDomain(cleanDomain)) {
      return res.status(400).json({ 
        valid: false,
        error: 'Invalid domain format' 
      });
    }

    // Find the API key and include user data
    const key = await prisma.apiKey.findUnique({
      where: { keyValue: apiKey },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            isActive: true
          }
        }
      }
    });

    // Key not found or inactive
    if (!key || !key.isActive || !key.user.isActive) {
      return res.json({ 
        valid: false,
        error: 'Invalid or inactive API key'
      });
    }

    // Check domain match
    const domainMatch = key.domain === cleanDomain;
    
    // Update last used timestamp and increment usage count
    await prisma.apiKey.update({
      where: { id: key.id },
      data: { 
        lastUsed: new Date(),
        usageCount: { increment: 1 }
      }
    });

    res.json({ 
      valid: domainMatch,
      userId: key.userId,
      domain: key.domain,
      name: key.name,
      lastUsed: key.lastUsed,
      usageCount: key.usageCount + 1,
      message: domainMatch 
        ? 'API key is valid for this domain' 
        : 'API key is not valid for this domain'
    });
  } catch (error) {
    console.error('Error validating API key:', error);
    res.status(500).json({ error: 'Failed to validate API key' });
  }
});

module.exports = router;
