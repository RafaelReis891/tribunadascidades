(function () {
    const fields = document.getElementById('classified-ad-fields');
    if (!fields) return;
    fields.outerHTML = `
                <fieldset id="client-ad-fields">
                    <label>Categoria<select id="ad-category" aria-describedby="ad-category-hint" required></select>
                        <small id="ad-category-hint" hidden></small>
                    </label>
                    <label>Título<input id="ad-title" type="text" maxlength="160" required autofocus></label>
                    <label>Descrição<textarea id="ad-description" rows="5" maxlength="5000"></textarea></label>
                    <div class="classified-form-grid">
                        <label id="ad-price-label">Preço (R$)<input id="ad-price" type="number" min="0" step="0.01" placeholder="350000"></label>
                        <label>Cidade<input id="ad-city" type="text" maxlength="100" placeholder="Ex.: Mogi Mirim"></label>
                    </div>
                    <label>Bairro<input id="ad-neighborhood" type="text" maxlength="100" placeholder="Ex.: Centro"></label>
                    <div id="commerce-product-details" class="commerce-product-details" hidden>
                        <label id="ad-product-category-field">Categoria do produto<select id="ad-product-category" required><option value="">Selecione</option></select></label>
                        <div class="classified-form-grid">
                            <label>Preço normal (R$)<input id="ad-original-price" type="number" min="0" step="0.01" placeholder="Opcional"></label>
                            <label>Oferta válida até<input id="ad-offer-ends" type="date"><small>Deixe em branco para um produto sem prazo de oferta.</small></label>
                        </div>
                    </div>
                    <div id="property-details" class="classified-form-grid">
                        <label>Tipo de imóvel<select id="ad-property-type"><option value="">Selecione</option><option>Casa</option><option>Apartamento</option><option>Terreno</option><option>Comercial</option><option>Rural</option><option>Outro</option></select></label>
                        <label>Quartos<input id="ad-bedrooms" type="number" min="0" max="99" step="1"></label>
                        <label>Vagas de garagem<input id="ad-parking" type="number" min="0" max="99" step="1"></label>
                    </div>
                    <label>WhatsApp com DDD<input id="ad-whatsapp" type="tel" maxlength="24" placeholder="Ex.: 5519999999999"></label>
                    <label>Fotos do anúncio (até 6)<input id="ad-images" type="file" accept="image/png,image/jpeg,image/webp" multiple><small>Você pode manter as fotos atuais, remover alguma ou adicionar novas até completar 6.</small></label>
                    <div id="ad-image-preview" class="ad-image-preview"></div>
                    <label>Publicação<select id="ad-status"><option value="draft">Salvar como rascunho</option><option value="published">Publicar anúncio</option></select></label>
                </fieldset>
    `;
})();
