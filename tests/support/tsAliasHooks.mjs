// Lets `node --test` import the app's TypeScript SEO helpers directly even
// though they use the `@/` alias and extensionless relative imports.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const srcRoot = path.resolve('src');
const extensions = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (target.startsWith('@/')) {
      target = pathToFileURL(path.join(srcRoot, target.slice(2))).href;
    } else if ((target.startsWith('./') || target.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      target = new URL(target, context.parentURL).href;
    }
    if (target.startsWith('file:') && !/\.(?:[cm]?js|json|tsx?)$/.test(target)) {
      const file = fileURLToPath(target);
      const match = extensions.find((ext) => existsSync(file + ext));
      if (match) target = pathToFileURL(file + match).href;
    }
    return nextResolve(target, context);
  },
});
