// ==========================================
// 1. INICIALIZAÇÃO DO EDITOR QUILL (TOOLBAR COMPLETA)
// ==========================================
const quill = new Quill('#editor-container', {
    theme: 'snow',
    modules: {
        toolbar: [
            [{ 'header': [1, 2, 3, false] }],       // Títulos H1, H2, H3
            ['bold', 'italic', 'underline', 'strike'], // Formatação de texto
            [{ 'color': [] }, { 'background': [] }],   // Cor do texto e fundo
            ['blockquote', 'code-block'],              // Citação e código
            [{ 'list': 'ordered'}, { 'list': 'bullet' }], // Listas numeradas e marcadores
            [{ 'indent': '-1'}, { 'indent': '+1' }],   // Recuo
            [{ 'align': [] }],                          // Alinhamento
            ['link', 'image', 'video'],                 // Mídia
            ['clean']                                    // Remover formatação
        ]
    },
    placeholder: 'Digite o conteúdo da sua matéria aqui...'
});

const editorSection = document.getElementById('news-editor');
const librarySection = document.getElementById('news-library');
const editorHeading = document.getElementById('news-editor-title');
const editorStatus = document.getElementById('news-editor-status');
const titleInput = document.getElementById('title');
const subtitleInput = document.getElementById('subtitle');
const categoryInput = document.getElementById('category');
const thumbnailInput = document.getElementById('thumbnail-input');
const thumbnailPreview = document.getElementById('thumbnail-preview');
const removeThumbnail = document.getElementById('remove-thumbnail');
const publishButton = document.getElementById('btn-publish');
const draftButton = document.getElementById('btn-draft');
const backButton = document.getElementById('news-back');
const editorMessage = document.getElementById('status-msg');
const socialSection = document.getElementById('article-social');
let editorCategories = [];
let editingNews;
let originalBody = '';
let editorBodyAtLoad = '';
let savedEditorState = '';
let originalByline = '';
let thumbnailUrl = '';
let pendingEditorWork = false;

function avisarEditor(message, type = '') {
    editorMessage.className = ['admin-status-message', type].filter(Boolean).join(' ');
    editorMessage.textContent = message;
}

function bloquearEditor(busy) {
    pendingEditorWork = busy;
    for (const field of [titleInput, subtitleInput, categoryInput, thumbnailInput, removeThumbnail,
        publishButton, draftButton, backButton]) field.disabled = busy;
    quill.enable(!busy);
}

function exibirCapa(url) {
    thumbnailPreview.style.display = url ? 'block' : '';
    if (url) thumbnailPreview.src = url;
    else thumbnailPreview.removeAttribute('src');
    removeThumbnail.hidden = !thumbnailUrl;
}

function preencherCategoriasDoEditor(article) {
    const active = editorCategories.filter(item => item.is_active && item.id);
    categoryInput.replaceChildren(new Option(active.length ? 'Selecione uma categoria' : 'Nenhuma categoria ativa', ''));
    for (const item of active) categoryInput.add(new Option(item.name, item.id));

    if (!article) return;
    const currentValue = article.category_id || 'legacy';
    if (![...categoryInput.options].some(option => option.value === currentValue)) {
        const current = editorCategories.find(item => item.id === article.category_id);
        const label = current ? current.name + ' (inativa)' : article.category || 'Sem categoria';
        categoryInput.add(new Option(label, currentValue));
    }
    categoryInput.value = currentValue;
}

function estadoDoEditor() {
    return JSON.stringify([titleInput.value, subtitleInput.value, categoryInput.value, thumbnailUrl, quill.root.innerHTML]);
}

function atualizarAcoesDoEditor() {
    editorHeading.textContent = editingNews ? 'Editar notícia' : 'Nova notícia';
    const published = editingNews?.status === 'Publicado';
    publishButton.textContent = published ? 'Salvar alterações' : 'Publicar notícia';
    draftButton.hidden = published;
    editorStatus.textContent = published
        ? 'As alterações serão aplicadas à matéria publicada.'
        : 'Você pode salvar como rascunho ou publicar agora.';
}

function abrirNoticiaNoEditor(article = null) {
    if (pendingEditorWork) return;
    const parts = article ? AdminArticleContent.read(article) : { subtitle: '', cover: '', body: '', byline: '' };
    editingNews = article;
    titleInput.value = article?.title || '';
    subtitleInput.value = parts.subtitle;
    preencherCategoriasDoEditor(article);
    originalBody = parts.body;
    originalByline = parts.byline;
    thumbnailUrl = parts.cover;
    thumbnailInput.value = '';
    exibirCapa(thumbnailUrl);
    quill.setContents(quill.clipboard.convert(AdminArticleContent.forEditor(parts.body)), 'silent');
    editorBodyAtLoad = quill.root.innerHTML;
    savedEditorState = estadoDoEditor();
    socialSection.hidden = true;
    avisarEditor('');
    atualizarAcoesDoEditor();
    librarySection.hidden = true;
    editorSection.hidden = false;
    editorHeading.focus();
}

document.getElementById('news-new').addEventListener('click', () => {
    if (!newsActionPending) abrirNoticiaNoEditor();
});
backButton.addEventListener('click', () => {
    if (pendingEditorWork || (estadoDoEditor() !== savedEditorState &&
        !confirm('Voltar e descartar as alterações que ainda não foram salvas?'))) return;
    editorSection.hidden = true;
    librarySection.hidden = false;
    carregarNoticiasAdmin();
    document.getElementById('news-new').focus();
});

