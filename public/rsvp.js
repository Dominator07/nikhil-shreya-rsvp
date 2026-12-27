import { apiUrl, pageUrl, usesSupabase } from './endpoints.js';

const byId = (id) => document.getElementById(id);
const form = byId('rsvp-form');
const intro = byId('rsvp-intro');
const guestSection = byId('additional-guests');
const guestCountInput = byId('guest-count');
const formError = byId('form-error');
const submit = form.querySelector('button[type="submit"]');
const submitLabel = submit.querySelector('.button-label');
const cancelEdit = byId('cancel-edit');
const confirmation = byId('confirmation');
const lookup = byId('rsvp-lookup');
const lookupStatus = byId('lookup-status');
const retryLookup = byId('retry-lookup');
const linkNotice = byId('edit-link-notice');
const copyStatus = byId('copy-edit-status');
const linkField = byId('private-edit-url');
const storageKey = usesSupabase ? `wedding-day-rsvp:${pageUrl.pathname}` : 'wedding-day-rsvp';
let savedResponse;
let credential = loadCredential();
let incomingCredential = null;
let activeLookup;

function loadCredential() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function rememberCredential(value) {
  try {
    localStorage.setItem(storageKey, value);
  } catch {
    // The RSVP can still be edited while this page remains open.
  }
}

function createCredential() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  credential = `${globalThis.crypto.randomUUID()}.${token}`;
  rememberCredential(credential);
  return credential;
}

function setGuestAvailability() {
  const isAttending = form.elements.attendance.value === 'attending';
  guestSection.hidden = !isAttending;
  guestCountInput.disabled = !isAttending;
}

function showConfirmation(response, status, focus = false) {
  savedResponse = response;
  const total = 1 + response.additional_guests;
  byId('rsvp-title').textContent = 'Your RSVP';
  byId('confirmation-status').textContent = status;
  byId('confirmation-title').textContent = `Thank you, ${response.full_name}!`;
  byId('confirmation-note').textContent = response.attendance === 'attending'
    ? `Your party of ${total} is on the list. We look forward to seeing you in Nashik!`
    : 'We’ll miss you at the wedding. Thank you for letting us know.';
  form.hidden = intro.hidden = lookup.hidden = true;
  linkField.value = '';
  linkField.hidden = copyStatus.hidden = true;
  confirmation.hidden = false;
  if (focus) confirmation.focus();
}

async function restoreResponse() {
  activeLookup?.abort();
  const controller = new AbortController();
  activeLookup = controller;
  const fromLink = incomingCredential !== null;
  const key = incomingCredential ?? credential;
  form.hidden = intro.hidden = confirmation.hidden = true;
  lookup.hidden = false;
  retryLookup.hidden = true;
  lookupStatus.textContent = 'Checking for a saved RSVP…';
  try {
    const result = await fetch(apiUrl('rsvps', 'mine=1'), {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    if (result.status === 404 || result.status === 401) {
      if (fromLink) {
        incomingCredential = null;
        linkNotice.textContent = 'This private link couldn’t open an RSVP. The link may be invalid or the response may have been deleted.';
        linkNotice.hidden = false;
        if (credential) return restoreResponse();
      }
      if (result.status === 401 && credential) {
        credential = null;
        try { localStorage.removeItem(storageKey); } catch { /* Storage may be blocked. */ }
      }
      savedResponse = undefined;
      cancelEdit.hidden = true;
      submitLabel.textContent = 'Send RSVP';
      byId('rsvp-title').textContent = 'Will you join us?';
      lookup.hidden = true;
      form.hidden = intro.hidden = false;
      return;
    }
    if (!result.ok) throw new Error();
    const { response } = await result.json();
    if (controller.signal.aborted) return;
    if (fromLink) {
      credential = key;
      rememberCredential(key);
      incomingCredential = null;
    }
    showConfirmation(response, 'You’ve already RSVPed', fromLink);
  } catch {
    if (controller.signal.aborted) return;
    lookupStatus.textContent = 'We couldn’t check your saved RSVP.';
    retryLookup.hidden = false;
  }
}

function openPrivateEditLink() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (!fragment.has('edit-rsvp')) return false;
  incomingCredential = fragment.get('edit-rsvp');
  history.replaceState(history.state, '', `${location.pathname}${location.search}#rsvp`);
  byId('rsvp').scrollIntoView();
  linkNotice.hidden = true;
  restoreResponse();
  return true;
}

form.addEventListener('change', setGuestAvailability);
setGuestAvailability();
if (!openPrivateEditLink() && credential) restoreResponse();
window.addEventListener('hashchange', openPrivateEditLink);
retryLookup.addEventListener('click', restoreResponse);

byId('copy-edit-link').addEventListener('click', async () => {
  const url = new URL(pageUrl);
  url.hash = `edit-rsvp=${credential}`;
  try {
    await navigator.clipboard.writeText(url.href);
    linkField.value = '';
    linkField.hidden = true;
    copyStatus.textContent = 'Private edit link copied.';
  } catch {
    linkField.value = url.href;
    linkField.hidden = false;
    linkField.focus();
    linkField.select();
    copyStatus.textContent = 'Copy the selected link to save it.';
  }
  copyStatus.hidden = false;
});

byId('edit-rsvp').addEventListener('click', () => {
  byId('rsvp-title').textContent = 'Edit your RSVP';
  form.elements.fullName.value = savedResponse.full_name;
  form.elements.attendance.value = savedResponse.attendance;
  guestCountInput.value = savedResponse.additional_guests;
  setGuestAvailability();
  formError.hidden = confirmation.hidden = true;
  linkNotice.hidden = true;
  form.hidden = cancelEdit.hidden = false;
  submitLabel.textContent = 'Save changes';
  form.elements.fullName.focus();
});

cancelEdit.addEventListener('click', () => {
  showConfirmation(savedResponse, 'RSVP received', true);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  formError.hidden = true;
  linkNotice.hidden = true;
  const fields = new FormData(form);
  const attendance = fields.get('attendance');
  const additionalGuests = Number(fields.get('guestCount'));
  const fullName = fields.get('fullName').trim();

  if (!fullName) {
    formError.textContent = 'Please enter your full name.';
    formError.hidden = false;
    return;
  }

  submit.disabled = cancelEdit.disabled = true;
  const editing = Boolean(savedResponse);
  const lookupAtSubmit = activeLookup;
  try {
    credential ||= loadCredential() || createCredential();
    const result = await fetch(apiUrl('rsvps'), {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` },
      body: JSON.stringify({ fullName, attendance, additionalGuests }),
    });
    const data = await result.json().catch(() => ({}));
    if (lookupAtSubmit !== activeLookup) return;
    if (!result.ok) throw new Error(data.error || 'We couldn’t save your RSVP. Please try again.');
    showConfirmation(data.response, editing ? 'RSVP updated' : 'RSVP received', true);
  } catch (error) {
    if (lookupAtSubmit !== activeLookup) return;
    formError.textContent = error instanceof TypeError ? 'We couldn’t connect. Please try again.' : error.message;
    formError.hidden = false;
  } finally {
    submit.disabled = cancelEdit.disabled = false;
  }
});
