// A página roda em sandbox, sem acesso ao painel. Lá o navegador bloqueia cookies
// e localStorage, então os dois ficam apenas em memória.
(function () {
    const jar = new Map();
    Object.defineProperty(document, 'cookie', {
        get: () => Array.from(jar, ([key, value]) => `${key}=${value}`).join('; '),
        set: (text) => {
            const [pair] = String(text).split(';');
            const at = pair.indexOf('=');
            if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1));
        },
    });

    const store = new Map();
    Object.defineProperty(window, 'localStorage', {
        value: {
            getItem: (key) => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: (key) => store.delete(key),
            clear: () => store.clear(),
        },
    });
})();
