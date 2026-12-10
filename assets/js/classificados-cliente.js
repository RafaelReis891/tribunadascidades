const CATEGORIAS_CLIENTE = {
    imoveis: 'Imóveis', 'carros-eletricos': 'Carros Elétricos',
    'motos-eletricas': 'Motos Elétricas', comercios: 'Comércios'
};
const loginPanel = document.getElementById('client-login');
const invitePanel = document.getElementById('client-invite');
const dashboard = document.getElementById('client-dashboard');
const signupLink = document.getElementById('client-signup-link');
const portalAdminLink = document.getElementById('client-portal-admin');
const identityForm = document.getElementById('client-identity-form');
let portalAccessCheck;
const adForm = document.getElementById('classified-ad-form');
const adDialog = document.getElementById('client-ad-dialog');
const newAdButton = document.getElementById('client-new-ad');
const adFilter = document.getElementById('client-ad-filter');
const saveAdButton = document.getElementById('save-client-ad');
const closeAdButtons = [document.getElementById('close-ad-dialog'), document.getElementById('cancel-edit')];
const clientDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const clientAdStates = { active: 'Ativo', expired: 'Vencido', draft: 'Rascunho', inactive: 'Indisponível' };
const adMessage = document.getElementById('ad-form-message');
let clientUser;
let clientAccount;
let clientQuotas = [];
let clientCommerceCategories = [];
let shopCapacityAvailable = false;
let publiclyVisibleAds = new Set();
let clientAds = [];
let editingAdId = null;
let editingImageUrls = [];

const clientPanelNav = document.querySelector('.client-panel-nav');
const clientSections = [...clientPanelNav.querySelectorAll('a')].map(link => ({
    link, panel: document.getElementById(link.hash.slice(1))
}));

function mostrarSecaoAnunciante(moveFocus = false) {
    const active = clientSections.find(section => section.link.hash === location.hash) || clientSections[0];
    for (const section of clientSections) {
        section.panel.hidden = section !== active;
        if (section === active) section.link.setAttribute('aria-current', 'location');
        else section.link.removeAttribute('aria-current');
    }
    if (moveFocus) active.panel.querySelector('h3').focus();
}

clientPanelNav.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    mostrarSecaoAnunciante(true);
});
window.addEventListener('hashchange', () => mostrarSecaoAnunciante());
mostrarSecaoAnunciante();

function clientMessage(element, text, type = 'info') { element.className = `classified-message ${type}`; element.textContent = text; }
function clientCategoryName(slug) {
    return CATEGORIAS_CLIENTE[slug] || clientCommerceCategories.find(item => item.slot_key === slug)?.name || slug;
}
function adSlot(ad) { return ad.commerce_slot_key || ad.category; }

document.getElementById('client-login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const { error } = await db.auth.signInWithPassword({
        email: document.getElementById('client-email').value.trim(),
        password: document.getElementById('client-password').value
    });
    if (error) clientMessage(document.getElementById('login-message'), error.message, 'error');
    else await carregarPainelCliente();
});
document.getElementById('client-logout').addEventListener('click', async () => { await db.auth.signOut(); location.reload(); });
document.getElementById('client-invite-logout').addEventListener('click', async () => { await db.auth.signOut(); location.reload(); });
document.getElementById('client-invite-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type=submit]');
    const message = document.getElementById('client-invite-message');
    submit.disabled = true;
    try {
        const { error } = await db.auth.updateUser({
            password: form.elements.password.value,
            data: { portal_password_set: true }
        });
        if (error) throw error;
        form.reset();
        await carregarPainelCliente();
    } catch (error) {
        clientMessage(message, 'Não foi possível definir a senha. ' + error.message, 'error');
    } finally {
        submit.disabled = false;
    }
});
identityForm.addEventListener('submit', salvarIdentidadeCliente);
document.getElementById('ad-images').addEventListener('change', renderizarPreviewFotos);
document.getElementById('ad-category').addEventListener('change', () => atualizarCamposImovel());

