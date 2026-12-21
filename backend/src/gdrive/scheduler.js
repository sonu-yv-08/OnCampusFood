'use strict';

/**
 * Optional zero-dependency in-process UTC backup scheduler for always-on VPS/servers.
 * Disabled by default (BACKUP_CRON_ENABLED=false); on sleeping hosts like Render Free,
 * use the GitHub Actions workflow hitting POST /api/admin/backups/scheduled-trigger instead.
 */
class BackupScheduler {
  constructor({ config, backupService, reportService = null, logStore = null } = {}) {
    this.config = config;
    this.backupService = backupService;
    this.reportService = reportService;
    this.logStore = logStore;
    this._timer = null;
    this._lastTriggeredSlot = '';
  }

  start() {
    if (!this.config.schedule.cronEnabled || !this.config.enabled) {
      return false;
    }
    if (this._timer) return true;

    this._timer = setInterval(() => {
      this._tick().catch(() => {});
    }, 60 * 1000);
    if (typeof this._timer.unref === 'function') this._timer.unref();
    console.log(
      `[BackupScheduler] In-process UTC scheduler started (${String(this.config.schedule.utcHour).padStart(2, '0')}:${String(this.config.schedule.utcMinute).padStart(2, '0')} UTC; weekly day=${this.config.schedule.weeklyDayUtc}).`
    );
    return true;
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  async _tick(now = new Date()) {
    const h = now.getUTCHours();
    const m = now.getUTCMinutes();
    if (h !== this.config.schedule.utcHour || m !== this.config.schedule.utcMinute) {
      return null;
    }
    const slotKey = now.toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM
    if (this._lastTriggeredSlot === slotKey) return null;
    this._lastTriggeredSlot = slotKey;

    const isWeeklyDay = now.getUTCDay() === this.config.schedule.weeklyDayUtc;
    const backupType = isWeeklyDay ? 'weekly' : 'daily';
    try {
      const result = await this.backupService.runBackup({
        backupType,
        triggeredBy: 'scheduler:in_process'
      });
      if (this.reportService) {
        await this.reportService.generateAndArchiveReport({
          category: 'payments',
          format: 'csv',
          uploadToDrive: true
        }).catch(() => {});
        await this.reportService.generateAndArchiveReport({
          category: 'analytics',
          kind: isWeeklyDay ? 'weekly_sales' : 'daily_orders',
          format: 'csv',
          uploadToDrive: true
        }).catch(() => {});
      }
      return result;
    } catch (err) {
      if (this.logStore) {
        await this.logStore.recordSystemError({
          category: 'backup_failure',
          severity: 'critical',
          route: `scheduler:${backupType}`,
          errorCode: err?.code || 'SCHEDULER_BACKUP_FAILED',
          message: err?.message || 'Scheduled backup failed'
        });
      }
      return null;
    }
  }
}

module.exports = { BackupScheduler };
