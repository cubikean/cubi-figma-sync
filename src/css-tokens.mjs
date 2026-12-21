/**
 * Lecture et mise à jour des variables de 00-tokens.css sans toucher au reste du fichier
 * (commentaires, ordre, mise en forme).
 */

/** Remplace les commentaires par des espaces de même longueur : les positions restent valides. */
const maskComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const declaration = (name = '--[A-Za-z0-9_-]+') =>
    new RegExp(`(?<=^|[\\s;{])(${name})(\\s*:\\s*)([^;{}]+?)(\\s*;)`, 'gm');

/** → Map('--primary-color' → 'light-dark(oklch(…), oklch(…))'), dans l'ordre du fichier. */
export function parseTokens(css) {
    const tokens = new Map();
    for (const m of maskComments(css).matchAll(declaration())) {
        if (!tokens.has(m[1])) tokens.set(m[1], m[3].trim().replace(/\s+/g, ' '));
    }
    return tokens;
}

/** Remplace la valeur de la première déclaration de `name` (hors commentaires). */
export function replaceToken(css, name, value) {
    const m = declaration(escape(name)).exec(maskComments(css));
    if (!m) throw new Error(`Variable ${name} introuvable dans le CSS`);
    const start = m.index + m[1].length + m[2].length;
    return css.slice(0, start) + value + css.slice(start + m[3].length);
}
