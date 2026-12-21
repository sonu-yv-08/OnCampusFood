(function () {
  try {
    var isNative = false;
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
      isNative = true;
    } else {
      var proto = window.location.protocol;
      var host = window.location.hostname;
      if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') {
        isNative = true;
      } else if ((host === 'localhost' || host === '127.0.0.1') && !window.location.port) {
        isNative = true;
      }
    }
    if (isNative) {
      document.documentElement.classList.add('ocf-is-native-app');
    }
  } catch (err) {}

  window.openFooterFeedbackModal = window.openFooterFeedbackModal || function () {
    var m = document.getElementById('footer-feedback-modal');
    var st = document.getElementById('footer-feedback-status');
    var nameEl = document.getElementById('footer-feedback-name');
    var phoneEl = document.getElementById('footer-feedback-phone');

    if (st) {
      st.textContent = '';
      st.classList.add('hidden');
    }

    try {
      var u = JSON.parse(localStorage.getItem('hb_user') || 'null');
      if (u && typeof u === 'object') {
        if (nameEl && !nameEl.value && u.name) nameEl.value = String(u.name).trim();
        if (phoneEl && !phoneEl.value) {
          var digits = String(u.phone || u.whatsappNumber || '').replace(/\D/g, '');
          if (digits.length >= 10) phoneEl.value = digits.slice(-10);
        }
      }
    } catch (err) {}

    if (m) m.classList.remove('hidden');
    if (nameEl) nameEl.focus();
  };

  window.closeFooterFeedbackModal = window.closeFooterFeedbackModal || function () {
    var m = document.getElementById('footer-feedback-modal');
    if (m) m.classList.add('hidden');
  };

  window.submitFooterFeedback = window.submitFooterFeedback || function (e) {
    if (e && e.preventDefault) e.preventDefault();
    var nameEl = document.getElementById('footer-feedback-name');
    var phoneEl = document.getElementById('footer-feedback-phone');
    var txt = document.getElementById('footer-feedback-text');
    var st = document.getElementById('footer-feedback-status');

    var senderName = nameEl ? String(nameEl.value || '').trim() : '';
    var senderPhone = phoneEl ? String(phoneEl.value || '').replace(/\D/g, '').trim() : '';
    var val = txt ? String(txt.value || '').trim() : '';

    if (!senderName) {
      if (st) {
        st.textContent = 'Please enter your name.';
        st.classList.remove('hidden');
      }
      if (nameEl) nameEl.focus();
      return;
    }
    if (!/^[6-9]\d{9}$/.test(senderPhone)) {
      if (st) {
        st.textContent = 'Please enter a valid 10-digit phone number.';
        st.classList.remove('hidden');
      }
      if (phoneEl) phoneEl.focus();
      return;
    }
    if (!val) return;

    var senderRole = 'guest';
    var collegeName = '';
    try {
      var u = JSON.parse(localStorage.getItem('hb_user') || 'null');
      if (u && typeof u === 'object') {
        senderRole = String(u.role || 'customer').trim();
        collegeName = String(u.college || '').trim();
      }
      if (!collegeName) {
        collegeName = String(localStorage.getItem('ocf_selected_college') || '').trim();
      }
    } catch (err) {}

    var entry = {
      id: 'fb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: senderName,
      phone: senderPhone,
      message: val,
      role: senderRole,
      college: collegeName,
      at: Date.now()
    };

    try {
      var list = JSON.parse(localStorage.getItem('ocf_user_feedback_v1') || '[]');
      if (!Array.isArray(list)) list = [];
      list.unshift(entry);
      localStorage.setItem('ocf_user_feedback_v1', JSON.stringify(list.slice(0, 50)));
    } catch (err) {}

    var submitBtn = document.getElementById('footer-feedback-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending...';
    }
    if (st) {
      st.textContent = 'Sending feedback...';
      st.classList.remove('hidden');
    }

    var isNativeApk = (function () {
      try {
        if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) return true;
        var p = window.location.protocol;
        if (p === 'capacitor:' || p === 'ionic:' || p === 'file:') return true;
        var h = window.location.hostname;
        if ((h === 'localhost' || h === '127.0.0.1') && !window.location.port) return true;
      } catch (e) {}
      return false;
    })();
    var apiBase = isNativeApk
      ? 'https://oncampusfood.me/api'
      : ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
          ? 'http://localhost:5000/api'
          : '/api');

    var reqHeaders = { 'Content-Type': 'application/json' };
    try {
      var authTok = localStorage.getItem('hb_token');
      if (authTok) reqHeaders.Authorization = 'Bearer ' + authTok;
    } catch (e) {}

    fetch(apiBase + '/feedback', {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify(entry)
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        if (!result.ok) {
          throw new Error(result.data && result.data.message ? result.data.message : 'Could not send feedback.');
        }
        if (st) {
          st.textContent = result.data && result.data.emailed
            ? 'Thanks! Feedback sent to our team.'
            : 'Thanks! Feedback saved.';
          st.classList.remove('hidden');
        }
        if (txt) txt.value = '';
      })
      .catch(function (err) {
        if (st) {
          st.textContent = (err && err.message) ? err.message : 'Saved locally. Could not email right now.';
          st.classList.remove('hidden');
        }
      })
      .finally(function () {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Feedback';
        }
      });
  };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && typeof window.closeFooterFeedbackModal === 'function') {
      window.closeFooterFeedbackModal();
    }
  });
})();