function atualizarCamposImovel(currentProduct) {
    const slot = document.getElementById('ad-category').value;
    const dedicated = clientCommerceCategories.find(item => item.slot_key === slot);
    const category = dedicated ? 'comercios' : slot;
    document.getElementById('property-details').hidden = category !== 'imoveis';
    const commerceFields = document.getElementById('commerce-product-details');
    commerceFields.hidden = category !== 'comercios';
    const productSelect = document.getElementById('ad-product-category');
    const selected = currentProduct ?? productSelect.value;
    productSelect.replaceChildren(new Option('Selecione', ''));
    if (dedicated) {
        productSelect.add(new Option(dedicated.name, dedicated.slug));
        productSelect.value = dedicated.slug;
    } else if (category === 'comercios') {
        const current = clientAds.find(ad => ad.id === editingAdId)?.product_category;
        for (const product of clientCommerceCategories) {
            if ((product.is_legacy && product.is_active) || product.slug === current) {
                productSelect.add(new Option(product.name, product.slug));
            }
        }
        if (current && ![...productSelect.options].some(option => option.value === current)) {
            productSelect.add(new Option(current, current));
        }
        productSelect.value = [...productSelect.options].some(option => option.value === selected) ? selected : '';
    }
    productSelect.disabled = Boolean(dedicated);
    productSelect.required = category === 'comercios';
    document.getElementById('ad-price-label').firstChild.textContent = category === 'comercios' ? 'Preço promocional (R$)' : 'Preço (R$)';
}

async function enviarImagem(file, prefixo) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Use imagens PNG, JPEG ou WebP.');
    if (file.size > 8 * 1024 * 1024) throw new Error('Cada imagem deve ter no máximo 8 MB.');
    const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    const extension = prefixo === 'logo' ? extensions[file.type] : file.name.split('.').pop().toLowerCase();
    const path = `classifieds/${clientUser.id}/${prefixo}-${crypto.randomUUID()}.${extension}`;
    const { error } = await db.storage.from('classified-images').upload(path, file, { contentType: file.type });
    if (error) throw error;
    return db.storage.from('classified-images').getPublicUrl(path).data.publicUrl;
}

async function salvarIdentidadeCliente(event) {
    event.preventDefault();
    const { business_name: name, contact_phone: phone, logo } = identityForm.elements;
    const target = document.getElementById('client-identity-message');
    const button = identityForm.querySelector('button[type=submit]');
    if (!clientAccount || button.disabled) return;
    const businessName = name.value.trim();
    const contactPhone = phone.value.replace(/[\s()+.\-]/g, '');
    if (!businessName) { clientMessage(target, 'Informe o nome do anunciante.', 'error'); return; }
    if (contactPhone && !/^(?:55)?[1-9][0-9]{9,10}$/.test(contactPhone)) {
        clientMessage(target, 'Informe um telefone brasileiro válido com DDD.', 'error');
        return;
    }
    button.disabled = true;
    clientMessage(target, 'Salvando dados…');
    try {
        const file = logo.files[0];
        const url = file ? await enviarImagem(file, 'logo') : null;
        const { data, error } = await db.rpc('classified_update_my_identity', {
            p_business_name: businessName, p_contact_phone: contactPhone, p_logo_url: url,
        }).single();
        if (error) throw error;
        Object.assign(clientAccount, data);
        preencherIdentidadeCliente();
        clientMessage(target, 'Dados do anunciante atualizados.', 'success');
    } catch (error) { clientMessage(target, error.message, 'error'); }
    finally { button.disabled = false; }
}

function preencherIdentidadeCliente() {
    identityForm.elements.business_name.value = clientAccount.business_name;
    identityForm.elements.contact_phone.value = clientAccount.contact_phone || '';
    identityForm.elements.logo.value = '';
    document.getElementById('client-account-summary').textContent = clientAccount.business_name;
    const image = document.getElementById('client-logo-preview');
    image.hidden = !clientAccount.logo_url;
    if (clientAccount.logo_url) image.src = clientAccount.logo_url;
    else image.removeAttribute('src');
}

