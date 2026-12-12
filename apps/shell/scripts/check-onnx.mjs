// Proves that the ONNX Runtime in a packed server tree loads and runs on this machine: it builds a one-node ONNX
// model (z = x + y, float32, 3 values) in memory, runs it, and checks the answer. No file and no network.
// The app's fit model (packages/store/src/embed/onnx.ts) loads the same module the same way.
//
// Usage: node apps/shell/scripts/check-onnx.mjs <server folder>
//   e.g. jobleft.app/Contents/Resources/server, or apps/shell/src-tauri/resources/server
// Run the app's own Node with `arch -x86_64` or `arch -arm64` to check one half of a universal app.
// Prints one line: "onnx ok: <platform>/<arch> ..." and exits 0, or the error and exits 1.
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const server = resolve(process.argv[2] ?? 'apps/shell/src-tauri/resources/server');
const require = createRequire(join(server, 'package.json'));

// Protocol buffer encoding, only what the model needs.
const varint = (n) => { const b = []; do { let x = n & 0x7f; n = Math.floor(n / 128); if (n) x |= 0x80; b.push(x); } while (n); return Buffer.from(b); };
const field = (no, value) => typeof value === 'number'
  ? Buffer.concat([varint(no << 3), varint(value)])
  : Buffer.concat([varint((no << 3) | 2), varint(Buffer.byteLength(value)), Buffer.from(value)]);
const msg = (...parts) => Buffer.concat(parts);
// ValueInfoProto { name: n, type: TypeProto { tensor_type { elem_type: FLOAT, shape { dim { dim_value: 3 } } } } }
const tensor3 = (n) => msg(field(1, n), field(2, field(1, msg(field(1, 1), field(2, field(1, field(1, 3)))))));
const graph = msg(
  field(1, msg(field(1, 'x'), field(1, 'y'), field(2, 'z'), field(3, 'add'), field(4, 'Add'))), // NodeProto
  field(2, 'check'),
  field(11, tensor3('x')), field(11, tensor3('y')), field(12, tensor3('z')),
);
const model = msg(field(1, 8), field(2, 'jobleft-check-onnx'), field(7, graph), field(8, msg(field(1, ''), field(2, 13))));

try {
  const entry = require.resolve('onnxruntime-node');
  const ort = require(entry);
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['cpu'] });
  const out = await session.run({ x: new ort.Tensor('float32', Float32Array.from([1, 2, 3]), [3]), y: new ort.Tensor('float32', Float32Array.from([10, 20, 30]), [3]) });
  const z = Array.from(out.z.data);
  await session.release();
  if (z.join(',') !== '11,22,33') throw new Error(`wrong answer: ${z.join(',')}, expected 11,22,33`);
  const pkg = require(join(entry.slice(0, entry.lastIndexOf('node_modules')), 'node_modules/onnxruntime-node/package.json'));
  console.log(`onnx ok: ${process.platform}/${process.arch} (node ${process.version}), onnxruntime-node ${pkg.version} js, 1+10 2+20 3+30 = ${z.join(' ')}`);
} catch (e) {
  console.error(`onnx FAILED on ${process.platform}/${process.arch}: ${e instanceof Error ? e.stack ?? e.message : e}`);
  process.exit(1);
}
