# Blood Handbook site

A static handbook for the Blood programming language. It teaches the language and toolchain through ordered lessons, from installation to capstone projects, with runnable examples and exercises.

Live site: https://blood-handbook.habibhadi.com/

## Intended reader

Developers who want to learn Blood from scratch or deepen their understanding of it: newcomers working through the curriculum in order, and experienced systems programmers looking up specific language features, toolchain commands, or patterns.

## Lessons

### Start here

- Install Blood and run your first program
- Tour the toolchain
- Understand a Blood project

### Language core

- Files, namespaces, and visibility
- Values, types, and variables
- Operators, strings, and formatting
- Control flow: if, match, and loops
- Functions, methods, and closures
- Structs, defaults, and update syntax
- Enums and pattern matching
- Option, Result, and fallible values
- Collections: arrays, slices, Vec, Map, and Set
- Text and Unicode
- Generics and traits
- Derives and compile-time code generation
- Refinement types

### Ownership and memory

- Ownership and borrowing
- Mut, move, and views
- Clones and the clone ladder
- Linear types, Box, and Shared
- Bytes, buffers, and UTF-8

### Effects and errors

- Services: needs, fails, and provide
- Error handling with ?, ??, catch, and try
- Cleanup: defer, errdefer, and budgets
- Main, arguments, environment, and exit codes
- Diagnostics, traps, and gotchas

### Testing and verification

- Unit tests, asserts, and dbg
- Property-based tests and shrinking
- Deterministic tests with services and MemFs
- Model checking with verify
- Incremental builds and test selection

### Concurrency

- Tasks and structured scopes
- Racing, cancellation, and timeouts
- Channels, Mutex, atomics, and Shared
- Pools and deterministic scheduling

### Packages and the standard library

- Packages, dependencies, and workspaces
- Standard library tour
- First-party packages and libraries
- Toolchain versions, updates, and rewrites

### Professional practice

- Style, naming, and project structure
- Performance: benchmarks, profiling, and SIMD
- FFI, C ABI, and libraries
- WebAssembly and browser targets

### Capstones

- Capstone: Build a command-line app
- Capstone: Build a JSON API and web service
- Capstone: Build a web framework on http primitives
- Capstone: Build a native UI and terminal app
- Capstone: Run Blood in the browser with WebAssembly

### Reference

- Syntax quick reference
- Standard library cheat sheet
- Glossary and upgrade notes
