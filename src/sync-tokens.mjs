/**
 * Étape 2 : variables Figma → 00-tokens.css.
 *
 * Règles validées :
 * - le CSS fait foi pour la LISTE et le NOM des variables ; Figma fournit les VALEURS ;
 * - une variable Figma inconnue du CSS n'est jamais ajoutée automatiquement : elle est listée
 *   (avec la ligne CSS prête à coller) pour décision ;
 * - les valeurs de survol / actif viennent aussi de Figma ;
 * - une variable CSS dérivée d'autres variables (var(), oklch(from …)) n'est jamais écrasée.
 *
 * Organisation Figma prise en charge (fichier modèle Cubi) : primitives avec modes
 * Light/Dark ou valeurs brutes → tokens sans mode (alias) et Responsive Desktop/Mobile.
 * Les modes sont donc résolus à travers les alias.
 */
import { colorToCss, fluid, fmt, parseClamp, rem, sameValue } from './convert.mjs';
import { parseTokens, replaceToken } from './css-tokens.mjs';
import { readTextStyles, readVariables, slug } from './figma.mjs';

/* ------------------------------------------------------------------ */
/* Correspondance nom Figma → variable CSS                             */
/* ------------------------------------------------------------------ */

const COLOR_PREFIX = /^(colou?rs?|couleurs?)-/;
const segments = (name) => name.split('/').map(slug).filter(Boolean);
const codeToken = (v) => v.codeSyntax?.match(/--[A-Za-z0-9_-]+/)?.[0];

function candidateNames(v) {
    const parts = segments(v.name);
    const paths = [...new Set([parts.join('-'), parts.slice(-2).join('-'), parts.at(-1)])];
    const names = [];
    for (const p of paths) {
        const bare = p.replace(COLOR_PREFIX, '');
        names.push(p, bare);
        if (v.type === 'COLOR') names.push(`${p}-color`, `${bare}-color`);
    }
    return [...new Set(names)].map((n) => `--${n}`);
}

/** Nom CSS proposé pour une variable Figma sans équivalent. */
function suggestedName(v) {
    const fromCode = codeToken(v);
    if (fromCode) return fromCode;
    const base = segments(v.name).slice(-1).join('-').replace(COLOR_PREFIX, '');
    return `--${base}${v.type === 'COLOR' && !base.endsWith('-color') ? '-color' : ''}`;
}

/** → { token, how } ; how = alias (mapping.json) | code-syntax (Figma) | nom (identique) | devinée */
function matchToken(v, tokens, config) {
    const alias = config.aliases?.[v.name];
    if (alias) return tokens.has(alias) ? { token: alias, how: 'alias' } : null;
    const code = codeToken(v);
    if (code) return tokens.has(code) ? { token: code, how: 'code-syntax' } : null;
    const exact = `--${segments(v.name).join('-')}`;
    if (tokens.has(exact)) return { token: exact, how: 'nom' };
    const guess = candidateNames(v).find((n) => tokens.has(n));
    return guess ? { token: guess, how: 'devinée' } : null;
}

function levenshtein(a, b) {
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let prev = d[0];
        d[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const tmp = d[j];
            d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
            prev = tmp;
        }
    }
    return d[b.length];
}

/** Variable CSS au nom proche (faute de frappe, mot en plus…), ou null. */
function nearestToken(name, figmaName, tokens) {
    let best = null;
    let score = Infinity;
    for (const t of tokens.keys()) {
        const r = levenshtein(name, t) / Math.max(name.length, t.length);
        if (r < score) [best, score] = [t, r];
    }
    if (score <= 0.3) return best;
    const words = (s) => new Set(s.replace(/^--/, '').split('-').filter(Boolean));
    const wanted = words(slug(figmaName.split('/').at(-1)));
    if (wanted.size >= 2)
        for (const t of tokens.keys()) if ([...wanted].every((w) => words(t).has(w))) return t;
    return null;
}

/* ------------------------------------------------------------------ */
/* Valeur CSS d'une variable Figma                                     */
/* ------------------------------------------------------------------ */

const FONT_WEIGHTS = {
    thin: 100, hairline: 100, extralight: 200, 'extra-light': 200, ultralight: 200,
    light: 300, regular: 400, normal: 400, book: 400, medium: 500,
    semibold: 600, 'semi-bold': 600, demibold: 600, bold: 700,
    extrabold: 800, 'extra-bold': 800, heavy: 800, black: 900,
};

