## Fixes

- Support valid Unicode TypeScript identifiers (NFKC-normalized, including combining marks) across structs, fields, methods, arguments and state names, and reject names without any usable identifier characters
- Escape bidi control characters and unpaired surrogates in generated comments and literals, and declare members named `__proto__` with computed keys so they cannot alter object prototypes
