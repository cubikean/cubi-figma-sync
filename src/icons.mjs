/**
 * Sprite d'icônes : composants Figma des jeux d'icônes → assets/fonts/icons-sprite.svg
 * (format du thème Cubi) + assets/css/01-icons.css régénéré en entier.
 * Figma fait foi : une icône = un composant nommé dans un jeu d'icônes ; pas d'alias,
 * rien n'est repris de l'ancien sprite. Seuls les branchements du thème (config hooks) s'ajoutent.
 *
 * Format du sprite (utilisé en masque CSS : url("../fonts/icons-sprite.svg#arrow-down")) :
 *   <defs> un <symbol id="inodia_icon_arrow_down" viewBox="0 0 l h"> par icône, cadré au plus juste
 *   puis, empilées verticalement (écart de 2), <view id="arrow-down"> + <use href="#inodia_icon_…">
 */
import { fmt } from './convert.mjs';

/* ------------------------------------------------------------------ */
/* Noms                                                                */
/* ------------------------------------------------------------------ */

const snake = (s) =>
    s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
const kebab = (s) => snake(s).replace(/_/g, '-');

/* ------------------------------------------------------------------ */
/* Géométrie                                                           */
/* ------------------------------------------------------------------ */

const IDENTITY = [1, 0, 0, 1, 0, 0]; // a b c d e f : x' = a x + c y + e ; y' = b x + d y + f
const multiply = (m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
];
const fromRelative = (t) => (t ? [t[0][0], t[1][0], t[0][1], t[1][1], t[0][2], t[1][2]] : IDENTITY);
const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Chemin SVG absolu (M L Q C Z, format de l'API Figma) → [{ cmd, points }] */
export function parsePath(d) {
    const tokens = d.match(/[MLQCZmlqcz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
    const arity = { M: 1, L: 1, Q: 2, C: 3, Z: 0 };
    const out = [];
    let cmd = null;
    for (let i = 0; i < tokens.length; ) {
        if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++].toUpperCase();
        if (!(cmd in arity)) throw new Error(`commande de tracé non gérée : ${cmd}`);
        const points = [];
        for (let k = 0; k < arity[cmd]; k++, i += 2) points.push([Number(tokens[i]), Number(tokens[i + 1])]);
        out.push({ cmd, points });
        if (cmd === 'Z') continue;
        if (cmd === 'M') cmd = 'L';
    }
    return out;
}

/** Valeurs extrêmes d'une courbe de Bézier (1D) sur [0, 1]. */
function extrema(p) {
    const at = (t) => {
        const u = 1 - t;
        return p.length === 3 ? u * u * p[0] + 2 * u * t * p[1] + t * t * p[2] : u * u * u * p[0] + 3 * u * u * t * p[1] + 3 * u * t * t * p[2] + t * t * t * p[3];
    };
    const ts = [];
    if (p.length === 3) {
        const den = p[0] - 2 * p[1] + p[2];
        if (den) ts.push((p[0] - p[1]) / den);
    } else {
        const a = -p[0] + 3 * p[1] - 3 * p[2] + p[3];
        const b = 2 * (p[0] - 2 * p[1] + p[2]);
        const c = p[1] - p[0];
        if (Math.abs(a) < 1e-12) {
            if (b) ts.push(-c / b);
        } else {
            const disc = b * b - 4 * a * c;
            if (disc >= 0) ts.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a));
        }
    }
    return [p[0], p.at(-1), ...ts.filter((t) => t > 0 && t < 1).map(at)];
}

function bounds(shapes) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const add = (xs, ys) => {
        x0 = Math.min(x0, ...xs);
        x1 = Math.max(x1, ...xs);
        y0 = Math.min(y0, ...ys);
        y1 = Math.max(y1, ...ys);
    };
    for (const { segments } of shapes) {
        let cur = [0, 0];
        let start = [0, 0];
        for (const { cmd, points } of segments) {
            if (cmd === 'Z') {
                cur = start;
                continue;
            }
            if (cmd === 'M') start = points[0];
            const curve = [cur, ...points];
            if (cmd === 'M' || cmd === 'L') add([points[0][0]], [points[0][1]]);
            else add(extrema(curve.map((p) => p[0])), extrema(curve.map((p) => p[1])));
            cur = points.at(-1);
        }
    }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Formes remplies d'un composant icône, dans le repère du composant. */
