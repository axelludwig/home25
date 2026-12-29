export const environment = {
    production: false,
    // Base API relative : même origine via le proxy Angular en dev, via Nginx en prod.
    // La clé OpenWeather ne vit plus côté front : le backend sert /api/weather.
    apiBase: '/api'
};
