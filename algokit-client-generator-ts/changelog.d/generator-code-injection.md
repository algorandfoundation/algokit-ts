## Fixes

- Strings from an ARC-32/ARC-56 app spec (names, descriptions, state keys, method signatures etc.) can no longer inject code into the generated client
- `TemplateVariables` keys are now sanitized like other property names, e.g. `SOME_VALUE` becomes `someValue` unless `--preserve-names` is used
