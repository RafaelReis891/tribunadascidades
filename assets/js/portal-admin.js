function iniciarSecoesConfiguracao() {
    const nav = document.querySelector('.portal-config-nav');
    const sections = new Map(Array.from(nav.querySelectorAll('a'), link => {
        const hash = link.getAttribute('href');
        return [hash, { link, panel: document.getElementById(hash.slice(1)) }];
    }));
    const defaultSection = sections.values().next().value;

    function showSection(moveFocus = false) {
        const active = sections.get(location.hash) || defaultSection;
        for (const section of sections.values()) {
            section.panel.hidden = section !== active;
            if (section === active) section.link.setAttribute('aria-current', 'location');
            else section.link.removeAttribute('aria-current');
        }
        if (moveFocus) {
            const heading = active.panel.querySelector('h2');
            heading.tabIndex = -1;
            heading.focus();
        }
    }

    nav.addEventListener('click', event => {
        const link = event.target.closest('a');
        if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (location.hash !== link.hash) history.pushState(null, '', link.hash);
        showSection(true);
    });
    window.addEventListener('hashchange', () => showSection());
    showSection();
}

function portalFormValues(form) {
    return Object.fromEntries(Array.from(form.elements).filter(field => field.name).map(field => {
        if (field.type === 'checkbox') return [field.name, field.checked];
        if (field.type === 'number') return [field.name, field.value === '' ? null : field.valueAsNumber];
        return [field.name, field.value.trim()];
    }));
}

function portalFillForm(form, row) {
    Array.from(form.elements).filter(field => field.name).forEach(field => {
        if (field.type === 'checkbox') field.checked = Boolean(row[field.name]);
        else field.value = row[field.name] ?? '';
    });
}

function coordenadaPortal(value, limit, label) {
    const normalized = String(value).replace(',', '.');
    const number = Number(normalized);
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized) || Math.abs(number) > limit) {
        throw new Error(label + ' inválida. Informe um número entre -' + limit + ' e ' + limit + '.');
    }
    return Number(number.toFixed(4));
}

async function iniciarConfiguracoes() {
    const form = document.getElementById('portal-settings');
    const message = form.querySelector('[role=status]');
    const submit = form.querySelector('button[type=submit], button:not([type])');
    submit.disabled = true;
    const { data, error } = await db.from('portal_settings').select('*').eq('id', 1).single();
    if (error) {
        message.textContent = error.message;
        return;
    }
    portalFillForm(form, data);
    submit.disabled = false;
    document.getElementById('use-mogi-mirim')?.addEventListener('click', () => {
        form.elements.weather_city.value = 'Mogi Mirim, SP';
        form.elements.weather_lat.value = '-22,43';
        form.elements.weather_lon.value = '-46,96';
        message.textContent = 'Coordenadas preenchidas. Clique em Salvar configurações para aplicar.';
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = true;
        try {
            const values = portalFormValues(form);
            for (const [key, network] of Object.entries(Portal.socials)) {
                const field = key + '_url';
                if (values[field] && !Portal.url(values[field], network.domains)) throw new Error('Informe um link oficial do ' + network.label + '.');
            }
            const phone = values.whatsapp.replace(/\D/g, '');
            if (values.whatsapp && !/^[1-9]\d{7,14}$/.test(phone)) {
                throw new Error('Informe o WhatsApp com código do país, DDD e número.');
            }
            values.whatsapp = phone;
            values.analytics_id = values.analytics_id.toUpperCase();
            if ((values.analytics_enabled || values.analytics_id) && !/^G-[A-Z0-9]+$/.test(values.analytics_id)) {
                throw new Error('Informe o código do GA4 que começa com G- ou deixe o campo vazio e desmarque o Analytics.');
            }
            if (values.weather_city) {
                if ([values.weather_lat, values.weather_lon].some(value => value === '' || value == null)) {
                    throw new Error('Informe a latitude e a longitude da cidade.');
                }
                values.weather_lat = coordenadaPortal(values.weather_lat, 90, 'Latitude');
                values.weather_lon = coordenadaPortal(values.weather_lon, 180, 'Longitude');
            } else {
                values.weather_lat = values.weather_lon = null;
            }
            const { error } = await db.from('portal_settings').update(values).eq('id', 1).select('id').single();
            if (error) throw error;
            portalFillForm(form, values);
            message.textContent = 'Configurações salvas.';
        } catch (error) { message.textContent = error.message; }
        finally { submit.disabled = false; }
    });
}

