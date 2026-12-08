const navigation = document.querySelector('[data-mobile-nav]');

if (navigation) {
    const toggle = navigation.querySelector('[data-menu-toggle]');
    const panel = navigation.querySelector('[data-menu-panel]');
    const smallScreen = matchMedia('(max-width: 768px)');
    const canHover = matchMedia('(any-hover: hover)');
    const groups = Array.from(panel.querySelectorAll('[data-nav-group]'));
    let hoverGroup;

    function closeGroups(except) {
        groups.forEach(group => {
            if (group !== except) group.open = false;
        });
        if (hoverGroup !== except) hoverGroup = undefined;
    }

    function setMenu(open, restoreFocus = false) {
        navigation.classList.toggle('mobile-nav-open', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Fechar menu de navegação' : 'Abrir menu de navegação');

        if (smallScreen.matches && !open && (restoreFocus || panel.contains(document.activeElement))) {
            toggle.focus();
        }
        panel.inert = smallScreen.matches && !open;
        if (!open) closeGroups();
    }

    function isOpen() {
        return toggle.getAttribute('aria-expanded') === 'true';
    }

    for (const group of groups) {
        const summary = group.querySelector('summary');

        summary.addEventListener('click', event => {
            if (hoverGroup === group) {
                event.preventDefault();
                hoverGroup = undefined;
            } else if (!group.open) {
                closeGroups(group);
            }
        });

        group.addEventListener('pointerenter', event => {
            if (smallScreen.matches || !canHover.matches || event.pointerType !== 'mouse' || group.open) return;
            if (groups.some(other => other !== group && other.open && other.contains(document.activeElement))) return;
            closeGroups(group);
            group.open = true;
            hoverGroup = group;
        });

        group.addEventListener('pointerleave', () => {
            if (hoverGroup === group && !group.contains(document.activeElement)) closeGroups();
        });

        group.addEventListener('focusout', event => {
            if (group.open && event.relatedTarget && !group.contains(event.relatedTarget)) closeGroups();
        });
    }

    toggle.addEventListener('click', () => setMenu(!isOpen()));
    panel.addEventListener('click', event => {
        if (isOpen() && event.target.closest('a[href]')) setMenu(false);
    });
    document.addEventListener('click', event => {
        if (!groups.some(group => group.contains(event.target))) closeGroups();
        if (isOpen() && !panel.contains(event.target) && !toggle.contains(event.target)) setMenu(false);
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const openGroup = groups.find(group => group.open);
        if (openGroup) {
            event.preventDefault();
            if (openGroup.contains(document.activeElement)) openGroup.querySelector('summary').focus();
            closeGroups();
        } else if (isOpen()) {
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
