const ADMIN_CATEGORIAS = {
    imoveis: 'Imóveis', 'carros-eletricos': 'Carros elétricos',
    'motos-eletricas': 'Motos elétricas', comercios: 'Comércios'
};
let adminCommerceCategories = [];
const adminLogin = document.getElementById('admin-login-panel');
const adminDashboard = document.getElementById('admin-dashboard');
const adminMessage = document.getElementById('admin-message');
let adminClients = [];
let clientListRequest = 0;
const pendingClients = new Set();
const deleteDialog = document.getElementById('admin-delete-dialog');
const deleteForm = document.getElementById('admin-delete-form');
const deleteConfirm = deleteForm.querySelector('button[type=submit]');
const deleteCancel = document.getElementById('admin-delete-cancel');
const deleteMessage = document.getElementById('admin-delete-message');
let clientToDelete;

document.getElementById('admin-client-search').addEventListener('input', renderizarClientesAdmin);
document.getElementById('admin-status-filter').addEventListener('change', renderizarClientesAdmin);

function adminNotice(text, type = 'info') { adminMessage.className = `classified-message ${type}`; adminMessage.textContent = text; }
function dataHojeSaoPaulo() { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date()); }
function estadoAtualCliente(client) {
    return client.status === 'active' && (!client.expires_at || client.expires_at < dataHojeSaoPaulo())
        ? 'expired' : client.status;
}

document.getElementById('admin-login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const { error } = await db.auth.signInWithPassword({
        email: document.getElementById('admin-email').value.trim(),
        password: document.getElementById('admin-password').value
    });
    if (error) { const target = document.getElementById('admin-login-message'); target.className = 'classified-message error'; target.textContent = error.message; return; }
    await abrirPainelAdmin();
});
document.getElementById('admin-logout').addEventListener('click', async () => { await db.auth.signOut(); location.reload(); });

async function abrirPainelAdmin() {
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) { adminLogin.hidden = false; adminDashboard.hidden = true; return; }
    const { data: perfil, error } = await db.from('classified_profiles')
        .select('role').eq('id', sessionData.session.user.id).maybeSingle();
    if (error || perfil?.role !== 'admin') {
        adminLogin.hidden = false; adminDashboard.hidden = true;
        const target = document.getElementById('admin-login-message');
        target.className = 'classified-message error'; target.textContent = 'Esta conta não tem permissão de administrador.';
        await db.auth.signOut(); return;
    }
    adminLogin.hidden = true; adminDashboard.hidden = false;
    adminCommerceCategories = await CommerceCatalog.get();
    await carregarClientes();
}

async function carregarClientes(clientToFocus) {
    const request = ++clientListRequest;
    const container = document.getElementById('admin-clients-list');
    container.textContent = 'Carregando clientes...';
    const { data: clients, error } = await db.from('classified_clients')
        .select('id,user_id,business_name,email,logo_url,status,expires_at,created_at,classified_client_slots(category,slots)')
        .order('created_at', { ascending: false });
    if (request !== clientListRequest) return;
    if (error) { container.textContent = `Erro ao carregar clientes: ${error.message}`; return; }
    adminClients = clients || [];
    atualizarResumoAdmin();
    renderizarClientesAdmin();
    if (clientToFocus) {
        const card = document.getElementById('admin-client-' + clientToFocus);
        if (card) card.open = true;
        (card?.querySelector('summary') || document.getElementById('admin-client-search')).focus();
    }
}

function atualizarResumoAdmin() {
    const vigentes = adminClients.filter(client => estadoAtualCliente(client) === 'active').length;
    document.getElementById('admin-total-count').textContent = adminClients.length;
    document.getElementById('admin-pending-count').textContent = adminClients.filter(client => client.status === 'pending').length;
    document.getElementById('admin-active-count').textContent = vigentes;
    document.getElementById('admin-expired-count').textContent = adminClients.filter(client => estadoAtualCliente(client) === 'expired').length;
    document.getElementById('admin-suspended-count').textContent = adminClients.filter(client => client.status === 'suspended').length;
}

