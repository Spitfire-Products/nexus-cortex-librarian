import "./chunk-KH45J4DC.js";

// ../../node_modules/unpdf/dist/pdfjs-loader.mjs
function createDecoderLoader(e) {
  return async (t2) => {
    if (!Object.hasOwn(e, t2)) throw Error(`No bundled decoder for ${t2}`);
    let { default: n } = await e[t2]();
    return n;
  };
}

// ../../node_modules/unpdf/dist/pdfjs-decoders.mjs
var t = createDecoderLoader({ "jbig2.wasm": () => import("./pdfjs-jbig2-2AUXPCXF.js"), "jbig2_nowasm_fallback.js": () => import("./pdfjs-jbig2_nowasm_fallback-RT6V73EG.js"), "openjpeg.wasm": () => import("./pdfjs-openjpeg-OLGZGHHB.js"), "openjpeg_nowasm_fallback.js": () => import("./pdfjs-openjpeg_nowasm_fallback-V6H4GLGJ.js") });
export {
  t as loadDecoder
};
