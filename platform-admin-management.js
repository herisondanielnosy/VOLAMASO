import { supabase } from './supabase.js';

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

let initialized = false;

let cachedOrganisations = [];
let cachedPermissions = [];
let cachedLimits = [];

function isLimitActive(limit) {
  return !!limit && limit.is_grantable === true &&
    (!limit.valid_until || Date.parse(limit.valid_until) > Date.now());
}

function dateInputValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function renderDelegationEditor() {
  const select = $('platformAdminOrganisationSelect');
  const target = $('platformAdminDelegationEditor');
  if (!select || !target) return;

  const previous = select.value;
  select.innerHTML = cachedOrganisations.map(org =>
    '<option value="' + escapeHtml(org.organisation_id) + '">' +
    escapeHtml(org.organisation_name) + '</option>'
  ).join('');

  if (cachedOrganisations.some(org => org.organisation_id === previous)) {
    select.value = previous;
  } else if (cachedOrganisations.length) {
    select.value = cachedOrganisations[0].organisation_id;
  }

  const organisationId = select.value;
  if (!organisationId) {
    target.innerHTML = '<p class="empty">Tsy mbola misy organisation azo tantanana.</p>';
    $('platformAdminApplyBtn').disabled = true;
    return;
  }

  const limitMap = new Map(
    cachedLimits
      .filter(row => row.organisation_id === organisationId)
      .map(row => [row.permission_id, row])
  );

  const groups = new Map();
  cachedPermissions.forEach(permission => {
    const module = permission.module_code || 'other';
    if (!groups.has(module)) groups.set(module, []);
    groups.get(module).push(permission);
  });

  target.innerHTML = Array.from(groups.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  ).map(([module, items]) => {
    const rows = items.map(permission => {
      const limit = limitMap.get(permission.permission_id);
      const granted = isLimitActive(limit);
      const expiry = granted ? dateInputValue(limit.valid_until) : '';
      return '<div style="display:grid;grid-template-columns:minmax(0,1fr) 150px;gap:10px;align-items:center;padding:10px 4px;border-bottom:1px solid #e8edf3">' +
        '<label style="display:flex;gap:9px;align-items:flex-start;margin:0;font-weight:normal;min-width:0">' +
        '<input type="checkbox" data-permission-checkbox data-permission-id="' + escapeHtml(permission.permission_id) +
        '" data-original-grant="' + String(granted) + '" data-original-expiry="' + escapeHtml(expiry) +
        '" ' + (granted ? 'checked' : '') + ' style="width:auto;margin-top:3px;flex:0 0 auto">' +
        '<span style="overflow-wrap:anywhere"><strong>' + escapeHtml(permission.permission_code) + '</strong>' +
        (permission.is_sensitive ? ' <span class="pill" style="background:#fff0f0;color:#b42318">Sensible</span>' : '') +
        '<small style="display:block;color:#718096;font-weight:normal;margin-top:3px">' +
        escapeHtml(permission.description || permission.action_code || '') + '</small></span></label>' +
        '<input type="date" data-permission-expiry data-permission-id="' + escapeHtml(permission.permission_id) +
        '" value="' + escapeHtml(expiry) + '" ' + (granted ? '' : 'disabled') +
        ' aria-label="Date d’expiration pour ' + escapeHtml(permission.permission_code) + '" style="padding:8px;font-size:12px">' +
        '</div>';
    }).join('');

    return '<details style="padding:8px 0;border-bottom:1px solid #dce3eb">' +
      '<summary style="cursor:pointer;font-weight:bold">' + escapeHtml(module) + ' · ' + items.length + '</summary>' +
      '<div style="padding-top:6px">' + rows + '</div></details>';
  }).join('');

  $('platformAdminApplyBtn').disabled = false;
}

function onDelegationEditorChange(event) {
  const checkbox = event.target.closest('[data-permission-checkbox]');
  if (!checkbox) return;
  const expiry = $('platformAdminDelegationEditor').querySelector(
    '[data-permission-expiry][data-permission-id="' + checkbox.dataset.permissionId + '"]'
  );
  if (expiry) expiry.disabled = !checkbox.checked;
}

