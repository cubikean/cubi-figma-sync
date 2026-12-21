/**
 * Étape 3 : maquette Figma (arbre auto-layout, format API /files/:key) → modèles Elementor.
 *
 * - Sections et colonnes classiques, AUCUN réglage de style : uniquement des classes CSS.
 * - Pages traitées : frames dont le nom correspond à config.pages (« Homepage… »), hors pages
 *   Figma ignorées (mobile) ; seules les sections du calque « Main » sont converties.
 * - Contenu : les textes de la maquette (déjà fictifs), images remplacées par le placeholder
 *   d'Elementor.
 *
 * Correspondances :
 *   Main > Section                → section (boxed si elle contient un « Container »)
 *   Container horizontal > enfants → colonnes (largeurs proportionnelles)
 *   Texte + Text Style            → widget Titre (h1…h4, sur-titre) ou Éditeur de texte
 *   Calque « Image… » / image      → widget Image
 *   Instance « Button »           → widget Bouton, classes tirées des variantes
 *   Groupe horizontal de blocs    → section interne
 *   Classes entre crochets dans le nom d'un calque : « Section [fond fond-dark block] »
 */
import { slug } from './figma.mjs';

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

const visibleChildren = (n) => (n.children ?? []).filter((c) => c.visible !== false);
const width = (n) => n.absoluteBoundingBox?.width ?? 0;

/** « Section [fond fond-dark] » → ['fond', 'fond-dark'] */
export const bracketClasses = (name = '') =>
    [...name.matchAll(/\[([^\]]*)\]/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean);
const baseName = (name = '') => name.replace(/\[[^\]]*\]/g, '').trim();
const classes = (...lists) => [...new Set(lists.flat().filter(Boolean))].join(' ');

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const paragraphs = (text) =>
    text
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('');

function hash(s) {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619);
    return (h >>> 0).toString(16).padStart(8, '0');
}

function find(node, test) {
    if (test(node)) return node;
    for (const c of node.children ?? []) {
        const hit = find(c, test);
        if (hit) return hit;
    }
    return null;
}

const PLACEHOLDER = '/wp-content/plugins/elementor/assets/images/placeholder.png';

/* ------------------------------------------------------------------ */
/* Générateur                                                          */
/* ------------------------------------------------------------------ */

class Builder {
    constructor(fileJson, config, pageName) {
        this.file = fileJson;
        this.config = config;
        this.page = pageName;
        this.warnings = [];
        this.outline = [];
        this.used = new Map();
    }

    id(seed) {
        const n = (this.used.get(seed) ?? 0) + 1;
        this.used.set(seed, n);
        return hash(`${this.page}|${seed}|${n}`).slice(0, 7);
    }

    warn(node, message) {
        this.warnings.push({ calque: node ? baseName(node.name) || node.type : '', message });
    }

    log(depth, text) {
        this.outline.push(`${'  '.repeat(depth)}- ${text}`);
    }

    /* ---------- éléments Elementor ---------- */

    section(node, columns, settings, inner = false) {
        return { id: this.id(node.id), elType: 'section', isInner: inner, settings, elements: columns };
    }

    column(node, size, elements, extraClasses = []) {
        const settings = { _column_size: Math.round(size) };
        if (Math.abs(size - Math.round(size)) > 0.4) settings._inline_size = Number(size.toFixed(2));
        const css = classes(bracketClasses(node?.name), extraClasses);
        if (css) settings.css_classes = css;
        return { id: this.id(`${node?.id ?? 'col'}-col`), elType: 'column', isInner: false, settings, elements };
    }

    widget(node, widgetType, settings, css) {
        const all = classes(bracketClasses(node.name), css);
        if (all) settings._css_classes = all;
        return { id: this.id(node.id), elType: 'widget', widgetType, isInner: false, settings, elements: [] };
    }

    /* ---------- lecture de la maquette ---------- */

    textStyleName(node) {
        const id = node.styles?.text;
        return id ? this.file.styles?.[id]?.name : undefined;
    }

    componentSetName(node) {
        const comp = this.file.components?.[node.componentId];
        return this.file.componentSets?.[comp?.componentSetId]?.name ?? comp?.name ?? baseName(node.name);
    }

