import { supabase } from './supabase.js';

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

let initialized = false;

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
    renderOrganisations(organisations.data || []);
    renderPermissions(permissions.data || []);
    renderLimits(limits.data || []);
    renderAuditLogs(logs.data || []);
    $('platformAdminOrganisationCount').textContent = String((organisations.data || []).length);
    $('platformAdminPermissionCount').textContent = String((permissions.data || []).length);
    $('platformAdminLimitCount').textContent = String((limits.data || []).length);
    $('platformAdminAuditCount').textContent = String((logs.data || []).length);
    message.textContent = '✓ Nohavaozina. Fijerena ihany no azo atao amin’ity dingana ity.';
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
      initialized = true;
    }
    await refreshPlatformAdmin();
  } catch (error) {
    panel.hidden = true;
    console.error('Fanamarinana Admin 1 tsy nahomby:', error);
  }
}