function renderizarClientesAdmin() {
    const container = document.getElementById('admin-clients-list');
    const query = document.getElementById('admin-client-search').value.trim().toLocaleLowerCase('pt-BR');
    const status = document.getElementById('admin-status-filter').value;
    const priority = { pending: 0, expired: 1, active: 2, suspended: 3 };
    const filtered = adminClients.filter(client =>
        (status === 'all' || estadoAtualCliente(client) === status) &&
        (`${client.business_name} ${client.email}`.toLocaleLowerCase('pt-BR').includes(query))
    ).sort((a, b) => priority[estadoAtualCliente(a)] - priority[estadoAtualCliente(b)] || new Date(b.created_at) - new Date(a.created_at));
    document.getElementById('admin-visible-count').textContent = `${filtered.length} de ${adminClients.length} anunciantes`;
    container.replaceChildren();
    if (!adminClients.length) { container.textContent = 'Ainda não há solicitações de cadastro.'; return; }
    if (!filtered.length) { container.textContent = 'Nenhum anunciante corresponde à busca e ao filtro.'; return; }
    filtered.forEach(client => container.appendChild(criarCartaoCliente(client)));
}

function criarCartaoCliente(client) {
    const currentState = estadoAtualCliente(client);
    const card = document.createElement('details');
    card.id = 'admin-client-' + client.id;
    card.className = `admin-client-card status-${currentState}`;
    const heading = document.createElement('summary');
    heading.className = 'admin-client-heading';
    if (client.logo_url) {
        const logo = document.createElement('img');
        logo.className = 'admin-client-logo';
        logo.src = client.logo_url;
        logo.alt = '';
        logo.loading = 'lazy';
        heading.append(logo);
    }
    const identity = document.createElement('span');
    identity.className = 'admin-client-identity';
    const name = document.createElement('strong');
    name.textContent = client.business_name;
    const email = document.createElement('span');
    email.textContent = client.email;
    identity.append(name, email);
    const badge = document.createElement('span');
    badge.className = `admin-status-badge status-${currentState}`;
    badge.textContent = currentState === 'pending' ? 'Aguardando' : currentState === 'expired' ? 'Contrato vencido' : currentState === 'active' ? 'Vigente' : 'Suspenso';
    const validity = document.createElement('span');
    validity.className = 'admin-client-validity';
    validity.textContent = client.expires_at
        ? 'Até ' + new Date(client.expires_at + 'T12:00:00').toLocaleDateString('pt-BR')
        : 'Sem data de validade';
    const manage = document.createElement('span');
    manage.className = 'admin-client-manage';
    manage.textContent = 'Gerenciar contrato';
    heading.append(identity, badge, validity, manage);
    const editor = document.createElement('div');
    editor.className = 'admin-client-editor';
    card.append(heading, editor);
    const fields = document.createElement('div'); fields.className = 'admin-client-fields';
    const businessLabel = document.createElement('label'); businessLabel.textContent = 'Nome do anunciante';
    const businessInput = document.createElement('input'); businessInput.type = 'text'; businessInput.maxLength = 120; businessInput.value = client.business_name;
    businessLabel.appendChild(businessInput); fields.appendChild(businessLabel);
    const statusLabel = document.createElement('label'); statusLabel.textContent = 'Acesso';
    const statusSelect = document.createElement('select');
    [['pending', 'Aguardando liberação'], ['active', 'Liberado'], ['suspended', 'Suspenso']].forEach(([value, label]) => {
        const option = document.createElement('option'); option.value = value; option.textContent = label; statusSelect.appendChild(option);
    });
    statusSelect.value = client.status; statusLabel.appendChild(statusSelect); fields.appendChild(statusLabel);
    const dateLabel = document.createElement('label'); dateLabel.textContent = 'Válido até';
    const dateInput = document.createElement('input'); dateInput.type = 'date'; dateInput.value = client.expires_at || '';
    dateLabel.appendChild(dateInput); fields.appendChild(dateLabel);

    const quotaTitle = document.createElement('h4'); quotaTitle.textContent = 'Vagas contratadas'; editor.append(fields, quotaTitle);
    const quotaFields = document.createElement('div'); quotaFields.className = 'admin-quota-fields';
    const quotaInputs = {};
    const existingSlots = new Map(client.classified_client_slots?.map(slot => [slot.category, slot.slots]));
    const dedicatedCategories = adminCommerceCategories
        .filter(item => item.managed && (item.is_active || existingSlots.has(item.slot_key)))
        .map(item => [item.slot_key, item.name + (item.is_active ? '' : ' (desativada)')]);
    [...Object.entries(ADMIN_CATEGORIAS), ...dedicatedCategories].forEach(([category, label]) => {
        const wrapper = document.createElement('label'); wrapper.textContent = label;
        const input = document.createElement('input'); input.type = 'number'; input.min = '0'; input.step = '1';
        input.value = existingSlots.get(category) || 0;
        quotaInputs[category] = input; wrapper.appendChild(input); quotaFields.appendChild(wrapper);
    });
    editor.append(quotaFields);
    const save = document.createElement('button'); save.type = 'button'; save.className = 'btn btn-primary'; save.textContent = 'Salvar limites e acesso';
    save.addEventListener('click', async () => {
        if (pendingClients.has(client.id)) return;
        if (statusSelect.value === 'active' && !dateInput.value) {
            adminNotice('Defina uma data de validade antes de liberar a conta.', 'error');
            return;
        }
        setClientBusy(client.id, true);
        adminNotice(`Salvando ${client.business_name}…`, 'info');
        try {
            const { error: accountError } = await db.from('classified_clients').update({
                business_name: businessInput.value.trim(), status: statusSelect.value,
                expires_at: dateInput.value || null, updated_at: new Date().toISOString()
            }).eq('id', client.id);
            if (accountError) throw accountError;
            const quotaRows = Object.entries(quotaInputs).map(([category, input]) => ({
                client_id: client.id, category, slots: Math.max(0, Number.parseInt(input.value || '0', 10))
            })).filter(row => row.slots > 0 || existingSlots.has(row.category));
            const { error: quotaError } = await db.from('classified_client_slots').upsert(quotaRows, { onConflict: 'client_id,category' });
            if (quotaError) throw quotaError;
            adminNotice('Contrato e vagas atualizados.', 'success');
            await carregarClientes(client.id);
        } catch (error) { adminNotice(`Não foi possível salvar: ${error.message}`, 'error'); }
        finally { setClientBusy(client.id, false); }
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-danger';
    remove.textContent = 'Excluir anunciante';
    remove.setAttribute('aria-haspopup', 'dialog');
    remove.addEventListener('click', () => {
        if (pendingClients.has(client.id)) return;
        clientToDelete = client;
        document.getElementById('admin-delete-target').textContent = `${client.business_name} · ${client.email}`;
        deleteMessage.textContent = '';
        deleteDialog.showModal();
    });

    const ads = document.createElement('button');
    ads.type = 'button';
    ads.className = 'btn btn-secondary';
    ads.textContent = 'Ver anúncios';
    ads.setAttribute('aria-haspopup', 'dialog');
    ads.addEventListener('click', () => ClassifiedAdminAds.open(client, adminCommerceCategories, ADMIN_CATEGORIAS));
    save.disabled = remove.disabled = ads.disabled = pendingClients.has(client.id);
    const actions = document.createElement('div');
    actions.className = 'admin-client-actions';
    actions.append(save, ads, remove);
    editor.append(actions);
    return card;
}

function setClientBusy(id, busy) {
    if (busy) pendingClients.add(id);
    else pendingClients.delete(id);
    document.getElementById('admin-client-' + id)?.querySelectorAll('.admin-client-actions button')
        .forEach(button => { button.disabled = busy; });
}

deleteCancel.addEventListener('click', () => deleteDialog.close());
deleteDialog.addEventListener('cancel', event => {
    if (deleteConfirm.disabled) event.preventDefault();
});

deleteForm.addEventListener('submit', async event => {
    event.preventDefault();
    const client = clientToDelete;
    if (!client || pendingClients.has(client.id) || deleteConfirm.disabled) return;
    setClientBusy(client.id, true);
    deleteConfirm.disabled = deleteCancel.disabled = true;
    deleteMessage.className = 'classified-message info';
    deleteMessage.textContent = 'Excluindo anunciante…';
    try {
        const { data, error } = await db.from('classified_clients')
            .delete().eq('id', client.id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('O cadastro já foi removido ou sua conta perdeu a permissão.');
        deleteDialog.close();
        adminClients = adminClients.filter(item => item.id !== client.id);
        atualizarResumoAdmin();
        document.getElementById('admin-client-search').focus();
        adminNotice(`Anunciante excluído: ${client.business_name}.`, 'success');
        await carregarClientes();
    } catch (error) {
        deleteMessage.className = 'classified-message error';
        deleteMessage.textContent = `Não foi possível excluir: ${error.message}`;
    } finally {
        setClientBusy(client.id, false);
        deleteConfirm.disabled = deleteCancel.disabled = false;
    }
});

document.addEventListener('DOMContentLoaded', abrirPainelAdmin);
