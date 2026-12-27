import { apiUrl, usesSupabase } from './endpoints.js';

const byId = (id) => document.getElementById(id);
const resetForm = byId('reset-form');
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
    const result = await fetch(apiUrl('rsvps'));
    if (!result.ok) throw new Error();
    ({ responses } = await result.json());
    render();
    filter.disabled = false;
    download.hidden = false;
  } catch {
    byId('dashboard-error').textContent = 'Responses couldn’t be loaded. Refresh to try again.';
    byId('dashboard-error').hidden = false;
  } finally {
    refresh.disabled = false;
    reset.disabled = responses.length === 0;
    byId('loading').hidden = true;
  }
}

download.addEventListener('click', async () => {
  const error = byId('dashboard-error');
  error.hidden = true;
  download.disabled = true;
  try {
    const result = await fetch(apiUrl('rsvps', 'download=xlsx'));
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
  resetForm.reset();
  resetError.hidden = true;
  resetDialog.showModal();
});
cancelReset.addEventListener('click', () => resetDialog.close());
resetDialog.addEventListener('cancel', (event) => {
  if (confirmReset.disabled) event.preventDefault();
});
resetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  confirmReset.disabled = cancelReset.disabled = true;
  resetError.hidden = true;
  resetStatus.textContent = '';
  const headers = new Headers({ 'Content-Type': 'application/json' });
  let localSession = false;
  try {
    const session = await fetch(apiUrl('session'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ password: resetForm.elements.password.value }),
    });
    if (!session.ok) {
      const problem = await session.json().catch(() => ({}));
      resetError.textContent = problem.error || 'Reset sign-in is unavailable. Please try again.';
      resetError.hidden = false;
      return;
    }
    if (usesSupabase) {
      const { token } = await session.json();
      headers.set('Authorization', `Bearer ${token}`);
    } else {
      localSession = true;
    }
    resetForm.reset();
    const result = await fetch(apiUrl('rsvps'), {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ confirmReset: true }),
    });
    if (!result.ok) throw new Error();
    resetDialog.close();
    filter.value = 'all';
    responses = [];
    render();
    await loadResponses();
    resetStatus.textContent = 'All recorded responses were deleted.';
    refresh.focus();
  } catch {
    resetError.textContent = 'The reset couldn’t be confirmed. Try again or cancel and refresh.';
    resetError.hidden = false;
  } finally {
    if (localSession) await fetch(apiUrl('session'), { method: 'DELETE' }).catch(() => {});
    confirmReset.disabled = cancelReset.disabled = false;
  }
});
loadResponses();
