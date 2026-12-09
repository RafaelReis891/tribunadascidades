const shopElement = id => document.getElementById(id);
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const shopDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const statusLabels = {
    pending: 'Aguardando Pix', processing: 'Em processamento', paid: 'Pago',
    overdue: 'Cobrança vencida', canceled: 'Cancelado', refunded: 'Estornado', review: 'Em revisão',
};
const checkoutForm = shopElement('shop-checkout');
const resumeForm = shopElement('shop-resume');
const cart = new Map();
let products = [];
let checkoutKey;
let renewing;
let userId;
let selectedOrder;
let busy = false;
let historyVersion = 0;
let historyLimit = 10;

function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function action(label, handler, style = 'secondary') {
    const button = node('button', label, 'btn btn-' + style);
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
}

function price(cents) { return money.format(cents / 100); }

function formatShopDate(value) {
    const timestamp = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(value)
        ? value.replace(' ', 'T') + '-03:00' : value;
    const date = new Date(timestamp);
    return value && Number.isFinite(date.getTime()) ? shopDate.format(date) : '';
}

function notice(text, type = '') {
    const message = shopElement('shop-status');
    message.className = 'classified-message ' + type;
    message.textContent = text;
}

function saveCart() {
    try {
        sessionStorage.setItem('tribuna-shop-' + userId,
            JSON.stringify({ checkoutKey, renewing, items: [...cart] }));
    } catch { /* Compras podem continuar sem armazenamento local. */ }
}

function restoreCart() {
    try {
        const stored = JSON.parse(sessionStorage.getItem('tribuna-shop-' + userId));
        if (!stored) return;
        for (const [id, quantity] of stored.items) {
            if (products.some(product => product.id === id) && Number.isInteger(quantity) && quantity > 0 && quantity <= 50) {
                cart.set(id, quantity);
            }
        }
        if (cart.size === stored.items.length) {
            checkoutKey = stored.checkoutKey;
            renewing = stored.renewing;
        }
    } catch { /* Carrinho vazio. */ }
}

function changeCart(product, quantity) {
    if (busy || renewing) return;
    if (quantity > 0) cart.set(product.id, Math.min(quantity, 50));
    else cart.delete(product.id);
    checkoutKey = undefined;
    saveCart();
    renderCart();
}

function renderProducts() {
    const list = shopElement('shop-products');
    list.replaceChildren();
    if (!products.length) list.append(node('p', 'Nenhum plano está disponível no momento.'));
    const groups = [
        { name: 'Imóveis', categories: ['imoveis'] },
        { name: 'Veículos', categories: ['carros-eletricos', 'motos-eletricas'] },
        { name: 'Comércios', categories: ['comercios'] },
    ];
    for (const { name, categories } of groups) {
        const plans = categories.flatMap(category => products.filter(product => product.category === category)
            .sort((a, b) => a.duration_days - b.duration_days || a.name.localeCompare(b.name, 'pt-BR')));
        if (!plans.length) continue;

        const group = node('section', '', 'shop-product-group');
        group.append(node('h4', name));
        for (const product of plans) {
            const row = node('article', '', 'shop-product');
            const details = node('div');
            const label = product.name.startsWith(name + ' · ') ? product.name.slice(name.length + 3) : product.name;
            if (label !== name) details.append(node('h5', label));
            details.append(node('p', product.duration_days + ' dias por vaga'), node('strong', price(product.unit_cents)));
            const add = action('Adicionar', () => changeCart(product, (cart.get(product.id) || 0) + 1));
            add.setAttribute('aria-label', 'Adicionar ' + product.name + ', ' + product.duration_days + ' dias');
            row.append(details, add);
            group.append(row);
        }
        list.append(group);
    }
}

function renderCart() {
    const list = shopElement('shop-cart');
    list.replaceChildren();
    if (!cart.size) list.append(node('li', 'Seu carrinho está vazio.'));
    let total = 0;
    for (const [id, quantity] of cart) {
        const product = products.find(item => item.id === id);
        if (!product) continue;
        const row = node('li', '', 'shop-cart-row');
        const info = node('div');
        info.append(node('strong', product.name), node('p', quantity + ' × ' + price(product.unit_cents)));
        const controls = node('div', '', 'shop-actions');
        if (!renewing) {
            const minus = action('−', () => changeCart(product, quantity - 1));
            const plus = action('+', () => changeCart(product, quantity + 1));
            minus.setAttribute('aria-label', 'Reduzir quantidade de ' + product.name);
            plus.setAttribute('aria-label', 'Aumentar quantidade de ' + product.name);
            plus.disabled = quantity >= 50;
            controls.append(minus, plus);
        }
        row.append(info, controls);
        total += product.unit_cents * quantity;
        list.append(row);
    }
    const renewNote = shopElement('shop-renew-note');
    renewNote.replaceChildren();
    if (renewing) {
        renewNote.append(node('span', 'Renovação dos mesmos planos, pelos valores atuais. '),
            action('Cancelar renovação', () => {
                if (busy) return;
                cart.clear();
                renewing = checkoutKey = undefined;
                saveCart();
                renderCart();
            }));
    }
    shopElement('shop-total').textContent = price(total);
    checkoutForm.querySelector('button').disabled = !cart.size || busy;
    for (const button of shopElement('shop-products').querySelectorAll('button')) button.disabled = Boolean(renewing) || busy;
}

