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

function isGmailEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const atIdx = cleanEmail.lastIndexOf('@');
  if (atIdx === -1) return false;
  const domain = cleanEmail.slice(atIdx + 1).replace(/\.+$/, '');
  return domain === 'gmail.com';
}

function canonicalizeCollegeName(collegeName) {
  const clean = String(collegeName || '').trim().toLowerCase();
  if (!clean) return '';
  for (const key of Object.keys(COLLEGE_EMAIL_DOMAINS || {})) {
    if (key.toLowerCase() === clean) return key;
  }
  return '';
}

function isTruthyFlag(val) {
  return val === true || String(val).toLowerCase() === 'true' || val === 1;
}

function resolveCollegeForUserRecord(email, currentCollege = '', userRecord = null) {
  const matches = getMatchingCollegesForEmail(email);
  const cleanCurrent = String(currentCollege || '').trim();
  if (matches.length === 1) {
    return {
      college: matches[0],
      locked: true,
      detectedCollege: matches[0],
      allowedColleges: matches,
      approvedByAdmin: false,
      collegeApproved: true,
      collegeRequestPending: false,
      collegeRequestStatus: 'approved',
      requestedCollege: ''
    };
  }
  if (matches.length > 1) {
    const matchedCurrent = matches.find(c => c.toLowerCase() === cleanCurrent.toLowerCase()) || '';
    return {
      college: matchedCurrent,
      locked: false,
      detectedCollege: '',
      allowedColleges: matches,
      approvedByAdmin: false,
      collegeApproved: true,
      collegeRequestPending: false,
      collegeRequestStatus: 'approved',
      requestedCollege: ''
    };
  }
  if (userRecord && typeof userRecord === 'object') {
    const approvedFlag = isTruthyFlag(userRecord.collegeApproved);
    const approvedCol = approvedFlag ? (canonicalizeCollegeName(userRecord.college || cleanCurrent) || cleanCurrent) : '';
    const reqStatusRaw = String(userRecord.collegeRequestStatus || '').trim().toLowerCase();
    const isPending = !approvedCol && (isTruthyFlag(userRecord.collegeRequestPending) || reqStatusRaw === 'pending');
    const reqCollege = String(userRecord.requestedCollege || '').trim();
    if (approvedFlag && approvedCol) {
      return {
        college: approvedCol,
        locked: true,
        detectedCollege: '',
        allowedColleges: [approvedCol],
        approvedByAdmin: true,
        collegeApproved: true,
        collegeRequestPending: false,
        collegeRequestStatus: 'approved',
        requestedCollege: ''
      };
    }
    return {
      college: '',
      locked: false,
      detectedCollege: '',
      allowedColleges: [],
      approvedByAdmin: false,
      collegeApproved: false,
      collegeRequestPending: isPending,
      collegeRequestStatus: isPending ? 'pending' : (reqStatusRaw === 'rejected' ? 'rejected' : 'none'),
      requestedCollege: canonicalizeCollegeName(reqCollege) || reqCollege
    };
  }
  return {
    college: cleanCurrent,
    locked: false,
    detectedCollege: '',
    allowedColleges: [],
    approvedByAdmin: false,
    collegeApproved: false,
    collegeRequestPending: false,
    collegeRequestStatus: 'none',
    requestedCollege: ''
  };
}

module.exports = {
  COLLEGE_EMAIL_DOMAINS,
  getMatchingCollegesForEmail,
  getDetectedCollegeForEmail,
  isGmailEmail,
  canonicalizeCollegeName,
  resolveCollegeForUserRecord
};
