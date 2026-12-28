import { supabase } from './supabase.js';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

let pendingInviteToken = null;
try {
  const match = location.hash.match(/(?:^#|&)invite=([a-f0-9]{64})(?:&|$)/i);
  if (match) {
    pendingInviteToken = match[1];
    sessionStorage.setItem('volamaso_pending_org_invite', pendingInviteToken);
    history.replaceState(null, '', location.pathname + location.search);
  } else {
    pendingInviteToken = sessionStorage.getItem('volamaso_pending_org_invite');
  }
} catch (error) {
  console.warn('Invitation token storage unavailable:', error);
}

const hashToken = async token => {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
};

export async function initOrganisationManagement({ user, organisationId }) {
  let activeOrganisationId = organisationId;

  if (pendingInviteToken) {
    const status = document.getElementById('organisationManagementStatus');
    try {
      const tokenHash = await hashToken(pendingInviteToken);
      const { data, error } = await supabase.rpc('accept_organisation_invitation', {
        p_token_hash: tokenHash
      });
      if (error) throw error;
      if (!data) throw new Error('Invitation expirée ou déjà utilisée.');
      activeOrganisationId = data;
      sessionStorage.removeItem('volamaso_pending_org_invite');
      pendingInviteToken = null;
      if (status) status.textContent = 'Invitation acceptée. Bienvenue dans l’organisation.';
    } catch (error) {
      console.error('Acceptation invitation:', error);
      if (status) status.textContent = 'Invitation non acceptée : ' + error.message;
      sessionStorage.removeItem('volamaso_pending_org_invite');
      pendingInviteToken = null;
    }
  }

  const dashboard = document.getElementById('dashboard');
  if (!dashboard) return activeOrganisationId;

  // Alao ny organisations rehetra idiran'ity utilisateur ity.
  const { data: memberships, error: membershipsError } = await supabase
    .from('organisation_members')
    .select('organisation_id, role, status, is_default')
    .eq('user_id', user.id)
    .eq('status', 'active');

  if (membershipsError) throw membershipsError;
  const activeMemberships = memberships || [];
  const organisationIds = activeMemberships.map(item => item.organisation_id);
  if (!organisationIds.length) throw new Error('Tsy manana organisation active ianao.');

  const { data: organisations, error: organisationsError } = await supabase
    .from('organisations')
    .select('id, name')
    .in('id', organisationIds);

  if (organisationsError) throw organisationsError;
  const availableOrganisations = (organisations || []).map(org => {
    const membership = activeMemberships.find(item => item.organisation_id === org.id);
    return { id: org.id, name: org.name, role: membership?.role || 'viewer', isDefault: !!membership?.is_default };
  });

  const selectionKey = 'volamaso_active_org_' + user.id;
  let savedOrganisationId = null;
  try { savedOrganisationId = sessionStorage.getItem(selectionKey); } catch {}
  const selectedOrganisation = availableOrganisations.find(org => org.id === savedOrganisationId)
    || availableOrganisations.find(org => org.id === activeOrganisationId)
    || availableOrganisations.find(org => org.isDefault)
    || availableOrganisations[0];

  activeOrganisationId = selectedOrganisation.id;

  let panel = document.getElementById('organisationManagementSection');
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'organisationManagementSection';
    panel.className = 'section';
    panel.innerHTML = `
      <h2>🏢 Gestion de l’organisation</h2>
      <div class="field" style="margin:10px 0">
        <label for="organisationSwitcher">Organisation active</label>
        <select id="organisationSwitcher" aria-label="Choisir l’organisation"></select>
      </div>
      <p class="smallnote">Invitations, membres, rôles et historique des actions.</p>
      <p id="organisationManagementStatus" class="message" aria-live="polite"></p>
      <div id="organisationInviteControls">
        <h3>Inviter un membre</h3>
        <div class="form-grid">
          <label>Email du membre<input id="organisationInviteEmail" type="email" autocomplete="email" placeholder="nom@exemple.com"></label>
          <label>Rôle
            <select id="organisationInviteRole">
              <option value="member">Membre</option>
              <option value="accountant">Comptable</option>
              <option value="viewer">Lecteur</option>
              <option value="admin">Administrateur</option>
            </select>
          </label>
        </div>
        <div class="btnrow">
          <button type="button" class="add" id="organisationCreateInviteBtn">Créer le lien</button>
          <button type="button" class="soft" id="organisationCopyInviteBtn" disabled>Copier le lien</button>
          <button type="button" class="soft" id="organisationCopyMessageBtn" disabled>Copier le message</button>
          <button type="button" class="soft" id="organisationWhatsAppInviteBtn" disabled>Partager WhatsApp</button>
        </div>
        <p id="organisationInviteLink" class="smallnote" style="overflow-wrap:anywhere"></p>
      </div>
      <hr>
      <h3>Membres de l’organisation</h3>
      <button type="button" class="soft" id="organisationRefreshBtn">↻ Actualiser</button>
      <div id="organisationMembersList"><p class="empty">Chargement...</p></div>
      <div id="organisationInvitationsArea">
        <hr><h3>Invitations en cours</h3>
        <div id="organisationInvitationsList"><p class="empty">Chargement...</p></div>
      </div>
      <div id="organisationAuditArea">
        <hr><h3>Journal d’audit</h3>
        <div id="organisationAuditList"><p class="empty">Chargement...</p></div>
      </div>
    `;
    const publicSection = document.getElementById('publicMembersSection');
    if (publicSection?.parentNode) publicSection.parentNode.insertBefore(panel, publicSection.nextSibling);
    else dashboard.prepend(panel);
  }

  const $ = id => document.getElementById(id);

  const organisationSwitcher = $('organisationSwitcher');
  organisationSwitcher.innerHTML = availableOrganisations.map(org =>
    `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)} — ${escapeHtml(org.role)}</option>`
  ).join('');
  organisationSwitcher.value = activeOrganisationId;
  if (!organisationSwitcher.dataset.eventsReady) {
    organisationSwitcher.dataset.eventsReady = 'true';
    organisationSwitcher.addEventListener('change', () => {
      const nextOrganisationId = organisationSwitcher.value;
      if (!availableOrganisations.some(org => org.id === nextOrganisationId)) return;
      try { sessionStorage.setItem(selectionKey, nextOrganisationId); } catch {}
      window.location.reload();
    });
  }

  const status = message => { $('organisationManagementStatus').textContent = message || ''; };
  let latestInviteUrl = '';
  let latestInviteMessage = '';
  let busy = false;

  const isManager = async () => {
    const { data, error } = await supabase.rpc('list_organisation_members', {
      p_organisation_id: activeOrganisationId, p_limit: 100, p_offset: 0
    });
    if (error) throw error;
    const self = (data || []).find(row => row.user_id === user.id);
    return { members: data || [], selfRole: self?.role || 'viewer' };
  };

  async function refresh() {
    if (busy) return;
    busy = true;
    $('organisationMembersList').textContent = 'Chargement des membres...';
    try {
      const { members, selfRole } = await isManager();
      document.body.dataset.organisationRole = selfRole;
      const canManage = ['owner', 'admin'].includes(selfRole);
      $('organisationInviteControls').hidden = !canManage;
      $('organisationInvitationsArea').hidden = !canManage;
      $('organisationAuditArea').hidden = !canManage;
      $('organisationMembersList').innerHTML = members.length ? members.map(member => {
        const protectedOwner = member.role === 'owner';
        const controls = canManage && !protectedOwner ? `
          <div class="btnrow" style="margin-top:6px">
            <select data-member-role="${escapeHtml(member.user_id)}">
              ${['admin','accountant','member','viewer'].map(role => `<option value="${role}" ${member.role === role ? 'selected' : ''}>${role}</option>`).join('')}
            </select>
            <button type="button" class="soft" data-action="role" data-user="${escapeHtml(member.user_id)}">Modifier rôle</button>
            <button type="button" class="soft" data-action="status" data-user="${escapeHtml(member.user_id)}" data-status="${member.status === 'active' ? 'suspended' : 'active'}">${member.status === 'active' ? 'Suspendre' : 'Réactiver'}</button>
            <button type="button" class="danger" data-action="remove" data-user="${escapeHtml(member.user_id)}">Retirer</button>
          </div>` : '';
        return `<article class="card" style="margin:8px 0">
          <strong>${escapeHtml(member.email || member.user_id)}</strong>
          <span> — ${escapeHtml(member.role)} / ${escapeHtml(member.status)}</span>
          ${controls}
        </article>`;
      }).join('') : '<p class="empty">Aucun membre trouvé.</p>';

      if (canManage) {
        const [invites, logs] = await Promise.all([
          supabase.rpc('list_organisation_invitations', { p_organisation_id: activeOrganisationId, p_limit: 100, p_offset: 0 }),
          supabase.rpc('list_organisation_audit_logs', { p_organisation_id: activeOrganisationId, p_limit: 100, p_offset: 0 })
        ]);
        if (invites.error) throw invites.error;
        if (logs.error) throw logs.error;
        $('organisationInvitationsList').innerHTML = (invites.data || []).length
          ? invites.data.map(item => `<p class="smallnote">${escapeHtml(item.email)} — ${escapeHtml(item.role)} — ${escapeHtml(item.status)} — expire ${escapeHtml(item.expires_at)}</p>`).join('')
          : '<p class="empty">Aucune invitation.</p>';
        $('organisationAuditList').innerHTML = (logs.data || []).length
          ? logs.data.map(item => `<p class="smallnote">${escapeHtml(item.action)} — ${escapeHtml(item.created_at)} — utilisateur : ${escapeHtml(item.target_user_id || '—')}</p>`).join('')
          : '<p class="empty">Aucune activité enregistrée.</p>';
      }
    } catch (error) {
      $('organisationMembersList').textContent = 'Erreur : ' + error.message;
      status('Tsy afaka naka ny angona: ' + error.message);
    } finally {
      busy = false;
    }
  }

  $('organisationCreateInviteBtn')?.addEventListener('click', async () => {
    const email = $('organisationInviteEmail').value.trim().toLowerCase();
    const role = $('organisationInviteRole').value;
    if (!email) return status('Ampidiro aloha ny adiresy email.');
    const button = $('organisationCreateInviteBtn');
    button.disabled = true;
    try {
      const { data, error } = await supabase.functions.invoke('create-organisation-invitation-link', {
        body: { organisation_id: activeOrganisationId, email, role }
      });
      if (error) throw error;
      latestInviteUrl = data?.invitation_url || '';
      if (!latestInviteUrl) throw new Error('Tsy nahazo rohy invitation.');
      const roleLabels = {
        admin: 'Administrateur',
        accountant: 'Comptable',
        member: 'Membre',
        viewer: 'Lecteur'
      };
      const expiry = data?.expires_at
        ? new Date(data.expires_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
        : 'dans 7 jours';
      latestInviteMessage = [
        'Bonjour,',
        'Vous êtes invité(e) à rejoindre une organisation sur VOLAMASO.',
        '',
        'Adresse email à utiliser : ' + email,
        'Rôle proposé : ' + (roleLabels[role] || role),
        'Expiration de l’invitation : ' + expiry,
        '',
        'Ouvrez ce lien, puis connectez-vous avec exactement la même adresse email :',
        latestInviteUrl,
        '',
        'Si vous utilisez une autre adresse email, l’invitation ne pourra pas être acceptée.'
      ].join('\\n');
      $('organisationInviteLink').textContent = latestInviteUrl;
      $('organisationCopyInviteBtn').disabled = false;
      $('organisationCopyMessageBtn').disabled = false;
      $('organisationWhatsAppInviteBtn').disabled = false;
      status('Rohy invitation voaforona. Tsy mbola nalefa tamin’ny email; azonao zaraina amin’ny WhatsApp na SMS.');
      await refresh();
    } catch (error) {
      status('Tsy nahomby ny famoronana invitation: ' + error.message);
    } finally {
      button.disabled = false;
    }
  });

  $('organisationCopyInviteBtn')?.addEventListener('click', async () => {
    if (!latestInviteUrl) return;
    try {
      await navigator.clipboard.writeText(latestInviteUrl);
      status('Voacopier-na ny rohy invitation.');
    } catch {
      status('Tsy afaka manao copie automatique. Safidio ary adikao ilay rohy aseho.');
    }
  });

  $('organisationCopyMessageBtn')?.addEventListener('click', async () => {
    if (!latestInviteMessage) return;
    try {
      await navigator.clipboard.writeText(latestInviteMessage);
      status('Voacopier-na ny hafatra feno. Azonao apetaka amin’ny WhatsApp, SMS na email.');
    } catch {
      status('Tsy afaka manao copie automatique. Adikao ny rohy ary alefaso miaraka amin’ny adiresy email sy andraikitra.');
    }
  });

  $('organisationWhatsAppInviteBtn')?.addEventListener('click', () => {
    if (!latestInviteMessage) return;
    window.open('https://wa.me/?text=' + encodeURIComponent(latestInviteMessage), '_blank', 'noopener');
  });

  $('organisationRefreshBtn')?.addEventListener('click', refresh);
  $('organisationMembersList')?.addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const userId = button.dataset.user;
    const action = button.dataset.action;
    button.disabled = true;
    try {
      if (action === 'role') {
        const role = $('organisationMembersList').querySelector(`select[data-member-role="${CSS.escape(userId)}"]`)?.value;
        if (!role || !confirm('Hanova ny andraikitry ny mpikambana ve?')) return;
        const { error } = await supabase.rpc('update_organisation_member_role', {
          p_organisation_id: activeOrganisationId, p_user_id: userId, p_new_role: role
        });
        if (error) throw error;
      } else if (action === 'status') {
        if (!confirm(button.dataset.status === 'suspended' ? 'Hampiato ity mpikambana ity ve?' : 'Hamerina hampiasa ity kaonty ity ve?')) return;
        const { error } = await supabase.rpc('update_organisation_member_status', {
          p_organisation_id: activeOrganisationId, p_user_id: userId, p_new_status: button.dataset.status
        });
        if (error) throw error;
      } else if (action === 'remove') {
        if (!confirm('Esorina amin’ity organisation ity ve ity mpikambana ity?')) return;
        const { error } = await supabase.rpc('remove_organisation_member', {
          p_organisation_id: activeOrganisationId, p_user_id: userId
        });
        if (error) throw error;
      }
      status('Vita ny fanovana.');
      await refresh();
    } catch (error) {
      status('Tsy nahomby: ' + error.message);
    } finally {
      button.disabled = false;
    }
  });

  await refresh();
  return activeOrganisationId;
}
