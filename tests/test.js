import { suite, test } from 'mocha';
import assert from 'assert';
import { Packr } from 'msgpackr'; // v2 — no randomAccessStructure
import { Packr as LegacyPackr } from 'msgpackr-legacy'; // v1.11 — has randomAccessStructure
import { createStructon } from '../index.js';

const Structon = createStructon(Packr); // structon wrapping msgpackr v2

// ── helpers ──────────────────────────────────────────────────────────────────

function roundtrip(enc, value) {
	return enc.decode(enc.encode(value));
}

// Materialize a lazy struct into a plain object for deep-equality checks
function materialize(obj) {
	if (obj && typeof obj.toJSON === 'function') return obj.toJSON();
	return obj;
}

// ── basic types ───────────────────────────────────────────────────────────────

suite('structon – basic types', function () {
	const enc = new Structon({ structures: [] });

	test('small integer field', function () {
		const result = roundtrip(enc, { x: 5 });
		assert.strictEqual(result.x, 5);
	});

	test('larger integer field (num32)', function () {
		const result = roundtrip(enc, { count: 100000 });
		assert.strictEqual(result.count, 100000);
	});

	test('negative integer', function () {
		const result = roundtrip(enc, { delta: -42 });
		assert.strictEqual(result.delta, -42);
	});

	test('float64 field', function () {
		const result = roundtrip(enc, { ratio: 3.141592653589793 });
		assert.strictEqual(result.ratio, 3.141592653589793);
	});

	test('float32-representable number', function () {
		const result = roundtrip(enc, { value: 1.5 });
		assert.strictEqual(result.value, 1.5);
	});

	test('ASCII string field (ascii0 optimisation)', function () {
		const result = roundtrip(enc, { name: 'Alice' });
		assert.strictEqual(result.name, 'Alice');
	});

	test('second ASCII string (ascii8)', function () {
		const result = roundtrip(enc, { first: 'Alice', last: 'Smith' });
		assert.strictEqual(result.first, 'Alice');
		assert.strictEqual(result.last, 'Smith');
	});

	test('UTF-8 string field', function () {
		const result = roundtrip(enc, { greeting: 'héllo wörld' });
		assert.strictEqual(result.greeting, 'héllo wörld');
	});

	test('boolean true/false', function () {
		const result = roundtrip(enc, { active: true });
		assert.strictEqual(result.active, true);
		const result2 = roundtrip(enc, { active: false });
		assert.strictEqual(result2.active, false);
	});

	test('null field', function () {
		const enc2 = new Structon({ structures: [] });
		// First encode with a number so the transition for the field is established
		roundtrip(enc2, { val: 1 });
		const result = roundtrip(enc2, { val: null });
		assert.strictEqual(result.val, null);
	});

	test('date field', function () {
		const d = new Date('2024-01-15T12:00:00.000Z');
		const result = roundtrip(enc, { ts: d });
		assert.ok(result.ts instanceof Date);
		assert.strictEqual(result.ts.getTime(), d.getTime());
	});
});

// ── multiple fields ───────────────────────────────────────────────────────────

suite('structon – multiple fields', function () {
	const enc = new Structon({ structures: [] });

	test('mixed number and string fields', function () {
		const obj = { name: 'Bob', age: 25, score: 99.5 };
		const result = roundtrip(enc, obj);
		assert.strictEqual(result.name, 'Bob');
		assert.strictEqual(result.age, 25);
		assert.strictEqual(result.score, 99.5);
	});

	test('toJSON produces correct values', function () {
		const obj = { id: 1, label: 'test', active: true };
		const encoded = enc.encode(obj);
		const result = enc.decode(encoded);
		const plain = materialize(result);
		assert.strictEqual(plain.id, 1);
		assert.strictEqual(plain.label, 'test');
		assert.strictEqual(plain.active, true);
	});

	test('nested object field', function () {
		const obj = { id: 7, meta: { kind: 'widget', count: 3 } };
		const result = roundtrip(enc, obj);
		assert.strictEqual(result.id, 7);
		const meta = result.meta;
		// nested is encoded by base Packr, comes back as plain object
		assert.strictEqual(meta.kind, 'widget');
		assert.strictEqual(meta.count, 3);
	});
});

// ── struct is random-access (lazy) ────────────────────────────────────────────

suite('structon – random access', function () {
	const enc = new Structon({ structures: [] });

	test('encoded bytes start with struct header byte (0x20-0x3f)', function () {
		const buf = enc.encode({ x: 1 });
		assert.ok(buf[0] >= 0x20 && buf[0] < 0x40, `expected struct header, got 0x${buf[0].toString(16)}`);
	});

	test('individual properties are lazily accessible without full decode', function () {
		const obj = { name: 'lazy', count: 42, flag: true };
		const buf = enc.encode(obj);
		const result = enc.decode(buf);
		// Accessing just one property should work
		assert.strictEqual(result.count, 42);
	});

	test('same structure encoded twice reuses record id', function () {
		const enc2 = new Structon({ structures: [] });
		const buf1 = enc2.encode({ a: 1, b: 'x' });
		const buf2 = enc2.encode({ a: 2, b: 'y' });
		// Both should use the same record id (same first header byte)
		assert.strictEqual(buf1[0], buf2[0]);
	});

	test('different structures get different record ids', function () {
		const enc2 = new Structon({ structures: [] });
		const buf1 = enc2.encode({ x: 1 });
		const buf2 = enc2.encode({ y: 2 });
		assert.notStrictEqual(buf1[0], buf2[0]);
	});
});

// ── non-struct values fall through to base Packr ─────────────────────────────

suite('structon – non-struct pass-through', function () {
	const enc = new Structon({ structures: [] });

	test('arrays are encoded/decoded by base Packr', function () {
		const arr = [1, 2, 3];
		const buf = enc.encode(arr);
		const result = enc.decode(buf);
		assert.deepStrictEqual(result, arr);
	});

	test('strings are encoded/decoded by base Packr', function () {
		const buf = enc.encode('hello');
		assert.strictEqual(enc.decode(buf), 'hello');
	});

	test('numbers are encoded/decoded by base Packr', function () {
		const buf = enc.encode(42);
		assert.strictEqual(enc.decode(buf), 42);
	});

	test('null is encoded/decoded by base Packr', function () {
		const buf = enc.encode(null);
		assert.strictEqual(enc.decode(buf), null);
	});

	test('Map is encoded/decoded by base Packr', function () {
		const enc2 = new Structon({ structures: [], mapsAsObjects: false });
		const m = new Map([['a', 1]]);
		const result = enc2.decode(enc2.encode(m));
		assert.strictEqual(result.get('a'), 1);
	});
});

// ── structure persistence ─────────────────────────────────────────────────────

