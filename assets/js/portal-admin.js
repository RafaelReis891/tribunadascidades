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

function iniciarColecao({ formId, listId, table, label, transform, forEdit }) {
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
            message.textContent = error.code === '23503'
                ? 'Esta categoria está vinculada a matérias. Você pode desativá-la.' : error.message;
        } finally { busy = submit.disabled = false; }
    }

    async function reload() {
        const { data, error } = await db.from(table).select('*').order('sort_order').order(label);
        if (error) throw error;
        list.replaceChildren();
        for (const row of data) {
            const status = (row.is_active ? 'Ativo' : 'Inativo') + (row.is_featured ? ' · Destaque' : '');
            const item = Portal.element('li');
            const caption = Portal.element('span', row[label] + (row.slug ? ' · ' + row.slug : '') + ' · ' + status);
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
                await reload();
            }));
            actions.append(edit, remove);
            item.append(caption, actions);
            list.append(item);
        }
        if (!data.length) list.append(Portal.element('li', 'Nenhum registro cadastrado.'));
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
            await reload();
        });
    });
    return run(reload);
}

exigirAdminPortal(() => Promise.all([
    iniciarConfiguracoes(),
    iniciarColecao({ formId: 'portal-categories', listId: 'category-records', table: 'portal_categories', label: 'name' }),
    iniciarColecao({
        formId: 'portal-videos', listId: 'video-records', table: 'portal_videos', label: 'title',
        transform: ({ youtube_url, ...values }) => {
            const youtube_id = Portal.youtubeId(youtube_url);
            if (!youtube_id) throw new Error('Informe um link válido de vídeo do YouTube.');
            return { ...values, youtube_id };
        },
        forEdit: row => ({ ...row, youtube_url: 'https://www.youtube.com/watch?v=' + row.youtube_id })
    })
]));
