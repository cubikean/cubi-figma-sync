#!/usr/bin/env node
/**
 * Commandes appelées par n8n (nœud « Execute Command ») ou à la main :
 *
 *   node src/cli.mjs init   --projet <slug>
 *   node src/cli.mjs tokens --projet <slug> --tokens <chemin de 00-tokens.css>
 *   node src/cli.mjs fig    --projet <slug> --fig <fichier .fig>   (alternative hors ligne à l'API Figma)
 *   node src/cli.mjs elementor --projet <slug>                     (une seule fois par projet)
 *   node src/cli.mjs icon-ids  --projet <slug>                     (ids des jeux d'icônes, pour l'API)
 *   node src/cli.mjs icons     --projet <slug> [--css <01-icons.css du thème>] [--theme <dossier du thème>]
 *       (Figma fait foi : sprite + 01-icons.css régénérés en entier ; --css et --theme servent
 *        seulement à comparer et à signaler les classes icon-* du thème sans icône Figma)
 *
 * Dossier de travail d'un projet : $PROJETS_DIR/<slug>/ (par défaut ./projets/<slug>/)
 *   figma-variables.json  réponse API /variables/local   (écrit par n8n, ou par la commande fig)
 *   figma-file.json       réponse API /files/:key         (écrit par n8n, ou par la commande fig)
 *   mapping.json          surcharge optionnelle de config/mapping.json pour ce projet
 *   00-tokens.css         résultat
 *   ecarts.md / .json     rapport des écarts (statuts conservés d'un lancement à l'autre)
 *   elementor/            modèles Elementor (.json) + rapport.md ; verrouillé après la 1re génération
 *   figma-icons.json      réponse API /nodes?ids=…&geometry=paths (jeux d'icônes)
 *   icons/                icons-sprite.svg + 01-icons.css + icones.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTemplate, findPages, renderElementorReport } from './elementor.mjs';
import { documentFromFig, iconNodesFromFig, readFig, variablesFromFig } from './fig-file.mjs';
import { buildSprite, renderIconsReport, renderPreview, themeIconClasses } from './icons.mjs';
import { slug } from './figma.mjs';
import { renderReport, syncTokens } from './sync-tokens.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJETS_DIR = process.env.PROJETS_DIR ?? path.join(ROOT, 'projets');

function args(argv) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i];
        else out._.push(argv[i]);
    }
    return out;
}

const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);

function projectDir(projet) {
    if (!projet || !/^[a-z0-9][a-z0-9-]*$/.test(projet)) throw new Error(`Nom de projet invalide : « ${projet} »`);
    return path.join(PROJETS_DIR, projet);
}

/** Chemin Windows de l'hôte (C:/Users/…/GitHub/…) → chemin monté dans le conteneur (/projects/…). */
function resolveTokensPath(p) {
    const normalized = p.replace(/\\/g, '/');
    const host = process.env.HOST_PROJECTS_DIR?.replace(/\\/g, '/').replace(/\/$/, '');
    const mount = process.env.PROJECTS_MOUNT;
    if (host && mount && normalized.toLowerCase().startsWith(host.toLowerCase() + '/'))
        return path.posix.join(mount, normalized.slice(host.length + 1));
    if (mount && !path.isAbsolute(normalized) && !/^[A-Za-z]:/.test(normalized)) return path.posix.join(mount, normalized);
    return normalized;
}

/** Classes icon-* du thème (twig, css, php, js), hors 01-icons.css, polices et dépendances. */
function scanTheme(root) {
    const usage = new Map();
    const skip = /^(node_modules|vendor|fonts|\..*)$/;
    (function walk(d) {
        let entries;
        try {
            entries = fs.readdirSync(d, { withFileTypes: true });
        } catch {
            return; // dossier illisible : ignoré
        }
        for (const e of entries) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) {
                if (!skip.test(e.name)) walk(p);
            } else if (/\.(twig|css|php|js)$/.test(e.name) && e.name !== '01-icons.css' && !/\.min\./.test(e.name)) {
                for (const name of themeIconClasses(fs.readFileSync(p, 'utf8'))) {
                    const rel = path.relative(root, p).replace(/\\/g, '/');
                    usage.set(name, [...(usage.get(name) ?? []), rel]);
                }
            }
        }
    })(root);
    return usage;
}