suite('structon – structure persistence', function () {
	test('structures are saved and reloaded via saveStructures / getStructures', function () {
		let savedStructures = null;

		const enc1 = new Structon({
			structures: [],
			saveStructures(s) { savedStructures = s; },
		});

		// Encode to establish a structure
		enc1.encode({ name: 'Alice', age: 30 });
		assert.ok(savedStructures !== null, 'saveStructures should have been called');

		// Create a fresh decoder that loads the saved structures
		const enc2 = new Structon({
			structures: [],
			getStructures() { return savedStructures; },
		});

		// Encode with enc1 (uses known structure), decode with enc2 (loads it)
		const buf = enc1.encode({ name: 'Bob', age: 25 });
		const result = enc2.decode(buf);
		assert.strictEqual(result.name, 'Bob');
		assert.strictEqual(result.age, 25);
	});

	// Regression: _saveTypedStructures must forward isCompatible as the second arg so a saveStructures
	// implementation can run its optimistic CAS. Dropping it let a concurrent same-length typed-struct
	// save silently clobber the previous one (HarperFast/harper#1441). The fast-path encode goes through
	// the base class's own saveStructures call (which already passes isCompatible), so we exercise
	// _saveTypedStructures directly — the standalone-path call site this guards.
	test('_saveTypedStructures forwards isCompatible as the second argument (harper#1441)', function () {
		const calls = [];
		const enc = new Structon({
			structures: [],
			saveStructures(structures, isCompatible) {
				calls.push({ structures, isCompatible });
				return true;
			},
		});

		// Establish a typed struct so prepareStructures wraps {named, typed} and attaches isCompatible.
		enc.encode({ name: 'Alice', age: 30 });
		calls.length = 0; // ignore any saves from the encode path; we test _saveTypedStructures itself

		enc._saveTypedStructures();

		assert.strictEqual(calls.length, 1, '_saveTypedStructures should call saveStructures once');
		const last = calls[0];
		assert.strictEqual(typeof last.isCompatible, 'function', 'isCompatible must be forwarded as the second arg');
		assert.strictEqual(
			last.isCompatible,
			last.structures.isCompatible,
			'the forwarded isCompatible must be the one prepareStructures attached to the structures'
		);
	});
});

// ── binary compatibility with msgpackr's randomAccessStructure ──────────────
//
// These tests pin a legacy msgpackr (with struct.js) and verify that bytes
// flow correctly in BOTH directions:
//   1. Structon writes  →  native msgpackr reads
//   2. native msgpackr writes  →  Structon reads
//
// msgpackr's struct.js is imported via a relative path because msgpackr's
// package "exports" map does not expose ./struct.js publicly; the side-effect
// import registers the read/write hooks on Packr's setWriteStructSlots /
// setReadStruct globals.

// ── structon with msgpackr v2 ─────────────────────────────────────────────────

suite('structon – with msgpackr v2', function () {
	// The top-level Structon already wraps v2 Packr, but this suite makes it explicit.
	test('basic roundtrip using msgpackr v2 as the base encoder', function () {
		const enc = new Structon({ structures: [] });
		const result = roundtrip(enc, { name: 'v2 user', age: 42, active: true });
		assert.strictEqual(result.name, 'v2 user');
		assert.strictEqual(result.age, 42);
		assert.strictEqual(result.active, true);
	});

	test('struct bytes are still produced (not plain msgpack records)', function () {
		const enc = new Structon({ structures: [] });
		const buf = enc.encode({ x: 1, y: 2 });
		assert.ok(buf[0] >= 0x20 && buf[0] < 0x40, 'expected struct header byte');
	});

	test('msgpackr v2 Packr alone does not produce struct bytes', function () {
		const plain = new Packr({ structures: [] });
		const buf = plain.pack({ x: 1, y: 2 });
		// v2 encodes as a msgpack record (0x40+) or map, not a struct
		assert.ok(buf[0] < 0x20 || buf[0] >= 0x40, 'v2 alone should not produce struct header bytes');
	});
});

// ── binary compatibility with msgpackr v1.11 randomAccessStructure ────────────
//
// These tests verify that bytes flow correctly in both directions between
// structon and msgpackr v1.11's native randomAccessStructure implementation:
//   1. Structon writes  →  msgpackr v1.11 reads
//   2. msgpackr v1.11 writes  →  Structon reads
//
// struct.js is imported via the direct node_modules path because msgpackr's
// exports map does not expose it publicly; the side-effect import registers
// the read/write hooks on the legacy Packr's globals.

await import('../node_modules/msgpackr-legacy/struct.js');

suite('structon – msgpackr v1.11 randomAccessStructure round-trip', function () {
	test('Structon → msgpackr v1.11: bytes produced by Structon are decoded by legacy Packr', function () {
		const sEnc = new Structon({ structures: [] });
		const buf = sEnc.encode({ name: 'compat', value: 42 });

		const nativePackr = new LegacyPackr({
			structures: [],
			randomAccessStructure: true,
		});
		nativePackr.typedStructs = sEnc.typedStructs;

		const result = nativePackr.unpack(buf);
		assert.strictEqual(result.name, 'compat');
		assert.strictEqual(result.value, 42);
	});

	test('msgpackr v1.11 → Structon: bytes produced by legacy Packr are decoded by Structon', function () {
		const nativePackr = new LegacyPackr({
			structures: [],
			randomAccessStructure: true,
		});
		const buf = nativePackr.encode({ id: 7, label: 'native', amount: 1.5 });

		const sEnc = new Structon({ structures: [] });
		sEnc.typedStructs = nativePackr.typedStructs;

		const result = sEnc.decode(buf);
		assert.strictEqual(result.id, 7);
		assert.strictEqual(result.label, 'native');
		assert.strictEqual(result.amount, 1.5);
	});

	test('round-trip with mixed types and a nested object', function () {
		const sharedStructures = [];
		const nativePackr = new LegacyPackr({
			structures: sharedStructures,
			randomAccessStructure: true,
		});

		const value = {
			id: 100,
			name: 'mixed',
			active: true,
			ts: new Date('2024-06-15T10:00:00.000Z'),
			meta: { kind: 'sample', priority: 5 },
		};

		const buf = nativePackr.encode(value);

		// Pass the same structures array so the inner msgpack record id used for
		// the nested object can be resolved.
		const sEnc = new Structon({ structures: nativePackr.structures });
		sEnc.typedStructs = nativePackr.typedStructs;

		const result = sEnc.decode(buf);
		assert.strictEqual(result.id, 100);
		assert.strictEqual(result.name, 'mixed');
		assert.strictEqual(result.active, true);
		assert.ok(result.ts instanceof Date);
		assert.strictEqual(result.ts.getTime(), value.ts.getTime());
		assert.strictEqual(result.meta.kind, 'sample');
		assert.strictEqual(result.meta.priority, 5);
	});

	test('Structon and msgpackr v1.11 produce byte-identical output for the same input', function () {
		const value = { x: 5, label: 'hello', flag: true };

		const sEnc = new Structon({ structures: [] });
		const sBuf = sEnc.encode(value);

		const nativePackr = new LegacyPackr({
			structures: [],
			randomAccessStructure: true,
		});
		const nBuf = nativePackr.encode(value);

		assert.deepStrictEqual(
			Array.from(sBuf),
			Array.from(nBuf),
			'Structon and msgpackr v1.11 should emit identical byte sequences'
		);
	});
});

// ── multiple encodings of the same structure ──────────────────────────────────