    isImage(node) {
        if ((node.fills ?? []).some((f) => f.type === 'IMAGE')) return true;
        return node.type !== 'TEXT' && node.type !== 'INSTANCE' && new RegExp(this.config.image, 'i').test(baseName(node.name));
    }

    isButton(node) {
        return node.type === 'INSTANCE' && new RegExp(this.config.button.set, 'i').test(this.componentSetName(node));
    }

    /* ---------- widgets ---------- */

    text(node, depth) {
        const styleName = this.textStyleName(node);
        const key = slug((styleName ?? '').split('/').at(-1));
        const rule = this.config.textStyles.find((r) => new RegExp(r.match, 'i').test(key));
        const content = node.characters ?? '';
        if (!styleName) this.warn(node, 'texte sans Text Style : converti en Éditeur de texte');
        else if (!rule) this.warn(node, `Text Style « ${styleName} » sans correspondance : converti en Éditeur de texte`);
        if (rule?.widget === 'heading') {
            this.log(depth, `Titre ${rule.tag}${rule.class ? ` .${rule.class}` : ''} « ${content.slice(0, 50)} »`);
            return this.widget(node, 'heading', { title: escapeHtml(content), header_size: rule.tag }, rule.class);
        }
        const html = rule?.strong ? `<p><strong>${escapeHtml(content)}</strong></p>` : paragraphs(content);
        this.log(depth, `Texte${rule?.class ? ` .${rule.class}` : ''} « ${content.slice(0, 50)}${content.length > 50 ? '…' : ''} »`);
        return this.widget(node, 'text-editor', { editor: html }, rule?.class);
    }

    image(node, depth) {
        this.log(depth, `Image (placeholder)${bracketClasses(node.name).length ? ` .${bracketClasses(node.name).join('.')}` : ''}`);
        return this.widget(node, 'image', { image: { url: PLACEHOLDER, id: '', alt: '', source: 'library' }, image_size: 'full' });
    }

    button(node, depth) {
        const { button } = this.config;
        const props = {};
        (function collect(n) {
            for (const [k, v] of Object.entries(n.componentProperties ?? {})) if (!(k in props)) props[k] = v.value;
            for (const c of n.children ?? []) collect(c);
        })(node);
        const pick = (spec) => {
            const value = props[spec.prop];
            if (value === undefined) return '';
            if (!(value in spec.classes)) {
                this.warn(node, `variante ${spec.prop}=${value} inconnue : ajouter sa classe dans config/elementor.json`);
                return '';
            }
            return spec.classes[value];
        };
        const css = classes('bouton', pick(button.type), pick(button.color), pick(button.style));
        const label = find(node, (n) => n.type === 'TEXT' && n.visible !== false)?.characters ?? 'Bouton';
        this.log(depth, `Bouton .${css.replace(/ /g, '.')} « ${label} »`);
        return this.widget(node, 'button', { text: label, link: { url: '#', is_external: '', nofollow: '', custom_attributes: '' } }, css);
    }

    component(node, depth) {
        const name = this.componentSetName(node);
        const variant = Object.entries(node.componentProperties ?? {}).map(([k, v]) => `${k}=${v.value}`).join(', ');
        this.warn(node, `composant « ${name} »${variant ? ` (${variant})` : ''} sans équivalent automatique : emplacement réservé (widget HTML) à intégrer à la main`);
        this.log(depth, `⚠ Composant « ${name} » à intégrer`);
        return this.widget(node, 'html', { html: `<!-- Figma : composant « ${escapeHtml(name)} »${variant ? ` (${escapeHtml(variant)})` : ''} à intégrer -->` });
    }

    buttons(node, list, depth) {
        if (list.length === 1) return [this.button(list[0], depth)];
        this.log(depth, `Section interne .boutons (${list.length} boutons)`);
        const col = this.column(null, 100, list.map((b) => this.button(b, depth + 1)));
        return [this.section(node, [col], { css_classes: classes('boutons', bracketClasses(node.name)) }, true)];
    }

    /* ---------- contenu d'une colonne ---------- */

