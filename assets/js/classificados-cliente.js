const CATEGORIAS_CLIENTE = {
    imoveis: 'Imóveis', 'carros-eletricos': 'Carros Elétricos',
    'motos-eletricas': 'Motos Elétricas', comercios: 'Comércios'
};
const CATEGORIAS_PRODUTO_CLIENTE = {
    alimentos: 'Alimentos e bebidas', mercados: 'Mercados e mercearias',
    restaurantes: 'Restaurantes e lanchonetes', padarias: 'Padarias e cafés',
    moda: 'Moda e acessórios', casa: 'Casa e decoração', eletronicos: 'Eletrônicos',
    beleza: 'Beleza e cuidados', saude: 'Saúde e bem-estar', automotivo: 'Automotivo',
    pets: 'Pets', servicos: 'Serviços', outros: 'Outros'
};
const loginPanel = document.getElementById('client-login');
const dashboard = document.getElementById('client-dashboard');
const portalAdminLink = document.getElementById('client-portal-admin');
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
let shopCapacityAvailable = false;
let publiclyVisibleAds = new Set();
let clientAds = [];
let editingAdId = null;
let editingImageUrls = [];

function clientMessage(element, text, type = 'info') { element.className = `classified-message ${type}`; element.textContent = text; }
function clientCategoryName(slug) { return CATEGORIAS_CLIENTE[slug] || slug; }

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
document.getElementById('save-client-logo').addEventListener('click', salvarLogoCliente);
document.getElementById('ad-images').addEventListener('change', renderizarPreviewFotos);
document.getElementById('ad-category').addEventListener('change', atualizarCamposImovel);

function atualizarCamposImovel() {
    const category = document.getElementById('ad-category').value;
    document.getElementById('property-details').hidden = category !== 'imoveis';
    const commerceFields = document.getElementById('commerce-product-details');
    commerceFields.hidden = category !== 'comercios';
    document.getElementById('ad-product-category').required = category === 'comercios';
    document.getElementById('ad-price-label').firstChild.textContent = category === 'comercios' ? 'Preço promocional (R$)' : 'Preço (R$)';
}

async function enviarImagem(file, prefixo) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Use imagens PNG, JPEG ou WebP.');
    if (file.size > 8 * 1024 * 1024) throw new Error('Cada imagem deve ter no máximo 8 MB.');
    const extension = file.name.split('.').pop().toLowerCase();
    const path = `classifieds/${clientUser.id}/${prefixo}-${crypto.randomUUID()}.${extension}`;
    const { error } = await db.storage.from('classified-images').upload(path, file, { contentType: file.type });
    if (error) throw error;
    return db.storage.from('classified-images').getPublicUrl(path).data.publicUrl;
}

async function salvarLogoCliente() {
    const file = document.getElementById('client-logo-file').files[0];
    const target = document.getElementById('logo-message');
    if (!file) { clientMessage(target, 'Selecione uma imagem para a logo.', 'error'); return; }
    const button = document.getElementById('save-client-logo'); button.disabled = true;
    try {
        const url = await enviarImagem(file, 'logo');
        const { error } = await db.rpc('classified_update_my_logo', { p_logo_url: url });
        if (error) throw error;
        clientAccount.logo_url = url;
        atualizarPreviewLogo();
        document.getElementById('client-logo-file').value = '';
        clientMessage(target, 'Logo atualizada.', 'success');
    } catch (error) { clientMessage(target, error.message, 'error'); }
    finally { button.disabled = false; }
}