function mergeConfig(base, extra) {
    return {
        ...base,
        ...extra,
        aliases: { ...base.aliases, ...extra.aliases },
        ignore: {
            figma: [...(base.ignore?.figma ?? []), ...(extra.ignore?.figma ?? [])],
            css: [...(base.ignore?.css ?? []), ...(extra.ignore?.css ?? [])],
        },
        textStyles: [...(extra.textStyles ?? []), ...(base.textStyles ?? [])],
    };
}

const commands = {
    'icon-ids'({ projet }) {
        const fileJson = readJson(path.join(projectDir(projet), 'figma-file.json'));
        if (!fileJson?.document) throw new Error('figma-file.json absent : lancer d\u2019abord le workflow 01');
        const re = new RegExp(readJson(path.join(ROOT, 'config', 'icons.json')).sets, 'i');
        const ids = [];
        (function walk(n) {
            if (n.type === 'FRAME' && re.test(n.name ?? '')) ids.push(n.id);
            else for (const c of n.children ?? []) walk(c);
        })(fileJson.document);
        if (!ids.length) throw new Error(`Aucun jeu d'icônes (frame « ${re.source} ») dans la maquette`);
        return { ids: ids.join(',') };
    },

    icons({ projet, css, theme }) {
        const dir = projectDir(projet);
        const nodesJson = readJson(path.join(dir, 'figma-icons.json'));
        if (!nodesJson?.nodes) throw new Error(`figma-icons.json absent de ${dir}`);
        const cssPath = css && resolveTokensPath(css);
        if (cssPath && !fs.existsSync(cssPath)) throw new Error(`01-icons.css introuvable : ${cssPath}`);
        // Sans --theme, le thème n'est déduit que si 01-icons.css est à sa place (…/assets/css/01-icons.css) :
        // sinon on remonterait n'importe où (jusqu'à la racine du disque).
        const cssDir = cssPath && path.dirname(cssPath);
        const themeDir = theme
            ? resolveTokensPath(theme)
            : cssDir && path.basename(cssDir) === 'css' && path.basename(path.dirname(cssDir)) === 'assets'
              ? path.join(cssDir, '..', '..')
              : null;
        const themeUsage = themeDir && fs.existsSync(themeDir) ? scanTheme(themeDir) : null;
        const result = buildSprite({
            nodesJson,
            config: readJson(path.join(ROOT, 'config', 'icons.json')),
            css: cssPath ? fs.readFileSync(cssPath, 'utf8') : null,
            themeUsage,
        });
        const out = path.join(dir, 'icons');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'icons-sprite.svg'), result.svg);
        if (result.css != null) fs.writeFileSync(path.join(out, '01-icons.css'), result.css);
        fs.writeFileSync(path.join(out, 'icones.md'), renderIconsReport({ projet, ...result }));
        fs.writeFileSync(path.join(out, 'apercu.html'), renderPreview({ projet, icons: result.icons }));
        return { projet, ...result.stats, pointsAttention: result.warnings.length, themeParcouru: themeUsage ? themeDir : theme ? `introuvable : ${themeDir}` : 'non (01-icons.css hors du dossier assets/css/ d\u2019un thème)', dossier: out };
    },

    elementor({ projet }) {
        const dir = projectDir(projet);
        const out = path.join(dir, 'elementor');
        const lock = path.join(out, '.verrou');
        if (fs.existsSync(lock)) {
            const { genere } = JSON.parse(fs.readFileSync(lock, 'utf8'));
            return { projet, statut: 'déjà généré', genere, message: 'Les modèles Elementor de ce projet ont déjà été générés : rien n\u2019est refait. Supprimer elementor/.verrou pour forcer.' };
        }
        const fileJson = readJson(path.join(dir, 'figma-file.json'));
        if (!fileJson?.document) throw new Error(`figma-file.json absent ou incomplet dans ${dir}`);
        const config = readJson(path.join(ROOT, 'config', 'elementor.json'));
        const found = findPages(fileJson, config);
        if (!found.length) throw new Error(`Aucune frame ne correspond à « ${config.pages} » dans la maquette`);
        fs.mkdirSync(out, { recursive: true });
        const pages = found.map(({ frame }) => {
            const result = buildTemplate(fileJson, frame, config);
            const file = `${slug(frame.name) || 'page'}.json`;
            fs.writeFileSync(path.join(out, file), JSON.stringify(result.template, null, 2));
            return { title: result.template.title, file, ...result };
        });
        fs.writeFileSync(path.join(out, 'rapport.md'), renderElementorReport({ projet, pages }));
        const genere = new Date().toISOString();
        fs.writeFileSync(lock, JSON.stringify({ genere, pages: pages.map((p) => p.file) }, null, 2));
        return { projet, statut: 'généré', pages: pages.map((p) => ({ titre: p.title, fichier: path.join(out, p.file), ...p.stats, pointsAttention: p.warnings.length })), rapport: path.join(out, 'rapport.md') };
    },

    async fig({ projet, fig }) {
        const dir = projectDir(projet);
        const figPath = fig && resolveTokensPath(fig);
        if (!figPath || !fs.existsSync(figPath)) throw new Error(`Fichier .fig introuvable : ${figPath || fig}`);
        const message = await readFig(figPath);
        fs.mkdirSync(dir, { recursive: true });
        const variables = variablesFromFig(message);
        fs.writeFileSync(path.join(dir, 'figma-variables.json'), JSON.stringify(variables));
        fs.writeFileSync(path.join(dir, 'figma-file.json'), JSON.stringify({ source: 'fig', ...documentFromFig(message) }));
        const iconsConfig = readJson(path.join(ROOT, 'config', 'icons.json'));
        fs.writeFileSync(path.join(dir, 'figma-icons.json'), JSON.stringify(iconNodesFromFig(message, iconsConfig.sets)));
        return { projet, source: fig, variables: Object.keys(variables.meta.variables).length, collections: Object.keys(variables.meta.variableCollections).length };
    },

    init({ projet }) {
        const dir = projectDir(projet);
        fs.mkdirSync(dir, { recursive: true });
        return { projet, dossier: dir };
    },

    tokens({ projet, tokens }) {
        const dir = projectDir(projet);
        if (!tokens) throw new Error('Option --tokens manquante (chemin de 00-tokens.css du projet)');
        const tokensPath = resolveTokensPath(tokens);
        if (!fs.existsSync(tokensPath)) throw new Error(`00-tokens.css introuvable : ${tokensPath}`);
        const variablesJson = readJson(path.join(dir, 'figma-variables.json'));
        if (!variablesJson) throw new Error(`figma-variables.json absent de ${dir}`);
        if (variablesJson.error) throw new Error(`Erreur de l'API Figma : ${JSON.stringify(variablesJson)}`);

        const config = mergeConfig(
            readJson(path.join(ROOT, 'config', 'mapping.json')),
            readJson(path.join(dir, 'mapping.json'), {}),
        );
        const previous = readJson(path.join(dir, 'ecarts.json'), { entries: [] }).entries;
        const result = syncTokens({
            css: fs.readFileSync(tokensPath, 'utf8'),
            variablesJson,
            fileJson: readJson(path.join(dir, 'figma-file.json')),
            config,
            previous,
        });

        fs.writeFileSync(path.join(dir, '00-tokens.css'), result.css);
        fs.writeFileSync(
            path.join(dir, 'ecarts.json'),
            JSON.stringify({ projet, source: tokensPath, genere: new Date().toISOString(), stats: result.stats, entries: result.entries }, null, 2),
        );
        fs.writeFileSync(path.join(dir, 'ecarts.md'), renderReport({ projet, ...result }));
        return { projet, ...result.stats, fichiers: ['00-tokens.css', 'ecarts.md', 'ecarts.json'].map((f) => path.join(dir, f)) };
    },
};

try {
    const a = args(process.argv.slice(2));
    const command = commands[a._[0]];
    if (!command) throw new Error(`Commande inconnue. Disponibles : ${Object.keys(commands).join(', ')}`);
    console.log(JSON.stringify(await command(a), null, 2));
} catch (err) {
    console.error(err.message);
    process.exit(1);
}
