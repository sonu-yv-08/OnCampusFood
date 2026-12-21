(function () {
  'use strict';

  function getApiBase() {
    try {
      if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
        return 'https://oncampusfood.me/api';
      }
      const p = window.location.protocol;
      if (p === 'capacitor:' || p === 'ionic:' || p === 'file:') {
        return 'https://oncampusfood.me/api';
      }
      const h = window.location.hostname;
      if ((h === 'localhost' || h === '127.0.0.1') && !window.location.port) {
        return 'https://oncampusfood.me/api';
      }
      if (h === 'localhost' || h === '127.0.0.1') {
        return 'http://localhost:5000/api';
      }
    } catch {}
    return '/api';
  }

  const API_BASE = getApiBase();
  let initialized = false;
  let lastStatus = null;

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function jsArg(val) {
    return String(val ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, ' ');
  }

  function authHeaders(isJson = false) {
    const h = {};
    if (isJson) h['Content-Type'] = 'application/json';
    const token = localStorage.getItem('hb_token');
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
  }

  function formatDate(val) {
    if (!val) return '—';
    const d = typeof val === 'number' ? new Date(val) : new Date(String(val));
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function setStatusMessage(text, kind = 'ok') {
    const el = document.getElementById('gdrive-feedback-msg');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.className = `gdrive-alert-box ${kind}`;
    el.textContent = text;
    el.classList.remove('hidden');
  }

  async function downloadBlobFromEndpoint(url, fallbackName, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: { ...(options.headers || {}), ...authHeaders(Boolean(options.body && typeof options.body === 'string')) }
    });
    if (!res.ok) {
      let msg = `Download failed (HTTP ${res.status})`;
      try {
        const data = await res.json();
        if (data?.message) msg = data.message;
      } catch {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/i);
    const filename = match ? match[1] : fallbackName;
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
  }

  function renderStatus(data) {
    lastStatus = data;
    const conn = data?.connection || {};
    const sched = data?.schedule || {};
    const lastBkp = data?.lastSuccessfulBackup || null;
    const failures = Array.isArray(data?.recentFailures) ? data.recentFailures : [];

    const pill = document.getElementById('gdrive-dd-pill');
    const connEl = document.getElementById('gdrive-stat-conn');
    const acctEl = document.getElementById('gdrive-stat-account');
    const lastEl = document.getElementById('gdrive-stat-last');
    const nextEl = document.getElementById('gdrive-stat-next');
    const sizeEl = document.getElementById('gdrive-stat-size');
    const encEl = document.getElementById('gdrive-stat-encryption');
    const alertWrap = document.getElementById('gdrive-alerts');

    if (connEl) {
      if (!conn.enabled) {
        connEl.textContent = 'Disabled';
        connEl.className = 'gdrive-stat-value warn';
      } else if (!conn.configured) {
        connEl.textContent = 'Missing OAuth Keys';
        connEl.className = 'gdrive-stat-value warn';
      } else if (conn.readyForUpload) {
        connEl.textContent = 'Connected & Approved';
        connEl.className = 'gdrive-stat-value ok';
      } else if (conn.connected && !conn.emailMatchesAllowed) {
        connEl.textContent = 'Account Mismatch';
        connEl.className = 'gdrive-stat-value bad';
      } else if (conn.connected && !conn.uploadApproved) {
        connEl.textContent = 'Awaiting Approval';
        connEl.className = 'gdrive-stat-value warn';
      } else {
        connEl.textContent = 'Configured (Click Live Check)';
        connEl.className = 'gdrive-stat-value warn';
      }
    }

    if (pill) {
      if (conn.readyForUpload) {
        pill.textContent = 'Drive Ready';
        pill.className = 'admin-dd-pill seller';
      } else if (failures.length > 0) {
        pill.textContent = `${failures.length} Failure Alert${failures.length === 1 ? '' : 's'}`;
        pill.className = 'admin-dd-pill alert';
      } else {
        pill.textContent = conn.enabled ? 'Setup Pending' : 'Disabled';
        pill.className = 'admin-dd-pill pending';
      }
    }

    if (acctEl) {
      acctEl.textContent = conn.authorizedEmail || conn.allowedEmail || 'Not authorized yet';
    }
    if (lastEl) {
      lastEl.textContent = lastBkp ? `${formatDate(lastBkp.createdAt)} (${lastBkp.backupType})` : 'No backups yet';
    }
    if (nextEl) {
      nextEl.textContent = `${formatDate(sched.nextDailyAt)} (${sched.utcSchedule || 'UTC'})`;
    }
    if (sizeEl) {
      sizeEl.textContent = lastBkp ? `${formatBytes(lastBkp.sizeBytes)} encrypted` : '—';
    }
    if (encEl) {
      encEl.textContent = conn.encryptionConfigured ? `AES-256-GCM (${conn.encryptionKeyId})` : 'Key Missing';
      encEl.className = `gdrive-stat-value ${conn.encryptionConfigured ? 'ok' : 'bad'}`;
    }

    const alerts = [];
    if (conn.connected && conn.authorizedEmail && !conn.uploadApproved) {
      alerts.push(
        `<div class="gdrive-alert-box warn"><strong>Confirm Dedicated Google Account:</strong> Authorized account is <strong>${esc(conn.authorizedEmail)}</strong>. Verify this is the separate OnCampusFood business account (NOT personal Gmail), then set <code>GDRIVE_ALLOWED_EMAIL=${esc(conn.authorizedEmail)}</code> and <code>GDRIVE_UPLOAD_APPROVED=true</code> in backend environment before uploading.</div>`
      );
    }
    if (conn.connected && !conn.emailMatchesAllowed && conn.allowedEmail) {
      alerts.push(
        `<div class="gdrive-alert-box bad"><strong>Security Block — Account Mismatch:</strong> Uploads are blocked because the authorized account does not match <code>GDRIVE_ALLOWED_EMAIL</code>.</div>`
      );
    }
    if (!conn.encryptionConfigured) {
      alerts.push(
        `<div class="gdrive-alert-box warn"><strong>Encryption Key Required:</strong> Set a 64-hex <code>BACKUP_ENCRYPTION_KEY</code> in backend environment before running backups or storing seller documents.</div>`
      );
    }
    if (failures.length > 0) {
      const f = failures[0];
      alerts.push(
        `<div class="gdrive-alert-box bad"><strong>Failed Backup Alert (${failures.length} recent):</strong> Last failure (${esc(f.backupType)}) at ${esc(formatDate(f.createdAt))} — ${esc(f.errorMessage || 'Unknown error')}</div>`
      );
    }
    if (data?.persistenceMode === 'memory_fallback') {
      alerts.push(
        `<div class="gdrive-alert-box warn"><strong>Metadata Tables Not Provisioned:</strong> Using temporary in-memory log storage. Run <code>node backend/scripts/setup-backup-tables.js</code> (additive, non-destructive) to persist backup/audit/error/document/settlement records in Appwrite.</div>`
      );
    }
    if (alertWrap) alertWrap.innerHTML = alerts.join('');
  }

  async function loadGDriveDashboard(liveCheck = false) {
    try {
      const [statusRes, histRes, docsRes, auditRes, monRes] = await Promise.all([
        fetch(`${API_BASE}/admin/gdrive/status${liveCheck ? '?live=true' : ''}`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/backups/history?limit=25`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/seller-documents`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/audit-logs?limit=20`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/monitoring/events?limit=20`, { headers: authHeaders() })
      ]);

      if (statusRes.ok) {
        const statusData = await statusRes.json();
        renderStatus(statusData);
      }
      if (histRes.ok) {
        const histData = await histRes.json();
        renderBackupHistory(histData.backups || []);
      }
      if (docsRes.ok) {
        const docsData = await docsRes.json();
        renderSellerDocuments(docsData.documents || []);
      }
      if (auditRes.ok) {
        const auditData = await auditRes.json();
        renderAuditLogs(auditData.logs || []);
      }
      if (monRes.ok) {
        const monData = await monRes.json();
        renderMonitoringEvents(monData.events || []);
      }
    } catch (err) {
      setStatusMessage(`Could not load Drive backup panel: ${err?.message || 'Network error'}`, 'bad');
    }
  }

  function renderBackupHistory(items) {
    const el = document.getElementById('gdrive-history-table');
    if (!el) return;
    if (!items.length) {
      el.innerHTML = `<p class="muted" style="font-size:0.83rem;">No backup runs recorded yet.</p>`;
      return;
    }
    el.innerHTML = `
      <div class="admin-perf-table-wrap">
        <table class="admin-perf-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Type</th>
              <th>Status</th>
              <th>Rows / Tables</th>
              <th>Size</th>
              <th>Integrity</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((b) => {
              const st = String(b.status || 'unknown');
              const cls = st === 'success' || st === 'verified_dry_run' ? 'done' : (st === 'failed' ? 'bad' : 'active');
              const fileId = String(b.driveFileId || '').trim();
              return `
                <tr>
                  <td>${esc(formatDate(b.createdAt))}</td>
                  <td>${esc(b.backupType || 'manual')}</td>
                  <td><span class="perf-dot ${cls}"></span>${esc(st)}</td>
                  <td>${Number(b.rowCount) || 0} / ${Number(b.tableCount) || 0}</td>
                  <td>${esc(formatBytes(b.sizeBytes))}</td>
                  <td>${b.verified ? 'Verified' : '—'}</td>
                  <td>
                    ${fileId ? `
                      <button type="button" class="btn-sm" onclick="ocfVerifyBackup('${esc(jsArg(fileId))}')">Verify</button>
                      <button type="button" class="btn-sm" onclick="ocfDownloadBackup('${esc(jsArg(fileId))}', '${esc(jsArg(b.filename || 'backup.ocfbk'))}')">Download</button>
                    ` : `<small class="muted">${esc(b.errorMessage ? b.errorMessage.slice(0, 48) : 'Local only')}</small>`}
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSellerDocuments(items) {
    const el = document.getElementById('gdrive-seller-docs-list');
    if (!el) return;
    if (!items.length) {
      el.innerHTML = `<p class="muted" style="font-size:0.83rem;">No private seller documents stored yet.</p>`;
      return;
    }
    el.innerHTML = `
      <div class="admin-perf-table-wrap">
        <table class="admin-perf-table">
          <thead>
            <tr>
              <th>Seller</th>
              <th>Type</th>
              <th>File</th>
              <th>Size</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((d) => {
              const id = String(d.id || d._id || '');
              return `
                <tr>
                  <td><strong>${esc(d.sellerShopName || d.sellerId)}</strong><div class="muted" style="font-size:0.72rem;">${esc(d.sellerId)}</div></td>
                  <td>${esc(d.docType)}</td>
                  <td>${esc(d.originalFilename)}</td>
                  <td>${esc(formatBytes(d.sizeBytes))}</td>
                  <td>
                    <select aria-label="Document verification status" onchange="ocfUpdateSellerDocStatus('${esc(jsArg(id))}', this.value)">
                      ${['pending', 'verified', 'rejected', 'expired'].map((st) => `<option value="${st}" ${d.verificationStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <button type="button" class="btn-sm" onclick="ocfDownloadSellerDoc('${esc(jsArg(id))}', '${esc(jsArg(d.originalFilename || 'document'))}')">Download</button>
                    <button type="button" class="btn-sm" style="color:#991b1b;" onclick="ocfDeleteSellerDoc('${esc(jsArg(id))}')">Delete</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderAuditLogs(items) {
    const el = document.getElementById('gdrive-audit-logs');
    if (!el) return;
    if (!items.length) {
      el.innerHTML = `<p class="muted" style="font-size:0.82rem;">No audit events recorded yet.</p>`;
      return;
    }
    el.innerHTML = items.slice(0, 12).map((a) => `
      <div style="font-size:0.79rem; padding:5px 0; border-bottom:1px solid var(--border);">
        <strong>${esc(a.action)}</strong> · <span class="muted">${esc(a.actorEmailMasked || a.actorId)}</span> · <span>${esc(a.status)}</span>
        <span class="muted" style="float:right;">${esc(formatDate(a.createdAt))}</span>
      </div>
    `).join('');
  }

  function renderMonitoringEvents(items) {
    const el = document.getElementById('gdrive-monitoring-events');
    if (!el) return;
    if (!items.length) {
      el.innerHTML = `<p class="muted" style="font-size:0.82rem;">No backend/webhook/backup errors recorded.</p>`;
      return;
    }
    el.innerHTML = items.slice(0, 12).map((e) => `
      <div style="font-size:0.79rem; padding:5px 0; border-bottom:1px solid var(--border);">
        <span class="perf-dot ${e.severity === 'critical' || e.severity === 'error' ? 'bad' : 'active'}"></span>
        <strong>${esc(e.category)}</strong> (${esc(e.errorCode || e.statusCode || 'ERR')}) — ${esc(e.message)}
        <div class="muted" style="font-size:0.72rem;">${esc(e.method)} ${esc(e.route)} · ${esc(formatDate(e.createdAt))}</div>
      </div>
    `).join('');
  }

  async function runManualBackup(backupType = 'manual', dryRun = false) {
    const label = dryRun ? 'encrypted dry-run backup verification' : `${backupType} backup to dedicated Google Drive`;
    if (!dryRun && !confirm(`Start ${label}?`)) return;
    setStatusMessage(`Running ${label}...`, 'warn');
    try {
      const res = await fetch(`${API_BASE}/admin/backups/run`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ backupType, dryRun })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMessage(data?.message || `Backup failed (HTTP ${res.status}).`, 'bad');
        await loadGDriveDashboard(false);
        return;
      }
      setStatusMessage(
        `${dryRun ? 'Dry-run verified' : 'Backup uploaded & verified'}: ${data?.log?.filename || ''} (${formatBytes(data?.log?.sizeBytes)}, ${data?.log?.rowCount || 0} rows).`,
        'ok'
      );
      await loadGDriveDashboard(false);
    } catch (err) {
      setStatusMessage(`Backup error: ${err?.message || 'Network error'}`, 'bad');
    }
  }

  async function verifyBackup(fileId) {
    setStatusMessage('Downloading, decrypting, and verifying archive checksums...', 'warn');
    try {
      const res = await fetch(`${API_BASE}/admin/backups/${encodeURIComponent(fileId)}/verify`, {
        method: 'POST',
        headers: authHeaders(true)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setStatusMessage(data?.message || 'Archive verification failed!', 'bad');
        return;
      }
      setStatusMessage(`Archive verified OK: ${data.filename} (${data.rowCount} rows across ${data.tableCount} tables, keyId=${data.keyId}).`, 'ok');
    } catch (err) {
      setStatusMessage(`Verify error: ${err?.message || 'Network error'}`, 'bad');
    }
  }

  async function downloadBackup(fileId, filename) {
    try {
      await downloadBlobFromEndpoint(
        `${API_BASE}/admin/backups/${encodeURIComponent(fileId)}/download`,
        filename || 'backup.ocfbk'
      );
      setStatusMessage(`Downloaded encrypted archive: ${filename}`, 'ok');
    } catch (err) {
      setStatusMessage(`Download error: ${err?.message || 'Failed'}`, 'bad');
    }
  }

  async function generateReport(downloadLocal = true, uploadToDrive = false) {
    const sel = document.getElementById('gdrive-report-type')?.value || 'payments:payments';
    const [category, kind] = sel.split(':');
    const format = document.getElementById('gdrive-report-format')?.value || 'csv';
    const startDate = document.getElementById('gdrive-report-start')?.value || '';
    const endDate = document.getElementById('gdrive-report-end')?.value || '';
    const payload = { category, kind, format, uploadToDrive, startDate, endDate };

    setStatusMessage(`Generating ${kind} (${format.toUpperCase()}) report...`, 'warn');
    try {
      if (downloadLocal) {
        await downloadBlobFromEndpoint(
          `${API_BASE}/admin/reports/generate?download=true`,
          `ocf_${kind}.${format}`,
          { method: 'POST', body: JSON.stringify(payload) }
        );
        setStatusMessage(`Report downloaded (${format.toUpperCase()}).`, 'ok');
      } else {
        const res = await fetch(`${API_BASE}/admin/reports/generate`, {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({ ...payload, uploadToDrive: true })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setStatusMessage(data?.message || 'Could not archive report to Drive.', 'bad');
          return;
        }
        setStatusMessage(`Report archived privately to Google Drive: ${data.filename}`, 'ok');
      }
      await loadGDriveDashboard(false);
    } catch (err) {
      setStatusMessage(`Report error: ${err?.message || 'Failed'}`, 'bad');
    }
  }

  async function uploadSellerDocument(e) {
    e.preventDefault();
    const sellerId = document.getElementById('gdrive-doc-seller-id')?.value.trim() || '';
    const docType = document.getElementById('gdrive-doc-type')?.value || 'fssai_certificate';
    const notes = document.getElementById('gdrive-doc-notes')?.value.trim() || '';
    const fileInput = document.getElementById('gdrive-doc-file');
    const file = fileInput?.files?.[0];
    if (!sellerId || !file) {
      return setStatusMessage('Seller ID and document file (PDF/JPG/PNG/WebP) are required.', 'warn');
    }
    const fd = new FormData();
    fd.append('sellerId', sellerId);
    fd.append('docType', docType);
    fd.append('notes', notes);
    fd.append('document', file);

    setStatusMessage('Encrypting and uploading private seller document...', 'warn');
    try {
      const res = await fetch(`${API_BASE}/admin/seller-documents`, {
        method: 'POST',
        headers: authHeaders(false),
        body: fd
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return setStatusMessage(data?.message || 'Document upload failed.', 'bad');
      }
      if (fileInput) fileInput.value = '';
      setStatusMessage(`Document encrypted & stored privately (no public link created).`, 'ok');
      await loadGDriveDashboard(false);
    } catch (err) {
      setStatusMessage(`Upload error: ${err?.message || 'Network error'}`, 'bad');
    }
  }

  async function downloadSellerDoc(docId, filename) {
    try {
      await downloadBlobFromEndpoint(
        `${API_BASE}/admin/seller-documents/${encodeURIComponent(docId)}/download`,
        filename || 'seller_document'
      );
    } catch (err) {
      setStatusMessage(`Document download error: ${err?.message || 'Failed'}`, 'bad');
    }
  }

  async function updateSellerDocStatus(docId, status) {
    try {
      const res = await fetch(`${API_BASE}/admin/seller-documents/${encodeURIComponent(docId)}/status`, {
        method: 'PATCH',
        headers: authHeaders(true),
        body: JSON.stringify({ status })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return setStatusMessage(data?.message || 'Could not update status.', 'bad');
      }
      setStatusMessage(`Document marked "${status}".`, 'ok');
      await loadGDriveDashboard(false);
    } catch (err) {
      setStatusMessage(`Status update failed: ${err?.message || 'Network error'}`, 'bad');
    }
  }

  async function deleteSellerDoc(docId) {
    if (!confirm('Permanently delete this private seller document from Drive and metadata?')) return;
    try {
      const res = await fetch(`${API_BASE}/admin/seller-documents/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers: authHeaders(false)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setStatusMessage(data?.message || 'Could not delete document.', 'bad');
      setStatusMessage('Seller document deleted.', 'ok');
      await loadGDriveDashboard(false);
    } catch (err) {
      setStatusMessage(`Delete error: ${err?.message || 'Network error'}`, 'bad');
    }
  }

  async function recordServerSettlement(orderId) {
    try {
      const res = await fetch(`${API_BASE}/admin/settlements`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ orderId })
      });
      if (!res.ok) return false;
      return true;
    } catch {
      return false;
    }
  }

  function initAdminBackupSection() {
    const details = document.getElementById('sec-backups');
    if (!initialized && details) {
      initialized = true;
      details.addEventListener('toggle', () => {
        if (details.open) loadGDriveDashboard(false);
      });
    }
    loadGDriveDashboard(false);
  }

  Object.assign(window, {
    initAdminBackupSection,
    loadGDriveDashboard,
    ocfRunManualBackup: runManualBackup,
    ocfVerifyBackup: verifyBackup,
    ocfDownloadBackup: downloadBackup,
    ocfGenerateReport: generateReport,
    ocfUploadSellerDocument: uploadSellerDocument,
    ocfDownloadSellerDoc: downloadSellerDoc,
    ocfUpdateSellerDocStatus: updateSellerDocStatus,
    ocfDeleteSellerDoc: deleteSellerDoc,
    ocfRecordServerSettlement: recordServerSettlement
  });
})();
