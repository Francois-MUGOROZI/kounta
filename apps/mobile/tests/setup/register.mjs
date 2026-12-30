// Lets Node's built-in test runner load the app's own source: compiles
// TypeScript with the project's compiler, resolves imports the way Metro does,
// and swaps the native modules for small stand-ins. No extra packages needed.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

// Fixed so day boundaries are the same on every machine (UTC+2, no DST).
process.env.TZ = "Africa/Kigali";

const setupDir = path.dirname(fileURLToPath(import.meta.url));
// The app under test; overridable to load the source of an older release.
const root = process.env.KOUNTA_ROOT ?? path.resolve(setupDir, "../..");

const STUBS = {
	"react-native": "react-native.mjs",
	"expo-sqlite": "expo-sqlite.mjs",
};
const EXTENSIONS = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"];

const resolveSource = (base) => EXTENSIONS.map((ext) => base + ext).find((file) => /\.\w+$/.test(file) && existsSync(file));

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (STUBS[specifier]) {
			return { url: pathToFileURL(path.join(setupDir, "stubs", STUBS[specifier])).href, shortCircuit: true };
		}
		const base = specifier.startsWith("@/")
			? path.join(root, specifier.slice(2))
			: specifier.startsWith(".") && context.parentURL?.startsWith("file:")
				? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
				: null;
		const file = base && !base.includes("node_modules") ? resolveSource(base) : null;
		return file ? { url: pathToFileURL(file).href, shortCircuit: true } : nextResolve(specifier, context);
	},
	load(url, context, nextLoad) {
		if (!/\.tsx?$/.test(url) || url.includes("/node_modules/")) return nextLoad(url, context);
		const fileName = fileURLToPath(url);
		const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
			fileName,
			compilerOptions: {
				module: ts.ModuleKind.ESNext,
				target: ts.ScriptTarget.ES2022,
				jsx: ts.JsxEmit.ReactJSX,
				esModuleInterop: true,
				inlineSourceMap: true,
			},
		});
		return { format: "module", source: outputText, shortCircuit: true };
	},
});