async function enviarImagemNoticia(file, directory) {
    const ext = file.name.split('.').pop()?.toLowerCase();
    const extension = /^[a-z0-9]{1,12}$/.test(ext) ? ext : 'img';
    const bucket = db.storage.from('news-images');
    const name = directory + '/' + (crypto.randomUUID?.() || Date.now()) + '.' + extension;
    const { error } = await bucket.upload(name, file);
    if (error) throw error;
    return bucket.getPublicUrl(name).data.publicUrl;
}

thumbnailInput.addEventListener('change', async () => {
    const file = thumbnailInput.files[0];
    if (!file || pendingEditorWork) return;
    bloquearEditor(true);
    avisarEditor('Enviando imagem de capa…', 'info');
    try {
        thumbnailUrl = await enviarImagemNoticia(file, 'thumbnails');
        exibirCapa(thumbnailUrl);
        avisarEditor('Imagem de capa pronta.', 'success');
    } catch (error) {
        avisarEditor('Não foi possível enviar a capa. ' + error.message, 'error');
    } finally {
        thumbnailInput.value = '';
        bloquearEditor(false);
    }
});

removeThumbnail.addEventListener('click', () => {
    thumbnailUrl = '';
    thumbnailInput.value = '';
    exibirCapa('');
    avisarEditor('Capa removida do editor. Salve a notícia para aplicar.', 'info');
});

const fileInputInline = document.createElement('input');
fileInputInline.type = 'file';
fileInputInline.accept = 'image/*';
fileInputInline.hidden = true;
document.body.append(fileInputInline);
let inlineImageIndex = 0;

quill.getModule('toolbar').addHandler('image', () => {
    if (pendingEditorWork) return;
    inlineImageIndex = quill.getSelection()?.index ?? Math.max(0, quill.getLength() - 1);
    fileInputInline.click();
});

fileInputInline.addEventListener('change', async () => {
    const file = fileInputInline.files[0];
    if (!file || pendingEditorWork) return;
    bloquearEditor(true);
    avisarEditor('Enviando imagem para o texto…', 'info');
    try {
        const url = await enviarImagemNoticia(file, 'inline');
        quill.insertEmbed(inlineImageIndex, 'image', url);
        avisarEditor('Imagem inserida no texto.', 'success');
    } catch (error) {
        avisarEditor('Não foi possível enviar a imagem. ' + error.message, 'error');
    } finally {
        fileInputInline.value = '';
        bloquearEditor(false);
    }
});

async function salvarNoticia(status) {
    if (pendingEditorWork) return;
    const title = titleInput.value.trim();
    const subtitle = subtitleInput.value.trim();
    const categoryId = categoryInput.value;
    if (!title || !categoryId) {
        avisarEditor(!title ? 'Preencha o título da notícia.' : 'Selecione uma categoria.', 'error');
        (title ? categoryInput : titleInput).focus();
        return;
    }

    const sameCategory = editingNews && categoryId === (editingNews.category_id || 'legacy');
    const category = sameCategory ? editingNews.category : categoryInput.selectedOptions[0].textContent;
    const newlyPublished = status === 'Publicado' && editingNews?.status !== 'Publicado';
    const publishedAt = newlyPublished || !editingNews?.published_at
        ? new Date().toISOString() : editingNews.published_at;
    const byline = !newlyPublished && originalByline ? originalByline :
        'Por Tribuna das Cidades | ' + noticiaDataAdmin(publishedAt);
    const body = quill.root.innerHTML === editorBodyAtLoad ? originalBody : quill.root.innerHTML;
    const payload = {
        title,
        content: AdminArticleContent.write({ title, subtitle, category, byline, body, cover: thumbnailUrl }),
        status,
        published_at: publishedAt
    };
    if (!sameCategory) Object.assign(payload, { category, category_id: categoryId });

    bloquearEditor(true);
    avisarEditor('Salvando notícia…', 'info');
    try {
        const table = db.from('articles');
        const request = editingNews ? table.update(payload).eq('id', editingNews.id) : table.insert(payload);
        const { data, error } = await request.select('id').single();
        if (error) throw error;

        editingNews = { ...editingNews, ...payload, id: data.id };
        originalByline = byline;
        originalBody = body;
        editorBodyAtLoad = quill.root.innerHTML;
        savedEditorState = estadoDoEditor();
        atualizarAcoesDoEditor();
        avisarEditor(newlyPublished ? 'Notícia publicada.' :
            status === 'Rascunho' ? 'Rascunho salvo.' : 'Alterações salvas.', 'success');
        editorMessage.focus();
        if (status === 'Publicado') {
            const image = thumbnailUrl || Portal.url(quill.root.querySelector('img')?.src);
            const summary = subtitle || quill.getText().trim().replace(/\s+/g, ' ').slice(0, 240);
            prepararCompartilhamento({ id: data.id, title, summary, image });
        }
    } catch (error) {
        avisarEditor('Não foi possível salvar. ' + error.message, 'error');
    } finally {
        bloquearEditor(false);
    }
}

publishButton.addEventListener('click', () => salvarNoticia('Publicado'));
draftButton.addEventListener('click', () => salvarNoticia('Rascunho'));

exigirAdminPortal(async () => {
    editorCategories = await Portal.getCategories();
    await carregarNoticiasAdmin();
});
