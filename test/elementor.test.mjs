import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { bracketClasses, buildTemplate, findPages } from '../src/elementor.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../config/elementor.json', import.meta.url), 'utf8'));

let n = 0;
const box = (w) => ({ absoluteBoundingBox: { width: w, height: 100 } });
const frame = (name, layoutMode, children, w = 100, extra = {}) => ({ id: `${++n}`, type: 'FRAME', name, visible: true, layoutMode, children, ...box(w), ...extra });
const text = (characters, style) => ({ id: `${++n}`, type: 'TEXT', name: characters, visible: true, characters, styles: { text: style }, ...box(10) });
const button = (label, color, style = 'Filled', type = 'Default') => ({
    id: `${++n}`, type: 'INSTANCE', name: 'Button', visible: true, componentId: 'btn', componentProperties: { Type: { type: 'VARIANT', value: type } },
    children: [{ id: `${++n}`, type: 'INSTANCE', name: 'States', visible: true, componentId: 'states', componentProperties: { Color: { type: 'VARIANT', value: color }, Style: { type: 'VARIANT', value: style } },
        children: [{ id: `${++n}`, type: 'TEXT', name: 'label', visible: true, characters: label }] }],
});

const file = {
    styles: { h1: { name: 'H1' }, h3: { name: 'H3' }, p: { name: 'p' }, sur: { name: 'Sur titre' }, big: { name: 'Text big' } },
    components: { btn: { name: 'Type=Default', componentSetId: 'set' }, states: { name: 'x' }, acc: { name: 'State=Collapsed', componentSetId: 'accset' } },
    componentSets: { set: { name: 'Button' }, accset: { name: 'Accordion' } },
    document: {
        type: 'DOCUMENT',
        children: [
            { type: 'CANVAS', name: '✏️ Design', children: [{ type: 'SECTION', name: 'Pages', children: [
                frame('Homepage', 'VERTICAL', [
                    frame('Header + Main', 'VERTICAL', [
                        { id: 'hdr', type: 'INSTANCE', name: 'Header', visible: true, componentId: 'x' },
                        frame('Main', 'VERTICAL', [
                            // 1. section pleine largeur, fond sombre, sur-titre + h1 + 2 boutons
                            frame('Section [fond fond-dark]', 'VERTICAL', [
                                text('Bienvenue', 'sur'), text('Titre principal', 'h1'), text('Chapô', 'big'),
                                frame('Boutons', 'HORIZONTAL', [button('Contact', 'Primary'), button('Voir', 'Dark', 'Stroke')]),
                            ], 1920),
                            // 2. section en boîte étroite, 3 cartes en ligne dans une colonne
                            frame('Section', 'VERTICAL', [
                                frame('Container', 'VERTICAL', [
                                    text('Nos services', 'h3'),
                                    frame('Cartes', 'HORIZONTAL', [
                                        frame('Carte [fond fond-alt]', 'VERTICAL', [text('Un', 'h3'), text('Texte', 'p')], 300),
                                        frame('Carte', 'VERTICAL', [text('Deux', 'h3'), text('Texte', 'p'), text('Suite', 'p')], 300),
                                        frame('Carte', 'VERTICAL', [text('Trois', 'h3'), { id: 'v', type: 'VECTOR', name: 'deco', visible: true }], 300),
                                    ], 900),
                                    { id: 'acc', type: 'INSTANCE', name: 'Accordion', visible: true, componentId: 'acc', componentProperties: { State: { type: 'VARIANT', value: 'Collapsed' } } },
                                    { ...text('masqué', 'p'), visible: false },
                                ], 900),
                            ], 1920),
                            // 3. texte + image 66/33
                            frame('Section', 'VERTICAL', [
                                frame('Container [full]', 'HORIZONTAL', [
                                    frame('Texte', 'VERTICAL', [text('Titre', 'h3'), button('Lien', 'Secondary', 'Filled', 'Link')], 1000),
                                    frame('Image', 'VERTICAL', [{ id: 'r', type: 'RECTANGLE', name: 'Rectangle', visible: true }], 500),
                                ], 1600),
                            ], 1920),
                        ], 1920),
                    ], 1920),
                ], 1920),
                frame('Contact', 'VERTICAL', [], 1920),
            ] }] },
            { type: 'CANVAS', name: '✏️ Design - Mobile', children: [frame('Homepage', 'VERTICAL', [], 393)] },
        ],
    },
};

