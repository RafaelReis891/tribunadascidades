const navigation = document.querySelector('[data-mobile-nav]');

if (navigation) {
    const toggle = navigation.querySelector('[data-menu-toggle]');
    const panel = navigation.querySelector('[data-menu-panel]');
    const smallScreen = matchMedia('(max-width: 768px)');

    function setMenu(open, restoreFocus = false) {
        navigation.classList.toggle('mobile-nav-open', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Fechar menu de navegação' : 'Abrir menu de navegação');

        if (smallScreen.matches && !open && (restoreFocus || panel.contains(document.activeElement))) {
            toggle.focus();
        }
        panel.inert = smallScreen.matches && !open;
    }

    function isOpen() {
        return toggle.getAttribute('aria-expanded') === 'true';
    }

    toggle.addEventListener('click', () => setMenu(!isOpen()));
    panel.addEventListener('click', event => {
        if (isOpen() && event.target.closest('a[href]')) setMenu(false);
    });
    document.addEventListener('click', event => {
        if (isOpen() && !panel.contains(event.target) && !toggle.contains(event.target)) setMenu(false);
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && isOpen()) {
            event.preventDefault();
            setMenu(false, true);
        }
    });

    smallScreen.addEventListener('change', () => setMenu(false));
    window.addEventListener('pageshow', event => {
        if (event.persisted) setMenu(false);
    });

    navigation.classList.add('mobile-nav-ready');
    setMenu(false);
}
