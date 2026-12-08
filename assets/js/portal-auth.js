async function exigirAdminPortal(onAuthorized) {
    const dashboard = document.querySelector('main');
    dashboard.hidden = true;
    const area = Portal.element('section', '', 'admin-surface portal-login');
    const form = Portal.element('form');
    const email = Portal.element('input');
    email.type = 'email';
    email.autocomplete = 'username';
    email.required = true;
    const password = Portal.element('input');
    password.type = 'password';
    password.autocomplete = 'current-password';
    password.required = true;
    const submit = Portal.element('button', 'Entrar', 'admin-button admin-button-primary');
    const message = Portal.element('p');
    message.setAttribute('role', 'status');
    const emailLabel = Portal.element('label', 'E-mail', 'admin-field');
    const passwordLabel = Portal.element('label', 'Senha', 'admin-field');
    emailLabel.append(email);
    passwordLabel.append(password);
    form.append(emailLabel, passwordLabel, submit, message);
    area.append(Portal.element('h2', 'Acesso administrativo'), form);
    dashboard.before(area);
    const logout = Portal.element('button', 'Sair da conta', 'portal-logout');
    logout.type = 'button';
    logout.hidden = true;
    document.querySelector('.admin-topbar nav').append(logout);
    logout.addEventListener('click', async () => {
        const { error } = await db.auth.signOut({ scope: 'local' });
        if (error) alert(error.message);
        else location.reload();
    });

    async function open() {
        const { data } = await db.auth.getSession();
        if (!data.session) return;
        const { data: allowed, error } = await db.rpc('classified_is_admin');
        if (error || !allowed) {
            message.textContent = error ? 'Não foi possível verificar o acesso: ' + error.message : 'Esta conta não tem acesso administrativo.';
            return;
        }
        area.hidden = true;
        dashboard.hidden = false;
        logout.hidden = false;
        await onAuthorized();
    }

    form.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = true;
        try {
            const { error } = await db.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
            if (error) throw error;
            password.value = '';
            await open();
        } catch (error) {
            message.textContent = error.message;
        } finally {
            submit.disabled = false;
        }
    });
    await open();
}
