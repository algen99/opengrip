# The OpenGrip web app. Tools: Node 22 (NODE_DIR, ~/.local/opt by default) and, only to rebuild fit.wasm, Emscripten
# (EMCC, ~/.local/opt/emsdk by default).
NODE_DIR ?= $(HOME)/.local/opt/node-v22.23.5-linux-x64/bin
EMCC ?= $(HOME)/.local/opt/emsdk/upstream/emscripten/emcc
export PATH := $(NODE_DIR):$(CURDIR)/node_modules/.bin:$(PATH)
VERSION = $(shell node -p "require('./package.json').version")
FIT_C = src/lib/fit.c
# Newest Grip Gains export in the project folder, for the "ref" preview only (never committed, never in Production).
REFERENCE = $(lastword $(sort $(wildcard ../grip_gains_sessions_*.csv)))
PORT ?= 8050

.PHONY: build build-ref build-next test preview

node_modules: package-lock.json
	npm ci --no-audit --no-fund
	touch node_modules

# fit.c as a standalone WebAssembly module: no imports, buffers from its own malloc, fixed 1 MiB memory. The module is
# committed; without Emscripten (EMCC) the committed one is kept.
src/lib/fit.wasm: $(FIT_C)
	@if [ ! -x "$(EMCC)" ] && [ -f $@ ]; then echo "No Emscripten at $(EMCC): keeping the committed $@"; touch $@; exit 0; fi; \
	$(EMCC) $(FIT_C) -std=c11 -O2 -Wall -Wextra -Wpedantic --no-entry -sSTANDALONE_WASM \
	  -sEXPORTED_FUNCTIONS=_fit_sessions,_malloc -sINITIAL_MEMORY=1MB -sSTACK_SIZE=256KB -o $@

build: node_modules src/lib/fit.wasm
	OPENGRIP_VARIANT=production npx vite build --logLevel warn
	node scripts/sw.mjs dist $(VERSION)

build-next: node_modules src/lib/fit.wasm
	OPENGRIP_VARIANT=next npx vite build --logLevel warn
	node scripts/sw.mjs dist-next $(VERSION)-next

build-ref: node_modules src/lib/fit.wasm
	@test -n "$(REFERENCE)" || { echo "No grip_gains_sessions_*.csv in the project folder."; exit 1; }
	OPENGRIP_VARIANT=ref npx vite build --logLevel warn
	cp "$(REFERENCE)" dist-ref/reference.csv
	node scripts/sw.mjs dist-ref $(VERSION)-ref

test: node_modules src/lib/fit.wasm
	npx svelte-check --fail-on-warnings --threshold warning --output human

preview: build
	npx vite preview --port $(PORT) --strictPort

# Uploads to the app's Cloudflare account (previews and Production): in cloudflare.mk, left out of the public copy.
-include cloudflare.mk
