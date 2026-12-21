'use strict';

const { toCsv, sanitizeLogText } = require('./redactor');

const COMPLETED_STATUSES = new Set(['Delivered']);
const CANCELLED_STATUSES = new Set([
  'Cancelled',
  'Cancelled by Customer',
  'Rejected',
  'Rejected by Seller',
  'Closed',
  'Closed by Seller'
]);

function getOrderTimestampMs(order) {
  const placed = Number(order?.placedAt || order?.createdAt || 0);
  if (Number.isFinite(placed) && placed > 1000000000) return placed;
  const parsed = Date.parse(order?.$createdAt || order?.createdAt || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseOrderItems(order) {
  if (Array.isArray(order?.items)) return order.items;
  if (typeof order?.items === 'string' && order.items.trim()) {
    try {
      const parsed = JSON.parse(order.items);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function roundMoney(num) {
  return Math.round((Number(num) || 0) * 100) / 100;
}

function isInWindow(tsMs, startMs, endMs) {
  if (!tsMs) return false;
  if (startMs && tsMs < startMs) return false;
  if (endMs && tsMs > endMs) return false;
  return true;
}

/**
 * Generates a PDF buffer cleanly with pdfkit (no headless browser dependency).
 */
function renderSimplePdfBuffer({ title, subtitle, summaryLines = [], tableHeaders = [], tableRows = [] }) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(18).fillColor('#1c1714').text(String(title || 'OnCampusFood Report'));
    if (subtitle) {
      doc.moveDown(0.25).fontSize(9.5).fillColor('#6b635b').text(String(subtitle));
    }
    doc.moveDown(0.6);
    doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor('#e5ddd2').stroke();
    doc.moveDown(0.6);

    if (summaryLines.length > 0) {
      doc.fontSize(11).fillColor('#1c1714').text('Summary', { underline: false });
      doc.moveDown(0.25);
      for (const line of summaryLines) {
        doc.fontSize(9.5).fillColor('#3f3a35').text(`• ${line}`);
      }
      doc.moveDown(0.8);
    }

    if (tableHeaders.length > 0 && tableRows.length > 0) {
      doc.fontSize(10.5).fillColor('#1c1714').text('Records');
      doc.moveDown(0.3);
      const colWidth = Math.floor(515 / tableHeaders.length);
      const headerY = doc.y;
      doc.fontSize(7.5).fillColor('#57534e');
      tableHeaders.forEach((h, i) => {
        doc.text(String(h), 40 + i * colWidth, headerY, { width: colWidth - 4, lineBreak: false, ellipsis: true });
      });
      doc.y = headerY + 14;
      doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor('#e5ddd2').stroke();
      doc.moveDown(0.25);

      const maxRows = 120;
      for (const row of tableRows.slice(0, maxRows)) {
        if (doc.y > 760) {
          doc.addPage();
        }
        const y = doc.y;
        doc.fontSize(7.2).fillColor('#1c1714');
        tableHeaders.forEach((h, i) => {
          doc.text(String(row[h] ?? ''), 40 + i * colWidth, y, {
            width: colWidth - 4,
            lineBreak: false,
            ellipsis: true
          });
        });
        doc.y = y + 12;
      }
      if (tableRows.length > maxRows) {
        doc.moveDown(0.4).fontSize(8).fillColor('#6b635b').text(`... ${tableRows.length - maxRows} more rows available in CSV export.`);
      }
    } else {
      doc.fontSize(9.5).fillColor('#6b635b').text('No matching records for the selected period.');
    }

    doc.end();
  });
}

class ReportService {
  constructor({ config, driveClient, logStore, appwrite = null } = {}) {
    this.config = config;
    this.driveClient = driveClient;
    this.logStore = logStore;
    this.appwrite = appwrite;
  }

  async _fetchBusinessData() {
    const [orders, users, settlementsRes] = await Promise.all([
      this.appwrite.listRows(this.appwrite.TABLES.orders),
      this.appwrite.listRows(this.appwrite.TABLES.users),
      this.logStore.listSettlements(500)
    ]);
    const usersById = new Map(users.map((u) => [String(u._id || u.id || ''), u]));
    const settlementsByOrder = new Map(
      (settlementsRes.items || []).map((s) => [String(s.orderId || ''), s])
    );
    return { orders, users, usersById, settlementsByOrder };
  }

  /**
   * Payment & Settlement Report (NEVER includes card numbers, CVV, passwords, tokens, or gateway secrets).
   */
  async buildPaymentSettlementReport({ startMs = 0, endMs = 0 } = {}) {
    const { orders, usersById, settlementsByOrder } = await this._fetchBusinessData();
    const rate = Number(this.config.platformCommissionPercent) || 0;

    const rows = [];
    let totalGross = 0;
    let totalCommission = 0;
    let totalNet = 0;
    let refundedCount = 0;

    for (const o of orders) {
      const ts = getOrderTimestampMs(o);
      if (!isInWindow(ts, startMs, endMs)) continue;

      const orderId = String(o._id || o.id || '');
      const sellerId = String(o.sellerId || '');
      const seller = usersById.get(sellerId);
      const settlement = settlementsByOrder.get(orderId);
      const gross = roundMoney(o.totalAmount);
      const commission = settlement
        ? roundMoney(settlement.commissionAmount)
        : roundMoney(gross * (rate / 100));
      const net = settlement
        ? roundMoney(settlement.netPayoutAmount)
        : roundMoney(gross - commission);

      const paymentStatus = String(o.paymentStatus || '');
      const isRefunded = paymentStatus.toLowerCase().includes('refund');
      if (isRefunded) refundedCount += 1;

      const countTowardsTotals = !CANCELLED_STATUSES.has(String(o.orderStatus || '').trim()) && !isRefunded;
      if (countTowardsTotals) {
        totalGross = roundMoney(totalGross + gross);
        totalCommission = roundMoney(totalCommission + commission);
        totalNet = roundMoney(totalNet + net);
      }

      const transactionId = o.utrNumber
        ? `UTR:${String(o.utrNumber)}`
        : `${String(o.paymentMethod || 'COD')}:${orderId}`;

      rows.push({
        orderReference: orderId,
        transactionId,
        orderDateUtc: ts ? new Date(ts).toISOString() : '',
        paymentMethod: String(o.paymentMethod || 'COD'),
        paymentStatus,
        refundStatus: isRefunded ? 'Refunded' : 'None',
        orderStatus: String(o.orderStatus || ''),
        sellerId,
        sellerShop: String(seller?.shopName || seller?.name || sellerId || 'Unknown'),
        grossAmountInr: gross,
        commissionPercent: rate,
        platformCommissionInr: commission,
        sellerNetSettlementInr: net,
        settlementStatus: settlement ? String(settlement.status || 'settled') : 'pending',
        settlementRef: settlement ? String(settlement.settlementRef || '') : ''
      });
    }

    return {
      reportType: 'payments_settlements',
      generatedAt: new Date().toISOString(),
      commissionPercent: rate,
      summary: {
        totalRecords: rows.length,
        activeGrossInr: totalGross,
        totalPlatformCommissionInr: totalCommission,
        totalSellerNetInr: totalNet,
        refundedCount
      },
      headers: [
        'orderReference',
        'transactionId',
        'orderDateUtc',
        'paymentMethod',
        'paymentStatus',
        'refundStatus',
        'orderStatus',
        'sellerId',
        'sellerShop',
        'grossAmountInr',
        'commissionPercent',
        'platformCommissionInr',
        'sellerNetSettlementInr',
        'settlementStatus',
        'settlementRef'
      ],
      rows
    };
  }

  /**
   * Business Analytics reports:
   *  - daily_orders
   *  - weekly_sales
   *  - monthly_revenue
   *  - seller_performance
   *  - popular_products
   */
  async buildAnalyticsReport(kind = 'daily_orders', { startMs = 0, endMs = 0 } = {}) {
    const { orders, usersById } = await this._fetchBusinessData();
    const filtered = orders.filter((o) => isInWindow(getOrderTimestampMs(o), startMs, endMs));

    if (kind === 'daily_orders') {
      const buckets = new Map();
      for (const o of filtered) {
        const day = new Date(getOrderTimestampMs(o) || Date.now()).toISOString().slice(0, 10);
        const cur = buckets.get(day) || { date: day, totalOrders: 0, deliveredOrders: 0, cancelledOrders: 0, grossSalesInr: 0, upiOrders: 0, codOrders: 0 };
        cur.totalOrders += 1;
        if (COMPLETED_STATUSES.has(String(o.orderStatus || ''))) cur.deliveredOrders += 1;
        if (CANCELLED_STATUSES.has(String(o.orderStatus || ''))) cur.cancelledOrders += 1;
        else cur.grossSalesInr = roundMoney(cur.grossSalesInr + (Number(o.totalAmount) || 0));
        if (String(o.paymentMethod || '').toUpperCase() === 'UPI_QR') cur.upiOrders += 1;
        else cur.codOrders += 1;
        buckets.set(day, cur);
      }
      const rows = Array.from(buckets.values()).sort((a, b) => b.date.localeCompare(a.date));
      return {
        reportType: 'daily_orders',
        generatedAt: new Date().toISOString(),
        headers: ['date', 'totalOrders', 'deliveredOrders', 'cancelledOrders', 'upiOrders', 'codOrders', 'grossSalesInr'],
        rows,
        summary: { days: rows.length, totalOrders: filtered.length }
      };
    }

    if (kind === 'weekly_sales') {
      const buckets = new Map();
      for (const o of filtered) {
        const d = new Date(getOrderTimestampMs(o) || Date.now());
        const dayOfWeek = (d.getUTCDay() + 6) % 7; // Mon=0
        const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dayOfWeek));
        const key = monday.toISOString().slice(0, 10);
        const cur = buckets.get(key) || { weekStartUtc: key, orders: 0, delivered: 0, activeRevenueInr: 0, deliveredRevenueInr: 0 };
        cur.orders += 1;
        const amt = Number(o.totalAmount) || 0;
        if (!CANCELLED_STATUSES.has(String(o.orderStatus || ''))) cur.activeRevenueInr = roundMoney(cur.activeRevenueInr + amt);
        if (COMPLETED_STATUSES.has(String(o.orderStatus || ''))) {
          cur.delivered += 1;
          cur.deliveredRevenueInr = roundMoney(cur.deliveredRevenueInr + amt);
        }
        buckets.set(key, cur);
      }
      const rows = Array.from(buckets.values()).sort((a, b) => b.weekStartUtc.localeCompare(a.weekStartUtc));
      return {
        reportType: 'weekly_sales',
        generatedAt: new Date().toISOString(),
        headers: ['weekStartUtc', 'orders', 'delivered', 'activeRevenueInr', 'deliveredRevenueInr'],
        rows,
        summary: { weeks: rows.length, totalOrders: filtered.length }
      };
    }

    if (kind === 'monthly_revenue') {
      const buckets = new Map();
      const rate = Number(this.config.platformCommissionPercent) || 0;
      for (const o of filtered) {
        const month = new Date(getOrderTimestampMs(o) || Date.now()).toISOString().slice(0, 7);
        const cur = buckets.get(month) || { monthUtc: month, orders: 0, delivered: 0, cancelled: 0, grossRevenueInr: 0, estimatedCommissionInr: 0 };
        cur.orders += 1;
        if (CANCELLED_STATUSES.has(String(o.orderStatus || ''))) cur.cancelled += 1;
        else {
          const amt = Number(o.totalAmount) || 0;
          cur.grossRevenueInr = roundMoney(cur.grossRevenueInr + amt);
          cur.estimatedCommissionInr = roundMoney(cur.grossRevenueInr * (rate / 100));
        }
        if (COMPLETED_STATUSES.has(String(o.orderStatus || ''))) cur.delivered += 1;
        buckets.set(month, cur);
      }
      const rows = Array.from(buckets.values()).sort((a, b) => b.monthUtc.localeCompare(a.monthUtc));
      return {
        reportType: 'monthly_revenue',
        generatedAt: new Date().toISOString(),
        headers: ['monthUtc', 'orders', 'delivered', 'cancelled', 'grossRevenueInr', 'estimatedCommissionInr'],
        rows,
        summary: { months: rows.length, commissionPercent: rate }
      };
    }

    if (kind === 'seller_performance') {
      const map = new Map();
      for (const o of filtered) {
        const sid = String(o.sellerId || 'campus_store');
        const seller = usersById.get(sid);
        const cur = map.get(sid) || {
          sellerId: sid,
          shopName: String(seller?.shopName || seller?.name || sid),
          college: String(seller?.college || o.college || ''),
          totalOrders: 0,
          deliveredOrders: 0,
          cancelledOrRejected: 0,
          revenueInr: 0
        };
        cur.totalOrders += 1;
        if (COMPLETED_STATUSES.has(String(o.orderStatus || ''))) {
          cur.deliveredOrders += 1;
          cur.revenueInr = roundMoney(cur.revenueInr + (Number(o.totalAmount) || 0));
        } else if (CANCELLED_STATUSES.has(String(o.orderStatus || ''))) {
          cur.cancelledOrRejected += 1;
        }
        map.set(sid, cur);
      }
      const rows = Array.from(map.values()).sort((a, b) => b.revenueInr - a.revenueInr);
      return {
        reportType: 'seller_performance',
        generatedAt: new Date().toISOString(),
        headers: ['sellerId', 'shopName', 'college', 'totalOrders', 'deliveredOrders', 'cancelledOrRejected', 'revenueInr'],
        rows,
        summary: { sellersCount: rows.length }
      };
    }

    if (kind === 'popular_products') {
      const map = new Map();
      for (const o of filtered) {
        if (CANCELLED_STATUSES.has(String(o.orderStatus || ''))) continue;
        for (const item of parseOrderItems(o)) {
          const name = String(item?.name || 'Item').trim();
          const key = String(item?.foodId || name.toLowerCase());
          const qty = Math.max(1, Number(item?.qty ?? item?.quantity ?? 1) || 1);
          const price = Number(item?.price) || 0;
          const cur = map.get(key) || { foodId: String(item?.foodId || ''), name, unitsSold: 0, orderCount: 0, revenueInr: 0 };
          cur.unitsSold += qty;
          cur.orderCount += 1;
          cur.revenueInr = roundMoney(cur.revenueInr + price * qty);
          map.set(key, cur);
        }
      }
      const rows = Array.from(map.values()).sort((a, b) => b.unitsSold - a.unitsSold);
      return {
        reportType: 'popular_products',
        generatedAt: new Date().toISOString(),
        headers: ['foodId', 'name', 'unitsSold', 'orderCount', 'revenueInr'],
        rows,
        summary: { uniqueProducts: rows.length }
      };
    }

    throw new Error(`Unsupported analytics report type: ${kind}`);
  }

  /**
   * Redacted System Monitoring Report (backend errors, failed API requests, webhook/backup/integration failures).
   * Strictly strips secrets, tokens, emails, phones, and raw PII.
   */
  async buildMonitoringReport({ limit = 200 } = {}) {
    const [errRes, bkpRes] = await Promise.all([
      this.logStore.listSystemErrors(limit),
      this.logStore.listBackupLogs(100)
    ]);

    const rows = [];
    for (const e of errRes.items || []) {
      rows.push({
        timestampUtc: e.createdAt ? new Date(Number(e.createdAt)).toISOString() : '',
        category: String(e.category || 'backend_error'),
        severity: String(e.severity || 'error'),
        method: String(e.method || ''),
        route: sanitizeLogText(e.route || '', 150),
        statusCode: Number(e.statusCode) || 0,
        errorCode: sanitizeLogText(e.errorCode || '', 60),
        message: sanitizeLogText(e.message || '', 260)
      });
    }
    for (const b of bkpRes.items || []) {
      if (String(b.status) === 'failed') {
        rows.push({
          timestampUtc: b.createdAt ? new Date(Number(b.createdAt)).toISOString() : '',
          category: 'backup_failure',
          severity: 'critical',
          method: 'JOB',
          route: `backup:${b.backupType || 'unknown'}`,
          statusCode: 0,
          errorCode: 'BACKUP_FAILED',
          message: sanitizeLogText(b.errorMessage || 'Backup job failed', 260)
        });
      }
    }
    rows.sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc));

    return {
      reportType: 'system_monitoring',
      generatedAt: new Date().toISOString(),
      headers: ['timestampUtc', 'category', 'severity', 'method', 'route', 'statusCode', 'errorCode', 'message'],
      rows: rows.slice(0, limit),
      summary: {
        totalEvents: rows.length,
        errorsSource: errRes.mode
      }
    };
  }

  async renderReportOutput(report, format = 'csv') {
    const fmt = String(format || 'csv').toLowerCase() === 'pdf' ? 'pdf' : 'csv';
    if (fmt === 'csv') {
      const csv = toCsv(report.headers, report.rows);
      return {
        buffer: Buffer.from(csv, 'utf8'),
        mimeType: 'text/csv; charset=utf-8',
        ext: 'csv'
      };
    }

    const summaryLines = Object.entries(report.summary || {}).map(([k, v]) => `${k}: ${v}`);
    const pdfBuf = await renderSimplePdfBuffer({
      title: `OnCampusFood — ${report.reportType.replace(/_/g, ' ').toUpperCase()}`,
      subtitle: `Generated UTC: ${report.generatedAt}`,
      summaryLines,
      tableHeaders: report.headers,
      tableRows: report.rows
    });
    return {
      buffer: pdfBuf,
      mimeType: 'application/pdf',
      ext: 'pdf'
    };
  }

  async generateAndArchiveReport({ category, kind, format = 'csv', startMs = 0, endMs = 0, uploadToDrive = true }) {
    let report;
    let folderKey;
    if (category === 'payments') {
      report = await this.buildPaymentSettlementReport({ startMs, endMs });
      folderKey = 'reportsPayments';
    } else if (category === 'monitoring') {
      report = await this.buildMonitoringReport();
      folderKey = 'reportsMonitoring';
    } else {
      report = await this.buildAnalyticsReport(kind || 'daily_orders', { startMs, endMs });
      folderKey = 'reportsAnalytics';
    }

    const output = await this.renderReportOutput(report, format);
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `ocf_${report.reportType}_${ts}.${output.ext}`;

    let driveFile = null;
    if (uploadToDrive) {
      driveFile = await this.driveClient.uploadPrivateFile({
        folderKey,
        name: filename,
        mimeType: output.mimeType.split(';')[0],
        buffer: output.buffer,
        appProperties: {
          ocfType: `report_${report.reportType}`,
          ocfFormat: output.ext
        }
      });
    }

    return { report, filename, output, driveFile };
  }
}

module.exports = { ReportService, renderSimplePdfBuffer };
