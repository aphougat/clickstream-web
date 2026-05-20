import resolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";

const input = "src/index.js";

export default [
  // ES Module (not minified — for bundlers)
  {
    input,
    output: {
      file: "dist/index.esm.js",
      format: "es",
      sourcemap: true,
    },
    plugins: [resolve()],
  },

  // CommonJS (not minified — for Node.js / SSR)
  {
    input,
    output: {
      file: "dist/index.cjs.js",
      format: "cjs",
      exports: "named",
      sourcemap: true,
    },
    plugins: [resolve()],
  },

  // UMD (minified — for <script> tags, CDN usage)
  {
    input,
    output: {
      file: "dist/index.umd.js",
      format: "umd",
      name: "SAClickstream",
      exports: "named",
      sourcemap: true,
      // When used as <script>, SAClickstream.default or SAClickstream.SAClickstream
      // The extend option merges named exports onto the global name
      extend: false,
    },
    plugins: [resolve(), terser()],
  },
];
