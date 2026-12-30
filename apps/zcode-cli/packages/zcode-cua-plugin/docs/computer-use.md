# YZCode Desktop Computer Use

The computer-use plugin starts Open Computer Use 1.1.7 locally over stdio with the
mcp argument. Use its advertised MCP schemas. The server is scoped to one session.
The Windows executable supports x64 and ARM64. The universal macOS app requires
macOS 14 or later, Accessibility and Screen Recording. Screen data returned to
the agent can be sent to the selected model.

The plugin is off by default. Its settings switch controls both the skill and
the MCP server. The composer preference only affects the shortcut.

The plugin sets `OPEN_COMPUTER_USE_WINDOWS_ALLOW_APP_LAUNCH=1` in the ocu
server environment. On Windows, get_app_state can start an application when
its name does not match a running window. Use a running PID for inspection.
Restart Desktop after updating the plugin and start a new conversation.
No system environment change or separate launch tool is required.
