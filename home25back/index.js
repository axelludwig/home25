require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

const app = express();
// Derrière nginx (même machine) : req.ip devient l'adresse du visiteur, et non 127.0.0.1.
app.set('trust proxy', 'loopback');
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

// --- secrets / config ---
// Nombre de clics sur la marque qui bascule en privé. Il ne vit que dans .env : ni dans le site, ni dans ce dépôt.
const TAPS = Number(process.env.HUB_TAPS) || 0;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

if (!TAPS) {
    console.warn('⚠  HUB_TAPS non défini : le passage en privé est désactivé.');
}
if (!process.env.SESSION_SECRET) {
    console.warn('⚠  SESSION_SECRET non défini : les sessions seront invalidées à chaque redémarrage.');
}

const COOKIE = 'hub_session';
const SESSION_MAX_AGE = 1000 * 60 * 60 * 24 * 365; // 1 an, renouvelé à chaque visite

app.use(express.json());
// credentials: true pour que le cookie de session circule (même origine via proxy/nginx).
app.use(cors({ origin: true, credentials: true }));

// --- données (liens lus à chaque requête : édition à chaud, sans redémarrage) ---
const DATA_DIR = path.join(__dirname, 'data');

function readLinks(file) {
    try {
        const raw = fs.readFileSync(path.join(DATA_DIR, file), 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        console.warn(`⚠  Impossible de lire ${file} :`, err.message);
        return [];
    }
}
const getPublic = () => readLinks('public.json');
const getPrivate = () => readLinks('private.json');

// --- session : cookie httpOnly signé HMAC (pas de dépendance externe) ---
function sign(value) {
    return crypto.createHmac('sha256', SECRET).update(value).digest('hex');
}
function makeToken() {
    const exp = String(Date.now() + SESSION_MAX_AGE);
    return `${exp}.${sign(exp)}`;
}
function validToken(token) {
    if (!token || !token.includes('.')) return false;
    const [exp, sig] = token.split('.');
    const expected = sign(exp);
    if (!sig || sig.length !== expected.length) return false;
    const ok = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    return ok && Number(exp) > Date.now();
}
function parseCookies(req) {
    return (req.headers.cookie || '').split(';').reduce((acc, part) => {
        const i = part.indexOf('=');
        if (i === -1) return acc;
        const raw = part.slice(i + 1).trim();
        // D'autres applis du domaine posent des cookies non encodés : decodeURIComponent lèverait une erreur.
        let value = raw;
        try { value = decodeURIComponent(raw); } catch { /* valeur gardée telle quelle */ }
        acc[part.slice(0, i).trim()] = value;
        return acc;
    }, {});
}
const isAuthed = (req) => validToken(parseCookies(req)[COOKIE]);
function setSession(res) {
    res.cookie(COOKIE, makeToken(), {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        maxAge: SESSION_MAX_AGE,
        path: '/',
    });
}

// --- routes API ---

// Liens : publics pour tous ; privés seulement si session valide.
app.get('/api/links', (req, res) => {
    const authed = isAuthed(req);
    if (authed) {
        // Chaque visite repousse l'échéance : un appareil déverrouillé le reste tant qu'il revient.
        setSession(res);
    }
    res.json({
        authed,
        public: getPublic(),
        private: authed ? getPrivate() : [],
    });
});

// Bascule public / privé : à chaque clic d'une rafale sur la marque, le site envoie le compte
// atteint, et seul le serveur sait quel nombre est le bon. La bascule est donc immédiate au bon clic.
const tapAttempts = new Map();
app.post('/api/tap', (req, res) => {
    const now = Date.now();
    const recent = (tapAttempts.get(req.ip) || []).filter((t) => now - t < 60_000);
    recent.push(now);
    tapAttempts.set(req.ip, recent);
    if (recent.length > 120) {
        return res.status(429).json({ ok: false });
    }

    const taps = req.body && req.body.taps;
    if (!TAPS || taps !== TAPS) {
        return res.json({ ok: false });
    }
    if (isAuthed(req)) {
        res.clearCookie(COOKIE, { path: '/' });
        return res.json({ ok: true, authed: false, private: [] });
    }
    setSession(res);
    res.json({ ok: true, authed: true, private: getPrivate() });
});

app.get('/api/session', (req, res) => res.json({ authed: isAuthed(req) }));

app.post('/api/logout', (req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
});

// --- position d'après l'adresse IP (quand le navigateur n'a pas de position précise) ---
// ip2location.io est la base qui situe le mieux les box françaises (les autres répondent souvent Paris).
// Sans clé : 1000 recherches par jour, d'où le cache par adresse.
const PARIS = { lat: 48.8566, lon: 2.3522 };
const GEO_TTL = 6 * 60 * 60 * 1000;
const GEO_RETRY = 10 * 60 * 1000; // après un échec, on ne redemande pas tout de suite
const GEO_MAX = 2000;
const geoCache = new Map(); // adresse ('' = la sortie du serveur) -> { coords, until }

const localNets = new net.BlockList();
localNets.addSubnet('10.0.0.0', 8);
localNets.addSubnet('172.16.0.0', 12);
localNets.addSubnet('192.168.0.0', 16);
localNets.addSubnet('127.0.0.0', 8);
localNets.addSubnet('169.254.0.0', 16);
localNets.addSubnet('100.64.0.0', 10);
localNets.addAddress('::1', 'ipv6');
localNets.addSubnet('fc00::', 7, 'ipv6');
localNets.addSubnet('fe80::', 10, 'ipv6');

// Une adresse du réseau local (visiteur à côté du serveur) ne se situe pas : '' fait chercher
// l'adresse publique du serveur, qui est au même endroit.
function lookupAddress(rawIp) {
    const ip = String(rawIp || '').replace(/^::ffff:/i, '');
    const family = net.isIP(ip);
    if (!family || localNets.check(ip, family === 6 ? 'ipv6' : 'ipv4')) return '';
    return ip;
}

async function locateByIp(rawIp) {
    const ip = lookupAddress(rawIp);
    const hit = geoCache.get(ip);
    if (hit && hit.until > Date.now()) return hit.coords;

    let coords = null;
    try {
        const query = ip ? `?ip=${encodeURIComponent(ip)}` : '';
        const r = await fetch(`https://api.ip2location.io/${query}`, { signal: AbortSignal.timeout(4000) });
        const d = await r.json();
        const known = typeof d.latitude === 'number' && typeof d.longitude === 'number'
            && (d.latitude !== 0 || d.longitude !== 0);
        if (known) coords = { lat: d.latitude, lon: d.longitude };
    } catch (err) {
        console.warn('⚠  Position par IP indisponible :', err.message);
    }
    if (geoCache.size >= GEO_MAX) geoCache.clear();
    geoCache.set(ip, { coords, until: Date.now() + (coords ? GEO_TTL : GEO_RETRY) });
    return coords;
}

// Proxy météo : la clé OpenWeather reste côté serveur.
// Avec lat et lon : météo de ce point. Sans : position d'après l'adresse IP, et Paris en dernier recours.
app.get('/api/weather', async (req, res) => {
    const { lat, lon } = req.query;
    let coords;
    if (typeof lat === 'string' && typeof lon === 'string' && lat !== '' && lon !== '') {
        coords = { lat: Number(lat), lon: Number(lon) };
        if (!(Math.abs(coords.lat) <= 90) || !(Math.abs(coords.lon) <= 180)) {
            return res.status(400).json({ error: 'invalid lat or lon' });
        }
    } else {
        coords = (await locateByIp(req.ip)) || PARIS;
    }
    try {
        const r = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${coords.lat}&lon=${coords.lon}&appid=${process.env.API_KEY}&units=metric&lang=en`);
        res.json(await r.json());
    } catch {
        res.status(500).json({ error: 'error retrieving weather data' });
    }
});

app.get('/', (req, res) => res.send('linkenparis hub api ✅'));

app.listen(PORT, () => {
    console.log(`✅ api on http://localhost:${PORT}`);
});