/**
 * Résout un alias Figma pour un rôle (light, dark, desktop, mobile) : la cible est lue dans le
 * même rôle si sa collection l'a, sinon dans son mode par défaut.
 * Avec `keepMapped`, une cible qui a un équivalent CSS donne { alias: '--x' } (→ var(--x)).
 */
function resolve(raw, role, ctx, selfToken, keepMapped = true, depth = 0) {
    if (raw?.type !== 'VARIABLE_ALIAS') return { value: raw };
    const target = ctx.byId.get(raw.id);
    if (!target || depth > 10) return { missing: true };
    const mapped = ctx.mapping.get(target.id);
    if (keepMapped && mapped && mapped.token !== selfToken) return { alias: mapped.token };
    return resolve(target.values[role] ?? target.defaultValue, role, ctx, selfToken, keepMapped, depth + 1);
}

function unitOf(current) {
    if (current == null) return 'rem';
    if (/^clamp\(|^-?[\d.]+rem$/.test(current)) return 'rem';
    if (/^-?[\d.]+px$/.test(current)) return 'px';
    if (/^-?[\d.]+%$/.test(current)) return '%';
    if (/^-?[\d.]+$/.test(current)) return 'none';
    return null;
}

const isDerived = (value) => /var\(|\bfrom\b/.test(value ?? '');

/**
 * → { value, primary, rich, notes } ou { error }
 *   primary : la valeur desktop / claire seule (pour reconnaître un doublon sans mode)
 *   rich    : la variable porte deux valeurs distinctes (clair ≠ sombre, desktop ≠ mobile)
 */
function buildValue(v, current, token, ctx) {
    const notes = [];
    const at = (role, keepMapped = true) =>
        resolve(v.values[role] ?? v.defaultValue, role, ctx, token, keepMapped);

    if (v.type === 'COLOR') {
        const css = (r) => (r.alias ? `var(${r.alias})` : r.missing || !r.value ? null : colorToCss(r.value));
        const L = css(at('light'));
        const D = css(at('dark'));
        if (!L || !D) return { error: 'alias Figma vers une variable introuvable' };
        const distinct = L !== D && !sameValue(L, D);
        const lightDark = /^light-dark\(/.test(current ?? '') || (current == null && distinct);
        if (lightDark) return { value: `light-dark(${L}, ${D})`, primary: L, rich: distinct, notes };
        if (distinct) notes.push('Figma a une valeur claire et une sombre, le CSS une seule : valeur claire retenue');
        return { value: L, primary: L, rich: distinct, notes };
    }

    if (v.type === 'FLOAT') {
        let desktop = at('desktop');
        let mobile = at('mobile');
        if (desktop.missing || mobile.missing) return { error: 'alias Figma vers une variable introuvable' };
        if (desktop.alias && desktop.alias === mobile.alias) {
            const value = `var(${desktop.alias})`;
            return { value, primary: value, rich: false, notes };
        }
        if (desktop.alias || mobile.alias) {
            desktop = at('desktop', false);
            mobile = at('mobile', false);
        }
        const unit = unitOf(current);
        if (!unit) return { error: `format CSS non géré automatiquement (« ${current} »)` };
        const d = desktop.value;
        const m = mobile.value;
        const desktopOnly = [token, ctx.near].some((t) => (ctx.config.desktopOnly ?? []).includes(t));
        if (unit === 'rem') {
            const value = !desktopOnly && d !== m ? fluid(m, d, ctx.config.viewport) : rem(d);
            return { value, primary: rem(d), rich: d !== m && !desktopOnly, notes };
        }
        let n = d;
        if (unit === 'none' && token === '--line-height' && n > 10) {
            n /= 100;
            notes.push(`interligne Figma en % (${d}) converti en ${fmt(n, 3)}`);
        }
        const value = unit === 'none' ? fmt(n, 3) : `${fmt(n)}${unit}`;
        return { value, primary: value, rich: false, notes };
    }

    if (v.type === 'STRING' && unitOf(current) === 'none') {
        const raw = at('desktop', false).value;
        const weight = FONT_WEIGHTS[slug(String(raw))];
        if (weight) return { value: String(weight), primary: String(weight), rich: false, notes };
        return { error: `valeur texte « ${raw} » non convertible en nombre` };
    }

    return { error: `type ${v.type} non synchronisé` };
}

/** Affichage court d'une valeur Figma, pour les variables en lecture seule. */
function display(v, ctx) {
    const r = resolve(v.defaultValue, 'light', ctx, null, false);
    if (r.value == null) return '';
    if (v.type === 'COLOR') return colorToCss(r.value);
    return typeof r.value === 'string' ? `"${r.value}"` : String(r.value);
}

/* ------------------------------------------------------------------ */
/* Comparaison                                                         */
/* ------------------------------------------------------------------ */

const KEEP = ['traité', 'ignoré'];
const DEFAULT_STATUS = {
    valeur: 'appliqué',
    info: 'info',
    'figma-seul': 'à traiter',
    'css-seul': 'à traiter',
    incertain: 'à vérifier',
    avertissement: 'à traiter',
};

function ignoredVariable(v, config) {
    const f = config.figma ?? {};
    if ((config.ignore?.figma ?? []).includes(v.name)) return true;
    if ((f.ignoreCollections ?? []).some((p) => new RegExp(p, 'i').test(v.collection))) return true;
    return (f.ignoreNames ?? []).some((p) => new RegExp(p, 'i').test(v.name));
}

/**
 * @param {object} p
 * @param {string} p.css                contenu de 00-tokens.css de référence
 * @param {object} p.variablesJson      réponse /variables/local
 * @param {object} [p.fileJson]         réponse /files/:key (pour les Text Styles)
 * @param {object} p.config             config/mapping.json (+ surcharge projet)
 * @param {object[]} [p.previous]       ecarts.json précédent (statuts déjà décidés)
 */
export function syncTokens({ css, variablesJson, fileJson, config, previous = [] }) {
    const tokens = parseTokens(css);
    const ignoredCss = new Set(config.ignore?.css ?? []);
    const readOnly = new Set(config.readOnly ?? []);
    const all = readVariables(variablesJson, config);
    const remote = all.filter((v) => v.remote || v.collection === '?');
    const vars = all.filter((v) => !remote.includes(v) && !ignoredVariable(v, config));

    // Les alias sont résolus sur toutes les variables (primitives comprises)
    const mapping = new Map();
    for (const v of vars) {
        const m = matchToken(v, tokens, config);
        if (m) mapping.set(v.id, m);
    }
    const ctx = { byId: new Map(all.map((v) => [v.id, v])), mapping, config };

    const entries = [];
    const changes = new Map();
    const usedBy = new Map();
    let identical = 0;
    const add = (e) => entries.push(e);

    const apply = (token, value, source) => {
        const current = tokens.get(token);
        if (sameValue(current, value)) identical++;
        else {
            changes.set(token, value);
            add({ categorie: 'valeur', token, figma: source, css: current, propose: value });
        }
    };

    /* Regroupement : plusieurs variables Figma peuvent viser la même variable CSS */
    const groups = new Map();
    const unmatched = [];
    for (const v of vars) {
        if (v.unknownModes.length)
            add({ categorie: 'avertissement', figma: v.name, note: `modes non reconnus dans « ${v.collection} » : ${v.unknownModes.join(', ')} (voir "modes" dans mapping.json)` });
        const m = mapping.get(v.id);
        if (m) {
            if (!groups.has(m.token)) groups.set(m.token, []);
            groups.get(m.token).push({ v, how: m.how });
        } else if (codeToken(v) || ['COLOR', 'FLOAT'].includes(v.type)) unmatched.push(v);
    }

    for (const [token, candidates] of groups) {
        const current = tokens.get(token);
        usedBy.set(token, candidates.map((c) => c.v.name).join(', '));
        for (const c of candidates)
            if (c.how === 'devinée')
                add({ categorie: 'incertain', token, figma: c.v.name, note: 'pas de Code syntax : correspondance déduite du nom, à confirmer en renseignant le Code syntax › Web' });

        if (readOnly.has(token)) {
            add({ categorie: 'info', token, figma: candidates[0].v.name, css: current, propose: display(candidates[0].v, ctx), note: 'lecture seule : non modifiée par la synchronisation' });
            continue;
        }

        const built = candidates.map((c) => ({ c, b: buildValue(c.v, current, token, ctx) }));
        for (const { c, b } of built)
            if (b.error) add({ categorie: 'avertissement', token, figma: c.v.name, css: current, note: b.error });
        const ok = built.filter((x) => !x.b.error).sort((x, y) => Number(y.b.rich) - Number(x.b.rich));
        if (!ok.length) continue;
        const [best, ...others] = ok;

        for (const o of others)
            if (!sameValue(o.b.value, best.b.value) && !sameValue(o.b.value, best.b.primary))
                add({ categorie: 'avertissement', token, figma: o.c.v.name, css: best.b.value, propose: o.b.value, note: `conflit : « ${o.c.v.name} » donne ${o.b.value} alors que « ${best.c.v.name} » donne ${best.b.value} (valeur retenue). Vérifier le Code syntax de « ${o.c.v.name} ».` });

        if (isDerived(current) && !sameValue(current, best.b.value)) {
            add({ categorie: 'info', token, figma: best.c.v.name, css: current, propose: best.b.value, note: 'dérivée d’autres variables dans le CSS : non modifiée (le CSS fait foi)' });
            continue;
        }
        apply(token, best.b.value, best.c.v.name);
        for (const note of best.b.notes) add({ categorie: 'avertissement', token, figma: best.c.v.name, note });
    }

    for (const v of unmatched) {
        const token = suggestedName(v);
        const near = nearestToken(token, v.name, tokens);
        const built = buildValue(v, null, token, { ...ctx, near });
        const why = codeToken(v) ? `Code syntax ${token} absent du CSS` : 'pas de Code syntax';
        add({
            categorie: 'figma-seul',
            figma: v.name,
            collection: v.collection,
            token,
            propose: built.value,
            proche: near,
            note: built.error ?? (near ? `${why}. Nom proche dans le CSS : ${near} ?` : `${why} : à ajouter au CSS ou à renommer dans Figma`),
        });
    }

    /* Text Styles : interligne du texte courant ; taille si elle n'est pas liée à une variable */
    const componentStyles = [];
    for (const s of readTextStyles(fileJson)) {
        const source = `Text style « ${s.name} »`;
        const rule = (config.textStyles ?? []).find((r) => new RegExp(r.match, 'i').test(slug(s.name.split('/').at(-1))));
        if (!rule) {
            componentStyles.push(`${s.name} (${s.fontSize}px)`);
            continue;
        }
        if (rule.lineHeight && s.lineHeightPct && tokens.has('--line-height') && !usedBy.has('--line-height')) {
            usedBy.set('--line-height', source);
            apply('--line-height', fmt(s.lineHeightPct / 100, 3), source);
        }
        const { token } = rule;
        if (s.boundFontSize || usedBy.has(token)) continue;
        if (!tokens.has(token)) {
            add({ categorie: 'figma-seul', figma: source, token, propose: rem(s.fontSize), note: `${token} absente du CSS` });
            continue;
        }
        usedBy.set(token, source);
        const clamp = parseClamp(tokens.get(token));
        if (clamp) {
            add({ categorie: 'avertissement', token, figma: source, note: `taille non liée à une variable Desktop/Mobile : valeur mobile reprise du CSS (${clamp.mobilePx}px)` });
            apply(token, fluid(clamp.mobilePx, s.fontSize, config.viewport), source);
        } else apply(token, rem(s.fontSize), source);
    }

    if (componentStyles.length)
        add({ categorie: 'info', figma: `${componentStyles.length} Text Styles de composants`, note: `sans variable CSS associée (normal) : ${componentStyles.join(', ')}` });
    if (remote.length)
        add({ categorie: 'info', figma: `${remote.length} variables distantes`, note: `issues d'autres bibliothèques Figma, ignorées : ${remote.map((v) => v.name).join(', ')}. À détacher ou supprimer dans le fichier si elles ne servent plus.` });

    /* Variables CSS sans source Figma */
    for (const [token, value] of tokens) {
        if (usedBy.has(token) || ignoredCss.has(token)) continue;
        const derived = isDerived(value);
        add({
            categorie: derived ? 'info' : 'css-seul',
            token,
            css: value,
            note: derived ? 'dérivée d’autres variables : normal qu’elle soit absente de Figma' : 'absente de Figma : la créer dans Figma (avec son Code syntax) ou l’ignorer',
        });
    }

    /* Statuts : on garde les décisions déjà prises (traité / ignoré) */
    const prev = new Map(previous.map((e) => [e.id, e]));
    for (const e of entries) {
        e.id = `${e.categorie}:${e.token ?? e.figma}:${e.figma ?? ''}`;
        const before = prev.get(e.id);
        e.statut = before && KEEP.includes(before.statut) ? before.statut : DEFAULT_STATUS[e.categorie];
        if (before?.commentaire) e.commentaire = before.commentaire;
    }

    let out = css;
    for (const [token, value] of changes) out = replaceToken(out, token, value);

    const count = (c) => entries.filter((e) => e.categorie === c).length;
    const stats = {
        variablesFigma: vars.length,
        variablesCss: tokens.size,
        identiques: identical,
        modifiees: changes.size,
        figmaSeules: count('figma-seul'),
        cssSeules: count('css-seul'),
        incertaines: count('incertain'),
        avertissements: count('avertissement'),
        aTraiter: entries.filter((e) => ['à traiter', 'à vérifier'].includes(e.statut)).length,
    };
    return { css: out, entries, stats };
}

/* ------------------------------------------------------------------ */
/* Rapport Markdown                                                    */
/* ------------------------------------------------------------------ */

const cell = (s) => (s == null || s === '' ? '' : String(s).replace(/\|/g, '\\|').replace(/\n/g, ' '));
const code = (s) => (s ? `\`${cell(s)}\`` : '');

function table(rows, columns) {
    if (!rows.length) return '_Aucun._\n';
    const head = `| ${columns.map((c) => c[0]).join(' | ')} |\n| ${columns.map(() => '---').join(' | ')} |\n`;
    return head + rows.map((r) => `| ${columns.map((c) => c[1](r)).join(' | ')} |`).join('\n') + '\n';
}

export function renderReport({ projet, entries, stats, date = new Date() }) {
    const pick = (c) => entries.filter((e) => e.categorie === c);
    const statut = (e) => (e.statut === 'traité' || e.statut === 'ignoré' ? `~~${e.statut}~~` : e.statut);
    return `# Écarts Figma ↔ 00-tokens.css — ${projet}

Généré le ${date.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.

| Variables Figma | Variables CSS | Identiques | Modifiées | Figma seules | CSS seules | Incertaines | Avertissements | **À traiter** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ${stats.variablesFigma} | ${stats.variablesCss} | ${stats.identiques} | ${stats.modifiees} | ${stats.figmaSeules} | ${stats.cssSeules} | ${stats.incertaines} | ${stats.avertissements} | **${stats.aTraiter}** |

## Comment traiter un écart

- **Variable Figma sans équivalent CSS** : soit corriger son *Code syntax › Web* dans Figma (nom proche proposé), soit ajouter la ligne proposée dans le bloc « Client-specific variables » de 00-tokens.css.
- **Variable CSS absente de Figma** : la créer dans Figma avec son *Code syntax › Web*, ou l'ignorer.
- **Correspondance incertaine** : renseigner le *Code syntax › Web* de la variable dans Figma.
- **Conflit** : plusieurs variables Figma ont le même *Code syntax* mais des valeurs différentes ; corriger celle qui est fausse.
- Une fois un écart réglé ou volontairement laissé, passer son \`statut\` à \`traité\` ou \`ignoré\` dans **ecarts.json** : il ne réapparaîtra plus comme « à traiter ». Relancer ensuite la synchronisation.

## 1. Variables Figma sans équivalent CSS

${table(pick('figma-seul'), [
        ['Figma', (e) => cell(e.figma)],
        ['Collection', (e) => cell(e.collection)],
        ['Ligne CSS proposée', (e) => (e.propose ? code(`${e.token}: ${e.propose};`) : code(e.token))],
        ['Note', (e) => cell(e.note)],
        ['Statut', statut],
    ])}
## 2. Variables CSS absentes de Figma

${table(pick('css-seul'), [
        ['Variable', (e) => code(e.token)],
        ['Valeur CSS', (e) => code(e.css)],
        ['Statut', statut],
    ])}
## 3. Correspondances incertaines

${table(pick('incertain'), [
        ['Figma', (e) => cell(e.figma)],
        ['Variable CSS retenue', (e) => code(e.token)],
        ['Statut', statut],
    ])}
## 4. Avertissements et conflits

${table(pick('avertissement'), [
        ['Variable', (e) => code(e.token)],
        ['Figma', (e) => cell(e.figma)],
        ['Note', (e) => cell(e.note)],
        ['Statut', statut],
    ])}
## 5. Valeurs mises à jour depuis Figma

${table(pick('valeur'), [
        ['Variable', (e) => code(e.token)],
        ['Source Figma', (e) => cell(e.figma)],
        ['Avant', (e) => code(e.css)],
        ['Après', (e) => code(e.propose)],
    ])}
## 6. Pour information

${table(pick('info'), [
        ['Variable', (e) => code(e.token)],
        ['Figma', (e) => cell(e.figma)],
        ['Valeur Figma', (e) => code(e.propose)],
        ['Note', (e) => cell(e.note)],
    ])}`;
}
