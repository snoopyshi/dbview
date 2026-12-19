import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("./dirImportHooks.mjs", pathToFileURL("./tests/"));
