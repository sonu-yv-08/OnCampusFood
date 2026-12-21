(function () {
  'use strict';

  const MAX_TEXT = 200;
  const MAX_IMG_BYTES = 150 * 1024;
  const POLL_MS = 25000;

  let pollTimer = null;
  let pendingImageBlob = null;
  let pendingImageName = '';
  let activeObjectUrls = [];
  let imageBlobCache = new Map(); // msgId -> objectUrl
  let imageBlobDataCache = new Map(); // msgId -> { blob, objectUrl, mime }
  let activeLightboxMsgId = '';
  let isSending = false;
  let activeCameraStream = null;
  let activeCameraFacingMode = 'environment';
  let cameraSessionToken = 0;

  function getApiBase() {
    try {
      if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
        return 'https://oncampusfood.me/api';
      }
      const p = window.location.protocol;
      if (p === 'capacitor:' || p === 'ionic:' || p === 'file:') return 'https://oncampusfood.me/api';
      const h = window.location.hostname;
      if ((h === 'localhost' || h === '127.0.0.1') && !window.location.port) return 'https://oncampusfood.me/api';
      if (h === 'localhost' || h === '127.0.0.1') return 'http://localhost:5000/api';
    } catch {}
    return '/api';
  }

  const API_BASE = getApiBase();

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function jsArg(val) {
    return String(val ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  function getToken() {
    try { return localStorage.getItem('hb_token') || ''; } catch { return ''; }
  }

  function authHeaders(isJson = false) {
    const h = {};
    if (isJson) h['Content-Type'] = 'application/json';
    const tok = getToken();
    if (tok) h.Authorization = `Bearer ${tok}`;
    return h;
  }

  function formatRelative(ts) {
    const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts || 0)) / 1000));
    if (diffSec < 60) return 'just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 48) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  function formatKb(bytes) {
    return `${Math.max(1, Math.round((Number(bytes) || 0) / 1024))} KB`;
  }

  function showStatus(msg, kind = 'warn') {
    const el = document.getElementById('ocf-comm-status');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.className = `ocf-comm-status ${kind}`;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function updateCommunityCharCount() {
    const inp = document.getElementById('ocf-comm-input');
    const lbl = document.getElementById('ocf-comm-count');
    if (lbl) lbl.textContent = `${(inp?.value || '').length}/${MAX_TEXT}`;
  }

  function clearPendingImage() {
    pendingImageBlob = null;
    pendingImageName = '';
    const wrap = document.getElementById('ocf-comm-img-preview');
    const thumb = document.getElementById('ocf-comm-img-thumb');
    if (thumb && thumb.dataset.objUrl) {
      URL.revokeObjectURL(thumb.dataset.objUrl);
      delete thumb.dataset.objUrl;
    }
    if (thumb) thumb.src = '';
    if (wrap) wrap.classList.add('hidden');
  }

  function stopCommunityCameraStream() {
    if (activeCameraStream) {
      try {
        activeCameraStream.getTracks().forEach((track) => track.stop());
      } catch {}
      activeCameraStream = null;
    }
    const videoEl = document.getElementById('ocf-comm-cam-video');
    if (videoEl) {
      try { videoEl.srcObject = null; } catch {}
    }
  }

  function closeCommunityLiveCamera() {
    cameraSessionToken += 1;
    stopCommunityCameraStream();
    const modal = document.getElementById('ocf-comm-camera-modal');
    if (modal) modal.classList.add('hidden');
  }

  function setCameraStatus(text, isError = false) {
    const statusEl = document.getElementById('ocf-comm-cam-status');
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.style.color = isError ? '#991B1B' : '#5D534B';
  }

  async function openCommunityLiveCamera(facingMode = activeCameraFacingMode) {
    if (!getToken()) {
      return showStatus('Please log in first to capture a live photo.', 'warn');
    }
    const targetMode = facingMode === 'user' ? 'user' : 'environment';
    activeCameraFacingMode = targetMode;
    const myToken = ++cameraSessionToken;
    stopCommunityCameraStream();

    const modal = document.getElementById('ocf-comm-camera-modal');
    const videoEl = document.getElementById('ocf-comm-cam-video');
    const snapBtn = document.getElementById('ocf-comm-cam-snap-btn');
    if (!modal || !videoEl) {
      return showStatus('Camera interface unavailable on this page.', 'bad');
    }

    modal.classList.remove('hidden');
    // Mirror preview for front camera so framing feels natural; captured frame stays un-mirrored
    videoEl.style.transform = targetMode === 'user' ? 'scaleX(-1)' : 'none';
    videoEl.muted = true;
    videoEl.setAttribute('playsinline', '');
    if (snapBtn) snapBtn.disabled = true;
    setCameraStatus('Starting live camera...');

    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetMode },
              width: { ideal: 1280 },
              height: { ideal: 960 }
            },
            audio: false
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: targetMode },
            audio: false
          });
        }
        if (myToken !== cameraSessionToken) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        activeCameraStream = stream;
        videoEl.srcObject = stream;
        await videoEl.play?.().catch(() => {});
        setCameraStatus('Tap Capture (≤150 KB)');
        if (snapBtn) snapBtn.disabled = false;
        return;
      } catch {
        // Strictly live camera only — never fall back to saved gallery / file picker
      }
    }

    if (myToken !== cameraSessionToken) return;
    setCameraStatus(
      'Live camera access is required. Saved photos from phone or laptop cannot be uploaded. Please allow camera permission and retry.',
      true
    );
    showStatus('Live camera access is required. Saved photos cannot be uploaded.', 'bad');
  }

  function flipCommunityCamera() {
    const nextMode = activeCameraFacingMode === 'environment' ? 'user' : 'environment';
    openCommunityLiveCamera(nextMode);
  }

  async function compressVideoFrameToLimit(videoEl) {
    const srcW = videoEl.videoWidth;
    const srcH = videoEl.videoHeight;
    let maxDim = 900;
    const qualities = [0.68, 0.56, 0.45, 0.35];

    for (let round = 0; round < 3; round++) {
      let w = srcW;
      let h = srcH;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.max(1, Math.round((h * maxDim) / w));
          w = maxDim;
        } else {
          w = Math.max(1, Math.round((w * maxDim) / h));
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(videoEl, 0, 0, w, h);

      for (const q of qualities) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
        if (blob && blob.size <= MAX_IMG_BYTES) {
          return blob;
        }
      }
      maxDim = Math.round(maxDim * 0.72);
    }

    throw new Error('Could not compress live photo under 150 KB. Please move slightly back and retry.');
  }

  async function captureCommunityCameraFrame() {
    const videoEl = document.getElementById('ocf-comm-cam-video');
    const snapBtn = document.getElementById('ocf-comm-cam-snap-btn');
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
      return setCameraStatus('Camera feed is not ready yet. Please allow camera access and retry.', true);
    }
    if (snapBtn) snapBtn.disabled = true;
    setCameraStatus('Compressing live photo...');
    try {
      const blob = await compressVideoFrameToLimit(videoEl);
      clearPendingImage();
      pendingImageBlob = blob;
      pendingImageName = `live-photo-${Date.now()}.jpg`;
      const objUrl = URL.createObjectURL(blob);
      activeObjectUrls.push(objUrl);

      const thumb = document.getElementById('ocf-comm-img-thumb');
      const meta = document.getElementById('ocf-comm-img-meta');
      const wrap = document.getElementById('ocf-comm-img-preview');
      if (thumb) {
        thumb.src = objUrl;
        thumb.dataset.objUrl = objUrl;
      }
      if (meta) meta.textContent = `${formatKb(blob.size)} · 48h`;
      if (wrap) wrap.classList.remove('hidden');
      closeCommunityLiveCamera();
      showStatus('');
    } catch (err) {
      if (snapBtn) snapBtn.disabled = false;
      setCameraStatus(err?.message || 'Could not capture live photo.', true);
    }
  }

  async function loadProtectedCommunityImage(msgId, imgEl) {
    if (!imgEl || !msgId) return;
    if (imageBlobCache.has(msgId)) {
      imgEl.src = imageBlobCache.get(msgId);
      imgEl.classList.remove('hidden');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/community/images/${encodeURIComponent(msgId)}`, {
        headers: authHeaders(false)
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const mime = String(blob.type || 'image/jpeg').toLowerCase();
      const objUrl = URL.createObjectURL(blob);
      activeObjectUrls.push(objUrl);
      imageBlobCache.set(msgId, objUrl);
      imageBlobDataCache.set(msgId, { blob, objectUrl: objUrl, mime });
      imgEl.src = objUrl;
      imgEl.classList.remove('hidden');
    } catch {}
  }

  function renderMessages(messages) {
    const feed = document.getElementById('ocf-comm-feed');
    if (!feed) return;
    if (!Array.isArray(messages) || !messages.length) {
      feed.innerHTML = `<div class="ocf-comm-empty">No campus messages yet. Say hi to your hostel mates!</div>`;
      return;
    }

    const nearBottom = (feed.scrollHeight - feed.scrollTop - feed.clientHeight) < 80;
    feed.innerHTML = messages.map((m) => {
      const roleTag = m.senderRole === 'admin'
        ? 'ADMIN'
        : (m.senderRole === 'seller' ? 'SELLER' : '');
      const repBadge = m.reportCount > 0 ? `<span class="ocf-comm-flag">${m.reportCount} reported</span>` : '';
      const reportBtn = !m.isOwn
        ? `<button type="button" class="ocf-comm-link-btn ocf-comm-inline-report" title="Report message" onclick="reportCommunityMessage('${esc(jsArg(m.id))}')">Report</button>`
        : '';
      const deleteBtn = m.canDelete
        ? `<button type="button" class="ocf-comm-icon-btn danger" aria-label="Delete message" title="Delete message" onclick="deleteCommunityMessage('${esc(jsArg(m.id))}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg></button>`
        : '';
      return `
        <div class="ocf-comm-msg${m.isOwn ? ' is-own' : ''}${m.hasImage ? ' has-img' : ''}">
          <div class="ocf-comm-msg-meta">
            <strong class="ocf-comm-sender">${esc(m.senderName)}</strong>
            ${roleTag ? `<span class="ocf-comm-role">${roleTag}</span>` : ''}
            ${repBadge}
            <span class="ocf-comm-time">${esc(formatRelative(m.createdAt))}</span>
            ${reportBtn}
            ${deleteBtn}
          </div>
          ${m.text ? `<div class="ocf-comm-msg-text">${esc(m.text)}</div>` : ''}
          ${m.hasImage ? `<img class="ocf-comm-msg-img hidden" data-cimg-id="${esc(m.id)}" alt="Community photo" role="button" tabindex="0" title="Tap to view full screen" loading="lazy" onclick="openCommunityImageLightbox('${esc(jsArg(m.id))}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openCommunityImageLightbox('${esc(jsArg(m.id))}');}" />` : ''}
        </div>
      `;
    }).join('');

    feed.querySelectorAll('img[data-cimg-id]').forEach((imgEl) => {
      loadProtectedCommunityImage(imgEl.getAttribute('data-cimg-id'), imgEl);
    });

    if (nearBottom) {
      requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
    }
  }

  async function loadMessages(silent = false) {
    const feed = document.getElementById('ocf-comm-feed');
    if (!getToken()) {
      showStatus('');
      if (feed) {
        feed.innerHTML = `
          <div class="ocf-comm-empty">
            Log in to join your college community chat.<br/>
            <button type="button" class="btn-primary" style="margin-top:10px;" onclick="window.location.href='./index.html?stay=1'">Go Back &amp; Log In</button>
          </div>
        `;
      }
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/community/messages`, { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        let friendlyMsg = data?.message || 'Could not load community chat.';
        let actionHtml = `<button type="button" class="btn-outline" style="margin-top:10px;" onclick="refreshCommunityMessages()">Retry</button>`;
        if (res.status === 401) {
          friendlyMsg = 'Your session expired. Please log in again to view community chat.';
          actionHtml = `<button type="button" class="btn-primary" style="margin-top:10px;" onclick="window.location.href='./index.html?stay=1'">Go Back &amp; Log In</button>`;
        } else if (res.status === 404) {
          friendlyMsg = 'Community chat is updating right now. Please try again in a moment.';
        } else if (res.status === 429) {
          friendlyMsg = 'Too many refreshes right now. Please wait a minute and tap Retry.';
        }
        if (!silent) showStatus(friendlyMsg, res.status === 401 ? 'warn' : 'bad');
        if (feed && !silent) {
          feed.innerHTML = `<div class="ocf-comm-empty">${esc(friendlyMsg)}<br/>${actionHtml}</div>`;
        }
        return;
      }
      const titleEl = document.getElementById('ocf-comm-title');
      if (titleEl) titleEl.textContent = `${data.college} Community`;
      if (!silent) showStatus('');
      renderMessages(data.messages || []);
    } catch {
      if (!silent) {
        showStatus('Network error loading community chat.', 'bad');
        if (feed) {
          feed.innerHTML = `
            <div class="ocf-comm-empty">
              Could not reach the server. Check your internet connection.<br/>
              <button type="button" class="btn-outline" style="margin-top:10px;" onclick="refreshCommunityMessages()">Retry</button>
            </div>
          `;
        }
      }
    }
  }

  async function sendCommunityMessage(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (isSending) return;
    if (!getToken()) return showStatus('Please log in first.', 'warn');

    const inp = document.getElementById('ocf-comm-input');
    const btn = document.getElementById('ocf-comm-send-btn');
    const text = String(inp?.value || '').trim();
    if (!text && !pendingImageBlob) return;
    if (text.length > MAX_TEXT) return showStatus(`Max ${MAX_TEXT} characters allowed.`, 'bad');

    isSending = true;
    if (btn) { btn.disabled = true; btn.textContent = '...'; }
    showStatus('');

    try {
      let res;
      if (pendingImageBlob) {
        const fd = new FormData();
        if (text) fd.append('text', text);
        fd.append('capturedLive', 'true');
        fd.append('image', pendingImageBlob, pendingImageName || 'live-photo.jpg');
        res = await fetch(`${API_BASE}/community/messages`, {
          method: 'POST',
          headers: authHeaders(false),
          body: fd
        });
      } else {
        res = await fetch(`${API_BASE}/community/messages`, {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({ text })
        });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        let sendErr = data?.message || 'Could not send message.';
        if (res.status === 401) sendErr = 'Session expired. Please log in again.';
        else if (res.status === 404) sendErr = 'Community chat is updating right now. Please try again in a moment.';
        else if (res.status === 429) sendErr = 'Too many requests right now. Please wait a minute and try again.';
        showStatus(sendErr, 'bad');
        return;
      }
      if (inp) inp.value = '';
      updateCommunityCharCount();
      clearPendingImage();
      await loadMessages(true);
    } catch {
      showStatus('Network error sending message.', 'bad');
    } finally {
      isSending = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Send'; }
    }
  }

  async function reportCommunityMessage(id) {
    if (!id) return;
    try {
      const res = await fetch(`${API_BASE}/community/messages/${encodeURIComponent(id)}/report`, {
        method: 'POST',
        headers: authHeaders(false)
      });
      const data = await res.json().catch(() => ({}));
      showStatus(data?.message || (res.ok ? 'Reported.' : 'Could not report.'), res.ok ? 'ok' : 'bad');
    } catch {
      showStatus('Network error.', 'bad');
    }
  }

  async function deleteCommunityMessage(id) {
    if (!id || !confirm('Delete this message?')) return;
    try {
      const res = await fetch(`${API_BASE}/community/messages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(false)
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return showStatus(data?.message || 'Could not delete.', 'bad');
      }
      if (imageBlobCache.has(id)) {
        URL.revokeObjectURL(imageBlobCache.get(id));
        imageBlobCache.delete(id);
      }
      imageBlobDataCache.delete(id);
      if (activeLightboxMsgId === id) closeCommunityImageLightbox();
      await loadMessages(true);
    } catch {
      showStatus('Network error.', 'bad');
    }
  }

  function goBackFromCommunity() {
    cleanupCommunitySession();
    try {
      const ref = String(document.referrer || '').toLowerCase();
      if (window.history.length > 1 && ref && ref.indexOf(window.location.origin.toLowerCase()) === 0) {
        window.history.back();
        return;
      }
    } catch {}
    window.location.href = './index.html?stay=1';
  }

  function isNativeShell() {
    try {
      if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
        return true;
      }
      const p = window.location.protocol;
      if (p === 'capacitor:' || p === 'ionic:' || p === 'file:') return true;
      const h = window.location.hostname;
      if ((h === 'localhost' || h === '127.0.0.1') && !window.location.port) return true;
    } catch {}
    return false;
  }

  function mimeToExt(mime = '') {
    const m = String(mime || '').toLowerCase();
    if (m.includes('png')) return 'png';
    if (m.includes('webp')) return 'webp';
    return 'jpg';
  }

  function openCommunityImageLightbox(msgId) {
    const cleanId = String(msgId || '').trim();
    if (!cleanId) return;
    const entry = imageBlobDataCache.get(cleanId);
    const objUrl = entry?.objectUrl || imageBlobCache.get(cleanId) || '';
    if (!objUrl) return;
    const modal = document.getElementById('ocf-comm-lightbox');
    const imgEl = document.getElementById('ocf-comm-lightbox-img');
    if (!modal || !imgEl) return;
    activeLightboxMsgId = cleanId;
    imgEl.src = objUrl;
    modal.classList.remove('hidden');
  }

  function closeCommunityImageLightbox() {
    activeLightboxMsgId = '';
    const modal = document.getElementById('ocf-comm-lightbox');
    const imgEl = document.getElementById('ocf-comm-lightbox-img');
    if (modal) modal.classList.add('hidden');
    if (imgEl) imgEl.src = '';
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Could not read photo data.'));
      reader.readAsDataURL(blob);
    });
  }

  async function downloadCommunityLightboxImage() {
    const msgId = activeLightboxMsgId;
    if (!msgId) return;
    const entry = imageBlobDataCache.get(msgId);
    if (!entry?.blob || !entry?.objectUrl) {
      showStatus('Photo is still loading. Please try again.', 'warn');
      return;
    }

    const mime = entry.mime || entry.blob.type || 'image/jpeg';
    const ext = mimeToExt(mime);
    const safeId = String(msgId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'photo';
    const filename = `oncampusfood-${safeId}-${Date.now()}.${ext}`;

    // 1. Native Android APK bridge -> saves directly into Gallery (Pictures/OnCampusFood)
    try {
      if (window.AndroidAuth && typeof window.AndroidAuth.saveImage === 'function') {
        const dataUrl = await blobToDataUrl(entry.blob);
        const queued = window.AndroidAuth.saveImage(dataUrl, filename);
        if (queued) {
          showStatus('Photo saved to your Gallery (Pictures/OnCampusFood).', 'ok');
          return;
        }
      }
    } catch {}

    // 2. Native iOS / mobile Share Sheet fallback (Save Image to Photos)
    if (isNativeShell() && typeof File === 'function' && navigator.share) {
      try {
        const fileObj = new File([entry.blob], filename, { type: mime });
        if (!navigator.canShare || navigator.canShare({ files: [fileObj] })) {
          await navigator.share({ files: [fileObj], title: 'OnCampusFood Photo' });
          return;
        }
      } catch (shareErr) {
        if (shareErr?.name === 'AbortError') return;
      }
    }

    // 3. Standard Web Browser download (desktop + mobile)
    try {
      const a = document.createElement('a');
      a.href = entry.objectUrl;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 250);
      showStatus('Photo download started.', 'ok');
    } catch {
      showStatus('Could not save photo on this device.', 'bad');
    }
  }

  function cleanupCommunitySession() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    closeCommunityLiveCamera();
    closeCommunityImageLightbox();
    clearPendingImage();
    activeObjectUrls.forEach((u) => URL.revokeObjectURL(u));
    activeObjectUrls = [];
    imageBlobCache = new Map();
    imageBlobDataCache = new Map();
  }

  function openCommunityModal() {
    window.location.href = './community.html';
  }

  function closeCommunityModal() {
    goBackFromCommunity();
  }

  function refreshCommunityMessages() {
    loadMessages(false);
  }

  function handleCameraEscapeKey(e) {
    if (e.key === 'Escape') {
      const lbModal = document.getElementById('ocf-comm-lightbox');
      if (lbModal && !lbModal.classList.contains('hidden')) {
        closeCommunityImageLightbox();
        return;
      }
      const camModal = document.getElementById('ocf-comm-camera-modal');
      if (camModal && !camModal.classList.contains('hidden')) {
        closeCommunityLiveCamera();
      }
    }
  }

  function initCommunityPageIfPresent() {
    if (!document.getElementById('ocf-comm-feed')) return;
    updateCommunityCharCount();
    loadMessages(false);
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!document.hidden) loadMessages(true);
    }, POLL_MS);
    window.addEventListener('keydown', handleCameraEscapeKey);
    window.addEventListener('beforeunload', cleanupCommunitySession);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCommunityPageIfPresent);
  } else {
    initCommunityPageIfPresent();
  }

  Object.assign(window, {
    openCommunityModal,
    closeCommunityModal,
    goBackFromCommunity,
    refreshCommunityMessages,
    sendCommunityMessage,
    openCommunityLiveCamera,
    closeCommunityLiveCamera,
    flipCommunityCamera,
    captureCommunityCameraFrame,
    clearCommunityPendingImage: clearPendingImage,
    updateCommunityCharCount,
    reportCommunityMessage,
    deleteCommunityMessage,
    openCommunityImageLightbox,
    closeCommunityImageLightbox,
    downloadCommunityLightboxImage
  });
})();