function iniciarColecao({ formId, listId, table, label, transform, forEdit,
    sort = 'sort_order', group, isActive = row => row.is_active, describe = () => '',
    usedMessage = 'Este registro está em uso. Você pode desativá-lo.',
    duplicateMessage, permissionMessage, missingColumnMessage, beforeReload, onChange, refreshOn }) {
    const form = document.getElementById(formId);
    const list = document.getElementById(listId);
    const message = form.querySelector('[role=status]');
    const submit = form.querySelector('button');
    let selectedId;
    let busy = false;

    async function run(action) {
        if (busy) return;
        busy = submit.disabled = true;
        try { await action(); }
        catch (error) {
            message.textContent = ({
                '23503': usedMessage,
                '23505': duplicateMessage,
                '42501': permissionMessage,
                'PGRST116': permissionMessage,
                'PGRST204': missingColumnMessage,
            })[error.code] || error.message;
        } finally { busy = submit.disabled = false; }
    }

    async function reload() {
        await beforeReload?.();
        const { data, error } = await db.from(table).select('*').order(sort).order(label);
        if (error) throw error;
        list.replaceChildren();
        if (!data.length) {
            list.append(Portal.element(group ? 'p' : 'li', 'Nenhum registro cadastrado.'));
            return;
        }
        const groupLists = new Map();
        const groupKey = row => Object.hasOwn(group.labels, row[group.field]) ? row[group.field] : '';
        if (group) {
            const present = new Set(data.map(groupKey));
            for (const [key, title] of [...Object.entries(group.labels), ['', 'Sem menu definido']]) {
                if (!present.has(key)) continue;
                const section = Portal.element('section', '', 'portal-category-group');
                const heading = Portal.element('h4', title, 'portal-category-group-title');
                const records = Portal.element('ul', '', 'portal-records');
                section.append(heading, records);
                list.append(section);
                groupLists.set(key, records);
            }
        }
        for (const row of data) {
            const active = isActive(row);
            const item = Portal.element('li');
            const caption = Portal.element('div', '', 'portal-record-caption');
            const heading = Portal.element('div', '', 'portal-record-heading');
            const status = Portal.element('span', active ? 'Ativo' : 'Inativo', 'portal-record-badge');
            status.dataset.active = String(Boolean(active));
            heading.append(Portal.element('strong', row[label]), status);
            if (row.is_featured) heading.append(Portal.element('span', 'Destaque', 'portal-record-badge portal-record-featured'));
            caption.append(heading);
            const description = describe(row);
            if (description) caption.append(Portal.element('p', description));
            const actions = Portal.element('div', '', 'portal-actions');
            const edit = Portal.element('button', 'Editar', 'admin-button admin-button-secondary');
            const remove = Portal.element('button', 'Excluir', 'admin-button admin-button-secondary');
            edit.type = remove.type = 'button';
            edit.addEventListener('click', () => {
                if (busy) return;
                selectedId = row.id;
                portalFillForm(form, forEdit ? forEdit(row) : row);
                message.textContent = 'Editando ' + row[label];
                form.querySelector('input').focus();
            });
            remove.addEventListener('click', () => run(async () => {
                if (!confirm('Excluir “' + row[label] + '”?')) return;
                const { error } = await db.from(table).delete().eq('id', row.id).select('id').single();
                if (error) throw error;
                if (selectedId === row.id) form.reset();
                message.textContent = 'Registro excluído.';
                onChange?.();
                await reload();
            }));
            actions.append(edit, remove);
            item.append(caption, actions);
            const target = group ? groupLists.get(groupKey(row)) : list;
            target.append(item);
        }
    }

    form.addEventListener('reset', () => { selectedId = undefined; message.textContent = ''; });
    form.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            const values = portalFormValues(form);
            const payload = transform ? transform(values) : values;
            const request = selectedId ? db.from(table).update(payload).eq('id', selectedId) : db.from(table).insert(payload);
            const { error } = await request.select('id').single();
            if (error) throw error;
            form.reset();
            message.textContent = 'Registro salvo.';
            onChange?.();
            await reload();
        });
    });
    if (refreshOn) document.addEventListener(refreshOn, () => run(reload));
    return run(reload);
}

function precoEmCentavos(value) {
    const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value);
    if (!match) throw new Error('Informe um preço em reais, como 10,00.');
    const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
    if (cents < 500 || cents > 1000000) throw new Error('O preço deve ficar entre R$ 5,00 e R$ 10.000,00.');
    return cents;
}