    widgets(node, depth) {
        const out = [];
        for (const child of visibleChildren(node)) {
            const name = baseName(child.name);
            if (this.isImage(child)) out.push(this.image(child, depth));
            else if (child.type === 'TEXT') out.push(this.text(child, depth));
            else if (this.isButton(child)) out.push(this.button(child, depth));
            else if (child.type === 'INSTANCE') out.push(this.component(child, depth));
            else if (['FRAME', 'GROUP', 'COMPONENT'].includes(child.type)) {
                const kids = visibleChildren(child);
                const allButtons = kids.length > 0 && kids.every((k) => this.isButton(k));
                if (allButtons || new RegExp(this.config.buttonsGroup, 'i').test(name)) {
                    out.push(...this.buttons(child, kids.filter((k) => this.isButton(k)), depth));
                } else if (child.layoutMode === 'HORIZONTAL' && kids.filter((k) => k.type !== 'TEXT').length >= 2) {
                    out.push(this.innerSection(child, depth));
                } else {
                    if (bracketClasses(child.name).length)
                        this.warn(child, `classes [${bracketClasses(child.name).join(' ')}] ignorées : ce groupe est fusionné dans sa colonne (mettre les classes sur la colonne ou le widget)`);
                    out.push(...this.widgets(child, depth));
                }
            } else if (['VECTOR', 'ELLIPSE', 'LINE', 'RECTANGLE', 'BOOLEAN_OPERATION', 'STAR', 'REGULAR_POLYGON'].includes(child.type)) {
                this.warn(child, `forme décorative (${child.type}) ignorée`);
            } else this.warn(child, `calque ${child.type} ignoré`);
        }
        return mergeTexts(out);
    }

    /** Enfants d'un bloc horizontal → colonnes de largeurs proportionnelles. */
    columns(container, depth) {
        const kids = visibleChildren(container);
        const total = kids.reduce((s, k) => s + width(k), 0) || kids.length;
        let sizes = kids.map((k) => ((width(k) || 1) / total) * 100);
        // colonnes « grow » de même largeur : tailles exactement égales
        if (kids.every((k) => k.layoutGrow)) sizes = kids.map(() => 100 / kids.length);
        return kids.map((k, i) => {
            this.log(depth, `Colonne ${Math.round(sizes[i])} %${bracketClasses(k.name).length ? ` .${bracketClasses(k.name).join('.')}` : ''} (${baseName(k.name)})`);
            const content = k.type === 'TEXT' || this.isImage(k) || k.type === 'INSTANCE' ? this.widgets({ children: [k] }, depth + 1) : this.widgets(k, depth + 1);
            return this.column(k, sizes[i], content);
        });
    }

    innerSection(node, depth) {
        this.log(depth, `Section interne${bracketClasses(node.name).length ? ` .${bracketClasses(node.name).join('.')}` : ''} (${baseName(node.name)})`);
        const cols = this.columns(node, depth + 1);
        const settings = { structure: `${cols.length}0` };
        const css = classes(bracketClasses(node.name));
        if (css) settings.css_classes = css;
        return this.section(node, cols, settings, true);
    }

    topSection(node) {
        const container = visibleChildren(node).find((c) => new RegExp(this.config.container, 'i').test(baseName(c.name)));
        const content = container ?? node;
        const boxed = Boolean(container) && width(container) < width(node);
        const css = [...bracketClasses(node.name), ...bracketClasses(container?.name)];
        if (boxed && width(container) <= this.config.wrapperSmall && !css.includes('container-small')) css.push('container-small');
        const settings = { layout: boxed ? 'boxed' : 'full_width', gap: 'default' };
        if (css.length) settings.css_classes = classes(css);
        this.log(0, `**Section** ${boxed ? 'en boîte' : 'pleine largeur'}${css.length ? ` .${css.join('.')}` : ''} (${baseName(node.name)})`);
        if (!bracketClasses(node.name).length && baseName(node.name).toLowerCase() === 'section')
            this.outline.push('  _(aucune classe dans le nom : fond, block, full… à ajouter si besoin)_');

        const kids = visibleChildren(content);
        let columns;
        if (content.layoutMode === 'HORIZONTAL' && kids.length > 1) columns = this.columns(content, 1);
        else {
            this.log(1, 'Colonne 100 %');
            columns = [this.column(null, 100, this.widgets(content, 2))];
        }
        settings.structure = `${columns.length}0`;
        return this.section(node, columns, settings);
    }
}