async function verificarAcessoPortal(user) {
    const check = {};
    portalAccessCheck = check;
    portalAdminLink.hidden = true;
    if (!user) return;

    const { data: isAdmin, error } = await db.rpc('classified_is_admin');
    if (portalAccessCheck === check && !error && isAdmin === true) portalAdminLink.hidden = false;
}

db.auth.onAuthStateChange((_event, session) => {
    if (!session || session.user.id !== clientUser?.id) {
        portalAccessCheck = undefined;
        portalAdminLink.hidden = true;
    }
});

async function carregarPainelCliente() {
    const { data: sessionData } = await db.auth.getSession();
    clientUser = sessionData.session?.user;
    verificarAcessoPortal(clientUser);
    const needsPassword = Boolean(clientUser?.user_metadata?.portal_invite && !clientUser.user_metadata.portal_password_set);
    signupLink.hidden = Boolean(clientUser);
    loginPanel.hidden = Boolean(clientUser);
    invitePanel.hidden = !needsPassword;
    dashboard.hidden = !clientUser || needsPassword;
    if (!clientUser || needsPassword) return;
    const { data: account, error } = await db.from('classified_clients')
        .select('id,business_name,logo_url,contact_phone,status,expires_at').eq('user_id', clientUser.id).maybeSingle();
    if (error || !account) {
        clientMessage(document.getElementById('client-status-message'), error?.message || 'Conta de anunciante não encontrada.', 'error');
        return;
    }
    clientAccount = account;
    preencherIdentidadeCliente();
    const [capacity, renewal, commerceCategories] = await Promise.all([
        db.rpc('classified_shop_my_capacity'),
        db.rpc('classified_account_my_renewal').maybeSingle(),
        CommerceCatalog.get(),
    ]);
    clientCommerceCategories = commerceCategories;
    document.getElementById('client-renew-license').hidden = !renewal.data?.can_renew;
    if (capacity.error && !['PGRST202', '42883'].includes(capacity.error.code)) {
        clientMessage(document.getElementById('client-status-message'), 'Não foi possível consultar as vagas. Recarregue a página.', 'error');
        return;
    }
    shopCapacityAvailable = !capacity.error;
    if (shopCapacityAvailable) {
        clientQuotas = capacity.data || [];
    } else {
        const { data: quotas, error: quotaError } = await db.from('classified_client_slots')
            .select('category,slots').eq('client_id', account.id);
        if (quotaError) { clientMessage(document.getElementById('client-status-message'), quotaError.message, 'error'); return; }
        clientQuotas = quotas || [];
    }
    const { data: ads, error: adsError } = await db.from('classified_ads')
        .select('id,category,title,description,price,price_amount,original_price,offer_ends_at,product_category,location,city,neighborhood,property_type,bedrooms,parking_spaces,whatsapp,image_url,image_urls,status,created_at,updated_at' +
            (clientCommerceCategories.some(item => item.slot_key) ? ',commerce_slot_key' : ''))
        .eq('client_id', account.id).order('updated_at', { ascending: false });
    if (adsError) { clientMessage(document.getElementById('client-status-message'), adsError.message, 'error'); return; }
    clientAds = ads || [];
    atualizarVitrineDoAnunciante();
    renderizarPainelCliente();
}

function contaPodePublicar(today) {
    if (shopCapacityAvailable) return clientQuotas.some(item => item.slots > 0);
    return clientAccount.status === 'active' && (!clientAccount.expires_at || clientAccount.expires_at >= today);
}

function atualizarVitrineDoAnunciante() {
    publiclyVisibleAds = new Set();
    if (!shopCapacityAvailable) return;
    const ordered = clientAds.filter(ad => ad.status === 'published')
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id.localeCompare(b.id));
    for (const quota of clientQuotas) {
        for (const ad of ordered.filter(item => adSlot(item) === quota.category).slice(0, quota.slots)) {
            publiclyVisibleAds.add(ad.id);
        }
    }
}