async function iniciarPlanosRenovacao() {
    const names = { 1: 'Mensal', 3: 'Trimestral', 6: 'Semestral', 12: 'Anual' };
    const list = document.getElementById('renewal-admin-plans');
    const message = document.getElementById('renewal-admin-status');
    const { data, error } = await db.from('classified_account_plans').select('months,unit_cents,active').order('months');
    if (error) {
        message.textContent = 'Não foi possível consultar os períodos. Confira se a migração 011 foi aplicada.';
        return;
    }
    for (const plan of data) {
        const row = Portal.element('li');
        const form = Portal.element('form');
        const fields = Portal.element('div', '', 'portal-fields');
        const heading = Portal.element('h3', names[plan.months]);
        const priceLabel = Portal.element('label', 'Preço total (R$)', 'admin-field');
        const priceInput = Portal.element('input');
        priceInput.inputMode = 'decimal';
        priceInput.maxLength = 12;
        priceInput.value = plan.unit_cents == null ? '' : (plan.unit_cents / 100).toFixed(2).replace('.', ',');
        priceLabel.append(priceInput);
        const activeLabel = Portal.element('label', '', 'portal-config-check');
        const active = Portal.element('input');
        active.type = 'checkbox';
        active.checked = plan.active;
        activeLabel.append(active, ' Disponível para renovação');
        const button = Portal.element('button', 'Salvar', 'admin-button admin-button-primary');
        button.type = 'submit';
        button.setAttribute('aria-label', 'Salvar plano ' + names[plan.months]);
        fields.append(priceLabel);
        form.append(heading, fields, activeLabel, button);
        row.append(form);
        list.append(row);
        form.addEventListener('submit', async event => {
            event.preventDefault();
            button.disabled = true;
            try {
                const value = priceInput.value.trim();
                const cents = value || active.checked ? precoEmCentavos(value) : null;
                const result = await db.from('classified_account_plans').update({
                    unit_cents: cents, active: active.checked,
                }).eq('months', plan.months).select('months').single();
                if (result.error) throw new Error('Não foi possível salvar o plano.');
                message.textContent = 'Plano ' + names[plan.months].toLowerCase() + ' salvo.';
            } catch (error) {
                message.textContent = error.message;
            } finally {
                button.disabled = false;
            }
        });
    }
}

const planPrice = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const planCategory = document.querySelector('#portal-plans [name="category"]');
const planCategories = Object.fromEntries(Array.from(planCategory.options)
    .filter(option => option.value).map(option => [option.value, option.textContent]));
const categoryMenus = Object.fromEntries(Array.from(document.querySelectorAll('#portal-categories select option'))
    .filter(option => option.value).map(option => [option.value, option.textContent]));

iniciarSecoesConfiguracao();
exigirAdminPortal(() => Promise.all([
    iniciarContasPortal(),
    iniciarPlanosRenovacao(),
    iniciarColecao({
        formId: 'portal-plans', listId: 'plan-records', table: 'classified_shop_products', label: 'name',
        sort: 'category',
        refreshOn: 'commerce-category-changed',
        beforeReload: async () => {
            const categories = await CommerceCatalog.get(true);
            const selected = planCategory.value;
            planCategory.querySelectorAll('[data-commerce-option]').forEach(option => option.remove());
            for (const category of categories.filter(item => item.managed)) {
                const label = category.name + (category.is_active ? '' : ' (desativada)');
                const option = new Option(label, category.slot_key);
                option.dataset.commerceOption = '';
                planCategories[category.slot_key] = label;
                planCategory.add(option);
            }
            planCategory.value = selected;
        },
        isActive: row => row.active,
        describe: row => (planCategories[row.category] || row.category) + ' · ' + row.duration_days + ' dias · ' +
            (row.unit_cents == null ? 'Preço a definir' : planPrice.format(row.unit_cents / 100) + ' por vaga'),
        transform: ({ price_brl, ...values }) => {
            if (!values.name) throw new Error('Informe o nome do plano.');
            return { ...values, unit_cents: price_brl || values.active ? precoEmCentavos(price_brl) : null };
        },
        forEdit: row => ({ ...row, price_brl: row.unit_cents == null ? '' : (row.unit_cents / 100).toFixed(2).replace('.', ',') }),
        usedMessage: 'O plano está vinculado a compras. Desmarque “Disponível para compra” e salve para retirá-lo da loja.',
        duplicateMessage: 'Já existe um plano para essa categoria com a mesma validade.',
        permissionMessage: 'Não foi possível alterar o plano. Confira a permissão de administrador e se a migração 010 foi aplicada.',
    }),
    iniciarConfiguracoes(),
    iniciarColecao({
        formId: 'portal-categories', listId: 'category-records', table: 'portal_categories', label: 'name',
        group: { field: 'menu_group', labels: categoryMenus },
        onChange: () => document.dispatchEvent(new Event('commerce-category-changed')),
        describe: row => 'Ordem ' + row.sort_order + (row.classified_section
            ? ' · Seção principal dos classificados' : ' · Slug: ' + row.slug),
        usedMessage: 'Esta categoria está vinculada a matérias. Você pode desativá-la.',
        missingColumnMessage: 'Aplique a migração 012 no Supabase para salvar a categoria com o menu escolhido.',
    }),
    iniciarColecao({
        formId: 'portal-videos', listId: 'video-records', table: 'portal_videos', label: 'title',
        describe: row => 'Ordem: ' + row.sort_order,
        transform: ({ youtube_url, ...values }) => {
            const youtube_id = Portal.youtubeId(youtube_url);
            if (!youtube_id) throw new Error('Informe um link válido de vídeo do YouTube.');
            return { ...values, youtube_id };
        },
        forEdit: row => ({ ...row, youtube_url: 'https://www.youtube.com/watch?v=' + row.youtube_id })
    })
]));