function collectShapes(node, matrix, shapes) {
    if (node.visible === false) return;
    const add = (list, rule) => {
        for (const g of list ?? []) {
            const segments = parsePath(g.path).map(({ cmd, points }) => ({ cmd, points: points.map((p) => apply(matrix, p)) }));
            shapes.push({ segments, rule: rule ?? (g.windingRule === 'EVENODD' ? 'evenodd' : 'nonzero') });
        }
    };
    if (node.fills === undefined || node.fills.length) add(node.fillGeometry);
    if (node.strokes?.length) add(node.strokeGeometry, 'nonzero');
    for (const c of node.children ?? []) collectShapes(c, multiply(matrix, fromRelative(c.relativeTransform)), shapes);
}

function toPath(segments, dx, dy, decimals) {
    return segments
        .map(({ cmd, points }) => [cmd, ...points.flatMap(([x, y]) => [fmt(x - dx, decimals), fmt(y - dy, decimals)])].join(' '))
        .join(' ')
        .replace(/ ([MLQCZ])/g, '$1')
        .replace(/([MLQC]) /g, '$1');
}

/* ------------------------------------------------------------------ */
/* Sprite existant (lecture, pour les tests et la comparaison)        */
/* ------------------------------------------------------------------ */

/** Sprite → Map(id de view → { symbolId, symbol (balise complète), width, height }) */
export function parseSprite(svg) {
    const symbols = new Map();
    for (const m of svg.matchAll(/<symbol\b[^>]*>[\s\S]*?<\/symbol>/g)) {
        const id = m[0].match(/\bid="([^"]+)"/)?.[1];
        if (id) symbols.set(id, m[0]);
    }
    const out = new Map();
    for (const m of svg.matchAll(/<view\s+id="([^"]+)"\s+viewBox="([^"]+)"\s*\/>\s*<use\s+href="#([^"]+)"/g)) {
        const [, , w, h] = m[2].split(/[\s,]+/).map(Number);
        if (symbols.has(m[3])) out.set(m[1], { symbolId: m[3], symbol: symbols.get(m[3]), width: w, height: h });
    }
    return out;
}