suite('structon – repeated encodings', function () {
	const enc = new Structon({ structures: [] });

	test('10 objects with the same shape round-trip correctly', function () {
		for (let i = 0; i < 10; i++) {
			const obj = { id: i, name: `user${i}`, score: i * 1.5 };
			const result = roundtrip(enc, obj);
			assert.strictEqual(result.id, i);
			assert.strictEqual(result.name, `user${i}`);
			assert.strictEqual(result.score, i * 1.5);
		}
	});

	test('two different structures coexist', function () {
		const enc2 = new Structon({ structures: [] });
		const typeA = { kind: 'A', x: 1 };
		const typeB = { kind: 'B', y: 2, z: 3 };

		const ra = roundtrip(enc2, typeA);
		const rb = roundtrip(enc2, typeB);
		assert.strictEqual(ra.kind, 'A');
		assert.strictEqual(ra.x, 1);
		assert.strictEqual(rb.kind, 'B');
		assert.strictEqual(rb.y, 2);
		assert.strictEqual(rb.z, 3);
	});
});

// ── round-trip when the shared data is persisted via the encoder itself ───────
//
// Regression: when a host (like a database) routes saved structures through the
// same encoder, the Map produced by prepareStructures gets serialized and round-
// tripped through msgpackr.  Earlier versions of onLoadedStructures checked
// `instanceof Map` and silently dropped non-Map payloads, and never returned a
// value — so msgpackr's _mergeStructures saw `undefined`, defaulted to [], and
// overwrote this.structures.  Records that referenced msgpackr's named record
// IDs then failed to decode.

suite('structon – shared data round-tripped through the encoder', function () {
	test('nested record-format objects survive a fresh reader when shared data is encoded', function () {
		let savedBuffer = null;
		const writer = new Structon({
			structures: [],
			saveStructures(structures) { savedBuffer = writer.encode(structures); },
			getStructures() { return savedBuffer ? writer.decode(savedBuffer) : undefined; },
		});

		// `permission: { super_user: true }` is encoded as a msgpackr record:
		// 1 marker byte (0x40+) + 1 byte for `true`.  A fresh reader needs the
		// named structures to interpret the marker.
		const buf = writer.encode({ id: 'super_user', permission: { super_user: true } });

		const reader = new Structon({
			structures: [],
			getStructures() { return savedBuffer ? reader.decode(savedBuffer) : undefined; },
		});
		const result = reader.decode(buf);
		assert.deepStrictEqual(materialize(result).permission, { super_user: true });
	});

	test('onLoadedStructures handles a plain-object shared-data payload', function () {
		// Simulate what msgpackr produces when `mapsAsObjects: true` turns a
		// saved Map into a plain object on the way back.
		let savedAsObject = null;
		const writer = new Structon({
			structures: [],
			saveStructures(structures) {
				if (structures instanceof Map) {
					savedAsObject = { named: structures.get('named'), typed: structures.get('typed') };
				}
			},
			getStructures() { return savedAsObject; },
		});
		const buf = writer.encode({ id: 'super_user', permission: { super_user: true } });

		const reader = new Structon({
			structures: [],
			getStructures() { return savedAsObject; },
		});
		const result = reader.decode(buf);
		assert.deepStrictEqual(materialize(result).permission, { super_user: true });
	});
});

// ── shared structures loaded in the middle of a record ──────────────────────

suite('structon – shared structures loaded in the middle of a record', function () {
	const StandaloneStructon = createStructon(LegacyPackr); // v1.11: no struct hooks → standalone path
	const cases = [
		{ name: 'one-byte record ids', Reader: Structon, maxOwnStructures: undefined, definitionByte: 0xd4 },
		{ name: 'two-byte record ids', Reader: Structon, maxOwnStructures: 256, definitionByte: 0xd5 },
		{ name: 'standalone path', Reader: StandaloneStructon, maxOwnStructures: undefined, definitionByte: 0xd4 },
	];
	for (const { name, Reader, maxOwnStructures, definitionByte } of cases) {
		test(`a fresh reader keeps the record's own structures (${name})`, function () {
			let savedBuffer = null;
			const writer = new Structon({
				structures: [],
				maxOwnStructures,
				saveStructures(structures) { savedBuffer = writer.encode(structures); return true; },
				getStructures() { return savedBuffer ? writer.decode(savedBuffer) : undefined; },
			});
			writer._writeStruct = () => 0;
			// A full shared dictionary makes the record below define its own structures inline.
			for (let i = 0; i < 32; i++) writer.encode({ ['shared' + i]: i });
			assert.strictEqual(writer.decode(savedBuffer).length, 32);
			// The shared reference has to fall between two uses of the same own structure.
			const value = { id: 'r1', items: [{ x: 1, y: 2 }, { shared0: 0 }, { x: 3, y: 4 }] };
			const buf = writer.encode(value);
			assert.strictEqual(buf[0], definitionByte); // fixext 1 or 2: an inline record definition with a one- or two-byte id

			const reader = new Reader({
				getStructures() { return savedBuffer ? reader.decode(savedBuffer) : undefined; },
			});
			assert.deepStrictEqual(reader.decode(buf), value);
		});
	}
});

// ── struct-write disabled: records-mode output stays decodable without struct support ──
//
// A host can clear `_writeStruct` to fall back to plain msgpackr records mode while keeping
// `_readStruct` so it can still decode previously-written struct data. For that to be
// downgrade-safe, prepareStructures must save the shared structures in the legacy plain-array
// form (not the {named,typed} Map) whenever there are no typed structs — otherwise a reader
// without struct support (msgpackr v1 / no randomAccessStructure) can't load the structures
// and fails to resolve record references.