async function saveDelegationChanges() {
  const message = $('platformAdminDelegationMessage');
  const button = $('platformAdminApplyBtn');
  const organisationId = $('platformAdminOrganisationSelect').value;
  if (!organisationId) return;

  const checkboxes = Array.from(
    $('platformAdminDelegationEditor').querySelectorAll('[data-permission-checkbox]')
  );
  const changes = [];
  let grantCount = 0;
  let revokeCount = 0;
  let sensitiveCount = 0;

  checkboxes.forEach(checkbox => {
    const id = checkbox.dataset.permissionId;
    const expiryInput = $('platformAdminDelegationEditor').querySelector(
      '[data-permission-expiry][data-permission-id="' + id + '"]'
    );
    const originalGrant = checkbox.dataset.originalGrant === 'true';
    const originalExpiry = checkbox.dataset.originalExpiry || '';
    const nextGrant = checkbox.checked;
    const nextExpiry = nextGrant && expiryInput ? expiryInput.value : '';

    if (nextGrant !== originalGrant || (nextGrant && nextExpiry !== originalExpiry)) {
      const permission = cachedPermissions.find(item => item.permission_id === id);
      changes.push({
        permission_id: id,
        is_grantable: nextGrant,
        valid_until: nextGrant && nextExpiry
          ? new Date(nextExpiry + 'T23:59:59').toISOString()
          : null
      });
      if (nextGrant) grantCount++;
      else revokeCount++;
      if (permission && permission.is_sensitive) sensitiveCount++;
    }
  });

  if (!changes.length) {
    message.textContent = 'Tsy misy fanovana vaovao hotehirizina.';
    message.className = 'message';
    return;
  }

  const org = cachedOrganisations.find(item => item.organisation_id === organisationId);
  const summary = 'Organisation : ' + (org?.organisation_name || organisationId) +
    '\nPermissions homena : ' + grantCount +
    '\nPermissions esorina : ' + revokeCount +
    '\nPermissions sensibles voakasika : ' + sensitiveCount +
    '\n\nHotehirizina miaraka ao anaty transaction iray ireo fanovana. Hanohy ve ianao?';

  if (!window.confirm(summary)) return;

  button.disabled = true;
  message.textContent = '⏳ Tehirizina ny délégations...';
  message.className = 'message';

  try {
    const { data, error } = await supabase.rpc(
      'platform_apply_organisation_permission_limits',
      { p_organisation_id: organisationId, p_changes: changes }
    );
    if (error) throw error;

    await refreshPlatformAdmin();
    message.textContent = '✓ Fanovana ' + Number(data || changes.length) +
      ' voatahiry soa aman-tsara. Voarakitra ao amin’ny audit log ny taloha sy ny vaovao.';
    message.className = 'message ok';
  } catch (error) {
    message.textContent = 'Tsy voatahiry ny fanovana: ' + (error.message || String(error));
    message.className = 'message err';
    console.error('Admin 1 delegation save:', error);
  } finally {
    button.disabled = false;
  }
}


