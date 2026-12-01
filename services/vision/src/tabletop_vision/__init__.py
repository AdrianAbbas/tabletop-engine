"""Tabletop Engine vision service.

Runs as a separate process and talks to the desktop app over a local WebSocket
(implemented in step 3.1). The app must keep working when this service is stopped.
"""

__version__ = "0.0.1"

# Must match PROTOCOL_VERSION in packages/protocol/src/index.ts (tested on both sides).
PROTOCOL_VERSION = 1
