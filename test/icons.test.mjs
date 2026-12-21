import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { blobToPath } from '../src/fig-file.mjs';
import { buildSprite, cssViews, parsePath, parseSprite, themeIconClasses } from '../src/icons.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../config/icons.json', import.meta.url), 'utf8'));

test('tracé binaire .fig → chemin SVG', () => {
    const b = Buffer.alloc(1 + 8 + 1 + 8 + 1);
    let i = 0;
    b[i++] = 1; b.writeFloatLE(1, i); b.writeFloatLE(2, i + 4); i += 8;
    b[i++] = 2; b.writeFloatLE(3.5, i); b.writeFloatLE(-4, i + 4); i += 8;
    b[i++] = 0;
    assert.equal(blobToPath(b), 'M 1 2 L 3.5 -4 Z');
    assert.deepEqual(parsePath('M 1 2 L 3.5 -4 Z').map((s) => s.cmd), ['M', 'L', 'Z']);
});

const css = `@layer variables {
    .inodia-icons.icon-cross:before { mask: url("../fonts/icons-sprite.svg#cross"); }
    .inodia-icons.icon-bookmark:before { mask: url("../fonts/icons-sprite.svg#bookmark"); }
}
`;
const vector = (path, tx = 0, ty = 0, extra = {}) => ({ id: `v${tx}${ty}`, type: 'VECTOR', visible: true, relativeTransform: [[1, 0, tx], [0, 1, ty]], fills: [{ type: 'SOLID' }], strokes: [], fillGeometry: [{ path, windingRule: 'EVENODD' }], ...extra });
const nodesJson = {
    nodes: {
        '1:1': {
            document: {
                id: '1:1', type: 'FRAME', name: 'Base/Icon Set/Default', visible: true,
                children: [
                    // croix 16×16 décalée de (4, 4) dans un cadre 24×24 → cadrage serré 16×16
                    { id: 'c1', type: 'COMPONENT', name: 'cross', visible: true, children: [vector('M 0 0 L 16 16 L 0 16 Z', 4, 4)] },
                    // courbe : la bosse dépasse les extrémités (cadrage par les extrema, pas les points de contrôle)
                    { id: 'c2', type: 'COMPONENT', name: 'long_arrow_down', visible: true, children: [vector('M 0 0 C 0 10 10 10 10 0 Z')] },
                    // pas d'alias : profile reste profile ; contour (stroke) pris en compte
                    { id: 'c3', type: 'COMPONENT', name: 'profile', visible: true, children: [vector('M 0 0 L 20 24 Z', 2, 0, { fills: [], strokes: [{ type: 'SOLID' }], strokeGeometry: [{ path: 'M 0 0 L 20 24 L 0 24 Z', windingRule: 'NONZERO' }] })] },
                    { id: 'c4', type: 'COMPONENT', name: 'cachée', visible: false, children: [vector('M 0 0 L 1 1 Z')] },
                    { id: 'c5', type: 'COMPONENT', name: 'Vector 3', visible: true, children: [vector('M 0 0 L 1 1 Z')] },
                ],
            },
        },
    },
};

test('Figma fait foi : sprite et 01-icons.css complets', () => {
    const themeUsage = new Map([['send', ['views/partials/pre-footer.twig']], ['end', ['x.twig']], ['cross', ['a.twig']]]);
    const result = buildSprite({ nodesJson, config, css, themeUsage });
    const sprite = parseSprite(result.svg);

    assert.deepEqual([...sprite.keys()], ['cross', 'long-arrow-down', 'profile']); // ni alias ni reprise de l'ancien sprite
    assert.match(result.svg, /<symbol viewBox="0 0 16 16" id="inodia_icon_cross">/);
    assert.match(result.svg, /<path d="M0 0L16 16L0 16Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor" \/>/);
    assert.equal(sprite.get('long-arrow-down').height, 7.5); // 3/4 de la hauteur des points de contrôle
    assert.match(result.svg, /<view id="long-arrow-down" viewBox="0 18 10 7.5"\/>/); // 16 + écart de 2
    assert.equal(sprite.get('profile').width, 20);
    assert.ok(!result.svg.includes('cachee'));

    // CSS régénéré : utilitaire, une règle par icône, branchements du thème
    assert.match(result.css, /\.inodia-icons\.icon-end \{\n\s+flex-flow: row-reverse;/);
    assert.match(result.css, /:where\(\.inodia-icons\.icon-cross, \.moovegdpr-arrow-close\):before \{[^}]*display: block;/);
    assert.match(result.css, /\.inodia-icons:is\(\.icon-long_arrow_down, \.icon-long-arrow-down\):before/);
    assert.ok(!/bookmark/.test(result.css));
    assert.deepEqual(result.removed, ['bookmark']);
    // owl-prev / owl-next toujours présents, même sans flèches dans Figma
    assert.match(result.css, /\.owl-prev\):before,\n\s+\.elementor-swiper-button-prev i:before/);
    assert.match(result.css, /\.owl-next\)/);
    assert.ok(result.warnings.some((w) => /arrow_left/.test(w) && /manque dans Figma/.test(w)));
    // le crochet play n'a pas d'icône : non écrit
    assert.ok(!/bouton-icon/.test(result.css));
    assert.ok(result.css.trim().endsWith('}'));

    assert.ok(result.warnings.some((w) => /icon-send/.test(w) && /pre-footer/.test(w)));
    assert.ok(!result.warnings.some((w) => /icon-end|icon-cross/.test(w)));
    assert.ok(result.warnings.some((w) => /Vector 3/.test(w) && /générique/.test(w)));
    assert.ok(cssViews(result.css).has('profile'));
});

test('classes icon-* du thème', () => {
    const found = themeIconClasses('<i class="inodia-icons icon-arrow_down"></i> .icon-long-arrow-right:before {} bouton-icon --inodia-icon-width');
    assert.deepEqual([...found].sort(), ['arrow_down', 'long_arrow_right']);
});
