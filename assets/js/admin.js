// ==========================================
// 1. INICIALIZAÇÃO DO EDITOR QUILL (TOOLBAR COMPLETA)
// ==========================================
const QuillImage = Quill.import('formats/image');
const imageLayouts = ['block', 'left', 'right'];
class ArticleImage extends QuillImage {
    static formats(node) {
        const formats = super.formats(node);
        if (imageLayouts.includes(node.dataset.imageLayout)) formats.imageLayout = node.dataset.imageLayout;
        return formats;
    }

    format(name, value) {
        if (name !== 'imageLayout') {
            super.format(name, value);
        } else if (imageLayouts.includes(value)) {
            this.domNode.dataset.imageLayout = value;
        } else {
            delete this.domNode.dataset.imageLayout;
        }
    }
}
Quill.register(ArticleImage, true);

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
const publishButton = document.getElementById('btn-publish');
const draftButton = document.getElementById('btn-draft');
const backButton = document.getElementById('news-back');
const editorMessage = document.getElementById('status-msg');
const imageOptions = document.getElementById('inline-image-options');
const imageWrap = document.getElementById('inline-image-wrap');
const imageWidth = document.getElementById('inline-image-width');
const socialSection = document.getElementById('article-social');
let editorCategories = [];
let editingNews;
let originalBody = '';
let editorBodyAtLoad = '';
let savedEditorState = '';
let originalByline = '';
let coverPhotos = [];
let pendingEditorWork = false;
let selectedInlineImage;

function selecionarFotoDoTexto(image) {
    selectedInlineImage = image;
    imageOptions.hidden = !image;
    if (!image) return;
    imageWrap.value = image.dataset.imageLayout || 'block';
    const width = image.getAttribute('width') || '';
    const custom = imageWidth.querySelector('[data-custom-width]');
    custom?.remove();
    if (![...imageWidth.options].some(option => option.value === width)) {
        const option = new Option('Largura atual (' + width + ')', width);
        option.dataset.customWidth = '';
        imageWidth.add(option);
    }
    imageWidth.value = width;
}

quill.root.addEventListener('click', event => {
    selecionarFotoDoTexto(event.target.closest('img'));
});

for (const [select, format] of [[imageWrap, 'imageLayout'], [imageWidth, 'width']]) {
    select.addEventListener('change', () => {
        if (!selectedInlineImage || !quill.root.contains(selectedInlineImage) || pendingEditorWork) return;
        const image = Quill.find(selectedInlineImage);
        quill.formatText(quill.getIndex(image), 1, format, select.value || false, 'user');
    });
}

function avisarEditor(message, type = '') {
    editorMessage.className = ['admin-status-message', type].filter(Boolean).join(' ');
    editorMessage.textContent = message;
}

function bloquearEditor(busy) {
    pendingEditorWork = busy;
    imageOptions.disabled = busy;
    for (const field of [titleInput, subtitleInput, categoryInput, thumbnailInput,
        publishButton, draftButton, backButton, ...thumbnailPreview.querySelectorAll('button')]) field.disabled = busy;
    quill.enable(!busy);
}

function exibirCapas() {
    thumbnailPreview.replaceChildren();
    thumbnailPreview.hidden = !coverPhotos.length;
    coverPhotos.forEach(({ url }, index) => {
        const item = Portal.element('li');
        const image = Portal.element('img');
        image.src = url;
        image.alt = '';
        const remove = Portal.element('button', 'Remover', 'admin-button admin-button-secondary');
        remove.type = 'button';
        remove.disabled = pendingEditorWork;
        remove.setAttribute('aria-label', 'Remover foto de capa ' + (index + 1));
        remove.addEventListener('click', () => {
            coverPhotos.splice(index, 1);
            exibirCapas();
            const next = thumbnailPreview.querySelectorAll('button');
            (next[index] || next[index - 1] || thumbnailInput).focus();
        });
        item.append(image, remove);
        thumbnailPreview.append(item);
    });
}

function preencherCategoriasDoEditor(article) {
    const active = editorCategories.filter(item => item.is_active && item.id && item.menu_group !== 'classifieds');
    categoryInput.replaceChildren(new Option(active.length ? 'Selecione uma categoria' : 'Nenhuma categoria ativa', ''));
    for (const item of active) categoryInput.add(new Option(item.name, item.id));

    if (!article) return;
    const currentValue = article.category_id || 'legacy';
    if (![...categoryInput.options].some(option => option.value === currentValue)) {
        const current = editorCategories.find(item => item.id === article.category_id);
        const label = current ? current.name + (current.is_active ? ' (categoria anterior)' : ' (inativa)') : article.category || 'Sem categoria';
        categoryInput.add(new Option(label, currentValue));
    }
    categoryInput.value = currentValue;
}

function estadoDoEditor() {
    return JSON.stringify([titleInput.value, subtitleInput.value, categoryInput.value, coverPhotos, quill.root.innerHTML]);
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
    const parts = article ? AdminArticleContent.read(article) : { subtitle: '', covers: [], body: '', byline: '' };
    editingNews = article;
    titleInput.value = article?.title || '';
    subtitleInput.value = parts.subtitle;
    preencherCategoriasDoEditor(article);
    originalBody = parts.body;
    originalByline = parts.byline;
    coverPhotos = parts.covers;
    thumbnailInput.value = '';
    exibirCapas();
    quill.setContents(quill.clipboard.convert(AdminArticleContent.forEditor(parts.body)), 'silent');
    selecionarFotoDoTexto(null);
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
    const files = Array.from(thumbnailInput.files);
    if (!files.length || pendingEditorWork) return;
    bloquearEditor(true);
    avisarEditor('Enviando fotos de capa…', 'info');
    try {
        for (const file of files) {
            const url = await enviarImagemNoticia(file, 'thumbnails');
            coverPhotos.push({ url, name: file.name });
        }
        avisarEditor('Fotos de capa prontas.', 'success');
    } catch (error) {
        avisarEditor('O envio foi interrompido. Confira as fotos adicionadas e tente novamente com as que faltam. ' + error.message, 'error');
    } finally {
        thumbnailInput.value = '';
        exibirCapas();
        bloquearEditor(false);
    }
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
        quill.formatText(inlineImageIndex, 1, 'imageLayout', 'block');
        selecionarFotoDoTexto([...quill.root.querySelectorAll('img')].find(image => image.src === url));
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
        content: AdminArticleContent.write({ title, subtitle, category, byline, body, covers: coverPhotos }),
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
            const image = coverPhotos[0]?.url || Portal.url(quill.root.querySelector('img')?.src);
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
