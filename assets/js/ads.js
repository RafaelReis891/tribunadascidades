const adForm = document.getElementById('ad-form');
const adStatus = document.getElementById('status-msg');
const adSubmit = document.getElementById('btn-add-ad');
const adPositions = { top_banner: 'Topo', footer_banner: 'Meio da página', sidebar: 'Lateral' };
let editingAd;
let savingAd = false;

function adField(name) {
    return document.getElementById('ad-' + name);
}

function editarPublicidade(ad) {
    if (savingAd) return;
    editingAd = ad;
    adField('position').value = ad.position;
    adField('title').value = ad.title || '';
    adField('link').value = Portal.url(ad.link_url);
    adField('start').value = ad.starts_on || '';
    adField('end').value = ad.ends_on || '';
    adField('order').value = ad.sort_order;
    adField('active').checked = ad.is_active;
    adField('rotates').checked = ad.rotates;
    adField('image').value = '';
    adField('image').required = false;
    adStatus.textContent = 'Editando ' + (ad.title || 'publicidade');
    adField('title').focus();
}

async function carregarListaAds() {
    const list = document.getElementById('ads-container');
    const { data, error } = await db.from('ads').select('*').order('sort_order').order('created_at', { ascending: false });
    if (error) { list.textContent = 'Não foi possível carregar a publicidade. ' + error.message; return; }
    list.replaceChildren();
    if (!data.length) list.textContent = 'Nenhuma publicidade cadastrada.';

    for (const ad of data) {
        const item = Portal.element('div', '', 'ad-item');
        const image = Portal.element('img');
        image.alt = ad.title || 'Publicidade';
        image.loading = 'lazy';
        const imageUrl = Portal.url(ad.image_url);
        if (imageUrl) image.src = imageUrl;
        const info = Portal.element('div', '', 'ad-item-info');
        info.append(
            Portal.element('h4', ad.title || 'Sem título'),
            Portal.element('p', (adPositions[ad.position] || ad.position) + ' · ' + (ad.is_active ? 'Ativo' : 'Inativo')),
            Portal.element('p', 'Vigência: ' + (ad.starts_on || 'sem início definido') + ' a ' + (ad.ends_on || 'sem fim definido')),
            Portal.element('p', 'Ordem ' + ad.sort_order + ' · ' + (ad.rotates ? 'Em rotação' : 'Fixo'))
        );
        const actions = Portal.element('div', '', 'portal-actions');
        const edit = Portal.element('button', 'Editar', 'admin-button admin-button-secondary');
        const toggle = Portal.element('button', ad.is_active ? 'Desativar' : 'Ativar', 'admin-button admin-button-secondary');
        const remove = Portal.element('button', 'Excluir', 'admin-button admin-button-secondary');
        edit.type = toggle.type = remove.type = 'button';
        edit.addEventListener('click', () => editarPublicidade(ad));
        toggle.addEventListener('click', () => executarAcaoAds(async () => {
            const { error } = await db.from('ads').update({ is_active: !ad.is_active }).eq('id', ad.id).select('id').single();
            if (error) throw error;
            if (editingAd?.id === ad.id) adField('active').checked = !ad.is_active;
            adStatus.textContent = 'Status atualizado.';
        }));
        remove.addEventListener('click', () => executarAcaoAds(async () => {
            if (!confirm('Excluir esta publicidade?')) return;
            const { error } = await db.from('ads').delete().eq('id', ad.id).select('id').single();
            if (error) throw error;
            if (editingAd?.id === ad.id) adForm.reset();
            adStatus.textContent = 'Publicidade excluída.';
        }));
        actions.append(edit, toggle, remove);
        item.append(image, info, actions);
        list.append(item);
    }
}

async function executarAcaoAds(action) {
    if (savingAd) return;
    savingAd = adSubmit.disabled = true;
    try {
        await action();
        await carregarListaAds();
    } catch (error) {
        adStatus.textContent = 'Não foi possível concluir. ' + error.message;
    } finally {
        savingAd = adSubmit.disabled = false;
    }
}

adField('image').required = true;
adForm.addEventListener('reset', () => {
    editingAd = undefined;
    adField('image').required = true;
    adStatus.textContent = '';
});

adForm.addEventListener('submit', event => {
    event.preventDefault();
    executarAcaoAds(async () => {
        const payload = {
            position: adField('position').value,
            title: adField('title').value.trim(),
            link_url: Portal.url(adField('link').value.trim()) || '#',
            starts_on: adField('start').value || null,
            ends_on: adField('end').value || null,
            sort_order: adField('order').valueAsNumber,
            is_active: adField('active').checked,
            rotates: adField('rotates').checked
        };
        if (adField('link').value && payload.link_url === '#') throw new Error('Informe um endereço HTTP ou HTTPS.');
        if (payload.starts_on && payload.ends_on && payload.starts_on > payload.ends_on) {
            throw new Error('O encerramento deve ocorrer a partir da data de início.');
        }
        const id = editingAd?.id;
        const file = adField('image').files[0];
        let uploadedPath;
        const bucket = db.storage.from('news-images');
        if (file) {
            const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
            const extension = extensions[file.type];
            if (!extension) throw new Error('Selecione uma imagem PNG, JPG, WebP ou GIF.');
            uploadedPath = 'ads/' + crypto.randomUUID() + '.' + extension;
            adStatus.textContent = 'Enviando imagem…';
            const { error } = await bucket.upload(uploadedPath, file, { cacheControl: '31536000' });
            if (error) throw error;
            payload.image_url = bucket.getPublicUrl(uploadedPath).data.publicUrl;
        }
        const request = id ? db.from('ads').update(payload).eq('id', id) : db.from('ads').insert(payload);
        const { error } = await request.select('id').single();
        if (error) {
            // Erros SQL confirmam que a gravação falhou. Erros de rede podem ocorrer após o commit.
            if (uploadedPath && /^(22|23|42)/.test(error.code || '')) await bucket.remove([uploadedPath]);
            throw error;
        }
        adForm.reset();
        adStatus.textContent = 'Publicidade salva.';
    });
});

exigirAdminPortal(carregarListaAds);
