// Size budget for the published package. Follows relative imports from each
// entry in dist/ and adds up the gzipped size of every file it reaches.
// Packages from node_modules (svelte, @sveltejs/kit) are not counted: apps
// already ship them. Files are counted unminified with comments, so real
// app bundles come out smaller; this guards against growth, not absolute
// size. Run after `pnpm build`.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/** Gzipped bytes allowed per entry. Raise a budget on purpose, never by accident. */
const BUDGETS = {
	'dist/index.js': 15_000,
	'dist/kit/index.js': 20_000,
	'dist/server/index.js': 16_000,
	'dist/testing/index.js': 6_000
};

// `import x from './a'`, `export * from './a'`, `import('./a')` and the
// side-effect form `import './a'`
const IMPORT_PATTERN =
	/(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|\bimport\s*['"](\.{1,2}\/[^'"]+)['"]/g;

const CODE_EXTENSIONS = new Set(['.js', '.svelte']);
const EXTENSIONLESS_TARGETS = ['.js', '/index.js'];

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** The file a relative import points at, or null for non-code assets like CSS. */
function resolveImport(fromFile, specifier) {
	const target = resolve(dirname(fromFile), specifier);
	const extension = extname(specifier);
	if (CODE_EXTENSIONS.has(extension)) return target;
	if (extension !== '') return null;
	const found = EXTENSIONLESS_TARGETS.map((suffix) => target + suffix).find(isFile);
	if (!found) throw new Error(`Cannot resolve ${specifier} from ${relative('.', fromFile)}`);
	return found;
}

function reachable(entry) {
	const seen = new Set();
	const queue = [resolve(entry)];
	while (queue.length > 0) {
		const file = queue.pop();
		if (seen.has(file)) continue;
		if (!existsSync(file)) throw new Error(`Missing ${relative('.', file)}. Run pnpm build first.`);
		seen.add(file);
		const source = readFileSync(file, 'utf8');
		for (const match of source.matchAll(IMPORT_PATTERN)) {
			const target = resolveImport(file, match[1] ?? match[2] ?? match[3]);
			if (target) queue.push(target);
		}
	}
	return [...seen];
}

let failed = false;
for (const [entry, budget] of Object.entries(BUDGETS)) {
	const files = reachable(entry);
	const bytes = files.reduce((sum, file) => sum + gzipSync(readFileSync(file)).length, 0);
	const ok = bytes <= budget;
	failed ||= !ok;
	const status = ok ? 'ok  ' : 'OVER';
	console.log(`${status} ${entry}: ${bytes} B gzip (${files.length} files, budget ${budget} B)`);
}
if (failed) {
	console.error(
		'Size budget exceeded. Shrink the change or raise the budget in scripts/check-size.js.'
	);
	process.exit(1);
}
