const CACHE = "lastnight-v1";

const ARCHIVOS = [
    "/",
    "/index.html",
    "/style.css",
    "/app.js",
    "/manifest.json"
];

self.addEventListener("install", (event) => {

    console.log("Service Worker instalado");

    event.waitUntil(

        caches.open(CACHE).then(cache => {

            return cache.addAll(ARCHIVOS);

        })

    );

});

self.addEventListener("activate", (event) => {

    console.log("Service Worker activo");

    event.waitUntil(

        caches.keys().then(keys => {

            return Promise.all(

                keys.map(key => {

                    if (key !== CACHE) {

                        return caches.delete(key);

                    }

                })

            );

        })

    );

});

self.addEventListener("fetch", (event) => {

    event.respondWith(

        caches.match(event.request).then(response => {

            return response || fetch(event.request);

        })

    );

});