import { dirname, relative, resolve, sep } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';

// These two eager globs export static values. Inline the values Vite produced so a
// fresh browser context need not fetch a separate JavaScript module for each URL.
export function harnessAssetTables(): Plugin {
  let server: ViteDevServer;
  return {
    name: 'harness-asset-tables',
    enforce: 'post',
    configureServer(vite) { server = vite; },
    async transform(code, id) {
      if (!id.endsWith('/src/account-game/art.ts') && !id.endsWith('/src/plugin/card-motion/tag.ts')) return;
      const assetImport = /import \{ default as (\w+) \} from "(\.{1,2}\/[^"]+\?(?:url|symbol))";/g;
      const imports = [...code.matchAll(assetImport)];
      const replacements = await Promise.all(imports.map(async ([original, name, source]) => {
        const path = '/' + relative(server.config.root, resolve(dirname(id), source)).split(sep).join('/');
        const leaf = await server.transformRequest(path);
        const literal = leaf?.code.trim().replace(/;$/, '').match(/^export default (.+)$/s)?.[1];
        if (!literal) return original;
        try { return `const ${name} = ${JSON.stringify(JSON.parse(literal))};`; }
        catch { return original; }
      }));
      let index = 0;
      return code.replace(assetImport, () => replacements[index++]);
    },
  };
}