suite('structon – struct-write disabled stays records-mode / v1-decodable', function () {
	test('no typed structs: saved structures are a plain array, not a Map', function () {
		let saved = null;
		const enc = new Structon({
			structures: [],
			saveStructures(structures) { saved = structures; return true; },
			getStructures() { return saved; },
		});
		enc._writeStruct = undefined; // records-mode writes; struct reads retained

		const buf = enc.encode({ name: 'compat', value: 42 });
		assert.ok(buf[0] < 0x20 || buf[0] >= 0x40, 'expected records-mode byte, not a struct header');
		assert.ok(Array.isArray(saved), 'structures should be saved as a plain array when there are no typed structs');
	});

	test('records-mode output + plain-array structures decode on a v1 reader without randomAccessStructure', function () {
		let savedBuffer = null;
		const writer = new Structon({
			structures: [],
			saveStructures(structures) { savedBuffer = writer.encode(structures); return true; },
			getStructures() { return savedBuffer ? writer.decode(savedBuffer) : undefined; },
		});
		writer._writeStruct = undefined;

		const buf = writer.encode({ name: 'compat', value: 42, active: true });

		// Plain msgpackr v1 reader, NO randomAccessStructure, fed the saved structures.
		const legacyStructures = savedBuffer ? new LegacyPackr().decode(savedBuffer) : [];
		assert.ok(Array.isArray(legacyStructures), 'saved structures must be a plain array for a v1 reader');
		const legacy = new LegacyPackr({ useRecords: true, structures: legacyStructures });
		const result = legacy.unpack(buf);
		assert.strictEqual(result.name, 'compat');
		assert.strictEqual(result.value, 42);
		assert.strictEqual(result.active, true);
	});

	test('struct reads still work with struct writes disabled (existing struct data stays readable)', function () {
		let savedBuffer = null;
		const oldEnc = new Structon({
			structures: [],
			saveStructures(structures) { savedBuffer = oldEnc.encode(structures); return true; },
			getStructures() { return savedBuffer ? oldEnc.decode(savedBuffer) : undefined; },
		});
		const structBuf = oldEnc.encode({ name: 'legacy', value: 7 });
		assert.ok(structBuf[0] >= 0x20 && structBuf[0] < 0x40, 'old encoder should produce struct bytes');

		const newEnc = new Structon({
			structures: [],
			getStructures() { return savedBuffer ? newEnc.decode(savedBuffer) : undefined; },
		});
		newEnc._writeStruct = undefined;
		const result = newEnc.decode(structBuf);
		assert.strictEqual(materialize(result).name, 'legacy');
		assert.strictEqual(materialize(result).value, 7);
	});

	test('_writeStruct = () => 0 keeps the struct-safe integer boundary (ints 0x20-0x3f written as uint8)', function () {
		// A host that wants records-mode writes but retains struct READS should bail the write
		// hook (return 0) rather than clear it. Clearing it would shift msgpackr's fixint boundary
		// to 0x40, emitting bare fixints for top-level ints 0x20-0x3f — which the active struct
		// read hook then misreads as struct headers. Bailing keeps them as uint8 (0xcc XX).
		const enc = new Structon({ structures: [] });
		enc._writeStruct = () => 0;
		for (const v of [32, 35, 63]) {
			const buf = Uint8Array.prototype.slice.call(enc.encode(v));
			assert.strictEqual(buf[0], 0xcc, `value ${v} should use the uint8 marker (0xcc), not a bare fixint`);
			assert.strictEqual(enc.decode(buf), v, `value ${v} should round-trip`);
		}
		assert.ok(enc.encode(31)[0] < 0x20, 'values below the struct range stay positive fixints');
	});
});

// ── maxOwnStructures cap (fast path) ──────────────────────────────────────────
//
// typedStructs is append-only and pinned on the long-lived encoder. The encoder
// branches per-field on value width (num8/num32/num64, float32/float64), so a
// sparse, width-heterogeneous schema mints a distinct structure for every
// (key-set × width-combination) — far more than the number of distinct key-sets.
// maxOwnStructures bounds that growth: once the cap is reached, novel shapes fall
// back to plain encoding (useRecords:false → msgpack maps here) instead of growing
// the dictionary, and everything still round-trips.

