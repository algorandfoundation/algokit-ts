## Features

- Support valid Unicode TypeScript identifiers (NFKC-normalized, including combining marks) across structs, fields, methods, arguments and state names, and reject names without any usable identifier characters. Contract names are only used as a prefix and template-variable keys are kept verbatim, so those are exempt from rejection.

## Fixes

- Escape bidi control characters and unpaired surrogates in generated comments and literals, and declare members named `__proto__` with computed keys so they cannot alter object prototypes
- Disambiguate method, struct, field, argument, state key and map names consistently in generated types and clients when different names sanitize to the same identifier
