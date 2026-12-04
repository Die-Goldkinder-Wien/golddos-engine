# Runtime dependencies

`@cfworker/json-schema` **4.1.7**, MIT, no transitive dependencies. The ESM files and maps in `cfworker-json-schema-4.1.7/` are unmodified from `package/dist/esm/` in the [pinned npm tarball](https://registry.npmjs.org/@cfworker/json-schema/-/json-schema-4.1.7.tgz).

Tarball integrity: `sha512-X/SpuO5UlfOsqkKSBKSlBUjp7oO22MspkhhqeaoU8aKOF6m8SR5Lue0kX/jujURN4xEvHa0ntWA2V3/DmXqN6w==`. Licence copied from [the corresponding upstream commit](https://github.com/cfworker/cfworker/blob/a76c3c984424ae80bc762b2a278fa1797357cd1a/LICENSE).

Runtime imports are local. From this directory `sha256sum -c SHA256SUMS` verifies the vendored files, including the licence.

## Optional GUI stylesheet parser

`css-tree` **3.1.0**, MIT. The unmodified standalone ESM distribution (`dist/csstree.esm.js`) and licence are from the [pinned npm tarball](https://registry.npmjs.org/css-tree/-/css-tree-3.1.0.tgz), integrity `sha512-0eW44TGN5SQXU1mWSkKwFstI/22X2bG1nYzZTYMAWjylYURhse752YgbE4Cx46AC+bAvI+/dYTPRk1LqSUnu6w==`. Only packages declaring a GUI stylesheet load the parser. Build preflight and browsers validate the same syntax and resolve the same registry image IDs.

## Optional 3D renderer

`three` **0.183.2**, MIT. The [pinned tarball](https://registry.npmjs.org/three/-/three-0.183.2.tgz) has integrity `sha512-di3BsL2FEQ1PA7Hcvn4fyJOlxRRgFYBpMTcyOgkwJIaDOdJMebEFPA+t98EvjuljDx4hNulAGwF6KIjtwI5jgQ==` (upstream commit `1939c35f2d92a4c870568da011aab54dabdfdd30`).

`three-0.183.2/` contains the two minified ESM build files, `GLTFLoader.js`, its `BufferGeometryUtils.js` and `SkeletonUtils.js` dependencies, and the original licence. The **only** change to the add-ons is the static import specifier `from 'three'` → `from '../../../build/three.module.min.js'`. No import map, build step, remote scripts or optional compression decoders are required. The adapter loads Three.js only in a model-bearing scene with a WebGL2 context.
