/**
 * Lecture d'un fichier .fig exporté depuis Figma (Fichier › Enregistrer une copie locale),
 * sans API ni jeton : alternative hors ligne à l'étape « API Figma » du workflow n8n.
 *
 * Le format .fig n'est pas documenté par Figma : une archive ZIP contenant canvas.fig, au
 * format « fig-kiwi » (un schéma Kiwi + un message, compressés en deflate ou zstd).
 * Il peut changer sans préavis ; l'API REST reste la source de référence.
 *
 * Produit les mêmes JSON que l'API : /variables/local et (Text Styles seulement) /files/:key.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

/* ---------- ZIP : extraction d'un fichier (méthodes 0 et 8) ---------- */

function unzipEntry(buf, wanted) {
    const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) return null;
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let i = 0; i < count; i++) {
        const method = buf.readUInt16LE(p + 10);
        const size = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const local = buf.readUInt32LE(p + 42);
        const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
        if (name === wanted) {
            const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
            const data = buf.subarray(start, start + size);
            return method === 0 ? data : zlib.inflateRawSync(data);
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
    return null;
}

/* ---------- Décompression des blocs ---------- */

async function inflate(chunk) {
    const zstd = chunk[0] === 0x28 && chunk[1] === 0xb5 && chunk[2] === 0x2f && chunk[3] === 0xfd;
    if (!zstd) return zlib.inflateRawSync(chunk);
    if (zlib.zstdDecompressSync) return zlib.zstdDecompressSync(chunk);
    try {
        const { decompress } = await import('fzstd');
        return Buffer.from(decompress(chunk));
    } catch {
        throw new Error('Ce .fig est compressé en zstd : utiliser Node ≥ 22.15, ou installer « fzstd » (npm install)');
    }
}

/* ---------- Kiwi ---------- */

class Reader {
    constructor(b) {
        this.b = b;
        this.i = 0;
    }
    byte() {
        return this.b[this.i++];
    }
    varuint() {
        let r = 0;
        let s = 0;
        let x;
        do {
            x = this.byte();
            r |= (x & 127) << s;
            s += 7;
        } while (x & 128 && s < 35);
        return r >>> 0;
    }
    varint() {
        const v = this.varuint();
        return v & 1 ? ~(v >>> 1) : v >>> 1;
    }
    varuint64() {
        let r = 0n;
        let s = 0n;
        let x;
        do {
            x = this.byte();
            r |= BigInt(x & 127) << s;
            s += 7n;
        } while (x & 128 && s < 63n);
        return r;
    }
    float() {
        if (this.b[this.i] === 0) {
            this.i++;
            return 0;
        }
        let bits = this.b.readInt32LE(this.i);
        this.i += 4;
        bits = (bits << 23) | (bits >>> 9);
        const view = new DataView(new ArrayBuffer(4));
        view.setInt32(0, bits);
        return view.getFloat32(0);
    }
    string() {
        const start = this.i;
        while (this.b[this.i] !== 0) this.i++;
        return this.b.toString('utf8', start, this.i++);
    }
}

const NATIVE = ['bool', 'byte', 'int', 'uint', 'float', 'string', 'int64', 'uint64'];

function readSchema(buf) {
    const r = new Reader(buf);
    const defs = [];
    for (let n = r.varuint(), i = 0; i < n; i++) {
        const name = r.string();
        const kind = ['ENUM', 'STRUCT', 'MESSAGE'][r.byte()];
        const fields = [];
        for (let fc = r.varuint(), j = 0; j < fc; j++)
            fields.push({ name: r.string(), type: r.varint(), isArray: r.byte() !== 0, value: r.varuint() });
        defs.push({ name, kind, fields });
    }
    for (const d of defs) {
        d.byValue = new Map(d.fields.map((f) => [f.value, f]));
        for (const f of d.fields) f.typeName = f.type < 0 ? NATIVE[~f.type] : defs[f.type].name;
    }
    return Object.fromEntries(defs.map((d) => [d.name, d]));
}

function decode(schema, r, type) {
    switch (type) {
        case 'bool': return r.byte() !== 0;
        case 'byte': return r.byte();
        case 'int': return r.varint();
        case 'uint': return r.varuint();
        case 'float': return r.float();
        case 'string': return r.string();
        case 'int64': { const v = r.varuint64(); return Number(v & 1n ? ~(v >> 1n) : v >> 1n); }
        case 'uint64': return Number(r.varuint64());
    }
    const def = schema[type];
    if (def.kind === 'ENUM') {
        const v = r.varuint();
        return def.byValue.get(v)?.name ?? v;
    }
    const field = (f) => {
        if (!f.isArray) return decode(schema, r, f.typeName);
        const n = r.varuint();
        if (f.typeName === 'byte') {
            const bytes = r.b.subarray(r.i, r.i + n); // géométrie des vecteurs, images…
            r.i += n;
            return bytes;
        }
        const arr = new Array(n);
        for (let k = 0; k < n; k++) arr[k] = decode(schema, r, f.typeName);
        return arr;
    };
    const out = {};
    if (def.kind === 'STRUCT') {
        for (const f of def.fields) out[f.name] = field(f);
        return out;
    }
    for (;;) {
        const id = r.varuint();
        if (id === 0) return out;
        const f = def.byValue.get(id);
        if (!f) throw new Error(`.fig : champ ${id} inconnu dans ${type}`);
        out[f.name] = field(f);
    }
}

/** .fig → message Kiwi décodé ({ nodeChanges: [...] }). */
export async function readFig(path) {
    const file = fs.readFileSync(path);
    const canvas = file.subarray(0, 8).toString() === 'fig-kiwi' ? file : unzipEntry(file, 'canvas.fig');
    if (!canvas || canvas.subarray(0, 8).toString() !== 'fig-kiwi') throw new Error(`${path} n'est pas un fichier .fig reconnu`);
    const chunks = [];
    for (let o = 12; o < canvas.length; ) {
        const n = canvas.readUInt32LE(o);
        chunks.push(canvas.subarray(o + 4, o + 4 + n));
        o += 4 + n;
    }
    const schema = readSchema(await inflate(chunks[0]));
    return decode(schema, new Reader(await inflate(chunks[1])), 'Message');
}

/* ---------- Conversion au format de l'API REST ---------- */

const gid = (g) => (g ? `${g.sessionID}:${g.localID}` : null);

function variableValue(d) {
    if (!d) return undefined;
    if (d.dataType === 'ALIAS') return { type: 'VARIABLE_ALIAS', id: gid(d.value?.alias?.guid) };
    const v = d.value ?? {};
    return { COLOR: v.colorValue, FLOAT: v.floatValue, STRING: v.textValue, BOOLEAN: v.boolValue }[d.dataType];
}

/** → réponse équivalente à GET /v1/files/:key/variables/local */
export function variablesFromFig(message) {
    const nodes = message.nodeChanges ?? [];
    const variableCollections = {};
    for (const s of nodes.filter((n) => n.type === 'VARIABLE_SET')) {
        const modes = (s.variableSetModes ?? []).map((m) => ({ modeId: gid(m.id), name: m.name }));
        variableCollections[gid(s.guid)] = { id: gid(s.guid), name: s.name, modes, defaultModeId: modes[0]?.modeId, variableIds: [] };
    }
    const variables = {};
    for (const n of nodes.filter((x) => x.type === 'VARIABLE')) {
        const id = gid(n.guid);
        const collection = gid(n.variableSetID?.guid);
        const valuesByMode = {};
        for (const e of n.variableDataValues?.entries ?? []) valuesByMode[gid(e.modeID)] = variableValue(e.variableData);
        const web = n.codeSyntax?.entries?.find((e) => e.platform === 'WEB')?.value;
        variables[id] = {
            id,
            name: n.name,
            remote: Boolean(n.sourceLibraryKey || n.variableSetID?.assetRef),
            variableCollectionId: collection,
            resolvedType: n.variableResolvedType,
            valuesByMode,
            codeSyntax: web ? { WEB: web } : {},
        };
        variableCollections[collection]?.variableIds.push(id);
    }
    return { status: 200, error: false, meta: { variableCollections, variables } };
}

/** Propriétés typographiques d'un nœud .fig (style ou calque texte) au format de l'API. */
function typeStyle(n) {
    const lh = n.lineHeight ?? {};
    const style = { fontFamily: n.fontName?.family, fontWeight: n.fontName?.style, fontSize: n.fontSize };
    if (lh.units === 'RAW') Object.assign(style, { lineHeightUnit: 'FONT_SIZE_%', lineHeightPercentFontSize: lh.value * 100 });
    else if (lh.units === 'PERCENT') Object.assign(style, { lineHeightUnit: 'FONT_SIZE_%', lineHeightPercentFontSize: lh.value });
    else if (lh.units === 'PIXELS') Object.assign(style, { lineHeightUnit: 'PIXELS', lineHeightPx: lh.value });
    const bound = (n.variableConsumptionMap?.entries ?? []).some((e) => e.variableField === 'FONT_SIZE');
    return { style, ...(bound ? { boundVariables: { fontSize: {} } } : {}) };
}

/** → { styles, document } : Text Styles au format de GET /v1/files/:key (sans le reste de l'arbre). */
export function textStylesFromFig(message) {
    const styles = {};
    const children = [];
    for (const n of (message.nodeChanges ?? []).filter((x) => x.styleType === 'TEXT')) {
        const id = gid(n.guid);
        styles[id] = { key: id, name: n.name, styleType: 'TEXT' };
        children.push({ id: `style-${id}`, type: 'TEXT', name: n.name, styles: { text: id }, ...typeStyle(n) });
    }
    return { styles, document: { id: '0:0', type: 'DOCUMENT', children } };
}

/* ---------- Arbre de la maquette au format de GET /v1/files/:key ---------- */

const TYPES = { SYMBOL: 'COMPONENT', ROUNDED_RECTANGLE: 'RECTANGLE', CANVAS: 'CANVAS' };
const parseVariant = (name) =>
    Object.fromEntries(
        String(name)
            .split(',')
            .map((p) => p.split('=').map((s) => s.trim()))
            .filter((p) => p.length === 2)
            .map(([k, v]) => [k, { type: 'VARIANT', value: v }]),
    );

/**
 * → { document, styles, components, componentSets } comme l'API REST : les instances sont
 * développées (enfants du composant + surcharges : textes, visibilité, variantes échangées,
 * propriétés de composant).
 */
export function documentFromFig(message) {
    const nodes = message.nodeChanges ?? [];
    const byId = new Map(nodes.map((n) => [gid(n.guid), n]));
    const kids = new Map();
    for (const n of nodes) {
        const p = gid(n.parentIndex?.guid);
        if (!kids.has(p)) kids.set(p, []);
        kids.get(p).push(n);
    }
    for (const list of kids.values()) list.sort((a, b) => (a.parentIndex.position < b.parentIndex.position ? -1 : 1));
    const childrenOf = (n) => kids.get(gid(n.guid)) ?? [];

    const styles = {};
    for (const n of nodes.filter((x) => x.styleType)) styles[gid(n.guid)] = { key: gid(n.guid), name: n.name, styleType: n.styleType };
    const components = {};
    const componentSets = {};
    for (const n of nodes.filter((x) => x.type === 'SYMBOL')) {
        const parent = byId.get(gid(n.parentIndex?.guid));
        const set = parent?.isStateGroup ? gid(parent.guid) : undefined;
        if (set) componentSets[set] = { key: set, name: parent.name };
        components[gid(n.guid)] = { key: gid(n.guid), name: n.name, componentSetId: set };
    }

    const propMap = (list) => new Map((list ?? []).map((a) => [gid(a.defID), a.value]));

    /**
     * @param n      nœud source
     * @param scope  { ovr: Map(chemin → surcharge), props: Map(defID → valeur) } de l'instance englobante
     * @param idPath préfixe d'identifiant façon API (« I12:3;45:6 »)
     */
    function convert(n, scope, idPath, depth = 0) {
        const own = gid(n.guid);
        const o = scope.ovr.get(own) ?? {};
        const ref = (field) => (n.componentPropRefs ?? []).find((r) => r.componentPropNodeField === field);
        const propOf = (field) => {
            const r = ref(field);
            return r ? scope.props.get(gid(r.defID)) : undefined;
        };
        const id = idPath ? `${idPath};${own}` : own;
        const out = {
            id,
            name: n.name,
            type: TYPES[n.type] ?? n.type,
            visible: o.visible ?? propOf('VISIBLE')?.boolValue ?? n.visible !== false,
        };
        if (n.size) out.absoluteBoundingBox = { width: n.size.x, height: n.size.y };
        if (n.stackMode && n.stackMode !== 'NONE') {
            out.layoutMode = n.stackMode;
            out.itemSpacing = n.stackSpacing ?? 0;
            if (n.stackWrap === 'WRAP') out.layoutWrap = 'WRAP';
        } else out.layoutMode = 'NONE';
        if (n.stackChildPrimaryGrow) out.layoutGrow = 1;
        if ((n.fillPaints ?? []).some((p) => p.type === 'IMAGE' && p.visible !== false)) out.fills = [{ type: 'IMAGE' }];
        if (n.type === 'TEXT') {
            out.characters = o.textData?.characters ?? propOf('TEXT_DATA')?.textValue?.characters ?? n.textData?.characters ?? '';
            const style = gid((o.styleIdForText ?? n.styleIdForText)?.guid);
            if (style) out.styles = { text: style };
            Object.assign(out, typeStyle(n));
        }
        if (depth > 40) return out;

        if (n.type === 'INSTANCE') {
            const swapped = gid(o.overriddenSymbolID) ?? gid(propOf('OVERRIDDEN_SYMBOL_ID')?.guidValue);
            const symbol = byId.get(swapped ?? gid(n.symbolData?.symbolID));
            if (!symbol) return out;
            out.componentId = gid(symbol.guid);
            out.componentProperties = parseVariant(symbol.name);
            // surcharges visibles depuis cette instance : celles de l'instance englobante qui la
            // traversent (prioritaires), puis les siennes
            const ovr = new Map();
            for (const s of n.symbolData?.symbolOverrides ?? []) ovr.set(s.guidPath.guids.map(gid).join('/'), s);
            for (const [k, v] of scope.ovr) if (k.startsWith(own + '/')) ovr.set(k.slice(own.length + 1), { ...ovr.get(k.slice(own.length + 1)), ...v });
            const props = new Map([...propMap(n.componentPropAssignments), ...propMap(o.componentPropAssignments)]);
            const inner = { ovr, props };
            out.children = childrenOf(symbol).map((c) => convert(c, inner, idPath ? `${idPath};${own}` : `I${own}`, depth + 1));
            return out;
        }
        const list = childrenOf(n);
        if (list.length) out.children = list.map((c) => convert(c, scope, idPath, depth + 1));
        return out;
    }

    const root = { ovr: new Map(), props: new Map() };
    const doc = nodes.find((n) => n.type === 'DOCUMENT');
    const pages = childrenOf(doc).filter((p) => p.type === 'CANVAS').map((p) => convert(p, root, ''));
    // Définitions des Text Styles en premier : readTextStyles les lit avant les calques qui les utilisent
    const stylesHolder = { id: 'text-styles', name: '__text-styles', type: 'FRAME', visible: false, children: textStylesFromFig(message).document.children };
    return { name: 'fig', styles, components, componentSets, document: { id: '0:0', type: 'DOCUMENT', children: [stylesHolder, ...pages] } };
}

/* ---------- Géométrie des icônes (équivalent de GET /v1/files/:key/nodes?geometry=paths) ---------- */

/** Tracé binaire Figma (commande 1 octet + flottants) → chemin SVG absolu « M x y C … Z ». */
export function blobToPath(blob) {
    const out = [];
    const arity = { 0: 0, 1: 2, 2: 2, 3: 4, 4: 6 };
    for (let i = 0; i < blob.length; ) {
        const cmd = blob[i++];
        if (!(cmd in arity)) break;
        const values = [];
        for (let k = 0; k < arity[cmd]; k++, i += 4) values.push(Number(blob.readFloatLE(i).toFixed(4)));
        out.push(['Z', 'M', 'L', 'Q', 'C'][cmd] + (values.length ? ` ${values.join(' ')}` : ''));
    }
    return out.join(' ');
}

/**
 * Frames de jeux d'icônes (nom correspondant à `pattern`, ex. « Base/Icon Set/Default ») avec la
 * géométrie de leurs vecteurs → { nodes: { id: { document } } }, comme l'API avec geometry=paths.
 */
export function iconNodesFromFig(message, pattern) {
    const nodes = message.nodeChanges ?? [];
    const blobs = message.blobs ?? [];
    const kids = new Map();
    for (const n of nodes) {
        const p = gid(n.parentIndex?.guid);
        if (!kids.has(p)) kids.set(p, []);
        kids.get(p).push(n);
    }
    for (const list of kids.values()) list.sort((a, b) => (a.parentIndex.position < b.parentIndex.position ? -1 : 1));
    const geometry = (list) =>
        (list ?? [])
            .map((g) => ({ path: blobToPath(blobs[g.commandsBlob]?.bytes ?? Buffer.alloc(0)), windingRule: g.windingRule === 'ODD' ? 'EVENODD' : g.windingRule }))
            .filter((g) => g.path);
    const visiblePaints = (list) => (list ?? []).filter((p) => p.visible !== false).map((p) => ({ type: p.type }));
    const convert = (n) => {
        const t = n.transform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
        const out = {
            id: gid(n.guid),
            name: n.name,
            type: TYPES[n.type] ?? n.type,
            visible: n.visible !== false,
            relativeTransform: [[t.m00, t.m01, t.m02], [t.m10, t.m11, t.m12]],
            size: n.size ? { x: n.size.x, y: n.size.y } : undefined,
            fills: visiblePaints(n.fillPaints),
            strokes: visiblePaints(n.strokePaints),
            fillGeometry: geometry(n.fillGeometry),
            strokeGeometry: geometry(n.strokeGeometry),
        };
        const children = kids.get(gid(n.guid)) ?? [];
        if (children.length) out.children = children.map(convert);
        return out;
    };
    const re = new RegExp(pattern, 'i');
    const result = {};
    for (const n of nodes.filter((x) => x.type === 'FRAME' && re.test(x.name ?? ''))) result[gid(n.guid)] = { document: convert(n) };
    return { nodes: result };
}