function situacaoAnuncio(ad, today) {
    if (ad.status === 'draft') return 'draft';
    if (ad.status !== 'published') return 'inactive';
    if (ad.category === 'comercios' && ad.offer_ends_at && ad.offer_ends_at < today) return 'expired';
    if (shopCapacityAvailable && publiclyVisibleAds.has(ad.id)) return 'active';
    const manualExpired = clientAccount.expires_at && clientAccount.expires_at < today;
    const purchased = clientQuotas.find(item => item.category === adSlot(ad));
    if (clientAccount.status !== 'suspended' && (manualExpired || purchased?.had_purchase)) return 'expired';
    if (shopCapacityAvailable) return 'inactive';
    return clientAccount.expires_at && contaPodePublicar(today) ? 'active' : 'inactive';
}

function atualizarResumoAnuncios(today) {
    const counts = { total: clientAds.length, active: 0, expired: 0, draft: 0, inactive: 0 };
    for (const ad of clientAds) counts[situacaoAnuncio(ad, today)]++;
    for (const option of adFilter.options) {
        const label = option.value === 'all' ? 'Todos os anúncios' : {
            active: 'Ativos', expired: 'Vencidos', draft: 'Rascunhos', inactive: 'Indisponíveis',
        }[option.value];
        option.textContent = label + ' (' + counts[option.value === 'all' ? 'total' : option.value] + ')';
    }
}

function vagasDaCategoria(category, today) {
    const limit = contaPodePublicar(today) ? clientQuotas.find(item => item.category === category)?.slots || 0 : 0;
    const used = clientAds.filter(ad => adSlot(ad) === category && ad.status === 'published').length;
    return { limit, free: Math.max(0, limit - used) };
}

function renderizarPainelCliente() {
    const statusMessage = document.getElementById('client-status-message');
    const today = clientDate.format(new Date());
    const podePublicar = contaPodePublicar(today);
    const temVagas = clientQuotas.some(item => item.slots > 0);
    const expiry = clientAccount.expires_at;
    const expired = expiry && expiry < today;
    const license = document.getElementById('client-license-status');
    license.closest('.client-license').toggleAttribute('data-expired', Boolean(expired && clientAccount.status !== 'suspended'));
    if (clientAccount.status === 'suspended') license.textContent = 'Conta suspensa';
    else if (expiry) license.textContent = (expired ? 'Vencida em ' : 'Válida até ') + expiry.split('-').reverse().join('/');
    else license.textContent = temVagas ? 'Publicação com vagas da loja' : 'Aguardando liberação';
    newAdButton.disabled = !podePublicar || !temVagas;
    if (clientAccount.status === 'suspended') {
        clientMessage(statusMessage, 'Sua conta está suspensa. Fale com a Tribuna.', 'info');
    } else if ((!temVagas || !podePublicar) && !expired) {
        clientMessage(statusMessage, 'Você pode comprar vagas na seção Vagas e licença. A publicação fica disponível após a confirmação do Pix.', 'info');
    } else {
        statusMessage.textContent = '';
        statusMessage.className = 'classified-message';
    }

    const quotaBox = document.getElementById('client-quotas'); quotaBox.replaceChildren();
    const dedicated = clientCommerceCategories.filter(item => item.managed && (
        item.is_active || clientQuotas.some(quota => quota.category === item.slot_key && (quota.slots > 0 || quota.had_purchase))
    ));
    [...Object.entries(CATEGORIAS_CLIENTE), ...dedicated.map(item => [item.slot_key, item.name])].forEach(([category, label]) => {
        const quota = clientQuotas.find(item => item.category === category);
        const { limit, free } = vagasDaCategoria(category, today);
        const row = document.createElement('p');
        const amount = document.createElement('strong');
        amount.textContent = limit ? `${free} de ${limit} vagas livres` :
            clientAccount.status === 'suspended' ? 'Conta suspensa' : 'Sem vagas vigentes';
        const name = document.createElement('span');
        name.textContent = label;
        row.append(name, amount);
        if (quota?.purchased > 0) row.title = quota.purchased + ' vagas compradas vigentes';
        quotaBox.appendChild(row);
    });

    atualizarResumoAnuncios(today);
    renderizarAnunciosCliente();
    document.getElementById('client-overview').hidden = false;
}