function renderTable(headers, rows, emptyMessage) {
  if (!rows.length) return `<p class="empty">${escapeHtml(emptyMessage)}</p>`;
  return `
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr>${headers.map(h => `<th style="text-align:left;padding:9px;border-bottom:1px solid #e8edf3">${escapeHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>`;
}

function cell(value) {
  return `<td style="padding:9px;border-bottom:1px solid #e8edf3;vertical-align:top">${escapeHtml(value)}</td>`;
}

function renderOrganisations(rows) {
  const target = $('platformAdminOrganisations');
  target.innerHTML = renderTable(
    ['Organisation', 'Slug', 'Créée le'],
    rows.map(row => `<tr>${cell(row.organisation_name)}${cell(row.organisation_slug)}${cell(row.created_at ? new Date(row.created_at).toLocaleDateString() : '—')}</tr>`),
    'Tsy mbola misy organisation.'
  );
}

function renderPermissions(rows) {
  const target = $('platformAdminPermissions');
  const groups = new Map();
  rows.forEach(row => {
    const key = row.module_code || 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  if (!groups.size) {
    target.innerHTML = '<p class="empty">Tsy mbola misy permission active.</p>';
    return;
  }
  target.innerHTML = [...groups.entries()].sort((a,b) => a[0].localeCompare(b[0])).map(([module, items]) => `
    <details style="padding:10px 0;border-bottom:1px solid #e8edf3">
      <summary style="cursor:pointer;font-weight:bold">${escapeHtml(module)} · ${items.length}</summary>
      ${renderTable(['Permission','Action','Description','Sensible'], items.map(item =>
        `<tr>${cell(item.permission_code)}${cell(item.action_code)}${cell(item.description)}${cell(item.is_sensitive ? 'Oui' : 'Non')}</tr>`
      ), 'Aucun élément.')}
    </details>`).join('');
}

function renderLimits(rows) {
  const target = $('platformAdminLimits');
  target.innerHTML = renderTable(
    ['Organisation','Permission','Autorisation','Validité'],
    rows.map(row => `<tr>${cell(row.organisation_name)}${cell(row.permission_code)}${cell(row.is_grantable ? 'Accordée' : 'Refusée')}${cell(row.valid_until ? new Date(row.valid_until).toLocaleString() : 'Sans expiration')}</tr>`),
    'Aucune délégation de permission enregistrée. Aucune permission n’a été accordée automatiquement.'
  );
}

function renderAuditLogs(rows) {
  const target = $('platformAdminAuditLogs');
  target.innerHTML = renderTable(
    ['Date','Acteur','Action','Cible','Détails'],
    rows.map(row => {
      const details = [row.old_data, row.new_data].filter(Boolean).map(value => {
        try { return JSON.stringify(value); } catch { return String(value); }
      }).join(' → ');
      return `<tr>${cell(row.created_at ? new Date(row.created_at).toLocaleString() : '—')}${cell(row.actor_id)}${cell(row.action)}${cell(row.target_type + (row.target_id ? ' · ' + row.target_id : ''))}${cell(details || '—')}</tr>`;
    }),
    'Tsy mbola misy audit log voarakitra.'
  );
}

async function refreshPlatformAdmin() {
  const message = $('platformAdminMessage');
  const button = $('platformAdminRefreshBtn');
  button.disabled = true;
  message.textContent = '⏳ Maka ny angona Admin 1...';
  message.className = 'message';

  try {
    const [organisations, permissions, limits, logs] = await Promise.all([
      supabase.rpc('platform_list_organisations'),
      supabase.rpc('platform_list_organisation_permissions'),
      supabase.rpc('platform_list_organisation_permission_limits'),
      supabase.rpc('platform_list_audit_logs', { p_limit: 100, p_offset: 0 })
    ]);
    for (const result of [organisations, permissions, limits, logs]) {
      if (result.error) throw result.error;
    }
    cachedOrganisations = organisations.data || [];
    cachedPermissions = permissions.data || [];
    cachedLimits = limits.data || [];
    renderOrganisations(cachedOrganisations);
    renderPermissions(cachedPermissions);
    renderLimits(cachedLimits);
    renderDelegationEditor();
    renderAuditLogs(logs.data || []);
    $('platformAdminOrganisationCount').textContent = String((organisations.data || []).length);
    $('platformAdminPermissionCount').textContent = String((permissions.data || []).length);
    $('platformAdminLimitCount').textContent = String((limits.data || []).length);
    $('platformAdminAuditCount').textContent = String((logs.data || []).length);
    message.textContent = '✓ Nohavaozina ny angona Admin 1.';
    message.className = 'message ok';
  } catch (error) {
    message.textContent = 'Tsy afaka naka ny angona Admin 1: ' + (error.message || String(error));
    message.className = 'message err';
    console.error('VOLAMASO Admin 1:', error);
  } finally {
    button.disabled = false;
  }
}

export async function initPlatformAdminManagement() {
  const panel = $('platformAdminSection');
  if (!panel) return;
  panel.hidden = true;

  try {
    const { data: isSuperAdmin, error } = await supabase.rpc('is_volamaso_super_admin');
    if (error) throw error;
    if (isSuperAdmin !== true) return;

    panel.hidden = false;
    if (!initialized) {
      $('platformAdminRefreshBtn').addEventListener('click', refreshPlatformAdmin);
      $('platformAdminOrganisationSelect').addEventListener('change', renderDelegationEditor);
      $('platformAdminDelegationEditor').addEventListener('change', onDelegationEditorChange);
      $('platformAdminApplyBtn').addEventListener('click', saveDelegationChanges);
      initialized = true;
    }
    await refreshPlatformAdmin();
  } catch (error) {
    panel.hidden = true;
    console.error('Fanamarinana Admin 1 tsy nahomby:', error);
  }
}