suite('structon – maxOwnStructures cap', function () {
	// Normalize a decoded record (lazy struct or plain map) to a comparable plain object.
	function plain(d) {
		if (d && typeof d.toJSON === 'function') return d.toJSON();
		return { ...d };
	}
	// Deterministic PRNG so the generated shape space is reproducible.
	function makeGen() {
		let seed = 12345;
		const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
		return function makeRec() {
			const o = {};
			for (let f = 0; f < 40; f++) {
				if (rnd() < 0.45) continue; // field absent ~45% of the time
				const r = (rnd() * 4) | 0; // value width varies: u8 / u32 / large / float
				o['f' + f] = r === 0 ? ((rnd() * 200) | 0)
					: r === 1 ? (((rnd() * 1e6) | 0) + 1000)
					: r === 2 ? (((rnd() * 1e7) | 0) * 100000)
					: (((rnd() * 8) | 0) * 0.25);
			}
			return o;
		};
	}
	function run(cap) {
		const enc = new Structon({ randomAccessStructure: true, useRecords: false, maxOwnStructures: cap });
		const gen = makeGen();
		for (let i = 0; i < 4000; i++) {
			const r = gen();
			assert.deepStrictEqual(plain(enc.decode(enc.encode(r))), r);
		}
		return enc.typedStructs.length;
	}

	test('uncapped dictionary grows well past 256 for width-heterogeneous records', function () {
		assert.ok(run(undefined) > 256, 'expected uncapped typedStructs to exceed 256');
	});

	test('cap=64 bounds typedStructs and preserves round-trips', function () {
		assert.ok(run(64) <= 64, 'typedStructs should not exceed the cap of 64');
	});

	test('cap=256 bounds typedStructs and preserves round-trips', function () {
		assert.ok(run(256) <= 256, 'typedStructs should not exceed the cap of 256');
	});

	test('nested records do not overshoot the cap and still round-trip', function () {
		// A nested object mints its own structure before the outer record is minted, so a
		// stale entry-time freeze flag could let the outer record push past the cap. The mint
		// guard re-checks the live length, keeping typedStructs.length a hard bound. The
		// round-trip check also guards the fast-path bail-before-pack() ordering: bailing
		// after pack() advances the encoder position would corrupt the fallback bytes.
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 4 });
		let seed = 7;
		const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
		for (let i = 0; i < 1000; i++) {
			const r = { outer: { inner: (rnd() * 1e7 | 0) * 1000 }, tag: 't' + (i % 20), n: (rnd() * 300 | 0) };
			// JSON round-trip normalizes lazy structs / strips prototypes for deep-equality.
			assert.deepStrictEqual(JSON.parse(JSON.stringify(enc.decode(enc.encode(r)))), r);
		}
		assert.ok(enc.typedStructs.length <= 4, 'nested encodes must not push typedStructs past the cap, got ' + enc.typedStructs.length);
	});

	test('capped: a known key later seen as a nested object falls back cleanly', function () {
		// Regression for fast-path corruption: once frozen, a previously-learned scalar key
		// that later carries an object reaches the bail only after the nested pack() has
		// advanced the shared encoder position. Bailing before pack() keeps the fallback valid.
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 1 });
		assert.deepStrictEqual(JSON.parse(JSON.stringify(enc.decode(enc.encode({ a: 1 })))), { a: 1 }); // mints structure 0, cap hit
		const r2 = { a: { x: 1 } };
		assert.deepStrictEqual(JSON.parse(JSON.stringify(enc.decode(enc.encode(r2)))), r2);
	});

	test('capped: a frozen miss AFTER an earlier ref was packed completes without corruption', function () {
		// Fast-path hazard: the first nested ref packs (advancing the shared encoder position),
		// then a later field misses its transition. Bailing there would corrupt the fallback, so
		// the encode must complete instead. Round-trip verifies no garbage bytes are emitted.
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 2 });
		const norm = (r) => JSON.parse(JSON.stringify(enc.decode(enc.encode(r))));
		assert.deepStrictEqual(norm({ b: 1 }), { b: 1 });            // structure 0
		assert.deepStrictEqual(norm({ a: { x: 1 } }), { a: { x: 1 } }); // structure 1, cap hit
		const r = { a: { x: 1 }, b: { y: 2 } };                      // 'a' packs, then 'b' misses
		assert.deepStrictEqual(norm(r), r);
	});

	test('a stream of nested-object shape variants stays bounded by the cap', function () {
		// Each variant carries a distinct second nested key, so the queued transition is missing
		// every time. Without the pre-pack preflight, the fast path would pack the first ref then
		// force-mint the rest, growing typedStructs unbounded; the preflight bails before packing.
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 4 });
		const norm = (r) => JSON.parse(JSON.stringify(enc.decode(enc.encode(r))));
		const learn = {}; for (let k = 0; k < 10; k++) learn['k' + k] = { x: 1 };
		norm(learn);
		for (let i = 2; i < 300; i++) {
			const r = { k0: { x: 1 }, ['k' + i]: { x: 1 } };
			assert.deepStrictEqual(norm(r), r);
		}
		assert.ok(enc.typedStructs.length <= 4, 'nested-object variant stream must stay within the cap, got ' + enc.typedStructs.length);
	});

	test('capped: wide nested refs (ref offset > 0xff00) stay a hard bound', function () {
		// A second packed ref past 0xff00 needs an object32 structure variant. Records with >= 2
		// packed refs fall back to plain under the cap, so this can't mint a variant past it.
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 1 });
		const norm = (r) => JSON.parse(JSON.stringify(enc.decode(enc.encode(r))));
		norm({ a: { x: '1' }, b: { y: 1 } });
		const big = 'z'.repeat(70000); // > 0xff00 bytes, pushes the second ref offset past object16
		for (let i = 0; i < 30; i++) {
			const r = { a: { x: big + i }, b: { y: i } };
			assert.deepStrictEqual(norm(r), r);
		}
		assert.ok(enc.typedStructs.length <= 1, 'wide multi-ref records must not exceed the cap, got ' + enc.typedStructs.length);
	});

	test('capped: a single object ref past 0xff00 (via inline strings) stays bounded', function () {
		// Inline strings share the ref section, so even ONE object ref can land past 0xff00 and
		// need object32. Under the cap such a record falls back to plain rather than minting.
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 1 });
		const norm = (r) => JSON.parse(JSON.stringify(enc.decode(enc.encode(r))));
		const small = 'a'.repeat(16319);
		norm({ s1: small, s2: small, s3: small, s4: small, obj: { x: 1 } }); // object16, cap hit
		const big = 'a'.repeat(16320); // 4 of these push the obj ref offset past 0xff00
		for (let i = 0; i < 20; i++) {
			const r = { s1: big, s2: big, s3: big, s4: big, obj: { x: i } };
			assert.deepStrictEqual(norm(r), r);
		}
		assert.ok(enc.typedStructs.length <= 1, 'wide-string single-ref records must not exceed the cap, got ' + enc.typedStructs.length);
	});

	test('capped: a layout-retry record (large fixed section + nested refs) does not corrupt', function () {
		// A large fixed section overflows the ref-start estimate and triggers an internal retry
		// after refs were packed. The retry must re-encode the already-minted structure rather
		// than bailing under the now-reached cap (which would corrupt the fallback).
		const enc = new Structon({ structures: [], useRecords: false, maxOwnStructures: 1 });
		const norm = (r) => JSON.parse(JSON.stringify(enc.decode(enc.encode(r))));
		const mk = (base) => { const r = {}; for (let i = 0; i < 40; i++) r['n' + i] = base + i; r.a = { x: base }; r.b = { y: base + 1 }; return r; };
		assert.deepStrictEqual(norm(mk(1000000)), mk(1000000));
		assert.deepStrictEqual(norm(mk(2000000)), mk(2000000));
		assert.ok(enc.typedStructs.length <= 1, 'retry-path records must not exceed the cap, got ' + enc.typedStructs.length);
	});

	test('new Structon(null) does not throw (null options = use defaults)', function () {
		const enc = new Structon(null);
		assert.deepStrictEqual(JSON.parse(JSON.stringify(enc.decode(enc.encode({ a: 1 })))), { a: 1 });
	});

	test('persisted structures still load after a capped encoder froze the dictionary', function () {
		// Regression: the freeze flag is module-level. A capped encoder that hits its cap must
		// not block a later reader from rebuilding previously-persisted structures on load —
		// the cap governs minting NEW structures during encode, not replaying saved ones.
		let saved = null;
		const writer = new Structon({ structures: [], saveStructures(s) { saved = s; return true; }, getStructures() { return saved; } });
		const buf = writer.encode({ name: 'Alice', age: 30 });
		assert.ok(buf[0] >= 0x20 && buf[0] < 0x40, 'writer should produce struct bytes');

		const capped = new Structon({ structures: [], maxOwnStructures: 1 });
		capped.encode({ x: 1 });
		capped.encode({ y: 2, z: 3 }); // cap reached → freeze flag left set on the module

		const reader = new Structon({ structures: [], getStructures() { return saved; } });
		const result = reader.decode(buf); // triggers onLoadedStructures while frozen
		assert.strictEqual(result.name, 'Alice');
		assert.strictEqual(result.age, 30);
	});

	test('a capped plain-fallback does not strand previously-persisted typed structures', function () {
		let saved = null;
		const writer = new Structon({ structures: [], maxOwnStructures: 1, saveStructures(s) { saved = s; return true; }, getStructures() { return saved; } });
		const buf1 = writer.encode({ x: 1 });        // mints typed structure 0
		const buf2 = writer.encode({ y: 2, z: 3 });  // capped miss → plain fallback

		const reader = new Structon({ structures: [], getStructures() { return saved; } });
		assert.deepStrictEqual(JSON.parse(JSON.stringify(reader.decode(buf1))), { x: 1 });
		assert.deepStrictEqual(JSON.parse(JSON.stringify(reader.decode(buf2))), { y: 2, z: 3 });
	});

	test('the cap is per-instance: another encoder growing does not lift this one', function () {
		// The freeze decision is derived from THIS instance's typedStructs, not a shared module
		// flag — so an uncapped sibling encoder churning out structures can't lift the cap here.
		const uncapped = new Structon({ structures: [], useRecords: false });
		const capped = new Structon({ structures: [], useRecords: false, maxOwnStructures: 2 });
		let seed = 1;
		const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
		const mk = () => { const o = {}; for (let f = 0; f < 20; f++) if (rnd() < 0.5) o['f' + f] = (rnd() * 1e7 | 0); return o; };
		for (let i = 0; i < 500; i++) {
			uncapped.encode(mk()); // grows the sibling's dictionary freely
			const r = mk();
			assert.deepStrictEqual(JSON.parse(JSON.stringify(capped.decode(capped.encode(r)))), r);
		}
		assert.ok(capped.typedStructs.length <= 2, 'capped must stay bounded regardless of the sibling, got ' + capped.typedStructs.length);
		assert.ok(uncapped.typedStructs.length > 2, 'the uncapped sibling should grow past 2');
	});
});

// ── typed structure reload-on-miss (standalone path) ───────────────────────────
//
// Regression for HarperFast/harper#1163: on the standalone path (a base without
// SUPPORTS_STRUCT_HOOKS, e.g. msgpackr v1), a decoder that has already loaded its
// typed structures once must still reload from durable storage when it encounters
// a structure id it does not yet have — another encoder may have minted and
// persisted that structure after the reader's last load. Previously the reader
// short-circuited on `transitions` being set and never refreshed, so the record
// (which exists) silently fell through to the base decoder.