function renderizarAnunciosCliente() {
    const list = document.getElementById('client-ads-list');
    list.replaceChildren();
    const today = clientDate.format(new Date());
    const visible = clientAds.filter(ad => adFilter.value === 'all' || situacaoAnuncio(ad, today) === adFilter.value);
    if (!visible.length) {
        const empty = document.createElement('p');
        empty.className = 'client-list-empty';
        empty.textContent = clientAds.length ? 'Nenhum anúncio com este status.' : 'Você ainda não cadastrou anúncios.';
        list.append(empty);
        return;
    }

    for (const ad of visible) {
        const state = situacaoAnuncio(ad, today);
        const item = document.createElement('article');
        item.className = 'client-ad-row';
        const info = document.createElement('div');
        info.className = 'client-ad-info';
        const identity = document.createElement('div');
        identity.className = 'client-ad-identity';
        const cover = ad.image_urls?.[0] || ad.image_url;
        if (cover) {
            const image = document.createElement('img');
            image.className = 'client-ad-cover';
            image.src = cover;
            image.alt = '';
            image.loading = 'lazy';
            identity.append(image);
        }

        const title = document.createElement('h4');
        title.textContent = ad.title;
        const badge = document.createElement('span');
        badge.className = 'client-state-badge';
        badge.dataset.adState = state;
        badge.textContent = clientAdStates[state];

        const detail = document.createElement('p');
        const productCategory = clientCommerceCategories.find(item => item.slug === ad.product_category)?.name || ad.product_category;
        detail.textContent = [productCategory || clientCategoryName(ad.category), ad.price,
            ad.offer_ends_at && `Oferta até ${new Date(`${ad.offer_ends_at}T12:00:00`).toLocaleDateString('pt-BR')}`
        ].filter(Boolean).join(' • ');
        info.append(title, badge, detail);
        identity.append(info);

        const actions = document.createElement('div');
        actions.className = 'client-ad-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn btn-secondary';
        edit.textContent = 'Editar';
        edit.dataset.editAd = ad.id;
        edit.setAttribute('aria-haspopup', 'dialog');
        edit.addEventListener('click', () => editarAnuncio(ad));

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-danger';
        remove.textContent = 'Excluir';
        remove.setAttribute('aria-label', 'Excluir definitivamente ' + ad.title);
        remove.addEventListener('click', () => excluirAnuncio(ad));
        actions.append(edit);
        if (ad.status === 'published') {
            const unpublish = document.createElement('button');
            unpublish.type = 'button';
            unpublish.className = 'btn btn-secondary';
            unpublish.textContent = 'Retirar do ar';
            unpublish.addEventListener('click', () => retirarAnuncio(ad, unpublish));
            actions.append(unpublish);
        }
        actions.append(remove);
        item.append(identity, actions);
        list.append(item);
    }
}

function preencherCategoriasAnuncio(current) {
    const select = document.getElementById('ad-category');
    select.replaceChildren(new Option('Selecione', ''));
    const categories = clientQuotas.filter(item => item.slots > 0).map(item => item.category);
    if (current && !categories.includes(current)) categories.push(current);
    for (const category of categories) select.add(new Option(clientCategoryName(category), category));
    if (current) select.value = current;
    atualizarCamposImovel();
}

adFilter.addEventListener('change', renderizarAnunciosCliente);

function editarAnuncio(ad) {
    if (saveAdButton.disabled) return;
    limparFormularioAnuncio();
    editingAdId = ad.id;
    document.getElementById('ad-form-title').textContent = 'Editar anúncio';
    preencherCategoriasAnuncio(adSlot(ad));
    document.getElementById('ad-title').value = ad.title;
    document.getElementById('ad-description').value = ad.description || '';
    document.getElementById('ad-price').value = ad.price_amount ?? '';
    document.getElementById('ad-city').value = ad.city || '';
    document.getElementById('ad-neighborhood').value = ad.neighborhood || '';
    atualizarCamposImovel(ad.product_category || '');
    document.getElementById('ad-original-price').value = ad.original_price ?? '';
    document.getElementById('ad-offer-ends').value = ad.offer_ends_at || '';
    document.getElementById('ad-property-type').value = ad.property_type || '';
    document.getElementById('ad-bedrooms').value = ad.bedrooms ?? '';
    document.getElementById('ad-parking').value = ad.parking_spaces ?? '';
    document.getElementById('ad-whatsapp').value = ad.whatsapp || '';
    document.getElementById('ad-status').value = ad.status;
    editingImageUrls = ad.image_urls?.length ? [...ad.image_urls] : (ad.image_url ? [ad.image_url] : []);
    document.getElementById('ad-images').value = '';
    renderizarPreviewFotos();
    adDialog.showModal();
}

