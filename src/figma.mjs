/**
 * Lecture des réponses de l'API Figma :
 * - GET /v1/files/:key/variables/local  → variables et leurs modes
 * - GET /v1/files/:key                  → Text Styles (valeurs lues sur les calques texte qui les utilisent)
 */

/** "Couleurs/Primaire Hover" → "couleurs-primaire-hover" */
export const slug = (s) =>
    s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

/** Rôle d'un mode Figma (light, dark, desktop, mobile) d'après son nom, ou null. */
export function modeRole(modeName, config) {
    for (const [role, pattern] of Object.entries(config.modes)) {
        if (new RegExp(pattern, 'i').test(modeName.trim())) return role;
    }
    return null;
}

/**
 * → [{ id, name, collection, type, values: { light?, dark?, desktop?, mobile? }, defaultValue,
 *      codeSyntax, unknownModes }]
 */
export function readVariables(json, config) {
    const meta = json?.meta ?? json ?? {};
    const collections = meta.variableCollections ?? {};
    const list = [];
    for (const v of Object.values(meta.variables ?? {})) {
        if (v.deletedButReferenced) continue;
        const col = collections[v.variableCollectionId];
        const values = {};
        const unknownModes = [];
        for (const mode of col?.modes ?? []) {
            const role = modeRole(mode.name, config);
            if (role) values[role] = v.valuesByMode[mode.modeId];
            else if ((col.modes ?? []).length > 1) unknownModes.push(mode.name);
        }
        list.push({
            id: v.id,
            name: v.name,
            collection: col?.name ?? '?',
            type: v.resolvedType,
            values,
            defaultValue: v.valuesByMode?.[col?.defaultModeId] ?? Object.values(v.valuesByMode ?? {})[0],
            codeSyntax: v.codeSyntax?.WEB,
            remote: Boolean(v.remote),
            unknownModes,
        });
    }
    return list;
}

function walk(node, visit) {
    visit(node);
    for (const child of node.children ?? []) walk(child, visit);
}

/**
 * Text Styles du fichier. L'API ne donne pas directement leurs valeurs : on les lit sur le
 * premier calque texte qui applique le style sans surcharge locale.
 * → [{ id, name, fontSize, lineHeightPct, fontWeight, fontFamily, boundFontSize }]
 */
export function readTextStyles(fileJson) {
    const styles = Object.entries(fileJson?.styles ?? {}).filter(
        ([, s]) => (s.styleType ?? s.style_type) === 'TEXT',
    );
    if (!styles.length || !fileJson.document) return [];
    const found = new Map();
    walk(fileJson.document, (node) => {
        const id = node.type === 'TEXT' && node.styles?.text;
        if (!id) return;
        const clean = !(node.characterStyleOverrides ?? []).some(Boolean);
        if (!found.has(id) || (clean && !found.get(id).clean)) found.set(id, { node, clean });
    });
    return styles
        .filter(([id]) => found.has(id))
        .map(([id, meta]) => {
            const { node } = found.get(id);
            const st = node.style ?? {};
            let lineHeightPct;
            if (st.lineHeightUnit === 'FONT_SIZE_%') lineHeightPct = st.lineHeightPercentFontSize;
            else if (st.lineHeightUnit === 'PIXELS' && st.lineHeightPx && st.fontSize)
                lineHeightPct = (st.lineHeightPx / st.fontSize) * 100;
            return {
                id,
                name: meta.name,
                fontSize: st.fontSize,
                lineHeightPct,
                fontWeight: st.fontWeight,
                fontFamily: st.fontFamily,
                boundFontSize: Boolean(node.boundVariables?.fontSize),
            };
        });
}
