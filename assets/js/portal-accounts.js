async function iniciarContasPortal() {
    const section = document.getElementById('portal-accounts-card');
    const search = document.getElementById('portal-account-search');
    const records = document.getElementById('portal-account-records');
    const message = document.getElementById('portal-account-status');
    const pagination = document.getElementById('portal-account-pagination');
    const previous = document.getElementById('portal-account-previous');
    const next = document.getElementById('portal-account-next');
    const dialog = document.getElementById('portal-account-dialog');
    const dialogHeading = document.getElementById('portal-account-dialog-title');
    const form = document.getElementById('portal-account-form');
    const emailFields = document.getElementById('portal-account-email-fields');
    const accessFields = document.getElementById('portal-account-access-fields');
    const inviteName = document.getElementById('portal-account-invite-name');
    const note = document.getElementById('portal-account-email-note');
    const formMessage = document.getElementById('portal-account-form-status');
    const cancel = document.getElementById('portal-account-cancel');
    const submit = form.querySelector('button[type=submit]');
    const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' });
    const pageSize = 25;
    const accessLabels = { pending: 'Aguardando aprovação', active: 'Acesso liberado', suspended: 'Acesso suspenso' };
    let filters = { p_query: '', p_filter: 'all' };
    let offset = 0;
    let busy = false;
    let action;
    let account;

    async function authAction(body) {
        const { error } = await db.functions.invoke('portal-accounts', { body });
        if (!error) return;
        const details = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
        throw new Error(details?.error || 'Não foi possível acessar o serviço de contas.');
    }

    function openEditor(mode, row) {
        action = mode;
        account = row;
        form.reset();
        formMessage.textContent = '';
        const access = mode === 'access';
        emailFields.hidden = emailFields.disabled = access;
        accessFields.hidden = accessFields.disabled = !access;
        inviteName.hidden = form.elements.invite_name.disabled = mode !== 'invite';
        form.elements.email.value = row?.email || '';
        form.elements.business_name.value = row?.business_name || '';
        form.elements.status.value = row?.status || 'pending';
        form.elements.expires_at.value = row?.expires_at || '';
        dialogHeading.textContent = {
            invite: 'Convidar anunciante', edit_email: 'Editar e-mail de login', access: 'Gerenciar acesso'
        }[mode];
        note.textContent = mode === 'invite'
            ? 'O anunciante receberá um convite para definir a senha.'
            : 'A alteração é imediata e troca o endereço usado para entrar na conta.';
        submit.textContent = mode === 'invite' ? 'Enviar convite' : 'Salvar alterações';
        dialog.showModal();
    }

    function rowButton(label, callback, opensDialog = false) {
        const button = Portal.element('button', label, 'admin-button admin-button-secondary');
        button.type = 'button';
        if (opensDialog) button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', () => {
            if (!busy) callback();
        });
        return button;
    }

    function draw(row) {
        const entry = Portal.element('li');
        const isAdmin = row.role === 'admin';
        const caption = Portal.element('div', '', 'portal-record-caption');
        const heading = Portal.element('div', '', 'portal-record-heading');
        heading.append(Portal.element('strong', row.email));
        if (isAdmin) {
            entry.classList.add('portal-account-admin');
            heading.append(Portal.element('span', 'Administrador', 'portal-record-badge portal-account-admin-badge'));
        }
        caption.append(heading);
        const confirmation = row.email_confirmed_at ? 'E-mail confirmado' : 'Aguardando confirmação do e-mail';
        const access = isAdmin ? '' : accessLabels[row.status] || 'Sem perfil de anunciante';
        const created = 'Cadastro em ' + date.format(new Date(row.created_at));
        const validity = row.expires_at ? ' · Validade até ' + row.expires_at.split('-').reverse().join('/') : '';
        caption.append(Portal.element('p', [row.business_name, confirmation, access, created].filter(Boolean).join(' · ') + validity));
        entry.append(caption);
        if (isAdmin) return entry;

        const actions = Portal.element('div', '', 'portal-actions');
        actions.append(rowButton('Editar e-mail', () => openEditor('edit_email', row), true));
        if (row.client_id) actions.append(rowButton('Gerenciar acesso', () => openEditor('access', row), true));
        actions.append(rowButton('Excluir conta', () => {
            if (!confirm('Excluir a conta ' + row.email + '? Os anúncios e as vagas vinculados também serão excluídos.')) return;
            run(async () => {
                await authAction({ action: 'delete', user_id: row.user_id });
                await load();
                message.textContent = 'Conta excluída.';
            });
        }));
        entry.append(actions);
        return entry;
    }

    async function load() {
        const { data, error } = await db.rpc('portal_admin_accounts', { ...filters, p_offset: offset });
        if (error) throw new Error(error.code === 'PGRST202' ? 'Aplique a migração 013 para listar as contas.' : error.message);
        if (!data.length && offset > 0) {
            offset = Math.max(0, offset - pageSize);
            return load();
        }
        records.replaceChildren(...data.slice(0, pageSize).map(draw));
        if (!data.length) records.append(Portal.element('li', 'Nenhuma conta encontrada.'));
        const hasNext = data.length > pageSize;
        pagination.hidden = !offset && !hasNext;
        previous.disabled = offset === 0;
        next.disabled = !hasNext;
        document.getElementById('portal-account-page').textContent = 'Página ' + (offset / pageSize + 1);
    }

    async function run(operation, status = message) {
        if (busy) return;
        busy = true;
        section.setAttribute('aria-busy', 'true');
        submit.disabled = cancel.disabled = true;
        status.textContent = '';
        try { await operation(); }
        catch (error) { (dialog.open ? formMessage : message).textContent = error.message; }
        finally {
            busy = false;
            submit.disabled = cancel.disabled = false;
            section.removeAttribute('aria-busy');
        }
    }

    search.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            const previousFilters = filters;
            const previousOffset = offset;
            filters = { p_query: search.elements.query.value.trim(), p_filter: search.elements.filter.value };
            offset = 0;
            try { await load(); }
            catch (error) {
                filters = previousFilters;
                offset = previousOffset;
                throw error;
            }
        });
    });
    for (const [button, step] of [[previous, -pageSize], [next, pageSize]]) {
        button.addEventListener('click', () => run(async () => {
            const original = offset;
            offset += step;
            try { await load(); }
            catch (error) { offset = original; throw error; }
        }));
    }
    document.getElementById('portal-account-invite').addEventListener('click', () => {
        if (!busy) openEditor('invite');
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    form.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            const fields = form.elements;
            if (action === 'access') {
                const { error } = await db.rpc('portal_admin_account_access', {
                    p_user_id: account.user_id, p_business_name: fields.business_name.value.trim(),
                    p_status: fields.status.value, p_expires_at: fields.expires_at.value || null
                });
                if (error) throw error;
            } else {
                await authAction({
                    action, user_id: account?.user_id, email: fields.email.value.trim(),
                    business_name: fields.invite_name.value.trim()
                });
            }
            dialog.close();
            await load();
            message.textContent = action === 'invite' ? 'Convite enviado.' : 'Alterações salvas.';
        }, formMessage);
    });

    await run(load);
}