function limparFormularioAnuncio() {
    editingAdId = null; editingImageUrls = []; adForm.reset(); renderizarPreviewFotos();
    atualizarCamposImovel();
    document.getElementById('ad-form-title').textContent = 'Novo anúncio';
    adMessage.textContent = ''; adMessage.className = 'classified-message';
}
newAdButton.addEventListener('click', () => {
    if (saveAdButton.disabled) return;
    limparFormularioAnuncio();
    preencherCategoriasAnuncio();
    document.getElementById('ad-whatsapp').value = clientAccount.contact_phone || '';
    adDialog.showModal();
});
closeAdButtons.forEach(button => button.addEventListener('click', () => adDialog.close()));
adDialog.addEventListener('cancel', event => {
    if (saveAdButton.disabled) event.preventDefault();
});
adDialog.addEventListener('close', limparFormularioAnuncio);

function renderizarPreviewFotos() {
    const container = document.getElementById('ad-image-preview');
    container.querySelectorAll('img[data-preview-url]').forEach(image => URL.revokeObjectURL(image.src));
    container.replaceChildren();
    const files = [...document.getElementById('ad-images').files];
    const total = editingImageUrls.length + files.length;
    document.getElementById('ad-images').setCustomValidity(total > 6 ? 'O limite é de 6 fotos por anúncio.' : '');
    editingImageUrls.forEach((url, index) => {
        const wrapper = document.createElement('div'); wrapper.className = 'ad-image-thumb';
        const image = document.createElement('img'); image.src = url; image.alt = `Foto atual ${index + 1}`;
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remover';
        remove.addEventListener('click', () => { editingImageUrls.splice(index, 1); renderizarPreviewFotos(); });
        wrapper.append(image, remove); container.appendChild(wrapper);
    });
    files.forEach((file, index) => {
        const wrapper = document.createElement('div'); wrapper.className = 'ad-image-thumb';
        const image = document.createElement('img'); image.src = URL.createObjectURL(file); image.alt = `Nova foto ${index + 1}`; image.dataset.previewUrl = '';
        const label = document.createElement('span'); label.textContent = 'Nova foto';
        wrapper.append(image, label); container.appendChild(wrapper);
    });
}

adForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (saveAdButton.disabled) return;
    saveAdButton.disabled = true;
    document.getElementById('client-ad-fields').disabled = true;
    closeAdButtons.forEach(button => { button.disabled = true; });
    clientMessage(adMessage, 'Salvando anúncio...', 'info');
    try {
        const slot = document.getElementById('ad-category').value;
        const dedicated = clientCommerceCategories.find(item => item.slot_key === slot);
        const category = dedicated ? 'comercios' : slot;
        const previous = clientAds.find(ad => ad.id === editingAdId);
        const priceInput = document.getElementById('ad-price').value;
        const priceAmount = priceInput === '' ? null : Number(priceInput);
        const priceDisplay = priceAmount === null
            ? (previous?.price_amount == null ? (previous?.price || '') : '')
            : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(priceAmount);
        const city = document.getElementById('ad-city').value.trim();
        const neighborhood = document.getElementById('ad-neighborhood').value.trim();
        const selectedFiles = [...document.getElementById('ad-images').files];
        if (editingImageUrls.length + selectedFiles.length > 6) throw new Error('O limite é de 6 fotos por anúncio. Remova uma foto ou selecione menos arquivos.');
        const imageUrls = [...editingImageUrls];
        for (const file of selectedFiles) imageUrls.push(await enviarImagem(file, 'foto'));
        const payload = {
            client_id: clientAccount.id, category,
            title: document.getElementById('ad-title').value.trim(),
            description: document.getElementById('ad-description').value.trim(),
            price: priceDisplay, price_amount: priceAmount,
            product_category: category === 'comercios' ? document.getElementById('ad-product-category').value : '',
            original_price: category === 'comercios' && document.getElementById('ad-original-price').value !== '' ? Number(document.getElementById('ad-original-price').value) : null,
            offer_ends_at: category === 'comercios' ? (document.getElementById('ad-offer-ends').value || null) : null,
            location: [neighborhood, city].filter(Boolean).join(' • ') || previous?.location || '',
            city, neighborhood,
            property_type: category === 'imoveis' ? document.getElementById('ad-property-type').value : '',
            bedrooms: category === 'imoveis' && document.getElementById('ad-bedrooms').value !== '' ? Number(document.getElementById('ad-bedrooms').value) : null,
            parking_spaces: category === 'imoveis' && document.getElementById('ad-parking').value !== '' ? Number(document.getElementById('ad-parking').value) : null,
            whatsapp: document.getElementById('ad-whatsapp').value.trim(),
            image_url: imageUrls[0] || '', image_urls: imageUrls, status: document.getElementById('ad-status').value
        };
        if (clientCommerceCategories.some(item => item.slot_key)) payload.commerce_slot_key = dedicated?.slot_key || null;
        const query = editingAdId
            ? db.from('classified_ads').update(payload).eq('id', editingAdId).eq('client_id', clientAccount.id)
            : db.from('classified_ads').insert(payload);
        const { data: saved, error } = await query.select('id').single();
        if (error) throw error;
        adDialog.close();
        clientMessage(document.getElementById('client-feedback'), 'Anúncio salvo.', 'success');
        await carregarPainelCliente();
        const savedButton = Array.from(document.querySelectorAll('[data-edit-ad]'))
            .find(button => button.dataset.editAd === String(saved.id));
        if (document.activeElement === document.body || document.activeElement === newAdButton) {
            (savedButton || document.getElementById('client-ads-title')).focus();
        }
    } catch (error) { clientMessage(adMessage, error.message, 'error'); }
    finally {
        saveAdButton.disabled = false;
        document.getElementById('client-ad-fields').disabled = false;
        closeAdButtons.forEach(button => { button.disabled = false; });
    }
});

async function excluirAnuncio(ad) {
    if (!confirm(`Excluir definitivamente o anúncio “${ad.title}”?`)) return;
    const { error } = await db.from('classified_ads').delete().eq('id', ad.id).eq('client_id', clientAccount.id);
    if (error) { clientMessage(document.getElementById('client-status-message'), error.message, 'error'); return; }
    await carregarPainelCliente();
}

async function retirarAnuncio(ad, button) {
    if (!confirm(`Retirar “${ad.title}” do ar e guardar como rascunho?`)) return;
    button.disabled = true;
    const feedback = document.getElementById('client-feedback');
    const { data, error } = await db.from('classified_ads').update({ status: 'draft' })
        .eq('id', ad.id).eq('client_id', clientAccount.id).eq('status', 'published').select('id').maybeSingle();
    if (error || !data) {
        clientMessage(feedback, error?.message || 'O anúncio mudou. Atualize a página e tente novamente.', 'error');
        button.disabled = false;
        return;
    }
    await carregarPainelCliente();
    const slot = adSlot(ad);
    const { free } = vagasDaCategoria(slot, clientDate.format(new Date()));
    const quota = clientQuotas.find(item => item.category === slot);
    const expiry = clientAccount.expires_at && !quota?.purchased
        ? ' até ' + clientAccount.expires_at.split('-').reverse().join('/') : '';
    const availability = free ? ` Vagas disponíveis em ${clientCategoryName(slot)}${expiry}: ${free}.` : '';
    clientMessage(feedback, 'Anúncio retirado do ar e salvo como rascunho.' + availability, 'success');
}

document.addEventListener('DOMContentLoaded', carregarPainelCliente);
window.addEventListener('pageshow', event => {
    if (event.persisted) carregarPainelCliente();
});
