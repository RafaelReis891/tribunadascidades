const socialPanel = document.getElementById('article-social');
const socialCaption = document.getElementById('social-caption');
const socialHashtags = document.getElementById('social-hashtags');
const socialUrl = document.getElementById('social-article-url');
const socialStatus = document.getElementById('social-share-status');

function prepararCompartilhamento({ id, title, summary, image }) {
    const url = new URL('pages/noticia.html', PORTAL_BASE_URL);
    url.searchParams.set('id', id);
    socialCaption.value = [title, summary].filter(Boolean).join('\n\n');
    socialHashtags.value = '';
    socialUrl.value = url.href;
    const cover = document.getElementById('social-cover');
    cover.hidden = !Portal.url(image);
    if (!cover.hidden) cover.href = image;
    else cover.removeAttribute('href');
    const facebook = document.getElementById('social-facebook');
    facebook.href = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url.href);
    const instagram = document.getElementById('social-instagram');
    instagram.href = 'https://www.instagram.com/';
    socialStatus.textContent = 'Material pronto para publicação manual.';
    socialPanel.hidden = false;
}

document.getElementById('copy-social-caption').addEventListener('click', async () => {
    const text = [socialCaption.value.trim(), socialHashtags.value.trim(), socialUrl.value].filter(Boolean).join('\n\n');
    try {
        await navigator.clipboard.writeText(text);
        socialStatus.textContent = 'Legenda, hashtags e link copiados.';
    } catch {
        socialCaption.focus();
        socialCaption.select();
        socialStatus.textContent = 'O navegador bloqueou a cópia. Copie os campos manualmente ou tente novamente.';
    }
});