suite('structon – typed structure reload on miss (standalone, harper#1163)', function () {
	const StandaloneStructon = createStructon(LegacyPackr); // v1.11: no struct hooks → standalone path

	// Serialize the shared structures the way a real durable store does (encode to bytes on save,
	// decode a fresh copy on load) so the reader gets an independent snapshot — not a live reference
	// to the writer's structure array (which would auto-grow and mask staleness).
	function durableStore() {
		const meta = new Packr();
		let buf = null;
		let loads = 0;
		return {
			saveStructures(s) { buf = meta.encode(s); },
			getStructures() { loads++; return buf ? meta.decode(buf) : undefined; },
			get loads() { return loads; },
		};
	}

	test('reader reloads when it hits a structure id minted after its last load', function () {
		const store = durableStore();
		const writer = new StandaloneStructon({ structures: [], saveStructures: store.saveStructures });
		const reader = new StandaloneStructon({ structures: [], getStructures: store.getStructures });

		// Writer mints structure for shape A; reader loads it and decodes (transitions now set).
		const bufA = writer.encode({ a: 1, b: 2 });
		assert.deepStrictEqual(materialize(reader.decode(bufA)), { a: 1, b: 2 });
		const loadsAfterFirst = store.loads;
		assert.ok(loadsAfterFirst >= 1, 'reader should have loaded structures at least once');

		// Writer mints a NEW, differently-shaped structure (new id); durable store updated.
		const bufB = writer.encode({ p: 'x', q: 'y', r: 'z' });

		// Reader's cache is stale (snapshot knows only the first structure). It must reload to decode bufB.
		const decoded = materialize(reader.decode(bufB));
		assert.deepStrictEqual(decoded, { p: 'x', q: 'y', r: 'z' });
		assert.ok(store.loads > loadsAfterFirst, 'reader should reload structures on the missing id (not short-circuit)');
	});

	test('a single-byte pass-through integer is not reloaded+mis-read as a struct (Codex P2-1)', function () {
		// A bare positive fixint 32-63 shares the 0x20-0x3f struct-header byte range. The reload-on-miss
		// must not fire for a one-byte payload — otherwise an integer whose value collides with an
		// as-yet-unloaded structure id would be turned into a struct after the reload populates that id.
		// (A real struct record is always longer than its one-byte id header.)
		const store = durableStore();
		const writer = new StandaloneStructon({ structures: [], saveStructures: store.saveStructures });
		const reader = new StandaloneStructon({ structures: [], getStructures: store.getStructures });
		// Reader loads ids 0 and 1 only.
		writer.encode({ q: 1 });       // id 0
		writer.encode({ r: 1, s: 2 }); // id 1
		reader.decode(writer.encode({ q: 9 })); // reader cache now has ids 0,1 (transitions set)
		// Writer mints id 2 AFTER the reader's load, so durable has id 2 but the reader's cache does not.
		writer.encode({ t: 1, u: 2, v: 3 }); // id 2
		// Integer 34 → byte 0x22 → recordId 2: absent in the reader's cache, present in durable. Decoding
		// it must pass through to the base decoder (value 34), not reload and read it as struct id 2.
		assert.strictEqual(reader.decode(reader.encode(34)), 34, 'integer 34 (id 2 in durable) must pass through');
		// ids 18 and 31 are absent everywhere — also must pass through unchanged.
		assert.strictEqual(reader.decode(reader.encode(50)), 50);
		assert.strictEqual(reader.decode(reader.encode(63)), 63);
	});

	test('a present structure id does not trigger a reload', function () {
		const store = durableStore();
		const writer = new StandaloneStructon({ structures: [], saveStructures: store.saveStructures });
		const reader = new StandaloneStructon({ structures: [], getStructures: store.getStructures });

		const buf = writer.encode({ a: 1, b: 2 });
		assert.deepStrictEqual(materialize(reader.decode(buf)), { a: 1, b: 2 }); // first load
		const loads = store.loads;
		// Re-decoding the same (already-known) structure must not reload.
		assert.deepStrictEqual(materialize(reader.decode(buf)), { a: 1, b: 2 });
		assert.strictEqual(store.loads, loads, 'a known structure id should not cause a reload');
	});
});

// A struct encoding is a bare reference to a typed structure id, so it is only meaningful once that
// structure is durably saved. When a CAS-ing saveStructures declines the save (a concurrent writer
// advanced the shared structures), returning the encoded bytes as-is strands the record: it points at
// an id that was never persisted, or — worse — at an id the winning writer assigned to a different
// shape, so it decodes as another record's fields. msgpackr's own pack call site handles this by
// re-packing on a declined save; the standalone path must do the same.

suite('structon – declined structure save is retried (standalone)', function () {
	const StandaloneStructon = createStructon(LegacyPackr); // v1.11: no struct hooks → standalone path

	// A durable store with the optimistic CAS a real backing store runs (e.g. Harper's RocksDB
	// RecordEncoder override): the save commits only if the caller's view of the existing structures
	// is still current.
	function casStore() {
		const meta = new Packr();
		let buf = null;
		let saves = 0;
		let declines = 0;
		return {
			saveStructures(s, isCompatible) {
				const existing = buf ? meta.decode(buf) : undefined;
				if (typeof isCompatible === 'function' && !isCompatible(existing)) {
					declines++;
					return false;
				}
				buf = meta.encode(s);
				saves++;
				return true;
			},
			getStructures() { return buf ? meta.decode(buf) : undefined; },
			get saves() { return saves; },
			get declines() { return declines; },
		};
	}

	test('a record encoded against a declined save is re-minted against durable', function () {
		const store = casStore();
		const options = { structures: [], saveStructures: store.saveStructures, getStructures: store.getStructures };
		const writerA = new StandaloneStructon(options);
		const writerB = new StandaloneStructon(options);

		// A mints and persists its shape first.
		const bufA = writerA.encode({ a: 1, b: 2 });

		// B still has an empty view, so its save is CAS-declined. It must reload, re-mint against the
		// durable dictionary, and re-save — otherwise its bytes reference an id durable assigned to A's
		// shape and decode as A's fields.
		const bufB = writerB.encode({ p: 'x', q: 'y', r: 'z' });
		assert.ok(store.declines >= 1, 'the stale writer\'s first save should have been CAS-declined');

		const reader = new StandaloneStructon({ structures: [], getStructures: store.getStructures });
		assert.deepStrictEqual(materialize(reader.decode(bufB)), { p: 'x', q: 'y', r: 'z' });
		// The winning writer's record must survive the re-mint too.
		assert.deepStrictEqual(materialize(reader.decode(bufA)), { a: 1, b: 2 });
	});

	test('a save that keeps being declined throws rather than returning stranded bytes', function () {
		let calls = 0;
		const enc = new StandaloneStructon({
			structures: [],
			saveStructures() { calls++; return false; },
			getStructures() { return undefined; },
		});

		assert.throws(
			() => enc.encode({ a: 1, b: 2 }),
			/declined twice/,
			'a persistently declined save must surface, not return a reference to an unpersisted structure'
		);
		assert.strictEqual(calls, 2, 'exactly one retry after the reload');
	});

	test('a committed save is unaffected (no reload, no retry)', function () {
		const store = casStore();
		const enc = new StandaloneStructon({
			structures: [],
			saveStructures: store.saveStructures,
			getStructures: store.getStructures,
		});
		const buf = enc.encode({ a: 1, b: 2 });
		assert.strictEqual(store.declines, 0);
		assert.strictEqual(store.saves, 1);
		assert.deepStrictEqual(materialize(enc.decode(buf)), { a: 1, b: 2 });
	});
});