/** Identifiants de view utilisés dans un 01-icons.css (icons-sprite.svg#arrow-down → arrow-down). */
export const cssViews = (css) => new Set([...css.matchAll(/icons-sprite\.svg#([\w-]+)/g)].map((m) => m[1]));

/** Classes icon-* présentes dans un fichier du thème (twig, css, php, js), ramenées au nom snake. */
export const themeIconClasses = (text) =>
    new Set([...text.matchAll(/(?<![\w-])icon-([a-z0-9][a-z0-9_-]*[a-z0-9]|[a-z0-9])(?![\w-])/gi)].map((m) => snake(m[1])));

/* ------------------------------------------------------------------ */
/* 01-icons.css : entièrement généré depuis Figma                      */
/* ------------------------------------------------------------------ */

const CSS_HEADER = `/**
 * Cubi — Icon glyphs
 *
 * Layer: variables
 * Fichier généré depuis Figma par cubi-figma-sync (commande icons) : Figma fait foi.
 * Une règle par icône du sprite ; les branchements du thème (owl, swiper, details…)
 * viennent de config/icons.json (hooks).
 * Glyphs are decorative: always pair icons with text.
 *
 * Usage: <i class="inodia-icons icon-arrow_right"></i>
 */
`;

function cssRule(icon, hook = {}) {
    const classes = icon.snake.includes('_') ? `.inodia-icons:is(.icon-${icon.snake}, .icon-${icon.kebab})` : `.inodia-icons.icon-${icon.kebab}`;
    const main = hook.where?.length ? `:where(${[classes, ...hook.where].join(', ')}):before` : `${classes}:before`;
    const selectors = [main, ...(hook.selectors ?? [])];
    const comment = hook.comment ? `    /* ${hook.comment} */\n` : '';
    return `${comment}    ${selectors.join(',\n    ')} {
        content: "";
        aspect-ratio: 1;
        width: ${hook.width ?? 'var(--inodia-icon-width)'};
        height: auto;
        background-color: currentColor;
        display: ${hook.display ?? 'inline-block'};
        -webkit-mask: url("../fonts/icons-sprite.svg#${icon.kebab}") no-repeat center / contain;
        mask: url("../fonts/icons-sprite.svg#${icon.kebab}") no-repeat center / contain;
    }`;
}

function utilityRules(utilities = {}) {
    return Object.entries(utilities).map(
        ([sel, decls]) => `    ${sel} {\n${Object.entries(decls).map(([p, v]) => `        ${p}: ${v};`).join('\n')}\n    }`,
    );
}

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

const NAME_OK = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/**
 * @param {object} p
 * @param {object} p.nodesJson     réponse /nodes?ids=…&geometry=paths (jeux d'icônes)
 * @param {object} p.config        config/icons.json
 * @param {string} [p.css]         01-icons.css actuel du thème (comparaison seulement)
 * @param {Map<string,string[]>} [p.themeUsage]  classe snake → fichiers du thème qui l'utilisent
 */
export function buildSprite({ nodesJson, config, css, themeUsage }) {
    const setRe = new RegExp(config.sets, 'i');
    const excluded = (name) => (config.excludeSets ?? []).some((p) => new RegExp(p, 'i').test(name));
    const generic = config.genericNames ? new RegExp(config.genericNames, 'i') : null;
    const warnings = [];
    const icons = [];
    const seen = new Set();

    (function walk(node, group) {
        if (node.visible === false) return;
        const here = node.type === 'FRAME' && setRe.test(node.name) ? node.name : group;
        if (node.type === 'COMPONENT' && here) {
            if (excluded(here) || seen.has(node.id)) return;
            seen.add(node.id);
            const name = snake(node.name);
            if (!name || generic?.test(node.name.trim())) {
                warnings.push(`icône au nom générique « ${node.name} » (${here}, id ${node.id}) : ignorée, la renommer dans Figma`);
                return;
            }
            if (!NAME_OK.test(node.name)) warnings.push(`icône « ${node.name} » renommée en \`${name}\` : l'écrire ainsi dans Figma (minuscules, mots séparés par _)`);
            if (icons.some((i) => i.snake === name)) {
                warnings.push(`icône « ${node.name} » en double (${name}, id ${node.id}) : seule la première est gardée`);
                return;
            }
            const shapes = [];
            for (const c of node.children ?? []) collectShapes(c, fromRelative(c.relativeTransform), shapes);
            if (!shapes.length) {
                warnings.push(`icône « ${node.name} » sans tracé exploitable : ignorée`);
                return;
            }
            icons.push({ figma: node.name, id: node.id, group: here, snake: name, kebab: kebab(name), shapes, box: bounds(shapes) });
            return;
        }
        for (const c of node.children ?? []) walk(c, here);
    })({ children: Object.values(nodesJson?.nodes ?? {}).map((n) => n.document).filter(Boolean) }, null);

    const decimals = config.decimals ?? 4;
    const size = (v) => fmt(v, 2);
    const entries = icons.map((icon) => {
        const { x, y, width, height } = icon.box;
        const paths = icon.shapes.map(
            (s) => `            <path d="${toPath(s.segments, x, y, decimals)}" fill-rule="${s.rule}" clip-rule="${s.rule}" fill="currentColor" />`,
        );
        return {
            ...icon,
            width: Number(size(width)),
            height: Number(size(height)),
            symbolId: `inodia_icon_${icon.snake}`,
            symbol: `<symbol viewBox="0 0 ${size(width)} ${size(height)}" id="inodia_icon_${icon.snake}">\n${paths.join('\n')}\n        </symbol>`,
        };
    });

    /* Sprite */
    const gap = config.gap ?? 2;
    let y = 0;
    const views = [];
    for (const e of entries) {
        views.push(`    <view id="${e.kebab}" viewBox="0 ${fmt(y, 2)} ${e.width} ${e.height}"/>`);
        views.push(`    <use href="#${e.symbolId}" x="0" y="${fmt(y, 2)}" width="${e.width}" height="${e.height}"/>`);
        y += Math.ceil(e.height) + gap;
    }
    const width = Math.ceil(Math.max(0, ...entries.map((e) => e.width)));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${Math.max(0, y - gap)}">
    <defs>
        ${entries.map((e) => e.symbol).join('\n        ')}
    </defs>
${views.join('\n')}
</svg>
`;

    /* CSS : une règle par icône Figma + branchements du thème */
    const hooks = config.hooks ?? {};
    const names = new Set(entries.map((e) => e.snake));
    const rules = entries.map((e) => cssRule(e, hooks[e.snake]));
    for (const [name, hook] of Object.entries(hooks)) {
        if (names.has(name)) continue;
        if (hook.always) {
            rules.push(cssRule({ snake: name, kebab: kebab(name) }, hook));
            warnings.push(`**l'icône \`${name}\` manque dans Figma** alors que sa règle est obligatoire (${[...(hook.where ?? []), ...(hook.selectors ?? [])].join(', ')}) : règle écrite quand même, mais le masque #${kebab(name)} est vide tant que l'icône n'est pas ajoutée dans Figma`);
        } else warnings.push(`branchement config/icons.json « ${name} » sans icône Figma : non écrit (${[...(hook.where ?? []), ...(hook.selectors ?? [])].join(', ')})`);
    }
    const cssOut = `${CSS_HEADER}
@layer variables {

${[...utilityRules(config.utilities), ...rules].join('\n')}
}
`;

    /* Comparaison avec le 01-icons.css actuel du thème */
    const before = css ? new Set([...cssViews(css)].map(snake)) : null;
    const removed = before ? [...before].filter((n) => !names.has(n) && !hooks[n]?.always) : [];
    for (const e of entries) e.css = !before ? 'règle générée' : before.has(e.snake) ? 'déjà dans le thème' : 'nouvelle';

    /* Classes icon-* utilisées dans le thème sans icône Figma */
    const ignore = new Set((config.ignoreClasses ?? []).map(snake));
    const orphans = [];
    for (const [name, files] of themeUsage ?? []) {
        if (names.has(name) || ignore.has(name) || hooks[name]?.always) continue;
        orphans.push(name);
        warnings.push(`le thème utilise \`icon-${name}\` (${files.join(', ')}) mais Figma n'a pas d'icône « ${name} » : l'ajouter dans Figma ou modifier le thème`);
    }
    if (removed.length) warnings.push(`icônes du 01-icons.css actuel absentes de Figma, donc retirées : ${removed.map((n) => `\`${n}\``).join(', ')}`);

    return {
        svg,
        css: cssOut,
        icons: entries,
        warnings,
        removed,
        stats: { figma: entries.length, nouvelles: before ? entries.filter((e) => !before.has(e.snake)).length : entries.length, retirees: removed.length, orphelinesTheme: orphans.length },
    };
}

/** Page d'aperçu : chaque icône affichée comme dans le thème (masque CSS sur le sprite). */
export function renderPreview({ projet, icons }) {
    const cells = icons
        .map((i) => `<figure><span style="--icon:url('icons-sprite.svg#${i.kebab}')"></span><figcaption>${i.kebab}</figcaption></figure>`)
        .join('\n');
    return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>Icônes — ${projet}</title>
<style>
body { font: 14px system-ui, sans-serif; margin: 2rem; color: #1a1a2e; }
main { display: grid; grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr)); gap: 1rem; }
figure { margin: 0; padding: 1rem; border: 1px solid #ddd; border-radius: .5rem; text-align: center; }
span { display: block; width: 2rem; aspect-ratio: 1; margin: 0 auto .5rem; background: currentColor;
  -webkit-mask: var(--icon) no-repeat center / contain; mask: var(--icon) no-repeat center / contain; }
figure:hover { color: #0a7cc4; }
</style></head><body>
<h1>Icônes — ${projet}</h1><p>${icons.length} icônes. Ouvrir ce fichier à côté de icons-sprite.svg.</p>
<main>
${cells}
</main></body></html>
`;
}

export function renderIconsReport({ projet, icons, warnings, stats, date = new Date() }) {
    const rows = icons.map(
        (i) => `| ${i.figma} | ${i.group} | \`icon-${i.snake}\` | \`#${i.kebab}\` | ${i.width}×${i.height} | ${i.css} |`,
    );
    return `# Sprite d'icônes — ${projet}

Généré le ${date.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.

${stats.figma} icônes depuis Figma, ${stats.nouvelles} nouvelles par rapport au thème, ${stats.retirees} retirées${stats.orphelinesTheme ? `, **${stats.orphelinesTheme} classes du thème sans icône Figma**` : ''}.

\`01-icons.css\` est régénéré en entier depuis Figma : ne pas le modifier à la main.

**À copier dans le thème** : \`icons-sprite.svg\` → \`assets/fonts/\`, \`01-icons.css\` → \`assets/css/\`.
Utilisation : \`<i class="inodia-icons icon-arrow_down"></i>\` (icône décorative : toujours accompagnée d'un texte).

| Figma | Groupe | Classe | Id dans le sprite | Taille | Thème |
| --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## Points d'attention

${warnings.length ? warnings.map((w) => `- ${w}`).join('\n') : '_Aucun._'}
`;
}
