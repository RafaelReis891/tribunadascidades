(() => {
    const language = 'pt-BR';
    let disposePlayer;
    let stopPlayback;

    function textoEditorial(title, subtitle, content) {
        const body = content.cloneNode(true);
        body.querySelectorAll('nav,header,footer,aside,button,a[role="button"],form,iframe,video,audio,script,style,' +
            'figure,figcaption,[hidden],[aria-hidden="true"],[data-ad-position],[data-article-ignore],.ad,.advertisement,' +
            '.comments,.comentarios,.share,.sharing,.social-share,.image-caption,.wp-caption-text')
            .forEach(node => node.remove());
        const boundary = '\u0000';
        body.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,blockquote,li,br,pre,td,th').forEach(node => node.after(boundary));
        return [title, subtitle, ...body.textContent.split(boundary)]
            .map(text => (text || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
    }

    function trechosDeFala(paragraphs) {
        const limit = 240;
        const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(language, { granularity: 'sentence' }) : null;
        return paragraphs.flatMap(paragraph => {
            const sentences = segmenter
                ? Array.from(segmenter.segment(paragraph), item => item.segment)
                : (paragraph.match(/[^.!?]+(?:[.!?]+|$)|[.!?]+/g) || [paragraph]);
            const parts = [];
            for (const sentence of sentences) {
                let text = sentence.trim();
                while (text.length > limit) {
                    const space = text.lastIndexOf(' ', limit);
                    const end = space > 0 ? space : limit;
                    parts.push(text.slice(0, end));
                    text = text.slice(end).trimStart();
                }
                if (text) parts.push(text);
            }
            return parts;
        });
    }

    // O player consome estes quatro métodos e estados, independentemente da origem da voz.
    function mecanismoNativo(onState) {
        const synthesis = window.speechSynthesis;
        const supported = Boolean(synthesis && typeof window.SpeechSynthesisUtterance === 'function');
        let generation = 0;
        let timer;
        let state = 'idle';
        let pendingPart;
        let currentSpeech;

        function report(next, message) {
            state = next;
            onState(next, message);
        }

        function clear() {
            generation++;
            clearTimeout(timer);
            pendingPart = null;
            currentSpeech = null;
            if (state === 'starting' || state === 'playing' || state === 'paused') synthesis.cancel();
        }

        function start(paragraphs) {
            if (!supported) return;
            clear();
            const current = generation;
            const voices = synthesis.getVoices().filter(voice => voice.localService);
            const locale = voice => voice.lang.replace(/_/g, '-').toLowerCase();
            const voice = voices.find(item => locale(item) === 'pt-br') ||
                voices.find(item => /^pt(?:-|$)/.test(locale(item)));
            if (!voice) {
                report('idle', 'Nenhuma voz em português está disponível no dispositivo. Instale uma voz nas configurações de acessibilidade e tente novamente.');
                return;
            }

            const fallback = locale(voice) !== 'pt-br';
            const parts = trechosDeFala(paragraphs);
            let index = 0;
            const play = () => {
                if (current !== generation) return;
                if (state === 'paused') { pendingPart = play; return; }
                if (index >= parts.length) { report('idle', 'Narração concluída.'); return; }
                const speech = new SpeechSynthesisUtterance(parts[index++]);
                currentSpeech = speech;
                speech.lang = fallback ? voice.lang : language;
                speech.voice = voice;
                speech.rate = .93;
                speech.onstart = () => {
                    if (current !== generation) return;
                    clearTimeout(timer);
                    if (state !== 'paused') report('playing', fallback
                        ? 'Reproduzindo com a voz em português disponível neste dispositivo.' : 'Reproduzindo a notícia.');
                };
                speech.onend = () => {
                    if (current !== generation) return;
                    clearTimeout(timer);
                    currentSpeech = null;
                    play();
                };
                speech.onerror = () => {
                    if (current !== generation) return;
                    clear();
                    report('idle', 'A narração foi interrompida. Clique em Ouvir notícia para tentar novamente.');
                };
                timer = setTimeout(() => {
                    if (current !== generation) return;
                    clear();
                    report('idle', 'O navegador não iniciou a narração. Confira a voz instalada e tente novamente.');
                }, 8000);
                synthesis.speak(speech);
            };
            if (synthesis.paused) synthesis.resume();
            report('starting', 'Preparando a narração…');
            play();
        }

        return {
            supported, start,
            pause() {
                if (state !== 'playing') return;
                synthesis.pause();
                report('paused', 'Narração pausada.');
            },
            resume() {
                if (state !== 'paused') return;
                report('playing', 'Reproduzindo a notícia.');
                if (synthesis.paused) synthesis.resume();
                if (!currentSpeech && pendingPart) {
                    const play = pendingPart;
                    pendingPart = null;
                    play();
                }
            },
            stop(message = 'Narração parada.') {
                clear();
                report('idle', message);
            }
        };
    }

    function mount({ title, subtitle, content, before, makeEngine = mecanismoNativo }) {
        disposePlayer?.();
        const paragraphs = textoEditorial(title, subtitle, content);
        if (!paragraphs.length) return;
        const player = document.createElement('section');
        player.className = 'article-audio';
        player.setAttribute('aria-labelledby', 'article-audio-title');
        player.innerHTML = `
            <div class="article-audio-info">
                <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 14v-2a9 9 0 0 1 18 0v2M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM21 14h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2z"></path>
                </svg>
                <div><h2 id="article-audio-title">Ouça esta notícia</h2><p data-audio-estimate></p></div>
            </div>
            <div class="article-audio-actions">
                <button type="button" data-audio-play>Ouvir notícia</button>
                <button type="button" data-audio-stop hidden>Parar</button>
            </div>
            <p class="article-audio-status" data-audio-status role="status"></p>`;
        const play = player.querySelector('[data-audio-play]');
        const stop = player.querySelector('[data-audio-stop]');
        const status = player.querySelector('[data-audio-status]');
        const words = paragraphs.join(' ').split(/\s+/).length;
        const minutes = Math.ceil(words / 145);
        player.querySelector('[data-audio-estimate]').textContent = 'Português brasileiro · cerca de ' + minutes + ' min';
        let state = 'idle';
        const engine = makeEngine((next, message) => {
            state = next;
            player.dataset.state = next;
            play.textContent = next === 'playing' ? 'Pausar' : next === 'paused' ? 'Continuar' : 'Ouvir notícia';
            play.disabled = next === 'starting';
            if (next === 'idle' && document.activeElement === stop) play.focus();
            stop.hidden = next === 'idle';
            status.textContent = message;
        });
        if (!engine.supported) {
            play.disabled = true;
            status.textContent = 'Seu navegador não oferece narração automática.';
        }
        play.addEventListener('click', () => {
            if (state === 'playing') engine.pause();
            else if (state === 'paused') engine.resume();
            else if (state === 'idle') engine.start(paragraphs);
        });
        stop.addEventListener('click', () => engine.stop());
        before.before(player);
        stopPlayback = () => {
            if (state !== 'idle') engine.stop('');
        };
        disposePlayer = () => {
            stopPlayback();
            player.remove();
            stopPlayback = undefined;
            disposePlayer = undefined;
        };
        window.speechSynthesis?.getVoices();
    }

    window.addEventListener('pagehide', () => stopPlayback?.());
    window.ArticleAudio = { mount, clear: () => disposePlayer?.() };
})();
