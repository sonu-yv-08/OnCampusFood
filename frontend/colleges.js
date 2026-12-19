export const COLLEGES = [
  'SRM University-AP',
  'VIT-AP University',
  'KL University',
  'Andhra University',
  'JNTUK Kakinada',
  'IIT Bombay'
];

export const DEFAULT_COLLEGE = '';
const STORAGE_KEY = 'ocf_selected_college';
const COOKIE_CONSENT_KEY = 'ocf_cookie_consent_v1';

let memorySelectedCollege = DEFAULT_COLLEGE;

function canPersistOptionalStorage() {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    return parsed?.cookies !== false;
  } catch {
    return true;
  }
}

export function getSelectedCollege(fallback = DEFAULT_COLLEGE) {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) {
      memorySelectedCollege = saved;
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return memorySelectedCollege || fallback;
}

export function setSelectedCollege(college) {
  const clean = String(college || '').trim();
  memorySelectedCollege = clean;
  if (!canPersistOptionalStorage()) {
    return clean;
  }
  try {
    localStorage.setItem(STORAGE_KEY, clean);
  } catch {
    // Ignore storage access errors
  }
  return clean;
}

export function renderCollegeSelectOptions(selectEl, selectedVal = DEFAULT_COLLEGE) {
  if (!selectEl) return;
  const current = String(selectedVal || '').trim();
  const list = Array.from(new Set([...COLLEGES, current].filter(Boolean)));

  const placeholderOption = `<option value="">Select College</option>`;
  const escapeOpt = (v) => String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const collegeOptions = list
    .map(c => `<option value="${escapeOpt(c)}">${escapeOpt(c)}</option>`)
    .join('');

  selectEl.innerHTML = placeholderOption + collegeOptions;
  selectEl.value = current && list.includes(current) ? current : '';
}