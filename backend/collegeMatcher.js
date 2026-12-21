'use strict';

const COLLEGE_EMAIL_DOMAINS = require('./collegeDomains.json');

/**
 * Returns the most-specific matching college(s) for an email domain.
 * Longest matching suffix wins so e.g. @goa.bits-pilani.ac.in uniquely matches
 * "BITS Pilani Goa Campus" instead of all three BITS campuses.
 */
function getMatchingCollegesForEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const atIdx = cleanEmail.lastIndexOf('@');
  if (atIdx === -1) return [];
  const domain = cleanEmail.slice(atIdx + 1).replace(/\.+$/, '');
  if (!domain) return [];

  let bestLen = 0;
  const bestMatches = [];
  for (const [collegeName, allowedDomains] of Object.entries(COLLEGE_EMAIL_DOMAINS || {})) {
    if (!Array.isArray(allowedDomains) || !allowedDomains.length) continue;
    let collegeBestLen = 0;
    for (const rawDomain of allowedDomains) {
      const d = String(rawDomain || '').trim().toLowerCase();
      if (!d) continue;
      if (domain === d || domain.endsWith(`.${d}`)) {
        if (d.length > collegeBestLen) collegeBestLen = d.length;
      }
    }
    if (collegeBestLen > 0) {
      if (collegeBestLen > bestLen) {
        bestLen = collegeBestLen;
        bestMatches.length = 0;
        bestMatches.push(collegeName);
      } else if (collegeBestLen === bestLen) {
        bestMatches.push(collegeName);
      }
    }
  }
  return bestMatches;
}

function getDetectedCollegeForEmail(email) {
  const matches = getMatchingCollegesForEmail(email);
  return matches.length === 1 ? matches[0] : '';
}

function resolveCollegeForUserRecord(email, currentCollege = '') {
  const matches = getMatchingCollegesForEmail(email);
  const cleanCurrent = String(currentCollege || '').trim();
  if (matches.length === 1) {
    return {
      college: matches[0],
      locked: true,
      detectedCollege: matches[0],
      allowedColleges: matches
    };
  }
  if (matches.length > 1) {
    const matchedCurrent = matches.find(c => c.toLowerCase() === cleanCurrent.toLowerCase()) || '';
    return {
      college: matchedCurrent,
      locked: false,
      detectedCollege: '',
      allowedColleges: matches
    };
  }
  return {
    college: cleanCurrent,
    locked: false,
    detectedCollege: '',
    allowedColleges: []
  };
}

module.exports = {
  COLLEGE_EMAIL_DOMAINS,
  getMatchingCollegesForEmail,
  getDetectedCollegeForEmail,
  resolveCollegeForUserRecord
};
