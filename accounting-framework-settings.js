import { supabase } from './supabase.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);

const todayPlus = days => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

export async function initAccountingFrameworkSettings({ user, organisationId }) {
  const dashboard = document.getElementById('dashboard');
  if (!dashboard || !user?.id || !organisationId) return;

  const { data: membership, error: membershipError } = await supabase
    .from('organisation_members')
    .select('role,status')
    .eq('organisation_id', organisationId)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();
  if (membershipError) throw membershipError;

  let section = document.getElementById('organisationAccountingSettingsSection');
  if (!section) {
    section = document.createElement('section');
    section.id = 'organisationAccountingSettingsSection';
    section.className = 'section';
    section.innerHTML = `
      <h2>📚 Profil et référentiel comptable</h2>
      <p class="smallnote">Configurez le profil de votre organisation et choisissez le référentiel comptable applicable. Chaque choix est daté, historisé et non modifiable.</p>
      <p id="frameworkSettingsStatus" class="message" aria-live="polite"></p>
      <div id="frameworkProfileArea">
        <h3>Profil de l’organisation</h3>
        <div class="form-grid">
          <label>Type d’organisation
            <select id="frameworkOrgType">
              <option value="">— Choisir —</option>
              <option value="pmu_credit_agent">Agent PMU / crédit</option>
              <option value="private_company">Entreprise privée</option>
              <option value="industrial_company">Entreprise industrielle</option>
              <option value="public_establishment">Établissement public</option>
              <option value="ngo">ONG / association</option>
              <option value="individual">Personne physique</option>
              <option value="other">Autre</option>
            </select>
          </label>
          <label>Secteur d’activité
            <input id="frameworkSector" maxlength="80" placeholder="Ex. Commerce, industrie, microfinance...">
          </label>
          <label>Pays
            <input id="frameworkCountry" maxlength="2" minlength="2" value="MG" placeholder="Code ISO, ex. MG">
          </label>
          <label>Forme juridique
            <input id="frameworkLegalForm" maxlength="100" placeholder="Ex. SARL, SA, Association...">
          </label>
          <label>Régime fiscal
            <input id="frameworkTaxRegime" maxlength="100" placeholder="À préciser selon le pays">
          </label>
          <label>Devise de base (code ISO)
            <input id="frameworkCurrency" maxlength="3" minlength="3" value="MGA" placeholder="MGA">
          </label>
        </div>
        <button type="button" class="add" id="frameworkSaveProfileBtn">Enregistrer le profil</button>
      </div>
      <hr>
      <div id="frameworkSelectionArea">
        <h3>Référentiel comptable</h3>
        <p id="frameworkCurrentSelection" class="smallnote">Chargement...</p>
        <div class="form-grid">
          <label>Référentiel disponible
            <select id="frameworkChoice"><option value="">Chargement...</option></select>
          </label>
          <label>Date d’application
            <input id="frameworkEffectiveDate" type="date" value="2027-01-01" min="2027-01-01">
          </label>
          <label style="grid-column:1/-1">Motif / justification
            <input id="frameworkReason" maxlength="500" placeholder="Ex. Adoption du référentiel comptable par l’organisation">
          </label>
        </div>
        <p id="frameworkAvailabilityNote" class="smallnote">Seuls les référentiels dont le catalogue de comptes est disponible peuvent être sélectionnés.</p>
        <button type="button" class="add" id="frameworkSaveSelectionBtn">Confirmer le référentiel</button>
      </div>
      <hr>
      <h3>Historique des référentiels</h3>
      <div id="frameworkHistory" class="table-responsive"><p class="empty">Chargement...</p></div>
    `;
    const orgPanel = document.getElementById('organisationManagementSection');
    if (orgPanel?.parentNode) orgPanel.parentNode.insertAdjacentElement('afterend', section);
    else dashboard.appendChild(section);
  }

  const $ = id => document.getElementById(id);
  const status = message => { $('frameworkSettingsStatus').textContent = message || ''; };
  const isOwner = membership?.role === 'owner';
  $('frameworkProfileArea').hidden = !isOwner;
  $('frameworkSelectionArea').hidden = !isOwner;
  if (!isOwner) {
    status('Lecture seule : seul le propriétaire (owner) peut modifier le profil et le référentiel.');
  }

  const [profileResult, frameworkResult, historyResult] = await Promise.all([
    supabase.from('organisation_profiles').select('*').eq('organisation_id', organisationId).maybeSingle(),
    supabase.from('accounting_frameworks')
      .select('id,framework_code,framework_name,framework_version,framework_category,jurisdiction_code,effective_from,effective_to,is_active,official_source_url,description')
      .eq('is_active', true).order('framework_name'),
    supabase.from('organisation_accounting_settings')
      .select('id,framework_id,framework_version,effective_from,selected_by,selection_reason,created_at')
      .eq('organisation_id', organisationId).order('effective_from', { ascending: false })
  ]);
  if (profileResult.error) throw profileResult.error;
  if (frameworkResult.error) throw frameworkResult.error;
  if (historyResult.error) throw historyResult.error;

  const profile = profileResult.data;
  if (profile) {
    $('frameworkOrgType').value = profile.organisation_type || '';
    $('frameworkSector').value = profile.sector_code || '';
    $('frameworkCountry').value = profile.country_code || 'MG';
    $('frameworkLegalForm').value = profile.legal_form || '';
    $('frameworkTaxRegime').value = profile.tax_regime || '';
    $('frameworkCurrency').value = profile.base_currency || 'MGA';
  }

  const frameworks = frameworkResult.data || [];
  const usable = [];
  for (const framework of frameworks) {
    const { count, error } = await supabase.from('accounting_framework_accounts')
      .select('id', { count: 'exact', head: true })
      .eq('framework_id', framework.id)
      .eq('framework_version', framework.framework_version);
    if (error) throw error;
    usable.push({ ...framework, accountCount: count || 0 });
  }

  const history = historyResult.data || [];
  const current = history[0];
  if (current) {
    const selectedFramework = frameworks.find(f => f.id === current.framework_id);
    $('frameworkCurrentSelection').textContent =
      'Référentiel actuel : ' + (selectedFramework?.framework_name || current.framework_id) +
      ' — version ' + current.framework_version +
      ' — applicable depuis le ' + current.effective_from;
  } else {
    $('frameworkCurrentSelection').textContent =
      'Aucun référentiel sélectionné pour cette organisation. Aucun choix automatique ne sera appliqué.';
  }

  const latestEffectiveDate = history[0]?.effective_from || '2026-12-31';
  const nextAllowedDate = (() => {
    const [year, month, day] = latestEffectiveDate.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  })();
  $('frameworkEffectiveDate').min = nextAllowedDate;
  if ($('frameworkEffectiveDate').value < nextAllowedDate) $('frameworkEffectiveDate').value = nextAllowedDate;

  $('frameworkChoice').innerHTML = '<option value="">— Choisir un référentiel —</option>' +
    usable.map(f => `<option value="${esc(f.id)}" ${f.accountCount === 0 ? 'disabled' : ''}>${esc(f.framework_name)} — ${esc(f.framework_version)} (${f.accountCount} comptes)${f.accountCount === 0 ? ' — catalogue non prêt' : ''}</option>`).join('');

  $('frameworkHistory').innerHTML = history.length ? `
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;min-width:620px">
        <thead><tr>
          <th style="border:1px solid var(--border-color,#ccc);padding:8px;text-align:left">Référentiel</th>
          <th style="border:1px solid var(--border-color,#ccc);padding:8px;text-align:left">Version</th>
          <th style="border:1px solid var(--border-color,#ccc);padding:8px;text-align:left">Date d’application</th>
          <th style="border:1px solid var(--border-color,#ccc);padding:8px;text-align:left">Date d’enregistrement</th>
          <th style="border:1px solid var(--border-color,#ccc);padding:8px;text-align:left">Motif</th>
        </tr></thead><tbody>${history.map(item => {
          const f = frameworks.find(row => row.id === item.framework_id);
          return `<tr>
            <td style="border:1px solid var(--border-color,#ccc);padding:8px">${esc(f?.framework_name || item.framework_id)}</td>
            <td style="border:1px solid var(--border-color,#ccc);padding:8px">${esc(item.framework_version)}</td>
            <td style="border:1px solid var(--border-color,#ccc);padding:8px;white-space:nowrap">${esc(item.effective_from)}</td>
            <td style="border:1px solid var(--border-color,#ccc);padding:8px;white-space:nowrap">${esc(new Date(item.created_at).toLocaleString())}</td>
            <td style="border:1px solid var(--border-color,#ccc);padding:8px">${esc(item.selection_reason || '—')}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>` : '<p class="empty">Aucun référentiel enregistré.</p>';

  if (!isOwner) return;

  $('frameworkSaveProfileBtn').addEventListener('click', async () => {
    const currency = $('frameworkCurrency').value.trim().toUpperCase();
    const country = $('frameworkCountry').value.trim().toUpperCase();
    if (currency.length !== 3) return status('La devise doit être un code ISO de 3 lettres, par exemple MGA.');
    if (!/^[A-Z]{2}$/.test(country)) return status('Le pays doit être un code ISO 3166-1 alpha-2 de 2 lettres, par exemple MG.');
    const payload = {
      organisation_id: organisationId,
      organisation_type: $('frameworkOrgType').value || null,
      sector_code: $('frameworkSector').value.trim() || null,
      country_code: country,
      legal_form: $('frameworkLegalForm').value.trim() || null,
      tax_regime: $('frameworkTaxRegime').value.trim() || null,
      base_currency: currency
    };
    const button = $('frameworkSaveProfileBtn');
    button.disabled = true;
    try {
      const { error } = await supabase.from('organisation_profiles')
        .upsert(payload, { onConflict: 'organisation_id' });
      if (error) throw error;
      status('Profil de l’organisation enregistré.');
    } catch (error) {
      status('Échec de l’enregistrement du profil : ' + error.message);
    } finally { button.disabled = false; }
  });

  $('frameworkSaveSelectionBtn').addEventListener('click', async () => {
    const framework = usable.find(f => f.id === $('frameworkChoice').value);
    if (!framework || framework.accountCount === 0) return status('Choisissez un référentiel actif avec un catalogue de comptes disponible.');
    const effectiveDate = $('frameworkEffectiveDate').value;
    if (!effectiveDate) return status('Choisissez la date d’application.');
    if (effectiveDate < nextAllowedDate) return status('La date doit être postérieure au dernier référentiel enregistré (' + latestEffectiveDate + ').');
    const reason = $('frameworkReason').value.trim();
    if (!reason) return status('Veuillez indiquer le motif de ce choix.');
    const confirmation = confirm(
      'Confirmez-vous le référentiel ' + framework.framework_name +
      ' version ' + framework.framework_version + ' à partir du ' + effectiveDate +
      ' ? Ce choix sera historisé et ne pourra pas être modifié ni supprimé.'
    );
    if (!confirmation) return;
    const button = $('frameworkSaveSelectionBtn');
    button.disabled = true;
    try {
      const { error } = await supabase.from('organisation_accounting_settings').insert({
        organisation_id: organisationId,
        framework_id: framework.id,
        framework_version: framework.framework_version,
        effective_from: effectiveDate,
        selected_by: user.id,
        selection_reason: reason
      });
      if (error) throw error;
      status('Référentiel enregistré et historisé. Actualisez la page pour afficher le nouvel historique.');
      button.disabled = true;
    } catch (error) {
      status('Échec : ' + error.message);
      button.disabled = false;
    }
  });
}