// ── absent shared structures (fast path) ─────────────────────────────────────
//
// A store that never saves a structure (e.g. a secondary index whose values are all null) never has a
// shared-structures record.

suite('structon – absent shared structures (fast path)', function () {
	function casStore() {
		const meta = new Packr();
		let buf = null;
		let reads = 0, saves = 0, declines = 0, abortSaves = 0, throwNext = false;
		return {
			getStructures() { reads++; return buf ? meta.decode(buf) : undefined; },
			saveStructures(s, isCompatible) {
				if (throwNext) {
					throwNext = false;
					throw new Error('store error');
				}
				const existing = buf ? meta.decode(buf) : undefined;
				const aborted = abortSaves > 0;
				if (aborted) abortSaves--;
				if (aborted || (typeof isCompatible === 'function' && !isCompatible(existing))) {
					declines++;
					return false;
				}
				buf = meta.encode(s);
				saves++;
				return true;
			},
			remove() { buf = null; },
			abortSaves(count) { abortSaves = count; },
			throwNextSave() { throwNext = true; },
			get reads() { return reads; },
			get saves() { return saves; },
			get declines() { return declines; },
		};
	}
	const encoderFor = store => new Structon({ getStructures: store.getStructures, saveStructures: store.saveStructures });

	test('encodes against a store with no shared structures read it once', function () {
		const store = casStore();
		const enc = encoderFor(store);
		for (let i = 0; i < 100; i++) enc.encode(null);
		assert.strictEqual(store.reads, 1, 'the absent record should be read once, not on every encode');

		const buf = enc.encode({ a: 1, b: [{ c: 2 }] });
		assert.strictEqual(store.saves, 1);
		assert.strictEqual(store.reads, 1);
		assert.deepStrictEqual(materialize(encoderFor(store).decode(buf)), { a: 1, b: [{ c: 2 }] });
	});

	test('a declined first typed-structure save is re-minted and re-saved', function () {
		const store = casStore();
		const enc = encoderFor(store);
		store.abortSaves(1);
		const buf = enc.encode({ a: 1, b: 2 });
		assert.strictEqual(store.declines, 1);
		assert.strictEqual(store.saves, 1, 'the re-pack must save the structure the record references');
		assert.deepStrictEqual(materialize(encoderFor(store).decode(buf)), { a: 1, b: 2 });
	});

	test('a declined first classic-structure save is re-minted and re-saved', function () {
		const store = casStore();
		const enc = encoderFor(store);
		store.abortSaves(1);
		const buf = enc.encode([{ x: 1, y: 2 }]);
		assert.strictEqual(store.declines, 1);
		assert.strictEqual(store.saves, 1);
		assert.deepStrictEqual(encoderFor(store).decode(buf), [{ x: 1, y: 2 }]);
	});

	test('a first save that is always declined throws instead of returning an unreadable record', function () {
		// msgpackr re-packs after every declined save without a retry bound, so any error is accepted
		// here; it is a stack overflow today, the same as when the record exists.
		const store = casStore();
		const enc = encoderFor(store);
		store.abortSaves(Infinity);
		assert.throws(() => enc.encode({ a: 1, b: 2 }));
		assert.strictEqual(store.saves, 0);
	});

	test('a first save that throws is not reused once another writer creates the record', function () {
		const store = casStore();
		const enc = encoderFor(store);
		store.throwNextSave();
		assert.throws(() => enc.encode({ a: 1, b: 2 }), /store error/);

		const other = encoderFor(store);
		const otherTyped = other.encode({ p: 3, q: 4 });

		const retried = enc.encode({ a: 5, b: 6 });
		const later = enc.encode({ s: 7, t: 8 });
		const reader = encoderFor(store);
		assert.deepStrictEqual(materialize(reader.decode(retried)), { a: 5, b: 6 });
		assert.deepStrictEqual(materialize(reader.decode(later)), { s: 7, t: 8 });
		assert.deepStrictEqual(materialize(reader.decode(otherTyped)), { p: 3, q: 4 });
	});

	test('a save that throws on an encoder with saved structures keeps the saved ones readable', function () {
		const store = casStore();
		const enc = encoderFor(store);
		const saved = enc.encode({ a: 1, b: 2 });
		store.throwNextSave();
		assert.throws(() => enc.encode({ c: 3, d: 4 }), /store error/);

		const other = encoderFor(store);
		const otherTyped = other.encode({ e: 5, f: 6 });
		assert.deepStrictEqual(materialize(enc.decode(otherTyped)), { e: 5, f: 6 });
		const retried = enc.encode({ c: 7, d: 8 });

		const reader = encoderFor(store);
		assert.deepStrictEqual(materialize(reader.decode(saved)), { a: 1, b: 2 });
		assert.deepStrictEqual(materialize(reader.decode(otherTyped)), { e: 5, f: 6 });
		assert.deepStrictEqual(materialize(reader.decode(retried)), { c: 7, d: 8 });
	});

	test('a first save that throws does not leave its ids for decode', function () {
		const store = casStore();
		const typedEnc = encoderFor(store);
		const classicEnc = encoderFor(store);
		store.throwNextSave();
		assert.throws(() => typedEnc.encode({ a: 1, b: 2 }), /store error/);
		store.throwNextSave();
		assert.throws(() => classicEnc.encode([{ a: 1, b: 2 }]), /store error/);

		const other = encoderFor(store);
		const otherTyped = other.encode({ p: 3, q: 4 });
		const otherClassic = other.encode([{ p: 3, q: 4 }]);
		assert.deepStrictEqual(materialize(typedEnc.decode(otherTyped)), { p: 3, q: 4 });
		assert.deepStrictEqual(classicEnc.decode(otherClassic), [{ p: 3, q: 4 }]);
	});

	test('an encoding error after a structure is minted is not reused once another writer creates the record', function () {
		const store = casStore();
		const enc = encoderFor(store);
		enc.encode(null);
		const failing = { get boom() { throw new Error('encode error'); } };
		assert.throws(() => enc.encode([{ x: 1, y: 2 }, failing]), /encode error/);
		assert.strictEqual(store.saves, 0);

		const other = encoderFor(store);
		const otherClassic = other.encode([{ p: 3, q: 4 }]);

		const retried = enc.encode([{ x: 5, y: 6 }]);
		const reader = encoderFor(store);
		assert.deepStrictEqual(reader.decode(retried), [{ x: 5, y: 6 }]);
		assert.deepStrictEqual(reader.decode(otherClassic), [{ p: 3, q: 4 }]);
	});

	test('a save that encodes with the same encoder does not reload mid-save', function () {
		let buf = null, reads = 0;
		const enc = new Structon({
			getStructures() { reads++; return buf ? enc.decode(buf) : undefined; },
			saveStructures(s) { buf = Buffer.from(enc.encode(s)); return true; },
		});
		const record = enc.encode({ a: 1, b: 2 });
		assert.strictEqual(reads, 1);
		const reader = new Structon({ getStructures() { return buf ? reader.decode(buf) : undefined; } });
		assert.deepStrictEqual(materialize(reader.decode(record)), { a: 1, b: 2 });
	});

	test('a first save that throws is re-minted and saved on the next encode', function () {
		const store = casStore();
		const enc = encoderFor(store);
		store.throwNextSave();
		assert.throws(() => enc.encode({ a: 1, b: 2 }), /store error/);
		const buf = enc.encode({ a: 3, b: 4 });
		assert.strictEqual(store.saves, 1);
		assert.deepStrictEqual(materialize(encoderFor(store).decode(buf)), { a: 3, b: 4 });
	});

	test('a declined typed-structure save against classic-only structures is re-minted and re-saved', function () {
		const store = casStore();
		const classic = encoderFor(store).encode([{ x: 1 }]);
		const enc = encoderFor(store);
		enc.encode(null);
		store.abortSaves(1);
		const buf = enc.encode({ a: 1, b: 2 });
		assert.strictEqual(store.declines, 1);
		assert.strictEqual(store.saves, 2, 'the re-pack must save the structure the record references');
		const reader = encoderFor(store);
		assert.deepStrictEqual(materialize(reader.decode(buf)), { a: 1, b: 2 });
		assert.deepStrictEqual(reader.decode(classic), [{ x: 1 }]);
	});

	test('a typed-structure save that loses a race to a classic-only save is re-minted and re-saved', function () {
		const store = casStore();
		const enc = encoderFor(store);
		enc.encode(null);
		const classic = encoderFor(store).encode([{ x: 1 }]);
		const buf = enc.encode({ a: 1, b: 2 });
		assert.strictEqual(store.declines, 1);
		assert.strictEqual(store.saves, 2, 'the re-pack must save the structure the record references');
		const reader = encoderFor(store);
		assert.deepStrictEqual(materialize(reader.decode(buf)), { a: 1, b: 2 });
		assert.deepStrictEqual(reader.decode(classic), [{ x: 1 }]);
	});

	test('an encoder that loaded an absent record reloads on a decode miss once the record is re-created', function () {
		const store = casStore();
		encoderFor(store).encode({ old: 1 });
		store.remove();
		const typedReader = encoderFor(store);
		const classicReader = encoderFor(store);
		typedReader.encode(null);
		classicReader.encode(null);

		const other = encoderFor(store);
		const otherTyped = other.encode({ p: 'x', q: 'y' });
		const otherClassic = other.encode([{ r: 1 }]);

		let reads = store.reads;
		assert.deepStrictEqual(materialize(typedReader.decode(otherTyped)), { p: 'x', q: 'y' });
		assert.ok(store.reads > reads, 'a typed-structure miss should reload');
		reads = store.reads;
		assert.deepStrictEqual(classicReader.decode(otherClassic), [{ r: 1 }]);
		assert.ok(store.reads > reads, 'a classic-structure miss should reload');
	});

	test('an encoder that loaded an absent record does not overwrite one re-created by another writer', function () {
		const store = casStore();
		encoderFor(store).encode({ old: 1 });
		store.remove();
		const stale = encoderFor(store);
		stale.encode(null);

		const other = encoderFor(store);
		const otherTyped = other.encode({ p: 'x', q: 'y' });
		const otherClassic = other.encode([{ r: 1 }]);

		const declines = store.declines;
		const staleTyped = stale.encode({ s: 1, t: 2 });
		const staleClassic = stale.encode([{ u: 1, v: 2 }]);
		const staleReusesOther = stale.encode({ p: 'z', q: 'w' });
		assert.ok(store.declines > declines, 'a save against the empty view should be declined, then reloaded');

		const reader = encoderFor(store);
		assert.deepStrictEqual(materialize(reader.decode(otherTyped)), { p: 'x', q: 'y' });
		assert.deepStrictEqual(reader.decode(otherClassic), [{ r: 1 }]);
		assert.deepStrictEqual(materialize(reader.decode(staleTyped)), { s: 1, t: 2 });
		assert.deepStrictEqual(reader.decode(staleClassic), [{ u: 1, v: 2 }]);
		assert.deepStrictEqual(materialize(reader.decode(staleReusesOther)), { p: 'z', q: 'w' });
	});
});

