export const COLLEGES = [
  'SRM University-AP',
  'VIT-AP University',
  'KL University',
  'Andhra University',
  'JNTUK Kakinada'
];

export const DEFAULT_COLLEGE = '';
const STORAGE_KEY = 'ocf_selected_college';

export function getSelectedCollege(fallback = DEFAULT_COLLEGE) {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved;
  } catch {
    // Ignore storage access errors
  }
  return fallback;
}

export function setSelectedCollege(college) {
  const clean = String(college || '').trim();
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
  const collegeOptions = list
    .map(c => `<option value="${String(c).replace(/"/g, '&quot;')}">${String(c).replace(/</g, '&lt;')}</option>`)
    .join('');

  selectEl.innerHTML = placeholderOption + collegeOptions;
  selectEl.value = current && list.includes(current) ? current : '';
}