async function shopRequest(body) {
    const result = await db.functions.invoke('classified-shop', { body });
    if (!result.error) return result.data;
    const details = result.error.context instanceof Response ? await result.error.context.json().catch(() => null) : null;
    throw Object.assign(new Error(details?.error || 'Não foi possível acessar o Pix. Tente atualizar o ticket.'), {
        orderId: details?.orderId,
    });
}

function drawPayment(order) {
    const same = selectedOrder?.orderId === order.orderId;
    selectedOrder = order;
    const panel = shopElement('shop-payment');
    panel.hidden = false;
    const text = [statusLabels[order.status] || order.status, price(order.totalCents)];
    if (order.environment === 'sandbox') text.push('Ambiente de testes');
    if (order.waiting) text.push('O código Pix ainda não está disponível.');
    shopElement('shop-payment-status').textContent = text.join(' · ');
    const pix = order.status === 'pending' && order.pix?.payload ? order.pix : null;
    shopElement('shop-pix').hidden = !pix;
    shopElement('shop-pix-code').value = pix?.payload || '';
    const image = shopElement('shop-qr');
    image.hidden = !pix?.encodedImage || !/^[A-Za-z0-9+/=]+$/.test(pix.encodedImage);
    if (image.hidden) image.removeAttribute('src');
    else image.src = 'data:image/png;base64,' + pix.encodedImage;
    const expires = formatShopDate(pix?.expirationDate);
    shopElement('shop-pix-expiry').textContent = expires ? 'Expira em ' + expires : '';
    shopElement('shop-publish').hidden = order.status !== 'paid';
    resumeForm.hidden = !order.waiting;
    if (!same) panel.focus();
}

async function requestPayment(body) {
    if (busy) return;
    busy = true;
    const paymentMessage = shopElement('shop-payment-message');
    paymentMessage.textContent = body.action === 'checkout' ? '' : 'Consultando pagamento…';
    checkoutForm.querySelector('button').disabled = true;
    resumeForm.querySelector('button').disabled = true;
    shopElement('shop-check-status').disabled = true;
    try {
        const result = await shopRequest(body);
        if (body.action === 'checkout') {
            cart.clear();
            checkoutKey = renewing = undefined;
            checkoutForm.reset();
            saveCart();
        }
        resumeForm.reset();
        drawPayment(result);
        paymentMessage.textContent = '';
        notice('');
    } catch (error) {
        if (body.action === 'checkout') notice(error.message, 'error');
        else paymentMessage.textContent = error.message;
    } finally {
        busy = false;
        resumeForm.querySelector('button').disabled = false;
        shopElement('shop-check-status').disabled = false;
        renderCart();
    }
    await refreshHistory();
}

checkoutForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!cart.size || busy) return;
    if (!checkoutKey) checkoutKey = crypto.randomUUID();
    saveCart();
    notice('Gerando Pix…', 'info');
    requestPayment({
        action: 'checkout', key: checkoutKey, renewOrder: renewing || null,
        document: shopElement('shop-document').value,
        items: [...cart].map(([productId, quantity]) => ({ productId, quantity })),
    });
});

shopElement('shop-check-status').addEventListener('click', () => {
    if (selectedOrder) requestPayment({ action: 'status', orderId: selectedOrder.orderId });
});
resumeForm.addEventListener('submit', event => {
    event.preventDefault();
    if (selectedOrder) requestPayment({ action: 'resume', orderId: selectedOrder.orderId,
        document: shopElement('shop-resume-document').value });
});

shopElement('shop-copy').addEventListener('click', async () => {
    const field = shopElement('shop-pix-code');
    try {
        await navigator.clipboard.writeText(field.value);
        shopElement('shop-payment-message').textContent = 'Código Pix copiado.';
    } catch {
        field.focus();
        field.select();
        shopElement('shop-payment-message').textContent = 'Selecione e copie o código manualmente.';
    }
});

