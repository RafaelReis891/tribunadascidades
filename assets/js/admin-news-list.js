const NEWS_ADMIN_FIELDS = 'id,title,category,category_id,status,published_at';
const NEWS_ADMIN_PAGE_SIZE = 20;
const newsList = document.getElementById('news-list');
const newsListMessage = document.getElementById('news-list-message');
const newsSearch = document.getElementById('news-search');
const newsStatusFilter = document.getElementById('news-status');
const newsPagination = document.getElementById('news-pagination');
const newsPrevious = document.getElementById('news-previous');
const newsNext = document.getElementById('news-next');
const newsPreview = document.getElementById('news-preview');
let newsPage = 0;
let newsListRequest = 0;
let newsSearchTimer;
let previewedArticle;
let newsActionPending = false;

function noticiaDataAdmin(value) {
    const date = new Date(value);
    return value && Number.isFinite(date.getTime())
        ? date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';
}

function botaoNoticia(label, onClick, className = 'admin-button-secondary') {
    const button = Portal.element('button', label, 'admin-button ' + className);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
}

async function buscarNoticiaAdmin(id) {
    const { data, error } = await db.from('articles').select(NEWS_ADMIN_FIELDS + ',content').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('A notícia já foi removida ou está indisponível.');
    return data;
}

async function carregarNoticiasAdmin(feedback = '') {
    const request = ++newsListRequest;
    const offset = newsPage * NEWS_ADMIN_PAGE_SIZE;
    const search = newsSearch.value.trim();
    newsList.setAttribute('aria-busy', 'true');
    newsPagination.hidden = true;
    newsListMessage.textContent = 'Carregando notícias…';
    newsList.replaceChildren();

    try {
        let query = db.from('articles').select(NEWS_ADMIN_FIELDS);
        if (newsStatusFilter.value !== 'all') query = query.eq('status', newsStatusFilter.value);
        if (search) query = query.ilike('title', '%' + search.replace(/[\\%_]/g, '\\$&') + '%');
        const { data, error } = await query.order('published_at', { ascending: false, nullsFirst: false })
            .order('id', { ascending: false }).range(offset, offset + NEWS_ADMIN_PAGE_SIZE);
        if (request !== newsListRequest) return;
        if (error) throw error;

        if (!data.length && newsPage > 0) {
            newsPage--;
            return carregarNoticiasAdmin(feedback);
        }

        const visible = data.slice(0, NEWS_ADMIN_PAGE_SIZE);
        newsList.replaceChildren(...visible.map(montarLinhaNoticiaAdmin));
        newsListMessage.textContent = feedback || (visible.length ? '' : 'Nenhuma notícia encontrada.');
        newsPrevious.disabled = newsPage === 0;
        newsNext.disabled = data.length <= NEWS_ADMIN_PAGE_SIZE;
        document.getElementById('news-page').textContent = 'Página ' + (newsPage + 1);
        newsPagination.hidden = newsPrevious.disabled && newsNext.disabled;
    } catch (error) {
        if (request !== newsListRequest) return;
        newsListMessage.textContent = 'Não foi possível carregar as notícias. ' + error.message;
        const retry = Portal.element('li');
        retry.append(botaoNoticia('Tentar novamente', () => carregarNoticiasAdmin(feedback)));
        newsList.append(retry);
    } finally {
        if (request === newsListRequest) newsList.setAttribute('aria-busy', 'false');
    }
}

function montarLinhaNoticiaAdmin(article) {
    const row = Portal.element('li', '', 'news-library-row');
    const info = Portal.element('div', '', 'news-library-info');
    const categoryName = editorCategories.find(category => category.id === article.category_id)?.name;
    const badge = Portal.element('span', article.status || 'Sem situação', 'news-library-badge');
    badge.dataset.status = article.status || '';
    const meta = [categoryName || article.category, noticiaDataAdmin(article.published_at)].filter(Boolean).join(' · ');
    info.append(Portal.element('h2', article.title || 'Notícia sem título'), badge, Portal.element('p', meta));

    const actions = Portal.element('div', '', 'news-library-actions');
    const detail = botaoNoticia('Ver detalhes', () => abrirAcaoNoticia(article, detail, exibirPreviaNoticia));
    detail.setAttribute('aria-haspopup', 'dialog');
    const edit = botaoNoticia('Editar', () => abrirAcaoNoticia(article, edit, abrirNoticiaNoEditor));
    const remove = botaoNoticia('Excluir', () => excluirNoticiaAdmin(article, remove), 'news-delete-button');
    actions.append(detail, edit, remove);
    row.append(info, actions);
    return row;
}

async function abrirAcaoNoticia(article, button, action) {
    if (newsActionPending) return;
    newsActionPending = button.disabled = true;
    try {
        newsListMessage.textContent = 'Abrindo notícia…';
        const current = await buscarNoticiaAdmin(article.id);
        newsListMessage.textContent = '';
        action(current);
    } catch (error) {
        newsListMessage.textContent = 'Não foi possível abrir a notícia. ' + error.message;
    } finally {
        newsActionPending = button.disabled = false;
    }
}

function exibirPreviaNoticia(article) {
    previewedArticle = article;
    document.getElementById('news-preview-title').textContent = article.title || 'Notícia sem título';
    document.getElementById('news-preview-meta').textContent =
        [article.status, article.category, noticiaDataAdmin(article.published_at)].filter(Boolean).join(' · ');
    const body = document.getElementById('news-preview-body');
    const contents = AdminArticleContent.preview(article);
    body.replaceChildren(contents.childNodes.length ? contents : Portal.element('p', 'Esta notícia está sem conteúdo.'));
    const link = document.getElementById('news-preview-link');
    link.hidden = article.status !== 'Publicado';
    link.href = new URL('pages/noticia.html?id=' + encodeURIComponent(article.id), PORTAL_BASE_URL).href;
    newsPreview.showModal();
}

async function excluirNoticiaAdmin(article, button) {
    if (newsActionPending || !confirm(`Excluir definitivamente “${article.title || 'Notícia sem título'}”?`)) return;
    newsActionPending = button.disabled = true;
    try {
        newsListMessage.textContent = 'Excluindo notícia…';
        const { data, error } = await db.from('articles').delete().eq('id', article.id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('A notícia já foi removida ou está indisponível.');
        await carregarNoticiasAdmin('Notícia excluída.');
        if (document.activeElement === document.body) newsSearch.focus();
    } catch (error) {
        newsListMessage.textContent = 'Não foi possível excluir a notícia. ' + error.message;
    } finally {
        newsActionPending = button.disabled = false;
    }
}

newsSearch.addEventListener('input', () => {
    clearTimeout(newsSearchTimer);
    newsPage = 0;
    newsSearchTimer = setTimeout(carregarNoticiasAdmin, 250);
});
newsStatusFilter.addEventListener('change', () => {
    clearTimeout(newsSearchTimer);
    newsPage = 0;
    carregarNoticiasAdmin();
});
newsPrevious.addEventListener('click', () => {
    newsPage--;
    carregarNoticiasAdmin();
});
newsNext.addEventListener('click', () => {
    newsPage++;
    carregarNoticiasAdmin();
});
document.getElementById('news-preview-edit').addEventListener('click', () => {
    const article = previewedArticle;
    newsPreview.close();
    abrirNoticiaNoEditor(article);
});
newsPreview.addEventListener('close', () => {
    if (newsPreview.open) return;
    document.getElementById('news-preview-body').replaceChildren();
    previewedArticle = null;
});
