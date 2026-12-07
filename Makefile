# Mockup server on a fixed port; also accepts the featuremap's Save.
# `make start` does nothing if the server is already running.
PORT ?= 5765
LOGFILE := .server.log

.PHONY: start reload stop status

start:
	@if lsof -ti tcp:$(PORT) -sTCP:LISTEN >/dev/null; then \
		echo "Already running: http://localhost:$(PORT)/ (no new server started)"; \
	else \
		nohup python3 featuremap/serve.py $(PORT) . > $(LOGFILE) 2>&1 & \
		sleep 1; \
		if lsof -ti tcp:$(PORT) -sTCP:LISTEN >/dev/null; then \
			echo "PRD server running: http://localhost:$(PORT)/"; \
		else echo "Failed to start, see $(LOGFILE)"; cat $(LOGFILE); exit 1; fi; \
	fi

# Force a restart (rarely needed: files are served from disk).
reload: stop start

stop:
	@pids=$$(lsof -ti tcp:$(PORT) -sTCP:LISTEN); \
	if [ -n "$$pids" ]; then kill $$pids && echo "Stopped server on port $(PORT)"; fi

status:
	@if lsof -ti tcp:$(PORT) -sTCP:LISTEN >/dev/null; then echo "running on http://localhost:$(PORT)/"; else echo "not running"; fi