/** Fusionne les Éditeurs de texte consécutifs de même classe (un paragraphe par calque Figma). */
function mergeTexts(list) {
    const out = [];
    for (const w of list) {
        const prev = out.at(-1);
        if (w.widgetType === 'text-editor' && prev?.widgetType === 'text-editor' && (prev.settings._css_classes ?? '') === (w.settings._css_classes ?? '') && !w.settings.editor.includes('<strong>') && !prev.settings.editor.includes('<strong>'))
            prev.settings.editor += w.settings.editor;
        else out.push(w);
    }
    return out;
}

/* ------------------------------------------------------------------ */
/* Point d'entrée                                                      */
/* ------------------------------------------------------------------ */

/** Pages à générer : frames « Homepage… » des pages Figma non ignorées. */
export function findPages(fileJson, config) {
    const pages = [];
    for (const canvas of fileJson.document?.children ?? []) {
        if (canvas.type !== 'CANVAS' || new RegExp(config.ignoreCanvases, 'i').test(canvas.name)) continue;
        (function walk(n, depth) {
            for (const c of n.children ?? []) {
                if (c.type === 'FRAME' && new RegExp(config.pages, 'i').test(c.name.trim())) pages.push({ canvas: canvas.name, frame: c });
                else if (['SECTION', 'GROUP'].includes(c.type) && depth < 5) walk(c, depth + 1);
            }
        })(canvas, 0);
    }
    return pages;
}

/** → { template, warnings, outline, stats } pour une frame de page. */
export function buildTemplate(fileJson, frame, config) {
    const b = new Builder(fileJson, config, frame.name);
    const main = find(frame, (n) => n.type !== 'INSTANCE' && new RegExp(config.main, 'i').test(baseName(n.name)));
    if (!main) throw new Error(`Calque « Main » introuvable dans « ${frame.name} »`);
    const content = visibleChildren(main).map((s) => b.topSection(s));

    const all = [];
    (function walk(list) {
        for (const e of list) {
            all.push(e);
            walk(e.elements ?? []);
        }
    })(content);
    const h1 = all.filter((e) => e.widgetType === 'heading' && e.settings.header_size === 'h1').length;
    if (h1 === 0) b.warn(null, 'aucun titre h1 sur la page : en prévoir un (un seul h1 par page)');
    if (h1 > 1) b.warn(null, `${h1} titres h1 sur la page : un seul h1 par page`);

    return {
        template: { version: '0.4', title: frame.name.trim(), type: 'page', page_settings: [], content },
        warnings: b.warnings,
        outline: b.outline,
        stats: {
            sections: content.length,
            colonnes: all.filter((e) => e.elType === 'column').length,
            widgets: all.filter((e) => e.elType === 'widget').length,
            aIntegrer: all.filter((e) => e.widgetType === 'html').length,
        },
    };
}

export function renderElementorReport({ projet, pages, date = new Date() }) {
    const blocks = pages.map(
        (p) => `## ${p.title}

Fichier : \`${p.file}\` — ${p.stats.sections} sections, ${p.stats.colonnes} colonnes, ${p.stats.widgets} widgets${p.stats.aIntegrer ? `, **${p.stats.aIntegrer} composants à intégrer**` : ''}.

### Structure générée

${p.outline.join('\n')}

### Points d'attention

${p.warnings.length ? p.warnings.map((w) => `- ${w.calque ? `**${w.calque}** : ` : ''}${w.message}`).join('\n') : '_Aucun._'}
`,
    );
    return `# Modèles Elementor — ${projet}

Généré le ${date.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.

**Import** : dans WordPress, *Modèles › Modèles enregistrés › Importer des modèles*, choisir le fichier .json ; puis, dans une page éditée avec Elementor, *Ajouter un modèle › Mes modèles › Insérer*.
Aucun réglage de style n'est posé : uniquement des classes CSS du thème. Les images sont des emplacements (placeholder) à remplacer.

${blocks.join('\n')}`;
}
