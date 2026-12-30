# Enterprise Desktop transport

Desktop-surface app-server uses a Main-owned enterprise transport. Standalone terminal CLI keeps its existing runtime; it does not acquire Desktop employee credentials. Main owns tokens, model keys, generation and upstream connections. Agent owns SDK parsing, options, conversation and tools.

The managed Provider access type contains only catalog ID, generation and backend revision. SDK fetch performs `enterprise/modelTransport` reverse requests over the existing stdio connection, then pulls bounded chunks; cancellation releases the Main handle, including requests waiting for headers. No enterprise key enters Provider JSON or Agent headers. The model runner has one outer attempt; Main alone may refresh credentials and replay a first HTTP 401 once before streaming.

HTTP enterprise MCP uses a synthetic per-catalog URL and the same controlled byte transport. Main verifies the current employee/catalog/generation and injects the employee Bearer token to the published gateway URL. Response session/protocol headers are allowlisted. MCP SDK initialization/tools-list and tools continue using the existing adapter. Bootstrap metadata and UI store never contain employee tokens. Enterprise stdio MCP uses short-lived Main-only authorization, verified packages and per-session process isolation. Main automatically connects enabled enterprise stdio services when the online directory becomes ready.

Default protocol for dual-protocol models is Responses; Chat is an explicit separate selection. No automatic protocol fallback. Existing session selection owns persistence. Complete protocol overrides replace the default model config rather than sparse merging.

Verification: adapter tests exercise real Chat/Responses SDK parsing without direct Agent network; isolated Desktop HTTP/keyring smoke verifies revision/error/cancellation behavior; live staged Agent stdio `mcp/list` initializes the employee-authorized backend gateway and lists tools without invoking business tools. See repository `doc/enterprise-model-v2.md` for implementation progress and remote scope.
