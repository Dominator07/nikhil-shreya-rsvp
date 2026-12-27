import { apiUrl, usesSupabase } from './endpoints.js';

const byId = (id) => document.getElementById(id);
const login = byId('login');
const form = byId('login-form');
const dashboard = byId('dashboard');
const logout = byId('logout');
const download = byId('export');
const filter = byId('filter');
const refresh = byId('refresh');
const reset = byId('reset-responses');
const resetDialog = byId('reset-dialog');
const confirmReset = byId('confirm-reset');
const cancelReset = byId('cancel-reset');
const resetError = byId('reset-error');
const resetStatus = byId('reset-status');
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
let responses = [];
let hostToken;

function hostHeaders(content) {
  const headers = new Headers();
  if (hostToken) headers.set('Authorization', `Bearer ${hostToken}`);
  if (content) headers.set('Content-Type', 'application/json');
  return headers;
}

function showSignIn() {
  responses = [];
  hostToken = undefined;
  resetStatus.textContent = '';
  byId('rows').replaceChildren();
  for (const id of ['headcount', 'attending-count', 'declined-count', 'response-count']) byId(id).textContent = '0';
  byId('loading').hidden = true;
  dashboard.hidden = logout.hidden = download.hidden = true;
  login.hidden = false;
}

function matchingName(name) {
  return name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

function render() {
  const attending = responses.filter((entry) => entry.attendance === 'attending');
  byId('headcount').textContent = attending.reduce((total, entry) => total + 1 + entry.additional_guests, 0);
  byId('attending-count').textContent = attending.length;
  byId('declined-count').textContent = responses.length - attending.length;
  byId('response-count').textContent = responses.length;

  const nameCounts = new Map();
  for (const entry of responses) {
    const name = matchingName(entry.full_name);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const isDuplicate = (entry) => nameCounts.get(matchingName(entry.full_name)) > 1;
  const duplicateCount = responses.filter(isDuplicate).length;
  const summary = byId('duplicate-summary');
  summary.hidden = duplicateCount === 0;
  summary.textContent = `${duplicateCount} responses have a matching name and are included in the totals.`;
  const visible = filter.value === 'duplicates'
    ? responses.filter(isDuplicate)
    : responses.filter((entry) => filter.value === 'all' || entry.attendance === filter.value);
  byId('rows').replaceChildren(...visible.map((entry) => {
    const row = document.createElement('tr');
    const coming = entry.attendance === 'attending';
    const nameCell = row.insertCell();
    nameCell.textContent = entry.full_name;
    if (isDuplicate(entry)) {
      const duplicate = document.createElement('span');
      duplicate.className = 'status duplicate';
      duplicate.textContent = 'Possible duplicate';
      nameCell.append(duplicate);
    }
    const badge = document.createElement('span');
    badge.className = coming ? 'status attending' : 'status';
    badge.textContent = coming ? 'Attending' : 'Declined';
    row.insertCell().append(badge);
    row.insertCell().textContent = entry.additional_guests;
    row.insertCell().textContent = coming ? 1 + entry.additional_guests : 0;
    const dateCell = row.insertCell();
    dateCell.textContent = dateFormat.format(new Date(entry.submitted_at));
    if (entry.updated_at) {
      const edited = document.createElement('small');
      edited.className = 'edited-at';
      edited.textContent = `Edited ${dateFormat.format(new Date(entry.updated_at))}`;
      dateCell.append(edited);
    }
    return row;
  }));
  byId('table-scroll').hidden = visible.length === 0;
  byId('empty').hidden = visible.length > 0;
  byId('empty').textContent = responses.length ? 'No responses match this filter.' : 'No wedding RSVPs yet.';
  reset.disabled = responses.length === 0;
}

async function loadResponses() {
  byId('dashboard-error').hidden = true;
  refresh.disabled = reset.disabled = true;
  try {
    const result = await fetch(apiUrl('rsvps'), { headers: hostHeaders() });
    if (result.status === 401) {
      showSignIn();
      return;
    }
    if (!result.ok) throw new Error();
    ({ responses } = await result.json());
    render();
    login.hidden = true;
    dashboard.hidden = logout.hidden = download.hidden = false;
  } catch {
    byId('dashboard-error').textContent = 'Responses couldn’t be loaded. Refresh to try again.';
    byId('dashboard-error').hidden = false;
  } finally {
    refresh.disabled = false;
    reset.disabled = responses.length === 0;
    byId('loading').hidden = true;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = byId('login-error');
  error.hidden = true;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const result = await fetch(apiUrl('session'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: form.elements.password.value }),
    });
    if (!result.ok) {
      const problem = await result.json().catch(() => ({}));
      throw new Error(problem.error || 'Sign-in is unavailable. Please try again.');
    }
    if (usesSupabase) ({ token: hostToken } = await result.json());
    form.reset();
    await loadResponses();
  } catch (problem) {
    error.textContent = problem instanceof TypeError ? 'Sign-in is unavailable. Please try again.' : problem.message;
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
});

logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    if (!usesSupabase) {
      const result = await fetch(apiUrl('session'), { method: 'DELETE' });
      if (!result.ok) throw new Error();
    }
    showSignIn();
    form.elements.password.focus();
  } catch {
    byId('dashboard-error').textContent = 'Sign-out didn’t complete. Please try again.';
    byId('dashboard-error').hidden = false;
  } finally {
    logout.disabled = false;
  }
});

download.addEventListener('click', async () => {
  const error = byId('dashboard-error');
  error.hidden = true;
  download.disabled = true;
  try {
    const result = await fetch(apiUrl('rsvps', 'download=xlsx'), { headers: hostHeaders() });
    if (result.status === 401) {
      showSignIn();
      form.elements.password.focus();
      return;
    }
    if (!result.ok) throw new Error();
    const blobUrl = URL.createObjectURL(await result.blob());
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'wedding-rsvps.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
  } catch {
    error.textContent = 'The Excel file couldn’t be downloaded. Please try again.';
    error.hidden = false;
  } finally {
    download.disabled = false;
  }
});

filter.addEventListener('change', render);
refresh.addEventListener('click', loadResponses);
reset.addEventListener('click', () => {
  resetError.hidden = true;
  resetDialog.showModal();
});
cancelReset.addEventListener('click', () => resetDialog.close());
resetDialog.addEventListener('cancel', (event) => {
  if (confirmReset.disabled) event.preventDefault();
});
confirmReset.addEventListener('click', async () => {
  confirmReset.disabled = cancelReset.disabled = true;
  resetError.hidden = true;
  resetStatus.textContent = '';
  try {
    const result = await fetch(apiUrl('rsvps'), {
      method: 'DELETE',
      headers: hostHeaders(true),
      body: JSON.stringify({ confirmReset: true }),
    });
    if (result.status === 401) {
      resetDialog.close();
      showSignIn();
      form.elements.password.focus();
      return;
    }
    if (!result.ok) throw new Error();
    resetDialog.close();
    filter.value = 'all';
    responses = [];
    render();
    await loadResponses();
    if (!dashboard.hidden) {
      resetStatus.textContent = 'All recorded responses were deleted.';
      refresh.focus();
    }
  } catch {
    resetError.textContent = 'The reset couldn’t be confirmed. Try again or cancel and refresh.';
    resetError.hidden = false;
  } finally {
    confirmReset.disabled = cancelReset.disabled = false;
  }
});
if (usesSupabase) showSignIn();
else loadResponses();
