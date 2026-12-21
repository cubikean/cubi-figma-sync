import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { colorToCss, fluid, parseClamp, sameValue } from '../src/convert.mjs';
import { parseTokens, replaceToken } from '../src/css-tokens.mjs';
import { syncTokens } from '../src/sync-tokens.mjs';

const css = fs.readFileSync(new URL('./fixtures/00-tokens.css', import.meta.url), 'utf8');
const config = JSON.parse(fs.readFileSync(new URL('../config/mapping.json', import.meta.url), 'utf8'));

/** OKLCH → sRGB (0–1), pour fabriquer des couleurs Figma de test. */
function oklchToRgb(Lpct, C, H) {
    const L = Lpct / 100;
    const a = C * Math.cos((H * Math.PI) / 180);
    const b = C * Math.sin((H * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const g = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
    return {
        r: g(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        g: g(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        b: g(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
        a: 1,
    };
}

test('clamp() : même formule que le thème (320 → 1600 px)', () => {
    assert.equal(fluid(40, 96), 'clamp(2.5rem, 1.625rem + 4.375vi, 6rem)');
    assert.equal(fluid(16, 24), 'clamp(1rem, 0.875rem + 0.625vi, 1.5rem)');
    assert.equal(fluid(20, 16), 'clamp(1rem, 1.3125rem - 0.3125vi, 1.25rem)');
    assert.equal(fluid(16, 16), '1rem');
    assert.deepEqual(parseClamp('clamp(1rem, 1.3125rem - 0.3125vi, 1.25rem)'), { mobilePx: 20, desktopPx: 16 });
});

test('couleurs : sRGB → OKLCH au format du thème', () => {
    assert.equal(colorToCss({ r: 1, g: 1, b: 1, a: 1 }), 'oklch(100% 0 0)');
    assert.ok(sameValue(colorToCss(oklchToRgb(84.16, 0.16489, 115.102)), 'oklch(84.16% 0.16489 115.102)'));
    assert.match(colorToCss({ r: 0, g: 0, b: 0, a: 0.5 }), / \/ 0\.5\)$/);
});

test('lecture et remplacement des variables CSS sans toucher au reste', () => {
    const tokens = parseTokens(css);
    assert.equal(tokens.get('--spacing-md'), 'clamp(1.5rem, 1.375rem + 0.625vi, 2rem)');
    assert.equal(tokens.get('--halo-primary-color').startsWith('radial-gradient('), true);
    const out = replaceToken(css, '--spacing-md', '7.77rem');
    assert.equal(parseTokens(out).get('--spacing-md'), '7.77rem');
    assert.equal(out.replace('7.77rem', 'clamp(1.5rem, 1.375rem + 0.625vi, 2rem)'), css);
});

/* ---------- Fichier Figma fictif ---------- */

const primary = oklchToRgb(84.16, 0.16489, 115.102);
const red = { r: 0.9, g: 0.1, b: 0.1, a: 1 };
const variablesJson = {
    status: 200,
    error: false,
    meta: {
        variableCollections: {
            c1: { id: 'c1', name: 'Couleurs', defaultModeId: 'l', modes: [{ modeId: 'l', name: 'Light' }, { modeId: 'd', name: 'Dark' }] },
            c2: { id: 'c2', name: 'Responsive', defaultModeId: 'D', modes: [{ modeId: 'D', name: 'Desktop' }, { modeId: 'M', name: 'Mobile' }] },
            c3: { id: 'c3', name: 'Formes', defaultModeId: 'f', modes: [{ modeId: 'f', name: 'Mode 1' }] },
        },
        variables: {
            v1: { id: 'v1', name: 'primary', resolvedType: 'COLOR', variableCollectionId: 'c1', codeSyntax: { WEB: 'var(--primary-color)' }, valuesByMode: { l: primary, d: primary } },
            v2: { id: 'v2', name: 'Couleurs/Secondary', resolvedType: 'COLOR', variableCollectionId: 'c1', valuesByMode: { l: red, d: red } },
            v3: { id: 'v3', name: 'spacing/md', resolvedType: 'FLOAT', variableCollectionId: 'c2', valuesByMode: { D: 32, M: 24 } },
            v4: { id: 'v4', name: 'spacing/lg', resolvedType: 'FLOAT', variableCollectionId: 'c2', valuesByMode: { D: 64, M: 32 } },
            v5: { id: 'v5', name: 'brand/accent', resolvedType: 'COLOR', variableCollectionId: 'c1', valuesByMode: { l: red, d: primary } },
            v6: { id: 'v6', name: 'border/color', resolvedType: 'COLOR', variableCollectionId: 'c1', valuesByMode: { l: { type: 'VARIABLE_ALIAS', id: 'v1' }, d: { type: 'VARIABLE_ALIAS', id: 'v1' } } },
            v7: { id: 'v7', name: 'border-radius', resolvedType: 'FLOAT', variableCollectionId: 'c3', valuesByMode: { f: 24 } },
            v8: { id: 'v8', name: 'dark', resolvedType: 'COLOR', variableCollectionId: 'c1', valuesByMode: { l: { r: 0, g: 0, b: 0, a: 1 }, d: { r: 1, g: 1, b: 1, a: 1 } } },
        },
    },
};

const text = (id, style, size, lineHeight) => ({
    id: `n${id}`,
    type: 'TEXT',
    styles: { text: id },
    style: { fontFamily: 'Red Hat Display', fontWeight: 700, fontSize: size, lineHeightUnit: 'FONT_SIZE_%', lineHeightPercentFontSize: lineHeight },
});
const fileJson = {
    styles: {
        '1:1': { name: 'Titres/H1', styleType: 'TEXT' },
        '1:2': { name: 'Texte/Normal', styleType: 'TEXT' },
        '1:3': { name: 'Spécial', styleType: 'TEXT' },
    },
    document: { id: '0:0', type: 'DOCUMENT', children: [text('1:1', 'h1', 80, 110), text('1:2', 'n', 16, 160), text('1:3', 's', 13, 100)] },
};

test('synchronisation : valeurs, écarts et statuts', () => {
    const { css: out, entries, stats } = syncTokens({ css, variablesJson, fileJson, config });
    const tokens = parseTokens(out);
    const find = (cat, key) => entries.find((e) => e.categorie === cat && (e.token === key || e.figma === key));

    // identiques : rien ne change
    assert.ok(sameValue(tokens.get('--primary-color'), parseTokens(css).get('--primary-color')));
    assert.equal(tokens.get('--spacing-md'), 'clamp(1.5rem, 1.375rem + 0.625vi, 2rem)');
    assert.equal(tokens.get('--border-color'), 'var(--primary-color)');
    // valeurs modifiées
    assert.equal(tokens.get('--spacing-lg'), 'clamp(2rem, 1.5rem + 2.5vi, 4rem)');
    assert.equal(tokens.get('--border-radius'), '1.5rem');
    assert.match(tokens.get('--secondary-color'), /^light-dark\(oklch\(.+\), oklch\(.+\)\)$/);
    assert.equal(tokens.get('--dark-color'), 'oklch(0% 0 0)');
    // Text Styles : taille desktop, mobile reprise du CSS ; interligne
    assert.equal(tokens.get('--text-size-h1'), 'clamp(2.5rem, 1.875rem + 3.125vi, 5rem)');
    assert.equal(tokens.get('--line-height'), '1.6');

    assert.equal(find('incertain', '--secondary-color')?.statut, 'à vérifier');
    assert.equal(find('figma-seul', 'brand/accent')?.token, '--accent-color');
    assert.ok(entries.find((e) => e.figma === '1 Text Styles de composants'));
    assert.ok(find('avertissement', '--dark-color'));
    assert.equal(find('info', '--text-color')?.statut, 'info');
    assert.ok(find('css-seul', '--wrapper-size'));
    assert.equal(stats.modifiees, 6);

    // une décision prise (ignoré) est conservée au lancement suivant
    const accent = find('figma-seul', 'brand/accent');
    const again = syncTokens({ css, variablesJson, fileJson, config, previous: [{ ...accent, statut: 'ignoré', commentaire: 'décoratif' }] });
    const kept = again.entries.find((e) => e.id === accent.id);
    assert.equal(kept.statut, 'ignoré');
    assert.equal(kept.commentaire, 'décoratif');
});

test('organisation du fichier modèle : primitives → tokens, doublons, conflits, dérivées', () => {
    const alias = (id) => ({ type: 'VARIABLE_ALIAS', id });
    const blue = { r: 0.2, g: 0.6, b: 0.9, a: 1 };
    const green = { r: 0.2, g: 0.7, b: 0.4, a: 1 };
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 1, g: 1, b: 1, a: 1 };
    const json = {
        meta: {
            variableCollections: {
                p: { id: 'p', name: 'Primitives Colors', defaultModeId: 'pl', modes: [{ modeId: 'pl', name: 'Light mode' }, { modeId: 'pd', name: 'Dark mode' }] },
                v: { id: 'v', name: 'Primitives Values', defaultModeId: 'x', modes: [{ modeId: 'x', name: 'Value' }] },
                t: { id: 't', name: 'Design Tokens', defaultModeId: 'tv', modes: [{ modeId: 'tv', name: 'Value' }] },
                r: { id: 'r', name: 'Responsive', defaultModeId: 'D', modes: [{ modeId: 'D', name: 'Desktop' }, { modeId: 'M', name: 'Mobile' }] },
            },
            variables: {
                pBlue: { id: 'pBlue', name: 'Website/Brand/Primary', resolvedType: 'COLOR', variableCollectionId: 'p', valuesByMode: { pl: blue, pd: blue } },
                pTitle: { id: 'pTitle', name: 'Website/Dark shades/100', resolvedType: 'COLOR', variableCollectionId: 'p', valuesByMode: { pl: black, pd: white } },
                pInfo: { id: 'pInfo', name: 'Website/Alerts/Info', resolvedType: 'COLOR', variableCollectionId: 'p', valuesByMode: { pl: blue, pd: blue } },
                pOk: { id: 'pOk', name: 'Website/Alerts/Success', resolvedType: 'COLOR', variableCollectionId: 'p', valuesByMode: { pl: green, pd: green } },
                s2: { id: 's2', name: 'Sizes/2', resolvedType: 'FLOAT', variableCollectionId: 'v', valuesByMode: { x: 32 } },
                s15: { id: 's15', name: 'Sizes/1,5', resolvedType: 'FLOAT', variableCollectionId: 'v', valuesByMode: { x: 24 } },
                wrap: { id: 'wrap', name: 'Sizes/Wrapper', resolvedType: 'FLOAT', variableCollectionId: 'v', valuesByMode: { x: 1600 } },
                wrapM: { id: 'wrapM', name: 'Sizes/Wrapper-Mobile', resolvedType: 'FLOAT', variableCollectionId: 'v', valuesByMode: { x: 354 } },
                // plusieurs tokens → même variable CSS (doublons volontaires)
                tText: { id: 'tText', name: 'Styles/Colors/Text/Text-Primary', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--primary-color)' }, valuesByMode: { tv: alias('pBlue') } },
                tBg: { id: 'tBg', name: 'Styles/Colors/Background/Bg-Primary', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--primary-color)' }, valuesByMode: { tv: alias('pBlue') } },
                // mode sombre hérité de la primitive
                tDark: { id: 'tDark', name: 'Styles/Colors/Text/Text-Dark', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--alert-danger-color)' }, valuesByMode: { tv: alias('pTitle') } },
                // dérivée dans le CSS : jamais écrasée
                tTitle: { id: 'tTitle', name: 'Styles/Colors/Text/Text-Title', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--title-color)' }, valuesByMode: { tv: alias('pTitle') } },
                // conflit : Info avec le Code syntax de Success
                tOk: { id: 'tOk', name: 'Styles/Colors/Text/Text-Success-Alert', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--alert-success-color)' }, valuesByMode: { tv: alias('pOk') } },
                tInfo: { id: 'tInfo', name: 'Styles/Colors/Text/Text-Info-Alert', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--alert-success-color)' }, valuesByMode: { tv: alias('pInfo') } },
                // même token sans mode (Design Tokens) et avec modes (Responsive) : pas un conflit
                tMd: { id: 'tMd', name: 'Styles/Spacing-Sizes/Spacing-Medium', resolvedType: 'FLOAT', variableCollectionId: 't', codeSyntax: { WEB: 'var(--spacing-md)' }, valuesByMode: { tv: alias('s2') } },
                rMd: { id: 'rMd', name: 'Spacing-Sizes/Spacing-Medium', resolvedType: 'FLOAT', variableCollectionId: 'r', codeSyntax: { WEB: 'var(--spacing-md)' }, valuesByMode: { D: alias('s2'), M: alias('s15') } },
                // largeur : valeur desktop seule
                rWrap: { id: 'rWrap', name: 'Spacing-Sizes/Wrapper-Size', resolvedType: 'FLOAT', variableCollectionId: 'r', codeSyntax: { WEB: 'var(--wrapper-size)' }, valuesByMode: { D: alias('wrap'), M: alias('wrapM') } },
                // graisse saisie en texte
                tW: { id: 'tW', name: 'Styles/Font-Weights/Text-Weight-Medium', resolvedType: 'STRING', variableCollectionId: 't', codeSyntax: { WEB: 'var(--text-weight-medium)' }, valuesByMode: { tv: 'SemiBold' } },
                // faute de frappe dans le Code syntax
                tTypo: { id: 'tTypo', name: 'Styles/Colors/Button-States/Dark-Button-Faded', resolvedType: 'COLOR', variableCollectionId: 't', codeSyntax: { WEB: 'var(--outine-color)' }, valuesByMode: { tv: alias('pTitle') } },
                // variable distante (autre bibliothèque)
                ext: { id: 'ext', name: 'Labels/Primary', remote: true, resolvedType: 'COLOR', variableCollectionId: 'zz', valuesByMode: { a: black } },
            },
        },
    };
    const { css: out, entries } = syncTokens({ css, variablesJson: json, config });
    const tokens = parseTokens(out);
    const has = (pred) => entries.some(pred);

    assert.match(tokens.get('--alert-danger-color'), /^light-dark\(oklch\(0% 0 0\), oklch\(100% 0 0\)\)$/);
    assert.equal(tokens.get('--title-color'), parseTokens(css).get('--title-color'));
    assert.ok(has((e) => e.categorie === 'info' && e.token === '--title-color'));
    assert.ok(!has((e) => e.token === '--primary-color' && e.categorie === 'avertissement'));
    assert.ok(has((e) => e.token === '--alert-success-color' && /conflit/.test(e.note) && e.figma.endsWith('Text-Info-Alert')));
    assert.equal(tokens.get('--spacing-md'), 'clamp(1.5rem, 1.375rem + 0.625vi, 2rem)');
    assert.ok(!has((e) => e.token === '--spacing-md' && e.categorie === 'avertissement'));
    assert.equal(tokens.get('--wrapper-size'), '100rem');
    assert.equal(tokens.get('--text-weight-medium'), '600');
    assert.equal(entries.find((e) => e.figma?.endsWith('Dark-Button-Faded'))?.proche, '--outline-color');
    assert.ok(has((e) => e.figma === '1 variables distantes'));
    assert.ok(!has((e) => e.figma === 'Labels/Primary'));
});