test('classes entre crochets dans les noms de calques', () => {
    assert.deepEqual(bracketClasses('Section [fond fond-dark] [block]'), ['fond', 'fond-dark', 'block']);
    assert.deepEqual(bracketClasses('Section'), []);
});

test('pages : seulement « Homepage… », page mobile ignorée', () => {
    const pages = findPages(file, config);
    assert.equal(pages.length, 1);
    assert.equal(pages[0].canvas, '✏️ Design');
});

test('génération du modèle Elementor', () => {
    const { template, warnings } = buildTemplate(file, findPages(file, config)[0].frame, config);
    const [s1, s2, s3] = template.content;
    assert.equal(template.content.length, 3);
    assert.equal(template.version, '0.4');

    // aucun réglage de style : seules les clés de structure et de classes sont posées
    const allowed = new Set(['layout', 'gap', 'structure', 'css_classes', '_css_classes', '_column_size', '_inline_size', 'title', 'header_size', 'editor', 'text', 'link', 'image', 'image_size', 'html']);
    const walk = (list) => list.flatMap((e) => [e, ...walk(e.elements)]);
    for (const e of walk(template.content)) for (const k of Object.keys(e.settings)) assert.ok(allowed.has(k), `réglage inattendu : ${k}`);

    // section 1
    assert.equal(s1.settings.layout, 'full_width');
    assert.equal(s1.settings.css_classes, 'fond fond-dark');
    const w1 = s1.elements[0].elements;
    assert.deepEqual(w1.map((w) => w.widgetType ?? w.elType), ['heading', 'heading', 'text-editor', 'section']);
    assert.equal(w1[0].settings._css_classes, 'sur-titre');
    assert.equal(w1[1].settings.header_size, 'h1');
    assert.equal(w1[2].settings._css_classes, 'text-big');
    assert.equal(w1[3].isInner, true);
    assert.equal(w1[3].settings.css_classes, 'boutons');
    assert.deepEqual(w1[3].elements[0].elements.map((b) => b.settings._css_classes), ['bouton bouton-primary', 'bouton bouton-dark bouton-contour']);

    // section 2 : boîte étroite → container-small ; cartes → section interne 3 colonnes
    assert.equal(s2.settings.layout, 'boxed');
    assert.equal(s2.settings.css_classes, 'container-small');
    const w2 = s2.elements[0].elements;
    const cards = w2.find((w) => w.elType === 'section');
    assert.equal(cards.elements.length, 3);
    assert.equal(cards.elements[0].settings._column_size, 33);
    assert.equal(cards.elements[0].settings.css_classes, 'fond fond-alt');
    assert.equal(cards.elements[1].elements[1].settings.editor, '<p>Texte</p><p>Suite</p>');
    assert.ok(w2.some((w) => w.widgetType === 'html' && /Accordion/.test(w.settings.html)));
    assert.ok(!JSON.stringify(template).includes('masqué'));

    // section 3 : colonnes 67/33, classes du Container sur la section, bouton lien
    assert.equal(s3.settings.css_classes, 'full');
    assert.deepEqual(s3.elements.map((c) => c.settings._column_size), [67, 33]);
    assert.equal(s3.elements[0].elements[1].settings._css_classes, 'bouton bouton-link bouton-secondary');
    assert.equal(s3.elements[1].elements[0].widgetType, 'image');

    assert.ok(warnings.some((w) => /Accordion/.test(w.message)));
    assert.ok(warnings.some((w) => /décorative/.test(w.message)));
    assert.ok(!warnings.some((w) => /h1/.test(w.message)));
});
