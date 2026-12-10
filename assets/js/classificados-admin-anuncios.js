const ClassifiedAdminAds = (() => {
    const element = id => document.getElementById(id);
    const dialog = element('admin-ads-dialog');
    const editor = element('admin-ad-editor');
    const form = element('admin-ad-form');
    const list = element('admin-ads-list');
    const filter = element('admin-ad-filter');
    const refresh = element('admin-ads-refresh');
    const files = element('ad-images');
    const save = element('admin-ad-save');
    const editorFields = element('client-ad-fields');
    const closeEditor = [element('admin-ad-edit-close'), element('admin-ad-edit-cancel')];
    let advertiser, products, categories, entries = [], editing, photos = [], busy = false, request = 0;

    function node(tag, text, className) {
        const result = document.createElement(tag);
        if (text) result.textContent = text;
        if (className) result.className = className;
        return result;
    }

    function button(label, handler, style = 'secondary') {
        const result = node('button', label, 'btn btn-' + style);
        result.type = 'button';
        result.addEventListener('click', handler);
        return result;
    }

    function notice(id, text, type = 'info') {
        const message = element(id);
        message.className = 'classified-message ' + type;
        message.textContent = text;
    }

    function state(entry) {
        const { ad, visible } = entry;
        const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
        if (ad.status === 'draft') return ['draft', 'Rascunho'];
        if (ad.category === 'comercios' && ad.offer_ends_at && ad.offer_ends_at < today) return ['expired', 'Oferta vencida'];
        if (visible) return ['visible', 'Publicado'];
        if (advertiser.status === 'suspended') return ['hidden', 'Conta suspensa'];
        if (advertiser.expires_at && advertiser.expires_at < today) return ['expired', 'Contrato vencido e anúncio fora do ar'];
        return ['hidden', 'Fora do ar · sem vaga vigente para este anúncio'];
    }

    function imageUrls(ad) {
        return ad.image_urls?.length ? [...ad.image_urls] : ad.image_url ? [ad.image_url] : [];
    }

    function categoryLabel(ad) {
        return products.find(item => item.slug === ad.product_category)?.name || categories[ad.category] || ad.category;
    }

    function publicLink(ad) {
        const url = new URL('../classificados/index.html', location.href);
        url.searchParams.set('categoria', ad.category);
        if (ad.category === 'comercios' && ad.product_category) url.searchParams.set('produto', ad.product_category);
        url.searchParams.set('anuncio', ad.id);
        const link = node('a', 'Ver no site', 'btn btn-secondary');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener';
        return link;
    }

    function render() {
        list.replaceChildren();
        for (const entry of entries) {
            const { ad, visible } = entry;
            const [kind, label] = state(entry);
            if (filter.value !== 'all' && kind !== filter.value) continue;
            const card = node('article', '', 'admin-ad-card');
            const heading = node('div', '', 'portal-record-heading');
            const badge = node('span', label, 'portal-record-badge');
            badge.dataset.active = String(visible);
            heading.append(node('h3', ad.title), badge);
            card.append(heading, node('p', [categoryLabel(ad), ad.price, ad.city, ad.neighborhood].filter(Boolean).join(' · ')));
            const details = node('details');
            details.append(node('summary', 'Ver detalhes'));
            if (ad.description) details.append(node('p', ad.description, 'admin-ad-description'));
            const validity = ad.offer_ends_at?.split('-').reverse().join('/');
            if (validity) details.append(node('p', 'Oferta até ' + validity));
            if (ad.whatsapp) details.append(node('p', 'WhatsApp: ' + ad.whatsapp));
            if (ad.property_type) details.append(node('p', [
                ad.property_type, ad.bedrooms != null ? ad.bedrooms + ' quarto(s)' : '',
                ad.parking_spaces != null ? ad.parking_spaces + ' vaga(s) de garagem' : '',
            ].filter(Boolean).join(' · ')));
            const gallery = node('div', '', 'ad-image-preview');
            imageUrls(ad).forEach((url, index) => {
                const image = node('img');
                image.src = url;
                image.alt = 'Foto ' + (index + 1) + ' de ' + ad.title;
                image.loading = 'lazy';
                gallery.append(image);
            });
            if (gallery.childElementCount) details.append(gallery);
            card.append(details);
            const actions = node('div', '', 'admin-client-actions');
            actions.append(button('Editar', () => openEditor(ad)));
            if (visible) actions.append(publicLink(ad));
            if (ad.status === 'draft') actions.append(button('Publicar', () => changeStatus(ad, 'published')));
            else actions.append(button('Retirar do ar', () => changeStatus(ad, 'draft')));
            actions.append(button('Excluir', () => remove(ad), 'danger'));
            card.append(actions);
            list.append(card);
        }
        if (!list.childElementCount) list.append(node('p', 'Nenhum anúncio corresponde a este filtro.'));
    }

    async function load() {
        const version = ++request;
        const clientId = advertiser.id;
        const rows = [];
        while (true) {
            const { data, error } = await db.rpc('classified_admin_ads', { p_client: clientId, p_offset: rows.length });
            if (version !== request) return false;
            if (error) throw new Error(error.code === 'PGRST202' ? 'Aplique a migração 019 para gerenciar anúncios.' : error.message);
            rows.push(...data);
            if (data.length < 200) break;
        }
        entries = rows;
        render();
        return true;
    }

    async function run(operation, messageId = 'admin-ads-message') {
        if (busy) return;
        busy = true;
        refresh.disabled = filter.disabled = save.disabled = true;
        editorFields.disabled = true;
        closeEditor.forEach(control => { control.disabled = true; });
        notice(messageId, 'Aguarde…');
        try { await operation(); }
        catch (error) { notice(messageId, error.message, 'error'); }
        finally {
            busy = false;
            refresh.disabled = filter.disabled = save.disabled = false;
            editorFields.disabled = false;
            closeEditor.forEach(control => { control.disabled = false; });
        }
    }

    async function persist(ad, changes) {
        const { error } = await db.rpc('classified_admin_save_ad', {
            p_client: advertiser.id, p_ad: ad.id, p_updated_at: ad.updated_at, p_changes: changes,
        });
        if (error) throw error;
    }

    function changeStatus(ad, status) {
        run(async () => {
            await persist(ad, { status });
            await load();
            notice('admin-ads-message', status === 'draft' ? 'Anúncio retirado do ar.' : 'Anúncio publicado.', 'success');
        });
    }

    function remove(ad) {
        if (busy || !confirm('Excluir definitivamente o anúncio “' + ad.title + '”?')) return;
        run(async () => {
            const { data, error } = await db.from('classified_ads').delete()
                .eq('id', ad.id).eq('client_id', advertiser.id).eq('updated_at', ad.updated_at).select('id').maybeSingle();
            if (error || !data) throw new Error(error?.message || 'O anúncio mudou ou já foi removido. Atualize a lista.');
            await load();
            notice('admin-ads-message', 'Anúncio excluído.', 'success');
        });
    }

    function categoryFields(productSlug) {
        const slot = element('ad-category').value;
        const dedicated = products.find(item => item.slot_key === slot);
        const commerce = slot === 'comercios' || Boolean(dedicated);
        const select = element('ad-product-category');
        const selected = dedicated?.slug || productSlug || '';
        element('property-details').hidden = slot !== 'imoveis';
        element('commerce-product-details').hidden = !commerce;
        select.disabled = !commerce || Boolean(dedicated);
        select.replaceChildren(new Option('Selecione', ''), ...products
            .filter(item => item.is_active || item.slug === selected)
            .map(item => new Option(item.name, item.slug)));
        if (selected && ![...select.options].some(option => option.value === selected)) select.add(new Option(selected, selected));
        select.value = selected;
    }

    function previewPhotos() {
        const preview = element('ad-image-preview');
        preview.replaceChildren();
        photos.forEach((url, index) => {
            const thumb = node('div', '', 'ad-image-thumb');
            const image = node('img');
            image.src = url;
            image.alt = 'Foto atual ' + (index + 1);
            thumb.append(image, button('Remover', () => {
                if (busy) return;
                photos.splice(index, 1);
                previewPhotos();
            }));
            preview.append(thumb);
        });
        files.setCustomValidity(photos.length + files.files.length > 6 ? 'O limite é de seis fotos.' : '');
    }

    function openEditor(ad) {
        if (busy) return;
        editing = ad;
        form.reset();
        const current = ad.commerce_slot_key || ad.category;
        const dedicated = products.filter(item => item.managed && (item.is_active || item.slot_key === current));
        const options = new Map([...Object.entries(categories), ...dedicated.map(item => [item.slot_key, item.name])]);
        if (!options.has(current)) options.set(current, current);
        const select = element('ad-category');
        select.replaceChildren(...[...options].map(([value, label]) => new Option(label, value)));
        select.value = current;
        categoryFields(ad.product_category);
        const values = {
            title: ad.title, description: ad.description, price: ad.price_amount, city: ad.city, neighborhood: ad.neighborhood,
            'original-price': ad.original_price, 'offer-ends': ad.offer_ends_at, 'property-type': ad.property_type,
            bedrooms: ad.bedrooms, parking: ad.parking_spaces, whatsapp: ad.whatsapp, status: ad.status,
        };
        for (const [key, value] of Object.entries(values)) element('ad-' + key).value = value ?? '';
        photos = imageUrls(ad);
        previewPhotos();
        notice('admin-ad-save-message', '');
        editor.showModal();
    }

    async function uploadPhotos() {
        const imageUrls = [...photos];
        if (!files.files.length) return imageUrls;
        const { data } = await db.auth.getSession();
        if (!data.session) throw new Error('Entre novamente para enviar fotos.');
        const storage = db.storage.from('classified-images');
        const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
        for (const file of files.files) {
            if (!extensions[file.type] || file.size > 8 * 1024 * 1024) throw new Error('Use fotos PNG, JPEG ou WebP de até 8 MB.');
        }
        for (const file of files.files) {
            const path = 'classifieds/' + data.session.user.id + '/foto-' + crypto.randomUUID() + '.' + extensions[file.type];
            const { error } = await storage.upload(path, file, { contentType: file.type });
            if (error) throw error;
            imageUrls.push(storage.getPublicUrl(path).data.publicUrl);
        }
        return imageUrls;
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            const value = name => element('ad-' + name).value.trim();
            const number = name => value(name) === '' ? null : Number(value(name));
            const slot = value('category');
            const dedicated = products.find(item => item.slot_key === slot);
            const category = dedicated ? 'comercios' : slot;
            const commerce = category === 'comercios', property = category === 'imoveis';
            const price = number('price');
            if (!value('title')) throw new Error('Informe o título do anúncio.');
            const images = await uploadPhotos();
            await persist(editing, {
                category, commerce_slot_key: dedicated?.slot_key || null, product_category: commerce ? value('product-category') : '',
                title: value('title'), description: value('description'),
                price: price === null ? (editing.price_amount == null ? editing.price : '') :
                    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price),
                price_amount: price, original_price: commerce ? number('original-price') : null,
                offer_ends_at: commerce ? value('offer-ends') || null : null,
                city: value('city'), neighborhood: value('neighborhood'),
                location: [value('neighborhood'), value('city')].filter(Boolean).join(' • ') || editing.location,
                property_type: property ? value('property-type') : '',
                bedrooms: property ? number('bedrooms') : null, parking_spaces: property ? number('parking') : null,
                whatsapp: value('whatsapp'), image_url: images[0] || '', image_urls: images, status: value('status'),
            });
            editor.close();
            try {
                await load();
                notice('admin-ads-message', 'Anúncio salvo.', 'success');
            } catch (error) {
                notice('admin-ads-message', 'Anúncio salvo. Atualize a lista para ver a alteração.', 'info');
            }
        }, 'admin-ad-save-message');
    });
    filter.addEventListener('change', render);
    refresh.addEventListener('click', () => run(async () => { if (await load()) notice('admin-ads-message', ''); }));
    files.addEventListener('change', previewPhotos);
    element('ad-category').addEventListener('change', () => categoryFields(element('ad-product-category').value));
    closeEditor.forEach(control => control.addEventListener('click', () => editor.close()));
    editor.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.querySelector('form').addEventListener('submit', event => { if (busy) event.preventDefault(); });

    return {
        open(client, catalogue, labels) {
            if (busy || dialog.open) return;
            advertiser = client;
            products = catalogue;
            categories = labels;
            entries = [];
            list.replaceChildren();
            filter.value = 'all';
            element('admin-ads-title').textContent = 'Anúncios de ' + client.business_name;
            dialog.showModal();
            run(async () => { if (await load()) notice('admin-ads-message', ''); });
        },
    };
})();
