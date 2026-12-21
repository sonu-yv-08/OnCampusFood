const SUPPORT_FEEDBACK_EMAIL = 'oncampusfood14@gmail.com';

const TERMINAL_ORDER_STATUSES = new Set([
  'Delivered',
  'Closed',
  'Closed by Seller',
  'Rejected by Seller',
  'Cancelled by Customer'
]);

function escapeOrderHtml(str = '') {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOrderDocId(order = {}) {
  return String(order?._id || order?.$id || '').trim();
}

function defaultStatusClass(status = '') {
  if (status === 'Pending Seller Approval') return 'badge-pending';
  if (status === 'Order Confirmed' || status === 'Delivered') return 'badge-confirmed';
  if (status === 'On the Way' || status === 'Preparing') return 'badge-way';
  if (
    status === 'Rejected by Seller' ||
    status === 'Cancelled by Customer' ||
    status === 'Closed by Seller' ||
    status === 'Closed'
  ) {
    return 'badge-rejected';
  }
  return '';
}

function defaultMaskUtr(utr = '') {
  if (!utr) return '';
  return `XXXX-XXXX-${String(utr).slice(-4)}`;
}

export function buildCustomerFeedbackMailto(user = null, college = '') {
  const name = String(user?.name || 'Customer').trim();
  const email = String(user?.email || '').trim();
  const col = String(college || user?.college || '').trim();
  const subject = encodeURIComponent(`OnCampusFood Feedback - ${name}`);
  const body = encodeURIComponent(
    `Hi OnCampusFood Team,\n\nName: ${name}\nEmail: ${email || 'Not provided'}\nCollege: ${col || 'Not selected'}\n\nFeedback / Message:\n`
  );
  return `mailto:${SUPPORT_FEEDBACK_EMAIL}?subject=${subject}&body=${body}`;
}

export function renderOrdersFeedbackBanner(user = null, college = '') {
  const mailHref = buildCustomerFeedbackMailto(user, college);
  return `
    <div class="orders-feedback-bar">
      <span style="font-size:0.84rem;">
        Have feedback or order help needed? Mail <strong>${escapeOrderHtml(SUPPORT_FEEDBACK_EMAIL)}</strong>
      </span>
      <a href="${mailHref}" class="btn-outline nav-btn" style="text-decoration:none; padding:6px 12px; font-size:0.82rem;">
        Send Feedback Mail
      </a>
    </div>
  `;
}

export function renderOrdersCollectionHtml(orders = [], helpers = {}) {
  const {
    getRemainingCancelMs = () => 0,
    formatCountdown = (ms) => `${Math.max(0, Math.ceil(ms / 1000))}s`,
    getStatusBadgeClass = defaultStatusClass,
    maskUtr = defaultMaskUtr,
    renderChatBox = () => '',
    renderOrderStatusStepper = null,
    viewerRole = 'customer'
  } = helpers;

  if (!Array.isArray(orders) || !orders.length) {
    return `<p class="muted">No orders placed yet.</p>`;
  }

  const nonTerminal = (o) => !TERMINAL_ORDER_STATUSES.has(String(o?.orderStatus || '').trim());

  return orders
    .map((o) => {
      const orderId = getOrderDocId(o);
      const remMs = nonTerminal(o) ? Number(getRemainingCancelMs(o) || 0) : 0;
      const canCancel = remMs > 0 && Boolean(orderId);
      const orderShortId = escapeOrderHtml(orderId.slice(-5).toUpperCase());
      const itemsText = Array.isArray(o.items)
        ? o.items.map((i) => `${escapeOrderHtml(i.name)} × ${Number(i.quantity ?? i.qty) || 1}`).join(', ')
        : '';
      const stepperHtml = typeof renderOrderStatusStepper === 'function'
        ? renderOrderStatusStepper({ ...o, _id: orderId })
        : '';

      return `
        <div class="order-card">
          <div class="order-top">
            <span>Order #${orderShortId} · ₹${Number(o.totalAmount) || 0}</span>
            <span class="status-tag ${getStatusBadgeClass(o.orderStatus)}">${escapeOrderHtml(o.orderStatus)}</span>
          </div>
          <p class="muted">${itemsText}</p>
          ${stepperHtml}
          <p style="margin-top:8px; font-size:0.84rem;">
            Payment: <strong>${o.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI QR'}</strong>
            ${o.utrNumber ? ` · Ref <span class="no-copy-utr" oncopy="return false">${escapeOrderHtml(maskUtr(o.utrNumber))}</span>` : ''}
            · <span class="paid-tag">${escapeOrderHtml(o.paymentStatus)}</span>
          </p>
          ${o.customerPhone ? `<p class="muted" style="margin-top:4px; font-size:0.8rem;">Phone: <strong>${escapeOrderHtml(o.customerPhone)}</strong></p>` : ''}
          ${canCancel ? `
            <div class="cancel-window-box" data-cancel-order-id="${escapeOrderHtml(orderId)}">
              <span>Cancel window: <strong data-cancel-timer>${escapeOrderHtml(formatCountdown(remMs))}</strong> left</span>
              <button type="button" class="btn-cancel-order" onclick="cancelCustomerOrder('${escapeOrderHtml(orderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'"))}')">Cancel Order</button>
            </div>
          ` : ''}
          ${renderChatBox({ ...o, _id: orderId }, true, viewerRole)}
        </div>
      `;
    })
    .join('');
}

export function openOrdersStatusView(options = {}) {
  const {
    modalId = 'orders-status-modal',
    sectionId = 'customer-orders-section',
    onBeforeOpen = null
  } = options;

  if (typeof onBeforeOpen === 'function') {
    onBeforeOpen();
  }

  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('hidden');
    return;
  }

  const section = document.getElementById(sectionId);
  if (section) {
    section.classList.remove('hidden');
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export function closeOrdersStatusView(modalId = 'orders-status-modal') {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('hidden');
  }
}

if (typeof window !== 'undefined') {
  window.OrdersViewModule = {
    SUPPORT_FEEDBACK_EMAIL,
    buildCustomerFeedbackMailto,
    renderOrdersFeedbackBanner,
    renderOrdersCollectionHtml,
    openOrdersStatusView,
    closeOrdersStatusView
  };
}