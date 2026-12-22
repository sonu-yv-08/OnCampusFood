'use strict';

const express = require('express');
const jwt = require('jsonwebtoken');
const expressRateLimitPkg = require('express-rate-limit');
const rateLimit = expressRateLimitPkg.rateLimit || expressRateLimitPkg;
const ipKeyGenerator = expressRateLimitPkg.ipKeyGenerator || ((ip) => ip);

const { detectMagicMime } = require('../gdrive/documentService');
const { sanitizeLogText } = require('../gdrive/redactor');
const { resolveCollegeForUserRecord } = require('../../collegeMatcher');
const {
  MESSAGE_TTL_MS,
  MAX_MESSAGES_PER_COLLEGE,
  MAX_TEXT_LENGTH,
  MAX_IMAGE_BYTES
} = require('./communityStore');

const ALLOWED_COMMUNITY_IMAGE_MIMES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp']
]);

function createCommunityRouter({ store, driveClient, appwrite, adminEmailSet, jwtSecret, logStore = null }) {
  const router = express.Router();

  async function authenticateCaller(req, res, next) {
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Please log in to access Campus Community.' });
    }
    if (!jwtSecret) {
      return res.status(500).json({ message: 'Server configuration error.' });
    }
    try {
      const decoded = jwt.verify(header.slice(7), jwtSecret, { algorithms: ['HS256'] });
      if (!decoded?.id) return res.status(401).json({ message: 'Session expired. Please login again.' });
      const user = await appwrite.getRow(appwrite.TABLES.users, decoded.id);
      if (!user) return res.status(401).json({ message: 'Session expired. Please login again.' });
      const email = String(user.email || '').trim().toLowerCase();
      const isAdmin = Boolean(adminEmailSet.has(email) && String(decoded.role || '').toLowerCase() === 'admin');
      const role = isAdmin ? 'admin' : (String(user.role || '').toLowerCase() === 'seller' ? 'seller' : 'customer');
      const effectiveCollege = isAdmin
        ? String(user.college || '').trim()
        : resolveCollegeForUserRecord(email, user.college, user).college;
      req.communityUser = {
        id: String(user._id || user.id || decoded.id),
        name: String(user.name || 'Student').trim().slice(0, 80),
        shopName: String(user.shopName || '').trim().slice(0, 80),
        college: effectiveCollege.slice(0, 150),
        role,
        isAdmin
      };
      return next();
    } catch {
      return res.status(401).json({ message: 'Session expired. Please login again.' });
    }
  }

  function resolveRoomCollege(req, candidate = '') {
    const u = req.communityUser;
    if (u.isAdmin && String(candidate || '').trim()) {
      return String(candidate).trim().slice(0, 150);
    }
    return String(u.college || '').trim().slice(0, 150);
  }

  const userOrIpKey = (req) => req.communityUser?.id || ipKeyGenerator(req.ip || '');

  const readLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 80,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    message: { message: 'Too many community refreshes. Please wait a moment.' }
  });

  const postLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    message: { message: 'Too many messages sent. Please wait a few minutes.' }
  });

  const imageLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => !req.file,
    keyGenerator: userOrIpKey,
    message: { message: 'Image limit reached (max 5 compressed images per hour).' }
  });

  let uploadMiddleware = null;
  function parseOptionalImage(req, res, next) {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (!ct.includes('multipart/form-data')) return next();
    try {
      if (!uploadMiddleware) {
        const multer = require('multer');
        uploadMiddleware = multer({
          storage: multer.memoryStorage(),
          limits: {
            fileSize: MAX_IMAGE_BYTES,
            files: 1
          }
        }).single('image');
      }
      uploadMiddleware(req, res, (err) => {
        if (err) {
          return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
            message: err.code === 'LIMIT_FILE_SIZE'
              ? 'Compressed image must be 150 KB or smaller.'
              : sanitizeLogText(err.message, 120)
          });
        }
        return next();
      });
    } catch {
      return res.status(500).json({ message: 'Image upload service unavailable.' });
    }
  }

  function serializeMessage(m, caller) {
    return {
      id: m.id,
      college: m.college,
      senderName: m.senderName,
      senderRole: m.senderRole,
      text: m.text,
      hasImage: Boolean(m.imageDriveFileId),
      imageUrl: m.imageDriveFileId ? `/api/community/images/${encodeURIComponent(m.id)}` : '',
      imageSizeBytes: m.imageSizeBytes || 0,
      reportCount: caller.isAdmin ? (m.reportCount || 0) : 0,
      isOwn: m.senderId === caller.id,
      canDelete: caller.isAdmin || m.senderId === caller.id,
      createdAt: m.createdAt,
      expiresAt: m.expiresAt
    };
  }

  router.use(authenticateCaller);

  // List latest college community messages (auto-prunes >48h & >150 rows)
  router.get('/messages', readLimiter, async (req, res) => {
    try {
      const college = resolveRoomCollege(req, req.query.college);
      if (!college) {
        return res.status(400).json({
          message: 'Please select and save your college in Profile to join your campus community.'
        });
      }
      const { mode, items } = await store.listMessages(college);
      return res.json({
        ok: true,
        college,
        mode,
        ttlHours: Math.round(MESSAGE_TTL_MS / 3600000),
        maxMessages: MAX_MESSAGES_PER_COLLEGE,
        maxTextLength: MAX_TEXT_LENGTH,
        maxImageKb: Math.floor(150),
        messages: items.map((m) => serializeMessage(m, req.communityUser)).reverse() // oldest -> newest for chat scroll
      });
    } catch (err) {
      return res.status(500).json({ message: 'Could not load community messages.' });
    }
  });

  // Post a message (text <=200 chars, optional compressed image <=150 KB stored privately in Drive)
  router.post('/messages', postLimiter, parseOptionalImage, imageLimiter, async (req, res) => {
    try {
      const caller = req.communityUser;
      const college = resolveRoomCollege(req, req.body?.college);
      if (!college) {
        return res.status(400).json({
          message: 'Please save your college in your Profile before posting in Community.'
        });
      }

      const rawText = String(req.body?.text || '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim();
      if (rawText.length > MAX_TEXT_LENGTH) {
        return res.status(400).json({
          message: `Message cannot exceed ${MAX_TEXT_LENGTH} characters.`
        });
      }
      if (!rawText && !req.file) {
        return res.status(400).json({
          message: 'Please write a message or capture a live photo.'
        });
      }

      let imageDriveFileId = '';
      let imageMimeType = '';
      let imageSizeBytes = 0;

      if (req.file) {
        if (String(req.body?.capturedLive || '').toLowerCase() !== 'true') {
          return res.status(400).json({
            message: 'Only live camera photos are allowed in Community. Saved photos from phone or laptop are blocked.'
          });
        }
        if (req.file.buffer.length > MAX_IMAGE_BYTES) {
          return res.status(413).json({ message: 'Compressed image must be 150 KB or smaller.' });
        }
        const detectedMime = detectMagicMime(req.file.buffer);
        if (!detectedMime || !ALLOWED_COMMUNITY_IMAGE_MIMES.has(detectedMime)) {
          return res.status(400).json({ message: 'Only valid JPEG, PNG, or WebP images are allowed.' });
        }

        if (!driveClient) {
          return res.status(503).json({ message: 'Google Drive image storage is not enabled yet. You can still send text messages!' });
        }
        try {
          const ext = ALLOWED_COMMUNITY_IMAGE_MIMES.get(detectedMime);
          const safeName = `cimg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
          const uploaded = await driveClient.uploadPrivateFile({
            folderKey: 'communityImages',
            name: safeName,
            mimeType: detectedMime,
            buffer: req.file.buffer,
            appProperties: {
              ocfType: 'community_image',
              ocfCollege: college.slice(0, 80)
            }
          });
          imageDriveFileId = uploaded.fileId;
          imageMimeType = detectedMime;
          imageSizeBytes = req.file.buffer.length;
        } catch (drvErr) {
          const code = drvErr?.code || '';
          const friendly =
            code === 'GDRIVE_DISABLED' || code === 'GDRIVE_NOT_CONFIGURED' || code === 'GDRIVE_UPLOAD_NOT_APPROVED'
              ? 'Community image storage (Google Drive) is not activated yet. Text messages work normally!'
              : 'Could not upload community image right now. Please try text only.';
          return res.status(503).json({ message: friendly });
        }
      }

      const displayName =
        caller.role === 'seller' && caller.shopName
          ? caller.shopName
          : caller.name.split(/\s+/)[0] || 'Student';

      const { record, mode } = await store.createMessage({
        college,
        senderId: caller.id,
        senderName: displayName,
        senderRole: caller.role,
        text: rawText,
        imageDriveFileId,
        imageMimeType,
        imageSizeBytes
      });

      // Non-blocking cleanup so college room stays <=150 rows and <=48h old
      store.pruneCollege(college).catch(() => {});

      return res.status(201).json({
        ok: true,
        mode,
        message: serializeMessage(record, caller)
      });
    } catch (err) {
      return res.status(500).json({ message: 'Could not post message.' });
    }
  });

  // Authenticated proxy download for private Drive community images (zero public Drive links!)
  router.get('/images/:messageId', readLimiter, async (req, res) => {
    try {
      const msg = await store.getMessage(req.params.messageId);
      if (!msg || !msg.imageDriveFileId) {
        return res.status(404).json({ message: 'Image not found or expired.' });
      }
      if (msg.expiresAt && msg.expiresAt <= Date.now()) {
        store.deleteMessage(msg).catch(() => {});
        return res.status(404).json({ message: 'Image expired (48h auto-delete).' });
      }
      const caller = req.communityUser;
      if (!caller.isAdmin && caller.college.toLowerCase() !== msg.college.toLowerCase()) {
        return res.status(403).json({ message: 'Forbidden: image belongs to another college community.' });
      }
      const { buffer } = await driveClient.downloadPrivateFile(msg.imageDriveFileId, ['communityImages']);
      res.setHeader('Content-Type', msg.imageMimeType || 'image/jpeg');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.send(buffer);
    } catch {
      return res.status(404).json({ message: 'Image unavailable.' });
    }
  });

  // Report inappropriate message
  router.post('/messages/:messageId/report', postLimiter, async (req, res) => {
    try {
      const msg = await store.getMessage(req.params.messageId);
      if (!msg) return res.status(404).json({ message: 'Message not found.' });
      const caller = req.communityUser;
      if (!caller.isAdmin && caller.college.toLowerCase() !== msg.college.toLowerCase()) {
        return res.status(403).json({ message: 'Forbidden.' });
      }
      const result = await store.reportMessage(msg, caller.id);
      if (logStore) {
        await logStore.recordAudit({
          actorId: caller.id,
          actorEmailMasked: caller.role,
          action: 'community_message_reported',
          resourceType: 'community_message',
          resourceId: msg.id,
          status: 'ok',
          details: { college: msg.college, reportCount: result.reportCount }
        }).catch(() => {});
      }
      return res.json({
        ok: true,
        alreadyReported: result.alreadyReported,
        message: result.alreadyReported ? 'You already reported this message.' : 'Message reported for admin review.'
      });
    } catch {
      return res.status(500).json({ message: 'Could not report message.' });
    }
  });

  // Delete message (Author or Admin) — also deletes compressed image from Google Drive
  router.delete('/messages/:messageId', postLimiter, async (req, res) => {
    try {
      const msg = await store.getMessage(req.params.messageId);
      if (!msg) return res.status(404).json({ message: 'Message not found.' });
      const caller = req.communityUser;
      if (!caller.isAdmin && msg.senderId !== caller.id) {
        return res.status(403).json({ message: 'Forbidden: you can only delete your own messages.' });
      }
      const result = await store.deleteMessage(msg);
      if (logStore && caller.isAdmin) {
        await logStore.recordAudit({
          actorId: caller.id,
          actorEmailMasked: 'admin',
          action: 'community_message_deleted',
          resourceType: 'community_message',
          resourceId: msg.id,
          status: 'ok',
          details: { college: msg.college, deletedImage: result.deletedImage }
        }).catch(() => {});
      }
      return res.json({ ok: true, ...result });
    } catch {
      return res.status(500).json({ message: 'Could not delete message.' });
    }
  });

  // Admin manual cleanup trigger for 48h expired messages & Drive images
  router.post('/cleanup', async (req, res) => {
    if (!req.communityUser.isAdmin) {
      return res.status(403).json({ message: 'Admin only.' });
    }
    try {
      const result = await store.pruneAllExpired();
      return res.json({ ok: true, ...result });
    } catch {
      return res.status(500).json({ message: 'Cleanup failed.' });
    }
  });

  return router;
}

module.exports = { createCommunityRouter };
