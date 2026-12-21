'use strict';

const crypto = require('crypto');
const { isMissingTableError } = require('../gdrive/logStore');
const { sanitizeLogText } = require('../gdrive/redactor');

const MESSAGE_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours auto-delete
const MAX_MESSAGES_PER_COLLEGE = 150;
const MAX_TEXT_LENGTH = 200;
const MAX_IMAGE_BYTES = 160 * 1024; // ~150 KB compressed image cap

function makeMsgId() {
  return `cmsg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function normalizeCollegeKey(college) {
  return String(college || '').trim().toLowerCase();
}

function normalizeMessageRow(row) {
  if (!row) return null;
  return {
    id: String(row.id || row._id || row.$id || '').trim(),
    college: String(row.college || '').trim(),
    senderId: String(row.senderId || '').trim(),
    senderName: String(row.senderName || 'Student').trim().slice(0, 80),
    senderRole: String(row.senderRole || 'customer').trim().toLowerCase(),
    text: String(row.text || '').trim().slice(0, MAX_TEXT_LENGTH),
    imageDriveFileId: String(row.imageDriveFileId || '').trim(),
    imageMimeType: String(row.imageMimeType || '').trim(),
    imageSizeBytes: Math.max(0, Number(row.imageSizeBytes) || 0),
    reportCount: Math.max(0, Number(row.reportCount) || 0),
    expiresAt: Number(row.expiresAt) || 0,
    createdAt: Number(row.createdAt) || 0
  };
}

class CommunityStore {
  constructor({ appwrite = null, tableId = 'community_messages', driveClient = null } = {}) {
    this.appwrite = appwrite;
    this.tableId = tableId;
    this.driveClient = driveClient;
    this._memory = new Map(); // collegeKey -> message[]
    this._reporters = new Map(); // messageId -> Set(userId)
    this._tableState = { ok: null, checkedAt: 0 };
  }

  _canUseTable() {
    if (!this.appwrite?.listRows || !this.appwrite?.createRow) return false;
    if (this._tableState.ok === false && Date.now() - this._tableState.checkedAt < 5 * 60 * 1000) {
      return false;
    }
    return true;
  }

  _getMemBucket(college) {
    const key = normalizeCollegeKey(college);
    if (!this._memory.has(key)) this._memory.set(key, []);
    return this._memory.get(key);
  }

  async _deleteDriveImageSafe(fileId) {
    if (!fileId || !this.driveClient) return false;
    try {
      await this.driveClient.deletePrivateFile(fileId, ['communityImages']);
      return true;
    } catch (err) {
      const code = Number(err?.status || err?.code || 0);
      if (code === 404 || err?.code === 'GDRIVE_FILE_NOT_FOUND') return false;
      console.warn('[CommunityStore] Drive image cleanup skipped:', sanitizeLogText(err?.message, 120));
      return false;
    }
  }

  async createMessage({ college, senderId, senderName, senderRole, text, imageDriveFileId = '', imageMimeType = '', imageSizeBytes = 0 }) {
    const now = Date.now();
    const record = normalizeMessageRow({
      id: makeMsgId(),
      college: String(college || '').trim().slice(0, 150),
      senderId: String(senderId || '').trim().slice(0, 100),
      senderName: String(senderName || 'Student').trim().slice(0, 80),
      senderRole: ['customer', 'seller', 'admin'].includes(String(senderRole || '').toLowerCase())
        ? String(senderRole).toLowerCase()
        : 'customer',
      text: String(text || '').trim().slice(0, MAX_TEXT_LENGTH),
      imageDriveFileId: String(imageDriveFileId || '').trim().slice(0, 128),
      imageMimeType: String(imageMimeType || '').trim().slice(0, 40),
      imageSizeBytes: Math.max(0, Number(imageSizeBytes) || 0),
      reportCount: 0,
      expiresAt: now + MESSAGE_TTL_MS,
      createdAt: now
    });

    const bucket = this._getMemBucket(record.college);
    bucket.unshift(record);
    if (bucket.length > MAX_MESSAGES_PER_COLLEGE + 20) bucket.length = MAX_MESSAGES_PER_COLLEGE + 20;

    if (this._canUseTable()) {
      try {
        await this.appwrite.createRow(
          this.tableId,
          {
            college: record.college,
            senderId: record.senderId,
            senderName: record.senderName,
            senderRole: record.senderRole,
            text: record.text,
            imageDriveFileId: record.imageDriveFileId,
            imageMimeType: record.imageMimeType,
            imageSizeBytes: record.imageSizeBytes,
            reportCount: 0,
            expiresAt: record.expiresAt,
            createdAt: record.createdAt
          },
          record.id
        );
        this._tableState = { ok: true, checkedAt: Date.now() };
        return { record, mode: 'appwrite' };
      } catch (err) {
        if (isMissingTableError(err)) {
          this._tableState = { ok: false, checkedAt: Date.now() };
        } else {
          console.warn('[CommunityStore] createRow fallback:', sanitizeLogText(err?.message, 120));
        }
      }
    }

    return { record, mode: 'memory_fallback' };
  }

  async _fetchCollegeRaw(college) {
    const cleanCollege = String(college || '').trim();
    if (this._canUseTable()) {
      try {
        const Query = this.appwrite?.sdk?.Query;
        const queries = [];
        if (Query) {
          queries.push(Query.equal('college', cleanCollege));
          queries.push(Query.orderDesc('createdAt'));
          queries.push(Query.limit(200));
        }
        const rows = await this.appwrite.listRows(this.tableId, queries);
        this._tableState = { ok: true, checkedAt: Date.now() };
        return {
          mode: 'appwrite',
          items: rows
            .map(normalizeMessageRow)
            .filter(Boolean)
            .filter((m) => normalizeCollegeKey(m.college) === normalizeCollegeKey(cleanCollege))
            .sort((a, b) => b.createdAt - a.createdAt)
        };
      } catch (err) {
        if (isMissingTableError(err)) {
          this._tableState = { ok: false, checkedAt: Date.now() };
        }
      }
    }

    const mem = [...this._getMemBucket(cleanCollege)].sort((a, b) => b.createdAt - a.createdAt);
    return { mode: 'memory_fallback', items: mem };
  }

  async listMessages(college) {
    await this.pruneCollege(college);
    const { mode, items } = await this._fetchCollegeRaw(college);
    const now = Date.now();
    return {
      mode,
      items: items.filter((m) => !m.expiresAt || m.expiresAt > now).slice(0, MAX_MESSAGES_PER_COLLEGE)
    };
  }

  async getMessage(messageId) {
    const cleanId = String(messageId || '').trim();
    if (!cleanId) return null;
    if (this._canUseTable() && this.appwrite?.getRow) {
      try {
        const row = await this.appwrite.getRow(this.tableId, cleanId);
        if (row) return normalizeMessageRow(row);
      } catch (err) {
        if (isMissingTableError(err)) {
          this._tableState = { ok: false, checkedAt: Date.now() };
        }
      }
    }
    for (const arr of this._memory.values()) {
      const found = arr.find((m) => m.id === cleanId);
      if (found) return found;
    }
    return null;
  }

  async deleteMessage(message) {
    if (!message?.id) return { deleted: false, deletedImage: false };
    let deletedImage = false;
    if (message.imageDriveFileId) {
      deletedImage = await this._deleteDriveImageSafe(message.imageDriveFileId);
    }

    const key = normalizeCollegeKey(message.college);
    const mem = this._memory.get(key);
    if (mem) {
      this._memory.set(key, mem.filter((m) => m.id !== message.id));
    }
    this._reporters.delete(message.id);

    if (this._canUseTable() && this.appwrite?.deleteRow) {
      try {
        await this.appwrite.deleteRow(this.tableId, message.id);
      } catch (err) {
        if (!isMissingTableError(err) && Number(err?.code) !== 404) {
          console.warn('[CommunityStore] deleteRow warning:', sanitizeLogText(err?.message, 120));
        }
      }
    }
    return { deleted: true, deletedImage };
  }

  async reportMessage(message, reporterUserId) {
    if (!message?.id || !reporterUserId) return { alreadyReported: false, reportCount: message?.reportCount || 0 };
    if (!this._reporters.has(message.id)) this._reporters.set(message.id, new Set());
    const set = this._reporters.get(message.id);
    if (set.has(reporterUserId)) {
      return { alreadyReported: true, reportCount: message.reportCount || set.size };
    }
    set.add(reporterUserId);
    const nextCount = Math.max((message.reportCount || 0) + 1, set.size);
    message.reportCount = nextCount;

    if (this._canUseTable() && this.appwrite?.updateRow) {
      try {
        await this.appwrite.updateRow(this.tableId, message.id, { reportCount: nextCount });
      } catch (err) {
        if (!isMissingTableError(err)) {
          console.warn('[CommunityStore] report update warning:', sanitizeLogText(err?.message, 100));
        }
      }
    }
    return { alreadyReported: false, reportCount: nextCount };
  }

  async pruneCollege(college) {
    const now = Date.now();
    const { items } = await this._fetchCollegeRaw(college);
    let deletedMessages = 0;
    let deletedDriveImages = 0;

    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      const expired = m.expiresAt > 0 && m.expiresAt <= now;
      const overflow = i >= MAX_MESSAGES_PER_COLLEGE;
      if (!expired && !overflow) continue;
      const res = await this.deleteMessage(m);
      if (res.deleted) deletedMessages += 1;
      if (res.deletedImage) deletedDriveImages += 1;
    }
    return { deletedMessages, deletedDriveImages };
  }

  async pruneAllExpired() {
    const now = Date.now();
    let deletedMessages = 0;
    let deletedDriveImages = 0;

    if (this._canUseTable()) {
      try {
        const Query = this.appwrite?.sdk?.Query;
        const queries = Query
          ? [Query.lessThanEqual('expiresAt', now), Query.limit(100)]
          : [];
        const rows = await this.appwrite.listRows(this.tableId, queries);
        for (const r of rows) {
          const msg = normalizeMessageRow(r);
          if (!msg || (msg.expiresAt && msg.expiresAt > now)) continue;
          const res = await this.deleteMessage(msg);
          if (res.deleted) deletedMessages += 1;
          if (res.deletedImage) deletedDriveImages += 1;
        }
      } catch (err) {
        if (isMissingTableError(err)) {
          this._tableState = { ok: false, checkedAt: Date.now() };
        }
      }
    }

    for (const [collegeKey, arr] of this._memory.entries()) {
      const keep = [];
      for (let i = 0; i < arr.length; i++) {
        const m = arr[i];
        if ((m.expiresAt > 0 && m.expiresAt <= now) || i >= MAX_MESSAGES_PER_COLLEGE) {
          if (m.imageDriveFileId) {
            const ok = await this._deleteDriveImageSafe(m.imageDriveFileId);
            if (ok) deletedDriveImages += 1;
          }
          deletedMessages += 1;
        } else {
          keep.push(m);
        }
      }
      this._memory.set(collegeKey, keep);
    }

    return { deletedMessages, deletedDriveImages };
  }
}

module.exports = {
  CommunityStore,
  MESSAGE_TTL_MS,
  MAX_MESSAGES_PER_COLLEGE,
  MAX_TEXT_LENGTH,
  MAX_IMAGE_BYTES
};
