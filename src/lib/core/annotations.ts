/**
 * Short annotation names used across the package, mapped to the hint names
 * of the WebMCP draft. This is the only file that knows the spec spelling,
 * so a rename in the draft only touches this file.
 */
export interface ToolHints {
	/** The tool only reads data. Maps to `readOnlyHint`. */
	readOnly?: boolean;
	/** The tool does something significant or hard to undo. Maps to `consequentialHint`. */
	consequential?: boolean;
	/** The tool may return content written by other users. Maps to `untrustedContentHint`. */
	untrusted?: boolean;
	/** The tool is meant for developer tooling. Maps to `debugging`. */
	debugging?: boolean;
}

/** Annotation object in the shape the WebMCP draft expects. */
export interface SpecAnnotations {
	readOnlyHint?: boolean;
	consequentialHint?: boolean;
	untrustedContentHint?: boolean;
	debugging?: boolean;
}

/** The same hints in the newer draft, where each one is an enum. */
export interface EnumAnnotations {
	effectHint?: 'unknown' | 'none' | 'modifies' | 'consequential';
	outputTrustHint?: 'unknown' | 'trusted' | 'untrusted';
	audienceHint?: 'unknown' | 'user' | 'developer';
}

/** Annotations as a browser may list them, in either spelling. */
export interface ListedAnnotations extends SpecAnnotations, EnumAnnotations {}

const HINT_NAMES = {
	readOnly: 'readOnlyHint',
	consequential: 'consequentialHint',
	untrusted: 'untrustedContentHint',
	debugging: 'debugging'
} as const satisfies Record<keyof ToolHints, keyof SpecAnnotations>;

const SHORT_NAMES = Object.keys(HINT_NAMES) as (keyof ToolHints)[];

/**
 * Turn short hint names into spec annotations. Only hints set to `true` are
 * kept, so a tool without hints sends no `annotations` field at all.
 */
export function toSpecAnnotations(hints: ToolHints): SpecAnnotations | undefined {
	const entries = SHORT_NAMES.filter((key) => hints[key] === true).map(
		(key) => [HINT_NAMES[key], true] as const
	);
	return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/**
 * Turn boolean annotations into the newer enum form. Hints that are not set
 * stay out, which the draft reads as `"unknown"`.
 */
export function toEnumAnnotations(
	annotations: SpecAnnotations | undefined
): EnumAnnotations | undefined {
	if (!annotations) return undefined;
	const { readOnlyHint, consequentialHint, untrustedContentHint, debugging } = annotations;
	const result: EnumAnnotations = {
		...(readOnlyHint && { effectHint: 'none' }),
		// After `readOnlyHint`: when both are set, the cautious one wins.
		...(consequentialHint && { effectHint: 'consequential' }),
		...(untrustedContentHint && { outputTrustHint: 'untrusted' }),
		...(debugging && { audienceHint: 'developer' })
	};
	return Object.keys(result).length > 0 ? result : undefined;
}

const ENUM_CHECKS: Record<keyof ToolHints, (annotations: EnumAnnotations) => boolean> = {
	readOnly: ({ effectHint }) => effectHint === 'none',
	consequential: ({ effectHint }) => effectHint === 'consequential',
	untrusted: ({ outputTrustHint }) => outputTrustHint === 'untrusted',
	debugging: ({ audienceHint }) => audienceHint === 'developer'
};

/** Read listed annotations back into short names (used by devtools and tests). */
export function fromSpecAnnotations(annotations: ListedAnnotations | null | undefined): ToolHints {
	if (!annotations) return {};
	const entries = SHORT_NAMES.filter(
		(key) => annotations[HINT_NAMES[key]] === true || ENUM_CHECKS[key](annotations)
	).map((key) => [key, true] as const);
	return Object.fromEntries(entries);
}
