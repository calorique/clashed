# clashed top-level orchestration
# Run `make help` to see the targets. Every target simply descends into a
# submodule so each submodule's own tooling (go / pnpm) stays authoritative.

.PHONY: help init install build build-mihomo build-ui dev dev-ui test test-mihomo \
        test-ui lint typecheck check clean

help: ## show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
	  | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

init: ## init + update git submodules
	git submodule update --init --recursive

install: install-ui ## alias for the JS-side install (mihomo is go modules)

install-ui: ## pnpm install in metacubexd
	cd src/metacubexd && pnpm install

build: build-mihomo build-ui ## build everything

build-mihomo: ## compile mihomo to ./bin/mihomo
	cd src/mihomo && go build -o ../../bin/mihomo ./

build-ui: ## nuxt build the metacubexd dashboard
	cd src/metacubexd/packages/ui && pnpm build

dev: dev-ui ## alias for dev-ui

dev-ui: ## run the metacubexd dev server (http://localhost:3000)
	cd src/metacubexd/packages/ui && pnpm dev

dev-ui-mock: ## run the metacubexd dev server in mock mode
	cd src/metacubexd/packages/ui && pnpm dev:mock

test: test-mihomo test-ui ## run all unit tests

test-mihomo: ## go test on packages we own (skip flaky listener/inbound)
	cd src/mihomo && go test -count=1 \
	  ./adapter/... \
	  ./hub/route/... \
	  ./component/profile/cachefile/... \
	  ./config/... \
	  ./constant/...

test-ui: ## vitest unit tests in metacubexd
	cd src/metacubexd/packages/ui && pnpm test:unit

lint: ## eslint the UI package
	cd src/metacubexd/packages/ui && pnpm lint

typecheck: ## vue-tsc --noEmit
	cd src/metacubexd/packages/ui && pnpm typecheck

check: typecheck lint test ## full pre-merge gate

clean: ## remove build outputs
	rm -rf bin
	rm -rf src/metacubexd/packages/ui/.output
	rm -rf src/metacubexd/packages/ui/.nuxt