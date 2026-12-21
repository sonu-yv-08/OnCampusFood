'use strict';

const {
  CommunityStore,
  MESSAGE_TTL_MS,
  MAX_MESSAGES_PER_COLLEGE,
  MAX_TEXT_LENGTH,
  MAX_IMAGE_BYTES
} = require('./communityStore');
const { createCommunityRouter } = require('./communityRoutes');

function createCommunityModule({ appwrite, driveClient, adminEmailSet, jwtSecret, logStore = null, env = process.env } = {}) {
  const tableId = String(env.APPWRITE_COMMUNITY_TABLE_ID || 'community_messages').trim() || 'community_messages';
  const store = new CommunityStore({
    appwrite,
    tableId,
    driveClient
  });
  const router = createCommunityRouter({
    store,
    driveClient,
    appwrite,
    adminEmailSet,
    jwtSecret,
    logStore
  });
  return { store, router };
}

module.exports = {
  createCommunityModule,
  CommunityStore,
  MESSAGE_TTL_MS,
  MAX_MESSAGES_PER_COLLEGE,
  MAX_TEXT_LENGTH,
  MAX_IMAGE_BYTES
};