function renewOrder(order) {
    if (busy) return;
    const items = order.classified_shop_items || [];
    if (!items.length || items.some(item => !products.some(product => product.id === item.product_id))) {
        notice('Um dos planos deste pedido saiu do catálogo. Escolha um plano disponível.', 'info');
        return;
    }
    if (cart.size && !confirm('Substituir os itens do carrinho pelos planos deste pedido?')) return;
    cart.clear();
    for (const item of items) cart.set(item.product_id, item.quantity);
    renewing = order.id;
    checkoutKey = undefined;
    saveCart();
    renderCart();
    shopElement('shop-document').focus();
}

function makeTicket(order) {
    const ticket = node('li', '', 'shop-ticket');
    const title = node('div');
    title.append(node('strong', 'Pedido ' + order.id.slice(0, 8).toUpperCase()),
        node('p', [statusLabels[order.status] || order.status, price(order.total_cents),
            formatShopDate(order.created_at), order.environment === 'sandbox' ? 'Teste' : ''].filter(Boolean).join(' · ')));
    const items = node('ul');
    for (const item of order.classified_shop_items || []) {
        const license = Array.isArray(item.classified_shop_licenses) ? item.classified_shop_licenses[0] : item.classified_shop_licenses;
        const validity = license && !license.revoked_at ? ' · ' + formatShopDate(license.starts_at) + ' a ' + formatShopDate(license.expires_at) : '';
        items.append(node('li', item.quantity + ' × ' + item.name + ' · ' + item.duration_days + ' dias' + validity));
    }
    const buttons = node('div', '', 'shop-actions');
    if (['pending', 'processing', 'overdue', 'paid', 'review'].includes(order.status)) {
        buttons.append(action('Ver pagamento', () => {
            if (busy) return;
            drawPayment({ orderId: order.id, status: order.status, totalCents: order.total_cents,
                environment: order.environment, waiting: false });
            requestPayment({ action: 'status', orderId: order.id });
        }));
    }
    if (order.status === 'paid') buttons.append(action('Renovar com Pix', () => renewOrder(order)));
    ticket.append(title, items, buttons);
    return ticket;
}

async function refreshHistory() {
    const current = ++historyVersion;
    const message = shopElement('shop-history-message');
    const { data, error } = await db.from('classified_shop_orders').select(
        'id,status,environment,total_cents,created_at,classified_shop_items(product_id,name,duration_days,quantity,classified_shop_licenses!classified_shop_licenses_item_id_fkey(starts_at,expires_at,revoked_at))')
        .eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(0, historyLimit);
    if (current !== historyVersion) return;
    if (error) {
        const code = /^[A-Z0-9]{5,10}$/.test(error.code) ? ' (' + error.code + ')' : '';
        message.textContent = 'Não foi possível carregar os tickets' + code + '. Tente novamente.';
        return;
    }
    message.textContent = data.length ? '' : 'Você ainda não tem compras.';
    shopElement('shop-orders').replaceChildren(...data.slice(0, historyLimit).map(makeTicket));
    shopElement('shop-more-orders').hidden = data.length <= historyLimit;
    const latest = data.find(item => item.id === selectedOrder?.orderId);
    if (latest && latest.status !== selectedOrder.status) {
        drawPayment({ orderId: latest.id, status: latest.status,
            totalCents: latest.total_cents, environment: latest.environment });
    }
}

shopElement('shop-refresh-history').addEventListener('click', refreshHistory);
shopElement('shop-more-orders').addEventListener('click', () => {
    historyLimit += 10;
    refreshHistory();
});

async function openShop() {
    const { data: session } = await db.auth.getSession();
    userId = session.session?.user.id;
    if (!userId) {
        notice('Entre na área do anunciante para comprar vagas e ver seus tickets.', 'info');
        return;
    }
    const { data, error } = await db.from('classified_shop_products').select('id,name,category,duration_days,unit_cents')
        .eq('active', true).order('category').order('duration_days');
    if (error) {
        notice('A loja está indisponível neste momento.', 'error');
        return;
    }
    products = data;
    restoreCart();
    renderProducts();
    renderCart();
    shopElement('shop-content').hidden = false;
    notice('');
    await refreshHistory();
    setInterval(() => {
        if (!document.hidden && selectedOrder && ['pending', 'processing'].includes(selectedOrder.status)) refreshHistory();
    }, 8000);
}

db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') location.reload();
});
openShop().catch(() => notice('Não foi possível abrir a loja.', 'error'));
