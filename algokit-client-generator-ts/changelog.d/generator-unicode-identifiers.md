## Features

- Support valid Unicode TypeScript identifiers (NFKC-normalized, including combining marks) across structs, fields, methods, arguments and state names. Default sanitization rejects names without usable identifier characters; with `preserveNames`, property and method names are preserved and struct type names use a safe fallback. Contract names are only used as a prefix and template-variable keys are kept verbatim, so those are exempt from rejection.

## Fixes

- Escape bidi control characters and unpaired surrogates in generated comments and literals, escape comment terminators and normalize multi-line JSDoc descriptions (prefixing each line with `*` and trimming trailing whitespace), and declare members named `__proto__` with computed keys so they cannot alter object prototypes
- Render grammar-special spec method names (`constructor`, `prototype`, `new`) with computed keys so they remain ordinary methods rather than constructors or construct signatures, and fall back to an object-based `ParamsFactory` when a call method is named `prototype` because classes cannot declare static `prototype` methods
- Bracket-quote generated member accessors whose names collide with `Object.prototype` members (`constructor`, `toString`, etc.) so they resolve declared own properties
- Disambiguate method, struct, field, argument, state key and map names consistently in generated types and clients when different names sanitize to the same identifier
- Suffix reserved words in generated variable and argument tuple names (`class` -> `class_`), and reserved words and built-in type names in generated type names when `preserveNames` is enabled (`any` -> `any_`), so generated identifiers are valid TypeScript