// ── own-property write semantics ─────────────────────────────────────────────
// msgpackr's own object writers all guard enumeration with hasOwnProperty; struct encoding must
// match, or an enumerable accessor a consumer installs on the shared structPrototype (a response
// projection, a computed field) gets EXECUTED during encode and its result written as stored data.
// The one legitimate inherited source of fields is a lazily-decoded struct instance, whose stored
// fields live as accessors on its own direct prototype.

suite('structon – own-property write semantics', function () {
	test('an enumerable accessor on the shared structPrototype is not encoded', function () {
		class RecordBase {}
		let resolverCalls = 0;
		Object.defineProperty(RecordBase.prototype, 'resolved', {
			get() {
				resolverCalls++;
				return 'presentation only';
			},
			enumerable: true,
			configurable: true,
		});
		const enc = new Structon({ structures: [], randomAccessStructure: true, structPrototype: RecordBase.prototype });
		const record = Object.assign(new RecordBase(), { id: 1, name: 'stored' });
		const decoded = materialize(roundtrip(enc, record));
		assert.deepStrictEqual({ ...decoded }, { id: 1, name: 'stored' });
		assert.strictEqual(resolverCalls, 0, 'the accessor must not run during encode');
	});

	test('a lazily-decoded instance re-encodes every stored field', function () {
		const enc = new Structon({ structures: [], randomAccessStructure: true });
		const decoded = roundtrip(enc, { id: 'k1', name: 'first', count: 42 });
		const again = materialize(roundtrip(enc, decoded));
		assert.deepStrictEqual({ ...again }, { id: 'k1', name: 'first', count: 42 });
	});

	test('an own-key mutation on a decoded instance survives re-encode', function () {
		const enc = new Structon({ structures: [], randomAccessStructure: true });
		const decoded = roundtrip(enc, { id: 'k2', name: 'before', count: 1 });
		decoded.name = 'after';
		const again = materialize(roundtrip(enc, decoded));
		assert.strictEqual(again.name, 'after');
		assert.strictEqual(again.count, 1);
	});

	test('a decoded instance under a shared structPrototype re-encodes fields but not the prototype accessor', function () {
		class RecordBase {}
		Object.defineProperty(RecordBase.prototype, 'resolved', {
			get() {
				return 'presentation only';
			},
			enumerable: true,
			configurable: true,
		});
		const enc = new Structon({ structures: [], randomAccessStructure: true, structPrototype: RecordBase.prototype });
		const decoded = roundtrip(enc, Object.assign(new RecordBase(), { id: 3, name: 'stored' }));
		const again = materialize(roundtrip(enc, decoded));
		assert.deepStrictEqual({ ...again }, { id: 3, name: 'stored' });
	});
});