function atualizarPreviewLogo() {
    const image = document.getElementById('client-logo-preview');
    image.hidden = !clientAccount?.logo_url;
    if (clientAccount?.logo_url) image.src = clientAccount.logo_url;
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
    if (!clientUser) { loginPanel.hidden = false; dashboard.hidden = true; return; }
    loginPanel.hidden = true; dashboard.hidden = false;
    const { data: account, error } = await db.from('classified_clients')
        .select('id,business_name,logo_url,status,expires_at').eq('user_id', clientUser.id).maybeSingle();
    if (error || !account) {
        clientMessage(document.getElementById('client-status-message'), error?.message || 'Conta de anunciante não encontrada.', 'error');
        return;
    }
    clientAccount = account;
    atualizarPreviewLogo();
    document.getElementById('client-account-summary').textContent = `${account.business_name} • ${account.status === 'active' ? 'Conta liberada' : account.status === 'suspended' ? 'Conta suspensa' : 'Aguardando liberação'}${account.expires_at ? ` • válida até ${new Date(`${account.expires_at}T12:00:00`).toLocaleDateString('pt-BR')}` : ''}`;
    const capacity = await db.rpc('classified_shop_my_capacity');
    if (capacity.error && !['PGRST202', '42883'].includes(capacity.error.code)) {
        clientMessage(document.getElementById('client-status-message'), 'Não foi possível consultar as vagas. Recarregue a página.', 'error');
        return;
    }
    shopCapacityAvailable = !capacity.error;
    if (shopCapacityAvailable) {
        clientQuotas = capacity.data || [];
        if (account.status === 'pending' && clientQuotas.some(item => item.slots > 0)) {
            document.getElementById('client-account-summary').textContent = account.business_name + ' • Vagas Pix liberadas';
        }
    } else {
        const { data: quotas, error: quotaError } = await db.from('classified_client_slots')
            .select('category,slots').eq('client_id', account.id);
        if (quotaError) { clientMessage(document.getElementById('client-status-message'), quotaError.message, 'error'); return; }
        clientQuotas = quotas || [];
    }
    const { data: ads, error: adsError } = await db.from('classified_ads')
        .select('id,category,title,description,price,price_amount,original_price,offer_ends_at,product_category,location,city,neighborhood,property_type,bedrooms,parking_spaces,whatsapp,image_url,image_urls,status,created_at,updated_at')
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
        for (const ad of ordered.filter(item => item.category === quota.category).slice(0, quota.slots)) {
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
    const purchased = clientQuotas.find(item => item.category === ad.category);
    if (clientAccount.status !== 'suspended' && (manualExpired || purchased?.had_purchase)) return 'expired';
    if (shopCapacityAvailable) return 'inactive';
    return clientAccount.expires_at && contaPodePublicar(today) ? 'active' : 'inactive';
}

function atualizarResumoAnuncios(today) {
    const counts = { total: clientAds.length, active: 0, expired: 0, draft: 0, inactive: 0 };
    for (const ad of clientAds) counts[situacaoAnuncio(ad, today)]++;
    for (const [state, count] of Object.entries(counts)) {
        document.getElementById('client-count-' + state).textContent = count;
    }
}

function renderizarPainelCliente() {
    const statusMessage = document.getElementById('client-status-message');
    const today = clientDate.format(new Date());
    const podePublicar = contaPodePublicar(today);
    const temVagas = clientQuotas.some(item => item.slots > 0);
    newAdButton.disabled = !podePublicar || !temVagas;
    if (clientAccount.status === 'suspended') {
        clientMessage(statusMessage, 'Sua conta está suspensa. Fale com a Tribuna.', 'info');
    } else if (!temVagas || !podePublicar) {
        clientMessage(statusMessage, 'Você pode comprar ou renovar vagas em Loja e compras. A publicação fica disponível após a confirmação do Pix.', 'info');
    } else {
        statusMessage.textContent = '';
        statusMessage.className = 'classified-message';
    }

    const quotaBox = document.getElementById('client-quotas'); quotaBox.replaceChildren();
    Object.entries(CATEGORIAS_CLIENTE).forEach(([category, label]) => {
        const quota = clientQuotas.find(item => item.category === category);
        const slots = quota?.slots || 0;
        const used = clientAds.filter(item => item.category === category && item.status === 'published').length;
        const row = document.createElement('p');
        const amount = document.createElement('strong');
        amount.textContent = `${used}/${slots}`;
        row.append(label, amount);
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

        const photos = ad.image_urls?.length || Number(Boolean(ad.image_url));
        const detail = document.createElement('p');
        const productCategory = CATEGORIAS_PRODUTO_CLIENTE[ad.product_category] || ad.product_category;
        detail.textContent = [clientCategoryName(ad.category), productCategory, `${photos} foto(s)`,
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
        remove.addEventListener('click', () => excluirAnuncio(ad));
        actions.append(edit, remove);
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
    preencherCategoriasAnuncio(ad.category);
    document.getElementById('ad-title').value = ad.title;
    document.getElementById('ad-description').value = ad.description || '';
    document.getElementById('ad-price').value = ad.price_amount ?? '';
    document.getElementById('ad-city').value = ad.city || '';
    document.getElementById('ad-neighborhood').value = ad.neighborhood || '';
    document.getElementById('ad-product-category').value = ad.product_category || '';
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
        const category = document.getElementById('ad-category').value;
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
    if (!confirm(`Excluir o anúncio “${ad.title}”?`)) return;
    const { error } = await db.from('classified_ads').delete().eq('id', ad.id).eq('client_id', clientAccount.id);
    if (error) { clientMessage(document.getElementById('client-status-message'), error.message, 'error'); return; }
    await carregarPainelCliente();
}

document.addEventListener('DOMContentLoaded', carregarPainelCliente);
window.addEventListener('pageshow', event => {
    if (event.persisted) carregarPainelCliente();
});
