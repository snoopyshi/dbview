import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function asFileUrl(specifier, parentURL) {
  if (specifier.startsWith("file:")) return specifier;
  if (specifier.startsWith("/") || specifier.startsWith(".")) {
    const base = parentURL ? dirname(fileURLToPath(parentURL)) : process.cwd();
    return pathToFileURL(join(base, specifier)).href;
  }
  return null;
}

function directoryIndex(fileUrl) {
  if (!fileUrl?.startsWith("file:")) return null;
  const path = fileURLToPath(fileUrl);
  if (!existsSync(path) || !statSync(path).isDirectory()) return null;
  const indexPath = join(path, "index.js");
  if (!existsSync(indexPath)) return null;
  return pathToFileURL(indexPath).href;
}

export async function resolve(specifier, context, nextResolve) {
  try {
    const resolved = await nextResolve(specifier, context);
    const indexUrl = directoryIndex(resolved.url);
    if (indexUrl) return { shortCircuit: true, url: indexUrl };
    return resolved;
  } catch (error) {
    const fileUrl = asFileUrl(specifier, context.parentURL);
    const indexUrl = fileUrl ? directoryIndex(fileUrl) : null;
    if (indexUrl) return { shortCircuit: true, url: indexUrl };
    if (fileUrl && !specifier.endsWith(".js") && !specifier.endsWith(".mjs") && !specifier.endsWith(".cjs")) {
      const withJs = `${fileUrl}.js`;
      if (withJs.startsWith("file:") && existsSync(fileURLToPath(withJs))) {
        return { shortCircuit: true, url: withJs };
      }
      const nested = directoryIndex(`${fileUrl}/`);
      if (nested) return { shortCircuit: true, url: nested };
    }
    throw error;
  }
}
